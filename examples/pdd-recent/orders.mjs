import { setTimeout as wait } from 'node:timers/promises';

// This function runs inside the orders document. No response bodies, IDs or page
// text cross the browser boundary. Keep its dependencies local for Puppeteer.
export function readRecentOrders(expectedUid) {
  if (location.origin === 'https://mobile.pinduoduo.com' && location.pathname === '/login.html')
    return { state: 'login-required' };
  if (
    location.origin !== 'https://mobile.pinduoduo.com' ||
    location.pathname !== '/orders.html' ||
    (location.search && new URLSearchParams(location.search).getAll('type').join(',') !== '0')
  )
    return { state: 'wrong-page' };

  if (
    document.body?.innerText
      ?.split(/\r?\n/)
      .some((line) =>
        /^(请先登录|登录后查看订单|登录已过期，请重新登录|登录已失效，请重新登录)$/.test(
          line.trim(),
        ),
      )
  )
    return { state: 'login-required' };

  let raw = window.rawData;
  if (raw?.ordersStore?.isLogin === false || raw?.isLogin === false)
    return { state: 'login-required' };
  let store = raw?.ordersStore;
  if (raw == null) {
    const script = Array.from(document.scripts).find((s) =>
      /^\s*window\.rawData\s*=/.test(s.textContent),
    );
    if (!script) return { state: 'unavailable' };
    try {
      raw = JSON.parse(
        script.textContent.replace(/^\s*window\.rawData\s*=\s*/, '').replace(/;?\s*$/, ''),
      );
      store = raw?.ordersStore;
    } catch {
      return { state: 'malformed' };
    }
  }
  if (store?.isLogin === false || raw?.isLogin === false) return { state: 'login-required' };
  if (expectedUid !== undefined) {
    const uid = raw?.userInfo?.uid;
    if (
      !(typeof uid === 'string' || Number.isSafeInteger(uid)) ||
      !/^[1-9][0-9]{0,31}$/.test(String(uid))
    )
      return { state: 'account-unknown' };
    if (String(uid) !== expectedUid) return { state: 'account-mismatch' };
  }
  if (!store) return { state: 'unavailable' };
  // initOdersList is the spelling used by the site's first-page payload.
  if (store?.type !== '0' && store?.type !== 0) return { state: 'wrong-list' };
  const orders = store.initOdersList?.[0];
  if (!Array.isArray(orders)) return { state: 'malformed' };
  if (!orders.length) {
    const explicit =
      store.isLogin === true &&
      store.total === 0 &&
      store.hasMore === false &&
      document.body?.innerText
        .split(/\r?\n/)
        .some((line) => /^(暂无订单|您还没有订单|还没有订单)$/.test(line.trim()));
    return { state: explicit ? 'empty-confirmed' : 'empty-unconfirmed' };
  }

  const selected = orders.slice(0, 3);
  const ids = new Set();
  const records = [];
  const text = (value, limit) =>
    typeof value === 'string' && value.trim() ? value.trim().slice(0, limit) : null;
  for (const order of selected) {
    const key = text(order?.order_sn, 100) ?? text(order?.order_link_url, 500);
    if (!key || ids.has(key)) return { state: 'ambiguous' };
    ids.add(key);
    const amountSource = Number.isSafeInteger(order.display_amount)
      ? 'display_amount'
      : Number.isSafeInteger(order.order_amount)
        ? 'order_amount'
        : null;
    const time = order.order_time ?? order.group_order?.create_at;
    const goods = Array.isArray(order.order_goods) ? order.order_goods : [];
    const quantity =
      goods.length &&
      goods.every((item) => Number.isSafeInteger(item?.goods_number) && item.goods_number > 0)
        ? goods.reduce((sum, item) => sum + item.goods_number, 0)
        : null;
    const status = text(order.order_status_prompt, 80);
    const title = text(goods[0]?.goods_name, 180);
    if (!status && !title && !amountSource) return { state: 'malformed' };
    records.push({
      position: records.length + 1,
      orderedAt:
        Number.isSafeInteger(time) && time > 0 && time < 1e10
          ? new Date(time * 1000).toISOString()
          : null,
      firstProduct: title,
      quantity,
      status,
      listAmountCny: amountSource ? (order[amountSource] / 100).toFixed(2) : null,
      amountSource,
    });
  }
  return { state: 'ready', records };
}

export function validateSample(sample) {
  if (
    sample?.state !== 'ready' ||
    !Array.isArray(sample.records) ||
    !sample.records.length ||
    sample.records.length > 3
  )
    return false;
  const optionalText = (v, limit) =>
    v === null || (typeof v === 'string' && v.length > 0 && v.length <= limit);
  return sample.records.every(
    (r, i) =>
      r &&
      Object.keys(r).length === 7 &&
      r.position === i + 1 &&
      (r.orderedAt === null ||
        (typeof r.orderedAt === 'string' &&
          /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.000Z$/.test(r.orderedAt))) &&
      optionalText(r.firstProduct, 180) &&
      optionalText(r.status, 80) &&
      (r.quantity === null || (Number.isSafeInteger(r.quantity) && r.quantity > 0)) &&
      (r.amountSource === null
        ? r.listAmountCny === null
        : ['display_amount', 'order_amount'].includes(r.amountSource) &&
          typeof r.listAmountCny === 'string' &&
          /^-?\d+\.\d\d$/.test(r.listAmountCny)) &&
      (r.status !== null || r.firstProduct !== null || r.amountSource !== null),
  );
}

export const ordersUrl = 'https://mobile.pinduoduo.com/orders.html?type=0';
const loginUrl = 'https://mobile.pinduoduo.com/login.html';

function loginPage(page) {
  const url = new URL(page.url());
  return url.origin === new URL(loginUrl).origin && url.pathname === '/login.html';
}

// Every retry begins a fresh observation. No partial list crosses this boundary.
async function observe(page, signal, expectedUid, delay) {
  signal.throwIfAborted();
  const response = await page.goto(ordersUrl, {
    waitUntil: 'domcontentloaded',
    timeout: 35000,
    signal,
  });
  signal.throwIfAborted();
  if (loginPage(page) && response?.ok()) return { state: 'login-required' };
  if (page.url() === ordersUrl && response?.status() === 401) return { state: 'login-required' };
  if (!response?.ok()) return { state: 'orders-http-' + (response?.status() ?? 'missing') };
  let changed = false;
  const navigation = (frame) => {
    if (frame === page.mainFrame()) changed = true;
  };
  page.on('framenavigated', navigation);
  try {
    const read = async () => {
      signal.throwIfAborted();
      if (loginPage(page)) return { state: 'login-required' };
      if (changed) return { state: 'page-changed' };
      if (new URL(page.url()).origin !== new URL(ordersUrl).origin) return { state: 'wrong-page' };
      const sample = await page.evaluate(readRecentOrders, expectedUid).catch(() => null);
      signal.throwIfAborted();
      if (loginPage(page)) return { state: 'login-required' };
      if (changed) return { state: 'page-changed' };
      return sample ?? { state: 'unavailable' };
    };
    let sample = await read();
    for (let i = 0; i < 10 && ['unavailable', 'empty-unconfirmed'].includes(sample.state); i++) {
      await delay(500, undefined, { signal });
      sample = await read();
    }
    if (!validateSample(sample) && sample.state !== 'empty-confirmed') return sample;
    await delay(850, undefined, { signal });
    const current = await read();
    if (current.state === 'login-required') return { state: 'login-expired' };
    if (current.state === 'account-unknown' || current.state === 'account-mismatch') return current;
    if (
      current.state !== sample.state ||
      JSON.stringify(current.records) !== JSON.stringify(sample.records)
    )
      return { state: 'list-changed' };
    return current;
  } finally {
    page.off('framenavigated', navigation);
  }
}

export async function collectRecentOrders(
  page,
  { signal, expectedUid, confirmLogin, delay = wait },
) {
  if (expectedUid !== undefined && !/^[1-9][0-9]{0,31}$/.test(expectedUid))
    return { state: 'invalid-expected-uid' };
  const initial = await observe(page, signal, expectedUid, delay);
  if (!['login-required', 'login-expired'].includes(initial.state) || !confirmLogin) return initial;
  if (!loginPage(page)) {
    signal.throwIfAborted();
    const response = await page.goto(loginUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 35000,
      signal,
    });
    if (!response?.ok() || new URL(page.url()).origin !== new URL(loginUrl).origin)
      return { state: 'login-page-unavailable' };
  }
  signal.throwIfAborted();
  if (!(await confirmLogin(initial.state, signal))) return { state: 'login-not-confirmed' };
  signal.throwIfAborted();
  return observe(page, signal, expectedUid, delay);
}
