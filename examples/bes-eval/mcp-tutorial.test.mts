import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { tutorialBytes } from './mcp-tutorial.mts';

const scope = { projectId: 'synthetic', runId: 'recording', binding: 'a'.repeat(64) };
const raw = {
  schema: 'bes-tutorial/1',
  runId: scope.runId,
  status: 'sealed',
  goal: '订单',
  association: 'nearby',
  timeBasis: 'ms',
  steps: [{ id: '1' }, { id: '2' }, { id: '3' }],
  responses: [{ fields: [{ value: null }] }],
  samplesIncluded: true,
  transcript: [],
  unavailableClips: 0,
  transcriptIncluded: true,
  warning: 'synthetic',
};
const bytes = Buffer.from(JSON.stringify(raw, null, 2));
const base = {
  projectId: scope.projectId,
  runId: scope.runId,
  snapshotId: randomUUID(),
  totalBytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
};
function read(change: Record<string, unknown> = {}) {
  return async ({ section, projectId, runId, binding, cursor }: Record<string, unknown>) => {
    assert.deepEqual({ projectId, runId, binding }, scope);
    if (section === 'summary') {
      const { steps, responses, transcript, ...meta } = raw;
      return {
        ...base,
        ...meta,
        section,
        counts: { steps: steps.length, responses: responses.length, transcript: transcript.length },
      };
    }
    assert.ok(section === 'steps' || section === 'responses' || section === 'transcript');
    const rows = raw[section];
    const offset = cursor === undefined ? 0 : Number(cursor);
    const nextCursor = offset + 1 < rows.length ? String(offset + 1) : null;
    return {
      ...base,
      section,
      total: rows.length,
      items: rows.slice(offset, offset + 1),
      offset,
      nextCursor,
      outputTruncated: !!nextCursor,
      ...(section === 'steps' && offset === 1 ? change : {}),
    };
  };
}
test('reproduce sealed UTF-8 tutorial bytes from MCP views without metadata, preserving null and empty sections', async () => {
  assert.deepEqual(await tutorialBytes(read(), scope), bytes);
});
test('assemble JSON fragments at one row offset and reject a skipped part', async () => {
  const fragment = (part: number) => async (args: Record<string, unknown>) => {
    const last = args.cursor === 'part';
    if (args.section !== 'steps' || (!last && args.cursor !== '1')) return read()(args);
    return {
      ...base,
      section: 'steps',
      offset: 1,
      total: 3,
      outputTruncated: true,
      nextCursor: last ? '2' : 'part',
      items: [
        {
          readStatus: 'json-fragment',
          text: last ? '"2"}' : '{"id":',
          part: last ? part : 0,
          last,
        },
      ],
    };
  };
  assert.deepEqual(await tutorialBytes(fragment(1), scope), bytes);
  await assert.rejects(tutorialBytes(fragment(2), scope), /fragment mismatch/);
});
test('never mix snapshots, accept a cursor loop, conceal a missing page or normalize changed content', async () => {
  for (const change of [
    { offset: 0 },
    { nextCursor: '1' },
    { items: [] },
    { items: [{ id: 'X' }] },
    { nextCursor: null },
    { outputTruncated: false },
    { total: 4 },
    { runId: 'other' },
    { projectId: 'other' },
    { snapshotId: randomUUID() },
    { sha256: '0'.repeat(64) },
  ])
    await assert.rejects(tutorialBytes(read(change), scope));
});
