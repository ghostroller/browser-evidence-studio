/** @vitest-environment jsdom */
import React from 'react';
import {
  setTestWorkbenchClient,
  cleanup,
  fireEvent,
  render,
  screen,
} from './workbench-test-client';
import { afterEach, expect, test, vi } from 'vitest';
import { DailyHistory, DailyOutcome } from '@/renderer/components/daily-history';
afterEach(cleanup);
test('daily history compares adjacent runs and routes inspection and independent retry', () => {
  setTestWorkbenchClient({ call: vi.fn(), bounds: vi.fn() });
  const open = vi.fn(),
    retry = vi.fn();
  const history = [1, 2].map((i) => ({
    id: String(i),
    runId: 'run' + i,
    projectId: 'task',
    profileId: 'profile',
    directory: 'demo',
    startedAt: '2026-10-0' + i,
    status: 'completed',
    daily: {
      status: 'partial',
      records: i,
      images: i,
      duplicates: 1,
      missing: null,
      failures: 1,
      version: 'code',
      inputHash: 'input',
      file: 'run' + i + '.sqlite',
    },
  }));
  render(<DailyHistory history={history} open={open} retry={retry} disabled={false} />);
  expect(screen.getByText(/较上轮 \+1/)).toBeTruthy();
  fireEvent.click(screen.getAllByText('查看本次结果')[0]);
  fireEvent.click(screen.getAllByText('核对参数后重试')[0]);
  expect(open).toHaveBeenCalledWith('2');
  expect(retry).toHaveBeenCalledWith(history[1]);
});

test('archive overview keeps unknown counts and unavailable previews distinct from empty text', () => {
  setTestWorkbenchClient({ call: vi.fn(), bounds: vi.fn() });
  const daily = {
    status: 'partial',
    records: 2,
    images: 0,
    duplicates: 0,
    missing: null,
    failures: 1,
    version: 'code',
    inputHash: 'input',
    file: 'test.sqlite',
  };
  render(
    <DailyOutcome
      daily={daily}
      output={{
        preview: [
          { id: 'A', content: '' },
          { id: 'B', content: null },
        ],
      }}
    />,
  );
  expect(screen.getByText(/漏项 未核对/)).toBeTruthy();
  expect(screen.getByText('空字符串')).toBeTruthy();
  expect(screen.getByText('内容不可用')).toBeTruthy();
});
