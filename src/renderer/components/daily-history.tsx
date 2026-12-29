import { statusLabel } from './status-badge';
import React from 'react';
import type { WorkbenchValidationSummary } from '@/contracts/workbench-state';
import type { WorkbenchResult } from '@/contracts/workbench';
import { Button } from './ui/button';

type OutcomeProps = {
  status: string;
  daily?: WorkbenchValidationSummary['daily'];
  check?: string;
  source: string;
  review: string;
  runId: string;
};

function archiveLabel(daily: OutcomeProps['daily']) {
  if (!daily) return '无归档摘要';
  switch (daily.status) {
    case 'completed':
      return '已完成';
    case 'partial':
      return '部分异常';
    case 'interrupted':
      return '中断';
    case 'failed':
      return '失败';
    default:
      return '未知';
  }
}

export function RunOutcome({ status, daily, check, source, review, runId }: OutcomeProps) {
  return (
    <section className="run-outcome" aria-label="本次结果摘要">
      <small>
        运行 <span>{runId}</span>
      </small>
      <dl>
        <div>
          <dt>脚本执行</dt>
          <dd>{statusLabel(status)}</dd>
        </div>
        <div>
          <dt>数据归档</dt>
          <dd>
            {archiveLabel(daily)}
            {daily && ' · ' + daily.records + ' 条'}
          </dd>
        </div>
        <div>
          <dt>随跑检查</dt>
          <dd>{check ? statusLabel(check) : '无检查摘要'}</dd>
        </div>
        <div>
          <dt>来源核验</dt>
          <dd>{source}</dd>
        </div>
        <div>
          <dt>人工判定</dt>
          <dd>{review}</dd>
        </div>
      </dl>
    </section>
  );
}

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
  const debug = history
    .filter((item) => item.executionMode === 'current-page-test')
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const runs = history
    .filter((item) => item.executionMode !== 'current-page-test')
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return (
    <section id="daily-history" tabIndex={-1} aria-label="日常运行">
      <strong>日常运行 · {runs.length} 次</strong>
      <p className="hint">从新页面开始的运行记录。重试前请核对当前代码和参数，旧记录会保留。</p>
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
              {new Date(item.startedAt).toLocaleString()} · 脚本 {statusLabel(item.status)} ·
              随跑检查 {statusLabel(item.validation?.overall ?? '无检查摘要')}
            </summary>

            {d && (
              <>
                <p>
                  归档 {archiveLabel(d)} · {d.records} 条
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
      {debug.length > 0 && (
        <details>
          <summary>当前页调试 · {debug.length} 次</summary>
          {debug.slice(0, limit).map((item) => (
            <p key={item.id}>
              {new Date(item.startedAt).toLocaleString()} · {statusLabel(item.status)}
              <Button onClick={() => open(item.id)}>查看调试结果</Button>
            </p>
          ))}
          {debug.length > limit && (
            <Button onClick={() => setLimit(limit + 10)}>更多调试记录</Button>
          )}
        </details>
      )}
    </section>
  );
}

type Daily = NonNullable<WorkbenchValidationSummary['daily']>;
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function ScriptOutput({
  daily,
  report,
}: {
  daily?: Daily;
  report: NonNullable<WorkbenchResult<'validation'>['result']>;
}) {
  return (
    <>
      {daily && <DailyOutcome daily={daily} output={report.output} />}
      {report.parameters && (
        <section aria-label="运行参数">
          <h3>本次运行参数</h3>
          <p>以下为实际执行值。重试前请在执行面板核对当前输入。</p>
          <pre>{JSON.stringify(report.parameters.input, null, 2)}</pre>
          <p>使用默认值的字段 · {(report.parameters.defaulted ?? []).join('、') || '无'}</p>
        </section>
      )}
      {report.output !== undefined &&
        (daily ? (
          <details>
            <summary>脚本返回值（原始 JSON）</summary>
            <pre>{JSON.stringify(report.output, null, 2)}</pre>
          </details>
        ) : (
          <section>
            <h3>脚本返回值</h3>
            <pre>{JSON.stringify(report.output, null, 2)}</pre>
          </section>
        ))}
    </>
  );
}

export function DailyOutcome({ daily, output }: { daily: Daily; output: unknown }) {
  const preview: unknown = object(output) ? output.preview : undefined;
  const rows: unknown[] = Array.isArray(preview) ? preview.slice(0, 3) : [];
  return (
    <section className="daily-outcome" aria-label="归档概览">
      <h3>
        归档
        {archiveLabel(daily)} · {daily.records} 条记录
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
