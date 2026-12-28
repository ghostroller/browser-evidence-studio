import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { readRecentOrders, validateSample } from './orders.mjs';

function sample(rows, { type = '0', route = '/orders.html?type=0', inline = false } = {}) {
  const rawData = { ordersStore: { type, initOdersList: { 0: rows } } };
  const result = runInNewContext('(' + readRecentOrders.toString() + ')()', {
    window: inline ? {} : { rawData },
    document: {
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
