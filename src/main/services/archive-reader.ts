import { createHash } from 'node:crypto';
import { lstatSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite';
import {
  archivePageSize,
  type ArchivePage,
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
      nullableText(image) &&
      (!image || /^[0-9a-f]{64}$/.test(image)) &&
      nullableText(error) &&
      nullableText(content),
    '归档记录已损坏',
  );
  const data: unknown = content === null ? undefined : JSON.parse(content);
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
type RecordRow = ReturnType<typeof readRecord>;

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
    .prepare('SELECT ordinal,id,image,error,content FROM records ORDER BY ordinal')
    .iterate()) {
    const row = readRecord(raw);
    ensure(row.ordinal === next++, '归档记录序号不连续');
    if (row.id) {
      row.duplicate = seen.has(row.id);
      seen.add(row.id);
    }
    yield row;
  }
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
  const result: ArchivePage = { kind: 'rows', datasets: [], rows: [], total: 0 };
  let count = 0,
    images = 0,
    duplicates = 0;
  for (const row of records(db)) {
    count++;
    if (row.image) images++;
    if (row.duplicate) duplicates++;
    if (row.ordinal === anchor?.ordinal) {
      result.selected = {
        ...present(row),
        content: row.content?.slice(0, 131072) ?? null,
        truncated: (row.content?.length ?? 0) > 131072,
      };
    }
    if (anchor && !related(row, anchor)) continue;
    groups.set(row.dataset, (groups.get(row.dataset) ?? 0) + 1);
    ensure(groups.size <= 1000, '数据集超过 1000 组，无法载入选择列表。');
    if (query.dataset !== null && row.dataset !== query.dataset) continue;
    if (
      (query.filter === '有截图' && !row.image) ||
      (query.filter === '无截图' && row.image) ||
      (query.filter === '异常记录' && !row.error) ||
      (query.filter === '重复编号' && !row.duplicate)
    )
      continue;
    if (
      search &&
      ![row.id, row.content, row.error].some((value) => value?.toLowerCase().includes(search))
    )
      continue;
    if (result.total++ >= query.page * archivePageSize && result.rows.length < archivePageSize)
      result.rows.push(present(row));
  }
  ensure(
    count === job.summary.records &&
      images === job.summary.images &&
      duplicates === job.summary.duplicates,
    '归档记录与运行时摘要不一致',
  );
  result.datasets = Array.from(groups, ([name, count]) => ({ name, count }));
  return result;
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

export function readArchive(job: ArchiveJob): ArchiveResponse {
  const { root, ref, summary, action } = job;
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
        typeof run.summary === 'string' &&
        JSON.stringify(dailySummary(JSON.parse(run.summary), ref.id, ref.projectId)) ===
          JSON.stringify(summary),
      '归档与运行报告不一致，已停止读取',
    );
    if (action.kind === 'image') {
      const record = db.prepare('SELECT image FROM records WHERE ordinal=?').get(action.ordinal);
      ensure(record?.image === action.digest, '截图与所选记录不匹配');
      return { ...action, png: imageBytes(db, action.digest, true).toString('base64') };
    }
    return readPage(db, job, action);
  } finally {
    db.close();
  }
}
