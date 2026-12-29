/** @vitest-environment jsdom */
import React from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import {
  render,
  screen,
  cleanup,
  fireEvent,
  setTestWorkbenchClient,
  act,
} from './workbench-test-client';
import { ArchiveTable } from '@/renderer/components/archive-table';
import type { ArchivePage, ArchiveRequest } from '@/contracts/archive';

afterEach(cleanup);
const run = {
  id: 'v1',
  projectId: 'project',
  profileId: 'env',
  runId: 'r',
  daily: {
    records: 21,
    images: 1,
    duplicates: 0,
    missing: null,
    failures: 0,
    status: 'completed',
    file: 'run.sqlite',
    version: 'v',
    inputHash: 'hash',
  },
};
function page(title: string): ArchivePage {
  return {
    kind: 'rows',
    checks: {
      records: 21,
      missing: null,
      duplicates: 0,
      failures: 0,
      images: 1,
      noData: 0,
      nullData: 0,
      emptyText: 0,
      missingImages: 0,
      issues: [],
    },
    total: 21,
    datasets: [{ name: '订单', count: 2 }],
    rows: [
      {
        ordinal: 0,
        id: '001',
        error: null,
        duplicate: false,
        dataset: '订单',
        image: 'digest',
        fields: [{ name: '标题', value: title }],
        more: false,
      },
    ],
  };
}

test('business table searches, filters, pages, inspects related data and opens only the selected PNG', async () => {
  const call = vi.fn(async (_method: string, body: unknown) => {
    const { action } = body as ArchiveRequest;
    if (action.kind !== 'rows') return { ...action, png: 'aabb' };
    if (action.relatedTo !== undefined) {
      return {
        ...page('关联商品'),
        selected: { ...page('已选').rows[0], content: '{}', truncated: false },
      };
    }
    return page([action.page, action.dataset, action.filter, action.search].join('/'));
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(<ArchiveTable run={run} />);
  fireEvent.click(await screen.findByText('下一页'));
  await screen.findByText('1//全部记录/');
  const checks = screen.getByLabelText('本次归档轻量检查');
  expect(checks.textContent).toContain('漏项 未核对');
  expect(checks.textContent).toContain('正式来源核验与人工判定另列');
  fireEvent.change(screen.getByLabelText('数据集'), { target: { value: 'group:订单' } });
  await screen.findByText('0/订单/全部记录/');
  fireEvent.change(screen.getByLabelText('记录筛选'), { target: { value: '有截图' } });
  await screen.findByText('0/订单/有截图/');
  fireEvent.change(screen.getByLabelText('搜索业务记录'), { target: { value: '茶' } });
  fireEvent.click(screen.getByText('搜索'));
  await screen.findByText('0/订单/有截图/茶');
  fireEvent.click(screen.getByLabelText('查看第 1 条详情'));
  await screen.findByText('关联商品');
  fireEvent.click(screen.getByText('查看截图'));
  expect((await screen.findByRole('img')).getAttribute('src')).toBe('data:image/png;base64,aabb');
  fireEvent.click(screen.getByText('返回表格'));
  await screen.findByText('0/订单/有截图/茶');
  expect(screen.queryByRole('img')).toBeNull();
});
test('issue list shows missing IDs and links row exceptions to their original ordinal', async () => {
  const data = page('列表');
  data.checks = {
    ...data.checks,
    missing: 1,
    failures: 1,
    issues: [
      { kind: '漏项', id: 'missing-id', ordinal: null, reason: '' },
      { kind: '记录异常', id: '001', ordinal: 0, reason: '页面异常' },
    ],
  };
  const call = vi
    .fn()
    .mockResolvedValueOnce(data)
    .mockResolvedValue({
      ...page('关联'),
      selected: { ...data.rows[0], content: null, truncated: false },
    });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(<ArchiveTable run={run} />);
  fireEvent.click(await screen.findByText('异常清单 · 2 项'));
  expect(screen.getByText(/missing-id/)).toBeTruthy();
  fireEvent.click(screen.getByText('查看第 1 条'));
  await screen.findByText('缺少数据');
  expect(call.mock.calls[1][1].action.relatedTo).toBe(0);
});
test('late requests cannot replace a newer query or a different validation', async () => {
  function deferred() {
    let resolve!: (page: ArchivePage) => void;
    const promise = new Promise<ArchivePage>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const first = deferred();
  const second = deferred();
  const call = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
    .mockResolvedValue(page('新结果'));
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  const view = render(<ArchiveTable run={run} />);
  fireEvent.click(screen.getByText('搜索'));
  await act(async () => first.resolve(page('旧搜索')));
  expect(screen.queryByText('旧搜索')).toBeNull();
  view.rerender(<ArchiveTable run={{ ...run, id: 'other' }} />);
  await screen.findByText('新结果');
  await act(async () => second.resolve(page('旧任务')));
  expect(screen.queryByText('旧任务')).toBeNull();
  expect(screen.getByText('新结果')).toBeTruthy();
});

test('export uses the selected format and scope with explicit cancel and failure feedback', async () => {
  const call = vi
    .fn()
    .mockResolvedValueOnce(page('ready'))
    .mockResolvedValueOnce({ kind: 'export', format: 'json', directory: null })
    .mockRejectedValueOnce(Error('写入失败'))
    .mockResolvedValueOnce({ kind: 'export', format: 'json', directory: 'BES-output' });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(<ArchiveTable run={run} />);
  await screen.findByText('ready');
  fireEvent.change(screen.getByLabelText('导出格式'), { target: { value: 'json' } });
  const save = () => fireEvent.click(screen.getByText('导出本次全部'));
  save();
  await screen.findByText('已取消导出');
  expect(call.mock.calls[1][1]).toMatchObject({
    ref: { id: 'v1', runId: 'r', projectId: 'project' },
    action: { kind: 'export', format: 'json' },
  });
  save();
  await screen.findByText(/写入失败/);
  save();
  await screen.findByText(/已导出至 BES-output/);
});
