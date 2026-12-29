import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { z } from 'zod';

// Invoked by the synthetic desktop journey after a grant is issued in the trusted UI.
// Compare independent MCP discovery with the same authorized session observed over HTTP.
async function checkDesktop() {
  assert.equal(process.env.BES_TEST, '1');
  const root = process.env.BES_DATA;
  const authorizationId = process.env.BES_AUTHORIZATION_ID;
  const expected = process.env.BES_EXPECTED_SESSION;
  assert(root && path.isAbsolute(root) && authorizationId && expected);
  const scope = z
    .object({
      projectId: z.string(),
      sessionId: z.string(),
      profileId: z.string(),
      leaseEpoch: z.int(),
      selectedPageId: z.string(),
      targetId: z.string(),
      generation: z.int(),
      instanceId: z.string(),
    })
    .parse(JSON.parse(expected));
  const client = new Client({ name: 'bes-desktop-journey', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['scripts/start-mcp.ts'],
    env: {
      BES_CONNECTION_FILE: path.join(root, 'connection', 'agent-connection.json'),
      BES_AUTHORIZATION_ID: authorizationId,
    },
    stderr: 'pipe',
  });
  let stderr = false;
  transport.stderr?.on('data', () => {
    stderr = true;
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    for (const name of ['bes_health', 'bes_capabilities', 'bes_task', 'bes_state']) {
      assert(tools.some((tool) => tool.name === name && tool.annotations?.readOnlyHint));
    }
    const read = async (name: string, args: Record<string, string> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      assert(!result.isError && result.structuredContent);
      assert(!JSON.stringify(result).includes(authorizationId));
      return z.record(z.string(), z.unknown()).parse(result.structuredContent);
    };
    assert.equal((await read('bes_health')).instanceId, scope.instanceId);
    assert.equal((await read('bes_capabilities')).schemaVersion, 1);
    const task = await read('bes_task', { projectId: scope.projectId });
    assert.equal(task.sessionId, scope.sessionId);
    const state = await read('bes_state');
    assert.equal(state.instanceId, scope.instanceId);
    assert.equal(state.active, null);
    const session = z
      .object({
        projectId: z.literal(scope.projectId),
        profileId: z.literal(scope.profileId),
        sessionId: z.literal(scope.sessionId),
        leaseEpoch: z.literal(scope.leaseEpoch),
        selectedPageId: z.literal(scope.selectedPageId),
        controller: z.literal('agent'),
        pages: z.array(z.object({ pageId: z.string(), targetId: z.string(), generation: z.int() })),
      })
      .parse(state.session);
    const selected = session.pages.find((item) => item.pageId === scope.selectedPageId);
    assert.equal(selected?.targetId, scope.targetId);
    assert.equal(selected?.generation, scope.generation);
  } finally {
    await client.close();
  }
  assert(!stderr);
}
await checkDesktop();
