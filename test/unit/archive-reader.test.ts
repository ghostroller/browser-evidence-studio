import { expect, test, type TestContext } from 'vitest';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import type { ArchiveRef, ArchiveQuery } from '@/contracts/archive';
import { archiveJob } from '@/main/services/archive-access';
import { readArchive } from '@/main/services/archive-reader';
import { makeDispatch } from '@/main/services/dispatch';
import type { Studio } from '@/main/services/studio';
import type { ValidationRecord } from '@/main/services/validation-lifecycle';
import { archiveResult } from '@/runner/result-archive';

const ref: ArchiveRef = {
  id: 'v1',
  runId: 'r',
  projectId: 'demo',
  profileId: 'profile',
  version: 'code',
  inputHash: 'input',
};
const action: ArchiveQuery = {
  kind: 'rows',
  page: 0,
  filter: '全部记录',
  search: '',
  dataset: null,
};
const pngBase64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
function fixture(t: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), 'bes-reader-'));
  t.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const output = archiveResult(
    {
      root: path.join(root, 'daily-results'),
      task: ref.projectId,
      attempt: ref.id,
      environment: ref.profileId,
      version: ref.version,
      inputHash: ref.inputHash,
    },
    {
      kind: 'bes.records.v1',
      records: [
        {
          id: 'a',
          data: { dataset: '订单', orderId: '0001', title: '苹果', note: null, empty: '' },
          pngBase64,
        },
        { id: 'a', data: { dataset: '订单', orderId: 'other' } },
        { id: 'b', data: { datasetId: '详情', sourceOrderId: '0001' } },
        { id: 'c', data: { relatedIds: ['a'] }, pngBase64 },
        { id: 'd', error: '缺失' },
        ...Array.from({ length: 20 }, (_, i) => ({ id: 'row' + i, data: i })),
      ],
    },
  );
  const record = {
    ...ref,
    result: {
      output: { ...output, file: '../../untrusted.sqlite' },
      fingerprintBefore: { sha256: ref.version },
      inputSha256: ref.inputHash,
    },
  } as unknown as ValidationRecord;
  const job = archiveJob(root, [record], { ref, action });
  const query = (patch: Partial<ArchiveQuery> = {}) => {
    const response = readArchive({ ...job, action: { ...action, ...patch } });
    if (response.kind !== 'rows') throw Error('missing rows');
    return response;
  };
  const file = path.join(job.root, job.summary.file);
  const change = (sql: string) => {
    const db = new DatabaseSync(file);
    try {
      db.exec(sql);
    } finally {
      db.close();
    }
  };
  return { root, record, job, query, file, change };
}

test('whole-run pagination, dataset filter and links keep duplicates, null and missing separate', (t) => {
  const { query, file } = fixture(t);
  const before = readFileSync(file);
  const first = query();
  expect(first.rows).toHaveLength(20);
  expect(first.total).toBe(25);
  expect(first.rows[0].fields.map((f) => f.value)).toContain('空值 (null)');
  expect(first.rows[0].fields.map((f) => f.value)).toContain('空字符串');
  expect(query({ page: 1 }).rows.map((r) => r.ordinal)).toEqual([20, 21, 22, 23, 24]);
  expect(query({ search: 'RoW19' }).rows[0].id).toBe('row19');
  expect(query({ search: "%' OR 1=1" }).total).toBe(0);
  expect(query({ dataset: '订单', search: '苹果' }).total).toBe(1);
  expect(query({ dataset: '详情' }).total).toBe(1);
  expect(query({ filter: '有截图' }).total).toBe(2);
  expect(query({ filter: '异常记录' }).rows[0].id).toBe('d');
  expect(query({ filter: '重复编号' }).rows[0].ordinal).toBe(1);
  expect(query({ relatedTo: 0 }).rows.map((r) => r.ordinal)).toEqual([1, 2, 3]);
  expect(query({ relatedTo: 4 }).selected?.content).toBeNull();
  expect(readFileSync(file)).toEqual(before);
});

test('only the desktop may read an exact validation and its image', async (t) => {
  const { root, record, job, query, change } = fixture(t);
  await expect(makeDispatch({} as Studio)('dailyArchive', { ref, action }, 'api')).rejects.toThrow(
    'Trusted desktop',
  );
  for (const key of [
    'projectId',
    'runId',
    'profileId',
    'id',
    'executionId',
    'version',
    'inputHash',
  ]) {
    expect(() => archiveJob(root, [record], { ref: { ...ref, [key]: 'other' }, action })).toThrow(
      '身份',
    );
  }
  expect(() => archiveJob(root, [record], { ref: { ...ref, id: '../x' }, action })).toThrow('编号');
  expect(() => archiveJob(root, [record], { ref, action: { ...action, page: -1 } })).toThrow(
    '操作',
  );
  const digest = query().rows[0].image!;
  const image = (ordinal: number) =>
    readArchive({ ...job, action: { kind: 'image', ordinal, digest } });
  expect(image(0)).toMatchObject({ png: pngBase64 });
  expect(() => image(1)).toThrow('不匹配');
  change("UPDATE images SET png=x'00'");
  expect(() => image(0)).toThrow('校验失败');
  change('PRAGMA foreign_keys=OFF; DELETE FROM images');
  expect(() => image(0)).toThrow('缺失');
});
test.for(['task', 'attempt', 'environment', 'version', 'input_hash'])(
  'rejects a replaced %s on disk',
  (field, t) => {
    const { change, query } = fixture(t);
    change('UPDATE run SET ' + field + "='other'");
    expect(() => query()).toThrow('不一致');
  },
);
