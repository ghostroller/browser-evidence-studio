import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { startApi } from '@/main/api/server';
import { Studio } from '@/main/services/studio';
import { makeDispatch } from '@/main/services/dispatch';
import { scriptUsage, retainPrevious } from '@/main/services/script-recovery';
import { fingerprintWorkflow, fingerprintInput, loadWorkflow } from '@/runner/fingerprint';
import { validateExecution } from '@/runner/validation';
import type { ValidationRecord } from '@/main/services/validation-lifecycle';
import type { Project } from '@/main/services/workspace-management';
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
    requiresLoginCheck: false,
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

test('explicit recovery verifies a retained delivery after restart and never transfers browser control', async () => {
  const { studio, dispatch, projectId, profile, issue } = await fixture();
  await dispatch('deliverScript', await issue(), 'api');
  const first = studio.projects[0];
  await dispatch('updateProject', {
    projectId,
    expectedRevision: first.revision,
    loginBinding: { profileId: profile.id, entry: 'https://example.test/orders', account: 'A' },
  });
  await dispatch(
    'deliverScript',
    await issue(source.replace('合成采集', '新版采集').replace('year', 'limit')),
    'api',
  );
  const second = studio.projects[0];
  expect(second.previousScript).toMatchObject({
    name: '合成采集',
    directory: first.scriptDirectory,
    delivery: first.delivery,
  });
  const request = {
    projectId,
    expectedRevision: second.revision,
    previousId: second.previousScript!.id,
    operationId: randomUUID(),
  };
  const reopened = new Studio(studio.root, {} as StudioWindow, '');
  await reopened.init();
  const restored = makeDispatch(reopened);
  await expect(restored('restoreScript', request, 'api')).rejects.toThrow(/trusted/);
  await expect(restored('restoreScript', { ...request, previousId: randomUUID() })).rejects.toThrow(
    /待恢复/,
  );
  await expect(restored('restoreScript', { ...request, expectedRevision: 1 })).rejects.toThrow(
    /修改/,
  );
  await expect(restored('restoreScript', { ...request, directory: 'replacement' })).rejects.toThrow(
    /仅接受/,
  );
  expect(reopened.projects[0].delivery).toEqual(second.delivery);
  const browser = await reopened.tasks.issue(
    { projectId, profileId: profile.id, sessionId: 'test', directory: second.scriptDirectory },
    {
      origins: ['https://example.test'],
      pages: [{ pageId: 'page', targetId: 'target' }],
      capabilities: ['execute'],
      durationMs: 60000,
      maxOperations: 2,
    },
  );
  await expect(restored('restoreScript', request)).rejects.toThrow(/撤销浏览器/);
  reopened.tasks.revoke(browser.authorizationId);
  await restored('restoreScript', request);
  await restored('restoreScript', request);
  expect(reopened.projects[0]).toMatchObject({
    delivery: first.delivery,
    revision: second.revision! + 1,
    loginBinding: { account: 'A', profileId: profile.id, directory: first.scriptDirectory },
  });
  expect(reopened.projects[0].previousScript).toBeUndefined();
  expect(reopened.state()).toMatchObject({ session: null, active: null, validations: [] });
  expect((await restored('workflowInputSchema', { projectId })).sourceText).toBe(source);
  expect(await readFile(path.join(second.scriptDirectory!, 'collect.mjs'), 'utf8')).toContain(
    '新版采集',
  );
  await expect(
    reopened.authorizeTask({
      projectId,
      expectedRevision: second.revision,
      capabilities: ['execute'],
    }),
  ).rejects.toThrow(/重新核对/);
});

test('a changed external script cannot be restored and a damaged current script cannot replace the previous copy', async () => {
  const { studio, dispatch, projectId, issue } = await fixture();
  const directory = await mkdtemp(path.join(studio.root, 'external-'));
  await writeFile(path.join(directory, 'collect.mjs'), source);
  await dispatch('updateProject', { projectId, expectedRevision: 1, scriptDirectory: directory });
  await dispatch('deliverScript', await issue(source + '// two'), 'api');
  const second = studio.projects[0];
  await writeFile(path.join(second.scriptDirectory!, 'collect.mjs'), 'damaged');
  await dispatch('deliverScript', await issue(source + '// three'), 'api');
  const third = studio.projects[0];
  expect(third.previousScript).toEqual(second.previousScript);
  expect(third.retentionNotice).toContain('损坏');
  const request = {
    projectId,
    expectedRevision: third.revision,
    previousId: third.previousScript!.id,
  };
  await writeFile(path.join(directory, 'collect.mjs'), source + '// edited');
  await expect(dispatch('restoreScript', request)).rejects.toThrow(/已改变/);
  expect(studio.projects[0]).toEqual(third);
  await writeFile(path.join(directory, 'collect.mjs'), source);
  await dispatch('restoreScript', request);
  expect(studio.projects[0].scriptDirectory).toBe(directory);
  expect(studio.projects[0].delivery).toBeUndefined();
});

test('malformed delivery metadata fails closed without overwriting the original manifest', async () => {
  const { studio, dispatch, projectId } = await fixture();
  const file = path.join(studio.root, 'workspace.json');
  const workspace = JSON.parse(await readFile(file, 'utf8')) as {
    projects: Record<string, unknown>[];
  };
  for (const broken of [{ delivery: null }, { delivery: {} }, { previousScript: { id: 'bad' } }]) {
    const bytes = JSON.stringify({
      ...workspace,
      projects: [{ ...workspace.projects[0], ...broken }],
    });
    await writeFile(file, bytes);
    await expect(
      dispatch('updateProject', { projectId, expectedRevision: 1, name: 'overwrite' }),
    ).rejects.toThrow(/损坏/);
    expect(await readFile(file, 'utf8')).toBe(bytes);
  }
});

test('cancelling a queued HTTP delivery cannot publish it later', async () => {
  const { studio, api, credentials, projectId, issue } = await fixture();
  const { instanceId, authorizationId, sha256 } = await issue();
  const headers = {
    Authorization: 'Bearer ' + credentials.token,
    'Content-Type': 'application/json',
  };
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const held = studio.serialized(() => blocked);
  try {
    const response = await fetch(
      api.address + '/v1/projects/' + projectId + '/operations/deliverScript',
      { method: 'POST', headers, body: JSON.stringify({ instanceId, authorizationId, sha256 }) },
    );
    const { jobId } = (await response.json()) as { jobId: string };
    const job = api.address + '/v1/jobs/' + jobId;
    await vi.waitFor(() => expect(studio.tasks.get(authorizationId).remainingOperations).toBe(0));
    await fetch(job + '/cancel', {
      method: 'POST',
      headers,
      body: JSON.stringify({ authorizationId }),
    });
    await vi.waitFor(async () => {
      const poll = await fetch(job + '?authorizationId=' + authorizationId, { headers });
      expect(await poll.json()).toMatchObject({ status: 'cancelled' });
    });
  } finally {
    release();
    await held;
  }
  await studio.serialized(async () => undefined);
  expect(studio.projects[0].scriptDirectory).toBeUndefined();
});

test('execute authorization pins manual script bytes and project revision without a client fingerprint', async () => {
  const { studio, dispatch, projectId, profile } = await fixture();
  const directory = await mkdtemp(path.join(studio.root, 'manual-'));
  const file = path.join(directory, 'collect.mjs');
  await writeFile(file, source);
  const register = (scriptDirectory: string) =>
    studio.updateProject({
      projectId,
      expectedRevision: studio.projects[0].revision,
      scriptDirectory,
    });
  await register(directory);
  const session = { projectId, profileId: profile.id, sessionId: 'session', leaseEpoch: 1 };
  const page = {
    pageId: 'page',
    targetId: 'target',
    navigationGeneration: 1,
    view: {
      webContents: {
        isDestroyed: () => false,
        getURL: () => 'https://example.test/',
        getTitle: () => 'fixture',
        navigationHistory: { canGoBack: () => false, canGoForward: () => false },
      },
    },
  };
  Object.assign(studio.window, { lock: vi.fn(), awaitInput: async () => {} });
  Object.assign(studio, {
    browser: {
      id: session.sessionId,
      runtime: {
        ...session,
        controller: 'human',
        selectedPageId: page.pageId,
        pages: new Map([[page.pageId, page]]),
      },
    },
  });
  const grant = await studio.authorizeTask({
    ...session,
    capabilities: ['execute'],
    pageIds: [page.pageId],
    origins: ['https://example.test'],
    durationMs: 60000,
    maxOperations: 4,
  });
  const execute = (input: { year?: number } = { year: 2026 }, materialRevisionId = 'fixed') =>
    dispatch(
      'startValidation',
      {
        ...session,
        authorizationId: grant.authorizationId,
        pageId: page.pageId,
        leaseEpoch: studio.state().session?.leaseEpoch,
        startUrl: 'https://example.test',
        materialRevisionId,
        materialContentHash: 'hash',
        input,
      },
      'api',
    );
  await expect(execute({}, '')).rejects.toThrow(/fixed material revision/);
  await expect(execute({})).rejects.toThrow(/year 必填/);
  await writeFile(file, source + '// changed');
  await expect(execute()).rejects.toThrow(/重新核对并授权/);
  await writeFile(file, source);
  await register(await mkdtemp(path.join(studio.root, 'other-')));
  await register(directory);
  await expect(execute()).rejects.toThrow(/重新核对并授权/);
  expect(studio.state().validations).toEqual([]);
  expect(studio.state().session?.controller).toBe('agent');
  Object.assign(studio, { browser: undefined });
});

test('manual registration cannot strip delivery provenance through a retained directory or alias', async () => {
  const { studio, dispatch, projectId, issue } = await fixture();
  const request = await issue();
  const incoming = path.join(studio.root, 'incoming-' + request.authorizationId);
  await expect(studio.createProject({ name: 'new', scriptDirectory: incoming })).rejects.toThrow(
    /不能手动登记/,
  );
  await dispatch('deliverScript', request, 'api');
  const original = studio.projects[0];
  const manual = await mkdtemp(path.join(studio.root, 'manual-'));
  const updated = await studio.updateProject({
    projectId,
    expectedRevision: original.revision,
    scriptDirectory: manual,
  });
  expect(updated.previousScript?.delivery).toEqual(original.delivery);
  const alias = path.join(studio.root, 'alias');
  await fs.symlink(original.scriptDirectory!, alias, 'junction');
  for (const scriptDirectory of [original.scriptDirectory!, alias]) {
    await expect(studio.createProject({ name: 'new', scriptDirectory })).rejects.toThrow(
      /不能手动登记/,
    );
    await expect(
      studio.updateProject({ projectId, expectedRevision: updated.revision, scriptDirectory }),
    ).rejects.toThrow(/不能手动登记/);
  }
  expect(studio.projects[0].previousScript).toEqual(updated.previousScript);
  expect(studio.projects[0].scriptDirectory).toEqual(manual);
});

test('recovery after restart downgrades an unverified success to a static version without rewriting history', async () => {
  const { studio, dispatch, projectId, issue } = await fixture();
  await dispatch('deliverScript', await issue(), 'api');
  await dispatch('deliverScript', await issue(source + '// next'), 'api');
  const file = path.join(studio.root, 'workspace.json');
  const manifest = JSON.parse(await readFile(file, 'utf8')) as { projects: Project[] };
  const previous = manifest.projects[0].previousScript!;
  previous.completedValidationId = 'missing-validation';
  const original = JSON.stringify(manifest);
  await writeFile(file, original);
  const reopened = new Studio(studio.root, {} as StudioWindow, '');
  await reopened.init();
  const visible = reopened.state().projects[0];
  expect(visible.previousScript?.completedValidationId).toBeUndefined();
  expect(visible.retentionNotice).toMatch(/无法核对/);
  expect(await readFile(file, 'utf8')).toBe(original);
  const restored = await reopened.management.restoreScript({
    projectId,
    expectedRevision: visible.revision,
    previousId: previous.id,
  });
  expect(restored.delivery).toEqual(previous.delivery);
  expect(restored.retentionNotice).toMatch(/仅核对了脚本文件/);
});

test('revocation during the workspace sync prevents publication and removes the temporary manifest', async () => {
  const { studio, dispatch, issue } = await fixture();
  const request = await issue();
  const file = path.join(studio.root, 'workspace.json');
  const original = await readFile(file, 'utf8');
  const open = fs.open.bind(fs);
  const spy = vi.spyOn(fs, 'open').mockImplementation(async (name, flags, mode) => {
    const handle = await open(name, flags, mode);
    if (String(name).startsWith(file + '.') && flags === 'wx') {
      const sync = handle.sync.bind(handle);
      vi.spyOn(handle, 'sync').mockImplementation(async () => {
        await sync();
        studio.tasks.revoke(request.authorizationId);
      });
    }
    return handle;
  });
  try {
    await expect(dispatch('deliverScript', request, 'api')).rejects.toThrow(/revoked/i);
    expect(studio.projects[0].delivery).toBeUndefined();
    expect(await readFile(file, 'utf8')).toEqual(original);
    expect(
      (await fs.readdir(studio.root)).filter((name) => name.startsWith('workspace.json.')),
    ).toEqual([]);
  } finally {
    spy.mockRestore();
  }
});

test.runIf(process.platform === 'win32')(
  'revocation after a temporary Windows sharing failure blocks the next replacement attempt',
  async () => {
    const { studio, dispatch, issue } = await fixture();
    const request = await issue();
    const file = path.join(studio.root, 'workspace.json');
    const original = await readFile(file, 'utf8');
    const rename = fs.rename.bind(fs);
    let attempts = 0;
    const spy = vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
      if (String(to) === file && ++attempts === 1) {
        studio.tasks.revoke(request.authorizationId);
        throw Object.assign(new Error('Temporary sharing failure'), { code: 'EPERM' });
      }
      await rename(from, to);
    });
    try {
      await expect(dispatch('deliverScript', request, 'api')).rejects.toThrow(/revoked/i);
      expect(attempts).toBe(1);
      expect(await readFile(file, 'utf8')).toEqual(original);
      expect(studio.projects[0].delivery).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  },
);

test('revocation after workspace replacement preserves the committed delivery receipt', async () => {
  const { studio, dispatch, issue } = await fixture();
  const request = await issue();
  const file = path.join(studio.root, 'workspace.json');
  const rename = fs.rename.bind(fs);
  const spy = vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
    await rename(from, to);
    if (String(to) === file) studio.tasks.revoke(request.authorizationId);
  });
  try {
    const delivered = await dispatch('deliverScript', request, 'api');
    expect(studio.tasks.get(request.authorizationId).status).toBe('revoked');
    expect(delivered).toMatchObject({ sha256: request.sha256 });
    expect(studio.projects[0].delivery).toEqual(delivered);
  } finally {
    spy.mockRestore();
  }
});

test('only the same daily script version with a complete verified report supersedes an earlier successful version', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'bes-version-'));
  closing.push(() => rm(root, { recursive: true, force: true }));
  const directory = await mkdtemp(path.join(root, 'first-'));
  await writeFile(path.join(directory, 'collect.mjs'), source);
  const { entryPath, manifest } = await loadWorkflow(directory);
  const fingerprint = await fingerprintWorkflow(directory);
  const filesHash = fingerprintInput(fingerprint.files);
  const facts = {
    manifest,
    checkpoints: [],
    datasets: [],
    assertions: [],
    fingerprintBefore: fingerprint,
    fingerprintAfter: fingerprint,
  };
  const startedAt = '2026-01-01T00:00:00.000Z';
  const record: ValidationRecord = {
    projectId: 'one',
    profileId: 'profile',
    directory,
    id: 'completed',
    runId: 'r',
    startedAt,
    status: 'completed',
    executionMode: 'from-start-validation',
    recovery: { state: 'verified' },
    result: {
      ...facts,
      entryPath,
      startedAt,
      inputSha256: 'input',
      finishedAt: startedAt,
      durationMs: 1,
      status: 'completed',
      humanAttempts: [],
      runtimeNodeVersion: null,
      validation: validateExecution({ ...facts, execution: 'completed', knownSourceRefs: [] }),
    },
  };
  const attempts: ValidationRecord[] = [
    { ...record, id: 'foreign', projectId: 'other' },
    { ...record, id: 'interactive', executionMode: 'current-page-test' },
    { ...record, id: 'unknown', executionMode: undefined },
  ];
  expect(scriptUsage(attempts, 'one', directory, filesHash)).toEqual({ attempted: false });
  attempts.push(record);
  expect(scriptUsage(attempts, 'one', directory, 'other').completedValidationId).toBeUndefined();
  expect(
    scriptUsage([{ ...record, recovery: { state: 'invalid' } }], 'one', directory, filesHash)
      .completedValidationId,
  ).toBeUndefined();
  const host = {
    root,
    state: () => ({}),
    projects: [],
    profiles: [],
    scriptUsage: (id: string, dir: string, hash: string) => scriptUsage(attempts, id, dir, hash),
  };
  const project: Project = {
    id: 'one',
    name: 'synthetic',
    objective: '',
    createdAt: startedAt,
    scriptDirectory: directory,
  };
  await retainPrevious(host, project);
  expect(project.previousScript?.completedValidationId).toBe('completed');
  const next = await mkdtemp(path.join(root, 'second-'));
  await writeFile(path.join(next, 'collect.mjs'), source + '// next');
  project.scriptDirectory = next;
  await retainPrevious(host, project);
  expect(project.previousScript?.directory).toBe(directory);
  attempts.push({ ...record, directory: next, id: 'failed', status: 'failed', result: undefined });
  await retainPrevious(host, project);
  expect(project.previousScript?.directory).toBe(directory);
  expect(project.retentionNotice).toMatch(/成功运行/);
});
