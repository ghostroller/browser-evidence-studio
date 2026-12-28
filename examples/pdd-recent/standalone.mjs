import { randomUUID, createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile, appendFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import puppeteer from 'puppeteer-core';
import { acquireToolchainLease, verifyBuildManifest } from '../../scripts/toolchain-state.mjs';
import { collectRecentOrders, ordersUrl, validateSample } from './orders.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const executablePath =
  process.env.BROWSER_EXECUTABLE_PATH ||
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const interactive = !!process.stdin.isTTY && !process.argv.includes('--unattended');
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

async function confirmLogin(state, signal) {
  console.info('PDD_STATE', state);
  if (state === 'login-expired') console.info('读取期间登录失效，已丢弃未完成的首屏样本。');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(
      '本次尚未完成。请在专用窗口核对拼多多官网并由本人登录。完成后回到终端输入 retry 再按回车，从全部订单入口重试一次。其他输入退出，请勿输入账号或验证码。\n',
      { signal: AbortSignal.any([signal, AbortSignal.timeout(8 * 60_000)]) },
    );
    return answer.trim() === 'retry';
  } catch (error) {
    if (signal.aborted) throw error;
    return false;
  } finally {
    rl.close();
  }
}

async function collect(page, signal) {
  phase = 'orders';
  const sample = await collectRecentOrders(page, {
    signal,
    expectedUid: process.env.PDD_EXPECTED_UID,
    confirmLogin: interactive ? confirmLogin : undefined,
  });
  if (validateSample(sample)) return sample.records;
  reason = sample.state === 'ready' ? 'malformed' : sample.state;
  if (
    ['login-required', 'login-expired', 'login-not-confirmed', 'login-page-unavailable'].includes(
      reason,
    )
  ) {
    console.error(
      '本次未完成。请在交互式终端重新运行 pnpm run example:pdd-recent，在专用窗口由本人登录后按提示重试。',
    );
  }
  if (reason === 'account-unknown' || reason === 'account-mismatch')
    console.error('无法确认当前账号与指定 UID 一致，已停止。请由本人核对登录账号和 UID。');
  if (reason === 'invalid-expected-uid')
    console.error('PDD_EXPECTED_UID 必须是 1 至 32 位不以 0 开头的数字。');
  if (
    [
      'empty-unconfirmed',
      'wrong-page',
      'wrong-list',
      'unavailable',
      'malformed',
      'page-changed',
      'list-changed',
      'ambiguous',
    ].includes(reason)
  )
    console.error('无法确认全部订单首屏，未按空订单处理。请核对页面状态或站点结构。');
  if (reason === 'empty-confirmed') console.info('全部订单页明确显示暂无订单，未导出订单。');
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
  controller.signal.throwIfAborted();
  browser = await puppeteer.launch({
    executablePath,
    headless: !interactive,
    defaultViewport: null,
    pipe: true,
    handleSIGINT: false,
    handleSIGTERM: false,
  });
  context = await browser.createBrowserContext();
  const page = await context.newPage();
  if (interactive) await page.bringToFront();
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
