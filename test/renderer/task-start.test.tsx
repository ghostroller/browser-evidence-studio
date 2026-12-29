/** @vitest-environment jsdom */
import React from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TaskStart } from '@/renderer/components/task-start';
import type { WorkbenchRunSummary } from '@/contracts/workbench-state';

afterEach(cleanup);

function start(status: 'sealed' | 'interrupted') {
  const authorize = vi.fn(),
    preview = vi.fn(),
    register = vi.fn();
  const first: WorkbenchRunSummary = {
    id: 'old',
    projectId: 'one',
    kind: 'demonstrate',
    status: 'sealed',
    createdAt: '2026-01-01',
  };
  const runs: WorkbenchRunSummary[] = [
    first,
    { ...first, id: 'other', projectId: 'two', createdAt: '2026-01-04' },
    { ...first, id: 'current', status, createdAt: '2026-01-02' },
    { ...first, id: 'run', kind: 'validate', createdAt: '2026-01-03' },
  ];
  render(
    <TaskStart
      runs={runs}
      projectId="one"
      ready
      sessionOpen
      disabled={false}
      authorize={authorize}
      preview={preview}
      register={register}
    />,
  );
  return { authorize, preview, register };
}

test('online and offline handoff point to the same latest project demonstration', () => {
  const { authorize, preview, register } = start('sealed');
  fireEvent.click(screen.getByText('交给 Agent'));
  expect(authorize).toHaveBeenCalledWith('current');
  fireEvent.click(screen.getByText('导出示范教程'));
  expect(preview).toHaveBeenCalledWith('current');
  fireEvent.click(screen.getByText('审阅并登记脚本'));
  expect(register).toHaveBeenCalledOnce();
});

test('an interrupted demonstration never silently offers its predecessor for authorization', () => {
  const { preview } = start('interrupted');
  expect(screen.queryByText('交给 Agent')).toBeNull();
  expect(screen.getByText(/本次仅供离线核对/)).toBeTruthy();
  fireEvent.click(screen.getByText('导出示范教程'));
  expect(preview).toHaveBeenCalledWith('current');
});
