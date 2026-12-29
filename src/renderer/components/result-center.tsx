import { ResultOverview, RecordPreview, StepHistory, type RecordCheck } from './result-overview';
import type { WorkbenchResult } from '@/contracts/workbench';
import { RunOutcome, ScriptOutput } from './daily-history';
import { ArchiveTable } from './archive-table';
import type { BrowserExecutionSummary, BrowserReportSummary } from '@/contracts/browser-results';
import type { WorkbenchValidationSummary } from '@/contracts/workbench-state';
import type { DatasetRecord } from '@/contracts/workbench-project';
import { useWorkbenchClient, scopedWorkbenchCall } from '../lib/workbench-client';
import { electronResultClient, scopedResultCall, type ResultWorkbenchClient, type NativeResultCall } from '../lib/result-workbench-client';
import React, { useCallback, useMemo, useEffect, useRef, useState } from 'react';
import type { DatasetIdentity } from '@/contracts/execution';
import type { ValidatedRequirement, ValidationReport } from '@/validator/types';
import { sameReplayPosition, type HistoricalTarget, type ReplayPosition } from '@/contracts/recording';
import { Button } from './ui/button';
import { NativeSelect } from './ui/native-select';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { JsonView } from './evidence-view';
import { StatusBadge } from './status-badge';
const sourceOf = (detail:RecordCheck):ResultSourceLocation => ({
  position: detail.target!.position, target:detail.target, label:`本次验证来源 · ${detail.entity} · ${detail.sourceRef}`,
  detail:`${detail.interpretation}：原文 ${valueText(detail.rawText)}，应得 ${valueText(detail.expected)}，实际 ${valueText(detail.actual)}；${detail.identity.datasetId} / ${detail.identity.attemptId} / ${detail.batchId} / 记录 ${detail.recordIndex} / ${detail.outputPath}`,
});

type Page<T> = { depth?: number; items: T[]; nextCursor?: string; outputTruncated?: boolean };
type Dataset = { executionId: string; attemptId: string; datasetId: string; status: string; committedBatches: number; committedRecords: number; diagnostic?: { code: string; message: string } };
type Batch = { batchId: string; contentHash: string; recordCount: number; durableAt: string };
type Step = { identity: { stepId: string; attemptId: string; entityKey?: string }; state: string; error?: { message: string }; diagnostics?: unknown };
type Assessment = { reportId: string; overall?: string; coverage?: string; reasons?: string[] };
type SavedReport = Assessment & { contentHash?: string };
const empty = <T,>(): Page<T> => ({ items: [] });
export interface ResultSourceLocation { position: ReplayPosition; target?: HistoricalTarget; label: string; detail: string }
const valueText = (value: unknown) => value === undefined ? '未取得' : JSON.stringify(value);
const coverageText = (value: ValidatedRequirement['businessCoverage']) => value === 'source-proven' ? '来源分页与输出实体集合已核对' : value === 'configured-count-and-uniqueness' ? '配置的条数与去重检查通过；自然语言业务全量仍需范围依据' : '业务范围尚缺证明；批次完整不代表全部业务数据';

/** The run catalog and fixed execution are loaded independently, sometimes during settlement. */
function matchingRun(
  run: WorkbenchValidationSummary | undefined,
  execution: BrowserExecutionSummary,
  projectId: string,
  executionId: string,
) {
  const binding = execution.binding;
  if (!run || !binding || binding.projectId !== projectId || binding.executionId !== executionId ||
      run.projectId !== projectId || !execution.runId || run.runId !== execution.runId ||
      !execution.validationId || run.id !== execution.validationId ||
      (run.executionMode !== undefined && run.executionMode !== binding.mode) ||
      (run.executionId ?? run.executionBinding?.executionId) !== executionId) return;
  const recorded = run.executionBinding;
  if (recorded && (recorded.executionId !== executionId || recorded.projectId !== projectId ||
      recorded.materialRevisionId !== binding.materialRevisionId || recorded.materialContentHash !== binding.materialContentHash ||
      recorded.codeFingerprint !== binding.codeFingerprint || recorded.inputFingerprint !== binding.inputFingerprint ||
      ('environmentRef' in binding && recorded.environmentRef !== binding.environmentRef) ||
      recorded.mode !== binding.mode)) return;
  if (run.daily && (run.daily.version !== binding.codeFingerprint || run.daily.inputHash !== binding.inputFingerprint)) return;
  return run;
}

function FixedScriptOutput({run, execution}: {run: WorkbenchValidationSummary; execution: BrowserExecutionSummary}) {
  const client = useWorkbenchClient();
  const [attempt, retry] = useState(0);
  const [value, setValue] = useState<WorkbenchResult<'validation'>>();
  const [error,setError] = useState('');
  const {id,projectId,runId,executionId} = run;
  useEffect(()=>{
    if (!attempt) return;
    let current = true;
    setError('');
    void client.call('validation',{id}).then(record=>{
      if(!current)return;
      if(record.id!==id || record.runId!==runId || record.projectId!==projectId || record.result?.executionBinding?.executionId!==executionId) {
        throw new Error('脚本报告与本次执行身份不一致。');
      }
      setValue(record);
    }).catch(reason=>{if(current)setError(String(reason));});
    return ()=>{current=false;};
  },[client,attempt,id,projectId,runId,executionId]);
  if(!value) return <div>
    {error && <p role="alert">{error}</p>}
    <Button disabled={attempt>0&&!error} onClick={()=>retry(n=>n+1)}>{error?'重新读取脚本报告':attempt?'正在读取脚本报告…':'查看脚本返回与实际输入'}</Button>
  </div>;
  const report = value.result;
  if (!report?.executionBinding || !matchingRun({...run, executionBinding:report.executionBinding}, execution,projectId,report.executionBinding.executionId)) {
    return <p role="alert">脚本报告与固定资料、代码或输入不一致，未显示内容。</p>;
  }
  return <details className="validation-report" open>
    <summary>脚本返回与实际输入</summary>
    {!report.parameters && <p>此次报告没有单独记录参数。</p>}
    {report.output === undefined && <p>此次报告没有脚本返回值。</p>}
    <ScriptOutput report={report} daily={run.daily}/>
  </details>;
}

function reportOutcome(report: BrowserReportSummary, requirements: Page<ValidatedRequirement>) {
  const { items, nextCursor, outputTruncated } = requirements;
  const partial = nextCursor || outputTruncated ||
    (report.counts?.requirements !== undefined && items.length !== report.counts.requirements);
  const verdicts = items.map(item => item.sourceVerdict);
  let source = '报告未记录来源结论';
  if (verdicts.includes('fail')) source = '已读需求中有来源不通过';
  else if (partial) source = '需求未读全';
  else if (verdicts.includes('inconclusive')) source = '所选报告证据不足';
  else if (verdicts.includes('not-run')) source = '有需求未核验';
  else if (items.length && verdicts.every(value => value === 'pass')) source = '所选报告全部来源通过';

  // A saved report only contains the reviews available at assessment time.
  let review = '报告未记录判定信息';
  if (report.reasons?.some(reason => reason.startsWith('Human review read failed:'))) review = '报告未能读取判定';
  else if (items.length && items.every(item => Array.isArray(item.humanReviews))) {
    const count = items.reduce((total, item) => total + item.humanReviews.length, 0);
    review = (partial ? '报告已读部分 ' : '报告生成时 ') + count + ' 条';
  }
  return { source, review };
}

type ResultCenterProps = { projectId: string; executionId: string; run?: WorkbenchValidationSummary; onOpenSource?(location: ResultSourceLocation): void; client?: ResultWorkbenchClient; readable?: boolean };
export function ResultCenter(props: ResultCenterProps) {
  return props.client ? <ResultCenterView {...props} client={props.client}/> : <ElectronResultCenter {...props}/>;
}
function ElectronResultCenter(props: ResultCenterProps) {
  const native = useWorkbenchClient();
  const client = useMemo(() => electronResultClient(native), [native]);
  const nativeCall = useMemo(() => scopedWorkbenchCall(native, { projectId: props.projectId, executionId: props.executionId }), [native, props.projectId, props.executionId]);
  return <ResultCenterView {...props} client={client} nativeCall={nativeCall}/>;
}
function ResultCenterView({ projectId, executionId, run, onOpenSource, client, nativeCall, readable = true }: ResultCenterProps & { client: ResultWorkbenchClient; nativeCall?: NativeResultCall }) {
  const [execution, setExecution] = useState<BrowserExecutionSummary | null>(null);
  const [steps, setSteps] = useState<Page<Step>>(empty);
  const [datasets, setDatasets] = useState<Page<Dataset>>(empty);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [activeDataset, setActiveDataset] = useState<Dataset | null>(null);
  const [batches, setBatches] = useState<Page<Batch>>(empty);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [records, setRecords] = useState<Page<DatasetRecord>>(empty);
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [report, setReport] = useState<BrowserReportSummary | null>(null);
  const [savedReports, setSavedReports] = useState<Page<SavedReport>>(empty);
  const [requirements, setRequirements] = useState<Page<ValidatedRequirement>>(empty);
  const [reportDatasets, setReportDatasets] = useState<Page<ValidationReport['datasets'][number]>>(empty);
  const [reviewId, setReviewId] = useState('');
  const [decision, setDecision] = useState<'accept' | 'reject' | 'exception'>('accept');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [loadedScope, setLoadedScope] = useState('');
  const [retry, setRetry] = useState(0);
  const request = useRef(0);
  const dataRequest = useRef(0);
  const recordRequest = useRef(0);
  const reportRequest = useRef(0);
  const sourceRequest = useRef(0);
  const selectionVersion = useRef(0);
  const [pollError, setPollError] = useState('');
  const [readFailure, setReadFailure] = useState('');
  const resultRoot = useRef<HTMLDivElement>(null);
  const reviewRequest = useRef(0);
  // Mutation ownership is independent of whichever read-only report is visible.
  const pendingWrite = useRef<{ reportId?: string } | null>(null);
  const reviewDraftRef = useRef('');
  reviewDraftRef.current = JSON.stringify({ reviewId, decision, reason });
  const scope = `${projectId}/${executionId}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const datasetRef = useRef('');
  const batchRef = useRef('');
  const reportRef = useRef('');
  const selectedRef = useRef(selected);
  // The confirmation action always submits the same attempts shown beside it.
  const invalidateReads = useCallback(() => {
    ++request.current; ++dataRequest.current; ++recordRequest.current; ++reportRequest.current; ++reviewRequest.current;
  }, []);
  const current = useCallback((expectedScope: string) => scopeRef.current === expectedScope, []);
  const call = useMemo(() => scopedResultCall(client, projectId, executionId), [client, projectId, executionId]);
  const readItems = useCallback(async <C extends 'steps' | 'datasets',>(collection: C, cursor?: string) =>
    call('executionItems', { collection, limit: 30, maxBytes: 24576, ...(cursor ? { cursor } : {}) }), [call]);
  useEffect(() => {
    if (!readable || !client.canRead()) return;
    const token = ++request.current;
    ++dataRequest.current; ++recordRequest.current; ++reportRequest.current; ++reviewRequest.current;
    datasetRef.current = ''; batchRef.current = ''; reportRef.current = '';
    setPollError(''); setReadFailure(''); setLoadedScope(''); setExecution(null); setSteps(empty()); setDatasets(empty()); setSelected({});
    setActiveDataset(null); setBatches(empty()); setBatch(null); setRecords(empty());
    setAssessment(null); setReport(null); setSavedReports(empty()); setRequirements(empty()); setReportDatasets(empty()); setError(''); setNotice(''); setReviewError(''); setPending(''); pendingWrite.current = null;
    setReviewId(''); setDecision('accept'); setReason('');
    void Promise.all([call('execution'), readItems('steps'), readItems('datasets'), call('executionReports', { limit: 20, maxBytes: 24576 })]).then(([head, stepPage, datasetPage, saved]) => {
      if (token !== request.current || !current(scope)) return;
      setExecution(head); setSteps(stepPage); setDatasets(datasetPage); setSavedReports(saved); setLoadedScope(scope);
    }).catch(failure => { if (token === request.current && current(scope)) { setError(String(failure)); setLoadedScope(scope); } });
    return invalidateReads;
  }, [call, readItems, readable, retry, client, scope, current, invalidateReads]);
  const stepDepth = steps.depth ?? 1, datasetDepth = datasets.depth ?? 1;
  const executionStatus = execution?.status;
  const uniqueScope = useMemo(() => {
    if (!nativeCall || !execution || executionStatus !== 'completed' || !execution.workflowAttemptId || execution.datasetCatalogIssues?.length ||
      datasets.nextCursor || datasets.outputTruncated || !datasets.items.length || datasets.items.length > 64) return null;
    const seen = new Set<string>();
    for (const item of datasets.items) {
      if (!item.datasetId || !item.attemptId || item.executionId !== executionId || item.diagnostic || item.status !== 'complete' || seen.has(item.datasetId)) return null;
      seen.add(item.datasetId);
    }
    return Object.fromEntries(datasets.items.map(item=>[item.datasetId,item.attemptId]));
  }, [nativeCall,execution,executionStatus,datasets,executionId]);
  const scopeSelection = Object.keys(selected).length ? selected : uniqueScope ?? {};
  selectedRef.current=scopeSelection;
  const scrollToResult=()=>resultRoot.current?.closest('.overlay-body')?.scrollTo?.({top:0});
  useEffect(() => {
    if (!readable || !client.canRead() || !executionStatus || !['starting', 'running', 'waiting-human'].includes(executionStatus)) return;
    let cancelled = false, nextPoll = 0, completedPoll = 0;
    const token = request.current;
    const refreshPages = async <T,>(read: (cursor?: string) => Promise<Page<T>>, depth: number) => {
      let page: Page<T> = await read();
      let loaded = 1;
      while (!cancelled && loaded < depth && page.nextCursor) {
        const next: Page<T> = await read(page.nextCursor);
        page = { ...next, items: [...page.items, ...next.items] };
        loaded++;
      }
      return { ...page, depth: loaded };
    };
    const timer = setInterval(() => {
      const poll = ++nextPoll;
      void Promise.all([call('execution'), refreshPages<Step>(cursor => readItems('steps', cursor), stepDepth), refreshPages<Dataset>(cursor => readItems('datasets', cursor), datasetDepth)]).then(([head, stepPage, datasetPage]) => {
        if (cancelled || poll <= completedPoll || token !== request.current || !current(scope)) return;
        completedPoll = poll; setPollError('');
        setExecution(head); setSteps(stepPage); setDatasets(datasetPage);
      }).catch(failure => {
        if (!cancelled && poll > completedPoll && token === request.current && current(scope)) { completedPoll = poll; setPollError(String(failure)); }
      });
    }, 2000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [stepDepth, datasetDepth, executionStatus, call, readItems, readable, client, scope, current]);
  const readReport = async (id: string, token: number) => {
    setReadFailure('');
    try {
    const [head, reqs, data] = await Promise.all([
      call('executionReport', { reportId: id }),
      call('executionReportItems', { reportId: id, collection: 'requirements', limit: 20, maxBytes: 24576 }),
      call('executionReportItems', { reportId: id, collection: 'datasets', limit: 30, maxBytes: 24576 }),
    ]);
    if (!current(scope) || token !== reportRequest.current || reportRef.current !== id) return;
    if(head.reportId!==id || (head.binding?.executionId && head.binding.executionId!==executionId) ||
      (head.binding?.projectId && head.binding.projectId!==projectId) ||
      (head.attemptId && execution?.workflowAttemptId && head.attemptId!==execution.workflowAttemptId))throw new Error('报告与所选执行不匹配。');
    setReport(head); setRequirements(reqs); setReportDatasets(data); scrollToResult();
    } catch(failure) {
      if(current(scope) && token===reportRequest.current && reportRef.current===id) setReadFailure(String(failure));
    }
  };
  const assess = async () => {
    if (!nativeCall || pendingWrite.current) return;
    const write = {}; pendingWrite.current = write;
    const token = ++reportRequest.current, scopeToken = request.current;
    ++reviewRequest.current; setNotice('');
    const selection = ++selectionVersion.current;
    setPending('固定资料验收'); setError('');
    try {
      const identities: DatasetIdentity[] = Object.entries(selectedRef.current).map(([datasetId, attemptId]) => ({ executionId, datasetId, attemptId }));
      const next: Assessment = await nativeCall('assessExecution', { datasetIdentities: identities });
      if (!current(scope) || scopeToken !== request.current) return;
      if (token === reportRequest.current && selection === selectionVersion.current) {
        setReviewId(''); setDecision('accept'); setReason(''); setReviewError('');
        reportRef.current = next.reportId; setAssessment(next); setReport(null); setRequirements(empty()); setReportDatasets(empty());
        await readReport(next.reportId, token);
      }
      const saved = await call('executionReports', { limit: 20, maxBytes: 24576 });
      if (current(scope) && scopeToken === request.current) setSavedReports(saved);
    } catch (failure) { if (current(scope) && token === reportRequest.current) setError(String(failure)); }
    finally { if (pendingWrite.current === write) { pendingWrite.current = null; if (current(scope)) setPending(''); } }
  };
  const openSavedReport = async (id: string) => {
    if (report?.reportId === id && reportRef.current === id) { scrollToResult(); return; }
    const token = ++reportRequest.current;
    ++reviewRequest.current; setReviewId(''); setDecision('accept'); setReason(''); setNotice(''); setReviewError('');
    reportRef.current = id; setReport(null); setRequirements(empty()); setReportDatasets(empty()); setError('');
    setAssessment({ reportId: id });
    try { await readReport(id, token); }
    catch (failure) { if (current(scope) && token === reportRequest.current && reportRef.current === id) setError(String(failure)); }
  };
  const moreSavedReports = async (cursor: string) => {
    const token = request.current;
    try { const page: Page<SavedReport> = await call('executionReports', { cursor, limit: 20, maxBytes: 24576 });
      if (current(scope) && token === request.current) setSavedReports(previous => previous.nextCursor === cursor ? { ...page, items: [...previous.items, ...page.items] } : previous); }
    catch (failure) { if (current(scope) && token === request.current) setError(String(failure)); }
  };
  const openDataset = async (item: Dataset) => {
    const token = ++dataRequest.current;
    ++recordRequest.current;
    const identity = `${item.executionId}/${item.attemptId}/${item.datasetId}`;
    datasetRef.current = identity; batchRef.current = '';
    setActiveDataset(item); setBatch(null); setRecords(empty()); setError('');
    setBatches(empty());
    try { const page = await call('datasetBatches', { attemptId: item.attemptId, datasetId: item.datasetId, maxBytes: 24576, limit: 30 });
      if (current(scope) && token === dataRequest.current && datasetRef.current === identity) setBatches(page); }
    catch (failure) { if (current(scope) && token === dataRequest.current) setError(String(failure)); }
  };
  const openBatch = async (item: Batch) => {
    if (!activeDataset) return;
    const token = ++recordRequest.current;
    const identity = datasetRef.current, selectedBatch = item.batchId;
    batchRef.current = selectedBatch;
    setBatch(item); setRecords(empty()); setError('');
    try { const page = await call('datasetRecords', { attemptId: activeDataset.attemptId, datasetId: activeDataset.datasetId, batchId: item.batchId, maxBytes: 24576, limit: 30 });
      if (current(scope) && token === recordRequest.current && datasetRef.current === identity && batchRef.current === selectedBatch) setRecords(page); }
    catch (failure) { if (current(scope) && token === recordRequest.current && datasetRef.current === identity) setError(String(failure)); }
  };
  const review = async () => {
    if (!nativeCall || pendingWrite.current || !assessment || report?.reportId !== assessment.reportId || reportRef.current !== assessment.reportId || !requirements.items.some(item => item.requirementId === reviewId) || !reason.trim()) return;
    const write = { reportId: assessment.reportId }; pendingWrite.current = write;
    const token = ++reviewRequest.current, reportId = assessment.reportId, submittedDraft = reviewDraftRef.current;
    setPending('保存人工判定'); setError(''); setReviewError(''); setNotice('');
    try { await nativeCall('reviewExecution', { reportId, requirementId: reviewId, decision, reason: reason.trim() });
      if (current(scope) && token === reviewRequest.current && reportRef.current === reportId) { const unchanged = reviewDraftRef.current === submittedDraft; setNotice('人工判定已追加保存；机器报告未改变。重新验收可读取新判定。' + (unchanged ? '' : '提交后输入的新内容尚未保存。')); if (unchanged) setReason(''); } }
    catch (failure) { if (current(scope) && token === reviewRequest.current) setReviewError(String(failure)); }
    finally { if (pendingWrite.current === write) { pendingWrite.current = null; if (current(scope)) setPending(''); } }
  };
  const selectDatasetAttempt = (item: Dataset) => {
    ++selectionVersion.current;
    setSelected({ ...scopeSelection, [item.datasetId]: item.attemptId });
  };
  const moreExecutionItems = async (collection: 'steps' | 'datasets', cursor: string) => {
    const token = request.current;
    try {
      if (collection === 'steps') {
        const page = await readItems('steps', cursor);
        if (current(scope) && token === request.current) setSteps(previous => previous.nextCursor === cursor ? { ...page, depth: (previous.depth ?? 1) + 1, items: [...previous.items, ...page.items] } : previous);
      } else {
        const page = await readItems('datasets', cursor);
        if (current(scope) && token === request.current) setDatasets(previous => previous.nextCursor === cursor ? { ...page, depth: (previous.depth ?? 1) + 1, items: [...previous.items, ...page.items] } : previous);
      }
    } catch (failure) { if (current(scope) && token === request.current) setError(String(failure)); }
  };
  const moreBatches = async (cursor: string) => {
    const dataset = activeDataset, identity = datasetRef.current, token = dataRequest.current;
    if (!dataset) return;
    try { const page: Page<Batch> = await call('datasetBatches', { attemptId: dataset.attemptId, datasetId: dataset.datasetId, cursor, maxBytes: 24576, limit: 30 });
      if (current(scope) && token === dataRequest.current && datasetRef.current === identity) setBatches(previous => previous.nextCursor === cursor ? { ...page, items: [...previous.items, ...page.items] } : previous); }
    catch (failure) { if (current(scope) && token === dataRequest.current && datasetRef.current === identity) setError(String(failure)); }
  };
  const moreRecords = async (cursor: string) => {
    const dataset = activeDataset, selectedBatch = batch?.batchId, identity = datasetRef.current, token = recordRequest.current;
    if (!dataset || !selectedBatch) return;
    try { const page: Page<DatasetRecord> = await call('datasetRecords', { attemptId: dataset.attemptId, datasetId: dataset.datasetId, batchId: selectedBatch, cursor, maxBytes: 24576, limit: 30 });
      if (current(scope) && token === recordRequest.current && datasetRef.current === identity && batchRef.current === selectedBatch) setRecords(previous => previous.nextCursor === cursor ? { ...page, items: [...previous.items, ...page.items] } : previous); }
    catch (failure) { if (current(scope) && token === recordRequest.current && datasetRef.current === identity && batchRef.current === selectedBatch) setError(String(failure)); }
  };
  const moreReport = async (collection: 'requirements' | 'datasets', cursor: string) => {
    const reportId = reportRef.current, token = reportRequest.current;
    if (!reportId) return;
    try {
      if (collection === 'requirements') {
        const page = await call('executionReportItems', { reportId, collection, cursor, limit: 20, maxBytes: 24576 });
        if (!current(scope) || token !== reportRequest.current || reportRef.current !== reportId) return;
        setRequirements(previous => previous.nextCursor === cursor ? { ...page, items: [...previous.items, ...page.items] } : previous);
      } else {
        const page = await call('executionReportItems', { reportId, collection, cursor, limit: 30, maxBytes: 24576 });
        if (!current(scope) || token !== reportRequest.current || reportRef.current !== reportId) return;
        setReportDatasets(previous => previous.nextCursor === cursor ? { ...page, items: [...previous.items, ...page.items] } : previous);
      }
    } catch (failure) { if (current(scope) && token === reportRequest.current && reportRef.current === reportId) setError(String(failure)); }
  };
  const openSource = async (location: ResultSourceLocation) => {
    if (!nativeCall || pendingWrite.current) return;
    const id=reportRef.current, requestId=++sourceRequest.current, reportToken=reportRequest.current;
    const owns=()=>current(scope) && reportRef.current===id && sourceRequest.current===requestId && reportToken===reportRequest.current && !pendingWrite.current;
    try {
      if (location.target?.kind === 'dom-node') {
        const node = await nativeCall('historicalNode', { target: location.target, maxBytes: 16384, limit: 1 });
        if (!owns()) return;
        if (!node?.ref || node.ref.nodeId !== location.target.nodeId || node.ref.frameId !== location.target.frameId || node.ref.mirrorScopeId !== location.target.mirrorScopeId || !sameReplayPosition(node.ref.position, location.target.position)) throw new Error('历史节点身份不一致；未跳转。');
      }
      if (owns()) onOpenSource?.(location);
    } catch (failure) { if (owns()) setError(`来源定位失败：${String(failure)}。原报告仍保留，可检查存档或重新准备来源。`); }
  };
  if (loadedScope !== scope) return <div className="result-center" role="status">{readable ? '正在读取执行身份与已保存结果…' : '连接恢复前已暂停结果读取，请先恢复授权连接。'}</div>;
  const executing=['starting','running','waiting-human','stopping','finalizing'].includes(executionStatus ?? '');
  const linkedRun = nativeCall && execution ? matchingRun(run, execution, projectId, executionId) : undefined;
  const unavailable = assessment ? (readFailure ? '所选报告读取失败' : '正在读取所选报告')
    : savedReports.items.length ? '请选择已保存报告' : '暂无独立报告';
  const outcome = report ? reportOutcome(report, requirements) : { source: unavailable, review: unavailable };
  const noBatches = !executing && !execution?.datasetCatalogIssues?.length && !datasets.nextCursor &&
    (execution?.counts?.datasets === undefined || execution.counts.datasets === datasets.items.length) &&
    !datasets.outputTruncated && datasets.items.every(item => !item.diagnostic && item.committedBatches === 0);
  const choices = datasets.items.filter(item=>scopeSelection[item.datasetId]===item.attemptId);
  const needsSelection = !choices.length && datasets.items.some(item=>!item.diagnostic);
  const actionable=!!onOpenSource && !!nativeCall && !pending;
  const inspect=(detail:RecordCheck)=>void openSource(sourceOf(detail));
  return <div ref={resultRoot} className="result-center">
    <div className="detail-title"><h3>执行结果中心</h3>{execution&&!nativeCall&&<StatusBadge value={execution.status}/>}</div>
    {nativeCall && execution && <>
      <RunOutcome status={execution.status} runId={execution.runId} daily={linkedRun?.daily}
        check={linkedRun ? linkedRun.validation?.overall : 'unknown'} source={outcome.source}
        review={notice ? '已追加判定，报告快照未变' : outcome.review} />
      {linkedRun?.daily && !executing && <ArchiveTable run={linkedRun}/>}
      {linkedRun && !executing && <FixedScriptOutput key={JSON.stringify([projectId,executionId,linkedRun.runId,linkedRun.id])} run={linkedRun} execution={execution} />}
      {!linkedRun && <p className="hint">运行记录未匹配，归档和随跑检查未知。</p>}
      {noBatches && <p className="hint">本次没有提交核验批次。日常归档中的记录不会自动成为来源核验批次。</p>}
    </>}
    {report && <ResultOverview overall={report.overall} requirements={requirements.items} more={!!requirements.nextCursor || !!requirements.outputTruncated} open={actionable ? inspect:undefined}/>}
    {execution && !report && <div role="status" className="result-next">
      {assessment ? (readFailure?<><strong>报告读取失败</strong> {readFailure} <Button onClick={()=>void openSavedReport(assessment.reportId)}>重试读取报告</Button></>:'正在读取报告…') :
      executing ? '等待脚本结束，随后可查看已提交的数据。' :
      savedReports.items.length ? '选择一份已保存报告查看核验结论。' :
      executionStatus==='completed' ? (nativeCall?'脚本已完成，尚未核验。请确认下方数据范围。':'尚无已保存的核验报告。') :
      '执行未完整结束，请核对步骤和已提交的数据。'}
    </div>}
    {!nativeCall && <p className="hint">只读查看已保存执行、批次与报告。来源引用保留，可在获授权的资料工作区查验历史节点。</p>}
    {pollError && <p className="error-inline" role="alert">刷新执行结果失败：{pollError}</p>}
    {error && <p className="error-inline" role="alert">{error}</p>}
    {!execution ? <div className="action-stack"><p>执行身份或结果读取失败，未将它当作空执行。</p><Button disabled={!readable || !client.canRead()} onClick={() => setRetry(value => value + 1)}>重新读取执行结果</Button></div> : <>
      {execution.datasetCatalogIssues?.map((issue: { entry: string; code: string; message: string }, index: number) =>
        <p className="error-inline" key={`${issue.entry}-${index}`}>数据目录 {issue.entry}：{issue.code} · {issue.message}</p>)}
      <details className="execution-details"><summary>运行详情 · 版本与步骤（已读取 {steps.items.length} 条状态）</summary>
      <code>{executionId}</code>
      <div className="result-summary"><div><span>资料版本</span><code>{execution.binding?.materialRevisionId || '未绑定'}</code></div>
        <div><span>代码 / 输入</span><code>{execution.binding?.codeFingerprint?.slice(0, 12) || '—'} / {execution.binding?.inputFingerprint?.slice(0, 12) || '—'}</code></div>
        <div><span>快照校验</span><StatusBadge value={execution.snapshotVerified ? 'pass' : 'inconclusive'} /></div><div><span>工作流 attempt</span><code>{execution.workflowAttemptId || '未形成'}</code></div></div>
      <StepHistory steps={steps.items}/>
        {steps.nextCursor && <Button onClick={() => void moreExecutionItems('steps', steps.nextCursor!)}>后续步骤</Button>}
      </details>
      <section><div className="detail-title"><h3>{nativeCall?(report?'再次核验范围':'确认核验范围'):'已提交数据'}</h3>
        {nativeCall && <Button variant="default" disabled={!!pending || executing || needsSelection || !execution.workflowAttemptId} onClick={() => void assess()}>{pending || '核验所选数据'}</Button>}
      </div>
      {nativeCall&&<p className="hint">{uniqueScope?'已选中每个数据集唯一的完整记录，确认后再生成报告。':`已选 ${choices.length} 个数据集。每组选择一次运行，未选的记录不参与本次核验。`}</p>}
        {datasets.items.map(item => <div className="result-row" key={JSON.stringify([item.datasetId,item.attemptId])}><strong>{item.datasetId}</strong><span>{item.attemptId.slice(0, 14)} · {item.committedRecords} 条 / {item.committedBatches} 批</span><StatusBadge value={item.status} />
          {item.diagnostic && <small>{item.diagnostic.code} · {item.diagnostic.message}</small>}
          <Button disabled={!!item.diagnostic} onClick={() => void openDataset(item)}>查看数据</Button>{nativeCall && <Button disabled={!!item.diagnostic || executing} aria-pressed={scopeSelection[item.datasetId]===item.attemptId} className={scopeSelection[item.datasetId] === item.attemptId ? 'selected' : ''} onClick={() => selectDatasetAttempt(item)}>用于验收</Button>}</div>)}
        {datasets.nextCursor && <Button onClick={() => void moreExecutionItems('datasets', datasets.nextCursor!)}>后续数据集</Button>}
        {activeDataset && <div className="result-data"><h4>{activeDataset.datasetId} · {activeDataset.attemptId}</h4><p className="hint">原件按批次有界读取；真实 null 与缺失字段在记录中分别标识。</p>
          <div className="button-row">{batches.items.map(item => <Button key={item.batchId} className={batch?.batchId === item.batchId ? 'selected' : ''} onClick={() => void openBatch(item)}>{item.batchId.slice(0, 15)} · {item.recordCount} 条 · {item.contentHash.slice(0, 10)}</Button>)}
          {batches.nextCursor && <Button onClick={() => void moreBatches(batches.nextCursor!)}>后续批次</Button>}</div>
          {batch && <><RecordPreview records={records.items}/><JsonView value={records.items} />{records.nextCursor && <Button onClick={() => void moreRecords(records.nextCursor!)}>后续记录</Button>}</>}
        </div>}
      </section><section>
        <p className="hint">机器总评只汇总已配置检查。格式、来源内容、脚本声明、人工判定和版本分别记录；批次提交完整不能证明自然语言“全部订单”。候选资料版本不表示人已批准。</p>
        <div className="report-switcher"><h4>已保存报告</h4>{!savedReports.items.length&&<span className="hint">暂无</span>}<div className="button-row">{savedReports.items.map(item => <Button key={item.reportId} className={reportRef.current === item.reportId ? 'selected' : ''} onClick={() => void openSavedReport(item.reportId)}>{item.reportId.slice(0, 16)} · {item.overall || '待读取'}</Button>)}
          {savedReports.nextCursor && <Button onClick={() => void moreSavedReports(savedReports.nextCursor!)}>后续报告</Button>}</div></div>
        {assessment && <details className="report-context" aria-label="当前查看的报告"><summary>当前查看报告 · 版本与数据范围</summary><code>{assessment.reportId}</code>
          {report ? <><span>固定资料版本 <code>{report.binding?.materialRevisionId || execution.binding?.materialRevisionId || '未提供'}</code></span><div aria-label="本报告数据集范围"><strong>本报告的数据集与 attempt</strong>{reportDatasets.items.length ? reportDatasets.items.map((item, index) => <p key={index}><code>{item.identity?.datasetId || '未提供'} / {item.identity?.attemptId || '未提供'}</code></p>) : <p>报告未列出数据集范围</p>}{reportDatasets.nextCursor && <p>仍有后续范围，请在数据集验收摘要中继续读取</p>}</div></> : null}
          <p className="hint">此处显示已保存报告的范围；上方选择仅用于下一次验收。</p></details>}
        {report && <><div className="result-summary"><div><span>已配置检查总评</span><StatusBadge value={report.overall} /></div><div><span>批次与分页检查</span><StatusBadge value={report.coverage} /></div><div><span>资料</span>{report.materialStatus === 'candidate' ? '候选版本' : report.materialStatus || '未提供'}</div><div><span>版本</span><StatusBadge value={report.version?.verdict || 'inconclusive'} /></div></div>
          {report.reasons?.map((reason: string, index: number) => <p key={index} className="notice">{reason}</p>)}
          <div className="result-requirements">{requirements.items.map(item => <article key={item.requirementId} className="requirement-report"><div className="detail-title"><h3>{item.materialContext?.description || item.requirementId}</h3><StatusBadge value={item.verdict} /></div>
            <p className="hint">固定需求 {item.requirementId} · {coverageText(item.businessCoverage)}</p>
            {!item.materialContext&&<p className="hint">旧报告未保存需求定位摘要；可在本实例的运行控制界面按本次固定执行重新验收追加新报告，旧报告保持不变。</p>}
            <div className="result-summary"><div><span>批次与分页检查</span>{item.coverage}</div><div><span>格式</span><StatusBadge value={item.schemaVerdict} /></div><div><span>来源</span><StatusBadge value={item.sourceVerdict} /></div><div><span>人工</span>{item.humanReviews?.length || 0} 条</div></div>
            {item.materialContext?.fields.map(field => <div className="result-field-source" key={field.id}><strong>{field.name}</strong>{field.example ? <Button disabled={!actionable} onClick={() => void openSource({ position:field.example!.anchor,...(field.target?{target:field.target}:{}),label:`需求示例 · ${field.name} · ${field.example!.title}`,detail:`固定版本 ${report.binding?.materialRevisionId || execution.binding?.materialRevisionId}；${field.example!.notes}。此例证说明含义，不是每次运行的预期常量。` })}>需求示例：{field.example.title}</Button> : <span> · 固定资料未绑定保存点示例</span>}{!nativeCall && field.example && <small> 来源录制 {field.example.anchor.recordingId} · 文档 {field.example.anchor.documentId} · 事件 #{field.example.anchor.eventSeq}；查看来源需本连接的历史回放授权</small>}</div>)}
            {item.fieldDiagnostics?.map((detail,index) => <div className="result-check" key={index}><strong>{item.materialContext?.fields.find(field=>field.id===detail.fieldId)?.name || detail.fieldId}</strong> · 实体 {valueText(detail.entity)}<br/>
              {detail.code==='value-mismatch'||detail.code==='value-match' ? <>原文 {valueText(detail.rawText)} → 按 {detail.interpretation==='plain-decimal-v1'?'纯十进制 v1':'精确文本'} 应得 {valueText(detail.expected)}；实际 {valueText(detail.actual)}。</> : <>{detail.reason} 实际 {valueText(detail.actual)}；{detail.code==='source-insufficient'?'请补齐本次来源后重新执行，当前没有可确认的期望值。':'请检查实现映射与输出类型。'}</>}
              {detail.target&&detail.sourceRef&&<Button disabled={!actionable} onClick={()=>inspect(detail)}>本次验证来源</Button>}
              <details><summary>诊断身份与规则</summary><JsonView value={detail}/></details></div>)}
            {item.diagnosticsTruncated&&<p className="notice">行诊断达到显示预算；判定仍检查所有已读取记录。请按数据集和批次读取后续记录。</p>}
            {item.checks?.map((check, index) => <p key={index} className="result-check"><StatusBadge value={check.verdict} /> {check.name}：{check.reason}</p>)}
            <details><summary>来源与脚本声明</summary><JsonView value={{ evidence: item.evidence, scriptAssertions: item.scriptAssertions, humanReviews: item.humanReviews }} /></details>
          </article>)}{requirements.nextCursor && <Button onClick={() => void moreReport('requirements', requirements.nextCursor!)}>后续需求</Button>}</div>
          <details><summary>数据集验收摘要</summary><JsonView value={reportDatasets.items} />{reportDatasets.nextCursor && <Button onClick={() => void moreReport('datasets', reportDatasets.nextCursor!)}>后续摘要</Button>}</details>
          {nativeCall && <div className="human-review"><h3>人工判定</h3><p className="review-target" aria-label="人工判定目标">将追加到报告 <code>{assessment?.reportId}</code></p><p className="hint">判定追加到固定执行、资料版本和 attempt；不能覆盖机器失败。切换报告会清空尚未提交的判定。</p>
            <fieldset className="review-form" disabled={pendingWrite.current?.reportId === assessment?.reportId}>
            <div className="review-inputs"><label>需求<NativeSelect value={reviewId} onChange={event => setReviewId(event.target.value)}><option value="">选择需求</option>{requirements.items.map(item => <option key={item.requirementId} value={item.requirementId} title={item.requirementId}>{item.materialContext?.description || item.requirementId}</option>)}</NativeSelect></label>
              <label>判断<NativeSelect value={decision} onChange={event => setDecision(event.target.value as typeof decision)}><option value="accept">接受</option><option value="reject">拒绝</option><option value="exception">例外接受</option></NativeSelect></label></div>
            <label>理由<Textarea value={reason} onChange={event => setReason(event.target.value)} /></label><Button disabled={!requirements.items.some(item => item.requirementId === reviewId) || !reason.trim() || !!pending} onClick={() => void review()}>保存人工判定</Button></fieldset>{reviewError && <p className="error-inline" role="alert">{reviewError}</p>}{notice && <p className="notice" role="status">{notice}</p>}</div>}
        </>}
      </section>
    </>}
  </div>;
}
