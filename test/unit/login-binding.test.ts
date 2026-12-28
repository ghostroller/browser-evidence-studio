import { expect, test, vi } from 'vitest';
import { mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import {
  WorkspaceManagement,
  type WorkspaceManagementHost,
} from '@/main/services/workspace-management';
import { loginForRun, type LoginBinding } from '@/shared/login-binding';
import { checkTaskLogin, loginNotice } from '@/runner/login-check';

const entry = 'https://orders.example.test/list';
const binding: LoginBinding = {
  profileId: 'one',
  account: 'A',
  entry,
  configRevision: 0,
  directory: 'task',
};
const page = { url: () => entry };
test('two environments, durable choice, no changes to legacy profile storage', async () => {
  await mkdir('output/login-tests', { recursive: true });
  const root = await mkdtemp(path.resolve('output/login-tests/case-'));
  const host: WorkspaceManagementHost = {
    root,
    projects: [{ id: 'p', name: 'test', objective: '', createdAt: '', scriptDirectory: 'task' }],
    profiles: ['one', 'two'].map((id) => ({
      id,
      name: id,
      projectId: 'p',
      loginStatus: 'unknown',
      storageRef: 'existing-' + id,
    })),
    state: () => ({}),
  };
  const original = structuredClone(host.profiles);
  const manager = new WorkspaceManagement(host);
  await manager.init();
  const run = (id: string, mode = 'from-start-validation') =>
    loginForRun(host.projects[0], host.profiles, id, 'task', mode);
  expect(run('two')).toBeUndefined();
  await manager.updateProject({
    projectId: 'p',
    operationId: 'bind',
    expectedRevision: 0,
    loginBinding: { entry, account: 'A', profileId: 'one' },
  });
  await new WorkspaceManagement(host).init();
  expect(run('one')).toEqual(binding);
  expect(() => run('two')).toThrow(/不符/);
  expect(() => run('one', 'current-page-test')).toThrow(/新开/);
  await manager.updateProject({
    projectId: 'p',
    operationId: 'switch',
    expectedRevision: 1,
    loginBinding: { entry, profileId: 'two' },
  });
  expect(run('two')?.account).toBeUndefined();
  expect(() => run('one')).toThrow();
  expect(host.profiles).toEqual(original);
  host.profiles[1].configRevision = 1;
  expect(() => run('two')).toThrow(/重新绑定/);
});
test.each(['expired', 'verification'])(
  'fails immediately on %s before or after business',
  async (status) => {
    const check = vi.fn().mockResolvedValue({ status });
    await expect(checkTaskLogin(binding, page, check)).rejects.toThrow(/本人.*重跑/);
    expect(check).toHaveBeenCalledTimes(1);
    expect(
      loginNotice(
        'Error: ' +
          (status === 'expired' ? '登录已过期。' : '需要人工验证。') +
          '请本人在绑定环境的官方页面重新登录或完成验证，再从业务入口新开页面重跑。',
      ),
    ).toContain('重跑');
    expect(loginNotice('Error: private details')).toBeUndefined();
  },
);
test('identity must come from task and stay stable even without a hint', async () => {
  const check = async () => ({ status: 'verified', account: 'A' });
  expect(await checkTaskLogin(binding, page, check)).toBe('A');
  await expect(checkTaskLogin(binding, page, undefined)).rejects.toThrow(/checkLogin/);
  await expect(checkTaskLogin(binding, page, () => ({ status: 'verified' }))).rejects.toThrow(
    /身份不明/,
  );
  await expect(
    checkTaskLogin(binding, page, () => ({ status: 'verified', account: 'B' })),
  ).rejects.toThrow(/不符/);
  await expect(
    checkTaskLogin({ ...binding, account: undefined }, page, check, 'B'),
  ).rejects.toThrow(/不符/);
  await expect(
    checkTaskLogin(binding, { url: () => 'https://other.example.test' }, check),
  ).rejects.toThrow(/来源不符/);
  expect(await checkTaskLogin(undefined, page, undefined)).toBeUndefined();
});

test.runIf(process.env.BES_LOGIN_TEST_BROWSER)(
  'synthetic browser contexts isolate identity, expire and recover on a fresh page',
  async () => {
    const { createServer } = await import('node:http');

    const { default: puppeteer } = await import('puppeteer-core');
    const server = createServer((_req, res) => {
      res.setHeader('Content-Type', 'text/html');
      res.end(`<button id="A" onclick="localStorage.user='A'">A</button>
 <button id="B" onclick="localStorage.user='B'">B</button>
 <button id="logout" onclick="localStorage.removeItem('user')">Log out</button>
 <output></output><script>document.querySelector('output').textContent=localStorage.user||'expired'</script>`);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });

    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw Error('missing port');
      const task = { ...binding, entry: 'http://127.0.0.1:' + address.port + '/orders' };
      const browser = await puppeteer.launch({
        executablePath: process.env.BES_LOGIN_TEST_BROWSER,
        headless: true,
        protocolTimeout: 5000,
        timeout: 8000,
        args: ['--disable-background-networking', '--no-first-run'],
      });
      try {
        const first = await browser.createBrowserContext(),
          second = await browser.createBrowserContext();
        const open = async (context: typeof first) => {
          const page = await context.newPage();
          await page.goto(task.entry, { timeout: 5000 });
          return page;
        };
        const check = async (page: import('puppeteer-core').Page) => {
          const account = await page.$eval('output', (el) => el.textContent);
          return { status: account === 'expired' ? 'expired' : 'verified', account };
        };
        const a = await open(first),
          b = await open(second);
        await a.bringToFront();
        await a.click('#A');
        await b.bringToFront();
        await b.click('#B');
        const run = await open(first);
        expect(await checkTaskLogin(task, run, check)).toBe('A');
        await expect(checkTaskLogin(task, await open(second), check)).rejects.toThrow(/账号不符/);
        await a.bringToFront();
        await a.click('#logout');
        await run.bringToFront();
        await run.reload({ timeout: 5000 });
        await expect(checkTaskLogin(task, run, check, 'A')).rejects.toThrow(/过期/);
        await a.bringToFront();
        await a.click('#A');
        expect(await checkTaskLogin(task, await open(first), check)).toBe('A');
        expect(await run.$eval('output', (el) => el.textContent)).toBe('expired');
      } finally {
        await browser.close();
      }
    } finally {
      server.close();
    }
  },
);
