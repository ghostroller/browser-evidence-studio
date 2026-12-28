import React from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, CircleHelp, FileSearch } from 'lucide-react';
import type { DatasetRecord } from '@/contracts/workbench-project';
import type { ValidatedRequirement } from '@/validator/types';
import { Button } from './ui/button';
import { statusLabel } from './status-badge';

export type RecordCheck = NonNullable<ValidatedRequirement['fieldDiagnostics']>[number];

function display(value: unknown) {
  if (value === undefined) return '未取得';
  if (value === null) return '空值 (null)';
  if (value === '') return '空字符串';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

export function ResultOverview({
  overall,
  requirements,
  more,
  open,
}: {
  overall: string;
  requirements: ValidatedRequirement[];
  more: boolean;
  open?: (item: RecordCheck) => void;
}) {
  const checks = requirements.flatMap((requirement) =>
    (requirement.fieldDiagnostics ?? []).map((item) => ({ item, requirement })),
  );
  const focus =
    checks.find(({ item }) => item.verdict === overall && item.code === 'value-mismatch') ??
    checks.find(({ item }) => item.verdict === overall);
  const failure = requirements.find((item) => item.verdict === overall);
  const reason = failure?.checks?.find((check) => check.verdict === overall)?.reason;
  const detail = focus?.item;
  const name =
    focus?.requirement.materialContext?.fields.find((field) => field.id === detail?.fieldId)
      ?.name ?? detail?.fieldId;
  const outcome =
    overall === 'fail'
      ? '核验未通过'
      : overall === 'pass'
        ? '已配置检查通过'
        : overall === 'inconclusive'
          ? '证据不足'
          : '尚未确认';
  const Icon = overall === 'pass' ? CheckCircle2 : overall === 'fail' ? AlertTriangle : CircleHelp;
  const comparison = detail?.code === 'value-match' || detail?.code === 'value-mismatch';
  return (
    <section className="verdict-lead" aria-label="核验结论" data-verdict={overall}>
      <div className="verdict-title">
        <Icon size={21} aria-hidden="true" />
        <h2>{outcome}</h2>
        {detail && (
          <strong>
            {name} ·{' '}
            {detail.code === 'value-mismatch'
              ? '取值不一致'
              : detail.code === 'value-match'
                ? '取值一致'
                : detail.code === 'source-insufficient'
                  ? '本次来源不足'
                  : '检查输出映射'}
          </strong>
        )}
        {detail?.target && detail.sourceRef && open && (
          <Button onClick={() => open(detail)}>
            <FileSearch />
            查看本次原文
          </Button>
        )}
      </div>
      {detail ? (
        <>
          <div className="verdict-values">
            {comparison && (
              <>
                <div>
                  页面原文<strong>{display(detail.rawText)}</strong>
                </div>
                <ArrowRight size={16} aria-hidden="true" />
                <div>
                  按规则应得<strong>{display(detail.expected)}</strong>
                </div>
                <ArrowRight size={16} aria-hidden="true" />
              </>
            )}
            <div>
              脚本返回<strong>{display(detail.actual)}</strong>
            </div>
            {!comparison && (
              <p>
                {detail.code === 'source-insufficient'
                  ? '缺少可核对的本次来源。补齐来源后重新运行。'
                  : detail.reason}
              </p>
            )}
          </div>
          <p className="hint">
            本次记录 · {detail.identity.datasetId} ·{' '}
            {detail.entity !== undefined
              ? '标识 ' + display(detail.entity)
              : '记录索引 ' + detail.recordIndex}{' '}
            · {detail.outputPath}
            {comparison &&
              ' · ' + (detail.interpretation === 'plain-decimal-v1' ? '纯十进制' : '精确文本')}
          </p>
        </>
      ) : (
        <p>
          {overall === 'pass'
            ? '仅覆盖已配置的检查，业务范围和人工意见请查看下方需求。'
            : reason ||
              (more
                ? '当前页未列出对应诊断，请继续读取后续需求。'
                : '请核对下方的版本、数据范围与需求详情。')}
        </p>
      )}
      {(more || requirements.some((item) => item.diagnosticsTruncated)) && (
        <small>仅显示部分诊断，完整范围请核对报告和原始批次。</small>
      )}
    </section>
  );
}

export function RecordPreview({ records }: { records: DatasetRecord[] }) {
  // A row always comes from exactly one committed record. Never zip independently collected columns.
  const columns = new Set<string>();
  const rows = records.slice(0, 30).map((record) => {
    const data = record.value;
    if (data === null || typeof data !== 'object' || Array.isArray(data)) return null;
    Object.keys(data).forEach((key) => columns.add(key));
    record.missingFields?.forEach((key) => columns.add(key));
    return { data, index: record.recordIndex };
  });
  if (!columns.size || rows.some((row) => row === null)) return null;
  const keys = Array.from(columns).slice(0, 12);
  return (
    <div className="committed-preview">
      <p className="hint">
        本批预览 · 前 {rows.length} 条{columns.size > keys.length ? ' · 仅前 12 列' : ''} ·
        缺失、空字符串与 null 分开显示
      </p>
      <div className="data-table-wrap" tabIndex={0} aria-label="已提交记录预览" role="region">
        <table>
          <thead>
            <tr>
              <th scope="col">记录索引</th>
              {keys.map((key) => (
                <th key={key} scope="col">
                  {key || '空字段名'}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(
              (row, index) =>
                row && (
                  <tr key={index}>
                    <th scope="row">{row.index}</th>
                    {keys.map((key) => {
                      const present = Object.hasOwn(row.data, key);
                      const value = present ? row.data[key] : undefined;
                      const label = present ? display(value) : '缺失';
                      return (
                        <td key={key} data-absent={!present || undefined}>
                          {label.length > 120 ? label.slice(0, 120) + '…' : label}
                        </td>
                      );
                    })}
                  </tr>
                ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function StepHistory({
  steps,
}: {
  steps: {
    identity?: { stepId: string; attemptId: string; entityKey?: string };
    state: string;
    error?: { message: string };
  }[];
}) {
  const groups = new Map<string, typeof steps>();
  steps.forEach((step, i) => {
    const id = step.identity;
    const key =
      id?.attemptId && id.stepId
        ? JSON.stringify([id.attemptId, id.stepId, id.entityKey])
        : String(i);
    const group = groups.get(key) ?? [];
    group.push(step);
    groups.set(key, group);
  });
  return (
    <>
      {Array.from(groups, ([key, group]) => {
        const latest = group[group.length - 1];
        return (
          <details key={key} className="step-history">
            <summary>
              {latest.identity?.stepId || '步骤'} {latest.identity?.entityKey} ·{' '}
              {statusLabel(latest.state)}
              {group.length > 1 ? ' · ' + group.length + ' 次更新' : ''}
            </summary>
            <code>{latest.identity?.attemptId}</code>
            {group.map((step, i) => (
              <p key={i}>
                {statusLabel(step.state)}{' '}
                {step.error?.message && <span className="error-inline">{step.error.message}</span>}
              </p>
            ))}
          </details>
        );
      })}
    </>
  );
}
