import { statusLabel } from './status-badge';
import React from 'react';
import type { WorkbenchValidationSummary } from '@/contracts/workbench-state';
import { Button } from './ui/button';

export function DailyHistory({
  history,
  disabled,
  open,
  retry,
}: {
  history: WorkbenchValidationSummary[];
  disabled: boolean;
  open: (id: string) => void;
  retry: (item: WorkbenchValidationSummary) => void;
}) {
  const [limit, setLimit] = React.useState(5);
  const runs = history
    .filter((item) => item.executionMode !== 'current-page-test')
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return (
    <section id="daily-history" tabIndex={-1} aria-label="日常运行">
      <strong>日常运行 · {runs.length} 次</strong>
      <p className="hint">
        选好项目和登录环境，核对已登记脚本与参数，选择从起点验证后运行。重试会创建新记录。
      </p>
      {!runs.length && <p>当前项目还没有从起点运行的记录。</p>}
      {runs.slice(0, limit).map((item, index) => {
        const d = item.daily;
        const previous = runs[index + 1];
        const compare =
          d &&
          previous?.daily &&
          previous.profileId === item.profileId &&
          previous.directory === item.directory
            ? d.records - previous.daily.records
            : undefined;
        return (
          <details key={item.id} open={index === 0}>
            <summary>
              {new Date(item.startedAt).toLocaleString()} · 脚本 {statusLabel(item.status)} · 验收{' '}
              {statusLabel(item.validation?.overall ?? '未执行')}
            </summary>

            {d && (
              <>
                <p>
                  归档{' '}
                  {d.status === 'partial'
                    ? '部分异常'
                    : d.status === 'failed'
                      ? '失败'
                      : d.status === 'interrupted'
                        ? '中断'
                        : '已完成'}{' '}
                  · {d.records} 条
                  {compare !== undefined && '（较上轮 ' + (compare > 0 ? '+' : '') + compare + '）'}{' '}
                  · 截图关联 {d.images}
                </p>
                <p>
                  重复 {d.duplicates} · 漏项 {d.missing ?? '未核对'} · 异常 {d.failures}
                </p>
                <p>
                  代码 {d.version.slice(0, 12)} · 输入 {d.inputHash.slice(0, 12)}
                </p>
                <code>daily-results/{d.file}</code>
              </>
            )}
            {item.error && <p className="error-inline">{item.error}</p>}
            <p>
              {item.directory} · 环境 {item.profileId} · 运行 {item.id}
            </p>
            <Button onClick={() => open(item.id)}>查看本次结果</Button>
            <Button disabled={disabled} onClick={() => retry(item)}>
              核对参数后重试
            </Button>
          </details>
        );
      })}
      {runs.length > limit && <Button onClick={() => setLimit(limit + 10)}>更多运行</Button>}
    </section>
  );
}

type Daily = NonNullable<WorkbenchValidationSummary['daily']>;
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function DailyOutcome({ daily, output }: { daily: Daily; output: unknown }) {
  const preview: unknown = object(output) ? output.preview : undefined;
  const rows: unknown[] = Array.isArray(preview) ? preview.slice(0, 3) : [];
  return (
    <section className="daily-outcome" aria-label="归档概览">
      <h3>
        归档
        {daily.status === 'completed'
          ? '已完成'
          : daily.status === 'partial'
            ? '部分异常'
            : daily.status === 'interrupted'
              ? '中断'
              : '失败'}{' '}
        · {daily.records} 条记录
      </h3>
      <p>
        截图关联 {daily.images} · 重复 {daily.duplicates} · 漏项 {daily.missing ?? '未核对'} · 异常{' '}
        {daily.failures}
      </p>
      {rows.length ? (
        <table>
          <caption>记录预览（最多三条，内容可能截断）</caption>
          <thead>
            <tr>
              <th>记录标识</th>
              <th>内容</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td>{object(row) && typeof row.id === 'string' ? row.id : '标识不可用'}</td>
                <td>
                  {object(row) && typeof row.content === 'string'
                    ? row.content === ''
                      ? '空字符串'
                      : row.content
                    : '内容不可用'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>{daily.records ? '没有可用的记录预览' : '本次未归档记录'}</p>
      )}
      <code>daily-results/{daily.file}</code>
    </section>
  );
}
