import { mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { EvidenceStore } from '@/evidence/store';
import { afterEach, expect, test, vi } from 'vitest';
import { ChromiumStudio } from '@/node/chromium-studio';
import { StudioCore } from '@/main/services/studio-core';

afterEach(() => vi.restoreAllMocks());

function syntheticStudio() {
  const studio = new ChromiumStudio('/not-created', process.cwd(), {
    executablePath: '/not-launched',
    headless: false,
    devCooperativeInput: true,
  });
  const provider = {
    browserInstanceId: 'synthetic-browser',
    browser: { connected: true },
    failedTargets: new Set(),
    forcedTermination: false,
    forcedTerminationRecorded: false,
  };
  const terminate = vi.fn(async () => undefined),
    audit = vi.fn(async () => undefined);
  // Exercise the actual provider-release method without launching a browser.
  Object.assign(studio, { provider, terminateProviderProcess: terminate, sessionAudit: audit });
  return { studio, provider, terminate, audit };
}

test('Node close preserves the shared failure while mandatory provider release fails too', async () => {
  const { studio, provider, terminate, audit } = syntheticStudio();
  const primary = new Error('shared store cleanup failed'),
    secondary = new Error('forced termination audit failed');
  vi.spyOn(StudioCore.prototype, 'close').mockRejectedValue(primary);
  terminate.mockImplementation(async () => {
    provider.forcedTermination = true;
    Object.assign(studio, { forcedTerminations: 1 });
  });
  audit.mockRejectedValue(secondary);
  let error: unknown;
  try {
    await studio.close();
  } catch (failure) {
    error = failure;
  }
  expect(error).toBeInstanceOf(AggregateError);
  const aggregate = error as AggregateError;
  expect(aggregate.cause).toBe(primary);
  expect(aggregate.errors.slice(0, 2)).toEqual([primary, secondary]);
  expect(aggregate.errors[2]).toMatchObject({
    status: 409,
    message: expect.stringContaining('profile storage flush is unconfirmed'),
  });
  expect(terminate).toHaveBeenCalledExactlyOnceWith(provider);
  expect(audit).toHaveBeenCalledExactlyOnceWith(
    'provider-forced-termination',
    { browserInstanceId: provider.browserInstanceId, profilePersistence: 'unconfirmed' },
    provider.browserInstanceId,
  );
  expect(provider.forcedTerminationRecorded).toBe(false);
});

test('a single shared failure keeps its identity when exact provider release succeeds', async () => {
  const { studio, provider, terminate } = syntheticStudio();
  const primary = new Error('worker drain failed');
  vi.spyOn(StudioCore.prototype, 'close').mockRejectedValue(primary);
  await expect(studio.close()).rejects.toBe(primary);
  expect(terminate).toHaveBeenCalledExactlyOnceWith(provider);
  expect(studio.providerTerminated).toBe(true);
});

test('a rejected interrupted recovery still releases the actual evidence writer lock', async () => {
  const directory = path.join(process.cwd(), 'output', 'node-shutdown');
  await mkdir(directory, { recursive: true });
  const runDir = await mkdtemp(path.join(directory, 'recovery-'));
  const store = await EvidenceStore.create(runDir, {
    id: 'synthetic-run',
    projectId: 'synthetic-project',
    kind: 'demonstrate',
    mode: 'synthetic',
    objective: 'rejected recovery shutdown',
  });
  const { studio, provider, terminate } = syntheticStudio();
  const primary = new Error('interrupted recovery manifest failed');
  const runtime = {
    id: 'synthetic-run',
    projectId: 'synthetic-project',
    profileId: 'synthetic-profile',
    store,
    pages: new Map(),
    session: provider,
    selectedPageId: '',
    leaseEpoch: 3,
    locked: true,
    ending: true,
  };
  Object.assign(studio, {
    active: runtime,
    browser: { runtime },
    recoveryTask: { identity: 'synthetic-session', promise: Promise.reject(primary) },
  });
  try {
    await expect(studio.close()).rejects.toBe(primary);
    // The same process can reopen only if shared close actually released its lock.
    const reopened = await EvidenceStore.open(runDir);
    await reopened.close();
    expect(terminate).toHaveBeenCalledExactlyOnceWith(provider);
    expect(studio.providerTerminated).toBe(true);
  } finally {
    await store.close();
  }
});

test('unconfirmed dead-provider termination does not drain capture as though it exited', async () => {
  const { studio, provider, terminate } = syntheticStudio();
  provider.browser.connected = false;
  const primary = new Error('owned process termination remains unconfirmed');
  terminate.mockRejectedValue(primary);
  const sharedClose = vi.spyOn(StudioCore.prototype, 'close').mockResolvedValue(undefined);
  await expect(studio.close()).rejects.toMatchObject({ cause: primary });
  expect(sharedClose).not.toHaveBeenCalled();
  // Both the preparatory termination and mandatory final release use this owner.
  expect(terminate.mock.calls).toEqual([[provider], [provider]]);
  expect(studio.providerTerminated).toBe(false);
});

test('recovery and shared cleanup failures retain the recovery error first', async () => {
  const { studio, provider, terminate } = syntheticStudio();
  const primary = new Error('interrupted recovery failed'),
    secondary = new Error('shared cleanup failed');
  Object.assign(studio, {
    recoveryTask: { identity: 'synthetic-session', promise: Promise.reject(primary) },
  });
  const sharedClose = vi.spyOn(StudioCore.prototype, 'close').mockRejectedValue(secondary);
  await expect(studio.close()).rejects.toMatchObject({
    cause: primary,
    errors: [primary, secondary],
  });
  expect(sharedClose).toHaveBeenCalledOnce();
  expect(terminate).toHaveBeenCalledExactlyOnceWith(provider);
});
