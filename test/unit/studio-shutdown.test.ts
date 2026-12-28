import { describe, expect, test } from 'vitest';
import { StudioCore } from '@/main/services/studio-core';
import { ArtifactIntegrityError } from '@/evidence/contracts';
import { EvidenceStore } from '@/evidence/store';
import { mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';

function fixture(failures: Record<string, Error> = {}) {
  const steps: string[] = [];
  const step = (stage: string) => () => {
    steps.push(stage);
    if (failures[stage]) throw failures[stage];
  };
  const studio = Object.assign(Object.create(StudioCore.prototype), {
    queue: Promise.resolve(),
    replayHost: { close: step('replay') },
    tasks: { close: step('tasks') },
    workflowStarting: {
      abort: new AbortController(),
      gate: { close: step('startup-transport') },
      done: Promise.resolve(),
    },
    workflow: { cancel: step('worker') },
    workflowSettlement: Promise.resolve(),
    revokeOperation: step('operation'),
    humanDone: { reject: step('handoff') },
    active: {
      id: 'recording',
      leaseEpoch: 3,
      locked: false,
      ending: false,
      checkpointTask: { abort: new AbortController() },
      pages: new Map([
        ['page-a', { pageId: 'page-a', capture: { stop: step('capture-a') } }],
        ['page-b', { pageId: 'page-b', capture: { stop: step('capture-b') } }],
      ]),
      stopDownloads: step('recording-downloads'),
      releaseDownloads: step('download-listeners'),
      pageClosures: new Set(),
      store: { updateManifest: step('manifest'), close: step('store') },
    },
    browserDownloads: { dispose: step('session-downloads') },
    fixture: { close: step('fixture') },
    observer: { disconnect: step('observer') },
    window: { closeViews: step('views') },
    browser: { runtime: { session: 'owned-session' } },
    releaseProviderSession: step('provider'),
  }) as {
    close(): Promise<void>;
    active?: {
      leaseEpoch: number;
      locked: boolean;
      ending: boolean;
      checkpointTask: { abort: AbortController };
      store: Pick<EvidenceStore, 'updateManifest' | 'close'>;
    };
    browser?: unknown;
    queue: Promise<unknown>;
    workflowSettlement: Promise<unknown>;
    workflowStarting: { abort: AbortController };
  };
  return { studio, steps };
}

test('sealing attempts every page and retains the first stop error', async () => {
  const first = new Error('first stop');
  const { studio, steps } = fixture({ 'capture-a': first, 'capture-b': new Error('second stop') });
  const subject = Object.assign(studio as object, {
    workflow: undefined,
    workflowStarting: undefined,
    workflowSettlement: undefined,
    window: { lock() {} },
    onChanged() {},
    seal: StudioCore.prototype.seal,
  });
  await expect(subject.seal()).rejects.toMatchObject({ cause: first });
  expect(steps).toContain('capture-b');
  expect(studio.active?.locked).toBe(true);
});

test('artifact failure releases only after recording the gap and closing the store', async () => {
  const { studio, steps } = fixture();
  const subject = Object.assign(studio as object, {
    workflow: undefined,
    workflowStarting: undefined,
    workflowSettlement: undefined,
    window: { lock() {} },
    browser: { detach: () => steps.push('detach') },
    runs: [],
    onChanged() {},
    seal: StudioCore.prototype.seal,
  });
  Object.assign(studio.active!.store, {
    manifest: { status: 'interrupted' },
    seal() {
      throw new ArtifactIntegrityError('changed artifact');
    },
    appendEvent: () => steps.push('gap'),
  });
  await expect(subject.seal()).resolves.toMatchObject({ status: 'interrupted' });
  expect(studio.active).toBeUndefined();
  expect(steps.slice(-5)).toEqual(['gap', 'manifest', 'store', 'download-listeners', 'detach']);
});

const order = [
  'replay',
  'tasks',
  'startup-transport',
  'operation',
  'worker',
  'handoff',
  'recording-downloads',
  'capture-a',
  'capture-b',
  'manifest',
  'store',
  'views',
  'download-listeners',
  'session-downloads',
  'fixture',
  'observer',
  'views',
  'provider',
];

describe('Studio shutdown resource boundaries', () => {
  test('a recording download failure still stops capture and closes the store and provider', async () => {
    const primary = new Error('download evidence write failed');
    const { studio, steps } = fixture({ 'recording-downloads': primary });
    const checkpoint = studio.active!.checkpointTask.abort;
    let failure: unknown;
    try {
      await studio.close();
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(AggregateError);
    expect((failure as AggregateError).errors).toEqual([primary]);
    expect((failure as AggregateError).cause).toBe(primary);
    expect(steps).toEqual(order);
    expect(checkpoint.signal.aborted).toBe(true);
    expect(studio.workflowStarting.abort.signal.aborted).toBe(true);
    expect(studio.active).toBeUndefined();
    expect(studio.browser).toBeUndefined();
  });

  test('capture and manifest failures are reported without skipping remaining resources', async () => {
    const capture = new Error('capture drain failed'),
      manifest = new Error('manifest disk failure'),
      store = new Error('store flush failure');
    const { studio, steps } = fixture({ 'capture-a': capture, manifest, store });
    await expect(studio.close()).rejects.toMatchObject({
      errors: [capture, manifest, store],
      cause: capture,
      message: expect.stringContaining('recording-store'),
    });
    expect(steps).toEqual(order);
    expect(studio.active).toBeDefined();
    expect(studio.browser).toBeUndefined();
    // Repeated exit requests join the completed failure, never rerun resource disposal.
    await expect(studio.close()).rejects.toMatchObject({ cause: capture });
    expect(steps).toEqual(order);
  });

  test('capture and storage wait for queued browser work and worker settlement', async () => {
    let drain!: () => void, settle!: () => void;
    const { studio, steps } = fixture();
    studio.queue = new Promise<void>((resolve) => {
      drain = resolve;
    });
    studio.workflowSettlement = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const closing = studio.close(),
      reentry = studio.close();
    expect(reentry).toBe(closing);
    expect(studio.workflowStarting.abort.signal.aborted).toBe(true);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(steps).toEqual(['replay', 'tasks', 'startup-transport', 'operation']);
    expect(studio.active).toMatchObject({ locked: true, ending: true, leaseEpoch: 4 });
    drain();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(steps).toEqual(['replay', 'tasks', 'startup-transport', 'operation', 'worker']);
    settle();
    await Promise.all([closing, reentry]);
    expect(steps).toEqual(order);
  });

  test('a manifest write failure still releases the actual evidence writer lock', async () => {
    const directory = path.join(process.cwd(), 'output', 'studio-shutdown');
    await mkdir(directory, { recursive: true });
    const runDir = await mkdtemp(path.join(directory, 'case-'));
    const store = await EvidenceStore.create(runDir, {
      id: 'synthetic-run',
      projectId: 'synthetic-project',
      kind: 'demonstrate',
      mode: 'synthetic',
      objective: 'shutdown lock release',
    });
    const primary = new Error('injected manifest write failure');
    store.updateManifest = async () => {
      throw primary;
    };
    const { studio } = fixture();
    studio.active!.store = store;
    try {
      await expect(studio.close()).rejects.toMatchObject({ cause: primary });
      // Reopening while this same process remains alive proves the lock was
      // released by store.close, rather than merely recovered as a dead owner.
      const reopened = await EvidenceStore.open(runDir);
      await reopened.close();
    } finally {
      await store.close();
    }
  });

  test('synchronous observer reentry joins the already published close barrier', async () => {
    const { studio, steps } = fixture();
    let nested: Promise<void> | undefined;
    Object.assign(studio, {
      replayHost: {
        close: () => {
          steps.push('replay');
          nested = studio.close();
        },
      },
    });
    const closing = studio.close();
    expect(nested).toBe(closing);
    await closing;
    expect(steps).toEqual(order);
  });

  test('a provider failure remains visible and does not claim its session was released', async () => {
    const error = new Error('owned provider still running');
    const { studio, steps } = fixture({ provider: error });
    await expect(studio.close()).rejects.toMatchObject({ errors: [error], cause: error });
    expect(studio.browser).toBeDefined();
    expect(steps).toEqual(order);
  });
});
