import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { collectRecentOrders, ordersUrl, readRecentOrders, validateSample } from './orders.mjs';

function sample(
  rows,
  {
    type = '0',
    route = '/orders.html?type=0',
    inline = false,
    userInfo,
    expectedUid,
    extra = {},
    visible = '',
  } = {},
) {
  const rawData = { userInfo, ordersStore: { ...extra, type, initOdersList: { 0: rows } } };
  const result = runInNewContext('(' + readRecentOrders.toString() + ')(expectedUid)', {
    expectedUid,
    window: inline ? {} : { rawData },
    document: {
      body: { innerText: visible },
      scripts: inline ? [{ textContent: 'window.rawData = ' + JSON.stringify(rawData) + ';' }] : [],
    },
    location: new URL('https://mobile.pinduoduo.com' + route),
    URLSearchParams,
  });
  return JSON.parse(JSON.stringify(result));
}

const row = (id) => ({
  order_sn: 'private-' + id,
  order_time: 1700000000,
  order_status_prompt: '交易成功',
  display_amount: 0,
  order_amount: 3100,
  address: 'private-address',
  order_goods: [{ goods_name: '样品', goods_number: 2 }],
});

test('preserves first three in page order with no identifier, extra fields, or fourth item', () => {
  const data = sample([
    row(1),
    { ...row(2), display_amount: null },
    { ...row(3), order_goods: null, display_amount: 1299 },
    { ...row(4), order_status_prompt: 'fourth' },
  ]);
  assert.ok(validateSample(data));
  assert.deepEqual(
    data.records.map((r) => [r.position, r.listAmountCny, r.quantity]),
    [
      [1, '0.00', 2],
      [2, '31.00', 2],
      [3, '12.99', null],
    ],
  );
  assert.equal(data.records[1].amountSource, 'order_amount');
  assert.doesNotMatch(JSON.stringify(data), /private|fourth/);
  data.records[0].address = 'unwanted';
  assert.equal(validateSample(data), false);
});
test('reads original inline list when the global is gone and preserves missing money', () => {
  const data = sample([{ ...row(1), display_amount: undefined, order_amount: null }], {
    inline: true,
  });
  assert.ok(validateSample(data));
  assert.equal(data.records[0].listAmountCny, null);
});
test('rejects login, filtered, ambiguous, missing and unconfirmed empty lists', () => {
  for (const data of [
    sample([row(1)], { route: '/login.html' }),
    sample([row(1)], { type: '2' }),
    sample([row(1), row(1)]),
    sample(null),
    sample([]),
  ]) {
    assert.equal(validateSample(data), false);
  }
});

test('distinguishes personal sign-in, unknown pages and explicit empty evidence', () => {
  assert.equal(sample([row(1)], { route: '/login.html' }).state, 'login-required');
  assert.equal(sample([row(1)], { route: '/unknown' }).state, 'wrong-page');
  assert.equal(sample([row(1)], { extra: { isLogin: false } }).state, 'login-required');
  assert.equal(sample([row(1)], { visible: '登录已过期，请重新登录' }).state, 'login-required');
  assert.equal(sample([]).state, 'empty-unconfirmed');
  const empty = sample([], {
    extra: { total: 0, hasMore: false, isLogin: true },
    visible: '暂无订单',
  });
  assert.equal(empty.state, 'empty-confirmed');
  assert.equal(validateSample(empty), false);
  assert.equal(
    sample([], { extra: { total: 3, hasMore: false, isLogin: true }, visible: '暂无订单' }).state,
    'empty-unconfirmed',
  );
});
test('an explicit account needs a matching stable identity, without exporting it', () => {
  const expectedUid = '76543210';
  assert.equal(sample([row(1)], { expectedUid }).state, 'account-unknown');
  assert.equal(
    sample([row(1)], { expectedUid, userInfo: { uid: '2345' } }).state,
    'account-mismatch',
  );
  const result = sample([row(1)], { expectedUid, userInfo: { uid: 76543210 } });
  assert.ok(validateSample(result));
  assert.doesNotMatch(JSON.stringify(result), /76543210/);
});

function fakePage(states) {
  const seen = [];
  return {
    seen,
    url: () => seen.at(-1),
    goto: async (url) => {
      seen.push(url);
      return { ok: () => true, status: () => 200 };
    },
    on() {},
    off() {},
    evaluate: async () => {
      assert.ok(states.length);
      return states.shift();
    },
  };
}
const run = (page, options = {}) =>
  collectRecentOrders(page, {
    signal: new AbortController().signal,
    delay: async () => {},
    ...options,
  });
test('already readable never prompts and a change or expiry cannot commit the first sample', async () => {
  const ready = sample([row(1)]);
  const page = fakePage([ready, ready]);
  assert.deepEqual(await run(page, { confirmLogin: () => assert.fail() }), ready);
  assert.deepEqual(page.seen, [ordersUrl]);
  for (const [next, state] of [
    [{ state: 'login-required' }, 'login-expired'],
    [{ state: 'account-unknown' }, 'account-unknown'],
    [{ state: 'account-mismatch' }, 'account-mismatch'],
    [sample([]), 'list-changed'],
    [sample([{ ...row(2), display_amount: 120 }]), 'list-changed'],
  ]) {
    assert.deepEqual(await run(fakePage([ready, next])), { state });
  }
});
test('manual confirmation restarts once, unattended, refusal and cancellation never loop', async () => {
  const login = { state: 'login-required' };
  const unattended = fakePage([login]);
  assert.deepEqual(await run(unattended), login);
  assert.deepEqual(unattended.seen, [ordersUrl]);
  let prompts = 0;
  const twice = fakePage([login, login]);
  assert.deepEqual(
    await run(twice, {
      confirmLogin: async () => {
        prompts++;
        return true;
      },
    }),
    login,
  );
  assert.equal(prompts, 1);
  assert.deepEqual(twice.seen, [ordersUrl, 'https://mobile.pinduoduo.com/login.html', ordersUrl]);
  assert.deepEqual(await run(fakePage([login]), { confirmLogin: async () => false }), {
    state: 'login-not-confirmed',
  });
  const abort = new AbortController();
  await assert.rejects(
    run(fakePage([login]), {
      signal: abort.signal,
      confirmLogin: async () => {
        abort.abort();
        return true;
      },
    }),
    { name: 'AbortError' },
  );
});
test('rejects ambiguous routes and invalid account configuration before collecting', async () => {
  assert.equal(sample([row(1)], { route: '/orders.html?type=0&type=1' }).state, 'wrong-page');
  const page = fakePage([]);
  assert.equal((await run(page, { expectedUid: '' })).state, 'invalid-expected-uid');
  assert.deepEqual(page.seen, []);
});
test(
  'headless synthetic orders page redirects for manual confirmation, then reads the same temporary session',
  { skip: !process.env.BROWSER_EXECUTABLE_PATH },
  async () => {
    const { default: puppeteer } = await import('puppeteer-core');
    const browser = await puppeteer.launch({
      headless: true,
      pipe: true,
      executablePath: process.env.BROWSER_EXECUTABLE_PATH,
      args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--disable-background-networking'],
    });
    try {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      await page.setRequestInterception(true);
      let confirmed = false,
        attempts = 0;
      page.on('request', (request) => {
        const url = request.url();
        if (url === ordersUrl) {
          attempts++;
          if (!confirmed)
            return request.respond({ status: 302, headers: { location: '/login.html' } });
          const raw = {
            ordersStore: { type: 0, initOdersList: { 0: [row(1)] } },
            userInfo: { uid: 76543210 },
          };
          return request.respond({
            status: 200,
            contentType: 'text/html; charset=utf-8',
            body: '<script>window.rawData=' + JSON.stringify(raw) + '</script>',
          });
        }
        if (url === 'https://mobile.pinduoduo.com/login.html')
          return request.respond({
            status: 200,
            contentType: 'text/html',
            body: '<button>synthetic sign-in</button>',
          });
        return request.abort();
      });
      const result = await collectRecentOrders(page, {
        signal: new AbortController().signal,
        expectedUid: '76543210',
        confirmLogin: async (state) => {
          assert.equal(state, 'login-required');
          assert.equal(page.url(), 'https://mobile.pinduoduo.com/login.html');
          await page.click('button');
          confirmed = true;
          return true;
        },
      });
      assert.equal(attempts, 2);
      assert.ok(validateSample(result));
      assert.equal(result.records[0].listAmountCny, '0.00');
      assert.doesNotMatch(JSON.stringify(result), /private|76543210/);
    } finally {
      await browser.close();
    }
  },
);
