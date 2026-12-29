import { expect, test, vi } from 'vitest';
import { checkJdHomepage, sampleJdHomepage } from '../../scripts/check-jd-homepage.ts';

const home = 'https://www.jd.com/?fixture=not-for-output';
const passport = 'https://passport.jd.com/new/login.aspx?fixture=not-for-output';
const signedIn = 'account-and-logout';
const signedOut = 'sign-in';

function fixturePage(read: () => Promise<unknown>, url = home) {
  return { url: () => url, evaluate: read, on: vi.fn(), off: vi.fn() };
}

test('passport QR, lookalike sites and business pages cannot establish or disprove homepage login', async () => {
  for (const url of [
    passport,
    'https://www.jd.com.invalid/',
    'https://www.jd.com/orders',
    'http://www.jd.com/',
    'https://m.jd.com/',
  ]) {
    const page = fixturePage(
      vi.fn(async () => signedOut),
      url,
    );
    expect(await checkJdHomepage(page)).toEqual({ status: 'unknown', reason: 'outside-homepage' });
    expect(page.evaluate).not.toHaveBeenCalled();
    expect(page.off).toHaveBeenCalledWith(...page.on.mock.calls[0]);
  }
});

test('the last five observations must agree, with no raw page result in diagnostics', async () => {
  vi.useFakeTimers();
  try {
    const observe = async (initial: string, end: unknown, split = 4) => {
      let count = 0;
      const page = fixturePage(async () => (count++ < split ? initial : end));
      const result = checkJdHomepage(page);
      await vi.runAllTimersAsync();
      expect(count).toBe(9);
      expect(page.off).toHaveBeenCalledWith(...page.on.mock.calls[0]);
      return result;
    };
    expect(await observe(signedOut, signedIn)).toEqual({ status: 'verified', reason: signedIn });
    expect(await observe(signedIn, 'background-account-and-logout')).toEqual({
      status: 'verified',
      reason: 'background-account-and-logout',
    });
    expect(await observe('inconclusive', signedOut)).toEqual({
      status: 'expired',
      reason: signedOut,
    });
    expect(await observe(signedIn, 'challenge')).toEqual({
      status: 'verification',
      reason: 'challenge',
    });
    expect(await observe(signedIn, signedOut, 7)).toEqual({
      status: 'unknown',
      reason: 'unstable',
    });
    expect(await observe(signedIn, { account: 'not-for-output' })).toEqual({
      status: 'unknown',
      reason: 'inconclusive',
    });
  } finally {
    vi.useRealTimers();
  }
});

test('even a same-URL main-frame reload invalidates the sample, and exception messages never escape', async () => {
  const page = fixturePage(async () => {
    page.on.mock.calls[0][1]({ parentFrame: () => null });
    return signedIn;
  });
  expect(await checkJdHomepage(page)).toEqual({ status: 'unknown', reason: 'page-changed' });
  expect(
    await checkJdHomepage(
      fixturePage(async () => {
        throw Error(home);
      }),
    ),
  ).toEqual({ status: 'unknown', reason: 'read-failed' });
});

test.runIf(process.env.BES_LOGIN_TEST_BROWSER)(
  'offline Chromium renders real layout, hidden prompts and zero-size background views',
  async () => {
    const { default: puppeteer } = await import('puppeteer-core');
    const browser = await puppeteer.launch({
      headless: true,
      executablePath: process.env.BES_LOGIN_TEST_BROWSER,
      args: [
        '--disable-background-networking',
        '--no-proxy-server',
        '--host-resolver-rules=MAP * ~NOTFOUND',
      ],
    });
    try {
      const page = await browser.newPage();
      // All requests are fulfilled in memory. DNS is disabled, and Chromium is offline.
      await page.setOfflineMode(true);
      await page.setRequestInterception(true);
      page.on('request', async (req) => {
        if (req.isNavigationRequest())
          await req.respond({
            status: 200,
            contentType: 'text/html; charset=utf-8',
            body: '<!doctype html><body></body>',
          });
        else await req.abort();
      });
      const account =
        '<li class="shortcut_btn"><span><a class="nickname">private-fixture</a></span></li>';
      const logout = '<p class="login_area"><span><a class="user_logout">退出</a></span></p>';
      const login = '<li class="shortcut_btn"><a>你好，请登录</a></li>';
      const challenge = '<div role="dialog"><span>请完成安全验证</span></div>';
      const sample = async (html: string) => {
        await page.setContent('<!doctype html><body>' + html + '</body>');
        return page.evaluate(sampleJdHomepage);
      };
      await page.goto(passport);
      expect(await sample('<p>扫码登录</p>' + login)).toBe('outside-homepage');
      await page.goto(home);
      expect(await sample(login)).toBe(signedOut);
      expect(await sample(account)).toBe('inconclusive');
      expect(await sample(logout)).toBe('inconclusive');
      expect(await sample(account + logout + login)).toBe('inconclusive');
      expect(await sample(account + logout + challenge)).toBe('challenge');
      expect(await sample(account + logout + '<iframe title="安全验证" hidden></iframe>')).toBe(
        signedIn,
      );
      expect(
        await sample(
          account + logout + '<div style="position:fixed;inset:0;background:white"></div>',
        ),
      ).toBe('inconclusive');
      for (const style of [
        'display:none',
        'visibility:hidden',
        'opacity:0',
        'position:absolute;left:-9999px',
        'height:0;overflow:hidden',
      ]) {
        expect(
          await sample(
            account + logout + '<div style="' + style + '">' + challenge + login + '</div>',
          ),
        ).toBe(signedIn);
        expect(await sample(account + '<div style="' + style + '">' + logout + '</div>')).toBe(
          'inconclusive',
        );
      }
      await page.evaluate(() => {
        for (const key of ['innerWidth', 'innerHeight'])
          Object.defineProperty(window, key, { value: 0 });
        Object.defineProperty(document, 'hidden', { value: true });
      });
      expect(await sample(login)).toBe('inconclusive');
      expect(await sample(account + logout + challenge)).toBe('inconclusive');
      expect(await sample(account + '<div style="opacity:0">' + logout + '</div>')).toBe(
        'inconclusive',
      );
      expect(
        await sample(account + '<div style="height:0;overflow:hidden">' + logout + '</div>'),
      ).toBe('inconclusive');
      expect(await sample(account + logout + '<div class="verify-wrap">请完成验证</div>')).toBe(
        'inconclusive',
      );
      expect(await sample(account + logout)).toBe('background-account-and-logout');
      expect(await checkJdHomepage(page)).toEqual({
        status: 'verified',
        reason: 'background-account-and-logout',
      });
    } finally {
      await browser.close();
    }
  },
);
