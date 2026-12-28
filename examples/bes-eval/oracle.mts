import { randomInt } from 'node:crypto';

export function generate() {
  const pool = Array.from({ length: 900 }, (_, i) => i + 100);
  const shipped = randomInt(7);
  return Array.from({ length: 7 }, (_, i) => {
    const id = 'SYN-' + pool.splice(randomInt(pool.length), 1)[0];
    const status = (i + shipped) % 7 < 3 ? 'shipped' : 'paid';
    return {
      id,
      title: '合成商品-' + randomInt(10000, 99999),
      amountCents: randomInt(10000, 99999),
      status,
      imageOrderId: id,
      imageUrl: '/image/' + id + '.svg',
      trackingId: status === 'shipped' ? 'SYN-TRACK-' + id : null,
    };
  });
}

type Answer = ReturnType<typeof generate>;
export function siteRows(answer: Answer) {
  return answer.map(({ id, title, amountCents, status }) => ({
    id,
    title,
    amountCents,
    status,
    imageOrderId: id,
  }));
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function grade(answer: Answer, result: unknown) {
  if (!record(result)) return ['invalid-result'];
  const errors: string[] = [];
  const p = result.pagination;
  if (!record(p) || p.complete !== true || p.pages !== 3 || p.expectedTotal !== answer.length)
    errors.push('pagination');
  for (const group of ['orders', 'details']) {
    const rows: unknown = result[group];
    if (!Array.isArray(rows)) {
      errors.push(group + '.invalid');
      continue;
    }
    const seen = new Set<string>();
    for (const row of rows as unknown[]) {
      if (!record(row) || typeof row.id !== 'string') {
        errors.push(group + '.invalid-id');
        continue;
      }
      const expected = answer.find((item) => item.id === row.id);
      if (!expected) {
        errors.push(group + '.unexpected');
        continue;
      }
      if (seen.has(expected.id)) errors.push(group + '.duplicate');
      seen.add(expected.id);
      for (const key of Object.keys(expected) as (keyof typeof expected)[]) {
        if (group === 'orders' && key === 'trackingId' && !(key in row)) continue;
        if (row[key] !== expected[key]) errors.push(group + '.' + key);
      }
    }
    for (const item of answer) if (!seen.has(item.id)) errors.push(group + '.missing');
  }
  return errors;
}
