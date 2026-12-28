import { alignSpeech } from '@/renderer/components/tutorial';
import { orderProjection } from '@/main/services/tutorial-response';
import { expect, test } from 'vitest';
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
