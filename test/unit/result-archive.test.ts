import { expect, test } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { crc32, deflateSync } from 'node:zlib';
import path from 'node:path';
import {
  archiveHistory,
  runArchived,
  archiveResult,
  dailySummary,
  isDailyResult,
} from '@/runner/result-archive';
import { assertWorkflowOutputBudget } from '@/runner/context';

function chunk(type: string, data: Buffer) {
  const buf = Buffer.alloc(data.length + 12);
  buf.writeUInt32BE(data.length);
  buf.write(type, 4);
  data.copy(buf, 8);
  buf.writeUInt32BE(crc32(buf.subarray(4, -4)), buf.length - 4);
  return buf;
}
const header = Buffer.alloc(13);
header.writeUInt32BE(256);
header.writeUInt32BE(256, 4);
header[8] = 8;
const pngBase64 = Buffer.concat([
  Buffer.from('89504e470d0a1a0a', 'hex'),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(Buffer.alloc(257 * 256), { level: 0 })),
  chunk('IEND', Buffer.alloc(0)),
]).toString('base64');
test.each(['orders', 'products'])('independent immutable rounds for %s', (task) => {
  const root = mkdtempSync(path.join(tmpdir(), 'daily-'));
  try {
    const scope = { root, task, version: 'v1', inputHash: 'year1', attempt: 'first' };
    const value = {
      kind: 'bes.records.v1',
      expectedIds: ['a'],
      records: [{ id: 'a', data: 'x'.repeat(100000), pngBase64 }],
    };
    expect(isDailyResult({ records: [] })).toBe(false);
    expect(() => assertWorkflowOutputBudget(value)).toThrow();
    const first = archiveResult(scope, value);
    assertWorkflowOutputBudget(first);
    expect(first.status).toBe('completed');
    const original = readFileSync(path.join(root, first.file));
    expect(() => archiveResult(scope, value)).toThrow();
    const second = archiveResult(
      { ...scope, attempt: 'second', inputHash: 'year2', version: 'v2' },
      {
        kind: value.kind,
        expectedIds: ['b', 'c', 'd'],
        records: [
          { id: 'b', data: null, pngBase64 },
          { id: 'b', data: 2, pngBase64 },
          { id: 'c', error: 'timeout', pngBase64: 'bad' },
        ],
      },
    );
    expect(dailySummary(second, 'second', task)).toMatchObject({
      status: 'partial',
      duplicates: 1,
      missing: 1,
      failures: 1,
      images: 2,
      records: 3,
    });
    expect(dailySummary(second, 'first', task)).toBeUndefined();
    const db = new DatabaseSync(path.join(root, second.file), { readOnly: true });
    try {
      expect(db.prepare('SELECT count(*) AS n FROM images').get()?.n).toBe(1);
      const rows = db
        .prepare(
          'SELECT content,png,error FROM records LEFT JOIN images ON image=sha256 ORDER BY ordinal',
        )
        .all();
      expect(rows.map((x) => x.content)).toEqual(['null', '2', null]);
      expect(rows[0].png).toEqual(new Uint8Array(Buffer.from(pngBase64, 'base64')));
      expect(rows[2].error).toContain('timeout');
      expect(db.prepare('SELECT * FROM issues').all()).toHaveLength(3);
    } finally {
      db.close();
    }
    const stopped = archiveResult(
      { ...scope, attempt: 'stop' },
      { kind: value.kind, records: [], interrupted: true, issues: ['stopped'] },
    );
    expect(stopped).toMatchObject({ status: 'interrupted', missing: null, failures: 1 });
    expect(readFileSync(path.join(root, first.file))).toEqual(original);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Node history keeps thrown failures, cancellation and damaged attempts separate', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'daily-history-'));
  try {
    const scope = { root, task: 'A', version: 'v', inputHash: 'x' };
    const failure = Error('broken');
    await expect(
      runArchived(scope, async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    await expect(
      runArchived(
        scope,
        async () => {
          throw failure;
        },
        AbortSignal.abort(),
      ),
    ).rejects.toThrow();
    expect(() =>
      archiveResult(scope, { kind: 'bes.records.v1', records: [], expectedIds: ['a', 'a'] }),
    ).toThrow();
    const rows = archiveHistory(root, 'A');
    expect(rows.map((x) => x.summary?.status)).toEqual(
      expect.arrayContaining(['failed', 'interrupted', undefined]),
    );
    expect(rows[2].error).toBeTruthy();
    expect(archiveHistory(root, 'B')).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
