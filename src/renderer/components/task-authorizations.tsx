import { latestDemonstration } from '@/shared/tutorial';
import type { WorkbenchRunSummary } from '@/contracts/workbench-state';
import { useWorkbenchClient } from '../lib/workbench-client';
import React, { useEffect, useRef, useState } from 'react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { NativeSelect } from './ui/native-select';
import { StatusBadge } from './status-badge';

type Capability = 'tutorial-read' | 'materials-read' | 'materials-edit' | 'history-read' | 'page-read' | 'page-act' | 'page-create' | 'execute' | 'results-read' | 'handoff-export';
type Grant = { authorizationId: string; projectId: string; capabilities: Capability[]; status: string; expiresAt: string;
  remainingOperations: number; maxOperations: number; sessionId?: string; profileId?: string; directory?: string;
  origins: string[]; pages: Array<{ pageId: string; targetId: string }>; reason?: string };
type FixedRevision = { revisionId: string; contentHash: string; status: string };
const choices: Array<[Capability, string]> = [
  ['materials-read', '读取任务资料'], ['materials-edit', '编辑任务资料'], ['history-read', '读取历史证据'],
  ['results-read', '读取结果'], ['handoff-export', '导出交接包'], ['page-read', '读取当前页面'],
  ['page-act', '操作当前页面'], ['page-create', '创建页面'], ['execute', '运行登记脚本'],
];
const browserCapabilities: Capability[] = ['page-read', 'page-act', 'page-create', 'execute'];
function origin(url: string): string { try { const parsed = new URL(url); return ['http:', 'https:'].includes(parsed.protocol) ? parsed.origin : ''; } catch { return ''; } }

/** Only the trusted renderer can issue/revoke E's instance-scoped task grants. */
export function TaskAuthorizations({ runs=[], projectId, session, active, project, onChanged }: {
  runs?:WorkbenchRunSummary[]; projectId: string; session?: any; active?: any; project?: any; onChanged(): Promise<unknown>;
}) {
  const client = useWorkbenchClient();
  const latest=latestDemonstration(runs,projectId);
  const [capabilities, setCapabilities] = useState<Capability[]>(['materials-read', 'history-read', 'results-read']);
  const [minutes, setMinutes] = useState('2');
  const [operations, setOperations] = useState('20');
  const [originsText, setOriginsText] = useState('');
  const [pageIds, setPageIds] = useState<string[]>([]);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [instanceId, setInstanceId] = useState('');
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revisions, setRevisions] = useState<FixedRevision[]>([]);
  const [revisionCursor, setRevisionCursor] = useState<string | undefined>();
  const [revisionId, setRevisionId] = useState('');
  const request = useRef(0);
  const revisionRequest = useRef(0);
  const scopeRef = useRef(projectId);
  scopeRef.current = projectId;
  const pages: Array<{ pageId: string; targetId: string; url: string; title?: string }> = session?.pages || [];
  const browser = capabilities.some(value => browserCapabilities.includes(value));
  const lease = session?.leaseEpoch;
  const sessionId = session?.sessionId;
  const profileId = session?.profileId;
  const scopeReady = !!session && session.projectId === projectId && !!sessionId && !!profileId &&
    session.controller === 'human' && !session.locked && Number.isSafeInteger(lease);
  const origins = originsText.split(/[\s,，]+/).map(value => value.trim()).filter(Boolean);
  const validOrigins = origins.length > 0 && origins.length <= 32 && origins.every(value => origin(value) === value);
  const validPages = pageIds.length > 0 && pageIds.length <= 32 && pageIds.every(id => pages.some(page => page.pageId === id));
  const durationMs = Number(minutes) * 60_000, maxOperations = Number(operations);
  const budgetReady = Number.isSafeInteger(durationMs) && durationMs >= 1000 && durationMs <= 8 * 60 * 60 * 1000 &&
    Number.isSafeInteger(maxOperations) && maxOperations >= 1 && maxOperations <= 10_000;
  const canIssue = !!projectId && capabilities.length > 0 && budgetReady && (!browser || scopeReady && validOrigins && validPages && (!capabilities.includes('execute') || !!project?.scriptDirectory));
  const load = async () => {
    const token = ++request.current, scope = projectId;
    if (!scope) { setGrants([]); return; }
    try { const result = await client.call('taskAuthorizations', { projectId: scope });
      if (token === request.current && scopeRef.current === scope) { setGrants(result.items || []); setInstanceId(result.instanceId || ''); } }
    catch (failure) { if (token === request.current && scopeRef.current === scope) setError(String(failure)); }
  };
  useEffect(() => {
    ++request.current; setGrants([]); setInstanceId(''); setPending(''); setError(''); setNotice('');
    void load(); const timer = setInterval(() => void load(), 2000);
    return () => { ++request.current; clearInterval(timer); };
  }, [projectId]);
  useEffect(() => {
    const token = ++revisionRequest.current;
    setRevisions([]); setRevisionCursor(undefined); setRevisionId('');
    if (!projectId) return;
    void client.call('materialRevisions', { projectId, limit: 50, maxBytes: 24576 }).then(page => {
      if (token !== revisionRequest.current) return;
      const available = (page.items || []).filter((item) => item.status === 'available');
      setRevisions(available); setRevisionCursor(page.nextCursor);
      setRevisionId(available[0]?.revisionId || '');
    }).catch(failure => { if (token === revisionRequest.current) setError(`固定资料版本读取失败：${String(failure)}`); });
    return () => { ++revisionRequest.current; };
  }, [projectId]);
  useEffect(() => {
    const selected = pages.find(page => page.pageId === session?.selectedPageId) || pages[0];
    if (!selected) { setPageIds([]); setOriginsText(''); return; }
    setPageIds([selected.pageId]); setOriginsText(origin(selected.url));
  }, [projectId, sessionId, session?.selectedPageId, pages.find(page => page.pageId === session?.selectedPageId)?.url]);
  const issue = async (tutorial=false) => {
    if ((tutorial ? !projectId : !canIssue) || pending) return;
    const scope = projectId, token = request.current;
    setPending('创建授权'); setError(''); setNotice('');
    try { const result: Grant = await client.call('authorizeTask', {
      ...(tutorial ? {tutorialRunId:latest?.id}:{}),
      projectId: scope, capabilities: tutorial ? ['tutorial-read'] : capabilities, durationMs: tutorial ? 600000 : durationMs, maxOperations: tutorial ? 2048 : maxOperations,
      ...(!tutorial && browser ? { sessionId, profileId, leaseEpoch: lease, pageIds, origins } : {}),
    });
      if (scopeRef.current !== scope) return;
      setNotice(`授权 ${result.authorizationId} 已创建。有效至 ${new Date(result.expiresAt).toLocaleString('zh-CN')}。`);
      await load(); await onChanged();
    } catch (failure) { if (scopeRef.current === scope && token <= request.current) setError(String(failure)); }
    finally { if (scopeRef.current === scope) setPending(''); }
  };
  const revoke = async (grant: Grant) => {
    const scope = projectId;
    if (pending || grant.projectId !== scope || grant.status !== 'active') return;
    setPending('撤销授权'); setError('');
    try { await client.call('revokeTask', { projectId: scope, authorizationId: grant.authorizationId });
      if (scopeRef.current !== scope) return;
      setNotice(`已撤销 ${grant.authorizationId}。`); await load(); await onChanged();
    } catch (failure) { if (scopeRef.current === scope) setError(String(failure)); }
    finally { if (scopeRef.current === scope) setPending(''); }
  };
  const fixedRevision = revisions.find(item => item.revisionId === revisionId);
  const exportHandoff = async (grant: Grant) => {
    if (pending || !fixedRevision || grant.projectId !== projectId || grant.status !== 'active') return;
    const scope = projectId;
    setPending('准备交接'); setError(''); setNotice('');
    try {
      const result = await client.call('exportFixedTaskHandoff', {
        projectId: scope, revisionId: fixedRevision.revisionId,
        contentHash: fixedRevision.contentHash, authorizationId: grant.authorizationId,
      });
      if (scopeRef.current === scope) setNotice(`固定交接已保存：${result.taskFile}。将 task.md、manifest.json 与 access.json 交给新任务；后者只在当前实例授权有效。`);
    } catch (failure) { if (scopeRef.current === scope) setError(String(failure)); }
    finally { if (scopeRef.current === scope) setPending(''); }
  };
  const moreRevisions = async () => {
    if (!revisionCursor || pending) return;
    const scope = projectId, token = revisionRequest.current;
    setPending('读取更多版本'); setError('');
    try {
      const page = await client.call('materialRevisions', { projectId: scope, cursor: revisionCursor, limit: 50, maxBytes: 24576 });
      if (scopeRef.current !== scope || revisionRequest.current !== token) return;
      setRevisions(current => [...current, ...(page.items || []).filter((item) => item.status === 'available')]);
      setRevisionCursor(page.nextCursor);
    } catch (failure) { if (scopeRef.current === scope && revisionRequest.current === token) setError(String(failure)); }
    finally { if (scopeRef.current === scope && revisionRequest.current === token) setPending(''); }
  };
  return <div className="overlay-body form-stack task-authorizations">
    <p className="hint">逐项授予这次任务所需能力；授权只在当前应用实例有效。页面操作会按所选页面与来源限制，撤销会中断进行中的操作。</p>
    {error && <p role="alert" className="error-inline">{error}</p>}{notice && <p role="status" className="notice">{notice}</p>}
    <p className="hint">{latest?.createdAt?('最近的已封存示范 · '+new Date(latest.createdAt).toLocaleString('zh-CN')):'当前项目没有已封存的人工示范'}</p>
    <Button variant="default" disabled={!projectId||!latest||!!pending} onClick={()=>void issue(true)}>授权 Agent 读取最近一次已封存示范</Button>
    <p className="hint">读取教程不会交出浏览器控制权。请让 Agent 先读教程，再确认未明确的需求。仅限本项目授权时最近封存的一次人工示范，含讲解文字和订单样值，不含原音。10 分钟内最多 2048 次读取，可随时撤销。无需发布资料版本。</p>
    <div className="section-label">能力范围</div><div className="task-capabilities">{choices.map(([value, label]) => <label key={value}><input type="checkbox" checked={capabilities.includes(value)}
      onChange={event => setCapabilities(current => event.target.checked ? [...current, value] : current.filter(item => item !== value))} />{label}</label>)}</div>
    <div className="material-grid"><label>有效分钟数<Input aria-label="有效分钟数" type="number" min="0.02" max="480" step="0.01" value={minutes} onChange={event => setMinutes(event.target.value)} /></label>
      <label>最多操作数<Input aria-label="最多操作数" type="number" min="1" max="10000" value={operations} onChange={event => setOperations(event.target.value)} /></label></div>
    {browser && <><p className="hint">浏览器授权要求已打开的环境、人工控制和当前租约。操作/建页/执行授权发出后，主进程会把浏览器控制权交给 Agent。</p>
      {!scopeReady && <p role="status" className="error-inline">请先打开环境并保持人工控制；当前会话、环境或租约不可用。</p>}
      <div className="section-label">受管理页面</div><div className="task-capabilities">{pages.map(page => <label key={page.pageId}><input type="checkbox" checked={pageIds.includes(page.pageId)}
        onChange={event => setPageIds(current => event.target.checked ? [...current, page.pageId] : current.filter(id => id !== page.pageId))} />{page.title || page.url} · {page.pageId.slice(0, 12)}</label>)}</div>
      <label>允许的精确来源（每行一个）<Textarea aria-label="允许的精确来源" value={originsText} onChange={event => setOriginsText(event.target.value)} placeholder="https://example.com" /></label>
      {capabilities.includes('execute') && <p className="hint">登记脚本目录：<code>{project?.scriptDirectory || '未登记'}</code></p>}
    </>}
    <Button variant="default" className="primary" disabled={!canIssue || !!pending} onClick={() => void issue()}>{pending || '授予这次任务'}</Button>
    <div className="section-label">固定版本交接</div>
    <p className="hint">先固定任务资料，再选择含“读取任务资料”和“导出交接包”的本实例授权。manifest 只含固定版本身份和集合计数；全部资料按页读取。历史证据另需“读取历史证据”。交接文件不含连接 token 或证据正文。</p>
    <NativeSelect aria-label="交接资料版本" value={revisionId} onChange={event => setRevisionId(event.target.value)}>
      <option value="">选择已发布的固定版本</option>
      {revisions.map(item => <option key={item.revisionId} value={item.revisionId}>{item.revisionId.slice(0, 16)} · {item.contentHash.slice(0, 12)}</option>)}
    </NativeSelect>
    {revisionCursor && <Button disabled={!!pending} onClick={() => void moreRevisions()}>更多固定版本</Button>}
    <div className="section-label">本实例授权 · {instanceId ? instanceId.slice(0, 12) : '读取中'}</div>
    {grants.map(grant => <div className="task-grant" key={grant.authorizationId}><div className="detail-title"><code>{grant.authorizationId}</code><StatusBadge value={grant.status} /></div>
      <p>{grant.capabilities.join('、')}</p><small>剩余 {grant.remainingOperations} / {grant.maxOperations} 次 · 到期 {new Date(grant.expiresAt).toLocaleString('zh-CN')}</small>
      {grant.sessionId && <small>会话 {grant.sessionId.slice(0, 12)} · 环境 {grant.profileId?.slice(0, 12)} · {grant.pages.length} 页 · {grant.origins.join('、')}</small>}
      {grant.reason && <small>{grant.reason}</small>}{grant.status === 'active' && grant.capabilities.includes('handoff-export') && grant.capabilities.includes('materials-read') && <Button disabled={!!pending || !fixedRevision} onClick={() => void exportHandoff(grant)}>准备交给 Agent</Button>}{grant.status === 'active' && <Button disabled={!!pending} onClick={() => void revoke(grant)}>撤销此授权</Button>}</div>)}
    {!grants.length && <p className="muted">当前项目没有本实例任务授权。</p>}
  </div>;
}
