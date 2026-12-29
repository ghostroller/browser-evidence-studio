import React from 'react';
import type { WorkbenchRunSummary } from '@/contracts/workbench-state';
import { latestDemonstration } from '@/shared/tutorial';
import { Button } from './ui/button';

export function TaskStart({
  overview,
  runs,
  projectId,
  ready,
  sessionOpen,
  recording,
  disabled,
  authorize,
  preview,
  register,
}: {
  overview?: React.ReactNode;
  runs: WorkbenchRunSummary[];
  projectId: string;
  ready: boolean;
  sessionOpen: boolean;
  recording?: string;
  disabled: boolean;
  authorize(id: string): void;
  preview(id: string): void;
  register(): void;
}) {
  const demo = projectId && !recording ? latestDemonstration(runs, projectId, true) : undefined;
  const sealed = demo?.status === 'sealed';
  return (
    <section className="task-start" aria-label="制作任务">
      {overview}
      {demo ? (
        <>
          <h2>{sealed ? '示范已封存' : '示范已中断'}</h2>
          <div className="task-source">
            <span>{demo.createdAt ? new Date(demo.createdAt).toLocaleString() : '时间未知'}</span>
            <code>{demo.id}</code>
          </div>
          {sealed ? (
            <>
              <p>请 Agent 先复述操作步骤、要提取的字段和完成条件。确认后再让它编写脚本。</p>
              <Button variant="default" disabled={disabled} onClick={() => authorize(demo.id)}>
                交给 Agent
              </Button>
              <small>
                下一步确认本次教程的只读授权。可在「任务授权」撤销，不会交出网页控制权。
              </small>
            </>
          ) : (
            <p role="status">
              本次仅供离线核对。不会改用更早的封存示范授权，请检查缺口或重新录制。
            </p>
          )}
          <Button disabled={disabled} onClick={() => preview(demo.id)}>
            导出示范教程
          </Button>
          <small>
            预览本次示范并核对讲解转写与缺失内容。导出的文件需自行保管，撤销在线授权不会收回副本。
          </small>
        </>
      ) : (
        <>
          <h2>
            {recording ||
              (!projectId
                ? '先新建或选择采集任务'
                : !ready
                  ? '为任务添加登录环境'
                  : sessionOpen
                    ? '确认登录后开始录制'
                    : '先打开环境并完成登录')}
          </h2>
          <p>
            {recording
              ? '按平时的步骤操作网页。可打开麦克风讲解要提取的值和完成条件，结束并封存后交给 Agent。'
              : '登录后再开始录制。示范一次完整操作，可边操作边讲解。请勿录入密码或验证码。'}
          </p>
          <small>需要保存页面或标记字段时，打开「更多工具」中的保存点工作区。</small>
        </>
      )}
      {!recording && projectId && (
        <div className="task-register">
          <strong>已有本地脚本</strong>
          <p>Agent 交付的脚本会自动登记。自行维护脚本时，可手动登记可信目录。</p>
          <Button disabled={disabled} onClick={register}>
            审阅并登记脚本
          </Button>
        </div>
      )}
    </section>
  );
}
