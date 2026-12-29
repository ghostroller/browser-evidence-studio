import { latestDemonstration } from '@/shared/tutorial';
import type { WorkbenchRunSummary, WorkbenchState } from '@/contracts/workbench-state';
import type { WorkbenchResult } from '@/contracts/workbench';
import { useWorkbenchClient } from '../lib/workbench-client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { NativeSelect } from './ui/native-select';
import { StatusBadge } from './status-badge';
import { TutorialIdentity } from './tutorial';

type Grant = WorkbenchResult<'taskAuthorizations'>['items'][number];
type Capability = Grant['capabilities'][number];
type FixedRevision = { revisionId: string; contentHash: string; status: string };
const choices: Array<[Capability, string]> = [
  ['materials-read', '读取任务资料'],
  ['materials-edit', '编辑任务资料'],
  ['history-read', '读取历史证据'],
  ['results-read', '读取结果'],
  ['handoff-export', '导出交接包'],
  ['page-read', '读取当前页面'],
  ['page-act', '操作当前页面'],
  ['page-create', '创建页面'],
  ['execute', '运行登记脚本'],
];
const browserCapabilities: Capability[] = ['page-read', 'page-act', 'page-create', 'execute'];
function origin(url: string): string {
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.origin : '';
  } catch {
    return '';
  }
}

type Props = {
  runs?: WorkbenchRunSummary[];
  projectId: string;
  tutorialRunId?: string;
  deliveryOnly?: boolean;
  profile?: WorkbenchState['profiles'][number];
  session?: WorkbenchState['session'];
  active?: WorkbenchState['active'];
  project?: Pick<
    WorkbenchState['projects'][number],
    'scriptDirectory' | 'revision' | 'loginBinding' | 'delivery'
  >;
  onChanged(): Promise<unknown>;
};

/** Do not carry a pending grant or an old page selection into a different handoff. */
export function TaskAuthorizations(props: Props) {
  return (
    <AuthorizationPanel
      key={JSON.stringify([props.projectId, props.tutorialRunId, props.deliveryOnly])}
      {...props}
    />
  );
}

function AuthorizationPanel({
  runs = [],
  projectId,
  tutorialRunId,
  deliveryOnly = false,
  profile,
  session,
  project,
  onChanged,
}: Props) {
  const client = useWorkbenchClient();
  const latest = latestDemonstration(runs, projectId);
  const tutorialOnly = tutorialRunId !== undefined;
  const general = !tutorialOnly && !deliveryOnly;
  const recent = latestDemonstration(runs, projectId, true);
  const deliveryRun = recent?.status === 'sealed' ? recent.id : undefined;
  const [initialScope] = useState(() =>
    JSON.stringify([project?.revision, profile?.id, profile?.configRevision, deliveryRun]),
  );
  const [initialDeliveryId] = useState(project?.delivery?.id);
  const installed =
    deliveryOnly && !!project?.delivery && initialDeliveryId !== project.delivery.id;
  const canDeliver =
    !!project &&
    !!profile &&
    profile.projectId === projectId &&
    profile.lifecycle !== 'disabled' &&
    (!project.loginBinding || project.loginBinding.profileId === profile.id) &&
    initialScope ===
      JSON.stringify([project?.revision, profile?.id, profile?.configRevision, deliveryRun]);
  // Even in the global panel, never change the object behind an open authorization button.
  const [targetId] = useState(() => tutorialRunId ?? latest?.id);
  const target = runs.find(
    (run) => run.projectId === projectId && run.kind === 'demonstrate' && run.id === targetId,
  );
  const blocked = !targetId
    ? '当前项目没有已封存的人工示范。'
    : !target
      ? '本项目中找不到这次示范。请返回工作台核对项目和录制。'
      : target.status !== 'sealed'
        ? '这次示范未完整封存，无法在线授权。请核对录制及缺口。'
        : latest?.id !== targetId
          ? '最近的已封存示范已变化。请返回工作台核对录制后重新打开授权。'
          : !Number.isFinite(Date.parse(target.createdAt ?? ''))
            ? '无法核对示范开始时间，请检查录制。'
            : '';
  const [capabilities, setCapabilities] = useState<Capability[]>([
    'materials-read',
    'history-read',
    'results-read',
  ]);
  const [executeRevision, setExecuteRevision] = useState<number>();
  const staleExecute =
    capabilities.includes('execute') && executeRevision !== (project?.revision ?? 0);
  const [minutes, setMinutes] = useState('2');
  const [operations, setOperations] = useState('20');
  const [originsText, setOriginsText] = useState('');
  const [pageIds, setPageIds] = useState<string[]>([]);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [instanceId, setInstanceId] = useState('');
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [notice, setNotice] = useState('');
  const [revisions, setRevisions] = useState<FixedRevision[]>([]);
  const [revisionCursor, setRevisionCursor] = useState<string | undefined>();
  const [revisionId, setRevisionId] = useState('');
  const request = useRef(0);
  const completed = useRef(0);
  const operation = useRef(0);
  const revisionRequest = useRef(0);
  const pages: Array<{ pageId: string; targetId: string; url: string; title?: string }> =
    session?.pages || [];
  const browser = capabilities.some((value) => browserCapabilities.includes(value));
  const lease = session?.leaseEpoch;
  const sessionId = session?.sessionId;
  const profileId = session?.profileId;
  const scopeReady =
    !!session &&
    session.projectId === projectId &&
    !!sessionId &&
    !!profileId &&
    session.controller === 'human' &&
    !session.locked &&
    Number.isSafeInteger(lease);
  const origins = originsText
    .split(/[\s,，]+/)
    .map((value) => value.trim())
    .filter(Boolean);
  const validOrigins =
    origins.length > 0 && origins.length <= 32 && origins.every((value) => origin(value) === value);
  const validPages =
    pageIds.length > 0 &&
    pageIds.length <= 32 &&
    pageIds.every((id) => pages.some((page) => page.pageId === id));
  const durationMs = Number(minutes) * 60_000,
    maxOperations = Number(operations);
  const budgetReady =
    Number.isSafeInteger(durationMs) &&
    durationMs >= 1000 &&
    durationMs <= 8 * 60 * 60 * 1000 &&
    Number.isSafeInteger(maxOperations) &&
    maxOperations >= 1 &&
    maxOperations <= 10_000;
  const canIssue =
    !!projectId &&
    capabilities.length > 0 &&
    budgetReady &&
    !staleExecute &&
    (!browser ||
      (scopeReady &&
        validOrigins &&
        validPages &&
        (!capabilities.includes('execute') || !!project?.scriptDirectory)));
  const load = useCallback(async () => {
    if (!projectId) return;
    const token = ++request.current;
    // Progress even when every poll takes longer than the interval.
    try {
      const result = await client.call('taskAuthorizations', { projectId });
      if (token <= completed.current) return;
      completed.current = token;
      setGrants(result.items.filter((grant) => grant.projectId === projectId));
      setInstanceId(result.instanceId);
      setListError('');
    } catch (failure) {
      if (token <= completed.current) return;
      completed.current = token;
      setListError('授权状态刷新失败，请稍后核对。' + String(failure));
    }
  }, [client, projectId]);
  useEffect(() => {
    setGrants([]);
    setInstanceId('');
    setPending('');
    setError('');
    setListError('');
    setNotice('');
    void load();
    const timer = setInterval(() => void load(), 2000);
    return () => {
      completed.current = request.current;
      ++operation.current;
      clearInterval(timer);
    };
  }, [load]);
  useEffect(() => {
    const token = ++revisionRequest.current;
    setRevisions([]);
    setRevisionCursor(undefined);
    setRevisionId('');
    if (!projectId || !general) return;
    void client
      .call('materialRevisions', { projectId, limit: 50, maxBytes: 24576 })
      .then((page) => {
        if (token !== revisionRequest.current) return;
        const available = (page.items || []).filter((item) => item.status === 'available');
        setRevisions(available);
        setRevisionCursor(page.nextCursor);
        setRevisionId(available[0]?.revisionId || '');
      })
      .catch((failure) => {
        if (token === revisionRequest.current) setError(`固定资料版本读取失败：${String(failure)}`);
      });
    return () => {
      ++revisionRequest.current;
    };
  }, [client, projectId, general]);
  useEffect(() => {
    const selected = pages.find((page) => page.pageId === session?.selectedPageId) || pages[0];
    if (!selected) {
      setPageIds([]);
      setOriginsText('');
      return;
    }
    setPageIds([selected.pageId]);
    setOriginsText(origin(selected.url));
  }, [
    projectId,
    sessionId,
    session?.selectedPageId,
    pages.find((page) => page.pageId === session?.selectedPageId)?.url,
  ]);
  const changeGrant = async (revoking?: Grant, tutorial = false) => {
    if (pending || !projectId) return;
    if (revoking) {
      if (revoking.projectId !== projectId || revoking.status !== 'active') return;
    } else if (deliveryOnly ? !canDeliver : tutorial ? !!blocked : tutorialOnly || !canIssue)
      return;
    const token = ++operation.current;
    setPending(revoking ? '撤销授权' : '创建授权');
    setError('');
    setNotice('');
    try {
      const result = revoking
        ? await client.call('revokeTask', { projectId, authorizationId: revoking.authorizationId })
        : await client.call(
            'authorizeTask',
            deliveryOnly
              ? {
                  projectId,
                  profileId: profile?.id,
                  configRevision: profile?.configRevision ?? 0,
                  expectedRevision: project?.revision ?? 0,
                  tutorialRunId: deliveryRun,
                  capabilities: ['script-deliver'],
                  durationMs: 600000,
                  maxOperations: 1,
                }
              : tutorial
                ? {
                    projectId,
                    tutorialRunId: targetId,
                    capabilities: ['tutorial-read'],
                    durationMs: 600000,
                    maxOperations: 2048,
                  }
                : {
                    projectId,
                    capabilities,
                    durationMs,
                    maxOperations,
                    ...(capabilities.includes('execute')
                      ? { expectedRevision: executeRevision }
                      : {}),
                    ...(browser
                      ? { sessionId, profileId, leaseEpoch: lease, pageIds, origins }
                      : {}),
                  },
          );
      if (token !== operation.current) return;
      // A pre-mutation poll must not resurrect a revoked grant. Show the receipt
      // immediately so that revocation remains available during a slow refresh.
      completed.current = request.current;
      setGrants((previous) => [
        result,
        ...previous.filter((item) => item.authorizationId !== result.authorizationId),
      ]);
      setNotice(
        revoking
          ? `已撤销 ${result.authorizationId}。`
          : deliveryOnly
            ? '一次性交付授权已创建。请 Agent 读取本机连接目录的 script-delivery.json，核对本次任务后交付。'
            : `${tutorial ? '示范 ' + targetId + ' 的只读' : ''}授权 ${result.authorizationId} 已创建。到期时间为 ${new Date(result.expiresAt).toLocaleString('zh-CN')}。`,
      );
      void load();
      void onChanged().catch((failure) => {
        if (token === operation.current) setError('工作台刷新失败。' + String(failure));
      });
    } catch (failure) {
      if (token === operation.current) setError(String(failure));
    } finally {
      if (token === operation.current) setPending('');
    }
  };
  const fixedRevision = revisions.find((item) => item.revisionId === revisionId);
  const exportHandoff = async (grant: Grant) => {
    if (pending || !fixedRevision || grant.projectId !== projectId || grant.status !== 'active')
      return;
    const token = ++operation.current;
    setPending('准备交接');
    setError('');
    setNotice('');
    try {
      const result = await client.call('exportFixedTaskHandoff', {
        projectId,
        revisionId: fixedRevision.revisionId,
        contentHash: fixedRevision.contentHash,
        authorizationId: grant.authorizationId,
      });
      if (token === operation.current)
        setNotice(
          `固定交接已保存到 ${result.taskFile}。将 task.md、manifest.json 与 access.json 交给新任务，后者只在当前实例授权有效。`,
        );
    } catch (failure) {
      if (token === operation.current) setError(String(failure));
    } finally {
      if (token === operation.current) setPending('');
    }
  };
  const moreRevisions = async () => {
    if (!revisionCursor || pending) return;
    const token = ++revisionRequest.current;
    setPending('读取更多版本');
    setError('');
    try {
      const page = await client.call('materialRevisions', {
        projectId,
        cursor: revisionCursor,
        limit: 50,
        maxBytes: 24576,
      });
      if (revisionRequest.current !== token) return;
      setRevisions((current) => [
        ...current,
        ...(page.items || []).filter((item) => item.status === 'available'),
      ]);
      setRevisionCursor(page.nextCursor);
    } catch (failure) {
      if (revisionRequest.current === token) setError(String(failure));
    } finally {
      if (revisionRequest.current === token) setPending('');
    }
  };
  const visibleGrants = deliveryOnly
    ? grants.filter((g) => g.capabilities.includes('script-deliver'))
    : tutorialOnly
      ? grants.filter((grant) => grant.capabilities.includes('tutorial-read'))
      : grants;
  return (
    <div className="overlay-body form-stack task-authorizations">
      {general && (
        <p className="hint">
          逐项授予这次任务所需能力。授权只在当前应用实例有效。页面操作会按所选页面与来源限制，撤销会中断进行中的操作。
        </p>
      )}
      {error && (
        <p role="alert" className="error-inline">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {deliveryOnly ? (
        <section className="form-stack wrap-anywhere" aria-label="脚本交付授权">
          <h3>授权 Agent 交付并登记一个脚本</h3>
          <p>
            当前任务 {projectId} · 关联环境 {profile?.name ?? '未选择'}
          </p>
          {deliveryRun && (
            <p>
              示范编号 <code>{deliveryRun}</code>
            </p>
          )}
          <p>
            限当前实例，10 分钟内一次。允许登记新的 collect.mjs
            {project?.scriptDirectory ? '，替换当前运行入口' : ''}
            。不会自动运行、读取示范或操作网页。
          </p>
          <p>
            {project?.loginBinding
              ? '新脚本将继续核对原绑定的业务入口和账号。'
              : '仅关联所选环境。需要核对账号时，请另设登录绑定。'}
            运行前请审阅代码。撤销无法撤回已登记的脚本。
          </p>
          {installed ? (
            <p role="status">当前已登记 {project?.delivery?.name}。请返回工作台核对版本和参数。</p>
          ) : canDeliver ? (
            <Button disabled={!!pending} onClick={() => void changeGrant()}>
              确认授权交付并登记
            </Button>
          ) : (
            <p role="status">任务、示范或环境已变化，请核对登录绑定和所选环境后重新打开。</p>
          )}
        </section>
      ) : (
        <section aria-label="示范只读授权" className="form-stack wrap-anywhere">
          <h3>将示范交给 Agent</h3>
          {target ? (
            <TutorialIdentity run={target} />
          ) : (
            targetId && (
              <p>
                录制 <code>{targetId}</code>
              </p>
            )
          )}
          {blocked && (
            <p role="status" className="hint">
              {blocked}
            </p>
          )}
          <p className="hint">
            仅读取这次示范的操作、讲解文字和业务样值。不提供原音或登录环境，不交出浏览器控制权。仅本实例有效，10
            分钟内最多读取 2048 次。可随时撤销，已保存的副本无法收回。
          </p>
          <Button
            variant="default"
            disabled={!projectId || !!blocked || !!pending}
            onClick={() => void changeGrant(undefined, true)}
          >
            授权 Agent 读取最近一次已封存示范
          </Button>
          <p className="hint">
            授权后，请外部 Agent 使用 browser-evidence-studio
            Skill，核对项目和录制编号，先读教程并确认需求，再生成独立 Puppeteer
            脚本。可在“连接信息”查看 Skill 注册方法。
          </p>
        </section>
      )}
      {general && (
        <>
          <div className="section-label">能力范围</div>
          <div className="task-capabilities">
            {choices.map(([value, label]) => (
              <label key={value}>
                <input
                  type="checkbox"
                  checked={capabilities.includes(value)}
                  onChange={(event) => {
                    if (value === 'execute')
                      setExecuteRevision(
                        event.target.checked ? (project?.revision ?? 0) : undefined,
                      );
                    setCapabilities((current) =>
                      event.target.checked
                        ? [...current, value]
                        : current.filter((item) => item !== value),
                    );
                  }}
                />
                {label}
              </label>
            ))}
          </div>
          <div className="material-grid">
            <label>
              有效分钟数
              <Input
                aria-label="有效分钟数"
                type="number"
                min="0.02"
                max="480"
                step="0.01"
                value={minutes}
                onChange={(event) => setMinutes(event.target.value)}
              />
            </label>
            <label>
              最多操作数
              <Input
                aria-label="最多操作数"
                type="number"
                min="1"
                max="10000"
                value={operations}
                onChange={(event) => setOperations(event.target.value)}
              />
            </label>
          </div>
          {browser && (
            <>
              <p className="hint">
                浏览器授权要求已打开的环境、人工控制和当前租约。操作/建页/执行授权发出后，主进程会把浏览器控制权交给
                Agent。
              </p>
              {!scopeReady && (
                <p role="status" className="error-inline">
                  请先打开环境并保持人工控制；当前会话、环境或租约不可用。
                </p>
              )}
              <div className="section-label">受管理页面</div>
              <div className="task-capabilities">
                {pages.map((page) => (
                  <label key={page.pageId}>
                    <input
                      type="checkbox"
                      checked={pageIds.includes(page.pageId)}
                      onChange={(event) =>
                        setPageIds((current) =>
                          event.target.checked
                            ? [...current, page.pageId]
                            : current.filter((id) => id !== page.pageId),
                        )
                      }
                    />
                    {page.title || page.url} · {page.pageId.slice(0, 12)}
                  </label>
                ))}
              </div>
              <label>
                允许的精确来源（每行一个）
                <Textarea
                  aria-label="允许的精确来源"
                  value={originsText}
                  onChange={(event) => setOriginsText(event.target.value)}
                  placeholder="https://example.com"
                />
              </label>
              {capabilities.includes('execute') && (
                <p className="hint">
                  {staleExecute && (
                    <span role="alert">任务版本已变化，请核对后重新勾选执行权限。</span>
                  )}
                  请先将脚本放入登记目录并核对代码。授权仅对当前任务版本和脚本生效，修改后请撤销旧授权并重新授权。
                  <br />
                  登记脚本目录：<code>{project?.scriptDirectory || '未登记'}</code>
                </p>
              )}
            </>
          )}
          <Button
            variant="default"
            className="primary"
            disabled={!canIssue || !!pending}
            onClick={() => void changeGrant()}
          >
            {pending || '授予这次任务'}
          </Button>
          <div className="section-label">固定版本交接</div>
          <p className="hint">
            先固定任务资料，再选择含“读取任务资料”和“导出交接包”的本实例授权。manifest
            只含固定版本身份和集合计数；全部资料按页读取。历史证据另需“读取历史证据”。交接文件不含连接
            token 或证据正文。
          </p>
          <NativeSelect
            aria-label="交接资料版本"
            value={revisionId}
            onChange={(event) => setRevisionId(event.target.value)}
          >
            <option value="">选择已发布的固定版本</option>
            {revisions.map((item) => (
              <option key={item.revisionId} value={item.revisionId}>
                {item.revisionId.slice(0, 16)} · {item.contentHash.slice(0, 12)}
              </option>
            ))}
          </NativeSelect>
          {revisionCursor && (
            <Button disabled={!!pending} onClick={() => void moreRevisions()}>
              更多固定版本
            </Button>
          )}
        </>
      )}
      <div className="section-label">
        {deliveryOnly ? '本任务的交付授权' : tutorialOnly ? '本项目的全部教程授权' : '本实例授权'} ·{' '}
        {instanceId ? instanceId.slice(0, 12) : '读取中'}
      </div>
      {listError && (
        <p role="alert" className="error-inline">
          {listError}
        </p>
      )}
      {visibleGrants.map((grant) => (
        <div className="task-grant" key={grant.authorizationId}>
          <div className="detail-title">
            <code>{grant.authorizationId}</code>
            <StatusBadge
              value={grant.status}
              text={
                grant.status === 'active' &&
                grant.remainingOperations === 0 &&
                grant.capabilities.includes('script-deliver')
                  ? '已提交'
                  : {
                      active: '有效',
                      revoked: '已撤销',
                      expired: '已过期',
                      exhausted: '次数已用完',
                    }[grant.status]
              }
            />
          </div>
          <p>
            {grant.capabilities.includes('script-deliver')
              ? '交付并登记脚本'
              : grant.capabilities.join('、')}
          </p>
          <small>
            剩余 {grant.remainingOperations} / {grant.maxOperations} 次 · 到期{' '}
            {new Date(grant.expiresAt).toLocaleString('zh-CN')}
          </small>
          {grant.sessionId && (
            <small>
              会话 {grant.sessionId.slice(0, 12)} · 环境 {grant.profileId?.slice(0, 12)} ·{' '}
              {grant.pages.length} 页 · {grant.origins.join('、')}
            </small>
          )}
          {grant.reason && <small>{grant.reason}</small>}
          {general &&
            grant.status === 'active' &&
            grant.capabilities.includes('handoff-export') &&
            grant.capabilities.includes('materials-read') && (
              <Button
                disabled={!!pending || !fixedRevision}
                onClick={() => void exportHandoff(grant)}
              >
                准备交给 Agent
              </Button>
            )}
          {grant.status === 'active' && (
            <Button disabled={!!pending} onClick={() => void changeGrant(grant)}>
              撤销此授权
            </Button>
          )}
        </div>
      ))}
      {instanceId && !listError && !visibleGrants.length && (
        <p className="muted">
          {tutorialOnly ? '本实例尚未发放本项目的教程授权。' : '当前项目没有本实例任务授权。'}
        </p>
      )}
    </div>
  );
}
