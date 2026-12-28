import { fork, execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { fixtureOrders, startFixture } from '../../test/fixtures/site/index.ts';
import { generate, grade, siteRows } from './oracle.mts';

const here = import.meta.dirname;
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
const dir = await mkdtemp(join(tmpdir(), 'bes-order-'));
const file = join(dir, 'candidate.mjs');
const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const source = await readFile(script ?? resolve(here, '../orders/run.mjs'));
await writeFile(file, source, { flag: 'wx' });
const answer = generate();
fixtureOrders.splice(0, fixtureOrders.length, ...siteRows(answer));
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
  kind: script ? 'explicit-path' : 'repository-example',
  harness: await Promise.all(
    ['run.mts', 'candidate.mts', 'oracle.mts', '../../test/fixtures/site/index.ts'].map(
      async (name) => ({ name, sha256: hash(await readFile(resolve(here, name))) }),
    ),
  ),
  script: hash(source),
  prompt: hash(await readFile(prompt)),
  tutorial: hash(await readFile(tutorial)),
  lock: hash(await readFile(resolve(here, '../../pnpm-lock.yaml'))),
  dataset: hash(JSON.stringify(answer)),
  browser: '',
  failures,
  sourceVerification: 'unassessed',
};
function execute(endpoint: string, url: string) {
  return new Promise<unknown>((accept, reject) => {
    const child = fork(join(here, 'candidate.mts'), [file, endpoint, url, variant], {
      cwd: dir,
      timeout: 60000,
      execArgv: [],
    });
    let result: unknown;
    child.on('message', (message: unknown) => {
      if (message && typeof message === 'object' && 'result' in message) result = message.result;
    });
    child.once('error', reject);
    child.once('close', (code, signal) =>
      code === 0 ? accept(result) : reject(Error(String(signal ?? code))),
    );
  });
}

let stage = 'environment';
let result: unknown;
let browser: Awaited<ReturnType<typeof puppeteer.launch>> | undefined;
let site: Awaited<ReturnType<typeof startFixture>> | undefined;
try {
  const executablePath = process.env.BROWSER_EXECUTABLE_PATH;
  if (!executablePath) throw Error('Set BROWSER_EXECUTABLE_PATH');
  site = await startFixture();
  const origin = site.url;
  browser = await puppeteer.launch({ executablePath, headless: true });
  report.browser = await browser.version();
  const [page] = await browser.pages();
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (
      response.ok() &&
      url.origin === origin &&
      url.pathname === '/api/orders' &&
      url.searchParams.get('variant') === variant
    )
      pages.add(Number(url.searchParams.get('page')));
  });
  stage = 'execution';
  result = await execute(browser.wsEndpoint(), origin);
  stage = 'oracle';
  failures.push(...grade(answer, result));
  if (![1, 2, 3].every((n) => pages.has(n))) failures.push('missing-page-evidence');
} catch (error) {
  failures.push(stage);
  console.error(error);
} finally {
  for (const close of [() => browser?.close(), () => site?.close()]) {
    try {
      await close();
    } catch (error) {
      failures.push('cleanup');
      console.error(error);
    }
  }
}
const pass = failures.length === 0;
const evidence = { ...report, pages: [...pages], durationMs: Date.now() - started, pass, result };
await writeFile(join(dir, 'report.json'), JSON.stringify(evidence, null, 2), { flag: 'wx' });
console.log({ dir, runId: report.runId, pass, failures, pages: [...pages] });
if (!pass) process.exitCode = 1;
