import { connect, withFixture } from './mcp-fixture';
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

it.each([false, true])(
  'official stdio handshake, discovery, scoped HTTP and revocation (modern=%s)',
  async (modern) => {
    const root = await mkdtemp(path.join(tmpdir(), 'bes-mcp-'));
    await withFixture(async (onClose) => {
      onClose(() => rm(root, { recursive: true, force: true }));
      const tasks = new TaskAuthorizations();
      onClose(() => tasks.close());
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
      onClose(() => api.close());
      const { connectionFile } = api;
      const config = JSON.parse(await readFile(connectionFile, 'utf8')) as { token: string };
      const mcp = await connect(connectionFile, authorizationId, modern);
      onClose(mcp.close);
      const { tools } = await mcp.client.listTools();
      expect(tools).toHaveLength(27);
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
    });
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

it('bounds stdio images and protects echoed BES credentials without breaking the connection', async () => {
  await withFixture(async (onClose) => {
    const root = await mkdtemp(path.join(tmpdir(), 'bes-mcp-budget-'));
    onClose(() => rm(root, { recursive: true, force: true }));
    const authorizationId = randomUUID();
    let token = '';
    const api = await startApi({
      root,
      dispatch: (method) => {
        if (method === 'debugScreenshot') {
          const binary = Buffer.alloc(7 * 1024 * 1024 + 1);
          binary.set([137, 80, 78, 71, 13, 10, 26, 10]);
          return { binary, mediaType: 'image/png' };
        }
        throw Object.assign(Error(token + ' ' + authorizationId), {
          code: 'SYNTHETIC_ERROR',
          status: 409,
        });
      },
    });
    onClose(() => api.close());
    token = (JSON.parse(await readFile(api.connectionFile, 'utf8')) as { token: string }).token;
    const mcp = await connect(api.connectionFile, authorizationId);
    onClose(mcp.close);
    const png = await mcp.call('debug_screenshot', {
      projectId: 'project',
      profileId: 'profile',
      sessionId: 'session',
      leaseEpoch: 1,
      pageId: 'page',
      targetId: 'target',
      generation: 0,
    });
    expect(png.isError).toBe(true);
    expect(JSON.stringify(png)).toContain('IMAGE_TOO_LARGE');
    const failure = await mcp.call('state');
    expect(failure.isError).toBe(true);
    expect(JSON.stringify(failure)).toContain('SYNTHETIC_ERROR');
    for (const secret of [token, authorizationId])
      expect(JSON.stringify(failure)).not.toContain(secret);
    expect((await mcp.read('health')).status).toBe('ready');
  });
});
