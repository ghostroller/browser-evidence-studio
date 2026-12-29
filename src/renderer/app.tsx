import { CollectionTask,RestoreScript,deliveryIssue } from './components/collection-task';
import { TaskStart } from './components/task-start';
import { DailyHistory } from './components/daily-history';
import {LoginPanel} from './components/login-binding';
import { Microphone, Tutorial } from './components/tutorial';
import { createPortal } from 'react-dom';
import { profileCanOpen, profileProviderLabel } from '@/contracts/host-capabilities';
import { HostCapabilitiesSummary } from './components/host-capabilities';
import type { BrowserWorkbenchPairingBridge } from '@/contracts/browser-workbench';
import { BrowserWorkbench } from './components/browser-workbench';
import { MaterialWorkbench, ResultCenter } from './components/deferred-tools';
import { BrowserWorkbenchClient } from './lib/browser-workbench-client';
import { BrowserPairingButton, BrowserPairingPanel } from './components/browser-pairing';
import { WorkbenchShell, WorkbenchHeader } from './components/workbench-shell';
import {inputObject} from '@/shared/input-json';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Moon, Sun, PanelLeft, Plus, Settings, X } from 'lucide-react';
import { IconButton } from './components/ui/icon-button';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { NativeSelect } from './components/ui/native-select';
import { Tabs, TabsList, TabsTrigger } from './components/ui/tabs';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from './components/ui/dialog';
import { Separator } from './components/ui/separator';
import { Alert, AlertDescription } from './components/ui/alert';
import { SplitPane } from './components/split-pane';
import { StatusBadge as Badge, statusLabel as label } from './components/status-badge';
import { usePreferences } from './components/theme-provider';
import { BrowserPresentation } from './lib/browser-presentation';
import { JsonView, RunRecoveryView, InterruptedValidationView, ArtifactView, ValidationView } from './components/evidence-view';
import { ManagedBrowserToolbar } from './components/managed-browser-toolbar';
import { WorkspaceManagementPanel } from './components/workspace-management';
import { RecordingArchive } from './components/recording-archive';
import { DeliveryReview } from './components/delivery-review';
import { WorkflowInputs } from './components/workflow-inputs';
import type { ResultSourceLocation } from './components/result-center';
import { TaskAuthorizations } from './components/task-authorizations';
import { sameReplayPosition, type HistoricalElementRef, type ReplayPosition, type ReplayState } from '@/contracts/recording';
import type { SelectionRequest, SelectionReceipt } from './selection-session';

import { useWorkbenchClient } from './lib/workbench-client';
import type { WorkbenchFeedbackCall, WorkbenchInput, WorkbenchMethod, WorkbenchResult, WorkbenchState } from '@/contracts/workbench';
import type { ArtifactReadOptions, Checkpoint, EvidenceEvent, QueryPage } from '@/evidence/contracts';
const ReplayWorkspace = React.lazy(async () => ({ default: (await import('./components/replay-workspace')).ReplayWorkspace }));

const EMPTY_ITEMS: never[] = [];
const items = <T,>(value: T[] | { items?: T[] } | null | undefined): T[] => Array.isArray(value) ? value : value?.items || EMPTY_ITEMS;
// Evidence queries retain a generic envelope; each call below fixes its record kind.
const evidenceItems = <T,>(value: { items?: unknown[] } | null | undefined): T[] => items(value) as T[];
type InitialState = Pick<WorkbenchState, 'projects' | 'profiles' | 'runs'> & Partial<WorkbenchState>;
type HistoryState = Partial<Omit<WorkbenchResult<'history'>, 'events' | 'checkpoints'>> & { events?: QueryPage | null; checkpoints?: Partial<QueryPage>; error?: string };
type ValidationState = Partial<WorkbenchResult<'validation'>> & WorkbenchResult<'validate'>;
type RevisionPage = Partial<WorkbenchResult<'materialRevisions'>>;
const artifactMetadata = (value: unknown): Array<{ id: string; kind?: string }> => Array.isArray(value)
  ? value.filter((entry): entry is { id: string; kind?: string } => !!entry && typeof entry === 'object' && typeof entry.id === 'string' && (entry.kind === undefined || typeof entry.kind === 'string')) : [];
const metadataStatus = (value: unknown): string => typeof value === 'string' ? value : 'unknown';
const short = (value: unknown, length = 90) => { const text = typeof value === 'string' ? value : JSON.stringify(value); return text?.length > length ? text.slice(0, length) + '…' : text ?? '—'; };
const time = (value: string | undefined) => value ? new Date(value).toLocaleTimeString('zh-CN', { hour12: false }) : '—';

interface LiveSelectionView {
  pageId: string; generation: number; frameId?: string;
  element?: { tag?: string; role?: string; name?: string; text?: string; selectors?: string[] };
  sampleError?: { message?: string };
}
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const optionalText = (value: unknown) => value === undefined || typeof value === 'string';
function liveSelectionView(value: unknown): LiveSelectionView | null {
  if (!record(value) || typeof value.pageId !== 'string' || !Number.isSafeInteger(value.generation) || !optionalText(value.frameId)) return null;
  const element = value.element;
  if (element !== undefined && (!record(element) || !['tag', 'role', 'name', 'text'].every(key => optionalText(element[key])) ||
    element.selectors !== undefined && (!Array.isArray(element.selectors) || !element.selectors.every(selector => typeof selector === 'string')))) return null;
  if (value.sampleError !== undefined && (!record(value.sampleError) || !optionalText(value.sampleError.message))) return null;
  return value as unknown as LiveSelectionView;
}

// Acquisition can block the editor. Its cancellation must stay outside the inert
// selection panel and must not take ownership of another command's busy state.
function CheckpointProgress({ runId, task, refresh }: {
  runId: string;
  task: NonNullable<NonNullable<WorkbenchState['active']>['checkpoint']>;
  refresh(): Promise<unknown>;
}) {
  const client = useWorkbenchClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const cancel = async () => {
    setPending(true);
    setError('');
    try {
      await client.call('cancelCheckpoint', { runId, operationId: task.id });
      await refresh();
    } catch (failure) {
      setError(String(failure));
      setPending(false);
    }
  };
  return <div className="checkpoint-progress" role="status">
    <span>{task.phase === 'saving' ? '正在保存原件' : pending ? '正在取消采集' : '正在采集保存点，取消后保留已取得的原件'}</span>
    <Button disabled={pending || task.phase === 'saving'} onClick={() => void cancel()}>取消采集</Button>
    {error && <span role="alert" title={error}>{error}</span>}
  </div>;
}

export function App(props: { host?: 'electron'; pairing?: BrowserWorkbenchPairingBridge } | { host: 'browser'; client: BrowserWorkbenchClient } = {}) {
  return props.host === 'browser' ? <BrowserWorkbench client={props.client} /> : <ElectronWorkbench pairing={props.pairing} />;
}
function ElectronWorkbench({ pairing }: { pairing?: BrowserWorkbenchPairingBridge }) {
  const client = useWorkbenchClient();
  const stateRequest=useRef(0);
  const completedStateRequest=useRef(0);
  const stateContext=useRef(0);
  const stateMounted=useRef(false);
  const stateClient=useRef(client);
  stateClient.current=client;
  const initialProjectSelected=useRef(false);
  const managementOperations=useRef(new Map<string,string>());
  const recordingExit = useRef<(() => boolean) | null>(null);
  const managementExit = useRef<((leave: () => void) => void) | null>(null);
  const materialTransition=useRef<(()=>Promise<boolean>)|null>(null);
  const [state, setState] = useState<InitialState>({ projects: [], profiles: [], runs: [] });
  const [projectId, setProjectId] = useState('');
  const [profileId, setProfileId] = useState('');
  const [url, setUrl] = useState('about:blank');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [stopping, setStopping] = useState(false);
  const [executionMode, setExecutionMode] = useState<'current-page-test' | 'from-start-validation'>('from-start-validation');
  const [panel, setPanel] = useState('materials');
  const [materialBusy, setMaterialBusy] = useState(false);
  const [toolsProject, setToolsProject] = useState('');
  const [editorRequested, setEditorRequested] = useState(false);
  const [deliveryOnly,setDeliveryOnly]=useState(false);
  const [tutorialRunId, setTutorialRunId] = useState<string>();
  const toolsOpen = !!projectId && toolsProject === projectId;
  const editorMounted = toolsOpen && editorRequested;
  const revisionRequest = useRef(0);
  const currentProject = useRef('');
  const scriptPath = useRef<HTMLInputElement>(null);
  const [managementIntent, setManagementIntent] = useState<'project' | 'profile' | undefined>();
  const [overlay, setOverlay] = useState<string | null>(null);
  const [recoveryRunId, setRecoveryRunId] = useState('');
  const recoveryTarget = useRef<{ projectId: string; runId: string } | null>(null);
  const [history, setHistory] = useState<HistoryState | null>(null);
  const [historyRunId, setHistoryRunId] = useState('');
  const [artifact, setArtifact] = useState<WorkbenchResult<'artifact'> | null>(null);
  const [replayRecordingId, setReplayRecordingId] = useState('');
  const [marking, setMarking]=useState(false);
  const [resultSource, setResultSource] = useState<ResultSourceLocation | null>(null);
  const [requestedReplayPosition, setRequestedReplayPosition] = useState<ReplayPosition | null>(null);
  const [replayPosition, setReplayPosition] = useState<ReplayPosition | null>(null);
  const [replayState, setReplayState] = useState<ReplayState | null>(null);
  const [historicalTarget, setHistoricalTarget] = useState<SelectionReceipt | null>(null);
  const [selectionSession, setSelectionSession] = useState<{request:SelectionRequest;replayId?:string;generation?:number}|null>(null);
  const [selectingHistory, setSelectingHistory] = useState(false);
  const [scriptDirectory, setScriptDirectory] = useState('');
  const [scriptFingerprint,setScriptFingerprint]=useState<string>();
  const [review,setReview]=useState<{projectId:string;directory:string;fingerprint:string;source:string}>();
  const reviewTrigger=useRef<HTMLButtonElement|null>(null);
  const inputProtocol=useRef<number|undefined>(undefined);
  const previousInputs=useRef<string>('');
  const acceptInputs=useCallback((identity:string,fingerprint?:string,protocol?:number)=>{
    inputProtocol.current=protocol;
    if(identity&&previousInputs.current&&previousInputs.current!==identity)setInputJson('{}');
    if(identity)previousInputs.current=identity;
    setScriptFingerprint(fingerprint);
  },[]);
  const [inputJson, setInputJson] = useState('{}');
  const [validation, setValidation] = useState<ValidationState | null>(null);
  const [fixedExecutionId, setFixedExecutionId] = useState('');
  // A source visit must release the modal so Electron can show the native replay.
  // Retain this report's subtree only for the duration of the round trip.
  const [reportBody] = useState(()=>document.createElement('div'));
  const reportScroll=useRef(0);
  const reportFocus=useRef<HTMLElement|null>(null);
  const attachReport=useCallback((slot:HTMLDivElement|null)=>{
    if(slot) {
      slot.appendChild(reportBody);
      slot.scrollTop=reportScroll.current;
    } else {
      reportBody.remove();
    }
  },[reportBody]);
  const [revisionPage, setRevisionPage] = useState<RevisionPage>({ items: [] });
  const [materialRevisionId, setMaterialRevisionId] = useState('');
  const [historyTab, setHistoryTab] = useState('checkpoints');
  const [selectedCheckpoint, setSelectedCheckpoint] = useState<Checkpoint | null>(null);
  const [rangeStart, setRangeStart] = useState('');
  const [rangeEnd, setRangeEnd] = useState('');
  const browserBox = useRef<HTMLDivElement>(null);
  const addressInput = useRef<HTMLInputElement>(null);
  const historySelection = useRef(0);
  const selectedHistoryRun = useRef('');
  const artifactRequest = useRef(0);
  const eventRequest = useRef(0);
  const eventRange = useRef({ start: '', end: '' });
  const { preferences, revision, setTheme, resetLayout, clearError: clearPreferenceError, error: preferenceError } = usePreferences();
  const active = state.active;
  const handoff = active?.handoff;
  const liveSession = state.session || active;
  const projects = items(state.projects).filter((item)=>item.lifecycle!=='archived'||item.id===projectId);
  const profiles = items(state.profiles).filter((profile) => (!projectId || profile.projectId === projectId)&&(profile.lifecycle!=='disabled'||profile.id===profileId));
  const runs = items(state.runs).filter((run) => !projectId || run.projectId === projectId);
  const recoveryRuns = items(state.runs).filter((run) => run.status === 'unreadable' && !run.projectId);
  const project = projects.find((entry) => entry.id === projectId);
  const checkpoints = evidenceItems<Checkpoint>(history?.checkpoints);
  const tutorialRun = runs.find(run => run.id === historyRunId && run.kind === 'demonstrate' && ['sealed','interrupted'].includes(run.status));
  const activeRunId = active?.projectId === projectId ? active.id : '';
  const workspaceRunId = activeRunId || (runs.some(run => run.id === historyRunId) ? historyRunId : '');
  const pages = items(liveSession?.pages);
  const selectedPage = pages.find((page) => page.pageId === liveSession?.selectedPageId) || pages[0];
  const inspectPage = pages.find((page) => page.pageId === liveSession?.selectedPageId);
  const canInspectLivePage = !!active && !!inspectPage && active.controller === 'human' && !active.locked && !busy && !['running', 'finalizing', 'stopping'].includes(active.execution);
  const selectionView = liveSelectionView(active?.selection);
  const liveSelection = inspectPage?.inspecting && selectionView?.pageId === inspectPage.pageId && selectionView.generation === inspectPage.generation ? selectionView : null;
  const activeValidation = items(state.validations).find((record) => record.projectId === projectId && record.runId === active?.id);
  const selectedMaterialRevision = items(revisionPage).filter(entry => entry.status === 'available').find(entry => entry.revisionId === materialRevisionId);
  const validationProjectId = active?.projectId || projectId;
  const validationProfileId = active?.profileId || profileId;
  const selectedProfile = profiles.find((profile) => profile.id === profileId);
  const compatibleProfile = profileCanOpen(selectedProfile, client.host.provider) && project?.lifecycle !== 'archived';
  const environmentMismatch = !!liveSession && (liveSession.projectId !== projectId || liveSession.profileId !== profileId);
  const displayedProfile = items(state.profiles).find(profile => profile.id === (liveSession?.profileId ?? profileId));
  const deliveryProblem=deliveryIssue(project,selectedProfile);
  const validationDisabledReason = environmentMismatch?'所选项目或环境与当前打开的环境不同，请选回当前环境或先关闭浏览器会话。': !validationProjectId || !validationProfileId
    ? '先选择项目和命名登录环境。'
    : ['running', 'waiting-human', 'finalizing', 'stopping'].includes(active?.execution ?? '')
      ? '请等待当前执行、人工交接或报告保存结束；需要中止时使用“停止并接管”。'
      : !active && !compatibleProfile ? '请选择当前宿主支持且未停用的登录环境。'
      : project?.loginBinding && project.loginBinding.profileId!==validationProfileId ? '请切换到脚本绑定的登录环境。'
      : project?.loginBinding && active && items(state.runs).find(r=>r.id===active.id)?.kind==='demonstrate' ? '请先结束人工示范再运行绑定脚本。'
      : project?.loginBinding && executionMode==='current-page-test' ? '绑定任务需要从起点验证（新页面）。'
      : materialRevisionId && !selectedMaterialRevision ? '所选固定资料版本未在当前列表，请刷新版本后再运行。'
      : !project?.scriptDirectory ? '先授权 Agent 交付脚本，或登记已有本地脚本。'
      : deliveryProblem ? deliveryProblem
      : !scriptFingerprint ? '请刷新并确认脚本参数。'
      : scriptDirectory.trim()!==(project?.scriptDirectory||'') ? '请先登记修改后的脚本目录，避免运行旧代码。'
      : executionMode==='current-page-test' && !inspectPage ? '当前页面试跑需要先打开目标页。'
      : busy ? '请等待当前操作完成。' : '';
  const refresh = useCallback(async (context = stateContext.current) => {
    const ownsClient = () => stateMounted.current && stateClient.current === client && context === stateContext.current;
    if (!ownsClient()) return null;
    const request = ++stateRequest.current;
    const current = () => ownsClient() && request > completedStateRequest.current;
    try {
      const next = await client.call('state');
      // A pending newer read must not starve completed progress. Once a newer
      // success or failure has completed, older responses cannot replace it.
      if (!current()) return null;
      completedStateRequest.current = request;
      if (!initialProjectSelected.current) {
        initialProjectSelected.current = true;
        setProjectId(items(next.projects).find(item => item.lifecycle !== 'archived')?.id || '');
      }
      setState(next);
      return next;
    } catch (failure) {
      if (!current()) return null;
      completedStateRequest.current = request;
      throw failure;
    }
  }, [client]);
  const call = useCallback(async <M extends WorkbenchMethod,>(method: M, body: WorkbenchInput<M> = {} as WorkbenchInput<M>, success = '') => {
    const context=stateContext.current;
    const current=()=>stateMounted.current&&stateClient.current===client&&context===stateContext.current;
    const requireCurrent=()=>{if(!current())throw new Error('工作台连接已切换，此操作回执已失效。');};
    requireCurrent();setBusy(method); setError('');
    const key=['createProject','createProfile','updateProject','restoreScript'].includes(method)&&!('operationId' in body && body.operationId)?JSON.stringify([method,body]):undefined;
    if(key&&!managementOperations.current.has(key))managementOperations.current.set(key,crypto.randomUUID());
    try { const result = await client.call(method, key?{...body,operationId:managementOperations.current.get(key)}:body);requireCurrent();if (success) setNotice(success);await refresh(context);requireCurrent();if(key)managementOperations.current.delete(key);return result; }
    catch (failure) { if(current())setError(failure instanceof Error ? failure.message : String(failure));throw failure; }
    finally { if(current())setBusy(''); }
  }, [client, refresh]) as WorkbenchFeedbackCall;
  const stopExecution = async () => {
    setStopping(true); setError('');
    try {
      await client.call('stopRunner', { runId: active?.id, sessionId:liveSession?.sessionId, validationId: state.validationStarting?.validationId });
      setNotice('自动化已停止；确认静默后可人工接管。'); await refresh();
    } catch (failure) { setError(String(failure)); }
    finally { setStopping(false); }
  };
  const perform = (action: () => Promise<unknown>) => { const context=stateContext.current;void action().catch(failure => {if(stateMounted.current&&stateClient.current===client&&stateContext.current===context)setError(failure instanceof Error ? failure.message : String(failure));}); };
  useEffect(()=>{stateMounted.current=true;setBusy('');setError('');setNotice('');let queued:ReturnType<typeof setTimeout>|undefined;const update=()=>{if(queued)return;queued=setTimeout(()=>{queued=undefined;void refresh().catch(failure=>setError(String(failure)));},30);};const unsubscribe=client.onChanged(update);void refresh().catch(failure=>setError(String(failure)));const timer=setInterval(update,2000);return()=>{unsubscribe?.();clearInterval(timer);clearTimeout(queued);stateMounted.current=false;++stateContext.current;};},[refresh]);
  React.useLayoutEffect(() => {
    setScriptDirectory(project?.scriptDirectory || '');
    setScriptFingerprint(undefined);
    inputProtocol.current=undefined;
  }, [project?.id, project?.scriptDirectory]);
  useEffect(() => {
    if (profiles.some(entry=>entry.id===profileId))return;
    const preferred=project?.loginBinding?.profileId??project?.delivery?.profileId;
    const available=profiles.filter(entry=>profileCanOpen(entry,client.host.provider));
    setProfileId((available.find(entry=>entry.id===preferred)??available[0])?.id||'');
  }, [profiles,profileId,project,client]);
  useEffect(() => { if (selectedPage?.url && document.activeElement !== addressInput.current) setUrl(selectedPage.url); }, [selectedPage?.url]);
  React.useLayoutEffect(() => {
    currentProject.current=projectId;
    ++historySelection.current; ++artifactRequest.current; ++eventRequest.current;
    selectedHistoryRun.current = '';
    setHistory(null); setHistoryRunId(''); setValidation(null); setTutorialRunId(undefined);
    setResultSource(null); setFixedExecutionId(''); reportFocus.current=null; reportScroll.current=0;
    setMaterialRevisionId(''); setRevisionPage({items:[]}); setExecutionMode('from-start-validation');
    setToolsProject(''); setEditorRequested(false); setMaterialBusy(false);
    const demonstrating = runs.some(run=>run.id===active?.id && run.kind==='demonstrate');
    setPanel(project?.scriptDirectory && !demonstrating ? 'validation' : 'materials');
  }, [projectId]);
  useEffect(() => {
    if (!toolsOpen || panel !== 'validation' || !projectId) return;
    const token = ++revisionRequest.current;
    void client.call('materialRevisions', { projectId, limit: 50, maxBytes: 24576 }).then(page => {
      if (token===revisionRequest.current) setRevisionPage(page);
    }).catch(failure => { if (token===revisionRequest.current) setError('资料版本读取失败：'+String(failure)); });
    return () => { ++revisionRequest.current; };
  }, [panel, projectId, toolsOpen, client]);
  useEffect(() => { if (!active && state.fixtureUrl && url === 'about:blank') { setUrl(state.fixtureUrl); setInputJson(JSON.stringify({ baseUrl: state.fixtureUrl }, null, 2)); } }, [state.fixtureUrl, active, url]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 6500); return () => clearTimeout(timer); }, [notice]);
  // Sealing is also possible from the archive and outside the top bar. Keep
  // the last active identity without polling its evidence or changing a dialog.
  useEffect(() => {
    if (activeRunId && !selectedHistoryRun.current) setHistoryRunId(activeRunId);
  }, [activeRunId, overlay]);
  const beginEvidenceSelection = (runId: string) => {
    selectedHistoryRun.current = runId;
    ++artifactRequest.current; ++eventRequest.current;
    eventRange.current = { start: '', end: '' }; setRangeStart(''); setRangeEnd('');
    setArtifact(null); setSelectedCheckpoint(null);
    const selection = ++historySelection.current, context = stateContext.current;
    return () => stateMounted.current && stateClient.current === client && context === stateContext.current && selection === historySelection.current;
  };
  // Project changes clear the previous evidence selection. Select the restored
  // recording afterwards so the existing reader validates it in its own project.
  React.useLayoutEffect(() => {
    const target = recoveryTarget.current;
    recoveryTarget.current = null;
    if (!target || target.projectId !== projectId || target.runId !== recoveryRunId || overlay !== 'recovery') return;
    beginEvidenceSelection(target.runId);
    setHistoryRunId(target.runId);
    setHistoryTab('checkpoints');
    setOverlay('evidence');
  }, [projectId]);
  const readHistory = useCallback(async (runId: string) => {
    const data = await client.call('history', { runId });
    if (data.summary?.run && (data.summary.run.id !== runId ||
        (data.summary.run.projectId && data.summary.run.projectId !== projectId))) {
      throw new Error('原件与当前录制或项目不匹配，请重新选择。');
    }
    return data;
  }, [client, projectId]);
  const openHistory = async (runId: string, tab: 'checkpoints' | 'tutorial' = 'checkpoints') => {
    const current = beginEvidenceSelection(runId);
    try {
      // Tutorial export is scoped to a demonstration and has its own reader.
      const data = tab === 'tutorial' ? null : await readHistory(runId);
      if (!current()) return;
      setHistory(data); setHistoryRunId(runId); setHistoryTab(tab); setOverlay('evidence');
    } catch (failure) {
      if (!current()) return;
      selectedHistoryRun.current = '';
      throw failure;
    }
  };
  const needsHistory = overlay === 'evidence' && !history && historyTab !== 'tutorial' &&
    (historyTab !== 'validation' || (validation?.runId === historyRunId &&
      (!validation.result || !!validation.result.validation?.requirements?.length)));
  useEffect(() => {
    if (!needsHistory || !historyRunId || selectedHistoryRun.current !== historyRunId) return;
    // The same run can have several reports. A failed report selection leaves
    // the previous report's request valid until the visible report changes.
    let reading = true;
    const current = () => reading && stateClient.current === client && selectedHistoryRun.current === historyRunId;
    void readHistory(historyRunId).then(data => {
      if (current()) setHistory(data);
    }).catch(failure => {
      if (current()) setHistory({ error: String(failure) });
    });
    return () => { reading = false; };
  }, [client, readHistory, needsHistory, historyRunId, validation]);
  const openArtifact = async (id: string, options: ArtifactReadOptions = {}) => {
    const runId = historyRunId || active?.id;
    if (!runId) throw new Error('先选择原件所属录制。');
    const selection = historySelection.current;
    const request = ++artifactRequest.current;
    const result = await call('artifact', { runId, id, ...options });
    if (request === artifactRequest.current && selection === historySelection.current && selectedHistoryRun.current === runId) setArtifact(result);
  };
  const openValidation = async (id: string) => {
    const indexed = items(state.validations).find((record) => record.id === id && record.projectId === projectId);
    if (!indexed) throw new Error('当前项目没有这条运行记录，请刷新后重试。');
    if (indexed?.executionBinding || indexed?.executionId) { openFixedResults(indexed.executionId || id); return; }
    const current = beginEvidenceSelection(indexed.runId);
    try {
      const record = await call('validation', { id });
      if (!current()) return;
      if (record.projectId !== projectId || record.id !== id || record.runId !== indexed.runId) throw new Error('运行身份不一致，未显示其他记录。');
      setValidation(record); setHistory(null); setHistoryRunId(record.runId); setHistoryTab('validation'); setOverlay('evidence');
    } catch (failure) {
      if (!current()) return;
      if (overlay !== 'evidence') selectedHistoryRun.current = '';
      throw failure;
    }
  };
  const invalidateEvidenceSelection = () => {
    ++historySelection.current; ++artifactRequest.current; ++eventRequest.current;
    selectedHistoryRun.current = '';
  };
  const closeOverlay = () => {
    if (overlay === 'review') setReview(undefined);
    if (overlay === 'management' && managementExit.current) { managementExit.current(() => { setOverlay(null); setArtifact(null); }); return; }
    if (overlay === 'recovery') recoveryTarget.current = null;
    if (overlay === 'evidence' || overlay === 'recovery') invalidateEvidenceSelection();
    setOverlay(null); setArtifact(null);
  };
  const openRecovery = (runId: string) => {
    invalidateEvidenceSelection();
    recoveryTarget.current = null;
    setRecoveryRunId(runId);
    setOverlay('recovery');
  };
  const openRecoveredEvidence = async () => {
    const run = items(state.runs).find(item => item.id === recoveryRunId);
    const owner = run?.projectId;
    if (!owner || run.status === 'unreadable' || !items(state.projects).some(item => item.id === owner)) {
      throw new Error('尚未确认恢复后录制的所属项目，请刷新后重试。');
    }
    if (owner === projectId) return openHistory(run.id);
    const selection = ++historySelection.current, context = stateContext.current;
    const canLeave = !materialBusy && (!materialTransition.current || await materialTransition.current());
    if (!stateMounted.current || stateClient.current !== client || context !== stateContext.current ||
        selection !== historySelection.current || currentProject.current !== projectId) return;
    if (!canLeave) throw new Error('当前工作区仍在处理资料或有未保存输入，请先返回工作台处理后再切换项目。');
    closeReplayWorkspace();
    recoveryTarget.current = { projectId: owner, runId: run.id };
    setProjectId(owner);
  };
  const openFixedResults = (executionId: string) => {
    ++historySelection.current; ++artifactRequest.current; ++eventRequest.current;
    selectedHistoryRun.current = '';
    setResultSource(null); reportScroll.current=0; reportFocus.current=null;
    setFixedExecutionId(executionId); setOverlay('results');
  };
  const prepareRetry = (record: Pick<ValidationState, 'projectId' | 'profileId'>) => {
    if (active) return;
    if (record.projectId && projects.some(project => project.id === record.projectId)) setProjectId(record.projectId);
    if (record.profileId && items(state.profiles).some(profile => profile.id === record.profileId && profile.projectId === record.projectId)) setProfileId(record.profileId);
    setExecutionMode('from-start-validation');
    closeOverlay(); setPanel('validation'); requestAnimationFrame(()=>document.querySelector('.workspace-panel[data-daily], .implementation-content')?.scrollTo?.(0,0)); setNotice('已打开执行面板。核对登录环境、脚本和输入后新建验收运行；旧控制权与执行栈不恢复。');
  };
  const queryEvents = async (cursor?: string) => {
    const request = ++eventRequest.current;
    const { start, end } = eventRange.current;
    const from = checkpoints.find((entry) => entry.id === start);
    const to = checkpoints.find((entry) => entry.id === end);
    const runId = historyRunId;
    const selection = historySelection.current;
    const page = await call('events', { runId, fromSequence: from?.sequence, toSequence: to?.sequence, cursor, limit: 50, maxBytes: 16000 });
    if (request === eventRequest.current && selection === historySelection.current && selectedHistoryRun.current === runId && eventRange.current.start === start && eventRange.current.end === end) setHistory((current) => ({ ...current, events: page }));
  };
  const changeEventRange = (which: 'start' | 'end', value: string) => {
    eventRange.current = { ...eventRange.current, [which]: value };
    ++eventRequest.current; ++artifactRequest.current;
    setHistory((current) => current ? { ...current, events: null } : current);
    setArtifact(null);
    if (which === 'start') setRangeStart(value); else setRangeEnd(value);
  };
  const synthetic = async () => { const result = await call('syntheticSite'); const address = result.url || state.fixtureUrl; if (!address) throw new Error('合成站点地址尚未准备。'); setUrl(address); setInputJson(JSON.stringify({ baseUrl: address }, null, 2)); if (liveSession) await call('navigate', { url: address }); };
  const openReplayPosition = useCallback((position: ReplayPosition) => {
    setResultSource(null);
    setReplayRecordingId(position.recordingId); setRequestedReplayPosition(position); setReplayPosition(position);
  }, []);
  const closeReplayWorkspace = useCallback(() => {
    setResultSource(null);
    setSelectingHistory(false); setSelectionSession(null);setReplayRecordingId(''); setRequestedReplayPosition(null); setReplayPosition(null); setReplayState(null); setHistoricalTarget(null);
  }, []);
  const receiveReplayPosition = useCallback((position: ReplayPosition, state?: ReplayState) => {
    setReplayPosition(position); setReplayState(state || null); setHistoricalTarget(null);
  }, []);
  const receiveHistoricalTarget = useCallback((target: HistoricalElementRef,replayId:string,generation:number) => {
    if(!selectionSession || selectionSession.replayId!==replayId || selectionSession.generation!==generation ||
      selectionSession.request.projectId!==projectId || !sameReplayPosition(target.position,selectionSession.request.anchor))return;
    setHistoricalTarget({request:selectionSession.request,target,replayId,generation});setSelectionSession(null);setSelectingHistory(false);setPanel('materials');
  }, [selectionSession,projectId]);
  const cancelHistoricalSelection = useCallback(() => {setSelectionSession(null);setSelectingHistory(false);}, []);
  const beginHistoricalSelection = useCallback((request:SelectionRequest) => {
    if(request.projectId!==projectId || !request.checkpointId){setError('选择目标与当前资料项目不一致。');return;}
    setHistoricalTarget(null);setSelectionSession({request});setSelectingHistory(true);openReplayPosition(request.anchor);
    setNotice(request.purpose==='annotation'?'正在暂停并定位卡片历史页，以选择注释对象。':'正在暂停并定位卡片历史页，以绑定字段元素。');
  }, [projectId,openReplayPosition]);
  const selectionReady=useCallback((replayId:string,generation:number)=>{
    setSelectionSession(current=>current?{...current,replayId,generation}:current);
  },[]);
  const navigateTask = (next: string, advanced: boolean, focusPath = false) => perform(async () => {
    if (materialBusy || (toolsOpen && materialTransition.current && !await materialTransition.current())) return;
    if (currentProject.current !== projectId) return;
    setToolsProject(advanced ? projectId : '');
    setEditorRequested(advanced && (next !== 'validation' || editorMounted));
    if (!advanced) {
      // The editor can unmount in the batch that releases its last write lock.
      setMaterialBusy(false);
      setExecutionMode('from-start-validation');
    }
    setPanel(next);
    requestAnimationFrame(()=>{
      document.querySelector('.workspace-panel[data-daily], .inspector .panel-content')?.scrollTo?.(0,0);
      if (focusPath && scriptPath.current) {const section=scriptPath.current.closest('details');if(section)section.open=true;scriptPath.current.focus();}
    });
  });
  const openRecordingReplay = async (recordingId: string) => {
    setResultSource(null);
    setReplayRecordingId(recordingId);
    setRequestedReplayPosition(null);
    setReplayPosition(null);
    setReplayState(null);
  };
  const overview=project&&!toolsOpen&&<CollectionTask state={state} project={project} profile={selectedProfile} disabled={!!busy||materialBusy||!!state.validationStarting}
    open={id=>perform(()=>openValidation(id))} run={panel==='materials'?()=>navigateTask('validation',false):undefined}
    authorize={()=>{setDeliveryOnly(true);setTutorialRunId(undefined);setOverlay('tasks');}}/>;
  return <BrowserPresentation browserBox={browserBox} revision={revision} overlay={overlay} onError={setError}><WorkbenchShell>
    <WorkbenchHeader><Button disabled={stopping||!liveSession&&!state.validationStarting} onClick={()=>void stopExecution()}>全局停止自动化</Button>
      <Button variant="ghost" size="icon" aria-label="恢复默认布局" title="恢复默认布局" onClick={() => perform(resetLayout)}><PanelLeft /></Button>
      <Button variant="ghost" size="icon" aria-label={preferences.theme === 'light' ? '切换为暗色主题' : '切换为亮色主题'} title={preferences.theme === 'light' ? '切换为暗色主题' : '切换为亮色主题'} onClick={() => perform(() => setTheme(preferences.theme === 'light' ? 'dark' : 'light'))}>{preferences.theme === 'light' ? <Moon /> : <Sun />}</Button>
      <Button onClick={()=>{setManagementIntent(undefined);setOverlay('management');}}>项目与环境管理</Button><Separator orientation="vertical" className="topbar-separator" /><Button variant="ghost" disabled={!projectId} onClick={() => {setDeliveryOnly(false);setTutorialRunId(undefined);setOverlay('tasks');}}>任务授权</Button><Button variant="ghost" onClick={() => setOverlay('setup')}><Settings />连接信息</Button>
      <BrowserPairingButton bridge={pairing} disabled={!projectId} onOpen={() => setOverlay('pairing')} />
    </WorkbenchHeader>
    <main className="workspace">{liveSession&&liveSession.projectId!==projectId&&<p role="status">正在浏览其他项目；实时浏览器仍属于 {projects.find(p=>p.id===liveSession.projectId)?.name}，不能向当前项目记录此现场。</p>}<SplitPane key={revision} name="workspace" label="调整工作台与浏览器宽度" initial={30} minFirst="320px" minSecond="400px" first={<aside className="workspace-panel" data-daily={panel==='validation'&&!toolsOpen||undefined} inert={selectingHistory || !!inspectPage?.inspecting} data-selection-locked={selectingHistory || !!inspectPage?.inspecting || undefined} data-selection-label={selectingHistory?'正在历史页选择元素 · 按 Esc 取消':marking?'正在实时页标记字段 · 点击目标值，按 Esc 取消':'正在实时页选择元素 · 按 Esc 取消'}>
      <div className="project-controls"><div className="selector-row"><span className="context-label" title="每个项目对应一个采集任务">任务</span><NativeSelect aria-label="项目" title={project?.objective || project?.name} value={projectId} onChange={event => {const id=event.target.value;perform(async()=>{if(!projectId||!materialTransition.current||await materialTransition.current())setProjectId(id);});}}>{!projectId&&<option value="">选择项目</option>}{projects.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</NativeSelect><Button size="icon" aria-label="新建项目" title="新建采集任务（项目）" onClick={() => {setManagementIntent('project');setOverlay('management');}}><Plus /></Button></div>
      <div className="selector-row"><span className="context-label">环境</span><NativeSelect aria-label="登录环境" value={profileId} onChange={event => setProfileId(event.target.value)}>{profiles.length ? profiles.map((profile) => <option key={profile.id} value={profile.id} disabled={!profileCanOpen(profile, client.host.provider)}>{profile.name} · {profileProviderLabel(profile)}{profile.lifecycle === 'disabled' ? ' · 已停用' : ''}</option>) : <option value="">选择登录环境</option>}</NativeSelect><Button size="icon" aria-label="添加环境" title="添加环境" disabled={!projectId||project?.lifecycle==='archived'} onClick={() => {setManagementIntent('profile');setOverlay('management');}}><Plus /></Button></div>
      <div className="session-controls"><div className="environment-controls">{!liveSession?<Button disabled={!compatibleProfile||!!busy} onClick={()=>perform(()=>call('openEnvironment',{projectId,profileId},'环境已打开，尚未录制。'))}>打开环境</Button>:<><Button disabled={!!busy||environmentMismatch||liveSession.locked||liveSession.controller!=='human'} onClick={()=>perform(()=>call('checkEnvironment',{},'已执行只读检查；结果以当前页面为准。'))}>检查登录状态</Button><Button disabled={!!busy||environmentMismatch} onClick={()=>perform(()=>call('saveProfile',{},'已保留持久状态；保存不代表登录仍有效。'))}>保存登录状态</Button></>}<small>{environmentMismatch&&('当前打开：'+(displayedProfile?.name||liveSession?.profileId)+' · ')}{({verified:'登录已验证',expired:'登录检查未通过',unknown:'登录未验证'} as Record<string,string>)[displayedProfile?.loginStatus||'unknown']}</small></div>{(!!active || panel==='materials' || toolsOpen) && <div className="run-controls"><Microphone runId={active?.controller==='human'&&active.capture!=='paused'&&!active.locked&&runs.some(r=>r.id===active.id&&r.kind==='demonstrate')?active.id:undefined}/>{active ? <><Badge value={active.capture} /><Button disabled={!!busy} onClick={() => perform(async () => { const stopped = await call('seal'); setNotice(stopped.status === 'sealed' ? '录制已封存，实时页面保留。' : '录制已停止，附件完整性检查失败。已保存资料仅供开发，详见事件记录。'); })}>结束并封存</Button></> : <Button variant="default" className="primary" disabled={!projectId || !compatibleProfile || !!busy || environmentMismatch} onClick={() => perform(() => call('startRun', { projectId, profileId, url, kind: 'demonstrate' }, '录制已启动。'))}>开始录制</Button>}</div>}</div></div>
      <div className="task-nav" role="group" aria-label="任务入口">
        <Button aria-pressed={!toolsOpen && panel==='materials'} disabled={materialBusy} onClick={()=>navigateTask('materials',false)}>制作新任务</Button>
        <Button aria-pressed={!toolsOpen && panel==='validation'} disabled={materialBusy} onClick={()=>navigateTask('validation',false)}>运行已有任务</Button>
        <Button variant="ghost" aria-expanded={toolsOpen} title="保存点、存档、映射、固定资料与调试" disabled={!projectId || materialBusy} onClick={()=>navigateTask(panel==='archives'?'materials':panel,!toolsOpen)}>更多工具</Button>
      </div>
      {recoveryRuns.length > 0 && <details className="recovery-notice orphan-recordings">
        <summary>有 {recoveryRuns.length} 条录制无法识别所属项目</summary>
        <p>请按录制编号检查写入状态。检查不会恢复浏览器控制权。</p>
        {recoveryRuns.map(run=><Button className="recovery-run wrap-anywhere" key={run.id} data-run-id={run.id} onClick={()=>openRecovery(run.id)}>检查录制 {run.id}</Button>)}
      </details>}
      {items(state.validationRecovery?.diagnostics).length > 0 && <details className="recovery-notice"><summary>验收存档恢复提示（{items(state.validationRecovery?.diagnostics).length}）</summary><p>已保留可读取的记录。以下问题不表示执行成功，也不会恢复自动化控制。</p>{items(state.validationRecovery?.diagnostics).slice(0, 20).map((entry, index: number) => <p key={index}><code>{entry.runId || entry.validationId || '验收目录'}</code> · {entry.message || entry.code}</p>)}</details>}
      {handoff?.status === 'waiting' && <div className="handoff-banner"><div><strong>等待你完成页面操作</strong><p>{handoff.instructions || '完成页面要求后，明确交还控制。'}</p><small>等待与超时不表示成功；交还后会验证实际页面状态。</small></div><Button variant="default" className="primary" disabled={!!busy || active?.locked} onClick={() => perform(() => call('releaseHuman', { handoffId: handoff.handoffId }, '已提交交还请求；按真实完成条件判断。'))}>交还控制</Button></div>}
      {handoff?.status === 'needs-attention' && <div className="banner error"><strong>人工协助未完成</strong><span>超时、取消或连接结束后，没有推断操作成功。当前材料仍保留，请停止后重新开始明确的尝试。</span></div>}

      <Tabs value={panel} onValueChange={value => { if (value !== panel) navigateTask(value,true); }} className="inspector">{toolsOpen && <TabsList className="panel-tabs">{[['materials','保存点工作区'],['archives','存档'],['validation','实现与结果']].map(([key,name]) => <TabsTrigger disabled={materialBusy} key={key} value={key} className={panel === key ? 'selected' : ''}>{name}</TabsTrigger>)}</TabsList>}{materialBusy&&!marking&&<p className="panel-busy" role="status">正在处理资料，请稍候…</p>}<div className={"panel-content"+(panel==="validation"?" implementation-content":"")} role="tabpanel">
      {!toolsOpen && panel==='materials' && <TaskStart overview={overview} runs={runs} projectId={projectId} ready={compatibleProfile} sessionOpen={!!liveSession && !environmentMismatch}
        recording={active ? active.projectId!==projectId ? '其他项目正在使用实时页面' : active.capture==='paused'?'录制已暂停':active.controller==='human'?'正在录制操作':'自动化正在执行' : undefined}
        disabled={!!busy || materialBusy} authorize={id=>{setDeliveryOnly(false);setTutorialRunId(id);setOverlay('tasks');}}
        preview={id=>perform(()=>openHistory(id,'tutorial'))}
        register={()=>navigateTask('validation',false,true)}/>}
      {toolsOpen && !editorMounted && panel==='validation' && <div className="material-panel">
        <Button onClick={()=>setEditorRequested(true)}>打开实现映射</Button>
        <p className="hint">需要核对字段与输出的对应关系时，再打开资料工作副本。</p>
      </div>}
      {editorMounted && <div className="material-panel"><MaterialWorkbench onBusyChange={setMaterialBusy} onMarking={setMarking} captureDisabled={!!busy} recordingGuardRef={recordingExit} transitionRef={materialTransition} onEditWorkspace={()=>setPanel('materials')} onStartRecording={async()=>{if(!liveSession||liveSession.projectId!==projectId)throw new Error('先打开当前项目的登录环境。');if(!window.confirm('开始录制并创建保存点？登录过程不会补录。'))throw new Error('已取消开始录制');await call('startRun',{projectId,profileId:liveSession.profileId});}} view={panel==='archives'?'archives':panel==='validation'?'implementation':'checkpoints'} recordingArchive={<RecordingArchive exitGuardRef={recordingExit} projectId={projectId} runs={runs} onReplay={openRecordingReplay} onDiagnostic={openHistory} onRecovery={openRecovery}/>} projectId={projectId} recordingId={workspaceRunId} position={replayPosition} selectedTarget={historicalTarget} onOpenReplay={openReplayPosition} onSelectTarget={beginHistoricalSelection} live={canInspectLivePage&&active?.projectId===projectId&&active?.capture==='recording'&&active.execution!=='waiting-human'} quickMark={toolsOpen && !replayRecordingId && !inspectPage?.inspecting && !overlay} liveScope={inspectPage && active ? {pageId:inspectPage.pageId,generation:inspectPage.generation,leaseEpoch:active.leaseEpoch} : undefined} liveSelection={active?.selection} onLiveSelect={async selectionId=>{closeReplayWorkspace();await call('inspect',{enabled:true,selectionId});}} onCancelLive={async()=>{await call('inspect',{enabled:false});}} onPublished={id=>{setMaterialRevisionId(id);void refresh().catch(failure=>setError(String(failure)));}} /></div>}
      {panel === 'validation' && <div className="implementation-details">{overview}<Button variant="ghost" onClick={()=>document.getElementById("daily-history")?.focus()}>查看日常运行与重试</Button><div className="form-stack">
        <div className="panel-heading"><h2>运行脚本与查看历史</h2></div>
        {project&&<RestoreScript key={JSON.stringify([project.id,project.revision])} project={project} profiles={profiles} disabled={!!busy||!!state.validationStarting} active={!!active}
          restore={previousId=>perform(async()=>{
            await call('restoreScript',{projectId,expectedRevision:project.revision??0,previousId},'已恢复上一版脚本。请核对代码、环境与参数后重新运行。');
            if(currentProject.current===projectId)setExecutionMode('from-start-validation');
          })}/>}
        <details className="local-script" key={String(toolsOpen)} open={toolsOpen}><summary>手动登记本地脚本</summary><div className="form-stack"><p className="hint">仅用于自行维护的脚本。请先检查访问的网站和写入位置。登记不会自动执行。</p>
        <Label>脚本目录<Input ref={scriptPath} value={scriptDirectory} onChange={event => setScriptDirectory(event.target.value)} placeholder="含 collect.mjs 或 workflow.json 的绝对目录" /></Label><Button className="full" disabled={!projectId || !scriptDirectory.trim() || !!busy} onClick={() => perform(() => call('updateProject', { projectId, scriptDirectory, expectedRevision:project?.revision??0 }, '已登记此项目的脚本目录，仅运行你信任的本地脚本。'))}>登记脚本目录</Button></div></details>
        {activeValidation?.loginNotice&&<p role="alert" className="error-inline">{activeValidation.loginNotice}</p>}
        {project?.scriptDirectory&&<LoginPanel key={JSON.stringify([project.id,project.revision,profileId])} project={project} profile={selectedProfile} profiles={profiles} disabled={!!busy||!!active||!compatibleProfile} save={loginBinding=>perform(()=>call('updateProject',{projectId,expectedRevision:project.revision??0,loginBinding},loginBinding?'已绑定登录环境。':'已解除登录绑定。'))}/>}
        {(toolsOpen || !!materialRevisionId) && <>
        {toolsOpen && <Label>运行方式<NativeSelect aria-label="运行方式" value={executionMode} onChange={event => setExecutionMode(event.target.value as typeof executionMode)}><option value="from-start-validation">从起点验证（新页面）</option><option value="current-page-test">当前页面试跑（保留现场）</option></NativeSelect></Label>}
        <Label>固定任务资料<NativeSelect aria-label="固定任务资料版本" value={materialRevisionId} onChange={event => setMaterialRevisionId(event.target.value)}><option value="">开发试跑（无固定资料）</option>{items(revisionPage).filter((entry) => entry.status === 'available').map((entry) => <option key={entry.revisionId} value={entry.revisionId}>{entry.displayNumber ? 'V'+entry.displayNumber+' · ' : ''}{entry.name || entry.revisionId.slice(0,16)} · {entry.contentHash.slice(0,8)}</option>)}</NativeSelect></Label>{revisionPage.nextCursor && <Button onClick={() => perform(async () => { const token=++revisionRequest.current; const page = await client.call('materialRevisions', { projectId, cursor: revisionPage.nextCursor, limit: 50, maxBytes: 24576 }); if(token===revisionRequest.current && currentProject.current===projectId)setRevisionPage((current) => ({ ...page, items: [...items(current), ...items(page)] })); })}>更多资料版本</Button>}
        </>}
        {project?.scriptDirectory && <WorkflowInputs key={JSON.stringify([projectId,project.scriptDirectory])} ready={acceptInputs}
          review={(source,trigger)=>{
            if(!scriptFingerprint || !project.scriptDirectory || !project.delivery)return;
            reviewTrigger.current=trigger;
            setReview({projectId,directory:project.scriptDirectory,fingerprint:scriptFingerprint,source});
            setOverlay('review');
          }} projectId={projectId} directory={project?.scriptDirectory} value={inputJson} onChange={setInputJson}/>}
        <div className="trial-summary">
          <strong>{executionMode==='current-page-test'?'在当前页面运行':'从新页面开始'}</strong>
          <span>{executionMode==='current-page-test'?inspectPage?.url||'尚未打开页面':(project?.loginBinding?.entry??url)}</span>
          <span>{selectedMaterialRevision?'执行完成后，确认本次数据再核验。':'未绑定固定资料，可查看随跑检查和日常归档。'}</span>
          {active?.capture==='recording'&&<span>继续运行将封存当前录制。</span>}
        </div>
        <Button variant="default" className="primary full" disabled={!!validationDisabledReason} title={validationDisabledReason || undefined} onClick={() => perform(async () => { const input = inputProtocol.current?inputObject(inputJson):JSON.parse(inputJson); const result = await call('validate', { scriptFingerprint, projectId: validationProjectId, profileId: validationProfileId, input, executionMode, startUrl: executionMode==='from-start-validation'?(project?.loginBinding?.entry??url):undefined, pageId: selectedPage?.pageId, generation: selectedPage?.generation, ...(selectedMaterialRevision ? { materialRevisionId: selectedMaterialRevision.revisionId, materialContentHash: selectedMaterialRevision.contentHash } : {}) }, '已提交受控执行，执行结果与验收分开记录。'); if (currentProject.current!==projectId) return; setValidation(result); if (selectedMaterialRevision) openFixedResults(result.executionId || result.id); })}>运行脚本</Button>
{validationDisabledReason && <p className="hint">{validationDisabledReason}</p>}</div><div className="form-stack"><div className="execution-actions"><Badge value={state.validationStarting?'starting':active?.execution || 'ready'} /><Button disabled={stopping || (!active && !state.validationStarting)} className="danger-quiet" onClick={() => perform(stopExecution)}>停止并接管</Button></div>{activeValidation && <div className="validation-result"><div className="section-label">本次执行</div><div className="execution-actions"><Badge value={activeValidation.status} /><span>随跑检查</span><Badge value={activeValidation.validation?.overall || 'not-run'} /></div><Button className="full" onClick={() => perform(() => openValidation(activeValidation.id))}>查看需求、数据与验收</Button></div>}<DailyHistory key={projectId} history={items(state.validations).filter(v=>v.projectId===projectId)} disabled={!!busy||!!active} open={id=>void perform(()=>openValidation(id))} retry={item=>{if(item.directory!==project?.scriptDirectory||!profiles.some(p=>p.id===item.profileId&&profileCanOpen(p,client.host.provider))){setError('原脚本目录或环境不可用，请重新选择并核对。');return;}prepareRetry(item);}}/><p className="hint">未覆盖、证据不足、机器失败与人工判定分别保存。修改脚本后须重新运行。</p></div></div>}

      </div></Tabs>
      {toolsOpen && <div className="evidence-strip">
        <div><span>{active?.projectId===projectId ? '本次录制' : '历史资料与回放'}</span></div>
        {panel==='archives'&&materialRevisionId&&<Button disabled={materialBusy} onClick={()=>navigateTask('validation',true)}>去试跑</Button>}
        <Button disabled={!workspaceRunId} onClick={() => perform(() => openHistory(workspaceRunId))}>打开证据时间线</Button>
        <Button disabled={!workspaceRunId || !projectId} onClick={() => perform(() => openRecordingReplay(workspaceRunId))}>打开历史回放</Button>
        <Button disabled={!workspaceRunId || !projectId} title="到任务资料查看历史页面元素选取步骤" onClick={() => navigateTask('materials',true)}>选取元素（历史页）</Button>
      </div>}

    </aside>} second={<section className="browser-workspace">{!replayRecordingId&&<ManagedBrowserToolbar session={state.session??null} call={client.call} refresh={refresh} disabled={!!overlay||selectingHistory||!!inspectPage?.inspecting} onSave={()=>{void materialTransition.current?.();}} onCancel={()=>{cancelHistoricalSelection();if(inspectPage?.inspecting)perform(()=>call('inspect',{enabled:false}));}}/>}
        {!replayRecordingId&&<div className="browser-context"><span>{liveSession?`实时 · ${active?.capture==='paused'?'录制已暂停':active?'录制中':'未录制'} · ${liveSession.controller==='human'?'人工控制':'Agent 控制'} · ${items(state.projects).find(p=>p.id===liveSession.projectId)?.name} / ${items(state.profiles).find(p=>p.id===liveSession.profileId)?.name}`:'尚未打开环境'}</span>{toolsOpen && <Button disabled={!!busy} onClick={()=>perform(synthetic)}>合成站点</Button>}</div>}
        {replayRecordingId && resultSource && <div className="result-source-location"><strong>{resultSource.label}</strong><p>{resultSource.detail}</p><small>历史事件 #{resultSource.position.eventSeq}{resultSource.target?.kind === 'dom-node' ? ` · 节点 ${resultSource.target.nodeId} · ${resultSource.target.frameId}` : ''}</small><Button onClick={() => {closeReplayWorkspace();setOverlay('results');}}>返回执行结果</Button></div>}
        {replayRecordingId && <React.Suspense fallback={<p role="status">正在加载历史回放…</p>}><ReplayWorkspace projectId={projectId} recordingId={replayRecordingId} requestedPosition={requestedReplayPosition} selecting={selectingHistory} canStop={!!active || !!state.validationStarting} onPosition={receiveReplayPosition} onTarget={receiveHistoricalTarget} onSelectionReady={selectionReady} onCancelSelection={cancelHistoricalSelection} onStop={() => perform(async () => { cancelHistoricalSelection(); await stopExecution(); closeReplayWorkspace(); })} onClose={closeReplayWorkspace} onError={setError} /></React.Suspense>}
        <div className={`native-browser ${!liveSession && !replayRecordingId ? 'inactive' : ''}`} ref={browserBox}>{!liveSession && !replayRecordingId && <div className="browser-empty"><h2>{!projectId?'新建项目，开始一次网页示范':!profileId?'为当前项目添加登录环境':panel==='validation'?'从新页面运行脚本':'打开环境，准备示范'}</h2>
          <p>{!projectId?'用项目保存示范、脚本和核验结果。':!profileId?'添加登录入口，使用独立的浏览器会话。':panel==='validation'?'确认环境、脚本和输入，运行后在日常记录查看结果。':'打开环境后先完成登录，准备好再开始录制。'}</p>
          <ol className="workflow-steps">
            <li><strong>示范</strong>按平时的步骤操作，可同时讲解</li>
            <li><strong>交接</strong>封存后授权 Agent 读教程，确认需求</li>
            <li><strong>试跑</strong>选环境、填参数，运行已登记的脚本</li>
            <li><strong>核验</strong>查看历史和结果，核对异常后重试</li>
          </ol></div>}</div>
 {!replayRecordingId && <><div className="browser-toolbar">{liveSession && !active && <><span>实时页面 · 未录制</span><Button disabled={!!busy} onClick={() => perform(() => call('closeSession', {}, '已关闭浏览器会话。'))}>关闭浏览器会话</Button></>}<Button disabled={!active || !!busy || !!active.checkpoint || active.controller !== 'human'} onClick={() => perform(() => call('pauseOperations', { paused: !active?.locked }))}>{active?.locked ? '恢复人工输入' : '暂停页面输入'}</Button><Button disabled={!active || !!busy} onClick={() => perform(() => call('pauseCapture', { paused: active?.capture !== 'paused' }))}>{active?.capture === 'paused' ? '恢复录制' : '暂停录制'}</Button>{(toolsOpen || inspectPage?.inspecting) && <Button aria-pressed={!!inspectPage?.inspecting} disabled={!canInspectLivePage} title={!active ? '开始录制后可检查实时页面元素' : !canInspectLivePage ? '需要当前页面和人工控制，且页面输入未暂停' : '检查模式点击目标并记录候选定位器'} onClick={() => perform(() => call('inspect', { enabled: !inspectPage?.inspecting }))}>{inspectPage?.inspecting ? '结束选取（实时页）' : '选取元素（实时页）'}</Button>}{(toolsOpen || active?.controller==='agent') && <Button disabled={!active || !!busy || ['running', 'waiting-human', 'finalizing'].includes(active.execution)} onClick={() => perform(() => call('control', { controller: active?.controller === 'agent' ? 'human' : 'agent' }, active?.controller === 'agent' ? '已收回人工控制。' : '已授予 Agent 控制；人工输入已锁定。'))}>{active?.controller === 'agent' ? '收回人工控制' : '交给 Agent 控制'}</Button>}<div className="topbar-spacer" /></div>{inspectPage?.inspecting && <div className="live-element-selection" role="status" aria-live="polite"><Button onClick={()=>perform(()=>call('inspect',{enabled:false}))}>取消实时选择（Esc）</Button>{liveSelection ? <><strong>已选实时元素：{liveSelection.element?.tag || '未知标签'}</strong><span>页面 {short(inspectPage.title || inspectPage.url || inspectPage.pageId, 60)} · 第 {inspectPage.generation} 代 · frame {short(liveSelection.frameId || '未知', 36)}</span>{liveSelection.element?.role && <span>角色：{short(liveSelection.element.role, 80)}</span>}{liveSelection.element?.name && <span>名称：{short(liveSelection.element.name, 120)}</span>}{liveSelection.element?.text && <span>文本：{short(liveSelection.element.text, 160)}</span>}{!!liveSelection.element?.selectors?.length && <code>候选定位器：{liveSelection.element.selectors.map((selector: string) => short(selector, 120)).join(' · ')}</code>}{liveSelection.sampleError && <span>源节点采样失败：{short(liveSelection.sampleError.message, 160)}</span>}</> : <span>{marking?'标记字段中 · 点击要提取的值，系统会保存现场并打开字段编辑器。':'检查模式已开启：点击页面元素以采样；完成后关闭检查模式。'}</span>}</div>}</>}
        </section>} /></main>
    <footer className="statusbar">{active?.checkpoint ? <CheckpointProgress key={active.checkpoint.id} runId={active.id} task={active.checkpoint} refresh={refresh}/> : <span role="status">{busy ? '正在处理：' + busy : notice || '就绪'}{active ? ' · ' + label(active.controller) : ''}</span>}<span>录制完成 ≠ 需求通过</span></footer>
    {(error || preferenceError) && <Alert variant="destructive" className="workspace-error"><AlertDescription><strong>操作未完成</strong><span>{error || preferenceError}</span><Button variant="ghost" onClick={() => {setError('');clearPreferenceError();}}>关闭</Button></AlertDescription></Alert>}
    {fixedExecutionId && (overlay==='results' || resultSource) && createPortal(
      <ResultCenter key={JSON.stringify([projectId,fixedExecutionId])} projectId={projectId} executionId={fixedExecutionId}
        run={items(state.validations).find(item => item.projectId===projectId && (item.executionId || item.id)===fixedExecutionId)}
        onOpenSource={location=>{
          reportScroll.current=reportBody.parentElement?.scrollTop ?? 0;
          reportFocus.current=document.activeElement instanceof HTMLElement && reportBody.contains(document.activeElement)?document.activeElement:null;
          setSelectingHistory(false); setSelectionSession(null); openReplayPosition(location.position); setResultSource(location); closeOverlay();
        }}/>,reportBody)}
    <Dialog open={!!overlay} onOpenChange={open => { if (!open) closeOverlay(); }}><DialogContent onCloseAutoFocus={event=>{
      const trigger=reviewTrigger.current;
      reviewTrigger.current=null;
      if(trigger?.isConnected){ event.preventDefault(); trigger.focus({preventScroll:true}); }
    }} onOpenAutoFocus={event=>{
      if(overlay==='review'){
        const code=document.querySelector<HTMLElement>('.delivery-source');
        if(code){event.preventDefault();code.focus();}
      }
      if(overlay==='results' && reportFocus.current && reportBody.contains(reportFocus.current)){
        event.preventDefault();
        reportFocus.current.focus({preventScroll:true});
        reportBody.parentElement?.scrollTo?.({top:reportScroll.current});
        reportFocus.current=null;
      }
    }} className={'overlay-panel ' + (overlay === 'management' ? 'management-overlay ' : '') + (['setup','recovery','project','profile'].includes(overlay || '') ? 'narrow' : '')} showCloseButton={false}>
      <div className="overlay-heading"><Button disabled={stopping||!liveSession&&!state.validationStarting} onClick={()=>void stopExecution()}>全局停止自动化</Button><DialogTitle>{overlay === 'review' ? '审阅交付代码 · collect.mjs' : overlay === 'evidence' ? '证据与验收存档' : overlay === 'results' ? '固定版本结果中心' : overlay === 'tasks' ? '任务授权与撤销' : overlay === 'recovery' ? '检查与恢复存档' : overlay === 'pairing' ? '合成浏览器配对' : overlay === 'management' ? '项目与环境管理' : overlay === 'project' ? '新建项目' : overlay === 'profile' ? '添加登录环境' : '连接信息'}</DialogTitle>{overlay==='review'?<Button onClick={closeOverlay}>返回工作台</Button>:<IconButton icon={X} label="返回工作台" title="关闭并返回工作台" onClick={closeOverlay}/>}</div>
      {error && <Alert variant="destructive"><AlertDescription>{error}<Button variant="ghost" onClick={() => setError('')}>关闭错误</Button></AlertDescription></Alert>}
      <DialogDescription className="sr-only">{overlay === 'review' ? '只读源码。请核对访问范围和写入位置。按 Esc 返回工作台。' : overlay === 'project' ? '设置项目名称与业务目标' : overlay === 'profile' ? '创建按项目隔离的命名登录环境' : '读取本地存档、连接信息或已保存材料'}</DialogDescription>
      {overlay==='review' && (review && review.projectId===projectId && project?.delivery && review.directory===project.scriptDirectory && review.fingerprint===scriptFingerprint
        ? <DeliveryReview source={review.source} name={project.delivery.name} sha256={project.delivery.sha256}/>
        : <p role="alert">当前脚本已变化，请返回工作台重新审阅。</p>)}
            {overlay === 'recovery' && <RunRecoveryView key={recoveryRunId} runId={recoveryRunId} active={!!active} onRecovered={refresh} onOpen={openRecoveredEvidence} />}
      {overlay === 'management' && <div className="overlay-body management-overlay-body"><WorkspaceManagementPanel initialIntent={managementIntent} onCancelCreate={managementIntent?()=>setOverlay(null):undefined} onCreatedProject={managementIntent==='project'?async value=>{if(projectId&&materialTransition.current&&!await materialTransition.current())throw new Error('项目已创建。请先处理当前工作区未保存输入，再设为当前浏览项目。');setProjectId(value.id);setOverlay(null);}:undefined} onCreatedProfile={managementIntent==='profile'?value=>{if(value.projectId!==projectId)throw new Error('环境已创建于其他项目。请明确选择所属项目后再打开环境。');setProfileId(value.id);setOverlay(null);}:undefined} exitGuardRef={managementExit} state={state} projectId={projectId} onSelectProject={async id=>{if(projectId&&materialTransition.current&&!await materialTransition.current())throw new Error("当前工作区尚未保存，请先处理未保存编辑。");setProjectId(id);}} onRefresh={refresh} onError={setError}/></div>}
      {overlay === 'pairing' && pairing && <BrowserPairingPanel bridge={pairing} projectId={projectId} projectName={project?.name || ''} onError={setError} />}
      {overlay === 'setup' && <div className="overlay-body"><HostCapabilitiesSummary host={client.host} embedded={!!client.nativePresentation} /><p>Agent 使用单一本机 HTTP 接口；可信工作台使用窄 IPC。连接文件只供本机当前用户读取。</p><Label>连接文件<code className="block-code">{state.connection?.file || '启动后生成'}</code></Label><Label>地址<code className="block-code">{state.connection?.address || '尚未准备'}</code></Label><details><summary>如何注册 BES Skill</summary>
      <p>复制整个目录，保留 SKILL.md 和 references。已有同名目录请先核对，避免覆盖自定义内容。</p>
      <code className="block-code">{state.connection?.skillDirectory}</code>
      <Button disabled={!state.connection?.skillDirectory} onClick={()=>perform(async()=>{await navigator.clipboard.writeText(state.connection!.skillDirectory!);setNotice('路径已复制')})}>复制 Skill 目录路径</Button>
      <p>Codex 可放到业务项目的 .agents/skills/ 或用户主目录的 .agents/skills/。Claude Code 对应 .claude/skills/。确认 browser-evidence-studio 下直接有 SKILL.md。</p>
      <p>新开会话，查找 browser-evidence-studio，确认能读取 references/handoff.md。未识别时检查目录层级和会话的文件访问范围。离线教程单独交付，注册不会签发在线授权。不要复制连接文件或令牌。</p></details><h3>运行版本</h3><JsonView value={state.versions || {}} /><p className="hint">连接 token 是本机管理凭据，不复制到网页或项目源码。</p></div>}
      {overlay === 'tasks' && <TaskAuthorizations key={projectId} deliveryOnly={deliveryOnly} profile={compatibleProfile?selectedProfile:undefined} tutorialRunId={tutorialRunId} runs={runs} projectId={projectId} session={state.session} active={active} project={project} onChanged={refresh} />}
      {overlay==='results' && fixedExecutionId && <div className="overlay-body" ref={attachReport}/>}
      {overlay === 'evidence' && <Tabs className="archive-layout" value={historyTab} onValueChange={value => {++artifactRequest.current;setHistoryTab(value);setArtifact(null);}}><div className="archive-meta"><code>{historyRunId}</code><span>有界读取；缺失、截断与真实空值分开</span><Button disabled={!historyRunId} onClick={() => perform(async () => { await openRecordingReplay(historyRunId); closeOverlay(); })}>回放此存档</Button></div><TabsList className="archive-tabs">{[...(tutorialRun ? [['tutorial','示范教程']] : []),['checkpoints', '原件收据'], ['events', '时间线'], ['gaps', '缺口'], ['summary', '运行摘要'], ['validation', '结构化数据 / 验收']].map(([key, title]) => <TabsTrigger key={key} value={key} className={historyTab === key ? 'selected' : ''}>{title}</TabsTrigger>)}</TabsList><div className="overlay-body archive-body">
        {history?.error && historyTab !== 'tutorial' && <p className="error-inline" role="alert">
          已有证据暂时无法读取：{history.error}。不能将读取失败当作没有证据。
          <Button onClick={()=>setHistory(null)}>重新读取原件</Button>
        </p>}
        {needsHistory && <p role="status">正在读取本次原件…</p>}
        {history && !history.error && <>
        {historyTab === 'checkpoints' && <SplitPane name="evidence" label="调整保存点列表与材料宽度" initial={24} minFirst="180px" minSecond="320px" first={<div className="checkpoint-archive-list">{checkpoints.map((checkpoint) => <Button className={selectedCheckpoint?.id === checkpoint.id ? 'selected' : ''} key={checkpoint.id} onClick={() => { ++artifactRequest.current; setSelectedCheckpoint(checkpoint); setArtifact(null); }}><strong>{checkpoint.title || checkpoint.key}</strong><small>{time(checkpoint.savedAt)} · {checkpoint.key}</small></Button>)}{!checkpoints.length && <div className="empty">当前已加载范围没有 checkpoint。</div>}</div>} second={<div className="checkpoint-detail">{selectedCheckpoint ? <><div className="detail-title"><h3>{selectedCheckpoint.title || selectedCheckpoint.key}</h3><Badge value={selectedCheckpoint.captureConsistency} /><Badge value={metadataStatus(selectedCheckpoint.metadata?.captureStatus)} /></div><p>{selectedCheckpoint.description || '没有补充说明'}</p><dl className="metadata"><dt>需求</dt><dd>{selectedCheckpoint.requirementIds?.join(', ') || '未绑定'}</dd><dt>采集范围</dt><dd>{time(selectedCheckpoint.captureStartedAt)} — {time(selectedCheckpoint.captureEndedAt)}</dd><dt>页面代际</dt><dd>{selectedCheckpoint.navigationGeneration ?? '未知'}</dd></dl><div className="artifact-actions">{selectedCheckpoint.artifactRefs?.map((id: string, index: number) => { const meta = artifactMetadata(selectedCheckpoint.metadata?.artifacts).find((entry) => entry.id === id); return <Button key={id} onClick={() => perform(() => openArtifact(id))}>{meta?.kind || `读取材料 ${index + 1}`}</Button>; })}</div></> : <div className="empty">选择一个保存点查看描述、来源和材料。</div>}{artifact && <ArtifactView value={artifact} onRead={(id, options) => perform(() => openArtifact(id, options))} />}</div>} />}
        {historyTab === 'events' && <><div className="timeline-controls"><Label>从 checkpoint<NativeSelect value={rangeStart} onChange={event => changeEventRange('start', event.target.value)}><option value="">运行开始</option>{checkpoints.map((entry) => <option key={entry.id} value={entry.id}>{entry.title || entry.key}</option>)}</NativeSelect></Label><Label>到 checkpoint<NativeSelect value={rangeEnd} onChange={event => changeEventRange('end', event.target.value)}><option value="">当前末尾</option>{checkpoints.map((entry) => <option key={entry.id} value={entry.id}>{entry.title || entry.key}</option>)}</NativeSelect></Label><Button disabled={!!busy} onClick={() => perform(() => queryEvents())}>读取范围</Button>{history?.events?.nextCursor && <Button disabled={!!busy} onClick={() => perform(() => queryEvents(history?.events?.nextCursor))}>下一页</Button>}</div><p className="muted">事件按时间关联，相关不等于因果。当前展示有界范围。</p><div className="timeline">{evidenceItems<EvidenceEvent>(history?.events).map((event) => <div className="timeline-event" key={event.id}><time>{time(event.occurredAt)}</time><div><strong>{event.type}</strong><small>{event.pageId || '运行级'} · {typeof event.source === 'string' ? event.source : short(event.source, 80)}</small><pre>{short(event.data || event, 850)}</pre>{event.artifactRefs?.map((id: string) => <Button key={id} onClick={() => perform(() => openArtifact(id))}>按需读取正文</Button>)}</div></div>)}</div>{history?.events?.outputTruncated && <p className="notice">当前响应达到读取预算。完整证据仍保存在原件中，可通过 API 游标继续读取。</p>}{artifact && <ArtifactView value={artifact} onRead={(id, options) => perform(() => openArtifact(id, options))} />}</>}
        {historyTab === 'gaps' && (items(history?.gaps).length ? <JsonView value={items(history?.gaps)} /> : <div className="empty">当前已加载范围没有缺口记录。此结果不自动证明所有网页能力均受支持。</div>)}
        {historyTab === 'summary' && <JsonView value={history?.summary || {}} />}
        </>}
        {historyTab === 'tutorial' && tutorialRun && <Tutorial key={tutorialRun.id} run={tutorialRun}/>}
        {historyTab === 'validation' && <div className="validation-archive"><div className="validation-list">{items(state.validations).filter((record) => record.runId === historyRunId).map((record) => <Button key={record.id} onClick={() => perform(() => openValidation(record.id))}><span>{record.id.slice(0, 8)}</span><Badge value={record.status} /><Badge value={record.validation?.overall || 'not-run'} /></Button>)}</div>{validation && validation.runId === historyRunId ? validation.result ? <ValidationView key={validation.id} daily={items(state.validations).find(v=>v.id===validation.id&&v.projectId===validation.projectId&&v.runId===validation.runId)?.daily} record={validation} checkpoints={checkpoints} checkpointCursor={history?.checkpoints?.nextCursor} historyError={history?.error} runs={items(state.runs)} onReview={body => call('review', body, '人工判定已追加保存；机器原结论保持不变。')} /> : <InterruptedValidationView record={validation} checkpoints={checkpoints} historyError={history?.error} active={!!active} onCheckpoints={() => setHistoryTab('checkpoints')} onRetry={() => prepareRetry(validation)} /> : <div className="empty">选择一次执行以读取需求、结构化数据和实际版本验收。</div>}</div>}
      </div></Tabs>}

    </DialogContent></Dialog>
  </WorkbenchShell></BrowserPresentation>;
}
