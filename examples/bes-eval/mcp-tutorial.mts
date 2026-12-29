import { createHash } from 'node:crypto';
import { z } from 'zod';

type Section = 'steps' | 'responses' | 'transcript';
type Read = (input: Record<string, unknown>) => Promise<unknown>;
const count = z.int().nonnegative();
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const fragment = z.strictObject({
  readStatus: z.literal('json-fragment'),
  part: count,
  text: z.string().min(1),
  last: z.boolean(),
});

// Only the evaluator has a live connection. Rebuild the original bes-tutorial/1
// bytes in export field order. No partial or normalized packet on schema drift.
export async function tutorialBytes(
  read: Read,
  scope: { projectId: string; runId: string; binding: string },
) {
  const identity = z.object({
    runId: z.literal(scope.runId),
    projectId: z.literal(scope.projectId),
    snapshotId: z.uuid(),
    sha256: sha,
    totalBytes: z
      .int()
      .positive()
      .max(32 * 1024 * 1024),
  });
  const meta = identity
    .extend({
      section: z.literal('summary'),
      schema: z.literal('bes-tutorial/1'),
      status: z.literal('sealed'),
      goal: z.string(),
      association: z.string(),
      timeBasis: z.string(),
      warning: z.string(),
      samplesIncluded: z.boolean(),
      transcriptIncluded: z.boolean(),
      unavailableClips: count,
      counts: z.object({ steps: count, responses: count, transcript: count }),
    })
    .parse(await read({ ...scope, section: 'summary' }));
  async function rows(section: Section) {
    const total = meta.counts[section];
    const items: unknown[] = [];
    const fragments: string[] = [];
    let size = 0;
    const seen = new Set<string>();
    const pageSchema = identity.extend({
      section: z.literal(section),
      snapshotId: z.literal(meta.snapshotId),
      sha256: z.literal(meta.sha256),
      totalBytes: z.literal(meta.totalBytes),
      offset: count,
      total: z.literal(total),
      items: z.array(z.record(z.string(), z.unknown())).max(25),
      nextCursor: z.string().min(1).nullable(),
      outputTruncated: z.boolean(),
    });
    let cursor: string | undefined;
    for (;;) {
      const page = pageSchema.parse(
        await read({ ...scope, section, limit: 25, ...(cursor ? { cursor } : {}) }),
      );
      if (page.offset !== items.length || (!page.items.length && total))
        throw Error('Tutorial offset mismatch');
      if (page.items.some((item) => item.readStatus === 'json-fragment')) {
        const [piece] = z.tuple([fragment]).parse(page.items);
        size += Buffer.byteLength(piece.text);
        if (piece.part !== fragments.length || size > meta.totalBytes || items.length >= total)
          throw Error('Tutorial fragment mismatch');
        fragments.push(piece.text);
        if (piece.last) {
          items.push(z.record(z.string(), z.unknown()).parse(JSON.parse(fragments.join(''))));
          fragments.length = 0;
        }
      } else {
        if (fragments.length) throw Error('Incomplete tutorial fragment');
        items.push(...page.items);
      }
      const more = items.length < total;
      if (
        items.length > total ||
        page.outputTruncated !== more ||
        !!page.nextCursor !== page.outputTruncated
      )
        throw Error('Tutorial count mismatch');
      if (!page.nextCursor) return items;
      cursor = page.nextCursor;
      if (seen.has(cursor)) throw Error('Repeated tutorial cursor');
      seen.add(cursor);
    }
  }
  const {
    schema,
    runId,
    status,
    goal,
    association,
    timeBasis,
    samplesIncluded,
    unavailableClips,
    transcriptIncluded,
    warning,
  } = meta;
  const tutorial = {
    schema,
    runId,
    status,
    goal,
    association,
    timeBasis,
    steps: await rows('steps'),
    responses: await rows('responses'),
    samplesIncluded,
    transcript: await rows('transcript'),
    unavailableClips,
    transcriptIncluded,
    warning,
  };
  const bytes = Buffer.from(JSON.stringify(tutorial, null, 2));
  if (
    bytes.length !== meta.totalBytes ||
    createHash('sha256').update(bytes).digest('hex') !== meta.sha256
  )
    throw Error('Tutorial digest mismatch');
  return bytes;
}
