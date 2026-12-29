import assert from 'node:assert/strict';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { z } from 'zod';

// Issued by the product journey on its own loopback fixture and blank foreground tab.
assert.equal(process.env.BES_TEST, '1');
const root = process.env.BES_DATA;
const authorizationId = process.env.BES_AUTHORIZATION_ID;
assert(root && path.isAbsolute(root) && authorizationId);
const scope = z
  .object({
    instanceId: z.string(),
    projectId: z.string(),
    profileId: z.string(),
    sessionId: z.string(),
    pageId: z.string(),
    runId: z.string().optional(),
    startUrl: z.string().url(),
    materialRevisionId: z.string(),
    materialContentHash: z.string(),
  })
  .parse(JSON.parse(process.env.BES_BLANK_SCOPE ?? '{}'));
const origin = new URL(scope.startUrl);
assert.equal(origin.hostname, '127.0.0.1');
assert.equal(origin.protocol, 'http:');
const client = new Client({ name: 'bes-desktop-blank', version: '1.0.0' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['scripts/start-mcp.ts'],
  env: {
    BES_CONNECTION_FILE: path.join(root, 'connection', 'agent-connection.json'),
    BES_AUTHORIZATION_ID: authorizationId,
  },
  stderr: 'pipe',
});
const data = z.record(z.string(), z.unknown());
const target = z.object({
  pageId: z.literal(scope.pageId),
  targetId: z.string(),
  generation: z.int(),
});
async function call(name: string, args: Record<string, unknown> = {}) {
  const response = await client.callTool({ name: 'bes_' + name, arguments: args });
  assert(!response.isError, 'MCP call failed: ' + name);
  return data.parse(response.structuredContent);
}
async function job(name: string, args: Record<string, unknown>) {
  const accepted = await call(name, { ...args, idempotencyKey: randomUUID() });
  const jobId = z.uuid().parse(accepted.jobId);
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const state = await call('job', { jobId });
    if (state.status === 'succeeded') return data.parse(state.result);
    assert(
      ['queued', 'running'].includes(String(state.status)),
      name + ' ' + String(state.status) + ' ' + String(data.safeParse(state.error).data?.code),
    );
    await delay(150);
  }
  throw Error(name + ' did not finish');
}
async function discover() {
  const state = await call('state');
  assert.equal(state.instanceId, scope.instanceId);
  const session = z
    .object({
      projectId: z.literal(scope.projectId),
      profileId: z.literal(scope.profileId),
      sessionId: z.literal(scope.sessionId),
      leaseEpoch: z.int(),
      selectedPageId: z.literal(scope.pageId),
      pages: z.array(data),
    })
    .parse(state.session);
  const page = session.pages.find((item) => item.pageId === scope.pageId);
  assert(page && !('origin' in page));
  const { projectId, profileId, sessionId, leaseEpoch } = session;
  const lease = { projectId, profileId, sessionId, leaseEpoch };
  const listed = z.array(data).parse((await call('pages', lease)).items);
  const blank = listed.find((item) => item.pageId === scope.pageId);
  assert.equal(blank?.url, 'about:blank');
  assert.equal(blank?.title, '');
  assert.deepEqual(target.parse(blank), target.parse(page));
  return { anchor: { ...lease, ...target.parse(page) }, listed };
}
try {
  await client.connect(transport);
  const initial = await discover();
  assert.equal(initial.listed.length, 1);
  const background = await job('page_create', { ...initial.anchor, startUrl: scope.startUrl });
  assert.notEqual(background.pageId, scope.pageId);
  const next = await discover();
  assert.equal(next.listed.length, 2);
  assert(
    next.listed.some(
      (page) =>
        page.pageId === background.pageId &&
        page.targetId === background.targetId &&
        new URL(String(page.url)).origin === origin.origin,
    ),
  );
  const result = await job('execute', {
    ...next.anchor,
    runId: scope.runId,
    executionMode: 'from-start-validation',
    startUrl: scope.startUrl,
    materialRevisionId: scope.materialRevisionId,
    materialContentHash: scope.materialContentHash,
    input: { variant: 'good' },
  });
  assert.notEqual(result.runId, scope.runId);
  process.stdout.write(
    JSON.stringify({
      executionId: z.uuid().parse(result.executionId),
      runId: z.uuid().parse(result.runId),
      background: z.string().parse(background.pageId),
    }),
  );
} finally {
  await client.close();
}
