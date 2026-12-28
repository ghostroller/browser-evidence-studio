/** @vitest-environment jsdom */
import React from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  clearTestWorkbenchClient,
  fireEvent,
  render,
  screen,
  setTestWorkbenchClient,
  waitFor,
} from './workbench-test-client';
import { ResultCenter } from '@/renderer/components/result-center';
import { RecordPreview } from '@/renderer/components/result-overview';

afterEach(() => {
  cleanup();
  clearTestWorkbenchClient();
});

test('a missing middle amount keeps its row and empty values remain distinct', () => {
  setTestWorkbenchClient({ call: vi.fn(), bounds: vi.fn() });
  render(
    <RecordPreview
      records={['13.00', undefined, '15.00', null, ''].map((amount, recordIndex) => ({
        batchId: 'batch',
        recordIndex,
        value: { id: 'order-' + recordIndex, ...(amount === undefined ? {} : { amount }) },
      }))}
    />,
  );
  const data = screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => Array.from(row.querySelectorAll('td'), (cell) => cell.textContent));
  expect(data).toEqual([
    ['order-0', '13.00'],
    ['order-1', '缺失'],
    ['order-2', '15.00'],
    ['order-3', '空值 (null)'],
    ['order-4', '空字符串'],
  ]);
});

test.each(['complete', 'partial', 'duplicate', 'paged', 'truncated', 'catalog-error', 'running'])(
  'only complete unambiguous %s data is suggested before explicit confirmation',
  async (condition) => {
    const dataset = {
      executionId: 'run',
      datasetId: 'orders',
      attemptId: 'source',
      committedRecords: 2,
      committedBatches: 1,
      status: condition === 'partial' ? 'partial' : 'complete',
    };
    const call = vi.fn(async (method: string, body: { collection?: string }) => {
      if (method === 'execution')
        return {
          status: condition === 'running' ? 'running' : 'completed',
          workflowAttemptId: 'workflow',
          datasetCatalogIssues:
            condition === 'catalog-error'
              ? [{ entry: 'broken', code: 'gap', message: 'missing' }]
              : [],
        };
      if (method === 'executionItems' && body.collection === 'datasets')
        return {
          items:
            condition === 'duplicate' ? [dataset, { ...dataset, attemptId: 'other' }] : [dataset],
          nextCursor: condition === 'paged' ? 'next' : undefined,
          outputTruncated: condition === 'truncated',
        };
      if (method === 'assessExecution') return { reportId: 'r' };
      if (method === 'executionReport') return { reportId: 'r', overall: 'inconclusive' };
      return { items: [] };
    });
    setTestWorkbenchClient({ call, bounds: vi.fn() });
    render(<ResultCenter projectId="project" executionId="run" />);
    const choices = await screen.findAllByRole('button', { name: '用于验收' });
    expect(
      choices.every(
        (node) =>
          node.getAttribute('aria-pressed') === (condition === 'complete' ? 'true' : 'false'),
      ),
    ).toBe(true);
    expect(call.mock.calls.some(([m]) => m === 'assessExecution')).toBe(false);
    const assess = screen.getByRole('button', { name: '核验所选数据' }) as HTMLButtonElement;
    expect(assess.disabled).toBe(condition !== 'complete');
    if (condition === 'complete') {
      fireEvent.click(screen.getByRole('button', { name: '核验所选数据' }));
      await screen.findByRole('heading', { name: '证据不足' });
      await waitFor(() =>
        expect(call).toHaveBeenCalledWith('assessExecution', {
          projectId: 'project',
          executionId: 'run',
          datasetIdentities: [{ executionId: 'run', datasetId: 'orders', attemptId: 'source' }],
        }),
      );
    }
  },
);
