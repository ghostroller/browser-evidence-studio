import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { startApi, type ApiOptions } from '@/main/api/server';
import { makeDispatch } from '@/main/services/dispatch';
import { StudioCore } from '@/main/services/studio-core';
import type { Studio } from '@/main/services/studio';
import { TaskAuthorizations, type TaskCapability } from '@/main/services/task-authorization';

const authorizations: TaskAuthorizations[] = [];
afterEach(() => { for (const tasks of authorizations.splice(0)) tasks.close(); });

async function setup(dispatch: ApiOptions['dispatch'], authorizationId?: string) {
  const root = await mkdtemp(path.join(tmpdir(), 'bes-validation-api-'));
  const api = await startApi({ root, dispatch });
  const { token } = JSON.parse(await readFile(api.connectionFile, 'utf8')) as { token: string };
  const call = (method: string, endpoint: string, body?: unknown) => new Promise<{ status: number; json: any }>((resolve, reject) => {
    const job=/^\/v1\/jobs\/[a-f0-9-]+(?:\/cancel)?$/.test(endpoint);
    const target=job&&method==='GET'&&authorizationId?`${endpoint}?authorizationId=${authorizationId}`:endpoint;
    const payload=method==='POST'&&authorizationId?{...(body as object),authorizationId,projectId:'project-1'}:body;
    const serialized = payload === undefined ? undefined : JSON.stringify(payload);
    const req = request(`${api.address}${target}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(serialized === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(serialized)) }),
      },
    }, response => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => {
        try { resolve({ status: response.statusCode!, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); }
        catch (error) { reject(error); }
      });
      response.on('error', reject);
    });
    req.on('error', reject); req.end(serialized);
  });
  return { call, async cleanup() { await api.close(); await rm(root, { recursive: true, force: true }); } };
}

async function eventual<T>(read: () => T | Promise<T>, predicate: (value: T) => boolean): Promise<T> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('The validation job did not reach the expected state');
}

type ValidationOptions = { signal?: AbortSignal; requireGrant?: boolean };
const legacyTarget = { sessionId: 'session-1', profileId: 'profile-1', pageId: 'page-1' };
async function fakeStudio(validate: (body: any, options: ValidationOptions) => Promise<unknown>, controller: 'human' | 'agent' = 'agent') {
  let queue: Promise<unknown> = Promise.resolve();
  const calls: string[] = [];
  const run = { id: 'run-1', projectId: 'project-1', profileId: 'profile-1', leaseEpoch: 1, controller, pages:new Map([['page-1',{pageId:'page-1',targetId:'target-1',navigationGeneration:1}]]) };
  const tasks = new TaskAuthorizations(); authorizations.push(tasks);
  const scope = { projectId: run.projectId, profileId: run.profileId, sessionId: 'session-1', directory: process.cwd(), pageId: 'page-1', targetId: 'target-1', url: 'https://fixture.test/' };
  const grant = await tasks.issue(scope, { origins: ['https://fixture.test'], pages: [{ pageId: scope.pageId, targetId: scope.targetId }], capabilities: ['execute', 'page-act'], durationMs: 60000, maxOperations: 100 });
  const studio = {
    active:run,
    tasks,
    instanceId:'fixture-instance',
    projects:[{id:'project-1',name:'One'},{id:'project-2',name:'Two'}],
    profiles:[{id:'profile-1',projectId:'project-1'},{id:'profile-2',projectId:'project-2'}],
    runs:[{id:'run-1',projectId:'project-1',profileId:'profile-1',status:'open',createdAt:'2026-09-26T00:00:00.000Z'}],
    state(){return {instanceId:'fixture-instance',projects:this.projects,profiles:this.profiles,runs:this.runs,validations:[],active:null,session:{sessionId:'session-1',projectId:run.projectId,profileId:run.profileId,controller:run.controller,leaseEpoch:run.leaseEpoch,selectedPageId:legacyTarget.pageId,pages:[...run.pages.values()].map(page=>({...page,generation:page.navigationGeneration,url:'https://fixture.test/'}))}};},
    authorizedOperation: (body: any, capability: TaskCapability, operation: (signal: AbortSignal) => Promise<unknown>, signal?: AbortSignal) => tasks.run(body.authorizationId, capability, scope, operation, signal),
    required: () => run,
    serialized<T>(action: () => Promise<T>) { const result = queue.then(action); queue = result.catch(() => {}); return result; },
    async validate(body: any, options: ValidationOptions) { calls.push(`validate:${body.input?.key}`); return validate(body, options); },
    async stopRunner() { calls.push('stopRunner'); return {}; },
    async control() { calls.push('control'); return {}; },
    async action() { calls.push('action'); return {}; },
    async authorizeValidationStart() { calls.push('authorizeValidationStart'); return {}; },
    async revokeValidationStart() { calls.push('revokeValidationStart'); return {}; },
    async validationStartGrant(body: any) { calls.push('validationStartGrant'); return { runId: body.runId, grant: null }; },
  };
  const dispatch = makeDispatch(studio as unknown as Studio);
  // Queue/cancellation fixtures supply a real grant; production scope and absent
  // grant rejection are covered by the dedicated authorization/API tests.
  const authorizedDispatch: typeof dispatch = (method, body, source, context) => dispatch(method, { authorizationId: grant.authorizationId, projectId: run.projectId, ...legacyTarget, ...body }, source, context);
  return { calls, run, tasks, authorizationId:grant.authorizationId, dispatch: authorizedDispatch, rawDispatch:dispatch };
}

// Use the raw HTTP job, before any client-side projections. Only the background
// page is authorized, and this task deliberately has no page-read capability.
async function executionApi() {
  const tasks = new TaskAuthorizations();
  authorizations.push(tasks);
  const session = { sessionId: 'session-1', projectId: 'project-1', profileId: 'profile-1' };
  const page = (id: string, origin = 'https://fixture.test') => ({
    pageId: id, targetId: 'target-' + id, navigationGeneration: 3,
    title: 'Private title ' + id, page: { url: () => origin + '/' + id },
  });
  const background = page('background');
  const pages = [background, page('foreground'), page('foreign', 'https://outside.test')];
  const project = { id: session.projectId, revision: 1, scriptDirectory: process.cwd() };
  const { authorizationId } = await tasks.issue({ ...session, directory: project.scriptDirectory }, {
    origins: ['https://fixture.test'], pages: [{ pageId: background.pageId, targetId: background.targetId }],
    capabilities: ['execute', 'page-act', 'page-create'], durationMs: 60000, maxOperations: 50,
  });
  const run = {
    ...session, id: 'run-1', selectedPageId: 'foreground', controller: 'agent', leaseEpoch: 5,
    execution: 'running', store: { manifest: { kind: 'validate', executionStart: { pageId: background.pageId } } },
    handoff: { owner: 'runner', status: 'waiting', handoffId: 'handoff', pageId: background.pageId },
    pages: new Map(pages.map(item => [item.pageId, item])),
  };
  const state = () => ({
    ...run, pages: [...run.pages.values()].map(item => ({
      pageId: item.pageId, targetId: item.targetId, generation: item.navigationGeneration,
      title: item.title, url: item.page.url(),
    })),
  });
  const stopped = { controller: 'human', leaseEpoch: 6, execution: 'cancelled' };
  const stopRunner = vi.fn(async () => ({ ...state(), ...stopped }));
  let active: typeof run | undefined = run;
  const seal = vi.fn(async () => {
    active = undefined;
    run.controller = 'human';
    run.leaseEpoch++;
  });
  const startRun = vi.fn(async () => { throw new Error('Synthetic host stops at browser launch'); });
  const revision = vi.fn(async () => {});
  const host = {
    tasks, projects: [project], profiles: [{ id: session.profileId, projectId: project.id }],
    get active() { return active; }, browser: { runtime: run }, browserSessionId: session.sessionId,
    browserAuthorizationId: authorizationId, executingAuthorizationId: authorizationId,
    workflow: {}, live: () => run, required: () => run, current: () => run.pages.get(run.selectedPageId),
    state: () => ({ session: state(), active: state() }),
    authorizedOperation: StudioCore.prototype.authorizedOperation,
    assertExecutionStop: StudioCore.prototype.assertExecutionStop,
    serialized: (callback: () => Promise<unknown>) => callback(),
    stopRunner, cancelHandoff: StudioCore.prototype.cancelHandoff,
    selectPage: async (pageId: string) => {
      run.selectedPageId = pageId;
      run.leaseEpoch++;
      return { session: state(), active: state() };
    },
    management: { readProject: async () => project }, checkExecutionVersion: () => {},
    materials: { service: { revision } }, pageContents: (item: typeof background) => ({ getURL: item.page.url }),
    seal, startRun,
    validate: vi.fn(async (body: Record<string, unknown>) => StudioCore.prototype['launchValidation'].call(
      host, { ...body, registeredDirectory: project.scriptDirectory },
      { abort: new AbortController(), done: Promise.resolve(), finish: () => {}, validationId: 'v', validationRunId: 'r', claimed: true },
    )),
    createTaskPage: StudioCore.prototype.createTaskPage,
    createTaskPageOwned: StudioCore.prototype['createTaskPageOwned'],
    navigationAllowed: () => true, navigate: async () => {}, pageAudit: async () => {},
    window: { lock: () => {} }, onChanged: () => {},
    addPage: async () => {
      const created = page('created');
      run.pages.set(created.pageId, created);
      return created;
    },
  };
  const fixture = await setup(makeDispatch(host as unknown as Studio), authorizationId);
  const job = async (route: string, extra: Record<string, unknown> = {}) => {
    const accepted = await fixture.call('POST', '/v1/' + route, {
      ...session, pageId: background.pageId, leaseEpoch: run.leaseEpoch, ...extra,
    });
    expect(accepted.status).toBe(202);
    const done = await eventual(() => fixture.call('GET', '/v1/jobs/' + accepted.json.jobId),
      response => ['succeeded', 'failed'].includes(response.json.status));
    return done.json as { status: string; result?: unknown; error?: { status: number; message: string } };
  };
  return { host, job, run, background, stopped, revision, cleanup: fixture.cleanup };
}

test.each([false, true])('a blank execution anchor requires an authorized entry before sealing (bound=%s)', async bound => {
  const { host, job, run, background, cleanup } = await executionApi();
  try {
    run.selectedPageId = background.pageId;
    run.execution = 'ready';
    background.page.url = () => 'about:blank';
    const entry = 'https://fixture.test/orders';
    const launch = (extra = {}) => job('runs/run-1/validations', {
      materialRevisionId: 'fixed', executionMode: 'from-start-validation', ...extra,
    });
    if (!bound) expect((await launch()).error?.status).toBe(403);
    else Object.assign(host.projects[0], { loginBinding: {
      profileId: run.profileId, entry, directory: host.projects[0].scriptDirectory, configRevision: 0,
    } });
    for (const extra of [
      { generation: 3, executionMode: 'current-page-test' },
      { startUrl: 'about:blank' },
      { startUrl: 'https://outside.test/' },
    ]) expect((await launch(extra)).error?.status).toBe(403);
    expect(host.validate).not.toHaveBeenCalled();
    expect(host.seal).not.toHaveBeenCalled();
    await launch(bound ? {} : { startUrl: entry });
    expect(host.seal).toHaveBeenCalledOnce();
    expect(host.startRun).toHaveBeenCalledWith(
      expect.objectContaining({ url: entry, kind: 'validate' }), expect.anything(), { freshPage: true });
  } finally { await cleanup(); }
});

test('legacy HTTP launch never borrows a same-origin foreground page and pins omitted fields before waiting', async () => {
  const { host, job, run, background, cleanup, revision } = await executionApi();
  const launch = (extra = {}) => job('runs/run-1/validations', { materialRevisionId: 'fixed', ...extra });
  try {
    expect((await launch()).error?.status).toBe(409);
    expect((await launch({ startUrl: 'https://fixture.test/start' })).error?.status).toBe(409);
    expect(host.validate).not.toHaveBeenCalled();
    run.selectedPageId = background.pageId;
    expect((await launch({ executionMode: 'current-page-test' })).error?.status).toBe(409);
    expect((await launch({ generation: 2 })).error?.status).toBe(409);
    expect((await launch({ targetId: 'wrong', generation: 3 })).error?.status).toBe(409);
    host.serialized = callback => { background.navigationGeneration++; return callback(); };
    expect((await launch()).error?.status).toBe(409);
    expect(host.validate).not.toHaveBeenCalled();
    host.serialized = callback => callback();
    revision.mockImplementationOnce(async () => { background.navigationGeneration++; });
    expect((await launch()).error).toMatchObject({ status: 409, message: expect.stringContaining('anchor changed') });
    expect(host.validate.mock.calls[0][0]).toMatchObject({ targetId: background.targetId, generation: 4 });
    expect(host.seal).not.toHaveBeenCalled();
  } finally { await cleanup(); }
});

test.each([false, true])('legacy launch checks the pinned page after sealing (navigation=%s)', async navigated => {
  const { host, job, run, background, cleanup } = await executionApi();
  try {
    run.selectedPageId = background.pageId;
    run.execution = 'ready';
    const detach = host.seal.getMockImplementation()!;
    host.seal.mockImplementationOnce(async () => {
      await detach();
      if (navigated) background.navigationGeneration++;
    });
    const receipt = await job('runs/run-1/validations', { materialRevisionId: 'fixed' });
    expect(host.seal).toHaveBeenCalledOnce();
    if (navigated) {
      expect(receipt.error?.status).toBe(409);
      expect(host.startRun).not.toHaveBeenCalled();
    } else {
      expect(host.startRun).toHaveBeenCalledWith(
        expect.objectContaining({ url: background.page.url(), kind: 'validate' }),
        expect.anything(), { freshPage: true });
    }
  } finally { await cleanup(); }
});

test('HTTP stop without targetId still checks the execution, task and current generation', async () => {
  const { host, job, run, cleanup } = await executionApi();
  const stop = (generation = 3) => job('runs/run-1/stop', { generation });
  try {
    run.store.manifest.kind = 'demonstrate';
    expect((await stop()).error?.status).toBe(409);
    run.store.manifest.kind = 'validate';
    expect((await job('runs/run-1/stop')).error?.status).toBe(409);
    expect((await stop(2)).error?.status).toBe(409);
    host.executingAuthorizationId = 'different';
    expect((await stop()).error?.status).toBe(403);
    host.executingAuthorizationId = host.browserAuthorizationId;
    run.store.manifest.executionStart.pageId = 'foreground';
    expect((await stop()).error?.status).toBe(409);
    expect(host.stopRunner).not.toHaveBeenCalled();
    run.store.manifest.executionStart.pageId = 'background';
    expect((await stop()).status).toBe('succeeded');
    expect(host.stopRunner).toHaveBeenCalledOnce();
  } finally { await cleanup(); }
});

test.each(['runs/run-1/stop', 'handoffs/handoff/cancel'])('HTTP %s job omits all page and handoff metadata', async route => {
  const { job, run, background, stopped, cleanup } = await executionApi();
  try {
    run.execution = 'waiting-human';
    run.controller = 'human';
    const receipt = await job(route, { targetId: background.targetId, generation: 3 });
    expect(receipt.status).toBe('succeeded');
    expect(receipt.result).toEqual(stopped);
  } finally { await cleanup(); }
});

test('HTTP handoff cancellation cannot stop a different execution or reuse a completed handoff', async () => {
  const { job, host, run, cleanup } = await executionApi();
  const cancel = () => job('handoffs/handoff/cancel', { generation: 3 });
  try {
    run.execution = 'waiting-human';
    run.controller = 'human';
    host.executingAuthorizationId = 'different';
    expect((await cancel()).error?.status).toBe(403);
    host.executingAuthorizationId = host.browserAuthorizationId;
    run.handoff.status = 'completed';
    expect((await cancel()).error?.status).toBe(409);
    expect(host.stopRunner).not.toHaveBeenCalled();
    run.handoff.status = 'waiting';
    run.handoff.owner = 'agent';
    run.store.manifest.kind = 'demonstrate';
    expect((await job('handoffs/handoff/cancel')).status).toBe('succeeded');
  } finally { await cleanup(); }
});

test('HTTP page jobs return scoped identities without unrelated foreground selection or workspace state', async () => {
  const { job, run, cleanup } = await executionApi();
  try {
    run.execution = 'ready';
    const created = await job('sessions/session-1/pages', { generation: 3, startUrl: 'https://fixture.test/new' });
    expect(created.result).toEqual({ sessionId: 'session-1', profileId: 'profile-1', runId: 'run-1',
      pageId: 'created', targetId: 'target-created', generation: 3 });
    expect(run.selectedPageId).toBe('foreground');
    const selected = await job('runs/run-1/select-page');
    expect(selected.result).toEqual({ pageId: 'background', leaseEpoch: run.leaseEpoch });
  } finally { await cleanup(); }
});

test('a report write failure wins over a late HTTP cancellation', async () => {
  let started: AbortSignal | undefined;
  let finish!: () => void;
  const committing = new Promise<void>(resolve => { finish = resolve; });
  const fixture = await setup(async (operation, _body, _source, context) => {
    expect(operation).toBe('assessExecution');
    started = context?.signal;
    await committing;
    throw Object.assign(new Error('Independent storage failure'), { name: 'AbortError' });
  });
  try {
    const accepted = await fixture.call('POST', '/v1/projects/project-1/operations/assessExecution', {});
    const route = '/v1/jobs/' + accepted.json.jobId;
    await eventual(() => started, Boolean);
    await fixture.call('POST', route + '/cancel', {});
    expect(started?.aborted).toBe(true);
    expect((await fixture.call('GET', route)).json.status).toBe('running');
    finish();
    const done = await eventual(() => fixture.call('GET', route), response => response.json.status !== 'running');
    expect(done.json).toMatchObject({ status: 'failed', error: { status: 500 } });
  } finally { finish(); await fixture.cleanup(); }
});

test('job status, cached result and idempotent retry require the owning active task', async () => {
  const fake=await fakeStudio(async()=>({validationId:'validation-owned'}));
  const other=await fake.tasks.issue({projectId:'project-1'}, {origins:[],pages:[],capabilities:['results-read'],durationMs:60000,maxOperations:10});
  const fixture=await setup(fake.rawDispatch);
  try {
    const body={...legacyTarget,leaseEpoch:1,projectId:'project-1',authorizationId:fake.authorizationId,idempotencyKey:'owned-key',input:{key:'owned'}};
    const accepted=await fixture.call('POST','/v1/runs/run-1/validations',body);
    assert.equal(accepted.status,202);
    const endpoint=`/v1/jobs/${accepted.json.jobId}`;
    assert.equal((await fixture.call('GET',endpoint)).status,403);
    assert.equal((await fixture.call('GET',`${endpoint}?authorizationId=${other.authorizationId}`)).status,403);
    const owned=await eventual(()=>fixture.call('GET',`${endpoint}?authorizationId=${fake.authorizationId}`),result=>result.json.status==='succeeded');
    assert.equal(owned.json.result.validationId,'validation-owned');
    fake.tasks.revoke(fake.authorizationId);
    assert.equal((await fixture.call('GET',`${endpoint}?authorizationId=${fake.authorizationId}`)).status,403);
    assert.equal((await fixture.call('POST','/v1/runs/run-1/validations',body)).status,403);
    const safeStop=await fixture.call('POST',`${endpoint}/cancel`,{authorizationId:fake.authorizationId});
    assert.equal(safeStop.status,202);assert.equal(safeStop.json.status,'succeeded');
  } finally { await fixture.cleanup(); }
});

test('HTTP discovery is limited to the authorized project and closes on revocation',async()=>{
  const fake=await fakeStudio(async()=>({}));
  const other=await fake.tasks.issue({projectId:'project-2'},{origins:[],pages:[],capabilities:['materials-read'],durationMs:60000,maxOperations:10});
  const fixture=await setup(fake.rawDispatch);
  try{
    assert.equal((await fixture.call('GET','/v1/state')).status,403);
    const one=await fixture.call('GET',`/v1/state?authorizationId=${fake.authorizationId}`);
    assert.equal(one.status,200);assert.deepEqual(one.json.projects.map((item:any)=>item.id),['project-1']);
    const two=await fixture.call('GET',`/v1/projects?authorizationId=${other.authorizationId}`);
    assert.equal(two.status,200);assert.deepEqual(two.json.items.map((item:any)=>item.id),['project-2']);
    assert.equal((await fixture.call('GET',`/v1/projects/project-2?authorizationId=${fake.authorizationId}`)).status,403);
    fake.tasks.revoke(other.authorizationId);
    assert.equal((await fixture.call('GET',`/v1/projects?authorizationId=${other.authorizationId}`)).status,403);
  }finally{await fixture.cleanup();}
});

test('revocation prevents a queued validation from starting while owner cancellation stays available',async()=>{
  let releaseFirst!:()=>void;
  const fake=await fakeStudio(async(body)=>{if(body.input.key==='first')await new Promise<void>(resolve=>{releaseFirst=resolve;});return {validationId:`validation-${body.input.key}`};});
  const second=await fake.tasks.issue({projectId:'project-1',profileId:'profile-1',sessionId:'session-1',directory:process.cwd()},
    {origins:['https://fixture.test'],pages:[{pageId:'page-1',targetId:'target-1'}],capabilities:['execute','page-act'],durationMs:60000,maxOperations:10});
  const fixture=await setup(fake.rawDispatch);
  try{
    const base={projectId:'project-1',profileId:'profile-1',sessionId:'session-1',pageId:'page-1',leaseEpoch:1};
    const first=await fixture.call('POST','/v1/runs/run-1/validations',{...base,authorizationId:fake.authorizationId,input:{key:'first'}});
    assert.equal(first.status,202);
    await eventual(()=>fake.calls.length,count=>count===1);
    const queued=await fixture.call('POST','/v1/runs/run-1/validations',{...base,authorizationId:second.authorizationId,input:{key:'second'}});
    assert.equal(queued.status,202);
    fake.tasks.revoke(second.authorizationId);
    assert.equal((await fixture.call('GET',`/v1/jobs/${queued.json.jobId}?authorizationId=${second.authorizationId}`)).status,403);
    assert.equal((await fixture.call('POST',`/v1/jobs/${queued.json.jobId}/cancel`,{authorizationId:second.authorizationId})).status,202);
    releaseFirst();
    await eventual(()=>fixture.call('GET',`/v1/jobs/${first.json.jobId}?authorizationId=${fake.authorizationId}`),response=>response.json.status==='succeeded');
    assert.deepEqual(fake.calls,['validate:first']);
  }finally{releaseFirst?.();await fixture.cleanup();}
});

test('cancelling queued validation B leaves active validation A running and never invokes B', async () => {
  let finishA: (() => void) | undefined, signalA: AbortSignal | undefined;
  const fake = await fakeStudio(async (body, options) => {
    assert.equal(body.input.key, 'a', 'cancelled B must never enter Studio.validate');
    signalA = options.signal;
    await new Promise<void>(resolve => { finishA = resolve; });
    return { validationId: 'validation-a' };
  });
  const fixture = await setup(fake.dispatch,fake.authorizationId);
  try {
    const a = await fixture.call('POST', '/v1/runs/run-1/validations', { leaseEpoch: 1, input: { key: 'a' } });
    assert.equal(a.status, 202);
    await eventual(() => signalA, Boolean);
    const b = await fixture.call('POST', '/v1/runs/run-1/validations', { leaseEpoch: 1, input: { key: 'b' } });
    assert.equal(b.status, 202);
    await eventual(() => fixture.call('GET', `/v1/jobs/${b.json.jobId}`), result => result.json.status === 'running');
    const cancel = await fixture.call('POST', `/v1/jobs/${b.json.jobId}/cancel`, {});
    assert.equal(cancel.status, 202);
    assert.equal(cancel.json.cancellationRequested, true);
    assert.deepEqual(fake.calls, ['validate:a']);
    assert.equal(signalA!.aborted, false, 'B cancellation must not abort A');
    assert.equal((await fixture.call('GET', `/v1/jobs/${a.json.jobId}`)).json.status, 'running');
    finishA!();
    const completed = await eventual(() => fixture.call('GET', `/v1/jobs/${a.json.jobId}`), result => result.json.status === 'succeeded');
    assert.equal(completed.json.result.validationId, 'validation-a');
    const cancelled = await eventual(() => fixture.call('GET', `/v1/jobs/${b.json.jobId}`), result => result.json.status === 'cancelled');
    assert.equal(cancelled.json.error, undefined);
    assert.deepEqual(fake.calls, ['validate:a'], 'queued cancellation must not call global stopRunner or validate');
  } finally { finishA?.(); await fixture.cleanup(); }
});

test('active validation cancellation propagates its own signal reason and leaves another job unaffected', async () => {
  const signals = new Map<string, AbortSignal>();
  let rejectActive: ((reason: unknown) => void) | undefined, finishIndependent: (() => void) | undefined;
  let caughtReason: unknown;
  const fake = await fakeStudio(async (body, options) => {
    assert.ok(options.signal instanceof AbortSignal);
    const key = body.input.key as string;
    signals.set(key, options.signal);
    if (key === 'active') {
      try {
        await new Promise<never>((_resolve, reject) => {
          rejectActive = reject;
          options.signal!.addEventListener('abort', () => reject(options.signal!.reason), { once: true });
        });
      } catch (error) { caughtReason = error; throw error; }
    } else await new Promise<void>(resolve => { finishIndependent = resolve; });
    return { validationId: `validation-${key}` };
  });
  const fixture = await setup(fake.dispatch,fake.authorizationId);
  try {
    const active = await fixture.call('POST', '/v1/runs/run-1/validations', { leaseEpoch: 1, input: { key: 'active' } });
    assert.equal(active.status, 202);
    await eventual(() => signals.has('active'), Boolean);
    const other = await fixture.call('POST', '/v1/runs/run-1/validations', { leaseEpoch: 1, input: { key: 'independent' } });
    assert.equal(other.status, 202);
    await eventual(() => fixture.call('GET', `/v1/jobs/${other.json.jobId}`), result => result.json.status === 'running');
    const cancel = await fixture.call('POST', `/v1/jobs/${active.json.jobId}/cancel`, {});
    assert.equal(cancel.status, 202);
    const cancelled = await eventual(() => fixture.call('GET', `/v1/jobs/${active.json.jobId}`), result => result.json.status === 'cancelled');
    assert.equal(cancelled.json.error, undefined, 'the exact abort reason is cancellation, not a worker failure');
    assert.equal(caughtReason, signals.get('active')!.reason);
    assert.ok(caughtReason instanceof Error);
    await eventual(() => signals.has('independent'), Boolean);
    assert.notEqual(signals.get('active'), signals.get('independent'));
    assert.equal(signals.get('independent')!.aborted, false);
    await fixture.call('POST', `/v1/jobs/${active.json.jobId}/cancel`, {});
    assert.equal(signals.get('independent')!.aborted, false, 'repeated cancellation of A must not target the next job');
    finishIndependent!();
    const completed = await eventual(() => fixture.call('GET', `/v1/jobs/${other.json.jobId}`), result => result.json.status === 'succeeded');
    assert.equal(completed.json.result.validationId, 'validation-independent');
    assert.deepEqual(fake.calls, ['validate:active', 'validate:independent']);
  } finally { rejectActive?.(new Error('Test cleanup')); finishIndependent?.(); await fixture.cleanup(); }
});

test('retired one-time validation grants are absent from HTTP capabilities and routes', async () => {
  const fake = await fakeStudio(async () => ({}), 'human'), fixture = await setup(fake.dispatch,fake.authorizationId);
  try {
    const capabilities = await fixture.call('GET', '/v1/capabilities');
    assert.equal(capabilities.status, 200);
    assert.equal(capabilities.json.validationStartAuthorization, undefined);
    assert.equal(capabilities.json.taskAuthorization.requestField, 'authorizationId');
    assert.ok(!capabilities.json.operations.some((entry: { operation: string }) => ['authorizeValidationStart', 'revokeValidationStart'].includes(entry.operation)));
    for (const endpoint of [
      '/v1/authorizeValidationStart', '/v1/revokeValidationStart',
      '/v1/runs/run-1/authorize-validation-start', '/v1/runs/run-1/revoke-validation-start',
      '/v1/runs/run-1/validation-start-grant', '/v1/runs/run-1/validation-start-grant/revoke',
    ]) {
      const response = await fixture.call('POST', endpoint, { leaseEpoch: 1 });
      assert.equal(response.status, 404, endpoint);
      assert.equal(response.json.error.code, 'NOT_FOUND');
    }
    for (const method of ['authorizeValidationStart', 'revokeValidationStart']) {
      await assert.rejects(fake.dispatch(method, { runId: 'run-1', leaseEpoch: 1 }, 'api'), (error: any) => error.status === 403);
    }
    assert.deepEqual(fake.calls, [], 'the authorization service must never be reached by an API mutation');
    const read = await fixture.call('GET', '/v1/runs/run-1/validation-start-grant');
    assert.equal(read.status, 404);
    assert.deepEqual(fake.calls, []);
    await assert.rejects(fake.rawDispatch('startValidation',{startGrantId:'old-grant'},'api'),(error:any)=>error.status===403&&/task authorization/.test(error.message));
  } finally { await fixture.cleanup(); }
});

test('human ownership blocks ordinary control and actions even when a startup grant ID is supplied', async () => {
  const fake = await fakeStudio(async () => ({}), 'human'), fixture = await setup(fake.dispatch,fake.authorizationId);
  try {
    for (const [endpoint, body] of [
      ['validations', { input: {} }],
      ['control', { controller: 'agent', startGrantId: 'grant-for-validation-only' }],
      ['actions', { type: 'click', pageId: 'page-1', generation: 1, selector: '#safe', startGrantId: 'grant-for-validation-only' }],
    ] as const) {
      const accepted = await fixture.call('POST', `/v1/runs/run-1/${endpoint}`, { leaseEpoch: 1, ...body });
      assert.equal(accepted.status, 202);
      const failed = await eventual(() => fixture.call('GET', `/v1/jobs/${accepted.json.jobId}`), result => result.json.status === 'failed');
      assert.equal(failed.json.error.status, endpoint === 'control' ? 403 : 409);
      assert.match(failed.json.error.message, endpoint === 'control' ? /trusted client UI/ : /Human owns this browser/);
    }
    assert.deepEqual(fake.calls, [], 'a validation grant must not open general browser control');
  } finally { await fixture.cleanup(); }
});
