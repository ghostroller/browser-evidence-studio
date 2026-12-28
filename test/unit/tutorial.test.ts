import { alignSpeech } from '@/renderer/components/tutorial';
import { orderProjection } from '@/main/services/tutorial-response';
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { narration } from '@/main/services/narration';
import { expect, test, vi } from 'vitest';
import { decodeSpeech } from '@/main/services/narration';
import { tutorialStep, safeText } from '@/renderer/components/tutorial';

test('aligns local whisper offsets without accepting damaged times', () => {
  expect(
    decodeSpeech({ transcription: [{ offsets: { from: 80, to: 900 }, text: '这里' }] }, 1000),
  ).toEqual([{ start: 1080, end: 1900, text: '这里' }]);
  expect(() =>
    decodeSpeech({ transcription: [{ offsets: { from: 80, to: 1 }, text: 'x' }] }, 1000),
  ).toThrow();
});
test('projects actions without credentials, request contents or input values', () => {
  const base = { id: 'evt-1', occurredAt: new Date(1000).toISOString(), type: 'action' };
  const data = {
    action: 'input',
    element: { name: 'private', text: 'private', url: 'private' },
    headers: { Cookie: 'private' },
  };
  expect(JSON.stringify(tutorialStep({ ...base, data }))).not.toContain('private');
  expect(
    tutorialStep({ ...base, data: { ...data, action: 'click', element: { name: '下一页' } } }),
  ).toMatchObject({ time: 1000, label: '下一页' });
  expect(safeText('Bearer abc')).not.toContain('abc');
  expect(tutorialStep({ readStatus: 'record-exceeds-query-budget' }).kind).toBe('资料不可读');
});

test('order response keeps actual zero, null and pagination while excluding secrets', () => {
  const result = orderProjection({
    page: 2,
    hasNext: false,
    items: [
      {
        orderId: 'o-2',
        amountCents: 0,
        trackingId: null,
        token: 'sensitive',
        title: 'password=sensitive',
      },
    ],
    profile: { name: 'sensitive' },
  });
  expect(result.fields).toEqual([
    { path: '$.page', value: 2 },
    { path: '$.hasNext', value: false },
    { path: '$.items[0].orderId', value: 'o-2' },
    { path: '$.items[0].amountCents', value: 0 },
    { path: '$.items[0].trackingId', value: null },
  ]);
  expect(JSON.stringify(result)).not.toContain('sensitive');
});

test('aligns spoken intent to the nearby action without adding unrelated steps', () => {
  const steps = [100, 6100, 18000].map((time, i) =>
    tutorialStep({
      type: 'action',
      id: 'evt-' + i,
      occurredAt: new Date(time).toISOString(),
      data: { action: 'click', element: { name: '订单' } },
    }),
  );
  expect(alignSpeech([{ start: 5800, end: 6500, text: '这里是实付金额' }], steps)).toEqual([
    { start: 5800, end: 6500, text: '这里是实付金额', nearby: ['evt-1'] },
  ]);
});

test('missing model preserves a clip for independent offline retry', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bes-spoken-'));
  try {
    const at = Date.now();
    const file = process.env.BES_TEST_SYNTHETIC;
    const bytes = file ? await readFile(file) : Buffer.from('dummy');
    const audio = new Uint8Array(bytes).buffer;
    const run = path.join(root, 'runs', 'demo');
    await mkdir(run, { recursive: true });
    await writeFile(
      path.join(run, 'manifest.json'),
      JSON.stringify({ kind: 'demonstrate', id: 'demo', createdAt: new Date(at).toISOString() }),
    );
    vi.stubEnv('BES_WHISPER_MODEL', '');
    const saved = await narration(root, 'demo', { at, audio });
    expect(saved.missing).toContain('BES_WHISPER_MODEL');
    expect(saved.unavailable).toBe(1);
    const dir = path.join(root, 'narration', 'demo');
    const clip = path.join(dir, (await readdir(dir))[0]);
    expect((await narration(root, 'demo', undefined, true)).unavailable).toBe(1);
    vi.unstubAllEnvs();
    if (file) {
      const result = await narration(root, 'demo', undefined, true);
      expect(result.unavailable).toBe(0);
      expect(result.lines.map((l) => l.text).join('')).toMatch(/订单|訂單/);
    } else {
      await writeFile(
        path.join(clip, 'speech.json'),
        JSON.stringify({ transcription: [{ text: '旧转写', offsets: { from: 1, to: 2 } }] }),
      );
    }
    const before = await readdir(clip);
    const reread = await narration(root, 'demo', undefined, true);
    expect(reread.lines.length).toBeGreaterThan(0);
    expect(await readdir(clip)).toEqual(before);
    expect(await readFile(path.join(clip, 'original.webm'))).toEqual(bytes);
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
import { buildTutorial } from '@/shared/tutorial';

test('budget counts useful samples separately and preserves every late source and failure', async () => {
  const items = Array.from({ length: 518 }, (_, i) => ({
    id: 'evt-' + i,
    type: 'network-body',
    pageId: 'p',
    occurredAt: new Date(i).toISOString(),
    data: { requestKey: 'k' + i },
    artifactRefs: ['art-' + String(i).padStart(12, '0')],
  }));
  const result = await buildTutorial({ id: 'demo', status: 'sealed' }, '', true, false, {
    async events() {
      return { items, outputTruncated: false, maxBytes: 32768, responseBytes: 0, elapsedMs: 0 };
    },
    async response(id) {
      const i = Number(id.slice(4));
      if (i < 257) return null;
      if (i === 257) throw Error('private');
      if (i === 258) return { requestKey: 'wrong', fields: [{ value: 'private' }] };
      return { fields: [{ path: '$.amount', value: 0 }] };
    },
    check() {},
    async speech() {
      return { lines: [], unavailable: 0 };
    },
  });
  expect(result.responses).toHaveLength(items.length);
  expect(result.responses[256]).toMatchObject({ issue: 'excluded' });
  expect(result.responses[257]).toMatchObject({ issue: 'unreadable' });
  expect(result.responses[258]).toMatchObject({ issue: 'source-mismatch' });
  expect(result.responses[259]).toMatchObject({ fields: [{ value: 0 }] });
  expect(result.responses[515]).toMatchObject({ issue: 'scan-budget', eventId: 'evt-515' });
  expect(JSON.stringify(result)).not.toContain('private');
});
test('legacy, stale, ambiguous and excluded controls remain distinct', () => {
  const step = (hints?: unknown) =>
    tutorialStep({
      id: 'evt-1',
      occurredAt: new Date().toISOString(),
      type: 'action',
      data: { action: 'click', element: { tag: 'button', selectors: ['#next'], hints } },
    });
  expect(step()).toMatchObject({
    locator: { selectors: ['#next'], state: 'legacy', ambiguity: 'unknown' },
  });
  expect(step({ state: 'detached' })).toMatchObject({ locator: { state: 'detached' } });
  expect(step({ state: 'excluded' })).toMatchObject({ locator: { state: 'excluded' } });
  expect(
    step({ state: 'observed', candidates: [{ attr: 'name', value: 'next', count: 3 }] }),
  ).toMatchObject({ locator: { ambiguity: 'multiple' } });
  expect(
    orderProjection({ items: [], price: null, hasNext: false, title: '', token: 'private' }),
  ).toMatchObject({
    emptyContainers: ['$.items'],
    excluded: true,
    fields: [{ value: null }, { value: false }, { value: '' }],
  });
});
