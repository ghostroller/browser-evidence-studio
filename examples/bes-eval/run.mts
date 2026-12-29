import { fork, execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { fixtureOrders, startFixture } from '../../test/fixtures/site/index.ts';
import { generate, grade, siteRows } from './oracle.mts';

const here = import.meta.dirname;
export const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
let available = Promise.resolve();

if (import.meta.main) {
  const [
    script,
    prompt = join(here, 'prompt.md'),
    tutorial = join(here, 'tutorial.md'),
    variant = 'duplicate',
  ] = process.argv.slice(2);
  if (
    !['duplicate', 'normal', 'missing', 'empty-middle'].includes(variant) ||
    process.argv.length > 6
  )
    throw Error('Usage: run.mts [script [prompt [tutorial [variant]]]]');
  const { dir, evidence } = await evaluate({
    source: await readFile(script ?? resolve(here, '../orders/run.mjs')),
    prompt: await readFile(prompt),
    tutorial: await readFile(tutorial),
    variant,
    kind: script ? 'explicit-path' : 'repository-example',
  });
  const { runId, pass, failures, pages } = evidence;
  console.log({ dir, runId, pass, failures, pages });
  if (!pass) process.exitCode = 1;
}

type Trial = {
  source: Buffer;
  prompt: Buffer;
  tutorial: Buffer;
  variant: string;
} & (
  | {
      kind: 'explicit-path' | 'repository-example' | 'blind' | 'development';
      entry?: 'collect';
      worker?: never;
    }
  | {
      kind: 'bes-worker';
      entry: 'collect';
      worker: (
        page: import('puppeteer-core').Page,
        input: { baseUrl: string; variant: string },
      ) => Promise<unknown>;
    }
);
// The fixture reads the module's live array. Serialize users of that array even
// when a caller imports the harness and runs several trials in one process.
export function evaluate(input: Trial) {
  const run = available.then(() => executeTrial(input));
  available = run.then(
    () => {},
    () => {},
  );
  return run;
}
async function executeTrial({ source, prompt, tutorial, variant, kind, entry, worker }: Trial) {
  const dir = await mkdtemp(join(tmpdir(), 'bes-order-'));
  const file = join(dir, 'candidate.mjs');
  if (kind !== 'bes-worker') await writeFile(file, source, { flag: 'wx' });
  const answer = kind === 'development' ? null : generate();
  const teachingRows = fixtureOrders.slice();
  const pages = new Set<number>();
  const started = Date.now();
  const failures: string[] = [];
  const report = {
    caseId: 'ORDER-001',
    runId: randomUUID(),
    executionId: randomUUID(),
    variant,
    started: new Date(started),
    node: process.version,
    head: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', cwd: here }).trim(),
    kind,
    entry,
    harness: await Promise.all(
      [
        'run.mts',
        ...(kind === 'bes-worker'
          ? ['blind.mts', '../../test/unit/mcp-blind.test.ts', '../../test/unit/mcp-worker.ts']
          : ['candidate.mts']),
        'oracle.mts',
        '../../test/fixtures/site/index.ts',
        ...(kind === 'blind' || kind === 'development' ? ['blind.mts'] : []),
      ].map(async (name) => ({ name, sha256: hash(await readFile(resolve(here, name))) })),
    ),
    script: hash(source),
    prompt: hash(prompt),
    tutorial: hash(tutorial),
    lock: hash(await readFile(resolve(here, '../../pnpm-lock.yaml'))),
    dataset: hash(JSON.stringify(answer ?? teachingRows)),
    browser: '',
    failures,
    sourceVerification: 'unassessed',
  };
  function execute(endpoint: string, url: string) {
    return new Promise<unknown>((accept, reject) => {
      const child = fork(
        join(here, 'candidate.mts'),
        [file, endpoint, url, variant, entry ?? 'run'],
        {
          cwd: dir,
          timeout: 60000,
          execArgv: [],
          env: { SystemRoot: process.env.SystemRoot, TEMP: dir, TMP: dir, TMPDIR: dir },
          stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        },
      );
      let result: unknown;
      let failure: string | undefined;
      child.on('message', (message: unknown) => {
        if (message && typeof message === 'object' && 'result' in message) result = message.result;
        if (
          message &&
          typeof message === 'object' &&
          'failure' in message &&
          typeof message.failure === 'string'
        )
          failure = message.failure;
      });
      child.once('error', reject);
      child.once('close', (code, signal) =>
        code === 0 ? accept(result) : reject(Error(failure ?? String(signal ?? code))),
      );
    });
  }

  let stage = 'environment';
  let result: unknown;
  let browser: Awaited<ReturnType<typeof puppeteer.launch>> | undefined;
  let site: Awaited<ReturnType<typeof startFixture>> | undefined;
  let failureMessage: string | undefined;
  const network: { path: string; status: number }[] = [];
  let scene: unknown;
  let page: import('puppeteer-core').Page | undefined;
  try {
    const executablePath = process.env.BROWSER_EXECUTABLE_PATH;
    if (!executablePath) throw Error('Set BROWSER_EXECUTABLE_PATH');
    if (answer) fixtureOrders.splice(0, fixtureOrders.length, ...siteRows(answer));
    site = await startFixture();
    const origin = site.url;
    browser = await puppeteer.launch({ executablePath, headless: true });
    report.browser = await browser.version();
    [page] = await browser.pages();
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      const allowed = new URL(request.url()).origin === origin;
      if (!allowed) failures.push('outside-fixture');
      void (allowed ? request.continue() : request.abort()).catch(() => {
        failures.push('interception');
      });
    });
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (!answer && url.origin === origin && network.length < 64)
        network.push({ path: url.pathname.slice(0, 160), status: response.status() });
      if (
        response.ok() &&
        url.origin === origin &&
        url.pathname === '/api/orders' &&
        url.searchParams.get('variant') === variant
      )
        pages.add(Number(url.searchParams.get('page')));
    });
    stage = 'execution';
    result =
      kind === 'bes-worker'
        ? await worker(page, { baseUrl: origin, variant })
        : await execute(browser.wsEndpoint(), origin);
    if (answer) {
      stage = 'oracle';
      failures.push(...grade(answer, result));
      if (![1, 2, 3].every((n) => pages.has(n))) failures.push('missing-page-evidence');
    }
  } catch (error) {
    failures.push(stage);
    failureMessage = error instanceof Error ? error.message : 'Unknown failure';
    if (kind === 'explicit-path' || kind === 'repository-example') console.error(error);
  } finally {
    if (!answer && page && site) {
      try {
        if (new URL(page.url()).origin !== site.url) throw Error('Not at the development site');
        scene = await page.evaluate(() => ({
          path: location.pathname.slice(0, 160),
          controls: Array.from(document.querySelectorAll('h1,h2,a,button,[role],img,section [id]'))
            .filter((el) => el.getClientRects().length)
            .slice(0, 40)
            .map((el) => ({
              tag: el.localName,
              label: (el.getAttribute('alt') ?? el.textContent ?? '').trim().slice(0, 80),
              id: el.id.slice(0, 80),
              matches: el.id ? document.querySelectorAll('#' + CSS.escape(el.id)).length : null,
              disabled: el.matches(':disabled'),
            })),
        }));
      } catch {
        failures.push('scene-unavailable');
      }
    }
    for (const close of [() => browser?.close(), () => site?.close()]) {
      try {
        await close();
      } catch (error) {
        failures.push('cleanup');
        console.error(error);
      }
    }
    if (answer) fixtureOrders.splice(0, fixtureOrders.length, ...teachingRows);
  }
  const pass = answer ? failures.length === 0 : null;
  const diagnosis = answer
    ? undefined
    : {
        executionId: report.executionId,
        script: report.script,
        network,
        scene,
        failure: stage === 'execution' ? failureMessage : undefined,
      };
  const evidence = {
    ...report,
    pages: [...pages],
    durationMs: Date.now() - started,
    pass,
    result,
    failureMessage,
    diagnosis,
  };
  await writeFile(join(dir, 'report.json'), JSON.stringify(evidence, null, 2), { flag: 'wx' });
  return { dir, evidence };
}
