import { closeSync, lstatSync, mkdtempSync, openSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { archiveSchema } from '@/runner/result-archive';
import { ensure } from '@/shared/errors';
import type { ArchiveResponse } from '@/contracts/archive';
import type { ArchiveJob } from './archive-access';
import {
  imageBytes,
  issues,
  records,
  recordFields,
  scanArchive,
  withArchive,
  type RecordRow,
} from './archive-reader';
import { csvLine, workbook } from './archive-spreadsheet';

function writeParts(file: string, parts: Iterable<string | Buffer>) {
  const fd = openSync(file, 'wx', 0o600);
  try {
    for (const part of parts) writeFileSync(fd, part);
  } finally {
    closeSync(fd);
  }
}

function cell(value: unknown) {
  if (value === undefined) return '';
  if (value === '') return '""';
  return typeof value === 'string' ? value : JSON.stringify(value);
}
function* table(db: DatabaseSync, keys: string[]) {
  yield [
    '序号',
    '编号',
    '数据集',
    '重复编号',
    '记录异常',
    '截图 SHA-256',
    '数据状态',
    ...keys.map((key) => '字段 · ' + key),
  ];
  for (const row of records(db)) {
    const values = new Map(recordFields(row));
    yield [
      String(row.ordinal + 1),
      row.id ?? '',
      row.dataset || '记录',
      row.duplicate ? '是' : '否',
      row.error ?? '',
      row.image ?? '',
      row.content === null
        ? '缺失'
        : row.data === null
          ? 'null'
          : row.data === ''
            ? '空字符串'
            : '有数据',
      ...keys.map((key) => cell(values.get(key))),
    ];
  }
}
function* exceptionTable(db: DatabaseSync) {
  yield ['异常类型', '编号', '序号', '原因'];
  for (const issue of issues(db))
    yield [
      issue.kind,
      issue.id ?? '',
      issue.ordinal === null ? '' : String(issue.ordinal + 1),
      issue.reason,
    ];
}
function* csv(rows: Iterable<string[]>) {
  yield '\ufeff';
  for (const row of rows) yield csvLine(row);
}
function* jsonArray(values: Iterable<unknown>) {
  yield '[';
  let first = true;
  for (const value of values) {
    yield (first ? '' : ',') + '\n' + JSON.stringify(value);
    first = false;
  }
  yield '\n]';
}
function* jsonRows(db: DatabaseSync, attachments?: string) {
  const written = new Set<string>();
  for (const row of records(db)) {
    const { ordinal, id, image } = row;
    if (attachments) {
      if (!image) continue;
      const file = image + '.png';
      if (!written.has(image)) {
        writeParts(path.join(attachments, file), [imageBytes(db, image)]);
        written.add(image);
      }
      yield { ordinal, id, image, file };
    } else {
      yield {
        ordinal,
        id,
        dataset: row.dataset,
        data: row.data,
        error: row.error,
        duplicate: row.duplicate,
        image,
      };
    }
  }
}

// Rebuild just the four archive tables. Never export unrelated SQLite objects, free pages or stale files.
function databaseCopy(db: DatabaseSync, file: string, job: ArchiveJob) {
  closeSync(openSync(file, 'wx', 0o600));
  const copy = new DatabaseSync(file);
  try {
    copy.exec(archiveSchema);
    const { projectId, version, inputHash, id, profileId } = job.ref;
    const created = db.prepare('SELECT created FROM run').get()!.created;
    const preview: { id: string | null; content: string | null; image: string | null }[] = [];
    const samples: string[] = [];
    const insertImage = copy.prepare('INSERT INTO images VALUES (?,?)');
    const insertRecord = copy.prepare('INSERT INTO records VALUES (?,?,?,?,?)');
    const insertIssue = copy.prepare('INSERT INTO issues VALUES (?,?,?,?)');
    const written = new Set<string>();
    for (const row of records(db)) {
      if (preview.length < 3)
        preview.push({
          id: row.id,
          content: row.content?.slice(0, 1024) ?? null,
          image: row.image,
        });
      if (row.image && !written.has(row.image)) {
        insertImage.run(row.image, imageBytes(db, row.image));
        written.add(row.image);
      }
      insertRecord.run(row.ordinal, row.id, row.content, row.image, row.error);
    }
    for (const item of issues(db)) {
      if (samples.length < 5)
        samples.push([item.kind, item.id, item.reason].filter(Boolean).join(' · ').slice(0, 200));
      insertIssue.run(item.kind, item.id, item.ordinal, item.reason);
    }
    const summary = {
      kind: 'bes.archive.v1',
      task: projectId,
      attempt: id,
      ...job.summary,
      preview,
      samples,
    };
    copy
      .prepare('INSERT INTO run VALUES (?,?,?,?,?,?,?)')
      .run(projectId, version, inputHash, id, profileId, created, JSON.stringify(summary));
    copy.exec('COMMIT');
    ensure(
      copy.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok' &&
        !copy.prepare('PRAGMA foreign_key_check').get(),
      '导出数据库完整性检查失败',
    );
  } finally {
    copy.close();
  }
}

export function exportArchive(job: ArchiveJob): ArchiveResponse {
  const { action, destination, ref } = job;
  ensure(
    action.kind === 'export' &&
      destination &&
      path.isAbsolute(destination) &&
      lstatSync(destination).isDirectory(),
    '请选择普通目录',
  );
  const { format } = action;
  return withArchive(job, (db) => {
    const keys = new Set<string>();
    const includeColumns = format === 'xlsx' || format === 'csv';
    const { issues: preview, ...checks } = scanArchive(db, job, (row: RecordRow) => {
      if (includeColumns) {
        for (const [name] of recordFields(row)) keys.add(name);
        ensure(keys.size <= 16377, '业务字段过多，请改用 JSON 或 SQLite。');
      }
    });
    if (format === 'images') ensure(checks.images > 0, '本次没有截图附件');
    if (format === 'images' || format === 'sqlite')
      ensure(checks.missingImages === 0, '截图附件缺失，不能完整导出。');
    const directory = mkdtempSync(
      path.join(destination, 'BES-' + ref.id.slice(0, 12) + '-' + format + '-'),
    );
    const file = (name: string) => path.join(directory, name);
    try {
      switch (format) {
        case 'xlsx':
          writeParts(file('records.xlsx'), [workbook(table(db, [...keys]), exceptionTable(db))]);
          break;
        case 'csv':
          writeParts(file('records.csv'), csv(table(db, [...keys])));
          writeParts(file('issues.csv'), csv(exceptionTable(db)));
          break;
        case 'json':
          writeParts(file('records.json'), jsonArray(jsonRows(db)));
          writeParts(file('issues.json'), jsonArray(issues(db)));
          break;
        case 'images':
          writeParts(file('images.json'), jsonArray(jsonRows(db, directory)));
          break;
        case 'sqlite':
          databaseCopy(db, file('records.sqlite'), job);
          break;
      }
      const { id, projectId, profileId, runId, executionId, version, inputHash } = ref;
      const manifest = {
        kind: 'bes.archive-export.v1',
        format,
        id,
        projectId,
        profileId,
        runId,
        executionId,
        version,
        inputHash,
        status: job.summary.status,
        checks,
        created: new Date().toISOString(),
      };
      writeParts(file('manifest.json'), [JSON.stringify(manifest, null, 2)]);
      return { kind: 'export', directory, format };
    } catch (error) {
      throw Error('导出未完成，请勿使用此目录中的部分文件。' + directory + ' · ' + String(error), {
        cause: error,
      });
    }
  });
}
