import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { startApi } from '@/main/api/server';
import { TaskAuthorizations } from '@/main/services/task-authorization';
import { makeDispatch } from '@/main/services/dispatch';
import type { Studio } from '@/main/services/studio';
import { BesClient } from '@/agent/client';

export async function connect(file: string, authorizationId?: string, modern = false) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['scripts/start-mcp.ts'],
    env: {
      BES_CONNECTION_FILE: file,
      ...(authorizationId ? { BES_AUTHORIZATION_ID: authorizationId } : {}),
    },
    stderr: 'pipe',
  });
  let stderr = '';
  transport.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
  });
  const client = new Client(
    { name: 'bes-synthetic', version: '1.0.0' },
    { versionNegotiation: { mode: modern ? { pin: '2026-07-28' } : 'legacy' } },
  );
  try {
    await client.connect(transport);
    expect(client.getServerVersion()?.name).toBe('browser-evidence-studio');
    expect(client.getServerCapabilities()?.tools).toBeDefined();
  } catch (error) {
    await client.close();
    throw error;
  }
  const call = (name: string, args: Record<string, unknown> = {}) =>
    client.callTool({ name: 'bes_' + name, arguments: args });
  return {
    client,
    call,
    async close() {
      await client.close();
      expect(stderr).toBe('');
    },
  };
}

it.each([false, true])(
  'official stdio handshake, discovery, scoped HTTP and revocation (modern=%s)',
  async (modern) => {
    const root = await mkdtemp(path.join(tmpdir(), 'bes-mcp-'));
    const tasks = new TaskAuthorizations();
    const instanceId = randomUUID();
    const projectId = 'demo';
    const { authorizationId } = await tasks.issue(
      { projectId },
      {
        origins: [],
        pages: [],
        capabilities: ['results-read'],
        durationMs: 60000,
        maxOperations: 4,
      },
    );
    const dispatch = makeDispatch({
      tasks,
      instanceId,
      state: () => ({
        instanceId,
        session: null,
        active: null,
        projects: [{ id: projectId, name: 'Synthetic', scriptDirectory: 'private-folder' }],
        profiles: [],
        runs: [],
        validations: [],
      }),
    } as unknown as Studio);
    const api = await startApi({ root, instanceId, dispatch });
    try {
      const { connectionFile } = api;
      const config = JSON.parse(await readFile(connectionFile, 'utf8')) as { token: string };
      const mcp = await connect(connectionFile, authorizationId, modern);
      try {
        const { tools } = await mcp.client.listTools();
        expect(tools.map((t) => t.name)).toEqual(
          expect.arrayContaining(['bes_health', 'bes_capabilities', 'bes_task', 'bes_state']),
        );
        for (const tool of tools) {
          expect(tool.inputSchema.additionalProperties).toBe(false);
          expect(JSON.stringify(tool.inputSchema)).not.toMatch(
            /authorizationId|connectionFile|Bearer|cdp/i,
          );
        }
        const health = await mcp.call('health');
        expect(health.structuredContent).toMatchObject({ instanceId, status: 'ready' });
        const caps = await mcp.call('capabilities');
        expect(caps.structuredContent).toMatchObject({
          taskAuthorization: { capabilities: expect.arrayContaining(['tutorial-read']) },
        });
        const task = await mcp.call('task', { projectId });
        expect(task.structuredContent).toMatchObject({ projectId, capabilities: ['results-read'] });
        const state = await mcp.call('state');
        expect(state.structuredContent).toMatchObject({ projects: [{ name: 'Synthetic' }] });
        expect(JSON.stringify(state)).not.toContain('private-folder');
        expect(await mcp.call('task', { projectId: 'other' })).toMatchObject({ isError: true });
        await expect(
          mcp.call('health', { address: 'https://example.invalid' }).then(
            (r) => r.isError,
            () => true,
          ),
        ).resolves.toBe(true);
        tasks.revoke(authorizationId);
        const revoked = await mcp.call('task', { projectId });
        expect(revoked.isError).toBe(true);
        expect(JSON.stringify(revoked)).toContain('AUTHORIZATION_REVOKED');
        await writeFile(connectionFile, JSON.stringify({ ...config, instanceId: randomUUID() }));
        const changed = await mcp.call('health');
        expect(changed.isError).toBe(true);
        expect(JSON.stringify(changed)).toContain('INSTANCE_CHANGED');
        const output = JSON.stringify([tools, health, caps, task, state, revoked, changed]);
        for (const secret of [config.token, authorizationId, connectionFile])
          expect(output).not.toContain(secret);
      } finally {
        await mcp.close();
      }
    } finally {
      tasks.close();
      await api.close();
      await rm(root, { recursive: true, force: true });
    }
  },
);

it('rejects missing, malformed and non-loopback configuration without contacting a host', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'bes-mcp-config-'));
  try {
    const connectionFile = path.join(root, 'agent-connection.json');
    const client = new BesClient({ connectionFile });
    await expect(client.health()).rejects.toMatchObject({ code: 'CONFIG_MISSING' });
    await writeFile(connectionFile, '{');
    await expect(client.health()).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    for (const address of [
      'http://127.0.0.1:123@other.test',
      'https://example.test',
      'http://127.0.0.1:1/path',
    ]) {
      await writeFile(
        connectionFile,
        JSON.stringify({
          schemaVersion: 1,
          processId: 1,
          instanceId: 'test',
          token: 'a'.repeat(43),
          address,
        }),
      );
      await expect(client.health()).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
