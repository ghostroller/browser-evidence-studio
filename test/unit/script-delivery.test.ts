import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { startApi } from '@/main/api/server';
import { Studio } from '@/main/services/studio';
import { makeDispatch } from '@/main/services/dispatch';
import { hashBytes } from '@/evidence/files';
import { loginForRun } from '@/shared/login-binding';
import type { StudioWindow } from '@/main/window';
import type { WorkbenchResult } from '@/contracts/workbench';

vi.mock('electron', () => ({
  app: { getAppPath: () => process.cwd() },
  session: {},
  BrowserWindow: class {},
  WebContentsView: class {},
}));

const source = `// ==BES==
// @version 1
// @name 合成采集
// @param year {"type":"integer","title":"年份","required":true}
// ==/BES==
throw Error("registration must not execute this module");
export async function collect(page,input){return input.year;}
`;

const closing: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'bes-delivery-'));
  closing.push(() => rm(root, { recursive: true, force: true }));
  const studio = new Studio(root, {} as StudioWindow, '');
  await studio.init();
  const dispatch = makeDispatch(studio);
  const api = await startApi({ root, instanceId: studio.instanceId, dispatch });
  closing.push(async () => {
    studio.tasks.close();
    await api.close();
  });
  studio.connection = { file: api.connectionFile, address: api.address };
  const project: WorkbenchResult<'createProject'> = await dispatch('createProject', {
    name: '合成任务',
  });
  const projectId = project.id;
  const profile: WorkbenchResult<'createProfile'> = await dispatch('createProfile', {
    projectId,
    name: '测试环境',
  });
  const credentials = JSON.parse(await readFile(api.connectionFile, 'utf8')) as {
    token: string;
    instanceId: string;
  };
  const issue = async (code = source) => {
    const authorization: WorkbenchResult<'authorizeTask'> = await dispatch('authorizeTask', {
      projectId,
      profileId: profile.id,
      configRevision: profile.configRevision,
      expectedRevision: studio.projects[0].revision,
      capabilities: ['script-deliver'],
      maxOperations: 1,
      durationMs: 600000,
    });
    const access = JSON.parse(
      await readFile(path.join(root, 'connection', 'script-delivery.json'), 'utf8'),
    ) as { file: string; authorizationId: string; instanceId: string };
    expect(access).toMatchObject({
      authorizationId: authorization.authorizationId,
      instanceId: credentials.instanceId,
      projectId,
    });
    expect(access).not.toHaveProperty('token');
    await writeFile(access.file, code, { flag: 'wx' });
    return {
      projectId,
      authorizationId: access.authorizationId,
      instanceId: access.instanceId,
      sha256: hashBytes(code),
    };
  };
  return { studio, dispatch, projectId, profile, api, credentials, issue };
}

test('Skill binds to the chosen task and retries the same immutable delivery without executing', async () => {
  const { dispatch, api, studio, projectId, profile } = await fixture();
  const grant = await dispatch('authorizeTask', {
    projectId,
    profileId: profile.id,
    configRevision: profile.configRevision,
    expectedRevision: studio.projects[0].revision,
    capabilities: ['script-deliver'],
    maxOperations: 1,
    durationMs: 600000,
  });
  const file = path.join(studio.root, 'collect.mjs');
  await writeFile(file, source);
  const invoke = (...args: string[]) =>
    promisify(execFile)(
      process.execPath,
      [
        'skills/browser-evidence-studio/scripts/deliver.mjs',
        '--connection',
        api.connectionFile,
        ...args,
      ],
      { windowsHide: true },
    );
  const { stdout } = await invoke('--inspect');
  expect(JSON.parse(stdout)).toMatchObject({
    authorizationId: grant.authorizationId,
    projectId,
    profileId: profile.id,
  });
  expect(stdout).not.toContain('token');
  const submit = (id: string) =>
    invoke(
      '--script',
      file,
      '--project',
      projectId,
      '--profile',
      profile.id,
      '--authorization',
      id,
    );
  await expect(submit(randomUUID())).rejects.toThrow(/交付身份/);
  expect(studio.projects[0].scriptDirectory).toBeFalsy();
  const done = await submit(grant.authorizationId);
  expect(JSON.parse(done.stdout)).toMatchObject({ status: 'succeeded', sha256: hashBytes(source) });
  expect((await submit(grant.authorizationId)).stdout).toBe(done.stdout);
  await writeFile(file, source + '//changed');
  await expect(submit(grant.authorizationId)).rejects.toThrow(/不能覆盖/);
  expect(studio.state().validations).toHaveLength(0);
});

test('single-use HTTP job registers immutable bytes and their parameter form without executing or transferring control', async () => {
  const { studio, dispatch, projectId, profile, api, credentials, issue } = await fixture();
  const { authorizationId, instanceId, sha256 } = await issue();
  const headers = {
    Authorization: 'Bearer ' + credentials.token,
    'Content-Type': 'application/json',
    'Idempotency-Key': randomUUID(),
  };
  const submit = () =>
    fetch(api.address + '/v1/projects/' + projectId + '/operations/deliverScript', {
      method: 'POST',
      headers,
      body: JSON.stringify({ instanceId, authorizationId, sha256 }),
    });
  expect((await dispatch('state')).pendingDeliveries).toEqual([projectId]);
  const response = await submit();
  expect(response.status).toBe(202);
  const { jobId } = (await response.json()) as { jobId: string };
  const job = api.address + '/v1/jobs/' + jobId;
  expect((await fetch(job, { headers })).status).toBe(403);
  await vi.waitFor(async () => {
    const poll = await fetch(job + '?authorizationId=' + authorizationId, { headers });
    expect(await poll.json()).toMatchObject({
      status: 'succeeded',
      result: { name: '合成采集', profileId: profile.id, sha256 },
    });
  });
  expect(await (await submit()).json()).toMatchObject({ jobId });
  expect((await dispatch('state')).pendingDeliveries).toEqual([]);
  expect(studio.state()).toMatchObject({ active: null, session: null, validations: [] });
  const { scriptDirectory, delivery } = studio.projects[0];
  expect(delivery).toMatchObject({ sha256, profileId: profile.id });
  expect(scriptDirectory).not.toContain('incoming-');
  await expect(
    dispatch('workflowInputSchema', { projectId, directory: scriptDirectory }),
  ).resolves.toMatchObject({
    sourceText: source,
    entryKind: 'standalone',
    protocol: 1,
    schema: { properties: { year: { title: '年份' } } },
  });
  await expect(dispatch('workflowInputSchema', { projectId, directory: 'old' })).rejects.toThrow(
    /目录已变化/,
  );
  expect(() =>
    loginForRun(
      studio.projects[0],
      studio.profiles,
      'other',
      scriptDirectory!,
      'from-start-validation',
    ),
  ).toThrow(/环境/);
  await expect(
    dispatch('deliverScript', { projectId, instanceId, authorizationId, sha256 }, 'api'),
  ).rejects.toThrow(/claimed/);
  const reopened = new Studio(studio.root, {} as StudioWindow, '');
  await reopened.init();
  expect(reopened.projects[0].delivery).toEqual(delivery);
  expect(reopened.profiles[0].storageRef).toBe(profile.storageRef);
  await writeFile(path.join(scriptDirectory!, 'collect.mjs'), source + '// tampered');
  await expect(reopened.scriptInputs(scriptDirectory!)).rejects.toThrow(/已被修改/);
  await expect(dispatch('workflowInputSchema', { projectId })).rejects.toThrow(/SHA-256/);
});

test('delivery is separate from discovery, tutorial, browser and execution capabilities', async () => {
  const { studio, dispatch, projectId, issue } = await fixture();
  const request = await issue();
  await expect(dispatch('state', request, 'api')).rejects.toThrow(/cannot discover/);
  await expect(dispatch('registerWorkflow', request, 'api')).rejects.toThrow(/trusted/);
  for (const capability of ['execute', 'page-read', 'tutorial-read'] as const) {
    await expect(
      studio.tasks.check(request.authorizationId, capability, { projectId }),
    ).rejects.toThrow(/outside/);
  }
  await expect(
    dispatch('authorizeTask', { projectId, capabilities: ['script-deliver', 'execute'] }, 'ui'),
  ).rejects.toThrow(/单独/);
  await expect(
    dispatch('deliverScript', { ...request, code: '', directory: 'elsewhere' }, 'api'),
  ).rejects.toThrow(/仅提交/);
  await expect(
    dispatch('deliverScript', { ...request, instanceId: 'wrong' }, 'api'),
  ).rejects.toThrow(/实例/);
  const other = await dispatch('createProject', { name: 'other' });
  await expect(
    dispatch('deliverScript', { ...request, projectId: other.id }, 'api'),
  ).rejects.toThrow(/outside/);
  await dispatch('revokeTask', request);
  await expect(dispatch('deliverScript', request, 'api')).rejects.toThrow(/revoked/);
  expect(studio.projects[0].scriptDirectory).toBeUndefined();
});

test('invalid metadata, digest, CAS and revoked queued delivery leave the registered script untouched', async () => {
  const { studio, dispatch, projectId, profile, issue } = await fixture();
  await dispatch('updateProject', {
    projectId,
    scriptDirectory: studio.root,
    expectedRevision: 1,
    loginBinding: { profileId: profile.id, entry: 'https://example.test/orders' },
  });
  const original = studio.projects[0];
  const invalid = await issue('// ==BES==\n// @version 3');
  await expect(dispatch('deliverScript', invalid, 'api')).rejects.toThrow(/collect.mjs/);
  await expect(
    dispatch('deliverScript', { ...(await issue()), sha256: '0'.repeat(64) }, 'api'),
  ).rejects.toThrow(/SHA-256/);
  const queued = await issue();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const held = studio.serialized(() => gate);
  const attempt = dispatch('deliverScript', queued, 'api');
  await vi.waitFor(() =>
    expect(studio.tasks.get(queued.authorizationId).remainingOperations).toBe(0),
  );
  studio.tasks.revoke(queued.authorizationId);
  release();
  await expect(attempt).rejects.toThrow(/stopped|revoked/i);
  await held;
  expect(studio.projects[0]).toEqual(original);
  const stale = await issue();
  await dispatch('updateProject', { projectId, expectedRevision: 2, name: '改名' });
  expect((await dispatch('state')).pendingDeliveries).toEqual([]);
  await expect(dispatch('deliverScript', stale, 'api')).rejects.toThrow(/已变化/);
  const ok = await issue();
  await dispatch('deliverScript', ok, 'api');
  const installed = studio.projects[0];
  expect(installed.loginBinding).toEqual({
    ...original.loginBinding,
    directory: installed.scriptDirectory,
  });
  expect(installed.scriptDirectory).not.toEqual(original.scriptDirectory);
});
