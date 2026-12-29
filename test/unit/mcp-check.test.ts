import { test, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApi } from '@/main/api/server';
import { TaskAuthorizations } from '@/main/services/task-authorization';
import { checkMcp, withBesMcp } from '../../scripts/check-mcp.ts';

test('Skill references the tools advertised by this stdio build without a BES instance', async () => {
  const root = 'skills/browser-evidence-studio';
  const files = (await readdir(root, { recursive: true })).filter((path) => path.endsWith('.md'));
  const docs = await Promise.all(files.map((path) => readFile(join(root, path), 'utf8')));
  const names = new Set(docs.join('\n').match(/\bbes_[a-z_]+\b/g));
  await withBesMcp('', undefined, async (client) => {
    const { tools } = await client.listTools();
    expect(names).toEqual(new Set(tools.map((tool) => tool.name)));
  });
});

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

test('pnpm stdio probe distinguishes a healthy process, task scope and lost connection without exposing data', async ({
  onTestFinished,
}) => {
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
