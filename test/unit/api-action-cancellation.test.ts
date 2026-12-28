import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Browser, Page } from 'puppeteer-core';
import { afterEach, expect, test, vi } from 'vitest';
import { startApi, type ApiOptions } from '@/main/api/server';
import { makeDispatch } from '@/main/services/dispatch';
import type { Studio } from '@/main/services/studio';
import { ChromiumStudio } from '@/node/chromium-studio';
import type { ChromiumView } from '@/node/chromium-presentation';
import type { EvidenceStore } from '@/evidence/store';
import { GateTransport } from '@/runner/gate';

interface JobSnapshot {
  httpStatus: number;
  jobId?: string;
  status: string;
  cancellationRequested?: boolean;
  result?: unknown;
  error?: { code: string; status: number };
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function apiFixture(dispatch: ApiOptions['dispatch']) {
  const parent = path.resolve('output', 'api-action-cancellation');
  await mkdir(parent, { recursive: true });
  const root = await mkdtemp(path.join(parent, 'synthetic-'));
  const api = await startApi({ root, dispatch });
  const connection = JSON.parse(await readFile(api.connectionFile, 'utf8')) as { token: string };
  const call = async (route: string, body?: unknown): Promise<JobSnapshot> => {
    const response = await fetch(api.address + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${connection.token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = (await response.json()) as Omit<JobSnapshot, 'httpStatus'>;
    return { ...result, httpStatus: response.status };
  };
  return {
    call,
    async close() {
      await api.close();
      expect(path.resolve(root).startsWith(parent + path.sep)).toBe(true);
      await rm(root, { recursive: true, force: true });
    },
  };
}
async function eventually(
  read: () => Promise<JobSnapshot>,
  predicate: (value: JobSnapshot) => boolean,
) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Synthetic action job did not reach the expected observable state');
}
async function coreFixture() {
  const inputStarted = deferred(),
    input = deferred(),
    quiet = deferred(),
    disconnectStarted = deferred();
  const keys: string[] = [];
  const closeTransport = vi.fn(() => input.resolve());
  const gate = new GateTransport({ send() {}, close: closeTransport });
  const disconnect = vi.fn(async () => {
    disconnectStarted.resolve();
    await quiet.promise;
  });
  const page = {
    url: () => 'https://fixture.test/',
    isClosed: () => false,
    keyboard: {
      async press(key: string) {
        keys.push(key);
        if (key === 'F1') {
          inputStarted.resolve();
          await input.promise;
        }
      },
    },
  } as unknown as Page;
  const view = {
    page,
    cdp: { send: async () => undefined },
    title: '',
    loading: false,
    back: false,
    forward: false,
    inputBlocked: false,
    getURL: () => page.url(),
    getTitle: () => '',
    isLoadingMainFrame: () => false,
    getZoomFactor: () => 1,
    navigationHistory: { canGoBack: () => false, canGoForward: () => false },
  } as unknown as ChromiumView;
  const operation = {
    page,
    browser: { disconnect } as unknown as Browser,
    gate,
    targetId: 'target',
    documentEpoch: 0,
  };
  const studio = new ChromiumStudio('/not-created', process.cwd(), {
    executablePath: '/not-launched',
    headless: false,
    devCooperativeInput: true,
  });
  const runtime = {
    id: 'run',
    projectId: 'project',
    profileId: 'profile',
    leaseEpoch: 1,
    controller: 'agent',
    execution: 'ready',
    capture: 'recording',
    locked: false,
    selectedPageId: 'page',
    pages: new Map([
      [
        'page',
        {
          provider: 'chromium',
          browserInstanceId: 'synthetic-browser',
          pageId: 'page',
          targetId: 'target',
          navigationGeneration: 1,
          page,
          view,
          capture: { inspecting: false },
        },
      ],
    ]),
    store: {
      appendEvent: vi.fn(async () => ({ id: 'synthetic-command-event' })),
    } as unknown as EvidenceStore,
  } as unknown as NonNullable<ChromiumStudio['active']>;
  studio.projects = [
    {
      id: 'project',
      name: 'Synthetic',
      objective: 'Action cancellation',
      createdAt: new Date().toISOString(),
    },
  ];
  studio.active = runtime;
  Object.assign(studio, { browser: { id: 'session', runtime } });
  const operationHost = studio as unknown as { operation(): Promise<typeof operation> };
  vi.spyOn(operationHost, 'operation').mockImplementation(async () => {
    runtime.operation = operation;
    return operation;
  });
  // Native input is represented by the Page adapter above; shared action,
  // queue, permission checks, cancellation and quiet cleanup remain real.
  vi.spyOn(studio.window, 'withBackgroundInteraction').mockImplementation(async (_view, run) =>
    run(),
  );
  vi.spyOn(studio.window, 'assertInputReady').mockImplementation(() => undefined);
  const stopRunner = vi.spyOn(studio, 'stopRunner');
  const grant = await studio.tasks.issue(
    { projectId: 'project', profileId: 'profile', sessionId: 'session' },
    {
      origins: ['https://fixture.test'],
      pages: [{ pageId: 'page', targetId: 'target' }],
      capabilities: ['page-act'],
      durationMs: 60_000,
      maxOperations: 50,
    },
  );
  Object.assign(studio, { browserAuthorizationId: grant.authorizationId });
  const api = await apiFixture(makeDispatch(studio as unknown as Studio));
  const body = {
    authorizationId: grant.authorizationId,
    projectId: 'project',
    profileId: 'profile',
    sessionId: 'session',
    pageId: 'page',
    generation: 1,
    leaseEpoch: 1,
    type: 'press',
  };
  const read = (id: string) => api.call(`/v1/jobs/${id}?authorizationId=${grant.authorizationId}`);
  const start = async (key: string) => {
    const accepted = await api.call('/v1/sessions/session/actions', { ...body, key });
    expect(accepted.httpStatus).toBe(202);
    expect(typeof accepted.jobId).toBe('string');
    return accepted.jobId!;
  };
  const cancel = (id: string, authorizationId = grant.authorizationId) =>
    api.call(`/v1/jobs/${id}/cancel`, { authorizationId });
  return {
    studio,
    runtime,
    api,
    start,
    startHandoff: () =>
      api.call('/v1/runs/run/handoffs', {
        ...body,
        instructions: 'Synthetic handoff',
        completionCheck: { selector: '#done' },
      }),
    gate,
    read,
    cancel,
    keys,
    closeTransport,
    disconnect,
    disconnectStarted,
    stopRunner,
    inputStarted,
    input,
    quiet,
    async close() {
      input.resolve();
      quiet.resolve();
      studio.tasks.close();
      await api.close();
    },
  };
}

afterEach(() => vi.restoreAllMocks());

test('late cancellation keeps the accepted handoff receipt under its original authorization', async () => {
  const f = await coreFixture();
  const accepted = deferred(),
    release = deferred();
  // Chromium does not offer human handoff. Model the receipt from the
  // Electron host and keep HTTP dispatch and the real task grant in scope.
  vi.spyOn(f.studio, 'startHandoff').mockImplementation(async () => {
    accepted.resolve();
    await release.promise;
    return {
      accepted: true,
      handoffId: 'human-1',
      owner: 'agent',
      status: 'waiting',
      pageId: 'page',
      id: 'help',
      instructions: 'Synthetic handoff',
      completionCheck: { selector: '#done' },
      timeoutMs: 60000,
      startedAt: new Date().toISOString(),
      resumeExecution: 'ready',
      attempt: 1,
    };
  });
  try {
    const { jobId } = await f.startHandoff();
    await accepted.promise;
    expect((await f.cancel(jobId!)).httpStatus).toBe(202);
    release.resolve();
    const job = await eventually(
      () => f.read(jobId!),
      (value) => value.status !== 'running',
    );
    expect(job).toMatchObject({
      status: 'succeeded',
      cancellationRequested: true,
      result: { accepted: true, handoffId: 'human-1' },
    });
    expect(f.stopRunner).not.toHaveBeenCalled();
  } finally {
    release.resolve();
    await f.close();
  }
});

test('cancelling a queued handoff preserves the active action, gate and browser lease', async () => {
  const f = await coreFixture();
  try {
    const first = await f.start('F1');
    await f.inputStarted.promise;
    const { jobId } = await f.startHandoff();
    expect(jobId).toBeDefined();
    await eventually(
      () => f.read(jobId!),
      (job) => job.status === 'running',
    );
    expect((await f.cancel(jobId!)).httpStatus).toBe(202);
    await eventually(
      () => f.read(jobId!),
      (job) => job.status === 'cancelled',
    );
    expect(f.stopRunner).not.toHaveBeenCalled();
    expect(f.disconnect).not.toHaveBeenCalled();
    expect(f.runtime).toMatchObject({ controller: 'agent', leaseEpoch: 1 });
    expect((await f.read(first)).status).toBe('running');
    f.input.resolve();
    await eventually(
      () => f.read(first),
      (job) => job.status === 'succeeded',
    );
    await f.studio.serialized(async () => {});
    expect(f.runtime.handoff).toBeUndefined();
    expect(f.gate.snapshot().state).toBe('open');
  } finally {
    await f.close();
  }
});

test('cancelling while a handoff drains resumes only its own gate before handing over', async () => {
  const f = await coreFixture();
  const entered = deferred();
  const release = deferred();
  try {
    const first = await f.start('F2');
    await eventually(
      () => f.read(first),
      (job) => job.status === 'succeeded',
    );
    const drain = f.gate.quiesce.bind(f.gate);
    vi.spyOn(f.gate, 'quiesce').mockImplementation(async () => {
      await drain();
      entered.resolve();
      await release.promise;
    });
    const { jobId } = await f.startHandoff();
    await entered.promise;
    await f.cancel(jobId!);
    expect((await f.read(jobId!)).status).toBe('running');
    release.resolve();
    await eventually(
      () => f.read(jobId!),
      (job) => job.status === 'cancelled',
    );
    expect(f.runtime.handoff).toBeUndefined();
    expect(f.gate.snapshot().state).toBe('open');
    expect(f.runtime).toMatchObject({ controller: 'agent', leaseEpoch: 1 });
    expect(f.stopRunner).not.toHaveBeenCalled();
  } finally {
    release.resolve();
    await f.close();
  }
});

test('cancelling an action waiting in the real Studio queue leaves the active action and lease intact', async () => {
  const f = await coreFixture();
  try {
    const first = await f.start('F1');
    await f.inputStarted.promise;
    const second = await f.start('F2');
    await eventually(
      () => f.read(second),
      (job) => job.status === 'running',
    );
    expect((await f.cancel(second)).httpStatus).toBe(202);
    expect(f.stopRunner).not.toHaveBeenCalled();
    await eventually(
      () => f.read(second),
      (job) => job.status === 'cancelled',
    );
    expect(f.keys).toEqual(['F1']);
    expect(f.closeTransport).not.toHaveBeenCalled();
    expect(f.disconnect).not.toHaveBeenCalled();
    expect(f.stopRunner).not.toHaveBeenCalled();
    expect(f.runtime).toMatchObject({ controller: 'agent', leaseEpoch: 1 });
    expect((await f.read(first)).status).toBe('running');
    f.input.resolve();
    expect(
      (
        await eventually(
          () => f.read(first),
          (job) => job.status === 'succeeded',
        )
      ).result,
    ).toMatchObject({ completion: 'command-completed' });
    const third = await f.start('F3');
    await eventually(
      () => f.read(third),
      (job) => job.status === 'succeeded',
    );
    expect(f.keys).toEqual(['F1', 'F3']);
  } finally {
    await f.close();
  }
});

test('an executing action remains running until its own cancelled transport has confirmed quiet cleanup', async () => {
  const f = await coreFixture();
  try {
    const job = await f.start('F1');
    await f.inputStarted.promise;
    expect((await f.cancel(job)).httpStatus).toBe(202);
    await f.disconnectStarted.promise;
    expect(await f.read(job)).toMatchObject({ status: 'running', cancellationRequested: true });
    expect(f.closeTransport).toHaveBeenCalledExactlyOnceWith();
    expect(f.stopRunner).not.toHaveBeenCalled();
    f.quiet.resolve();
    expect(
      await eventually(
        () => f.read(job),
        (value) => value.status === 'cancelled',
      ),
    ).toMatchObject({ status: 'cancelled' });
    expect(f.runtime).toMatchObject({ controller: 'agent', leaseEpoch: 2 });
    expect(f.keys).toEqual(['F1']);
  } finally {
    await f.close();
  }
});

test('a completed action receipt survives a late cancellation and an unrelated authorization cannot cancel it', async () => {
  const f = await coreFixture();
  try {
    const job = await f.start('F2');
    const completed = await eventually(
      () => f.read(job),
      (value) => value.status === 'succeeded',
    );
    expect((await f.cancel(job, 'another-authorization')).httpStatus).toBe(403);
    expect(await f.cancel(job)).toMatchObject({
      status: 'succeeded',
      cancellationRequested: false,
    });
    expect((await f.read(job)).result).toEqual(completed.result);
    expect(f.closeTransport).not.toHaveBeenCalled();
    expect(f.disconnect).not.toHaveBeenCalled();
    expect(f.stopRunner).not.toHaveBeenCalled();
  } finally {
    await f.close();
  }
});

test('the real action deadline stays failed instead of becoming an HTTP cancellation', async () => {
  const deadline = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
  const f = await coreFixture();
  try {
    const job = await f.start('F1');
    await f.inputStarted.promise;
    deadline.abort(new DOMException('Synthetic action deadline', 'TimeoutError'));
    await f.disconnectStarted.promise;
    f.quiet.resolve();
    const failed = await eventually(
      () => f.read(job),
      (value) => value.status === 'failed',
    );
    expect(failed.error).toMatchObject({ code: 'action_deadline', status: 408 });
    expect(failed.cancellationRequested).toBeUndefined();
    expect(f.stopRunner).not.toHaveBeenCalled();
  } finally {
    await f.close();
  }
});

test.each([
  {
    operation: 'checkpoint',
    route: '/v1/runs/run/checkpoints',
    result: { id: 'saved-checkpoint', metadata: { captureOutcome: 'cancelled' } },
  },
  { operation: 'startValidation', route: '/v1/validations', result: { id: 'validation' } },
  {
    operation: 'createPage',
    route: '/v1/sessions/session/pages',
    result: { pageId: 'created-page' },
  },
])(
  '$operation retains its existing per-job signal and cancellation status',
  async ({ operation, route, result }) => {
    const started = deferred(),
      finished = deferred();
    let signal: AbortSignal | undefined;
    const calls: string[] = [];
    const f = await apiFixture(async (method, _body, _source, context) => {
      calls.push(method);
      signal = context?.signal;
      started.resolve();
      await finished.promise;
      return result;
    });
    try {
      const accepted = await f.call(route, { leaseEpoch: 1, generation: 1 });
      await started.promise;
      expect(signal).toBeInstanceOf(AbortSignal);
      await f.call(`/v1/jobs/${accepted.jobId}/cancel`, {});
      expect(signal?.aborted).toBe(true);
      expect((await f.call(`/v1/jobs/${accepted.jobId}`)).status).toBe('running');
      finished.resolve();
      await eventually(
        () => f.call(`/v1/jobs/${accepted.jobId}`),
        (value) => value.status === 'cancelled',
      );
      expect(calls).toEqual([operation]);
    } finally {
      finished.resolve();
      await f.close();
    }
  },
);

test('a completed action returned after the cancellation request remains succeeded', async () => {
  const started = deferred(),
    completed = deferred();
  const receipt = {
    commandId: 'completed-command',
    generation: 1,
    completion: 'command-completed',
  };
  const calls: string[] = [];
  let signal: AbortSignal | undefined;
  const f = await apiFixture(async (method, _body, _source, context) => {
    calls.push(method);
    signal = context?.signal;
    started.resolve();
    await completed.promise;
    return receipt;
  });
  try {
    const accepted = await f.call('/v1/sessions/session/actions', { leaseEpoch: 1, generation: 1 });
    await started.promise;
    await f.call(`/v1/jobs/${accepted.jobId}/cancel`, {});
    expect(signal?.aborted).toBe(true);
    expect((await f.call(`/v1/jobs/${accepted.jobId}`)).status).toBe('running');
    completed.resolve();
    const saved = await eventually(
      () => f.call(`/v1/jobs/${accepted.jobId}`),
      (value) => value.status === 'succeeded',
    );
    expect(saved.result).toEqual(receipt);
    expect(calls).toEqual(['action']);
  } finally {
    completed.resolve();
    await f.close();
  }
});

test('an independent cleanup failure after an action cancellation request remains failed', async () => {
  const started = deferred(),
    completed = deferred();
  const f = await apiFixture(async (_method, _body, _source, context) => {
    started.resolve();
    await completed.promise;
    expect(context?.signal?.aborted).toBe(true);
    throw Object.assign(new Error('Synthetic quiet cleanup failed'), {
      status: 409,
      code: 'QUIET_FAILED',
    });
  });
  try {
    const accepted = await f.call('/v1/sessions/session/actions', { leaseEpoch: 1, generation: 1 });
    await started.promise;
    await f.call(`/v1/jobs/${accepted.jobId}/cancel`, {});
    completed.resolve();
    const failed = await eventually(
      () => f.call(`/v1/jobs/${accepted.jobId}`),
      (value) => value.status === 'failed',
    );
    expect(failed.error).toMatchObject({ code: 'QUIET_FAILED', status: 409 });
  } finally {
    completed.resolve();
    await f.close();
  }
});
