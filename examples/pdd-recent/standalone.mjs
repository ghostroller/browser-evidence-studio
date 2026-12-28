import { randomUUID, createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile, appendFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import puppeteer from 'puppeteer-core';
import { acquireToolchainLease, verifyBuildManifest } from '../../scripts/toolchain-state.mjs';
import { readRecentOrders, validateSample } from './orders.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const executablePath =
  process.env.BROWSER_EXECUTABLE_PATH ||
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const origin = 'https://mobile.pinduoduo.com';
const ordersUrl = origin + '/orders.html?type=0';
const lease = await acquireToolchainLease(root, { mode: 'read' });
const controller = new AbortController();
const cancel = () => controller.abort();
const unwatch = lease.onLost(cancel);
process.on('SIGINT', cancel);
process.on('SIGTERM', cancel);
let browser, context, output;
let phase = 'verify-build';
let reason = 'unknown';
let failure = false;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function collect(page, signal) {
  phase = 'login';
  const response = await page.goto(origin + '/login.html', {
    waitUntil: 'domcontentloaded',
    timeout: 35000,
  });
  if (!response?.ok()) {
    reason = 'login-http-' + (response?.status() ?? 'missing');
    throw Error(reason);
  }
  let attempted = false;
  let lastState = '';
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    if (page.isClosed()) {
      reason = 'window-closed';
      throw Error(reason);
    }
    const url = new URL(page.url());
    let state = 'manual-navigation';
    if (url.origin === origin) {
      if (url.pathname === '/login.html') {
        state = 'manual-login';
      } else if (url.pathname === '/index.html' && !attempted) {
        // Wait for the site's normal navigation after the user's own sign-in.
        const ready = await page
          .evaluate(() => document.readyState === 'complete' && !!document.querySelector('#main'))
          .catch(() => false);
        if (ready) {
          attempted = true;
          phase = 'orders';
          const res = await page.goto(ordersUrl, { waitUntil: 'domcontentloaded', timeout: 35000 });
          if (!res?.ok()) {
            reason = 'orders-http-' + (res?.status() ?? 'missing');
            throw Error(reason);
          }
          continue;
        }
      } else if (url.pathname === '/orders.html') {
        phase = 'orders';
        const sample = await page.evaluate(readRecentOrders).catch(() => null);
        if (validateSample(sample)) {
          // Re-read from the same visible page, never fetch a second list.
          await delay(850, undefined, { signal });
          const current = await page.evaluate(readRecentOrders);
          if (
            validateSample(current) &&
            JSON.stringify(current.records) === JSON.stringify(sample.records)
          ) {
            signal.throwIfAborted();
            return current.records;
          }
          state = 'changing';
        } else {
          state = [
            'empty-unconfirmed',
            'wrong-list',
            'wrong-page',
            'ambiguous',
            'unavailable',
            'malformed',
          ].includes(sample?.state)
            ? sample.state
            : 'loading';
        }
      }
    }
    if (state !== lastState) {
      console.info('PDD_STATE', state);
      lastState = state;
    }
    await delay(1000, undefined, { signal });
  }
  reason = 'timeout-' + lastState;
  throw Error(reason);
}

try {
  const build = verifyBuildManifest(root, { target: 'electron' });
  const { createStepRunner } = await import('../../.vite/build/portable-runner.mjs');
  const executionId = randomUUID();
  const base = path.join(root, 'output');
  await mkdir(base, { recursive: true });
  output = await mkdtemp(path.join(base, 'pdd-recent-'));
  console.info('PDD_OUTPUT', output);
  phase = 'launch';
  browser = await puppeteer.launch({
    executablePath,
    headless: false,
    defaultViewport: null,
    pipe: true,
    handleSIGINT: false,
    handleSIGTERM: false,
  });
  context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.bringToFront();
  page.once('close', cancel);
  const steps = createStepRunner({
    executionId,
    signal: controller.signal,
    interrupt: async () => {
      if (!page.isClosed()) await page.close();
    },
    save: async ({ identity, state, occurredAt }) => {
      await appendFile(
        path.join(output, 'steps.jsonl'),
        JSON.stringify({ identity, state, occurredAt }) + '\n',
      );
    },
  });
  const result = await steps.run({
    stepId: 'orders.recent',
    timeoutMs: 680000,
    run: ({ signal }) => collect(page, signal),
    commit: async (records, { identity, signal }) => {
      signal.throwIfAborted();
      phase = 'write';
      const document = {
        identity,
        observedAt: new Date().toISOString(),
        source: ordersUrl,
        scope:
          '全部订单列表前 3 笔以内，按列表顺序。时间为 UTC，金额为列表展示金额（元），非实付证明。',
        records,
      };
      const file = path.join(output, 'orders.json');
      const bytes = JSON.stringify(document, null, 2) + '\n';
      await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
      const saved = await readFile(file);
      if (
        hash(bytes) !== hash(saved) ||
        !validateSample({ state: 'ready', records: JSON.parse(saved).records })
      )
        throw Error('readback');
      await writeFile(
        path.join(output, 'receipt.json'),
        JSON.stringify(
          {
            executionId,
            rows: records.length,
            sha256: hash(saved),
            manifestSha256: build.manifestSha256,
            stablePageRead: true,
            readBack: true,
            independentValidation: false,
          },
          null,
          2,
        ) + '\n',
        { flag: 'wx' },
      );
    },
  });
  page.off('close', cancel);
  if (result.status !== 'succeeded') {
    const message = result.error?.message ?? '';
    reason =
      message.match(/net::ERR_[A-Z_]+/)?.[0] ?? (controller.signal.aborted ? 'cancelled' : reason);
    throw Error('step failed');
  }
  console.info('PDD_SAVED', result.value.length);
} catch (error) {
  failure = true;
  reason = (error instanceof Error ? error.message.match(/net::ERR_[A-Z_]+/)?.[0] : null) ?? reason;
  console.error('PDD_FAILED', phase, reason);
} finally {
  for (const [name, close] of [
    ['context', () => context?.close()],
    ['browser', () => browser?.close()],
    [
      'lease',
      () => {
        unwatch();
        lease.release();
      },
    ],
  ]) {
    try {
      await close();
    } catch {
      failure = true;
      console.error('PDD_CLOSE_FAILED', name);
    }
  }
  process.off('SIGINT', cancel);
  process.off('SIGTERM', cancel);
  if (failure) process.exitCode = 1;
}
