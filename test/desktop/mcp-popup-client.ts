import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { toolResult, withBesMcp } from '../../scripts/check-mcp.ts';
import { pngChunksValid } from '../../src/runner/result-archive.ts';

const root = process.env.BES_DATA;
const grant = process.env.BES_AUTHORIZATION_ID;
assert.equal(process.env.BES_TEST, '1');
assert(root && path.dirname(root) === path.resolve('output') && grant);
const scope = z
  .object({
    instanceId: z.string(),
    projectId: z.uuid(),
    profileId: z.uuid(),
    sessionId: z.string(),
    pageId: z.string(),
    targetId: z.string(),
    startUrl: z.url(),
    childUrl: z.url(),
    revisionId: z.string(),
    contentHash: z.string(),
    mode: z.enum(['no-create', 'denied-origin', 'allowed', 'immediate']),
  })
  .parse(JSON.parse(process.env.BES_POPUP_SCOPE ?? '{}'));
const { projectId, profileId, sessionId, pageId, targetId, mode } = scope;
const allowed = mode === 'allowed';
const start = new URL(scope.startUrl);
const child = new URL(scope.childUrl);
assert.notEqual(start.origin, child.origin);
for (const url of [start, child]) {
  assert.equal(url.protocol, 'http:');
  assert.equal(url.hostname, '127.0.0.1');
}
const connection = path.join(root, 'connection', 'agent-connection.json');
const execution = await withBesMcp(connection, grant, async (client) => {
  const tool = (name: string, args = {}) => toolResult(client, 'bes_' + name, args);
  const task = await tool('task', { projectId });
  assert.equal(task.status, 'active');
  assert.equal(
    z.array(z.string()).parse(task.capabilities).includes('page-create'),
    mode !== 'no-create',
  );
  assert.equal(
    z.array(z.string()).parse(task.origins).includes(child.origin),
    mode !== 'denied-origin',
  );
  const state = await tool('state');
  assert.equal(state.instanceId, scope.instanceId);
  assert.equal(state.active, null);
  const session = z
    .object({
      projectId: z.literal(projectId),
      profileId: z.literal(profileId),
      sessionId: z.literal(sessionId),
      controller: z.literal('agent'),
      leaseEpoch: z.int(),
      selectedPageId: z.literal(pageId),
      pages: z.tuple([
        z.object({ pageId: z.literal(pageId), targetId: z.literal(targetId), generation: z.int() }),
      ]),
    })
    .parse(state.session);
  const request = await tool('execute', {
    projectId,
    profileId,
    sessionId,
    leaseEpoch: session.leaseEpoch,
    ...session.pages[0],
    executionMode: 'from-start-validation',
    startUrl: scope.startUrl,
    materialRevisionId: scope.revisionId,
    materialContentHash: scope.contentHash,
    input: { childUrl: scope.childUrl },
    idempotencyKey: randomUUID(),
  });
  const { jobId } = z.object({ accepted: z.literal(true), jobId: z.uuid() }).parse(request);
  const deadline = Date.now() + 45000;
  for (;;) {
    assert(Date.now() < deadline, 'Execution start timed out');
    const job = await tool('job', { jobId });
    if (job.status === 'succeeded') {
      const started = z.object({ executionId: z.uuid(), runId: z.uuid() }).parse(job.result);
      const { executionId, runId } = started;
      while (Date.now() < deadline) {
        const current = await tool('execution', { projectId, executionId });
        if (current.finishedAt) {
          assert.equal(current.runId, runId);
          assert.equal(current.status, 'completed', 'Worker did not finish normally');
          z.object({
            materialRevisionId: z.literal(scope.revisionId),
            materialContentHash: z.literal(scope.contentHash),
          }).parse(current.binding);
          const after = await tool('state');
          const records = z
            .array(z.object({ id: z.string(), status: z.string() }))
            .parse(after.validations);
          if (records.some((r) => r.id === executionId && r.status === 'completed')) {
            const identities = z.array(z.object({ pageId: z.string(), targetId: z.string() }));
            const live = z
              .object({ controller: z.literal('agent'), pages: identities })
              .parse(after.session);
            assert.equal(live.pages.length, allowed ? 4 : mode === 'immediate' ? 3 : 2);
            assert(live.pages.some((p) => p.pageId === pageId && p.targetId === targetId));
            // State filters out destroyed WebContents even if the grant still charges for them.
            const currentTask = await tool('task', { projectId });
            assert.deepEqual(identities.parse(currentTask.pages), live.pages);
            return started;
          }
        }
        await delay(150);
      }
      throw Error('Execution did not settle');
    }
    assert(['queued', 'running'].includes(String(job.status)), 'Execution start rejected');
    await delay(100);
  }
});
const hash = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
const db = new DatabaseSync(
  path.join(root, 'daily-results', hash(projectId), execution.executionId + '.sqlite'),
  { readOnly: true },
);
try {
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
  const [run] = db.prepare('SELECT task,attempt,environment,summary FROM run').all();
  assert.equal(run.task, projectId);
  assert.equal(run.attempt, execution.executionId);
  assert.equal(run.environment, profileId);
  z.object({
    status: z.literal('completed'),
    records: z.literal(allowed ? 3 : 1),
    images: z.literal(allowed ? 3 : 0),
    missing: z.literal(0),
  }).parse(JSON.parse(String(run.summary)));
  const rows = db
    .prepare(
      'SELECT r.id,r.content,r.image,i.png FROM records r LEFT JOIN images i ON i.sha256=r.image ORDER BY r.ordinal',
    )
    .all();
  assert.deepEqual(
    rows.map((row) => ({ id: row.id, data: JSON.parse(String(row.content)) })),
    [
      {
        id: 'popup',
        data: { opened: allowed || mode === 'immediate', count: allowed ? '1' : null },
      },
      ...(allowed
        ? [
            { id: 'SYN-001', data: { amount: '1290' } },
            { id: 'SYN-002', data: { amount: '2500' } },
          ]
        : []),
    ],
  );
  for (const row of rows) {
    if (allowed) {
      assert(row.png instanceof Uint8Array && pngChunksValid(Buffer.from(row.png)));
      assert.equal(hash(row.png), row.image);
    } else assert.equal(row.image, null);
  }
} finally {
  db.close();
}
process.stdout.write(JSON.stringify(execution));
