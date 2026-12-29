import { createHash, randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, lstatSync, readdirSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import path from 'node:path';

export interface ArchiveScope {
  root: string;
  task: string;
  version: string;
  inputHash: string;
  attempt?: string;
  environment?: string;
}

export interface DailyResult {
  kind: 'bes.records.v1';
  records: { id: string; data: unknown; pngBase64?: string; error?: string }[];
  expectedIds?: string[];
  issues?: string[];
  interrupted?: boolean;
}

const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const validId = (value: unknown): value is string =>
  typeof value === 'string' && !!value.trim() && value.length <= 512 && !value.includes('\0');

export function pngChunksValid(bytes: Buffer) {
  if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return false;
  let data = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + 8 + length;
    if (
      end + 4 > bytes.length ||
      crc32(bytes.subarray(offset + 4, end)) !== bytes.readUInt32BE(end)
    )
      return false;
    const kind = bytes.toString('latin1', offset + 4, offset + 8);
    if (offset === 8 && (kind !== 'IHDR' || length !== 13)) return false;
    if (kind === 'IDAT' && length) data = true;
    if (kind === 'IEND') return data && length === 0 && end + 4 === bytes.length;
    offset = end + 4;
  }
  return false;
}

export function isDailyResult(
  value: unknown,
): value is Record<string, unknown> & { kind: 'bes.records.v1' } {
  return object(value) && value.kind === 'bes.records.v1';
}

export function archiveResult(scope: ArchiveScope, value: unknown) {
  return persist(scope, value, false);
}
export const archiveSchema = `PRAGMA foreign_keys=ON; BEGIN;
      CREATE TABLE run(task TEXT,version TEXT,input_hash TEXT,attempt TEXT,environment TEXT,created TEXT,summary TEXT);
      CREATE TABLE images(sha256 TEXT PRIMARY KEY,png BLOB NOT NULL);
      CREATE TABLE records(ordinal INTEGER PRIMARY KEY,id TEXT,content TEXT,image TEXT REFERENCES images,error TEXT);
      CREATE TABLE issues(kind TEXT,id TEXT,ordinal INTEGER,reason TEXT);`;
function persist(scope: ArchiveScope, value: unknown, failed: boolean) {
  const { task, version, inputHash, environment } = scope;
  const attempt = scope.attempt ?? randomUUID();
  if (![task, version, inputHash].every(validId) || !/^[a-zA-Z0-9_-]{1,128}$/.test(attempt))
    throw Error('Invalid archive identity');
  if (!isDailyResult(value) || !Array.isArray(value.records))
    throw Error('Expected bes.records.v1 records');
  const directory = path.join(scope.root, hash(task));
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!lstatSync(directory).isDirectory()) throw Error('Unsafe task directory');
  const file = path.join(directory, attempt + '.sqlite');
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
  closeSync(openSync(file, 'wx', 0o600));
  const db = new DatabaseSync(file);
  try {
    db.exec(archiveSchema);
    const issue = db.prepare('INSERT INTO issues VALUES(?,?,?,?)');
    const image = db.prepare('INSERT OR IGNORE INTO images VALUES(?,?)');
    const row = db.prepare('INSERT INTO records VALUES(?,?,?,?,?)');
    const seen = new Set<string>();
    const samples: string[] = [];
    const preview: { id: string | null; content: string | null; image: string | null }[] = [];
    let duplicates = 0,
      missing = 0,
      failures = 0,
      images = 0;
    function note(kind: string, id: string | null, index: number | null, reason: string) {
      issue.run(kind, id, index, reason);
      if (samples.length < 5)
        samples.push([kind, id, reason].filter(Boolean).join(' · ').slice(0, 200));
    }
    const expected = value.expectedIds;
    if (
      expected !== undefined &&
      (!Array.isArray(expected) ||
        !expected.every(validId) ||
        new Set(expected).size !== expected.length)
    )
      throw Error('Invalid expectedIds');
    if (value.interrupted !== undefined && typeof value.interrupted !== 'boolean')
      throw Error('Invalid interrupted flag');
    if (value.issues !== undefined) {
      if (!Array.isArray(value.issues)) throw Error('Invalid issues');
      for (const reason of value.issues) {
        if (typeof reason !== 'string') throw Error('Invalid issue');
        note('采集异常', null, null, reason);
        failures++;
      }
    }
    for (const [index, item] of value.records.entries()) {
      if (!object(item)) throw Error('Invalid record');
      const id = validId(item.id) ? item.id : null;
      if (id && seen.has(id)) {
        duplicates++;
        note('重复', id, index, '');
      }
      if (id) seen.add(id);
      const errors: string[] = [];
      if (!id) errors.push('缺少有效编号');
      const content = JSON.stringify(item.data);
      if (content === undefined) errors.push('缺少数据');
      if (item.error !== undefined)
        errors.push(typeof item.error === 'string' && item.error ? item.error : '记录异常');
      let digest: string | null = null;
      if (item.pngBase64 !== undefined) {
        const bytes = Buffer.from(
          typeof item.pngBase64 === 'string' ? item.pngBase64 : '',
          'base64',
        );
        if (!pngChunksValid(bytes) || bytes.toString('base64') !== item.pngBase64)
          errors.push('截图格式错误');
        else {
          digest = hash(bytes);
          image.run(digest, bytes);
          images++;
        }
      }
      if (errors.length) {
        failures++;
        note('记录异常', id, index, errors.join(' / '));
      }
      if (preview.length < 3)
        preview.push({ id, content: content?.slice(0, 1024) ?? null, image: digest });
      row.run(index, id, content ?? null, digest, errors.length ? errors.join(' / ') : null);
    }
    if (Array.isArray(expected))
      for (const id of expected)
        if (!seen.has(id)) {
          missing++;
          note('漏项', id, null, '');
        }
    const summary = {
      kind: 'bes.archive.v1' as const,
      attempt,
      task,
      version,
      inputHash,
      status: value.interrupted
        ? 'interrupted'
        : failed
          ? 'failed'
          : failures || duplicates || missing
            ? 'partial'
            : 'completed',
      records: value.records.length,
      images,
      duplicates,
      missing: expected === undefined ? null : missing,
      failures,
      samples,
      preview,
      file: path.join(hash(task), attempt + '.sqlite'),
    };
    db.prepare('INSERT INTO run VALUES(?,?,?,?,?,?,?)').run(
      task,
      version,
      inputHash,
      attempt,
      environment ?? null,
      new Date().toISOString(),
      JSON.stringify(summary),
    );
    db.exec('COMMIT');
    if (
      db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get()
    )
      throw Error('Archive integrity failure');
    return summary;
  } finally {
    db.close();
  }
}

export function dailySummary(value: unknown, attempt: string, task: string) {
  if (
    !object(value) ||
    value.kind !== 'bes.archive.v1' ||
    value.attempt !== attempt ||
    value.task !== task
  )
    return;
  const { status, records, images, duplicates, missing, failures, version, inputHash } = value;
  const count = (n: unknown): n is number =>
    typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  if (
    (status !== 'completed' &&
      status !== 'partial' &&
      status !== 'interrupted' &&
      status !== 'failed') ||
    !count(records) ||
    !count(images) ||
    !count(duplicates) ||
    !(missing === null || count(missing)) ||
    !count(failures) ||
    !validId(version) ||
    !validId(inputHash)
  )
    return;
  return {
    status,
    records,
    images,
    duplicates,
    missing,
    failures,
    version,
    inputHash,
    file: path.join(hash(task), attempt + '.sqlite'),
  };
}

/** Node entry. Keep the original exception visible to the caller even when saving fails. */
export async function runArchived(
  scope: ArchiveScope,
  collect: () => Promise<DailyResult>,
  signal?: AbortSignal,
) {
  let result: DailyResult;
  try {
    signal?.throwIfAborted();
    result = await collect();
  } catch (error) {
    try {
      persist(
        scope,
        {
          kind: 'bes.records.v1',
          records: [],
          interrupted: !!signal?.aborted,
          issues: [String(error)],
        },
        true,
      );
    } catch (saveError) {
      throw new AggregateError([error, saveError], 'Collector and failure archive both failed', {
        cause: error,
      });
    }
    throw error;
  }
  if (signal?.aborted) {
    archiveResult(scope, { ...result, interrupted: true });
    signal.throwIfAborted();
  }
  return archiveResult(scope, result);
}

/** Read one task's own files only. A broken run is retained and listed separately. */
export function archiveHistory(root: string, task: string) {
  const directory = path.join(root, hash(task));
  const info = lstatSync(directory, { throwIfNoEntry: false });
  if (!info) return [];
  if (!info.isDirectory()) throw Error('Unsafe task directory');
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.name.endsWith('.sqlite'))
    .map((entry) => {
      const attempt = entry.name.slice(0, -7);
      try {
        if (!entry.isFile()) throw Error('Invalid archive entry');
        const db = new DatabaseSync(path.join(directory, entry.name), { readOnly: true });
        try {
          const row = db.prepare('SELECT task,attempt,created,summary FROM run').get();
          if (
            row?.task !== task ||
            row.attempt !== attempt ||
            typeof row.created !== 'string' ||
            typeof row.summary !== 'string'
          )
            throw Error('Invalid archive identity');
          const summary = dailySummary(JSON.parse(row.summary), attempt, task);
          if (!summary) throw Error('Invalid archive summary');
          return { attempt, created: row.created, summary };
        } finally {
          db.close();
        }
      } catch (error) {
        return { attempt, created: '', error: String(error) };
      }
    })
    .sort((a, b) => b.created.localeCompare(a.created));
}
