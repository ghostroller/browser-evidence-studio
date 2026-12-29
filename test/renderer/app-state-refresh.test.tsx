/** @vitest-environment jsdom */
import React from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from './workbench-test-client';
import { setTestWorkbenchClient, clearTestWorkbenchClient } from './workbench-test-client';
import { App } from '@/renderer/app';
import { ThemeProvider } from '@/renderer/components/theme-provider';
import type { WorkbenchState } from '@/contracts/workbench';
import { WorkbenchClientProvider } from '@/renderer/lib/workbench-client';
import { createElectronWorkbenchClient } from '@/renderer/lib/electron-workbench-client';
import { render as directRender } from '@testing-library/react';

type Snapshot = Pick<WorkbenchState, 'projects' | 'profiles' | 'runs' | 'session'>;
function snapshot(name: string, opened = false): Snapshot {
  return {
    projects: [{ id: 'project', name, objective: '', createdAt: '2026-10-03T00:00:00Z' }],
    profiles: [{ id: 'profile', projectId: 'project', name: 'Profile', loginStatus: 'unknown' }],
    runs: [],
    session: opened
      ? {
          sessionId: 'session',
          projectId: 'project',
          profileId: 'profile',
          controller: 'human',
          leaseEpoch: 1,
          locked: false,
          selectedPageId: '',
          pages: [],
          closedPageCount: 0,
          downloads: [],
        }
      : null,
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
function workspace(method: string) {
  const draft = { draftId: 'draft', draftRevision: 0, status: 'available' };
  if (method === 'workingMaterialDraft' || method === 'materialDraft') return draft;
  if (method === 'materialDrafts') return { items: [draft], outputTruncated: false };
  if (method === 'materialCatalog')
    return {
      catalogRevision: 0,
      workingDraftId: 'draft',
      drafts: { draft: { name: 'Draft' } },
      revisions: {},
      recordings: {},
    };
  if (['materialRevisions', 'materialCollection', 'authoringRecovery'].includes(method))
    return { items: [], outputTruncated: false };
  if (method === 'presentation') return undefined;
  throw new Error(method);
}
function mount(read: () => Promise<Snapshot>, command?: (method: string) => Promise<unknown>) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const call = vi.fn(async (method: string) =>
    method === 'state'
      ? read()
      : method === 'openEnvironment' && command
        ? command(method)
        : workspace(method),
  );
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  const view = render(
    <ThemeProvider initial={{ theme: 'light', layout: {} }}>
      <App />
    </ThemeProvider>,
  );
  return { call, view };
}
afterEach(() => {
  cleanup();
  clearTestWorkbenchClient();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('a slow first state response initializes the project while a newer poll is pending', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  const rounds = [deferred<Snapshot>(), deferred<Snapshot>(), deferred<Snapshot>()];
  let issued = 0;
  mount(() => rounds[issued++].promise);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2030);
  });
  expect(issued).toBe(2);
  await act(async () => {
    rounds[0].resolve(snapshot('First progress'));
  });
  expect((screen.getByLabelText('项目') as HTMLSelectElement).value).toBe('project');
  expect(screen.getByRole('option', { name: 'First progress' })).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
    rounds[1].resolve(snapshot('Second progress'));
  });
  expect(issued).toBe(3);
  expect(screen.getByRole('option', { name: 'Second progress' })).toBeTruthy();
});

test.each(['success', 'failure'] as const)(
  'an older state %s cannot replace a newer completed response',
  async (outcome) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    const first = deferred<Snapshot>(),
      second = deferred<Snapshot>();
    const rounds = [Promise.resolve(snapshot('Initial')), first.promise, second.promise];
    let issued = 0;
    mount(() => rounds[issued++]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4030);
      second.resolve(snapshot('New result'));
    });
    expect(screen.getByRole('option', { name: 'New result' })).toBeTruthy();
    await act(async () => {
      if (outcome === 'success') first.resolve(snapshot('Old result'));
      else first.reject(new Error('Old state failure'));
    });
    expect(screen.getByRole('option', { name: 'New result' })).toBeTruthy();
    expect(screen.queryByText(/Old state failure/)).toBeNull();
  },
);

test('a current state failure is visible and does not prevent later progress', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  const initial = deferred<Snapshot>(),
    first = deferred<Snapshot>(),
    second = deferred<Snapshot>();
  const rounds = [initial.promise, first.promise, second.promise];
  let issued = 0;
  mount(() => rounds[issued++]);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2030);
    first.reject(new Error('Current state failure'));
  });
  expect(screen.getByText(/Current state failure/)).toBeTruthy();
  await act(async () => initial.resolve(snapshot('Old initial result')));
  expect(screen.queryByRole('option', { name: 'Old initial result' })).toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
    second.resolve(snapshot('Recovered result'));
  });
  expect(screen.getByRole('option', { name: 'Recovered result' })).toBeTruthy();
});

test('the refresh after opening an environment progresses despite newer pending polls', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  const poll = deferred<Snapshot>(),
    afterWrite = deferred<Snapshot>(),
    later = deferred<Snapshot>();
  const rounds = [
    Promise.resolve(snapshot('Project')),
    poll.promise,
    afterWrite.promise,
    later.promise,
  ];
  let issued = 0;
  mount(
    () => rounds[issued++],
    async () => ({}),
  );
  await act(async () => {});
  expect((screen.getByRole('button', { name: '打开环境' }) as HTMLButtonElement).disabled).toBe(
    false,
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2030);
  });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '打开环境' })));
  expect(issued).toBe(3);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
    afterWrite.resolve(snapshot('Opened', true));
  });
  expect(issued).toBe(4);
  expect(screen.getByRole('region', { name: '实时浏览器工具栏' })).toBeTruthy();
  await act(async () => poll.resolve(snapshot('Stale unopened')));
  expect(screen.getByRole('region', { name: '实时浏览器工具栏' })).toBeTruthy();
});

test.each(['success', 'failure'] as const)(
  'a state %s from a replaced client cannot affect the current App',
  async (outcome) => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const old = deferred<Snapshot>();
    const client = (read: () => Promise<Snapshot>) =>
      createElectronWorkbenchClient({
        call: async (method) => (method === 'state' ? read() : workspace(method)),
        bounds() {},
        onChanged: () => () => {},
      });
    const element = (value: ReturnType<typeof client>) => (
      <WorkbenchClientProvider client={value}>
        <ThemeProvider initial={{ theme: 'light', layout: {} }}>
          <App />
        </ThemeProvider>
      </WorkbenchClientProvider>
    );
    const view = directRender(element(client(() => old.promise)));
    view.rerender(element(client(async () => snapshot('Replacement'))));
    await screen.findByRole('option', { name: 'Replacement' });
    await act(async () => {
      if (outcome === 'success') old.resolve(snapshot('Disposed'));
      else old.reject(new Error('Disposed state failure'));
    });
    expect(screen.getByRole('option', { name: 'Replacement' })).toBeTruthy();
    expect(screen.queryByText(/Disposed state failure/)).toBeNull();
  },
);

test('a disposed mutation cannot start a fresh state read through its old client', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const mutation = deferred<unknown>();
  const oldCall = vi.fn(async (method: string) =>
    method === 'state'
      ? snapshot('Old client')
      : method === 'openEnvironment'
        ? mutation.promise
        : workspace(method),
  );
  const oldClient = createElectronWorkbenchClient({
    call: oldCall,
    bounds() {},
    onChanged: () => () => {},
  });
  const nextClient = createElectronWorkbenchClient({
    call: async (method) => (method === 'state' ? snapshot('Current client') : workspace(method)),
    bounds() {},
    onChanged: () => () => {},
  });
  const element = (client: typeof oldClient) => (
    <WorkbenchClientProvider client={client}>
      <ThemeProvider initial={{ theme: 'light', layout: {} }}>
        <App />
      </ThemeProvider>
    </WorkbenchClientProvider>
  );
  const view = directRender(element(oldClient));
  await waitFor(() =>
    expect((screen.getByRole('button', { name: '打开环境' }) as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: '打开环境' }));
  await waitFor(() =>
    expect(oldCall.mock.calls.some(([method]) => method === 'openEnvironment')).toBe(true),
  );
  view.rerender(element(nextClient));
  await screen.findByRole('option', { name: 'Current client' });
  await act(async () => mutation.resolve({}));
  expect(screen.getByRole('option', { name: 'Current client' })).toBeTruthy();
  expect(oldCall.mock.calls.filter(([method]) => method === 'state')).toHaveLength(1);
});

async function replaceDuringCommand(command: 'openEnvironment' | 'syntheticSite', opened = false) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const oldMutation = deferred<unknown>(),
    currentMutation = deferred<unknown>();
  const oldCall = vi.fn(async (method: string) =>
    method === 'state'
      ? snapshot('Old client', opened)
      : method === command
        ? oldMutation.promise
        : method === 'navigate'
          ? {}
          : workspace(method),
  );
  const currentCall = vi.fn(async (method: string) =>
    method === 'state'
      ? snapshot('Current client', opened)
      : method === command
        ? currentMutation.promise
        : workspace(method),
  );
  const client = (call: typeof oldCall) =>
    createElectronWorkbenchClient({ call, bounds() {}, onChanged: () => () => {} });
  const element = (value: ReturnType<typeof client>) => (
    <WorkbenchClientProvider client={value}>
      <ThemeProvider initial={{ theme: 'light', layout: {} }}>
        <App />
      </ThemeProvider>
    </WorkbenchClientProvider>
  );
  const view = directRender(element(client(oldCall)));
  await waitFor(() =>
    expect((screen.getByRole('button', { name: '更多工具' }) as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: '更多工具' }));
  await waitFor(() =>
    expect((screen.getByRole('button', { name: '保存修改' }) as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  fireEvent.click(
    screen.getByRole('button', { name: command === 'openEnvironment' ? '打开环境' : '合成站点' }),
  );
  await waitFor(() => expect(oldCall.mock.calls.some(([method]) => method === command)).toBe(true));
  view.rerender(element(client(currentCall)));
  await screen.findByRole('option', { name: 'Current client' });
  return { oldMutation, currentMutation, oldCall, currentCall };
}

test.each(['success', 'failure'] as const)(
  'a disposed mutation %s cannot show feedback in the replacement App',
  async (outcome) => {
    const { oldMutation, oldCall } = await replaceDuringCommand('openEnvironment');
    await act(async () => {
      if (outcome === 'success') oldMutation.resolve({});
      else oldMutation.reject(new Error('Disposed command failure'));
    });
    expect(screen.queryByText(/Disposed command failure/)).toBeNull();
    expect(screen.queryByText('环境已打开，尚未录制。')).toBeNull();
    expect(screen.getByRole('option', { name: 'Current client' })).toBeTruthy();
    expect(oldCall.mock.calls.filter(([method]) => method === 'state')).toHaveLength(1);
  },
);

test.each(['success', 'failure'] as const)(
  'a disposed mutation %s cannot clear a current pending command',
  async (outcome) => {
    const { oldMutation, currentMutation, currentCall } =
      await replaceDuringCommand('openEnvironment');
    await waitFor(() =>
      expect((screen.getByRole('button', { name: '打开环境' }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: '打开环境' }));
    await waitFor(() =>
      expect(currentCall.mock.calls.some(([method]) => method === 'openEnvironment')).toBe(true),
    );
    await act(async () => {
      if (outcome === 'success') oldMutation.resolve({});
      else oldMutation.reject(new Error('Disposed pending failure'));
    });
    expect(screen.getByText('正在处理：openEnvironment')).toBeTruthy();
    expect((screen.getByRole('button', { name: '打开环境' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.queryByText(/Disposed pending failure/)).toBeNull();
    await act(async () => currentMutation.resolve({}));
    await waitFor(() =>
      expect((screen.getByRole('button', { name: '打开环境' }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    expect(screen.getByText('环境已打开，尚未录制。')).toBeTruthy();
  },
);

test('a disposed command result cannot continue its callback and navigate the old session', async () => {
  const { oldMutation, oldCall } = await replaceDuringCommand('syntheticSite', true);
  await act(async () => oldMutation.resolve({ url: 'http://127.0.0.1/disposed-fixture' }));
  expect(oldCall.mock.calls.filter(([method]) => method === 'navigate')).toHaveLength(0);
  expect(screen.getByRole('option', { name: 'Current client' })).toBeTruthy();
});
