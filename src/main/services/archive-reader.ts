import { createHash } from 'node:crypto';
import { lstatSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite';
import {
  archivePageSize,
  type ArchivePage,
  type ArchiveChecks,
  type ArchiveIssue,
  type ArchiveQuery,
  type ArchiveResponse,
  type ArchiveRow,
} from '@/contracts/archive';
import { dailySummary, pngChunksValid } from '@/runner/result-archive';
import { ensure } from '@/shared/errors';
import type { ArchiveJob } from './archive-access';

type Raw = Record<string, SQLOutputValue>;
const nullableText = (value: unknown): value is string | null =>
  value === null || typeof value === 'string';
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);
const short = (value: string, limit = 256) =>
  value.length > limit ? value.slice(0, limit) + '…' : value;

function readRecord(row: Raw) {
  const { ordinal, id, image, error, content } = row;
  ensure(
    typeof ordinal === 'number' &&
      Number.isSafeInteger(ordinal) &&
      ordinal >= 0 &&
      nullableText(id) &&
      (id === null || (!!id.trim() && id.length <= 512)) &&
      nullableText(image) &&
      (image === null || /^[0-9a-f]{64}$/.test(image)) &&
      nullableText(error) &&
      nullableText(content),
    '归档记录已损坏',
  );
  const data: unknown = content === null ? undefined : JSON.parse(content);
  ensure((id !== null && content !== null) || !!error, '编号或数据缺失且没有对应的异常记录');
  const fields = object(data) ? data : undefined;
  const label = fields?.dataset ?? fields?.datasetId;
  const dataset = typeof label === 'string' && label.trim() && label.length <= 128 ? label : '';
  const links = Array.isArray(fields?.relatedIds)
    ? fields.relatedIds.filter((v): v is string => typeof v === 'string' && !!v.trim())
    : [];
  const order = fields?.orderId ?? fields?.sourceOrderId;
  const orderId =
    typeof order === 'string' && order.trim()
      ? order
      : typeof order === 'number' && Number.isSafeInteger(order)
        ? String(order)
        : null;
  return { ordinal, id, image, error, content, data, dataset, links, orderId, duplicate: false };
}
export type RecordRow = ReturnType<typeof readRecord>;

function related(a: RecordRow, b: RecordRow) {
  if (a.ordinal === b.ordinal) return false;
  return !!(
    (a.id && (a.id === b.id || b.links.includes(a.id))) ||
    (b.id && a.links.includes(b.id)) ||
    (a.orderId && a.orderId === b.orderId)
  );
}

export function recordFields(row: RecordRow): [string, unknown][] {
  return object(row.data)
    ? Object.entries(row.data)
    : row.content === null
      ? []
      : [['值', row.data]];
}
function present(row: RecordRow): ArchiveRow {
  const { ordinal, id, dataset, image, error, duplicate } = row;
  const entries = recordFields(row);
  return {
    ordinal,
    id,
    dataset,
    image,
    error: error && short(error, 1024),
    duplicate,
    fields: entries
      .slice(0, 16)
      .filter(([key]) => key.length <= 128)
      .map(([name, value]) => ({
        name,
        value: value === null ? '空值 (null)' : value === '' ? '空字符串' : short(text(value)),
      })),
    more: entries.length > 16 || entries.some(([key]) => key.length > 128),
  };
}

export function* records(db: DatabaseSync) {
  const seen = new Set<string>();
  let next = 0;
  for (const raw of db
    .prepare(
      `SELECT r.ordinal,r.id,r.image,r.error,r.content,i.duplicates,i.failures FROM records r
      LEFT JOIN (SELECT ordinal,sum(kind='重复') AS duplicates,sum(kind='记录异常') AS failures
        FROM issues WHERE ordinal IS NOT NULL GROUP BY ordinal) i ON i.ordinal=r.ordinal ORDER BY r.ordinal`,
    )
    .iterate()) {
    const row = readRecord(raw);
    ensure(row.ordinal === next++, '归档记录序号不连续');
    if (row.id) {
      row.duplicate = seen.has(row.id);
      seen.add(row.id);
    }
    ensure(
      (raw.duplicates ?? 0) === Number(row.duplicate) &&
        (raw.failures ?? 0) === Number(!!row.error),
      '记录异常或重复编号与清单不一致',
    );
    yield row;
  }
}

export function* issues(db: DatabaseSync): Generator<ArchiveIssue> {
  for (const row of db
    .prepare(
      `SELECT i.kind,i.id,i.ordinal,i.reason,r.ordinal AS row_number,r.id AS record_id,r.error
    FROM issues i LEFT JOIN records r ON r.ordinal=i.ordinal ORDER BY i.rowid`,
    )
    .iterate()) {
    const { kind, id, ordinal, reason } = row;
    ensure(
      nullableText(id) &&
        (id === null || id.length <= 512) &&
        typeof reason === 'string' &&
        ((kind === '采集异常' && ordinal === null && id === null) ||
          (kind === '漏项' && ordinal === null && !!id) ||
          ((kind === '重复' || kind === '记录异常') &&
            typeof ordinal === 'number' &&
            ordinal === row.row_number &&
            id === row.record_id &&
            (kind === '重复' ? !!id : row.error === reason))),
      '归档异常条目损坏或归属不一致',
    );
    yield { kind, id, ordinal, reason };
  }
}

function inspectIssues(db: DatabaseSync, job: ArchiveJob, page: number) {
  const checks: ArchiveChecks = {
    records: 0,
    duplicates: 0,
    missing: null,
    failures: 0,
    images: 0,
    missingImages: 0,
    noData: 0,
    nullData: 0,
    emptyText: 0,
    issues: [],
  };
  const missingIds = new Set<string>();
  let duplicates = 0,
    index = 0;
  for (const issue of issues(db)) {
    if (issue.kind === '重复') duplicates++;
    else if (issue.kind === '漏项') {
      ensure(
        issue.id && issue.id.trim() && !issue.id.includes('\0') && !missingIds.has(issue.id),
        '漏项编号无效或重复',
      );
      missingIds.add(issue.id);
    } else checks.failures++;
    if (index++ >= page * archivePageSize && checks.issues.length < archivePageSize)
      checks.issues.push({ ...issue, reason: short(issue.reason, 1024) });
  }
  ensure(
    duplicates === job.summary.duplicates &&
      checks.failures === job.summary.failures &&
      missingIds.size === (job.summary.missing ?? 0),
    '异常清单与运行时摘要不一致',
  );
  if (job.summary.missing !== null) checks.missing = missingIds.size;
  const absent = db
    .prepare(
      'SELECT count(*) AS n FROM records r LEFT JOIN images i ON r.image=i.sha256 WHERE r.image IS NOT NULL AND i.sha256 IS NULL',
    )
    .get();
  checks.missingImages = Number(absent?.n);
  return { checks, missingIds };
}

function matches(row: RecordRow, term: string) {
  const pending = [row.id ?? undefined, row.error ?? undefined, row.data];
  while (pending.length) {
    const item = pending.pop();
    if (item === undefined) continue;
    if (Array.isArray(item)) {
      for (const value of item) pending.push(value);
    } else if (object(item)) {
      for (const [name, value] of Object.entries(item)) {
        if (name.toLowerCase().includes(term)) return true;
        pending.push(value);
      }
    } else if (String(item).toLowerCase().includes(term)) return true;
  }
  return false;
}

export function scanArchive(
  db: DatabaseSync,
  job: ArchiveJob,
  visit: (row: RecordRow) => void,
  issuePage = 0,
) {
  const { checks, missingIds } = inspectIssues(db, job, issuePage);
  for (const row of records(db)) {
    ensure(!row.id || !missingIds.has(row.id), '漏项清单包含本次已有的记录编号');
    checks.records++;
    if (row.image) checks.images++;
    if (row.duplicate) checks.duplicates++;
    if (row.content === null) checks.noData++;
    else if (row.data === null) checks.nullData++;
    else if (row.data === '') checks.emptyText++;
    visit(row);
  }
  ensure(
    checks.records === job.summary.records &&
      checks.images === job.summary.images &&
      checks.duplicates === job.summary.duplicates,
    '归档记录与运行时摘要不一致',
  );
  checkReportSamples(db, job);
  return checks;
}

function readPage(db: DatabaseSync, job: ArchiveJob, query: ArchiveQuery): ArchivePage {
  const selected =
    query.relatedTo === undefined
      ? undefined
      : db
          .prepare('SELECT ordinal,id,image,error,content FROM records WHERE ordinal=?')
          .get(query.relatedTo);
  ensure(query.relatedTo === undefined || selected, '所选记录不存在');
  const anchor = selected && readRecord(selected);
  const groups = new Map<string, number>();
  const search = query.search.trim().toLowerCase();
  let total = 0;
  const rows: ArchiveRow[] = [];
  let detail: ArchivePage['selected'];
  const checks = scanArchive(
    db,
    job,
    (row) => {
      if (row.ordinal === anchor?.ordinal) {
        detail = {
          ...present(row),
          content: row.content?.slice(0, 131072) ?? null,
          truncated: (row.content?.length ?? 0) > 131072,
        };
      }
      if (anchor && !related(row, anchor)) return;
      groups.set(row.dataset, (groups.get(row.dataset) ?? 0) + 1);
      ensure(groups.size <= 1000, '数据集超过 1000 组，无法载入选择列表。');
      if (query.dataset !== null && row.dataset !== query.dataset) return;
      if (
        (query.filter === '有截图' && !row.image) ||
        (query.filter === '无截图' && row.image) ||
        (query.filter === '异常记录' && !row.error) ||
        (query.filter === '重复编号' && !row.duplicate)
      )
        return;
      if (search && !matches(row, search)) return;
      if (total++ >= query.page * archivePageSize && rows.length < archivePageSize)
        rows.push(present(row));
    },
    query.issuePage,
  );
  return {
    kind: 'rows',
    checks,
    selected: detail,
    rows,
    total,
    datasets: Array.from(groups, ([name, count]) => ({ name, count })),
  };
}

export function imageBytes(db: DatabaseSync, digest: string, preview = false) {
  const row = db.prepare('SELECT length(png) AS size FROM images WHERE sha256=?').get(digest);
  ensure(row && typeof row.size === 'number', '截图附件缺失');
  ensure(!preview || row.size <= 16 * 1024 * 1024, '截图超过 16 MiB，无法预览');
  const raw = db.prepare('SELECT png FROM images WHERE sha256=?').get(digest)?.png;
  ensure(raw instanceof Uint8Array, '截图数据损坏');
  const bytes = Buffer.from(raw);
  ensure(
    createHash('sha256').update(bytes).digest('hex') === digest && pngChunksValid(bytes),
    '截图校验失败',
  );
  ensure(
    !preview || bytes.readUInt32BE(16) * bytes.readUInt32BE(20) <= 40000000,
    '截图尺寸过大，无法预览',
  );
  return bytes;
}

/** Compare only the evidence retained in the report. Older reports can lack either sample. */
function checkReportSamples(db: DatabaseSync, job: ArchiveJob) {
  const { preview, samples } = job;
  if (preview !== undefined) {
    const rows = db.prepare('SELECT id,content,image FROM records ORDER BY ordinal LIMIT 3').all();
    ensure(
      Array.isArray(preview) &&
        preview.length === rows.length &&
        rows.every((row, i) => {
          const expected: unknown = preview[i];
          return (
            object(expected) &&
            nullableText(row.content) &&
            expected.id === row.id &&
            expected.image === row.image &&
            expected.content === (row.content?.slice(0, 1024) ?? null)
          );
        }),
      '归档记录与运行时摘要不一致',
    );
  }
  if (samples !== undefined) {
    const rows = db.prepare('SELECT kind,id,reason FROM issues ORDER BY rowid LIMIT 5').all();
    ensure(
      Array.isArray(samples) &&
        samples.length === rows.length &&
        rows.every(
          (row, i) =>
            [row.kind, row.id, row.reason].filter(Boolean).join(' · ').slice(0, 200) === samples[i],
        ),
      '异常清单与运行时摘要不一致',
    );
  }
}

export function withArchive<T>(job: ArchiveJob, visit: (db: DatabaseSync) => T): T {
  const { root, ref, summary } = job;
  // Only dailySummary constructs this path, ignoring the report's file field.
  const file = path.join(root, summary.file);
  for (const entry of [root, path.dirname(file), file]) {
    const stat = lstatSync(entry, { throwIfNoEntry: false });
    ensure(stat, '找不到本次归档文件，请检查本机存储。');
    ensure(entry === file ? stat.isFile() : stat.isDirectory(), '归档路径不是普通文件或目录');
  }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
    const tables = db
      .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND sql LIKE 'CREATE TABLE %'")
      .all();
    ensure(
      ['run', 'records', 'images', 'issues'].every((name) =>
        tables.some((row) => row.name === name),
      ),
      '归档结构损坏或版本不支持',
    );
    const runs = db
      .prepare(
        'SELECT task,attempt,version,input_hash,environment,created,summary FROM run LIMIT 2',
      )
      .all();
    const run = runs[0];
    ensure(
      runs.length === 1 &&
        run.task === ref.projectId &&
        run.attempt === ref.id &&
        run.environment === ref.profileId &&
        run.version === ref.version &&
        run.input_hash === ref.inputHash &&
        typeof run.created === 'string' &&
        Number.isFinite(Date.parse(run.created)) &&
        new Date(run.created).toISOString() === run.created &&
        typeof run.summary === 'string' &&
        JSON.stringify(dailySummary(JSON.parse(run.summary), ref.id, ref.projectId)) ===
          JSON.stringify(summary),
      '归档与运行报告不一致，已停止读取',
    );
    return visit(db);
  } finally {
    db.close();
  }
}
export function readArchive(job: ArchiveJob): ArchiveResponse {
  const { action } = job;
  ensure(action.kind !== 'export', '无效的查询');
  return withArchive(job, (db) => {
    if (action.kind === 'image') {
      checkReportSamples(db, job);
      const record = db.prepare('SELECT image FROM records WHERE ordinal=?').get(action.ordinal);
      ensure(record?.image === action.digest, '截图与所选记录不匹配');
      return { ...action, png: imageBytes(db, action.digest, true).toString('base64') };
    }
    return readPage(db, job, action);
  });
}
