import { test } from 'vitest';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { startApi } from '../../src/main/api/server.ts';
import { makeDispatch } from '../../src/main/services/dispatch.ts';
import type { Studio } from '../../src/main/services/studio.ts';
import { ChromiumStudio } from '../../src/node/chromium-studio.ts';
import { debug } from '../../skills/browser-evidence-studio/scripts/debug.mts';

const executablePath = process.env.BES_DEBUG_CHROME;
test.runIf(executablePath)(
  'debug reads the failed step, fixes a stale locator, observes the outcome and releases control on ambiguity',
  async ({ onTestFinished }) => {
    const parent = resolve('output/debug-synthetic');
    await mkdir(parent, { recursive: true });
    const root = await mkdtemp(join(parent, 'trial-'));
    const site = createServer((req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(
        req.url === '/data'
          ? 'ok'
          : `<button id="obsolete" disabled>旧入口</button><button id="current">加载订单</button><h2>就绪</h2>
      <button id="duplicate">选项一</button><button id="duplicate">选项二</button>
      <script>document.querySelector('#current').onclick=async()=>{
        await fetch('/data');console.log('loaded');
        document.querySelector('h2').textContent='按商品或订单汇总？'
      }</script>`,
      );
    });
    site.listen(0, '127.0.0.1');
    await once(site, 'listening');
    onTestFinished(async () => {
      site.close();
      await once(site, 'close');
    });
    const address = site.address();
    assert.ok(address && typeof address !== 'string');
    const origin = 'http://127.0.0.1:' + address.port;
    const studio = new ChromiumStudio(root, process.cwd(), {
      headless: true,
      executablePath: executablePath!,
    });
    onTestFinished(() => studio.close());
    await studio.init();
    const project = await studio.createProject({
      name: 'Synthetic',
      objective: 'Synthetic debugging',
      operationId: 'create-project',
    });
    const profile = await studio.createProfile({
      projectId: project.id,
      name: 'Synthetic',
      entryUrl: origin,
      operationId: 'create-profile',
    });
    const context = { projectId: project.id, profileId: profile.id };
    await studio.openEnvironment(context);
    await studio.current().page.waitForSelector('button');
    const initial = studio.state().session!;
    const grant = await studio.authorizeTask({
      ...context,
      sessionId: initial.sessionId,
      leaseEpoch: initial.leaseEpoch,
      pageIds: [initial.selectedPageId],
      origins: [origin],
      capabilities: ['page-read', 'page-act'],
      durationMs: 60000,
      maxOperations: 100,
    });
    const api = await startApi({ root, dispatch: makeDispatch(studio as unknown as Studio) });
    onTestFinished(() => api.close());
    const { token, instanceId } = JSON.parse(await readFile(api.connectionFile, 'utf8')) as {
      token: string;
      instanceId: string;
    };
    const { sessionId, leaseEpoch, pages } = studio.state().session!;
    const target = pages.find((p) => p.pageId === initial.selectedPageId)!;
    const { pageId, targetId, generation } = target;
    const scope = {
      ...context,
      authorizationId: grant.authorizationId,
      instanceId,
      sessionId,
      leaseEpoch,
      pageId,
      targetId,
      generation,
      origin,
    };
    const binding = join(root, 'binding.json');
    const call = (command: string, name: string, ...params: string[]) =>
      debug([command, api.connectionFile, binding, join(root, name), ...params]);
    const bind = (data: object) => writeFile(binding, JSON.stringify({ ...scope, ...data }));
    for (const [key, value] of Object.entries({
      targetId: 'different',
      generation: generation + 1,
      leaseEpoch: leaseEpoch + 1,
      instanceId: 'old',
      origin: 'http://localhost',
    })) {
      await bind({ [key]: value });
      await assert.rejects(call('click', key + '.json', '#current'), /identity|HTTP/);
    }
    await bind({});
    assert.equal(await call('inspect', 'before.json'), 'observed');
    assert.equal(await call('click', 'missing.json', '#not-found'), 'failed');
    const missing = JSON.parse(await readFile(join(root, 'missing.json'), 'utf8')) as {
      preflight: string;
      action?: unknown;
    };
    assert.equal(missing.preflight, 'selector-missing');
    assert.equal(missing.action, undefined);
    assert.equal(await call('click', 'ambiguous.json', '#duplicate'), 'failed');
    assert.match(await readFile(join(root, 'ambiguous.json'), 'utf8'), /selector-ambiguous/);
    await assert.rejects(call('click', 'before.json', '#current'), /EEXIST/);
    assert.equal(await call('click', 'failure.json', '#obsolete'), 'failed');
    const raw = await readFile(join(root, 'failure.json'), 'utf8');
    assert.ok(!raw.includes(token) && !raw.includes(grant.authorizationId));
    const failed = JSON.parse(raw) as {
      action: { stepId: string };
      elements: { tag: string; text: string; selector: string }[];
      events: { stepId: string; kind: string }[];
    };
    assert.ok(failed.events.some((e) => e.stepId === failed.action.stepId && e.kind === 'failed'));
    const matches = failed.elements.filter((e) => e.tag === 'BUTTON' && e.text === '加载订单');
    assert.equal(matches.length, 1);
    assert.equal(await call('click', 'corrected.json', matches[0].selector), 'succeeded');
    await studio
      .current()
      .page.waitForFunction(
        () => document.querySelector('h2')?.textContent === '按商品或订单汇总？',
      );
    assert.equal(await call('inspect', 'observed.json'), 'observed');
    const observed = JSON.parse(await readFile(join(root, 'observed.json'), 'utf8')) as {
      elements: { text: string }[];
      events: { stepId: string; kind: string; url?: string; text?: string; status?: number }[];
    };
    const { action } = JSON.parse(await readFile(join(root, 'corrected.json'), 'utf8')) as {
      action: { stepId: string };
    };
    assert.notEqual(action.stepId, failed.action.stepId);
    const events = observed.events.filter((e) => e.stepId === action.stepId);
    assert.ok(
      events.some((e) => e.kind === 'response' && e.url === origin + '/data' && e.status === 200),
    );
    assert.ok(events.some((e) => e.kind === 'console' && e.text === 'loaded'));
    assert.ok(observed.elements.some((e) => e.text === '按商品或订单汇总？'));
    assert.equal(await call('business-stop', 'stop.json'), 'business-ambiguity');
    assert.equal(studio.state().session?.controller, 'human');
    await assert.rejects(call('click', 'stale.json', '#current'), /HTTP/);
    assert.equal(await readFile(join(root, 'failure.json'), 'utf8'), raw);
  },
);

test('navigation after accepting a click preserves the job identity and never replays it', async ({
  onTestFinished,
}) => {
  const parent = resolve('output/debug-synthetic');
  await mkdir(parent, { recursive: true });
  const root = await mkdtemp(join(parent, 'navigation-'));
  const page = { pageId: 'page', targetId: 'target', generation: 1, url: 'http://127.0.0.1/path' };
  let clicks = 0;
  const api = await startApi({
    root,
    instanceId: 'synthetic',
    dispatch: async (method) => {
      if (method === 'pages') return { items: [page] };
      if (method === 'debugEvents') return { ...page, latest: 0 };
      if (method === 'snapshot') {
        if (clicks) throw Object.assign(Error('stale generation'), { status: 409 });
        return { ...page, elements: [{ selector: '#go' }], outputTruncated: false };
      }
      if (method === 'action') {
        clicks++;
        return { completion: 'command-completed' };
      }
      if (method === 'jobAccess') return {};
      throw Error('unexpected method ' + method);
    },
  });
  onTestFinished(() => api.close());
  const binding = join(root, 'target.json');
  await writeFile(
    binding,
    JSON.stringify({
      ...page,
      instanceId: 'synthetic',
      authorizationId: 'auth',
      projectId: 'project',
      profileId: 'profile',
      sessionId: 'session',
      leaseEpoch: 1,
      origin: 'http://127.0.0.1',
    }),
  );
  const file = join(root, 'attempt.json');
  await assert.rejects(debug(['click', api.connectionFile, binding, file, '#go']), /HTTP 409/);
  const record = JSON.parse(await readFile(file, 'utf8')) as {
    status: string;
    replay: boolean;
    action: { jobId: string; status: string; stepId: string };
  };
  assert.equal(record.status, 'incomplete');
  assert.equal(record.replay, false);
  assert.ok(record.action.jobId && record.action.stepId);
  assert.equal(record.action.status, 'succeeded');
  assert.equal(clicks, 1);
});
