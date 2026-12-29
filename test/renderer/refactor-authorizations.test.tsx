/** @vitest-environment jsdom */
import { setTestWorkbenchClient, clearTestWorkbenchClient } from './workbench-test-client';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from './workbench-test-client';
import { afterEach, expect, test, vi } from 'vitest';
import { TaskAuthorizations } from '@/renderer/components/task-authorizations';
import { Tutorial } from '@/renderer/components/tutorial';
import type {
  WorkbenchInput,
  WorkbenchResult,
  WorkbenchRunSummary,
  WorkbenchState,
} from '@/contracts/workbench';

afterEach(() => {
  cleanup();
  clearTestWorkbenchClient();
  vi.useRealTimers();
});

type Grant = WorkbenchResult<'authorizeTask'>;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}

const baseGrant: Grant = {
  projectId: 'project-one',
  authorizationId: 'grant-one',
  status: 'active',
  capabilities: ['tutorial-read'],
  issuedAt: '2026-12-20T09:00:00Z',
  expiresAt: '2026-12-20T09:10:00Z',
  remainingOperations: 2048,
  maxOperations: 2048,
  issuer: 'human',
  origins: [],
  pages: [],
};

test('issues an offline history/material grant without a browser session and revokes it explicitly', async () => {
  let grant: Grant | undefined;
  const call = vi.fn(async (method: string, body?: unknown) => {
    if (method === 'materialRevisions') return { items: [] };
    if (method === 'taskAuthorizations')
      return { instanceId: 'instance-one', items: grant ? [grant] : [] };
    if (method === 'authorizeTask') {
      grant = {
        ...baseGrant,
        ...(body as WorkbenchInput<'authorizeTask'>),
        remainingOperations: 20,
      };
      return grant;
    }
    if (method === 'revokeTask' && grant) {
      grant = { ...grant, status: 'revoked', reason: 'Revoked by human' };
      return grant;
    }
    throw new Error(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(<TaskAuthorizations projectId="project-one" onChanged={vi.fn(async () => undefined)} />);
  fireEvent.click(screen.getByRole('button', { name: '授予这次任务' }));
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith('authorizeTask', {
      projectId: 'project-one',
      capabilities: ['materials-read', 'history-read', 'results-read'],
      durationMs: 120000,
      maxOperations: 20,
    }),
  );
  await waitFor(() => expect(screen.getByText(/剩余 20 \/ 20 次/)).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: '撤销此授权' }));
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith('revokeTask', {
      projectId: 'project-one',
      authorizationId: 'grant-one',
    }),
  );
  await waitFor(() => expect(screen.queryByRole('button', { name: '撤销此授权' })).toBeNull());
});

test('live browser grant requires the current human lease and exact page and origin', async () => {
  const call = vi.fn(async (method: string, body?: unknown) => {
    if (method === 'materialRevisions') return { items: [] };
    if (method === 'taskAuthorizations') return { instanceId: 'instance-one', items: [] };
    if (method === 'authorizeTask')
      return {
        ...baseGrant,
        ...(body as WorkbenchInput<'authorizeTask'>),
        authorizationId: 'grant-live',
        remainingOperations: 20,
      };
    throw new Error(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  const session: NonNullable<WorkbenchState['session']> = {
    projectId: 'project-one',
    profileId: 'profile-one',
    leaseEpoch: 7,
    controller: 'agent',
    locked: true,
    closedPageCount: 0,
    downloads: [],
    sessionId: 'session-one',
    selectedPageId: 'page-one',
    pages: [
      {
        pageId: 'page-one',
        targetId: 'target-one',
        url: 'https://example.test/orders',
        title: 'Orders',
        generation: 1,
        inspecting: false,
        canGoBack: false,
        canGoForward: false,
        loading: false,
        zoomFactor: 1,
        provider: 'electron',
        webContentsId: 1,
      },
    ],
  };
  const props = {
    projectId: 'project-one',
    session,
    project: { scriptDirectory: 'D:\\workflow' },
    onChanged: vi.fn(async () => undefined),
  };
  const view = render(<TaskAuthorizations {...props} />);
  fireEvent.click(screen.getByLabelText('操作当前页面'));
  expect(screen.getByRole('button', { name: '授予这次任务' }).hasAttribute('disabled')).toBe(true);
  view.rerender(
    <TaskAuthorizations {...props} session={{ ...session, controller: 'human', locked: false }} />,
  );
  await waitFor(() =>
    expect(screen.getByLabelText('允许的精确来源')).toHaveProperty('value', 'https://example.test'),
  );
  fireEvent.click(screen.getByRole('button', { name: '授予这次任务' }));
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith(
      'authorizeTask',
      expect.objectContaining({
        projectId: 'project-one',
        sessionId: 'session-one',
        profileId: 'profile-one',
        leaseEpoch: 7,
        pageIds: ['page-one'],
        origins: ['https://example.test'],
        capabilities: expect.arrayContaining(['page-act']),
      }),
    ),
  );
});

const sealed: WorkbenchRunSummary = {
  id: 'demo-a',
  projectId: 'project-one',
  kind: 'demonstrate',
  status: 'sealed',
  createdAt: '2026-12-20T08:00:00Z',
  sealedAt: '2026-12-20T08:01:00Z',
};
const later = {
  ...sealed,
  id: 'demo-b',
  createdAt: '2026-12-20T09:00:00Z',
  sealedAt: '2026-12-20T09:01:00Z',
};
const handoff = {
  projectId: 'project-one',
  tutorialRunId: sealed.id,
  runs: [sealed],
  onChanged: async () => undefined,
};
const authorize = () => screen.getByRole('button', { name: '授权 Agent 读取最近一次已封存示范' });

test('the handoff grants only the displayed tutorial and supports immediate revocation', async () => {
  let grant: Grant | undefined;
  const call = vi.fn(async (method: string, _body?: unknown) => {
    if (method === 'taskAuthorizations')
      return {
        instanceId: 'one',
        items: [
          { ...baseGrant, authorizationId: 'other-capability', capabilities: ['materials-read'] },
          ...(grant ? [grant] : []),
        ],
      };
    if (method === 'authorizeTask') return (grant = baseGrant);
    if (method === 'revokeTask') return (grant = { ...baseGrant, status: 'revoked' });
    throw Error(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(
    <TaskAuthorizations
      {...handoff}
      runs={[
        sealed,
        { ...later, projectId: 'other' },
        { ...later, id: 'execution', kind: 'validate' },
      ]}
    />,
  );
  await screen.findByText(/本实例尚未发放/);
  expect(screen.getByText(sealed.id)).toBeTruthy();
  expect(screen.getByText(/开始$/).getAttribute('datetime')).toBe(sealed.createdAt);
  expect(screen.getByText(/browser-evidence-studio Skill/)).toBeTruthy();
  expect(screen.queryByText('other-capability')).toBeNull();
  expect(screen.queryByRole('button', { name: '授予这次任务' })).toBeNull();
  expect(call.mock.calls.some(([method]) => method === 'materialRevisions')).toBe(false);
  fireEvent.click(authorize());
  const revoke = await screen.findByRole('button', { name: '撤销此授权' });
  expect(call).toHaveBeenCalledWith('authorizeTask', {
    projectId: 'project-one',
    tutorialRunId: sealed.id,
    capabilities: ['tutorial-read'],
    durationMs: 600000,
    maxOperations: 2048,
  });
  fireEvent.click(revoke);
  await screen.findByText('已撤销');
  expect(call).toHaveBeenCalledWith('revokeTask', {
    projectId: 'project-one',
    authorizationId: baseGrant.authorizationId,
  });
  expect(screen.queryByRole('button', { name: '撤销此授权' })).toBeNull();
});

test.each([
  ['interrupted', later.id, [sealed, { ...later, status: 'interrupted' }]],
  ['missing', later.id, [sealed]],
  ['different project', later.id, [sealed, { ...later, projectId: 'other' }]],
  ['validation', later.id, [sealed, { ...later, kind: 'validate' }]],
  ['older', sealed.id, [sealed, later]],
] satisfies Array<[string, string, WorkbenchRunSummary[]]>)(
  'a %s handoff never falls back to another demonstration',
  async (_reason, id, runs) => {
    const call = vi.fn(async (method: string) => {
      if (method === 'taskAuthorizations') return { instanceId: 'one', items: [] };
      throw Error(method);
    });
    setTestWorkbenchClient({ call, bounds: vi.fn() });
    render(<TaskAuthorizations {...handoff} tutorialRunId={id} runs={runs} />);
    await screen.findByText(/本实例尚未发放/);
    expect(screen.getByText(id)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/未完整封存|找不到|已变化/);
    expect(authorize().hasAttribute('disabled')).toBe(true);
    fireEvent.click(authorize());
    expect(call.mock.calls.map(([method]) => method)).not.toContain('authorizeTask');
  },
);

test.each([undefined, sealed.id])(
  'an open panel pins the original target (%s) across new recordings',
  async (tutorialRunId) => {
    const call = vi.fn(async (method: string) => {
      if (method === 'taskAuthorizations') return { instanceId: 'one', items: [] };
      if (method === 'materialRevisions') return { items: [] };
      throw Error(method);
    });
    setTestWorkbenchClient({ call, bounds: vi.fn() });
    const props = { ...handoff, tutorialRunId };
    const view = render(<TaskAuthorizations {...props} />);
    await screen.findByText(/本实例尚未发放|当前项目没有本实例/);
    expect(authorize().hasAttribute('disabled')).toBe(false);
    view.rerender(<TaskAuthorizations {...props} runs={[sealed, later]} />);
    expect(screen.getByText(sealed.id)).toBeTruthy();
    expect(screen.getByText(/已封存示范已变化/)).toBeTruthy();
    expect(authorize().hasAttribute('disabled')).toBe(true);
  },
);

test('a slow previous authorization cannot affect another handoff', async () => {
  const pending = deferred<Grant>();
  const change = vi.fn(async () => undefined);
  const call = vi.fn(async (method: string) => {
    if (method === 'taskAuthorizations') return { instanceId: 'one', items: [] };
    if (method === 'authorizeTask') return pending.promise;
    throw Error(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  const view = render(<TaskAuthorizations {...handoff} onChanged={change} />);
  await screen.findByText(/本实例尚未发放/);
  fireEvent.click(authorize());
  expect(authorize().hasAttribute('disabled')).toBe(true);
  view.rerender(
    <TaskAuthorizations {...handoff} tutorialRunId={later.id} runs={[sealed, later]} />,
  );
  await screen.findByText(/本实例尚未发放/);
  await act(async () => {
    pending.resolve(baseGrant);
  });
  expect(change).not.toHaveBeenCalled();
  expect(screen.queryByText(/grant-one/)).toBeNull();
  expect(screen.getByText(later.id)).toBeTruthy();
  expect(authorize().hasAttribute('disabled')).toBe(false);
});

test('slow polls advance until a newer grant list completes and cannot resurrect revoked grants', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  type List = WorkbenchResult<'taskAuthorizations'>;
  const polls = Array.from({ length: 3 }, () => deferred<List>());
  let n = 0;
  const call = vi.fn(async (method: string) => {
    if (method === 'taskAuthorizations') return polls[n++].promise;
    throw Error(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(<TaskAuthorizations {...handoff} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
    polls[0].resolve({ instanceId: 'one', items: [baseGrant] });
  });
  expect(screen.getByRole('button', { name: '撤销此授权' })).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
    polls[2].resolve({ instanceId: 'one', items: [{ ...baseGrant, status: 'revoked' }] });
  });
  await act(async () => {
    polls[1].resolve({ instanceId: 'one', items: [baseGrant] });
  });
  expect(screen.getByText('已撤销')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '撤销此授权' })).toBeNull();
});

test('interrupted offline export names the recording and warns about partial content', () => {
  setTestWorkbenchClient({ call: vi.fn(), bounds: vi.fn() });
  render(<Tutorial run={{ ...later, status: 'interrupted' }} />);
  expect(screen.getByText(later.id)).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toMatch(/中断.*可读部分/);
  expect(screen.getByRole('button', { name: '预览教程' }).hasAttribute('disabled')).toBe(false);
});

test('execution consent cannot be carried over to a different registered delivery', async () => {
  const call = vi.fn(async (method: string) =>
    method === 'taskAuthorizations'
      ? { items: [], instanceId: 'test' }
      : method === 'materialRevisions'
        ? { items: [] }
        : { ...baseGrant, capabilities: ['execute'] },
  );
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  const props = {
    projectId: 'project-one',
    onChanged: vi.fn(async () => undefined),
    session: {
      projectId: 'project-one',
      sessionId: 'session',
      profileId: 'env',
      leaseEpoch: 2,
      controller: 'human',
      locked: false,
      selectedPageId: 'page',
      pages: [{ pageId: 'page', targetId: 'target', url: 'https://example.test' }],
    } as WorkbenchState['session'],
  };
  const view = render(
    <TaskAuthorizations {...props} project={{ revision: 2, scriptDirectory: 'A' }} />,
  );
  fireEvent.click(screen.getByLabelText('运行登记脚本'));
  await waitFor(() => expect(screen.getByText('授予这次任务')).toHaveProperty('disabled', false));
  view.rerender(<TaskAuthorizations {...props} project={{ revision: 3, scriptDirectory: 'B' }} />);
  expect(screen.getByText(/重新勾选执行权限/)).toBeTruthy();
  expect(screen.getByText('授予这次任务')).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByLabelText('运行登记脚本'));
  fireEvent.click(screen.getByLabelText('运行登记脚本'));
  fireEvent.click(screen.getByText('授予这次任务'));
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith(
      'authorizeTask',
      expect.objectContaining({ expectedRevision: 3 }),
    ),
  );
  await screen.findByText(/授权 grant-one 已创建/);
});
