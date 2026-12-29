import React from 'react';
import type { WorkbenchState } from '@/contracts/workbench';
import { latestDemonstration } from '@/shared/tutorial';
import { statusLabel } from './status-badge';
import { Button } from './ui/button';

type Project = WorkbenchState['projects'][number];
type Profile = WorkbenchState['profiles'][number];

export function deliveryIssue(project: Project | undefined, profile: Profile | undefined) {
  const delivery = project?.delivery;
  if (!delivery) return '';
  if (
    !profile ||
    profile.id !== delivery.profileId ||
    profile.projectId !== project.id ||
    profile.lifecycle === 'disabled'
  )
    return '请切换到交付时关联的环境，或重新绑定。';
  if ((profile.configRevision ?? 0) !== delivery.configRevision)
    return '关联环境已变化，请重新绑定或重新交付。';
  return '';
}

export function CollectionTask({
  project,
  profile,
  state,
  disabled,
  open,
  run,
  authorize,
}: {
  project: Project;
  profile?: Profile;
  state: Pick<WorkbenchState, 'runs' | 'profiles'> & Partial<WorkbenchState>;
  disabled: boolean;
  open(id: string): void;
  run?: () => void;
  authorize(): void;
}) {
  const demo = latestDemonstration(state.runs, project.id, true);
  const last = (state.validations ?? [])
    .filter((item) => item.projectId === project.id && item.executionMode !== 'current-page-test')
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  const { delivery, scriptDirectory, loginBinding } = project;
  const boundId = loginBinding?.profileId ?? delivery?.profileId;
  const bound = boundId
    ? state.profiles.find((p) => p.projectId === project.id && p.id === boundId)
    : profile;
  const previous = last && (last.directory !== scriptDirectory || last.profileId !== profile?.id);
  const pending = state.pendingDeliveries?.includes(project.id);
  const live = state.active?.projectId === project.id ? state.active : undefined;
  const recording =
    live &&
    state.runs.some(
      (r) => r.projectId === project.id && r.id === live.id && r.kind === 'demonstrate',
    );
  const issue = deliveryIssue(project, profile);
  const next = recording
    ? '完成示范后结束并封存。'
    : live && ['running', 'finalizing', 'waiting-human', 'stopping'].includes(live.execution)
      ? statusLabel(live.execution)
      : pending
        ? '等待 Agent 交付，收到后请审阅代码。'
        : !profile
          ? '添加或选择任务环境。'
          : issue ||
            (loginBinding && loginBinding.profileId !== profile.id
              ? '请选择脚本绑定的环境。'
              : !scriptDirectory
                ? demo?.status === 'sealed'
                  ? '确认需求后授权 Agent 交付脚本。'
                  : demo
                    ? '核对中断记录或重新示范。'
                    : '打开环境，登录后录制示范。'
                : last && !previous && ['failed', 'interrupted', 'cancelled'].includes(last.status)
                  ? '查看上次结果，核对原因和参数后重试。'
                  : '审阅脚本、确认环境和参数后运行。');
  return (
    <section className="collection-task" aria-label="采集任务概览">
      <h3>采集任务 · {project.name}</h3>
      <dl>
        <div>
          <dt>示范</dt>
          <dd>
            {recording ? (
              '录制中'
            ) : demo ? (
              <span title={demo.id}>
                {demo.status === 'sealed' ? '已封存' : '已中断'} ·{' '}
                {demo.createdAt ? new Date(demo.createdAt).toLocaleString() : '时间未知'}
              </span>
            ) : (
              '暂无'
            )}
          </dd>
        </div>
        <div>
          <dt>环境</dt>
          <dd>
            {bound?.name ?? (boundId ? '关联环境不可用' : '未选择')}
            {boundId ? (loginBinding ? ' · 登录核对' : ' · 已关联') : ' · 当前选择'}
          </dd>
        </div>
        <div>
          <dt>脚本</dt>
          <dd>
            {delivery ? (
              <span title={delivery.sha256}>
                {delivery.name} · {delivery.sha256.slice(0, 8)}
                {delivery.runId && delivery.runId !== demo?.id && ' · 来自较早示范'}
              </span>
            ) : scriptDirectory ? (
              '已登记本地脚本'
            ) : (
              '未登记'
            )}
          </dd>
        </div>
        <div>
          <dt>最近运行</dt>
          <dd>
            {last ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => open(last.id)}
                title={last.id}
              >
                {statusLabel(last.status)}
                {last.daily ? ' · ' + last.daily.records + ' 条' : ''}
                {previous ? ' · 其他脚本或环境' : ''} · 查看结果
              </button>
            ) : (
              '暂无'
            )}
          </dd>
        </div>
      </dl>
      <p>{next}</p>
      {!live &&
        profile &&
        (run && scriptDirectory ? (
          <Button disabled={disabled} onClick={run}>
            核对参数并运行
          </Button>
        ) : (
          <Button
            disabled={disabled || !!state.active || project.lifecycle === 'archived'}
            onClick={authorize}
          >
            {pending ? '查看交付授权' : scriptDirectory ? '授权更新脚本' : '授权交付脚本'}
          </Button>
        ))}
    </section>
  );
}
