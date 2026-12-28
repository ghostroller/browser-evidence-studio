// This function runs inside the orders document. No response bodies, IDs or page
// text cross the browser boundary. Keep its dependencies local for Puppeteer.
export function readRecentOrders() {
  if (
    location.origin !== 'https://mobile.pinduoduo.com' ||
    location.pathname !== '/orders.html' ||
    (location.search && new URLSearchParams(location.search).get('type') !== '0')
  )
    return { state: 'wrong-page' };

  let store = window.rawData?.ordersStore;
  if (!store?.initOdersList) {
    const script = Array.from(document.scripts).find((s) =>
      /^\s*window\.rawData\s*=/.test(s.textContent),
    );
    if (!script) return { state: 'unavailable' };
    try {
      store = JSON.parse(
        script.textContent.replace(/^\s*window\.rawData\s*=\s*/, '').replace(/;?\s*$/, ''),
      ).ordersStore;
    } catch {
      return { state: 'malformed' };
    }
  }
  // initOdersList is the spelling used by the site's first-page payload.
  if (store?.type !== '0' && store?.type !== 0) return { state: 'wrong-list' };
  const orders = store.initOdersList?.[0];
  if (!Array.isArray(orders)) return { state: 'malformed' };
  if (!orders.length) return { state: 'empty-unconfirmed' };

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
