import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, grade, siteRows } from './oracle.mts';
test('ORDER-001', () => {
  const answer = generate();
  const rows = siteRows(answer);
  rows[0].title = 'changed';
  assert.notEqual(rows[0].title, answer[0].title);
  const valid = {
    orders: structuredClone(answer),
    details: structuredClone(answer),
    pagination: { pages: 3, complete: true, expectedTotal: 7 },
  };
  assert.deepEqual(grade(answer, valid), []);
  assert.ok(grade(generate(), valid).length);
  const checks: Record<string, (r: typeof valid) => void> = {
    'orders.duplicate': (r) => r.orders.push(r.orders[0]),
    'orders.missing': (r) => r.orders.pop(),
    'orders.amountCents': (r) => r.orders[1].amountCents++,
    'orders.title': (r) => (r.orders[0].title = ''),
    'details.imageUrl': (r) => (r.details[0].imageUrl = r.details[1].imageUrl),
    'details.trackingId': (r) => {
      const [a, b] = r.details.filter((x) => x.trackingId);
      a.trackingId = b.trackingId;
    },
    pagination: (r) => (r.pagination.complete = false),
  };
  for (const [error, mutate] of Object.entries(checks)) {
    const r = structuredClone(valid);
    mutate(r);
    assert.ok(grade(answer, r).includes(error), error);
  }
  const paid = valid.details.find((x) => x.trackingId === null)!;
  Reflect.deleteProperty(paid, 'trackingId');
  assert.deepEqual(grade(answer, valid), ['details.trackingId']);
  assert.deepEqual(grade(answer, null), ['invalid-result']);
});
