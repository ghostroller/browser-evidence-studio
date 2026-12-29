import { expect, test, type TestContext } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { inflateRawSync, crc32 } from 'node:zlib';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import type { ArchiveRef, ArchiveQuery, ArchiveFormat } from '@/contracts/archive';
import { exportArchive } from '@/main/services/archive-export';
import { csvLine, workbook } from '@/main/services/archive-spreadsheet';
import { archiveJob, ArchiveQueue } from '@/main/services/archive-access';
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
function fixture(t: TestContext, expectedIds?: string[], issues?: string[]) {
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
      expectedIds,
      issues,
      records: [
        {
          id: 'a',
          data: {
            dataset: '订单',
            orderId: '0001',
            title: '苹果',
            note: null,
            empty: '',
            formula: ' =SUM(A1)',
            xml: '<f>&</f>',
          },
          pngBase64,
        },
        { id: 'a', data: { dataset: '订单', orderId: 'other' } },
        { id: 'b', data: { datasetId: '详情', sourceOrderId: '0001' } },
        { id: 'c', data: { relatedIds: ['a'] }, pngBase64 },
        { id: 'd', error: '缺失' },
        ...Array.from({ length: 20 }, (_, i) => ({
          id: 'row' + i,
          data: i === 1 ? null : i === 2 ? '' : i === 3 ? '茶"杯' : i,
        })),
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
  expect(first.checks).toMatchObject({
    records: 25,
    missing: null,
    duplicates: 1,
    failures: 1,
    noData: 1,
    nullData: 1,
    emptyText: 1,
    images: 2,
  });
  expect(query({ search: '茶"杯' }).total).toBe(1);
  expect(query({ search: 'null' }).total).toBe(2);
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
  expect(query().checks.missingImages).toBe(2);
  expect(() => image(0)).toThrow('缺失');
});
test('checks are run-wide even for one filtered page and distinguish no missing IDs from unknown', (t) => {
  const { query, change } = fixture(t, ['a', 'gone'], Array(20).fill('采集失败'));
  const { checks } = query({ filter: '有截图', issuePage: 1 });
  expect(checks).toMatchObject({ records: 25, failures: 21, missing: 1, duplicates: 1 });
  expect(checks.issues.map((i) => [i.kind, i.id, i.ordinal])).toEqual([
    ['重复', 'a', 1],
    ['记录异常', 'd', 4],
    ['漏项', 'gone', null],
  ]);
  expect(fixture(t, ['a']).query().checks.missing).toBe(0);
  change('DELETE FROM issues WHERE ordinal=1');
  expect(() => query()).toThrow('不一致');
});
test('a fixed execution cannot export using a different binding or environment', (t) => {
  const { root, record } = fixture(t);
  const executionId = 'fixed';
  record.executionMode = 'from-start-validation';
  record.result!.executionBinding = {
    schemaVersion: 1,
    projectId: ref.projectId,
    executionId,
    mode: record.executionMode,
    codeFingerprint: ref.version,
    inputFingerprint: ref.inputHash,
    materialContentHash: 'hash',
    materialRevisionId: 'revision',
    environmentRef: 'instance/session/' + ref.profileId,
  };
  const request = {
    ref: { ...ref, executionId },
    action: { kind: 'export', format: 'json' },
  } as const;
  expect(archiveJob(root, [record], request).ref.executionId).toBe(executionId);
  expect(() => archiveJob(root, [record], { ...request, ref })).toThrow('身份');
  record.result!.executionBinding.environmentRef = 'instance/session/other';
  expect(() => archiveJob(root, [record], request)).toThrow('身份');
});
test('missing IDs cannot repeat or already exist in this archive', (t) => {
  const { change, query } = fixture(t, ['missing-a', 'missing-b']);
  change("UPDATE issues SET id='a' WHERE id='missing-a'");
  expect(() => query()).toThrow('已有');
  change("UPDATE issues SET id='missing-b' WHERE kind='漏项'");
  expect(() => query()).toThrow('重复');
});
test('a damaged archive cannot silently turn a healthy row into a missing value', (t) => {
  const { query, change } = fixture(t);
  change('UPDATE records SET content=NULL WHERE ordinal=0');
  expect(() => query()).toThrow('缺失');
});

test('report samples catch changed values or issue details even when counts still match', (t) => {
  const { query, change, job, root } = fixture(t, undefined, ['original']);
  const save = () =>
    exportArchive({ ...job, destination: root, action: { kind: 'export', format: 'json' } });
  const before = readdirSync(root);
  change("UPDATE issues SET reason='changed' WHERE kind='采集异常'");
  expect(query).toThrow('异常清单与运行时摘要不一致');
  expect(save).toThrow('异常清单与运行时摘要不一致');
  change("UPDATE issues SET reason='original' WHERE kind='采集异常'");
  change("UPDATE records SET content=json_set(content,'$.title','changed') WHERE ordinal=0");
  expect(query).toThrow('归档记录与运行时摘要不一致');
  expect(save).toThrow('归档记录与运行时摘要不一致');
  expect(readdirSync(root)).toEqual(before);
  expect(readArchive({ ...job, preview: undefined, samples: undefined })).toMatchObject({
    total: 25,
  });
});

test('shutdown rejects queued and new reads but waits for all running workers including export', async (t) => {
  const { job, root } = fixture(t);
  const finish: Array<() => void> = [];
  const queue = new ArchiveQueue(
    (input) =>
      new Promise((resolve) => {
        finish.push(() =>
          resolve(
            input.action.kind === 'export'
              ? { kind: 'export', directory: root, format: 'json' }
              : readArchive(input),
          ),
        );
      }),
  );
  const reads = [queue.submit(job), queue.submit(job)];
  const waiting = queue.submit(job);
  const exporting = queue.export(
    { ...job, action: { kind: 'export', format: 'json' } },
    async () => root,
  );
  await Promise.resolve();
  let closed = false;
  const closing = queue.close().then(() => {
    closed = true;
  });
  await expect(waiting).rejects.toThrow('关闭');
  expect(() => queue.submit(job)).toThrow('关闭');
  expect(finish).toHaveLength(3);
  finish[0]();
  finish[1]();
  await Promise.all(reads);
  expect(closed).toBe(false);
  finish[2]();
  await Promise.all([closing, exporting]);
  expect(closed).toBe(true);
  expect(finish).toHaveLength(3);
});

test('a destination chosen after shutdown cannot start an export', async (t) => {
  const { job, root } = fixture(t);
  let selected!: (path: string) => void;
  const queue = new ArchiveQueue(async () => {
    throw Error('unexpected export');
  });
  const request = queue.export(
    { ...job, action: { kind: 'export', format: 'json' } },
    () =>
      new Promise((resolve) => {
        selected = resolve;
      }),
  );
  await queue.close();
  selected(root);
  await expect(request).resolves.toMatchObject({ directory: null });
});
test('only two readers run at once and superseded queued reads are discarded', async (t) => {
  const { job } = fixture(t);
  const ready: Array<() => void> = [];
  const queue = new ArchiveQueue(
    (input) =>
      new Promise((resolve) => {
        ready.push(() => resolve(readArchive(input)));
      }),
  );
  const first = queue.submit(job),
    second = queue.submit(job);
  const old = queue.submit(job);
  const last = queue.submit(job);
  await expect(old).rejects.toThrow('更新');
  expect(ready.length).toBe(2);
  ready[0]();
  ready[1]();
  await Promise.all([first, second]);
  expect(ready.length).toBe(3);
  ready[2]();
  await expect(last).resolves.toMatchObject({ total: 25 });
});
test.for(['task', 'attempt', 'environment', 'version', 'input_hash'])(
  'rejects a replaced %s on disk',
  (field, t) => {
    const { change, query } = fixture(t);
    change('UPDATE run SET ' + field + "='other'");
    expect(() => query()).toThrow('不一致');
  },
);

function sheet(bytes: Buffer, entry: string) {
  let pos = 0;
  while (bytes.readUInt32LE(pos) === 0x04034b50) {
    const length = bytes.readUInt16LE(pos + 26);
    const start = pos + 30 + length + bytes.readUInt16LE(pos + 28);
    const end = start + bytes.readUInt32LE(pos + 18);
    const name = bytes.toString('utf8', pos + 30, pos + 30 + length);
    const xml = inflateRawSync(bytes.subarray(start, end));
    expect(crc32(xml)).toBe(bytes.readUInt32LE(pos + 14));
    if (name === entry) return xml.toString();
    pos = end;
  }
  throw Error('entry missing ' + entry);
}

test('all five formats preserve whole-run context, duplicates and original evidence without overwrites', (t) => {
  const { job, root, file, change } = fixture(t, ['gone'], ['@SUM(1)']);
  change("CREATE TABLE unrelated(private TEXT); INSERT INTO unrelated VALUES ('unrelated')");
  change(
    "UPDATE run SET summary=json_set(summary,'$.preview[0].id','foreign-preview','$.extra','foreign-blob')",
  );
  const before = readFileSync(file);
  const save = (format: ArchiveFormat) => {
    const result = exportArchive({ ...job, destination: root, action: { kind: 'export', format } });
    if (result.kind !== 'export' || !result.directory) throw Error('missing export');
    const dir = result.directory;
    expect(JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))).toMatchObject({
      format,
      id: 'v1',
      projectId: ref.projectId,
      checks: { records: 25, missing: 1, failures: 2 },
    });
    return dir;
  };
  const csv = save('csv');
  const csvBytes = readFileSync(path.join(csv, 'records.csv'));
  expect(csvBytes.toString()).toContain('"\' =SUM(A1)"');
  expect(csvBytes.toString().trimEnd().split('\r\n')).toHaveLength(26);
  expect(readFileSync(path.join(csv, 'issues.csv'), 'utf8')).toContain('"\'@SUM(1)"');
  expect(save('csv')).not.toBe(csv);
  expect(readFileSync(path.join(csv, 'records.csv'))).toEqual(csvBytes);

  const xlsx = readFileSync(path.join(save('xlsx'), 'records.xlsx'));
  const data = sheet(xlsx, 'xl/worksheets/sheet1.xml');
  expect(data).toContain('t="inlineStr"');
  expect(data).toContain('>0001</t>');
  expect(data).toContain('&lt;f&gt;&amp;&lt;/f&gt;');
  expect(data).toContain('> =SUM(A1)</t>');
  expect(data).not.toContain('<f>');
  expect(sheet(xlsx, 'xl/worksheets/sheet2.xml')).toContain('漏项');
  const json = save('json');
  const rows = JSON.parse(readFileSync(path.join(json, 'records.json'), 'utf8'));
  expect(rows).toHaveLength(25);
  expect(rows[0].data).toMatchObject({
    title: '苹果',
    note: null,
    empty: '',
    formula: ' =SUM(A1)',
  });
  expect(rows[1].duplicate).toBe(true);
  expect(rows[4]).not.toHaveProperty('data');
  expect(rows[6].data).toBeNull();
  expect(JSON.parse(readFileSync(path.join(json, 'issues.json'), 'utf8'))).toHaveLength(4);
  const attachments = save('images');
  expect(readdirSync(attachments).filter((name) => name.endsWith('.png'))).toHaveLength(1);
  expect(JSON.parse(readFileSync(path.join(attachments, 'images.json'), 'utf8'))).toHaveLength(2);
  expect(readFileSync(path.join(attachments, rows[0].image + '.png'), 'base64')).toBe(pngBase64);

  const db = new DatabaseSync(path.join(save('sqlite'), 'records.sqlite'), { readOnly: true });
  try {
    expect(db.prepare('SELECT count(*) AS n FROM records').get()?.n).toBe(25);
    expect(db.prepare('SELECT count(*) AS n FROM images').get()?.n).toBe(1);
    expect(
      db.prepare("SELECT name FROM sqlite_schema WHERE name='unrelated'").get(),
    ).toBeUndefined();
    expect(db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok');
    const summary = String(db.prepare('SELECT summary FROM run').get()?.summary);
    expect(summary).not.toContain('foreign-');
    expect(JSON.parse(summary).preview[0].id).toBe('a');
  } finally {
    db.close();
  }
  expect(readFileSync(file)).toEqual(before);
});

test('CSV protects cells and Excel never silently truncates', () => {
  for (const value of [
    '=1',
    ' +2',
    '-1',
    '@test',
    '\t=2',
    '\n+2',
    '\ufeff -2',
    '\u200b＝1',
    '＋1',
    '＠x',
  ]) {
    expect(csvLine([value])).toBe('"\'' + value + '"\r\n');
  }
  expect(csvLine(['a,b', 'a"b', 'a\nb'])).toBe('"a,b","a""b","a\nb"\r\n');
  expect(() => workbook([['x'.repeat(32768)]], [])).toThrow('32767');
});

test('cancelled exports write nothing and damaged image exports have no completion receipt', async (t) => {
  const { job, change, root, record } = fixture(t);
  const queue = new ArchiveQueue(async (input) => exportArchive(input));
  const action = { kind: 'export', format: 'images' } as const;
  const input = archiveJob(root, [record], { ref, action });
  expect(() => queue.submit(input)).toThrow('位置');
  const before = readdirSync(root);
  await expect(queue.export(input, async () => undefined)).resolves.toMatchObject({
    directory: null,
  });
  expect(readdirSync(root)).toEqual(before);
  change("UPDATE images SET png=x'AA'");
  await expect(queue.export({ ...job, action }, async () => root)).rejects.toThrow('校验失败');
  const dir = readdirSync(root).find((n) => n.startsWith('BES-'))!;
  expect(readdirSync(path.join(root, dir))).not.toContain('manifest.json');
});
