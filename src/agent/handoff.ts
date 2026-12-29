import { createHash } from 'node:crypto';
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { Input, tutorialRead } from './contracts.ts';
import { BesError, check, digest, id, object, type Data } from './transport.ts';

const issued = z.object({
  schemaVersion: z.literal(1),
  instanceId: id,
  projectId: id,
  authorizationId: z.uuid(),
  expiresAt: z.iso.datetime(),
});
const demo = z.object({
  instanceId: id,
  projectId: id,
  runId: id,
  createdAt: z.iso.datetime(),
  sealedAt: z.iso.datetime(),
});
export const tutorialFile = issued.extend(demo.shape);
export const deliveryFile = issued.extend({
  profileId: id,
  runId: id.optional(),
  configRevision: z.int().nonnegative(),
  expectedRevision: z.int().nonnegative(),
  requiresLoginCheck: z.boolean(),
  file: z.string(),
});
export function sha256(data: Buffer | string) {
  return createHash('sha256').update(data).digest('hex');
}
export function binding(file: unknown) {
  return sha256(JSON.stringify(file));
}

export async function stageScript(
  directory: string,
  grant: z.output<typeof deliveryFile>,
  source: string,
  signal?: AbortSignal,
) {
  const folder = path.join(path.dirname(directory), 'incoming-' + grant.authorizationId);
  const file = path.join(folder, 'collect.mjs');
  const bytes = Buffer.from(source, 'utf8');
  check(
    bytes.length > 0 && bytes.length <= 1048576 && bytes.toString('utf8') === source,
    'INVALID_SCRIPT',
    'Use up to 1 MiB of valid UTF-8.',
  );
  check(
    file === grant.file && path.basename(directory) === 'connection',
    'DELIVERY_PATH',
    'Invalid delivery location.',
  );
  try {
    check(
      (await lstat(folder)).isDirectory() && (await realpath(folder)) === folder,
      'DELIVERY_PATH',
      'Linked delivery directories are not allowed.',
    );
    signal?.throwIfAborted();
    try {
      await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
      const stat = await lstat(file);
      check(
        stat.isFile() &&
          stat.nlink === 1 &&
          stat.size === bytes.length &&
          bytes.equals(await readFile(file)),
        'DELIVERY_CONFLICT',
        'The existing submission differs. Request a fresh grant.',
      );
    }
  } catch (error) {
    if (error instanceof BesError) throw error;
    if (signal?.aborted) throw new BesError('CANCELLED', 'Delivery interrupted before submission.');
    throw new BesError('DELIVERY_FILE', 'Cannot write the authorized staging file.');
  }
  return sha256(bytes);
}

const page = demo.extend({
  snapshotId: z.uuid(),
  sha256: digest,
  totalBytes: z
    .int()
    .positive()
    .max(32 * 1024 * 1024),
  offset: z.int().nonnegative(),
  nextOffset: z.int().positive().nullable(),
  data: z.string(),
});
const tutorial = z.object({
  schema: z.literal('bes-tutorial/1'),
  runId: id,
  status: z.literal('sealed'),
  goal: z.string(),
  warning: z.string(),
  association: z.string(),
  timeBasis: z.string(),
  samplesIncluded: z.boolean(),
  transcriptIncluded: z.boolean(),
  unavailableClips: z.int().nonnegative(),
  steps: z.array(object),
  responses: z.array(object),
  transcript: z.array(object),
});
type Access = z.output<typeof tutorialFile>;
type Read = (body: Data) => Promise<unknown>;
function match(access: Access, data: unknown) {
  check(
    JSON.stringify(demo.parse(data)) === JSON.stringify(demo.parse(access)),
    'TUTORIAL_CHANGED',
    'Check the authorized sealed demonstration.',
  );
}
export async function discover(access: Access, read: Read) {
  const result = await read({});
  match(access, result);
  return { ...demo.parse(access), expiresAt: access.expiresAt, binding: binding(access) };
}

type Snapshot = {
  binding: string;
  snapshotId: string;
  sha256: string;
  totalBytes: number;
  value: z.output<typeof tutorial>;
};
// BES has one current tutorial snapshot. Never serve cached data without checking that exact
// snapshot online, even when the requested section was already returned.
export class TutorialReader {
  #cached?: Snapshot;
  #loading = false;
  async read(access: Access, args: Input<typeof tutorialRead>, read: Read) {
    check(
      args.binding === binding(access) &&
        args.projectId === access.projectId &&
        args.runId === access.runId,
      'TUTORIAL_CHANGED',
      'Inspect the current tutorial grant again.',
    );
    check(!this.#loading, 'TUTORIAL_BUSY', 'Finish the current tutorial read first.');
    this.#loading = true;
    try {
      let cached = this.#cached?.binding === args.binding ? this.#cached : undefined;
      if (args.cursor) check(cached, 'CURSOR_EXPIRED', 'Restart this tutorial section.');
      const base = {
        instanceId: access.instanceId,
        runId: access.runId,
        sealedAt: access.sealedAt,
      };
      const chunks: Buffer[] = [];
      let snapshotId = cached?.snapshotId,
        hash = cached?.sha256,
        total = cached?.totalBytes;
      let offset = 0;
      for (;;) {
        const data = page.parse(await read({ ...base, offset, snapshotId }));
        match(access, data);
        snapshotId ??= data.snapshotId;
        hash ??= data.sha256;
        total ??= data.totalBytes;
        const bytes = Buffer.from(data.data, 'base64');
        const end = offset + bytes.length;
        check(
          data.snapshotId === snapshotId &&
            data.sha256 === hash &&
            total === data.totalBytes &&
            data.offset === offset &&
            bytes.length === Math.min(22528, total - offset) &&
            bytes.length > 0 &&
            bytes.toString('base64') === data.data &&
            data.nextOffset === (end === total ? null : end),
          'TUTORIAL_INTEGRITY',
          'Inconsistent BES tutorial page.',
        );
        if (cached) break;
        chunks.push(bytes);
        if (data.nextOffset === null) break;
        offset = end;
      }
      if (!cached) {
        const bytes = Buffer.concat(chunks);
        check(sha256(bytes) === hash, 'TUTORIAL_INTEGRITY', 'Tutorial digest mismatch.');
        const value = tutorial.parse(
          JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(bytes)),
        );
        check(value.runId === access.runId);
        cached = { binding: args.binding, snapshotId, sha256: hash, totalBytes: total, value };
        this.#cached = cached;
      }
      return project(cached, args);
    } catch (error) {
      if (error instanceof BesError && error.status === 409) this.#cached = undefined;
      throw error;
    } finally {
      this.#loading = false;
    }
  }
}
function project(cache: Snapshot, args: Input<typeof tutorialRead>) {
  const { value, snapshotId, sha256, totalBytes } = cache;
  const { steps, responses, transcript, ...summary } = value;
  const base = {
    snapshotId,
    sha256,
    totalBytes,
    projectId: args.projectId,
    runId: value.runId,
    section: args.section,
  };
  if (args.section === 'summary') {
    check(!args.cursor, 'INVALID_CURSOR', 'Summary is not paginated.');
    return {
      ...base,
      ...summary,
      counts: { steps: steps.length, responses: responses.length, transcript: transcript.length },
    };
  }
  const rows = value[args.section];
  const prefix = snapshotId + '.' + args.section + '.';
  const [offset, part = 0] = args.cursor
    ? args.cursor.slice(prefix.length).split('.').map(Number)
    : [0];
  const cursorFor = (index: number, segment = 0) => prefix + index + (segment ? '.' + segment : '');
  check(
    !args.cursor ||
      (args.cursor === cursorFor(offset, part) &&
        Number.isSafeInteger(offset) &&
        offset >= 0 &&
        offset < rows.length &&
        Number.isSafeInteger(part) &&
        part >= 0 &&
        (offset > 0 || part > 0)),
    'INVALID_CURSOR',
    'Use nextCursor from this tutorial section.',
  );
  let used = 0;
  const items: Data[] = [];
  let continuation: string | undefined;
  for (const row of rows.slice(offset, offset + (args.limit ?? 25))) {
    const json = JSON.stringify(row);
    used += Buffer.byteLength(json) + 1;
    if (used > 24 * 1024) {
      if (!items.length) {
        // Each JSON code point can cost up to six bytes once quoted again. Keep surrogate pairs intact.
        const size = 3800;
        const boundary = (index: number) =>
          index > 0 && /[\uDC00-\uDFFF]/.test(json.charAt(index)) ? index - 1 : index;
        const start = boundary(part * size),
          end = boundary((part + 1) * size);
        check(start < json.length, 'INVALID_CURSOR', 'No such tutorial fragment.');
        items.push({
          readStatus: 'json-fragment',
          part,
          text: json.slice(start, end),
          last: end >= json.length,
        });
        if (end < json.length) continuation = cursorFor(offset, part + 1);
      }
      break;
    }
    check(part === 0, 'INVALID_CURSOR', 'No such tutorial fragment.');
    items.push(row);
  }
  const end = offset + items.length;
  return {
    ...base,
    items,
    offset,
    total: rows.length,
    nextCursor: continuation ?? (end < rows.length ? cursorFor(end) : null),
    outputTruncated: !!continuation || end < rows.length,
    unavailableClips: value.unavailableClips,
    timeBasis: value.timeBasis,
    warning: value.warning,
  };
}
