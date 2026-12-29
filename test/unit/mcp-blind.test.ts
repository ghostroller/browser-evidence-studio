import { expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { startApi, type ApiHandle } from '@/main/api/server';
import { makeDispatch } from '@/main/services/dispatch';
import type { Studio } from '@/main/services/studio';
import { ChromiumStudio } from '@/node/chromium-studio';
import { lockNodeWorkspace } from '@/node/environment';
import { parseHeader, resolveInputs } from '@/runner/script-inputs';
import { withResourceCleanup } from '../../scripts/resource-cleanup.ts';
import { toolResult, withBesMcp } from '../../scripts/check-mcp.ts';
import { blind, frozenCollect } from '../../examples/bes-eval/blind.mts';
import { tutorialBytes } from '../../examples/bes-eval/mcp-tutorial.mts';
import { evaluate, hash } from '../../examples/bes-eval/run.mts';
import { runDelivered } from './mcp-worker';
import { connect, withFixture } from './mcp-fixture';

const phase = process.env.BES_MCP_BLIND;
const objective =
  '导出所有订单列表与对应详情，保留商品、实付金额、状态、图片归属和物流单号。每页都看，同号只计一次。未发货订单也保留，物流单号填 null。';
const scopeSchema = z.object({
  projectId: z.uuid(),
  profileId: z.uuid(),
  runId: z.uuid(),
  tutorial: z.string().regex(/^[0-9a-f]{64}$/),
});
type Scope = z.infer<typeof scopeSchema>;
const exclusive = { flag: 'wx', mode: 0o600 };

async function record(studio: ChromiumStudio) {
  const { url } = await studio.syntheticSite();
  const project = await studio.createProject({
    name: 'ORDER-001',
    objective,
    operationId: randomUUID(),
  });
  const projectId = project.id;
  const profile = await studio.createProfile({
    projectId,
    name: 'Synthetic',
    entryUrl: url,
    operationId: randomUUID(),
  });
  const profileId = profile.id;
  await studio.startRun({
    projectId,
    profileId,
    kind: 'demonstrate',
    url: url + '/orders?variant=duplicate',
  });
  const page = studio.current().page;
  page.setDefaultTimeout(5000);
  const link = 'a[href*="/orders/"]';
  await page.waitForSelector(link, { visible: true });
  const before = await page.$$eval(link, (nodes) => nodes.map((node) => node.href).join('|'));
  const buttons = await page.$$('button');
  const labels = await Promise.all(
    buttons.map((button) => button.evaluate((node) => node.innerText.trim())),
  );
  expect(labels.filter((label) => label === '下一页')).toHaveLength(1);
  await buttons[labels.indexOf('下一页')].click();
  await page.waitForFunction(
    (link, before) => {
      const rows = Array.from(document.querySelectorAll<HTMLAnchorElement>(link));
      return rows.length > 0 && rows.map((node) => node.href).join('|') !== before;
    },
    {},
    link,
    before,
  );
  const expected = await page.$eval(link, (node) => new URL(node.href).pathname);
  await page.click(link);
  await page.waitForFunction(
    (path) =>
      location.pathname === path &&
      Array.from(document.images).some((image) => image.complete && image.naturalWidth > 0),
    {},
    expected,
  );
  const run = await studio.seal();
  expect(run.status).toBe('sealed');
  return { projectId, profileId, runId: run.id };
}

async function packet(studio: ChromiumStudio, dir: string, mode: string, agent: string) {
  const { projectId, profileId, runId } = await record(studio);
  const dispatch = makeDispatch(studio as unknown as Studio);
  await dispatch('authorizeTask', {
    projectId,
    tutorialRunId: runId,
    capabilities: ['tutorial-read'],
    durationMs: 600000,
    maxOperations: 100,
  });
  const bytes = await withBesMcp(studio.connection!.file, undefined, async (client) => {
    const latest = z
      .object({
        projectId: z.literal(projectId),
        runId: z.literal(runId),
        instanceId: z.literal(studio.instanceId),
        binding: z.string().regex(/^[0-9a-f]{64}$/),
      })
      .parse(await toolResult(client, 'bes_tutorial_latest'));
    return tutorialBytes((input) => toolResult(client, 'bes_tutorial_read', input), {
      projectId,
      runId,
      binding: latest.binding,
    });
  });
  const file = join(dir, 'sealed.json');
  await writeFile(file, bytes, exclusive);
  const captured = z
    .object({
      goal: z.literal(objective),
      steps: z.array(z.object({ kind: z.string() })),
      responses: z.array(z.unknown()).nonempty(),
    })
    .parse(JSON.parse(bytes.toString('utf8')));
  expect(captured.steps.filter((step) => step.kind === '点击').length).toBeGreaterThanOrEqual(2);
  const scope = scopeSchema.parse({ projectId, profileId, runId, tutorial: hash(bytes) });
  await writeFile(join(dir, 'scope.json'), JSON.stringify(scope), exclusive);
  const summary = await blind(['prepare-collect', join(dir, 'trial'), file, mode, agent]);
  expect(summary.tutorial).toBe(scope.tutorial);
  return scope;
}

function checkCollectInputs(source: string) {
  const header = parseHeader(source);
  if (!header) throw Error('Missing BES header');
  const input = { baseUrl: 'http://127.0.0.1:4567', variant: 'duplicate' };
  expect(resolveInputs(header, input, 'BES').input).toEqual(input);
  expect([...header.schema.required].sort()).toEqual(['baseUrl', 'variant']);
}

async function deliver(studio: ChromiumStudio, dir: string, scope: Scope) {
  const { summary, frozen } = await frozenCollect(join(dir, 'trial'));
  const { projectId, profileId, runId } = scope;
  expect(summary.tutorial).toBe(scope.tutorial);
  expect(summary.runId).toBe(runId);
  expect(summary.awaitingTest).toBe(true);
  const [project] = studio.projects;
  const [profile] = studio.profiles;
  expect(studio.projects).toHaveLength(1);
  expect(studio.profiles).toHaveLength(1);
  expect(project).toMatchObject({ id: projectId, name: 'ORDER-001', objective });
  expect(profile).toMatchObject({ id: profileId, projectId, name: 'Synthetic' });
  const source = frozen.toString('utf8');
  expect(hash(source)).toBe(summary.frozen);
  checkCollectInputs(source);
  expect(project.delivery?.sha256).not.toBe(summary.frozen);
  const dispatch = makeDispatch(studio as unknown as Studio);
  await dispatch('authorizeTask', {
    projectId,
    profileId,
    tutorialRunId: runId,
    configRevision: profile.configRevision,
    expectedRevision: project.revision,
    capabilities: ['script-deliver'],
    durationMs: 600000,
    maxOperations: 1,
  });
  await withBesMcp(studio.connection!.file, undefined, async (client) => {
    const info = z
      .object({
        instanceId: z.literal(studio.instanceId),
        projectId: z.literal(projectId),
        profileId: z.literal(profileId),
        runId: z.literal(runId),
        binding: z.string().regex(/^[0-9a-f]{64}$/),
        remainingOperations: z.literal(1),
        requiresLoginCheck: z.literal(false),
      })
      .parse(await toolResult(client, 'bes_delivery_inspect'));
    const idempotencyKey = randomUUID();
    const receipt = await toolResult(client, 'bes_deliver_script', {
      projectId,
      profileId,
      runId,
      binding: info.binding,
      source,
      idempotencyKey,
    });
    const { jobId } = z.object({ jobId: z.uuid(), accepted: z.literal(true) }).parse(receipt);
    const deadline = Date.now() + 10000;
    for (;;) {
      const job = await toolResult(client, 'bes_job', { jobId });
      expect(job.operation).toBe('deliverScript');
      if (job.status === 'succeeded') {
        expect(job.result).toMatchObject({ profileId, runId, sha256: summary.frozen });
        break;
      }
      if (!['queued', 'running'].includes(String(job.status)) || Date.now() >= deadline)
        throw Error('Delivery not confirmed');
      await delay(50);
    }
    expect(studio.state().validations).toHaveLength(0);
    expect(studio.projects[0].delivery?.sha256).toBe(summary.frozen);
    await writeFile(
      join(dir, 'receipt-' + jobId + '.json'),
      JSON.stringify({
        trial: summary.id,
        mode: summary.mode,
        script: summary.frozen,
        jobId,
        status: 'succeeded',
        ...scope,
      }),
      exclusive,
    );
  });
}

async function runWorker(studio: ChromiumStudio, dir: string, scope: Scope) {
  const { summary, frozen, prompt, tutorial } = await frozenCollect(join(dir, 'trial'));
  expect(summary.tutorial).toBe(scope.tutorial);
  expect(summary.runId).toBe(scope.runId);
  expect(studio.projects).toHaveLength(1);
  expect(studio.projects[0]).toMatchObject({ id: scope.projectId, name: 'ORDER-001', objective });
  expect(studio.projects[0].loginBinding).toBeUndefined();
  let receipt: Omit<Awaited<ReturnType<typeof runDelivered>>, 'output'> | undefined;
  const { evidence } = await evaluate({
    source: frozen,
    prompt,
    tutorial,
    entry: 'collect',
    kind: 'bes-worker',
    variant: 'duplicate',
    async worker(page, input) {
      checkCollectInputs(frozen.toString('utf8'));
      const { output, ...execution } = await runDelivered(
        studio,
        page,
        { ...scope, sha256: hash(frozen) },
        input,
      );
      receipt = execution;
      if (execution.status !== 'completed') throw Error(execution.error ?? execution.status);
      return output;
    },
  });
  await writeFile(
    join(dir, 'worker-' + evidence.runId + '.json'),
    JSON.stringify({ ...evidence, trial: summary.id, scope, worker: receipt }, null, 2),
    exclusive,
  );
  expect(evidence.script).toBe(summary.frozen);
  expect(receipt, evidence.failureMessage).toBeDefined();
  return evidence;
}

async function loginUpdates(studio: ChromiumStudio, executablePath: string) {
  const { default: puppeteer } = await import('puppeteer-core');
  const { projectId, profileId, runId } = await record(studio);
  if (studio.state().session) await studio.closeSession();
  const dispatch = makeDispatch(studio as unknown as Studio);
  await withFixture(async (onClose) => {
    const site = await studio.syntheticSite();
    const entry = site.url + '/login';
    const browser = await puppeteer.launch({
      executablePath,
      headless: true,
    });
    onClose(() => browser.close());
    const login = await browser.newPage();
    await login.goto(entry);
    await login.waitForSelector('#confirm-login:enabled');
    await login.click('#confirm-login');
    const verified = '#login-status[data-authenticated="true"]';
    await login.waitForSelector(verified);
    await login.close();
    const mcp = await connect(studio.connection!.file);
    onClose(mcp.close);
    const collect = `// ==BES==
// @version 1
// ==/BES==
export async function collect(page) {
  return page.evaluate(() => { console.debug('collect'); return document.querySelector('h1').innerText; });
}`;
    const check = `
export async function checkLogin(page) {
  const account = await page.$eval('${verified}', node => {
    console.debug('checkLogin');
    return node.textContent.split('：')[1];
  });
  return { status:'verified', account };
}`;
    for (const stage of ['original', 'bound', 'unbound']) {
      const bound = stage === 'bound';
      if (stage !== 'original')
        await dispatch('updateProject', {
          projectId,
          expectedRevision: studio.projects[0].revision,
          loginBinding: bound ? { entry, profileId, account: 'fake-account-001' } : null,
        });
      await dispatch('authorizeTask', {
        projectId,
        profileId,
        configRevision: studio.profiles[0].configRevision,
        tutorialRunId: runId,
        expectedRevision: studio.projects[0].revision,
        capabilities: ['script-deliver'],
        maxOperations: 1,
        durationMs: 600000,
      });
      const info = await mcp.read('delivery_inspect');
      expect(info.requiresLoginCheck).toBe(bound);
      const source =
        stage === 'original'
          ? collect + check
          : collect + (info.requiresLoginCheck ? check : '') + '\n// updated';
      const job = await mcp.finish(
        await mcp.read('deliver_script', {
          projectId,
          profileId,
          runId,
          binding: info.binding,
          source,
          idempotencyKey: randomUUID(),
        }),
      );
      const sha256 = hash(source);
      expect(job.result).toMatchObject({ sha256 });
      if (stage === 'original') continue;
      const page = await browser.newPage();
      await page.goto(entry);
      await page.waitForSelector(verified);
      const trace: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'debug') trace.push(message.text());
      });
      const result = await runDelivered(studio, page, { projectId, profileId, sha256, runId }, {});
      expect(result).toMatchObject({ status: 'completed', output: '人工登录演示' });
      expect(trace).toEqual(bound ? ['checkLogin', 'collect', 'checkLogin'] : ['collect']);
      await page.close();
    }
  });
}

// Explicit opt-in. This fixture never accepts a BES connection, workspace or script path.
test.runIf(phase)(
  'synthetic demonstration, MCP delivery and isolated BES worker trial',
  async () => {
    const action = z.enum(['prepare', 'deliver', 'worker', 'regression', 'login']).parse(phase);
    const executablePath = z.string().min(1).parse(process.env.BROWSER_EXECUTABLE_PATH);
    const id = z.uuid().parse(process.env.BES_BLIND_ID);
    const dir = resolve('output', 'mcp-blind', id);
    const root = join(dir, 'synthetic');
    const trial = join(dir, 'trial');
    if (action !== 'deliver' && action !== 'worker') {
      await mkdir(resolve('output', 'mcp-blind'), { recursive: true });
      await mkdir(dir, { mode: 0o700 });
      await mkdir(root, { mode: 0o700 });
    }
    expect(await realpath(root)).toBe(root);
    const studio = new ChromiumStudio(root, process.cwd(), { headless: true, executablePath });
    const dispatch = makeDispatch(studio as unknown as Studio);
    const lock = await lockNodeWorkspace(root);
    let api: ApiHandle | undefined;
    await withResourceCleanup(async () => {
      await studio.init();
      api = await startApi({ root, instanceId: studio.instanceId, dispatch });
      studio.connection = { file: api.connectionFile, address: api.address };
      if (action === 'login') return loginUpdates(studio, executablePath);
      if (action === 'prepare') {
        const mode = z.enum(['shared-agent', 'external-agent']).parse(process.env.BES_BLIND_MODE);
        await packet(
          studio,
          dir,
          mode,
          z.string().trim().min(1).max(500).parse(process.env.BES_BLIND_AGENT),
        );
        return;
      }
      if (action === 'deliver' || action === 'worker') {
        const scope = scopeSchema.parse(
          JSON.parse(await readFile(join(dir, 'scope.json'), 'utf8')),
        );
        if (action === 'deliver') await deliver(studio, dir, scope);
        else {
          const evidence = await runWorker(studio, dir, scope);
          expect(evidence, evidence.failureMessage).toMatchObject({ pass: true, failures: [] });
        }
        return;
      }
      const scope = await packet(studio, dir, 'simulation', 'Prewritten negative control');
      const file = join(dir, 'negative.mjs');
      await writeFile(
        file,
        '// ==BES==\n// @version 1\n// @param baseUrl {"type":"string","required":true}\n// @param variant {"type":"string","required":true}\n// ==/BES==\nexport async function collect(){throw Error("synthetic-negative")}\n',
        exclusive,
      );
      await blind(['freeze', trial, file]);
      await deliver(studio, dir, scope);
      const failed = await runWorker(studio, dir, scope);
      expect(failed).toMatchObject({
        pass: false,
        failures: ['execution'],
        failureMessage: 'Error: synthetic-negative',
      });
      const result = await blind(['test', trial]);
      expect(result.mode).toBe('simulation');
      expect(result.firstResult).toMatchObject({
        pass: false,
        failures: ['execution'],
        script: result.frozen,
      });
      expect(
        JSON.parse(await readFile(join(trial, 'history', '2', 'report.json'), 'utf8')),
      ).toMatchObject({
        entry: 'collect',
        failureMessage: 'synthetic-negative',
      });
    }, [() => api?.close(), () => studio.close(), () => lock.close()]);
  },
  // Only the separate worker phase runs a submitted script with a 60 s execution budget.
  phase === 'worker' ? 90000 : undefined,
);
