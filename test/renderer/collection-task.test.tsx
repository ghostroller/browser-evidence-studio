/** @vitest-environment jsdom */
import React from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  setTestWorkbenchClient,
  waitFor,
  within,
} from './workbench-test-client';
import {
  CollectionTask,
  RestoreScript,
  deliveryIssue,
} from '@/renderer/components/collection-task';
import { TaskAuthorizations } from '@/renderer/components/task-authorizations';
import { WorkflowInputs } from '@/renderer/components/workflow-inputs';

afterEach(cleanup);
const project = {
  id: 'one',
  name: '样例任务',
  objective: '',
  createdAt: '2026-01-01',
  revision: 2,
};
const profile = {
  id: 'env',
  projectId: 'one',
  configRevision: 1,
  name: '已选环境',
  loginStatus: 'unknown' as const,
};
const demo = {
  projectId: project.id,
  id: 'demo',
  kind: 'demonstrate' as const,
  status: 'sealed' as const,
  createdAt: '2026-12-20',
};
const delivery = {
  id: 'script',
  profileId: profile.id,
  configRevision: 1,
  runId: 'demo',
  sha256: 'abcdef12'.repeat(8),
  name: '订单采集',
  deliveredAt: '2026-01-01',
};

test('task summary keeps the most recent demonstration and daily run separate, scoped to the selected project', () => {
  setTestWorkbenchClient({ call: vi.fn(), bounds: vi.fn() });
  const open = vi.fn(),
    run = vi.fn(),
    authorize = vi.fn();
  const last = {
    id: 'last',
    projectId: project.id,
    runId: 'job',
    profileId: profile.id,
    status: 'failed',
    startedAt: '2026-12-21',
    directory: 'old',
  };
  const state = {
    runs: [
      demo,
      { ...demo, id: 'stopped', createdAt: '2026-12-22', status: 'interrupted' as const },
      { ...demo, projectId: 'two', createdAt: '2026-12-23' },
    ],
    profiles: [profile],
    validations: [
      last,
      {
        ...last,
        id: 'debug',
        executionMode: 'current-page-test' as const,
        startedAt: '2026-12-22',
      },
      { ...last, id: 'foreign', projectId: 'two', startedAt: '2026-12-23' },
    ],
  };
  const current = { ...project, delivery, scriptDirectory: 'registered' };
  const props = { project: current, profile, state, open, run, authorize, disabled: false };
  const view = render(<CollectionTask {...props} />);
  expect(screen.getByText(/已中断/)).toBeTruthy();
  expect(screen.getByText(/订单采集 · abcdef12/)).toBeTruthy();
  expect(screen.getByText(/已选环境 · 已关联/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /失败 · 其他脚本或环境/ }));
  expect(open).toHaveBeenCalledWith('last');
  fireEvent.click(screen.getByText('核对参数并运行'));
  expect(run).toHaveBeenCalledOnce();
  expect(deliveryIssue(current, { ...profile, id: 'other' })).toMatch(/切换/);
  expect(deliveryIssue(current, { ...profile, configRevision: 2 })).toMatch(/已变化/);
  view.rerender(
    <CollectionTask
      {...props}
      project={project}
      state={{ ...state, pendingDeliveries: ['one'] }}
    />,
  );
  expect(screen.getByText(/等待 Agent 交付/)).toBeTruthy();
  fireEvent.click(screen.getByText('查看交付授权'));
  expect(authorize).toHaveBeenCalledOnce();
});

test('desktop delivery confirmation pins the environment and demonstration, distinct from read and execute grants', async () => {
  const call = vi.fn(async (method: string) => {
    if (method === 'taskAuthorizations') return { items: [], instanceId: 'i' };
    if (method === 'authorizeTask')
      return {
        authorizationId: 'grant',
        capabilities: ['script-deliver'],
        status: 'active',
        remainingOperations: 1,
        maxOperations: 1,
        expiresAt: '2026-12-30',
      };
    throw Error(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  const props = {
    deliveryOnly: true,
    projectId: project.id,
    project,
    profile,
    runs: [demo],
    onChanged: vi.fn(async () => undefined),
  };
  const view = render(<TaskAuthorizations {...props} />);
  const section = within(screen.getByRole('region', { name: '脚本交付授权' }));
  expect(section.getByText(/关联环境 已选环境/)).toBeTruthy();
  expect(screen.queryByText('授予这次任务')).toBeNull();
  expect(screen.queryByText(/授权 Agent 读取/)).toBeNull();
  fireEvent.click(section.getByText('确认授权交付并登记'));
  await screen.findByText(/script-delivery.json/);
  expect(call).toHaveBeenCalledWith('authorizeTask', {
    projectId: project.id,
    tutorialRunId: demo.id,
    expectedRevision: 2,
    profileId: profile.id,
    configRevision: 1,
    capabilities: ['script-deliver'],
    durationMs: 600000,
    maxOperations: 1,
  });
  view.rerender(<TaskAuthorizations {...props} project={{ ...project, revision: 3 }} />);
  expect(screen.queryByText('确认授权交付并登记')).toBeNull();
  expect(screen.getByText(/重新打开/)).toBeTruthy();
});

test('a changed delivery clears the source preview and reads the form for the new directory', async () => {
  const schema = { type: 'object', properties: { year: { title: '年份', type: 'integer' } } };
  let finish!: (value: unknown) => void;
  const deferred = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const call = vi
    .fn()
    .mockResolvedValueOnce({ schema, sourceText: 'old-script' })
    .mockReturnValueOnce(deferred);
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  const props = { projectId: project.id, value: '{}', onChange: vi.fn() };
  const view = render(<WorkflowInputs {...props} directory="first" />);
  await screen.findByText('old-script');
  view.rerender(<WorkflowInputs {...props} directory="second" />);
  expect(screen.queryByText('old-script')).toBeNull();
  finish({ schema, sourceText: '<script>new-script</script>' });
  await waitFor(() => expect(screen.getByText('<script>new-script</script>')).toBeTruthy());
  expect(call).toHaveBeenLastCalledWith('workflowInputSchema', {
    projectId: 'one',
    directory: 'second',
  });
  expect(screen.getByLabelText('年份')).toBeTruthy();
});

test('recovery is explicit, unavailable during a run and tied to the displayed version', () => {
  setTestWorkbenchClient({ call: vi.fn(), bounds: vi.fn() });
  const restore = vi.fn();
  const previousScript = {
    id: 'previous',
    filesHash: 'hash',
    name: '第一版',
    directory: 'old',
    delivery,
    retainedAt: '2026-12-12',
  };
  const props = {
    project: { ...project, previousScript },
    profiles: [profile],
    disabled: false,
    restore,
  };
  const view = render(<RestoreScript {...props} active />);
  fireEvent.click(screen.getByText(/恢复上一版脚本/));
  expect(screen.getByText(/尚无已完成的日常运行/)).toBeTruthy();
  fireEvent.click(screen.getByText('确认恢复此版本'));
  expect(restore).not.toHaveBeenCalled();
  view.rerender(<RestoreScript {...props} active={false} />);
  fireEvent.click(screen.getByText('确认恢复此版本'));
  expect(restore).toHaveBeenCalledExactlyOnceWith('previous');
});
