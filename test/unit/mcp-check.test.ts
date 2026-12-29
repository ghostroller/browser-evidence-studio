import { test, expect, onTestFinished, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApi } from '@/main/api/server';
import { TaskAuthorizations } from '@/main/services/task-authorization';
import { checkMcp, withBesMcp } from '../../scripts/check-mcp.ts';

async function skillTools() {
  const root = 'skills/browser-evidence-studio';
  const files = (await readdir(root, { recursive: true })).filter((path) => path.endsWith('.md'));
  const docs = await Promise.all(files.map((path) => readFile(join(root, path), 'utf8')));
  return new Set(docs.join('\n').match(/\bbes_[a-z_]+\b/g));
}

test('Skill references the tools advertised by this stdio build without a BES instance', async () => {
  const names = await skillTools();
  await withBesMcp('', undefined, async (client) => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(27);
    expect(names).toEqual(new Set(tools.map((tool) => tool.name)));
  });
});

test.each(['old', 'replaced', 'duplicate', 'extra', 'incomplete'])(
  'rejects a %s tool directory before calling any tool',
  async (variant) => {
    const names = [...(await skillTools())];
    const index = names.indexOf('bes_execution_report_items');
    expect(index).toBeGreaterThanOrEqual(0);
    const unexpected = 'bes_private_unexpected';
    if (variant === 'old')
      names.splice(0, names.length, 'bes_health', 'bes_capabilities', 'bes_task', 'bes_state');
    if (variant === 'replaced') names[index] = unexpected;
    if (variant === 'duplicate') names[index] = 'bes_health';
    if (variant === 'extra') names.push(unexpected);
    const list = vi.spyOn(Client.prototype, 'listTools').mockResolvedValue({
      tools: names.map((name) => ({ name, inputSchema: { type: 'object' as const } })),
      ...(variant === 'incomplete' ? { nextCursor: 'private-cursor' } : {}),
    });
    const call = vi.spyOn(Client.prototype, 'callTool');
    try {
      const result = await checkMcp([], { BES_CONNECTION_FILE: 'unused' });
      expect(result).toMatchObject({
        ok: false,
        stage: 'discovery',
        hint: expect.stringContaining('27'),
      });
      expect(call).not.toHaveBeenCalled();
      expect(JSON.stringify(result)).not.toContain('private');
    } finally {
      call.mockRestore();
      list.mockRestore();
    }
  },
);

test('a full MCP directory cannot hide an incomplete HTTP capability list', async () => {
  const call = vi
    .spyOn(Client.prototype, 'callTool')
    .mockResolvedValueOnce({
      content: [],
      structuredContent: {
        status: 'ready',
        schemaVersion: 1,
        instanceId: 'synthetic',
        processId: 1,
      },
    })
    .mockResolvedValueOnce({
      content: [],
      structuredContent: {
        schemaVersion: 1,
        taskAuthorization: { capabilities: ['results-read'] },
        operations: [{ method: 'GET', operation: 'state' }],
      },
    });
  try {
    expect(await checkMcp([], { BES_CONNECTION_FILE: 'unused' })).toMatchObject({
      ok: false,
      stage: 'capabilities',
    });
  } finally {
    call.mockRestore();
  }
});

test.each(['tutorial-read', 'script-deliver'] as const)(
  'rejects a valid %s grant as an ordinary project grant without consuming its budget',
  async (capability) => {
    const root = await mkdtemp(join(tmpdir(), 'bes-special-probe-'));
    const tasks = new TaskAuthorizations();
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    onTestFinished(() => tasks.close());
    const projectId = 'synthetic-special';
    const { authorizationId } = await tasks.issue(
      { projectId },
      {
        issuer: 'human',
        origins: [],
        pages: [],
        capabilities: [capability],
        durationMs: 60000,
        maxOperations: 1,
      },
    );
    const instanceId = randomUUID();
    const calls: string[] = [];
    const api = await startApi({
      root,
      instanceId,
      dispatch: (method) => {
        calls.push(method);
        return { instanceId, items: [tasks.get(authorizationId)] };
      },
    });
    onTestFinished(() => api.close());
    const result = await checkMcp(['--project', projectId], {
      BES_CONNECTION_FILE: api.connectionFile,
      BES_AUTHORIZATION_ID: authorizationId,
    });
    expect(result).toMatchObject({
      ok: false,
      stage: 'task',
      hint: expect.stringContaining('专项'),
    });
    expect(calls).toEqual(['taskAuthorizations']);
    expect(tasks.get(authorizationId).remainingOperations).toBe(1);
    for (const secret of [authorizationId, instanceId, projectId, root])
      expect(JSON.stringify(result)).not.toContain(secret);
  },
);

test('reject connection arguments, missing environment or ordinary grant before startup', async () => {
  for (const args of [
    ['--connection', 'secret'],
    ['--project', 'bad/id'],
    ['--project', 'a', 'secret'],
  ]) {
    const reply = await checkMcp(args, {});
    expect(reply).toMatchObject({ ok: false, stage: 'arguments' });
    expect(JSON.stringify(reply)).not.toContain('secret');
  }
  expect(await checkMcp([], {})).toMatchObject({ ok: false, stage: 'environment' });
  expect(await checkMcp(['--project', 'p'], { BES_CONNECTION_FILE: 'file' })).toMatchObject({
    ok: false,
    stage: 'environment',
  });
});

test('pnpm stdio probe distinguishes a healthy process, task scope and lost connection without exposing data', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bes-probe-'));
  const tasks = new TaskAuthorizations();
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  onTestFinished(() => tasks.close());
  const projectId = 'synthetic-probe';
  const { authorizationId } = await tasks.issue(
    { projectId },
    {
      origins: [],
      pages: [],
      capabilities: ['results-read'],
      durationMs: 60000,
      maxOperations: 3,
    },
  );
  const instanceId = randomUUID();
  const calls: string[] = [];
  const api = await startApi({
    root,
    instanceId,
    dispatch: async (method, body) => {
      calls.push(method);
      if (
        method !== 'taskAuthorizations' ||
        body.projectId !== projectId ||
        body.authorizationId !== authorizationId
      )
        throw Object.assign(Error('secret-' + authorizationId), { status: 403 });
      return { instanceId, items: [tasks.get(authorizationId)] };
    },
  });
  onTestFinished(() => api.close());
  const env = { BES_CONNECTION_FILE: api.connectionFile, BES_AUTHORIZATION_ID: authorizationId };
  expect(await checkMcp([], env)).toMatchObject({
    ok: true,
    tools: 27,
    taskChecked: false,
    health: 'ready',
    capabilities: true,
    tutorialTools: true,
    deliveryTools: true,
  });
  expect(calls).toEqual([]);
  expect(await checkMcp(['--project', projectId], env)).toMatchObject({
    ok: true,
    taskChecked: true,
  });
  expect(calls).toEqual(['taskAuthorizations']);
  const denied = await checkMcp(['--project', 'other'], env);
  expect(denied).toMatchObject({ ok: false, stage: 'task' });
  const missing = await checkMcp([], {
    BES_CONNECTION_FILE: join(root, 'missing', 'agent-connection.json'),
  });
  expect(missing).toMatchObject({ ok: false, stage: 'health' });
  for (const value of [root, authorizationId, instanceId, 'secret-'])
    expect(JSON.stringify([denied, missing])).not.toContain(value);
});
