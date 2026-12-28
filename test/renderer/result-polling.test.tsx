/** @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, render, screen } from './workbench-test-client';
import { afterEach, expect, test, vi } from 'vitest';
import { setTestWorkbenchClient, clearTestWorkbenchClient } from './workbench-test-client';
import { ResultCenter } from '@/renderer/components/result-center';

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
function snapshot(label: string, count: number) {
  return {
    execution: { status: 'running', binding: { materialRevisionId: label } },
    steps: {
      items: [
        { identity: { stepId: label + '-step', attemptId: 'step-attempt' }, state: 'running' },
      ],
    },
    datasets: {
      items: [
        {
          executionId: 'execution',
          attemptId: 'dataset-attempt',
          datasetId: label,
          status: 'unfinished',
          committedBatches: count,
          committedRecords: count,
        },
      ],
    },
  };
}
type Snapshot = ReturnType<typeof snapshot>;
afterEach(() => {
  cleanup();
  clearTestWorkbenchClient();
  vi.useRealTimers();
});

test.each(['success', 'failure'] as const)(
  'an older same-scope poll %s cannot replace a newer completed poll',
  async (outcome) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const first = deferred<Snapshot>(),
      second = deferred<Snapshot>();
    const rounds = [Promise.resolve(snapshot('initial-result', 0)), first.promise, second.promise];
    let read = 0,
      active = rounds[0];
    const call = vi.fn((method: string, body: { collection?: 'steps' | 'datasets' }) => {
      if (method === 'execution') active = rounds[read++];
      const round = active;
      if (method === 'execution') return round.then((value) => value.execution);
      if (method === 'executionItems') return round.then((value) => value[body.collection!]);
      if (method === 'executionReports') return Promise.resolve({ items: [] });
      throw new Error(method);
    });
    setTestWorkbenchClient({ call, bounds: vi.fn() });
    render(<ResultCenter projectId="project" executionId="execution" />);
    await screen.findByText('initial-result', { selector: 'code' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(read).toBe(3);
    await act(async () => {
      second.resolve(snapshot('newer-result', 2));
    });
    expect(screen.getByText('newer-result', { selector: 'code' })).toBeTruthy();
    const newerDataset = screen
      .getByText('newer-result', { selector: '.result-row strong' })
      .closest('.result-row');
    expect(newerDataset?.textContent).toContain('2 条 / 2 批');
    await act(async () => {
      if (outcome === 'success') first.resolve(snapshot('older-result', 1));
      else first.reject(new Error('Old polling failure'));
    });
    expect(screen.getByText('newer-result', { selector: 'code' })).toBeTruthy();
    expect(screen.queryByText('older-result')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  },
);

test('slow overlapping polls still publish completed progress while newer polls remain in flight', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const first = deferred<Snapshot>(),
    second = deferred<Snapshot>(),
    third = deferred<Snapshot>();
  const rounds = [
    Promise.resolve(snapshot('initial-result', 0)),
    first.promise,
    second.promise,
    third.promise,
  ];
  let read = 0,
    active = rounds[0];
  const call = vi.fn((method: string, body: { collection?: 'steps' | 'datasets' }) => {
    if (method === 'execution') active = rounds[read++];
    const round = active;
    if (method === 'execution') return round.then((value) => value.execution);
    if (method === 'executionItems') return round.then((value) => value[body.collection!]);
    if (method === 'executionReports') return Promise.resolve({ items: [] });
    throw new Error(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(<ResultCenter projectId="project" executionId="execution" />);
  await screen.findByText('initial-result', { selector: 'code' });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(6000);
  });
  expect(read).toBe(4);
  await act(async () => {
    first.resolve(snapshot('first-progress', 1));
  });
  expect(screen.getByText('first-progress', { selector: 'code' })).toBeTruthy();
  await act(async () => {
    third.resolve(snapshot('latest-progress', 3));
  });
  await act(async () => {
    second.resolve(snapshot('middle-progress', 2));
  });
  expect(screen.getByText('latest-progress', { selector: 'code' })).toBeTruthy();
  expect(screen.queryByText('middle-progress')).toBeNull();
});

test('a recovered poll clears its warning and refreshes expanded datasets', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  let round = 0;
  const call = vi.fn(async (method: string, body: { collection?: string; cursor?: string }) => {
    if (method === 'execution') {
      if (++round === 2) throw new Error('temporary failure');
      return snapshot('head', 0).execution;
    }
    if (body?.collection === 'datasets') {
      if (body.cursor) return snapshot('later-data', round).datasets;
      return { ...snapshot('initial-data', 0).datasets, nextCursor: 'more' };
    }
    return { items: [] };
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(<ResultCenter projectId="project" executionId="execution" />);
  const more = await screen.findByText('后续数据集');
  await act(async () => more.click());
  expect(screen.getByText('later-data')).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(screen.getByRole('alert').textContent).toContain('temporary failure');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('later-data').closest('.result-row')?.textContent).toContain('3 条');
});
