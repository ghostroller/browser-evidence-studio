import { EDITOR_COLLECTION_BYTES } from '@/contracts/browser-materials';
import { EDITOR_SNAPSHOT_VERSION, decodeEditorSnapshot, emptyEditorSnapshot, encodeEditorSnapshot, preserveEditorSnapshot, type EditorPart, type EditorSnapshot } from '../lib/editor-snapshot';
import { buildMaterialEdits } from '../lib/material-edits';
import type { DraftSummary, RevisionSummary, MaterialEdit, MaterialEntityCollection } from '@/contracts/workbench-project';
import { useWorkbenchClient, scopedWorkbenchCall, type ScopedWorkbenchCall } from '../lib/workbench-client';
import { electronMaterialClient, scopedMaterialCall, type MaterialWorkbenchClient } from '../lib/material-workbench-client';
import React, { useCallback, useMemo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CheckpointCard, MaterialAnnotation, MaterialDifference, MaterialField, MaterialRequirement } from '@/contracts/materials';
import { sameReplayPosition, type HistoricalTarget, type ReplayPosition, type SourceNode } from '@/contracts/recording';
import type { WorkspaceView } from '@/contracts/workspace';
import type { DataRule, FieldSourceProof } from '@/contracts/workflow';
import type { SelectionReceipt, SelectionRequest } from '@/renderer/selection-session';
import { X } from 'lucide-react';
import { IconButton } from './ui/icon-button';
import { MaterialArchivePanel, type ArchiveExitGuard, type ArchiveListState } from './material-archive';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { Label } from './ui/label';
import { NativeSelect } from './ui/native-select';

type Collection = 'requirements' | 'fields' | 'checkpoints' | 'annotations' | 'recordingRefs';
type Page<T> = { items: T[]; nextCursor?: string; outputTruncated: boolean };
type Draft = { name?: string; hidden?: boolean; current?: boolean; taskBrief?: { objective: string; scope: string }; draftId: string; draftRevision: number; baseRevisionId?: string; status?: string; counts?: Record<string, number> };
type Revision = { displayNumber?: number; name?: string; revisionId: string; contentHash: string; status?: string; createdAt?: string };
type Edit = MaterialEdit;
const COLLECTIONS: Collection[] = ['requirements', 'fields', 'checkpoints', 'annotations', 'recordingRefs'];
const empty = (): Record<Collection, Page<any>> => ({ requirements: { items: [], outputTruncated: false }, fields: { items: [], outputTruncated: false },
  checkpoints: { items: [], outputTruncated: false }, annotations: { items: [], outputTruncated: false }, recordingRefs: { items: [], outputTruncated: false } });
const newId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
const unique = (values: string[]) => [...new Set(values)];
const endedCapture = (value: any) => !value || ['not-captured','source-expired','interrupted'].includes(value.stage);
const locksEditor = (value: any) => !endedCapture(value) && !value.paused;
function captureMessage(stage: unknown) {
  switch (stage) {
    case 'interrupted': return '采集已中断，原操作已保留。可以重新选择或新增保存点。';
    case 'source-expired': return '原页面已变化，请重新选择。原操作已保留。';
    case 'not-captured': return '尚未取得原件，可以重新选择。';
    case 'receipt-saved': return '原件已保存，关联尚未完成。重试不会重复采集。';
    case 'associated': return '原件已关联到保存点。';
    case 'acquiring': return '正在采集原件，请稍后查询进度。';
    default: return '采集结果暂时无法确认，请先查询原操作。';
  }
}

/** A bounded, version-aware editor. Every mutation is checked against B's draftRevision. */
type MaterialWorkbenchProps = {
  transitionRef?: React.MutableRefObject<(()=>Promise<boolean>)|null>; recordingGuardRef?: ArchiveExitGuard; view?: WorkspaceView; recordingArchive?: React.ReactNode; onEditWorkspace?():void; onStartRecording?():Promise<void>;
  projectId: string; recordingId?: string; position?: ReplayPosition | null; selectedTarget?: SelectionReceipt | null;
  captureDisabled?:boolean; quickMark?:boolean; onMarking?(active:boolean):void; live?:boolean; liveScope?:{pageId:string;generation:number;leaseEpoch:number}; liveSelection?:any; onLiveSelect?(selectionId:string):Promise<void>; onCancelLive?():Promise<void>; onPublished?(id:string):void;
  onOpenReplay(position: ReplayPosition): void; onSelectTarget(request: SelectionRequest): void;
  historicalSelection?: boolean; client?: MaterialWorkbenchClient; writable?: boolean; refreshToken?: number; onBusyChange?(busy: boolean): void;
};
export function MaterialWorkbench(props: MaterialWorkbenchProps) {
  return props.client ? <MaterialWorkbenchEditor {...props} client={props.client}/> : <ElectronMaterialWorkbench {...props}/>;
}
function ElectronMaterialWorkbench(props: MaterialWorkbenchProps) {
  const native = useWorkbenchClient();
  const client = useMemo(() => electronMaterialClient(native), [native]);
  const nativeCall = useMemo(() => scopedWorkbenchCall(native, { projectId: props.projectId }), [native, props.projectId]);
  return <MaterialWorkbenchEditor {...props} client={client} nativeCall={nativeCall}/>;
}
function MaterialWorkbenchEditor({ projectId, recordingId, position, selectedTarget, onOpenReplay, onSelectTarget, captureDisabled = false, quickMark=false, onMarking, live, liveScope, liveSelection, onLiveSelect, onCancelLive, onPublished, view = 'checkpoints', recordingArchive, onEditWorkspace, onStartRecording, transitionRef, recordingGuardRef, client, nativeCall, historicalSelection = false, writable = true, refreshToken, onBusyChange }: MaterialWorkbenchProps & { client: MaterialWorkbenchClient; nativeCall?: ScopedWorkbenchCall<{ projectId: string }> }) {
  const storage = client.storage;
  const [unknownEdit, setUnknownEdit] = useState(false);
  const [verifiedResult, setVerifiedResult] = useState<{ draft: Draft; pages: Record<Collection, Page<any>> } | null>(null);
  const unknownEditRef = useRef(false);
  const editable = () => writable && client.canEdit() && !unknownEditRef.current;
  const callNative = useMemo(() => ((...args: Parameters<ScopedWorkbenchCall<{ projectId: string }>>) => {
    if (!nativeCall) throw new Error('此操作需要 Electron 工作台。');
    return nativeCall(...args);
  }) as ScopedWorkbenchCall<{ projectId: string }>, [nativeCall]);
  const [drafts, setDrafts] = useState<Page<DraftSummary>>({ items: [], outputTruncated: false });
  const [revisions, setRevisions] = useState<Page<RevisionSummary>>({ items: [], outputTruncated: false });
  const [listState, setListState] = useState<ArchiveListState>({ status: 'loading' });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pages, setPages] = useState(empty);
  const entityCache = useRef<Record<string, Record<string, any>>>({});
  const [, renderEntities] = useState(0);
  const [editor, setEditor] = useState<'summary'|'card'|'field'|'annotation'|'requirement'|'brief'>('summary');
  const [search, setSearch] = useState('');
  const [sourceFilter,setSourceFilter]=useState('');
  const ownerIds=useRef<Record<string,string[]>>({});
  const [briefObjective, setBriefObjective] = useState('');
  const [briefScope, setBriefScope] = useState('');

  const [catalog, setCatalog] = useState<import('@/contracts/workspace').MaterialCatalog|null>(null);
  const [discardPrompt,setDiscardPrompt]=useState(false);
  const directoryWrite=useRef<Promise<void>|null>(null);
  const copyingDraft=useRef(new Set<string>());
  const publication=useRef<{draftId:string;draftRevision:number;operationId:string}|null>(null);
  const [archiveName, setArchiveName] = useState('');
  const [archivePrompt, setArchivePrompt] = useState(false);
  const [archiveImpact, setArchiveImpact] = useState<string[]>([]);
  const entity = <T,>(collection: Collection, id: string): T|undefined => entityCache.current[collection]?.[id] as T|undefined;
  const cacheItems = (collection: Collection, values: any[]) => { if(collection!=='recordingRefs') for(const item of values) { entityCache.current[collection] ??= {}; entityCache.current[collection][item.id] = item; } };

  const archiveExit = useRef<(() => boolean) | null>(null);
  const [viewedRevision,setViewedRevision]=useState<Revision|null>(null);
  const [viewedPages,setViewedPages]=useState(empty);
  const [cardId, setCardId] = useState('');
  const newCardAnchor=useRef<ReplayPosition|null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [kind, setKind] = useState<'observation' | 'requirement'>('observation');
  const [cardRequirementIds, setCardRequirementIds] = useState<string[]>([]);
  const [newCardRequirement, setNewCardRequirement] = useState('');
  const [requirementId, setRequirementId] = useState('');
  const [requirementReadState, setRequirementReadState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const requirementRequest = useRef(0);
  const restoringRequirementCache = useRef<{ key: string; raw: string; id: string; preserveInput: boolean } | null>(null);
  const requirementReadStateRef = useRef<'idle' | 'loading' | 'failed'>('idle');
  const setRequirementRead = (value: 'idle' | 'loading' | 'failed') => { requirementReadStateRef.current = value; setRequirementReadState(value); };
  const invalidateRequirementRead = () => {
    ++requirementRequest.current;
    // Abandoning an unconfirmed choice cannot turn that identity into a
    // confirmed shared requirement when the next editor reuses this state.
    if(requirementReadStateRef.current!=='idle'){restoringRequirementCache.current=null;setRequirementId('');setRequirementDescription('');setRulesJson('[]');}
    setRequirementRead('idle');
  };
  const [requirementDescription, setRequirementDescription] = useState('');
  const [rulesJson, setRulesJson] = useState('[]');
  const [fieldId, setFieldId] = useState('');
  const [fieldName, setFieldName] = useState('');
  const [fieldDescription, setFieldDescription] = useState('');
  const [fieldDataset, setFieldDataset] = useState('records');
  const [confirmClear,setConfirmClear]=useState(false);
  const [bindingAction,setBindingAction]=useState<EditorSnapshot['bindingAction']>('keep');
  const [liveIntent,setLiveIntent]=useState<string|null>(null);
  const liveScopeRef=useRef(liveScope);
  const quickSelection=useRef<string|null>(null);
  useLayoutEffect(()=>{onMarking?.(!!liveIntent);return ()=>onMarking?.(false);},[onMarking,liveIntent]);
  const [webSample,setWebSample]=useState<SelectionReceipt|null>(null);
  const liveRequest=useRef(0);
  const retryCapture=useRef<any>(null);
  const [retryVersion,setRetryVersion]=useState(0);
  const [recoveryOperations,setRecoveryOperations]=useState<any[]>([]);
  const setRetryCapture=(value:any)=>{retryCapture.current=value;setRetryVersion(version=>version+1);};
  const consumedSample=useRef('');
  const dirty=useRef(new Set<EditorPart>());
  const editorActivity=useRef(0);
  const cacheConflict=useRef<number|null>(null);
  const protectedCache=useRef(new Map<string,{raw:string;retainedKey:string|null}>());
  const markDirty=(part:EditorPart)=>{if(editable()){++editorActivity.current;dirty.current.add(part);}};
  const [fieldPath, setFieldPath] = useState('');
  const [fieldPolicy, setFieldPolicy] = useState<MaterialField['sourcePolicy']>('any-evidenced');
  const [fieldValueType, setFieldValueType] = useState<NonNullable<MaterialField['valueType']> | ''>('');
  const [sourceProofJson, setSourceProofJson] = useState('');
  const [technicalDirty,setTechnicalDirty]=useState(false);
  const [fieldTarget, setFieldTarget] = useState<HistoricalTarget | null>(null);
  const [fieldCheckpointId,setFieldCheckpointId]=useState('');
  const [fieldAnnotationId, setFieldAnnotationId] = useState('');
  const [annotationId, setAnnotationId] = useState('');
  const [annotationTarget, setAnnotationTarget] = useState<HistoricalTarget | null>(null);
  const [annotationText, setAnnotationText] = useState('');
  const [interpretation, setInterpretation] = useState<MaterialAnnotation['interpretation']>('observed');
  const [pending, setPending] = useState('');
  const [bootstrapPending, setBootstrapPending] = useState(!!projectId);
  const bootstrapContext = useRef({ projectId, complete: !projectId });
  if (bootstrapContext.current.projectId !== projectId) bootstrapContext.current = { projectId, complete: !projectId };
  const preparingProject = !!projectId && !bootstrapContext.current.complete;
  // Report only this mounted editor's state; no cleanup writes can clear a
  // successor's busy state during session replacement. React setters are stable.
  useLayoutEffect(() => { onBusyChange?.(preparingProject || bootstrapPending || !!pending || !!liveIntent || unknownEdit); }, [onBusyChange, preparingProject, bootstrapPending, pending, liveIntent, unknownEdit]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cardListOpen, setCardListOpen] = useState(true);
  const fieldEditorRef=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    if(editor!=='field'||!fieldTarget||pending||liveIntent||view!=='checkpoints')return;
    fieldEditorRef.current?.scrollIntoView?.({block:'start',inline:'nearest'});
  },[editor,fieldTarget,!!pending,!!liveIntent,view]);
  useEffect(()=>{setCardListOpen(editor==='summary'||!cardId);},[editor,cardId]);
  const [mapping,setMapping]=useState<any>(null);
  const [conflict, setConflict] = useState<Draft | null>(null);
  const listRequest = useRef(0);
  const completedListRequest = useRef(0);
  const revisionRequest=useRef(0);
  const selectionRequest = useRef(0);
  const pendingSelection = useRef<(SelectionRequest & { action: 'set'|'append' }) | null>(null);
  const writeRequest = useRef(0);
  const pendingRef = useRef(false);
  const changingEditor = useRef(false);
  const activeSession=useRef(true);
  const scopeRef = useRef(projectId);
  scopeRef.current = projectId;
  const editorSession=useRef({projectId,sequence:0});
  if(editorSession.current.projectId!==projectId)editorSession.current={projectId,sequence:editorSession.current.sequence+1};
  const editorSessionId=editorSession.current.sequence;
  const catalogSession=useRef(-1);
  const ownsSession=()=>activeSession.current&&scopeRef.current===projectId&&editorSession.current.sequence===editorSessionId;
  const directoryAction=async(action:()=>Promise<void>)=>{
    // Blur commits precede the button they lead into. Preserve that order even
    // across IPC; a failed preceding rename must not start the queued copy.
    const next=(directoryWrite.current??Promise.resolve()).then(async()=>{if(ownsSession()&&editable())await action();});
    directoryWrite.current=next;
    try{await next;}finally{if(directoryWrite.current===next)directoryWrite.current=null;}
  };
  const draftRef = useRef<Draft | null>(null);
  const selectedDraft = (scope: string, token: number, id: string, revision?: number) => scopeRef.current === scope &&
    selectionRequest.current === token && draftRef.current?.draftId === id && (revision === undefined || draftRef.current.draftRevision === revision);
  const resetEditor = () => {
    invalidateRequirementRead();restoringRequirementCache.current=null;
    pendingSelection.current = null;liveRequest.current++;quickSelection.current=null;setWebSample(null);dirty.current.clear();cacheConflict.current=null;setRetryCapture(null);setRecoveryOperations([]);consumedSample.current='';setLiveIntent(null);setMapping(null);setBindingAction('keep');setTechnicalDirty(false);setConfirmClear(false);
    entityCache.current={};ownerIds.current={};setSourceFilter('');setEditor('summary');publication.current=null;
    newCardAnchor.current=null;setCardId(''); setTitle(''); setNotes(''); setKind('observation'); setCardRequirementIds([]);setNewCardRequirement('');
    setRequirementId(''); setRequirementDescription(''); setRulesJson('[]');
    setFieldId(''); setFieldName(''); setFieldDescription(''); setFieldDataset(''); setFieldPath('');
    setFieldPolicy('any-evidenced'); setFieldValueType(''); setSourceProofJson(''); setFieldTarget(null); setFieldCheckpointId('');setFieldAnnotationId('');
    setAnnotationId(''); setAnnotationTarget(null); setAnnotationText(''); setInterpretation('observed'); setConflict(null); setNotice('');
  };
  const currentSnapshot=(selected:Draft):EditorSnapshot=>({
    schemaVersion:EDITOR_SNAPSHOT_VERSION,projectId,draftId:selected.draftId,draftRevision:cacheConflict.current===-1?null:cacheConflict.current??selected.draftRevision,
    publication:publication.current,newCardAnchor:newCardAnchor.current,editor,briefObjective,briefScope,
    cardId,title,notes,kind,cardRequirementIds,newCardRequirement,requirementId,requirementDescription,rulesJson,
    fieldId,fieldName,fieldDescription,fieldDataset,fieldPath,fieldPolicy,fieldValueType,sourceProofJson,technicalDirty,fieldTarget,fieldCheckpointId,fieldAnnotationId,
    annotationId,annotationTarget,annotationText,interpretation,bindingAction,dirty:[...dirty.current],retryCapture:retryCapture.current,
  });
  const restoreSnapshot=(saved:EditorSnapshot)=>{
    publication.current=saved.publication;newCardAnchor.current=saved.newCardAnchor;setEditor(saved.editor);
    setBriefObjective(saved.briefObjective);setBriefScope(saved.briefScope);
    setCardId(saved.cardId);setTitle(saved.title);setNotes(saved.notes);setKind(saved.kind);setCardRequirementIds(saved.cardRequirementIds);setNewCardRequirement(saved.newCardRequirement);
    setRequirementRead(saved.requirementId?'loading':'idle');setRequirementId(saved.requirementId);setRequirementDescription(saved.requirementDescription);setRulesJson(saved.rulesJson);
    setFieldId(saved.fieldId);setFieldName(saved.fieldName);setFieldDescription(saved.fieldDescription);setFieldDataset(saved.fieldDataset);setFieldPath(saved.fieldPath);
    setFieldPolicy(saved.fieldPolicy);setFieldValueType(saved.fieldValueType);setSourceProofJson(saved.sourceProofJson);setTechnicalDirty(saved.technicalDirty);
    setFieldTarget(saved.fieldTarget);setFieldCheckpointId(saved.fieldCheckpointId);setFieldAnnotationId(saved.fieldAnnotationId);
    setAnnotationId(saved.annotationId);setAnnotationTarget(saved.annotationTarget);setAnnotationText(saved.annotationText);
    setInterpretation(saved.interpretation);setBindingAction(saved.bindingAction);dirty.current=new Set(saved.dirty);setRetryCapture(saved.retryCapture);
  };
  const persistSnapshot=(snapshot:EditorSnapshot,explicit=false)=>{
    const key=`bes.editor.${snapshot.projectId}.${snapshot.draftId}`,restoring=restoringRequirementCache.current;
    // Until the restored choice is independently read, even a failed bootstrap
    // must leave its original recovery bytes intact. No Promise enters the codec.
    if(!explicit&&restoring?.key===key&&requirementReadStateRef.current!=='idle'&&storage.getItem(key)===restoring.raw)return;
    const guard=protectedCache.current.get(key);
    if(guard&&storage.getItem(key)===guard.raw){
      if(!explicit)return;
      if(!guard.retainedKey||storage.getItem(guard.retainedKey)!==guard.raw)guard.retainedKey=preserveEditorSnapshot(storage,key,guard.raw,'corrupt');
      if(!guard.retainedKey)throw new Error('本机恢复记录尚无法隔离保留，存档操作未开始；请释放存储空间后重试。');
    }
    storage.setItem(key,encodeEditorSnapshot(snapshot));protectedCache.current.delete(key);
    storage.setItem(`bes.activeDraft.${snapshot.projectId}`,snapshot.draftId);
  };
  const autoSaveSnapshot = (snapshot: EditorSnapshot) => {
    try { persistSnapshot(snapshot); }
    catch { setNotice('本机未提交输入暂时无法持久化，请先保存草稿再退出。'); }
  };
  const call = useMemo(() => scopedMaterialCall(client, projectId), [client, projectId]);
  const refreshLists = useCallback(async (background = false) => {
    if(!ownsSession())return;
    const token = ++listRequest.current;
    // Allow successive browser notifications to make progress, but a manual
    // refresh or a confirmed write must supersede all previously started reads.
    if (!background) completedListRequest.current = token - 1;
    const current = () => ownsSession() && token > completedListRequest.current;
    setListState({ status: 'loading' });
    try { const [nextDrafts, nextRevisions] = await Promise.all([
      call('materialDrafts', { limit: 50, maxBytes: 24576 }), call('materialRevisions', { limit: 50, maxBytes: 24576 }),
    ]);
      await client.waitAfterWrite?.(nextRevisions);
      if (!current()) return;
      const nextCatalog = await call('materialCatalog');
      if (!current()) return;
      completedListRequest.current = token;
      catalogSession.current = editorSessionId;
      setCatalog(nextCatalog);
      setDrafts(nextDrafts);
      setRevisions(nextRevisions);
      setListState({ status: 'ready' });
    } catch (failure) {
      if (!current()) return;
      completedListRequest.current = token;
      setListState({ status: 'failed', error: String(failure) });
    }
  }, [call, client, editorSessionId]);
  const loadCollection = useCallback(async (selected: Draft, collection: Collection, token: number, cursor?: string) => {
    if(!ownsSession()||selectionRequest.current!==token)return;
    const result: Page<any> = await call('materialCollection', { kind: 'draft', draftId: selected.draftId, collection, cursor, limit: 50, maxBytes: EDITOR_COLLECTION_BYTES });
    if (!ownsSession() || selectionRequest.current !== token || draftRef.current?.draftId !== selected.draftId || draftRef.current.draftRevision !== selected.draftRevision) return;
    cacheItems(collection, result.items);
    setPages(current => ({ ...current, [collection]: cursor ? current[collection].nextCursor === cursor
      ? { ...result, items: [...current[collection].items, ...result.items] } : current[collection] : result }));
  }, [call, projectId, editorSessionId]);
  const openDraft = useCallback(async (id: string, preserve=false) => {
    if(!ownsSession()||(pendingRef.current&&!preserve))return;
    const token = ++selectionRequest.current;
    ++writeRequest.current; pendingRef.current = false; setPending('');
    draftRef.current = null; setDraft(null); setPages(empty()); setPending('读取工作副本'); if(!preserve){resetEditor();setViewedRevision(null);}
    let restoredRequirement:{id:string;preserveInput:boolean}|null=null;
    try { const selected: Draft = await call('materialDraft', { draftId: id });
      if (token !== selectionRequest.current || !ownsSession()) return;
      if(!preserve){
        const key=`bes.editor.${projectId}.${id}`,context={projectId,draftId:id,objective:selected.taskBrief?.objective,scope:selected.taskBrief?.scope};
        const raw=storage.getItem(key),restored=decodeEditorSnapshot(raw,context);
        if(restored.kind==='missing')restoreSnapshot(emptyEditorSnapshot(context));
        else if(restored.kind==='corrupt'){
          const prior=protectedCache.current.get(key);
          const retainedKey=prior?.raw===raw?prior.retainedKey:preserveEditorSnapshot(storage,key,restored.raw,'corrupt');
          protectedCache.current.set(key,{raw:restored.raw,retainedKey});
          restoreSnapshot(emptyEditorSnapshot(context));
          setNotice('本机编辑恢复记录损坏；原记录已保留，当前显示服务端草稿。新的未提交输入不会覆盖原记录，请及时保存修改。');
        }else{
          let retentionNotice='';
          if(restored.kind==='legacy'){
            const retainedKey=preserveEditorSnapshot(storage,key,raw!,'legacy');
            if(!retainedKey){
              protectedCache.current.set(key,{raw:raw!,retainedKey:null});
              retentionNotice='本机旧格式恢复记录暂时无法隔离保留；新的未提交输入不会自动保存，请先保存修改再退出。';
              setNotice(retentionNotice);
            }
          }
          restoreSnapshot(restored.snapshot);
          if(restored.snapshot.requirementId){restoredRequirement={id:restored.snapshot.requirementId,preserveInput:restored.snapshot.dirty.includes('requirement')};restoringRequirementCache.current={key,raw:raw!,...restoredRequirement};}
          if(restored.needsReview||restored.snapshot.draftRevision!==selected.draftRevision){
            cacheConflict.current=restored.snapshot.draftRevision??-1;setConflict(selected);
            setNotice(retentionNotice+'已恢复本机输入，但版本或缓存格式不同；请先读取当前修订并核对，再保存或发布。');
          }
        }
      }
      draftRef.current = selected; setDraft(selected);if(preserve){cacheConflict.current=null;setConflict(null);}else if(cacheConflict.current===null)setConflict(null);
      await Promise.all(COLLECTIONS.map(collection => loadCollection(selected, collection, token)));
      if(!ownsSession()||token!==selectionRequest.current)return;
      if(restoredRequirement)await loadRequirement(restoredRequirement.id,{preserveInput:restoredRequirement.preserveInput,restoring:true});
      if(!preserve&&nativeCall){
        const write=writeRequest.current;
        const recovery=await callNative('authoringRecovery',{draftId:id});
        if(token!==selectionRequest.current||write!==writeRequest.current||!ownsSession())return;
        if(!retryCapture.current&&recovery.items?.length){setRetryCapture(recovery.items[0]);setRecoveryOperations(recovery.items.slice(1));}
        else setRecoveryOperations((recovery.items??[]).filter((item:any)=>item.operationId!==retryCapture.current?.operationId));
        if(recovery.outputTruncated||recovery.warnings?.length)setError('采集恢复日志未完整读取；已保留原记录。'+(recovery.warnings??[]).join(' '));
      }
    } catch (failure) { if (token === selectionRequest.current && ownsSession()) {if(restoredRequirement)setRequirementRead('failed');setError(String(failure));} }
    finally { if(token===selectionRequest.current&&ownsSession())setPending(''); }
  }, [call, loadCollection, editorSessionId]);
  useEffect(() => { activeSession.current=true;++listRequest.current; ++selectionRequest.current; ++writeRequest.current; pendingRef.current = false;
    // A new project session must not inherit an old directory write or rejection.
    directoryWrite.current = null;setBootstrapPending(!!projectId);setCatalog(null);setArchivePrompt(false);setArchiveName('');setArchiveImpact([]);
    ++revisionRequest.current;setViewedRevision(null);setViewedPages(empty());
    draftRef.current = null; setDraft(null); setDrafts({ items: [], outputTruncated: false }); setRevisions({ items: [], outputTruncated: false });
    setPages(empty()); resetEditor(); setPending(''); setError(''); unknownEditRef.current=false;setUnknownEdit(false);setVerifiedResult(null);
    const bootstrap=selectionRequest.current;
    if(projectId)void call("workingMaterialDraft").then(async value=>{await client.waitAfterWrite?.(value);if(ownsSession()&&selectionRequest.current===bootstrap)return openDraft(value.draftId);}).catch(failure=>{if(ownsSession()&&selectionRequest.current===bootstrap)setError(String(failure));}).finally(()=>{if(ownsSession()){bootstrapContext.current.complete=true;setBootstrapPending(false);}});
    return () => { activeSession.current=false;++listRequest.current; ++selectionRequest.current; ++writeRequest.current; };
  }, [projectId, call, editorSessionId]);
  const archiveOpen = view === 'archives';
  const needsCatalog = archiveOpen || !!draft;
  useLayoutEffect(() => {
    setListState({ status: 'loading' });
    return () => { completedListRequest.current = ++listRequest.current; };
  }, [archiveOpen, projectId, client]);
  useEffect(() => {
    if (!projectId || !needsCatalog) return;
    if (archiveOpen) void refreshLists(true);
    else {
      // Only the current copy's display name is needed outside the archive.
      const token = ++listRequest.current;
      void call('materialCatalog').then(next => {
        if (token !== listRequest.current || !ownsSession()) return;
        catalogSession.current = editorSessionId;
        setCatalog(next);
      }).catch(failure => {
        if (token === listRequest.current && ownsSession()) setError(String(failure));
      });
    }
  }, [archiveOpen, needsCatalog, projectId, refreshLists, call, editorSessionId, refreshToken]);
  useEffect(()=>{
    if(!draft||draftRef.current?.draftId!==draft.draftId||scopeRef.current!==projectId)return;
    autoSaveSnapshot(currentSnapshot(draft));
  },[projectId,draft,cardId,title,notes,kind,cardRequirementIds,newCardRequirement,requirementId,requirementDescription,rulesJson,fieldId,fieldName,fieldDescription,fieldDataset,fieldPath,fieldPolicy,fieldValueType,sourceProofJson,fieldTarget,fieldCheckpointId,fieldAnnotationId,annotationId,annotationTarget,annotationText,interpretation,bindingAction,technicalDirty,retryVersion,editor,briefObjective,briefScope]);
  // Acquire a complete detached projection before adopting a new CAS baseline.
  // Any edit/selection in flight keeps both old input and its old revision.
  const refreshNeeded = useRef<number | undefined>(undefined);
  const refreshRead = useRef(0);
  useEffect(() => {
    if (client.host !== 'browser' || refreshToken === undefined || !writable || pendingRef.current || !draftRef.current || refreshNeeded.current === refreshToken) return;
    refreshNeeded.current=refreshToken;
    const selected=draftRef.current, token=selectionRequest.current, read=++refreshRead.current, activity=editorActivity.current;
    let live=true;
    void (async()=>{
      const fresh=await call('materialDraft',{draftId:selected.draftId});
      if(!live||!ownsSession()||read!==refreshRead.current||token!==selectionRequest.current||pendingRef.current)return;
      if(fresh.draftRevision===selected.draftRevision)return;
      const values=await Promise.all(COLLECTIONS.map(async collection=>[collection,await call('materialCollection',{kind:'draft',draftId:selected.draftId,collection,limit:50,maxBytes:EDITOR_COLLECTION_BYTES})] as const));
      // Collections are separate bounded reads. Recheck the summary after all of
      // them so no mixed projection becomes an edit baseline during another write.
      const verified=await call('materialDraft',{draftId:selected.draftId});
      if(!live||!ownsSession()||read!==refreshRead.current||token!==selectionRequest.current||pendingRef.current||draftRef.current?.draftRevision!==selected.draftRevision)return;
      if(verified.draftRevision!==fresh.draftRevision||editorActivity.current!==activity||dirty.current.size||publication.current||unknownEditRef.current){
        if(dirty.current.size)cacheConflict.current=selected.draftRevision;
        setConflict(verified);setNotice('资料已在服务端更新；本页输入和原修订保留，请读取新修订并核对后再保存。');
        return;
      }
      // No awaits after this point: draft identity, collections and clean editor
      // values enter React's same batch. Missing objects are not retained in cache.
      const projection={...empty(),...Object.fromEntries(values)};
      entityCache.current={};ownerIds.current={};
      for(const collection of COLLECTIONS)cacheItems(collection,projection[collection].items);
      draftRef.current=fresh;setDraft(fresh);setPages(projection);
      const selectedCard=entity<CheckpointCard>('checkpoints',cardId);
      setCardId(selectedCard?.id??'');setTitle(selectedCard?.title??'');setNotes(selectedCard?.notes??'');setKind(selectedCard?.kind??'observation');setCardRequirementIds(selectedCard?.requirementIds??[]);
      const requirement=entity<MaterialRequirement>('requirements',requirementId);
      setRequirementId(requirement?.id??'');setRequirementDescription(requirement?.description??'');setRulesJson(JSON.stringify(requirement?.rules??[],null,2));
      const field=entity<MaterialField>('fields',fieldId);
      setFieldId(field?.id??'');setFieldName(field?.name??'');setFieldDescription(field?.description??'');setFieldDataset(field?.dataset??'records');setFieldPath(field?.outputPath??'');setFieldPolicy(field?.sourcePolicy??'any-evidenced');setFieldValueType(field?.valueType??'');setSourceProofJson(field?.sourceProof?JSON.stringify(field.sourceProof,null,2):'');setFieldTarget(field?.target??null);setFieldCheckpointId(field?.checkpointId??'');setFieldAnnotationId(field?.annotationId??'');
      const annotation=entity<MaterialAnnotation>('annotations',annotationId);
      setAnnotationId(annotation?.id??'');setAnnotationTarget(annotation?.target??null);setAnnotationText(annotation?.text??'');setInterpretation(annotation?.interpretation??'observed');
      setBriefObjective(fresh.taskBrief?.objective??'');setBriefScope(fresh.taskBrief?.scope??'');renderEntities(value=>value+1);
    })().catch(failure=>{if(live&&ownsSession())setError(String(failure));});
    return()=>{live=false;};
  },[refreshToken,writable,pending,draft?.draftId,call]);
  const inspectUncertainResult=async()=>{
    const selected=draftRef.current,token=selectionRequest.current;
    if(!selected||!writable||!client.canEdit())return;
    try{
      const authoritative=await call('materialDraft',{draftId:selected.draftId});
      const values=await Promise.all(COLLECTIONS.map(async collection=>[collection,await call('materialCollection',{kind:'draft',draftId:selected.draftId,collection,limit:50,maxBytes:EDITOR_COLLECTION_BYTES})] as const));
      const checked=await call('materialDraft',{draftId:selected.draftId});
      if(checked.draftRevision!==authoritative.draftRevision)throw new Error('核验期间资料再次更新，请重新读取服务器结果。');
      if(ownsSession()&&selectionRequest.current===token)setVerifiedResult({draft:authoritative,pages:{...empty(),...Object.fromEntries(values)}});
    }catch(failure){if(ownsSession())setError(String(failure));}
  };
  const acceptVerifiedResult=async()=>{
    if(!verifiedResult||!writable||!client.canEdit())return;
    // Retain a pending publication identity while discarding only edit input.
    const receipt=publication.current,id=verifiedResult.draft.draftId;
    storage.removeItem(`bes.editor.${projectId}.${id}`);resetEditor();publication.current=receipt;
    unknownEditRef.current=false;setUnknownEdit(false);setVerifiedResult(null);setError('');
    await openDraft(id,true);
    setNotice('已读取当前工作副本；旧请求未重放。请检查内容后继续编辑。');
  };
  useEffect(() => {
    if (!selectedTarget) return;
    const request=pendingSelection.current, received=selectedTarget.request, selected=draftRef.current;
    if(!request||!selected)return;
    if(request.selectionId!==received.selectionId||request.projectId!==projectId||request.projectId!==received.projectId||
      request.draftId!==selected.draftId||request.draftId!==received.draftId||request.expectedDraftRevision!==selected.draftRevision||
      request.expectedDraftRevision!==received.expectedDraftRevision||request.checkpointId!==cardId||request.checkpointId!==received.checkpointId||
      request.purpose!==received.purpose||request.annotationId!==received.annotationId||request.fieldId!==received.fieldId||
      !sameReplayPosition(request.anchor,received.anchor)||!sameReplayPosition(request.anchor,selectedTarget.target.position)||
      request.annotationId!==(annotationId||undefined)&&request.purpose==='annotation'||request.fieldId!==(fieldId||undefined)&&request.purpose==='field')return;
    pendingSelection.current=null;
    if(request.purpose==='annotation'){markDirty('annotation');setAnnotationTarget(selectedTarget.target);}
    else {setWebSample(selectedTarget);markDirty('field');setEditor('field');setFieldTarget(selectedTarget.target);setFieldCheckpointId(request.checkpointId);setBindingAction(request.action);setFieldAnnotationId('');}
  }, [selectedTarget]);
  const beginSelection=(purpose:'annotation'|'field',action:'set'|'append'='set')=>{
    const selected=draftRef.current, card=entity<CheckpointCard>('checkpoints',cardId);
    if(!selected||!card){setError('先打开草稿并选择历史卡片。');return;}
    const request:SelectionRequest={selectionId:crypto.randomUUID(),projectId,draftId:selected.draftId,expectedDraftRevision:selected.draftRevision,
      checkpointId:card.id,anchor:card.anchor,purpose,...(purpose==='annotation'&&annotationId?{annotationId}:{}),...(purpose==='field'&&fieldId?{fieldId}:{})};
    pendingSelection.current={...request,action};setError('');onSelectTarget(request);
  };
  const mutate = async (edits: Edit[], message: string, expected = draftRef.current, onSaved?: (draft: Draft) => void): Promise<Draft|null> => {
    // Snapshot saves already own the write lock through preparation and reread.
    if (!editable() || !ownsSession() || !expected || (pendingRef.current&&!onSaved) || draftRef.current?.draftId !== expected.draftId || draftRef.current.draftRevision !== expected.draftRevision) return null;
    pendingRef.current = true;
    const scope = projectId, selection = selectionRequest.current, write = ++writeRequest.current;
    const activeWrite = () => ownsSession() && selectionRequest.current === selection && write === writeRequest.current && draftRef.current?.draftId === expected.draftId;
    const current = () => activeWrite() && draftRef.current?.draftRevision === expected.draftRevision;
    setPending('保存资料'); setError(''); setConflict(null);
    let editCommitted=false;
    try {
      const result = await call('editMaterialDraft', { draftId: expected.draftId, expectedDraftRevision: expected.draftRevision, edits });
      if (!current()) return null;
      if (result.status === 'conflict') { setConflict(result.current); setError(`草稿已由其他操作更新：本地修订 ${expected.draftRevision}，当前修订 ${result.current.draftRevision}。请重新读取后再编辑。`); return null; }
      editCommitted=true;draftRef.current = result.draft; setDraft(result.draft); setNotice(message); setPages(empty());
      onSaved?.(result.draft);
      await client.waitAfterWrite?.(result);if(!activeWrite())return null;
      await Promise.all(COLLECTIONS.map(collection => loadCollection(result.draft, collection, selection)));
      for (const [collection, id] of [['checkpoints', cardId], ['fields', fieldId], ['requirements', requirementId], ['annotations', annotationId]] as const) {
        if (!id || !activeWrite()) continue;
        try { const value = await call('materialEntity', { kind:'draft', draftId:result.draft.draftId, collection, entityId:id }); if(activeWrite()&&value?.draftRevision===result.draft.draftRevision)cacheItems(collection,[value.item]); }
        catch (failure) { if (!edits.some(edit=>('id' in edit&&edit.id===id)||('checkpointId' in edit&&edit.operation==='remove-checkpoint'&&edit.checkpointId===id))) throw failure; delete entityCache.current[collection]?.[id]; }
      }
      if (activeWrite() && result.focus?.collection==='checkpoints') {
        const value=await call('materialEntity',{kind:'draft',draftId:result.draft.draftId,collection:'checkpoints',entityId:result.focus.id});
        if(activeWrite()){cacheItems('checkpoints',[value.item]);setCardId(value.item.id);setTitle(value.item.title);setNotes(value.item.notes);setKind(value.item.kind);setCardRequirementIds(value.item.requirementIds);setEditor('card');}
      }
      renderEntities(value=>value+1);
      return ownsSession() && selectionRequest.current === selection && write === writeRequest.current ? result.draft : null;
    } catch (failure) { if (activeWrite()) {
      if (client.host === 'browser' && (editCommitted || (failure as { resultUncertain?: boolean })?.resultUncertain)) {
        unknownEditRef.current=true;setUnknownEdit(true);setVerifiedResult(null);
        setError(editCommitted?'保存已完成，但资料回读失败。旧请求不会重复提交，请读取服务器结果并核验后继续。':'结果待确认：保存请求可能已经完成。不会自动重试，也不会用新修订重复复制保存点。请读取服务器结果并核验后再继续。');
      } else setError(String(failure));
    } return null; }
    finally { if (!onSaved && activeWrite()) { pendingRef.current = false; setPending(''); } }
  };
  const card = entity<CheckpointCard>('checkpoints',cardId);
  const prepareEditorTransition=(capture=false)=>saveEditor(undefined,false,capture?new Set([...dirty.current].filter(part=>['card','link','annotation'].includes(part))):undefined);
  const changeEditor=async(change:()=>void|Promise<void>)=>{
    if(!editable()||pendingRef.current||changingEditor.current||!ownsSession())return;
    if(liveIntent||locksEditor(retryCapture.current)){setError('请先完成或取消当前选择，再切换编辑对象。');return;}
    ++editorActivity.current;changingEditor.current=true;
    try{
      if(dirty.current.size&&!await prepareEditorTransition())return;
      if(!ownsSession())return;
      invalidateRequirementRead();setPending('读取编辑对象');await change();
    }catch(failure){if(ownsSession())setError(String(failure));}
    finally{changingEditor.current=false;if(ownsSession())setPending('');}
  };
  const readEntity = async <T,>(collection: MaterialEntityCollection, id: string): Promise<T> => {
    const selected=draftRef.current, token=selectionRequest.current;
    if(!selected)throw new Error('工作副本尚未准备');
    const value=await call('materialEntity',{kind:'draft',draftId:selected.draftId,collection,entityId:id});
    if(!ownsSession()||selectionRequest.current!==token||draftRef.current?.draftRevision!==selected.draftRevision)throw new Error('编辑上下文已切换');
    if(value.draftRevision!==selected.draftRevision)throw new Error('资料已更新，请重新读取工作副本');
    cacheItems(collection,[value.item]);if(collection==='fields')ownerIds.current[id]=value.ownerRequirementIds??[];renderEntities(value=>value+1);return value.item as T;
  };
  const selectCard = (id: string) => changeEditor(async()=>{
    const item=await readEntity<CheckpointCard>('checkpoints',id);
    await Promise.all(item.requirementIds.map(id=>readEntity<MaterialRequirement>('requirements',id)));
    pendingSelection.current=null;
    setCardId(item.id);setTitle(item.title);setNotes(item.notes);setKind(item.kind);setCardRequirementIds(item.requirementIds);setNewCardRequirement('');
    setAnnotationId('');setAnnotationTarget(null);setAnnotationText('');setEditor('summary');
  });
  const currentRequirements = Object.values(entityCache.current.requirements??{}) as MaterialRequirement[];
  const loadRequirement = async (id: string, options: { preserveInput?: boolean; restoring?: boolean } = {}): Promise<boolean> => {
    const request = ++requirementRequest.current;
    const current = () => ownsSession() && requirementRequest.current === request;
    const restored=restoringRequirementCache.current?.id===id?restoringRequirementCache.current:null;
    const preserveInput=options.preserveInput??restored?.preserveInput??false;
    if(!restored)restoringRequirementCache.current=null;
    // Show the user's new choice immediately, but do not save its association
    // until that exact read has succeeded. Older automatic reads may still finish.
    setRequirementId(id); setRequirementRead(id ? 'loading' : 'idle'); setError('');
    if(!options.restoring&&!restored&&!preserveInput){setRequirementDescription('');setRulesJson('[]');}
    try {
      const selected = id ? await readEntity<MaterialRequirement>('requirements', id) : undefined;
      if (!current()) return false;
      if(!preserveInput){setRequirementDescription(selected?.description || '');setRulesJson(JSON.stringify(selected?.rules || [], null, 2));}
      restoringRequirementCache.current=null;setRequirementRead('idle');
      return true;
    } catch (failure) {
      if (current()) { setRequirementRead('failed'); setError(String(failure)); }
      return false;
    }
  };
  const selectRequirement=(id:string)=>{
    // A dirty field without an owner must be able to acquire one. Flushing it
    // before this selection would require precisely the identity being chosen.
    if(!requirementId&&id&&dirty.current.has('field')&&!dirty.current.has('requirement')){
      if(pendingRef.current||!ownsSession()||liveIntent||locksEditor(retryCapture.current))return;
      const owner=selectionRequest.current;
      void prepareEditorTransition(true).then(saved=>{if(saved&&ownsSession()&&selectionRequest.current===owner){pendingSelection.current=null;loadRequirement(id);}});return;
    }
    changeEditor(async()=>{pendingSelection.current=null;await loadRequirement(id);setFieldId('');setFieldName('');setFieldDescription('');setFieldDataset('');setFieldPath('');setFieldTarget(null);setFieldCheckpointId('');setFieldAnnotationId('');setSourceProofJson('');});
  };
  const selectField=(id:string)=>{
    const inferOwner=!dirty.current.has('requirement');
    changeEditor(async()=>{
      pendingSelection.current=null;const selected=id?await readEntity<MaterialField>('fields',id):undefined;
      const owners=ownerIds.current[id]??currentRequirements.filter(item=>item.fieldIds.includes(id)).map(item=>item.id);
      if(selected&&inferOwner){if(owners.length===1)await loadRequirement(owners[0]);else if(!owners.includes(requirementId))await loadRequirement('');}
      setEditor('field');setBindingAction('keep');setTechnicalDirty(false);setFieldId(selected?.id||'');setFieldName(selected?.name||'');setFieldDescription(selected?.description||'');setFieldDataset(selected?.dataset||'records');setFieldPath(selected?.outputPath||'');setFieldPolicy(selected?.sourcePolicy||'any-evidenced');setFieldValueType(selected?.valueType||'');setSourceProofJson(selected?.sourceProof?JSON.stringify(selected.sourceProof,null,2):'');setFieldTarget(selected?.target||null);setFieldCheckpointId(selected?.checkpointId||'');setFieldAnnotationId(selected?.annotationId||'');
    });
  };
  const allRecordingRefs = async (selected: Draft) => {
    let cursor: string | undefined;
    const result: string[] = [];
    do {
      const page: Page<string> = await call('materialCollection', { kind: 'draft', draftId: selected.draftId, collection: 'recordingRefs', cursor, limit: 100, maxBytes: 24576 });
      result.push(...page.items); cursor = page.nextCursor;
      if (result.length > 2000) throw new Error('录制引用超过编辑上限。');
    } while (cursor);
    return result;
  };
  const selectedRequirement = currentRequirements.find(item => item.id === requirementId);
  let visibleRules:DataRule[]|null=null;
  try{const parsed=JSON.parse(rulesJson);if(Array.isArray(parsed)&&parsed.every(rule=>rule&&typeof rule==='object'&&typeof rule.type==='string'))visibleRules=parsed;}catch{/* Preserve invalid advanced input until the author corrects it. */}
  const updateSimpleRule=(type:'row-count'|'unique',rule:DataRule|null)=>{
    if(!visibleRules){setError('请先修正高级规则 JSON，再使用普通范围设置。');return;}
    const next=[...visibleRules],index=next.findIndex(item=>item.type===type);
    if(index<0){if(rule)next.push(rule);}else if(rule)next[index]=rule;else next.splice(index,1);
    markDirty('requirement');setRulesJson(JSON.stringify(next,null,2));
  };
  const selectedField = entity<MaterialField>('fields',fieldId);
  useEffect(()=>{if(selectedField&&!technicalDirty){setFieldPath(selectedField.outputPath||'');setSourceProofJson(selectedField.sourceProof?JSON.stringify(selectedField.sourceProof,null,2):'');}},[selectedField?.outputPath,JSON.stringify(selectedField?.sourceProof),fieldId]);
  // Freeze one render's dirty patches and expected revision. Relationships are
  // composed once, then the service validates the resulting graph in one CAS.
  const saveEditorSnapshot=async(force?:EditorPart,hold=false,onlyParts?:Set<EditorPart>):Promise<{draft:Draft;snapshot:EditorSnapshot}|null>=>{
    const expected=draftRef.current,token=selectionRequest.current;
    if(!editable()||!ownsSession()||!expected||pendingRef.current)return null;
    if(requirementReadStateRef.current!=='idle'){setError(requirementReadStateRef.current==='loading'?'所属需求正在读取，请等待当前选择完成后再保存。':'所属需求读取失败，请重新读取当前选择后再保存。');return null;}
    if(bindingAction==='review'){setError('请先核对旧记录中的例证保存方式。');return null;}
    if(cacheConflict.current!==null){setError('本机恢复输入需要先读取当前修订并核对，尚未保存或发布。');return null;}
    const parts=new Set<EditorPart>(onlyParts??(force?[force,...(force==='field'&&dirty.current.has('requirement')?['requirement' as const]:[]),...(['link','annotation'].includes(force)&&dirty.current.has('card')?['card' as const]:[])]:dirty.current));
    if(!parts.size)return {draft:expected,snapshot:currentSnapshot(expected)};
    pendingRef.current=true;setPending('保存编辑快照');setError('');
    const current=()=>ownsSession()&&selectionRequest.current===token&&draftRef.current?.draftId===expected.draftId;
    let handedToPublisher = false;
    try{
      const snapshot=currentSnapshot(expected);
      const bindingCard=parts.has('field')&&bindingAction==='set'&&fieldTarget&&fieldCheckpointId
        ?entity<CheckpointCard>('checkpoints',fieldCheckpointId)??await readEntity<CheckpointCard>('checkpoints',fieldCheckpointId):undefined;
      if(!current())return null;
      const recordingRefs=(card||parts.has('card'))&&['card','annotation','link','field'].some(part=>parts.has(part as EditorPart))
        ?await allRecordingRefs(expected):[];
      if(!current())return null;
      const {edits,nextCard,nextRequirement,linkedRequirement,nextField,nextAnnotation}=buildMaterialEdits(snapshot,parts,{
        card,selectedRequirement,selectedField,currentRequirements,existingAnnotation:entity<MaterialAnnotation>('annotations',annotationId),
        fields:pages.fields.items as MaterialField[],annotations:pages.annotations.items as MaterialAnnotation[],bindingCard,
        recordingRefs,position,createdAt:new Date().toISOString(),
        ids:{checkpoint:newId('checkpoint'),requirement:newId('requirement'),linkedRequirement:newId('requirement'),field:newId('field'),annotation:newId('annotation'),example:newId('example')},
      });
      if(!current())return null;
      const updateLinks=nextCard&&(parts.has('card')||parts.has('field')||parts.has('link'));
      // The editor can remain open after Ctrl+S. An appended target is not
      // the field's primary binding and must not become one on a later edit.
      const primary=nextField&&bindingAction==='append'?{
        fieldTarget:nextField.target??null,fieldCheckpointId:nextField.checkpointId??'',fieldAnnotationId:nextField.annotationId??'',
      }:undefined;
      // Keep generated identities and the acknowledged revision together, even
      // if the editor unmounts before the collection reads or React effects run.
      const savedSnapshot:EditorSnapshot={
        ...snapshot,
        cardId:nextCard?.id??snapshot.cardId,annotationId:nextAnnotation?.id??snapshot.annotationId,
        ...(nextRequirement&&(parts.has('requirement')||parts.has('field'))?{
          requirementId:nextRequirement.id,requirementDescription:nextRequirement.description,rulesJson:JSON.stringify(nextRequirement.rules,null,2),
        }:{}),
        ...(linkedRequirement?{newCardRequirement:''}:{}),
        ...(updateLinks?{cardRequirementIds:nextCard.requirementIds}:{}),
        ...(nextField?{...primary,fieldId:nextField.id,bindingAction:'keep',technicalDirty:false}:{}),
      };
      const receipt = await mutate(edits, '编辑快照已保存到草稿。', expected, saved => {
        for (const part of parts) dirty.current.delete(part);
        savedSnapshot.draftRevision = saved.draftRevision;
        savedSnapshot.dirty = [...dirty.current];
        autoSaveSnapshot(savedSnapshot);
        if (nextCard) setCardId(savedSnapshot.cardId);
        if (nextAnnotation) setAnnotationId(savedSnapshot.annotationId);
        if (nextRequirement && (parts.has('requirement') || parts.has('field'))) {
          setRequirementId(savedSnapshot.requirementId);
          setRequirementDescription(savedSnapshot.requirementDescription);
          setRulesJson(savedSnapshot.rulesJson);
        }
        if (linkedRequirement) setNewCardRequirement('');
        if (updateLinks) setCardRequirementIds(savedSnapshot.cardRequirementIds);
        if (primary) {
          setFieldTarget(primary.fieldTarget);
          setFieldCheckpointId(primary.fieldCheckpointId);
          setFieldAnnotationId(primary.fieldAnnotationId);
        }
        if (nextField) { setFieldId(nextField.id); setBindingAction('keep'); setTechnicalDirty(false); }
      });
      if (!receipt || !current()) return null;
      handedToPublisher = hold;
      return {draft:receipt,snapshot:savedSnapshot};
    }catch(failure){if(current())setError(failure instanceof Error?failure.message:String(failure));return null;}
    finally{if(current()&&!handedToPublisher){pendingRef.current=false;setPending('');}}
  };
  const saveEditor=async(force?:EditorPart,hold=false,onlyParts?:Set<EditorPart>):Promise<Draft|null>=>
    (await saveEditorSnapshot(force,hold,onlyParts))?.draft??null;
  const prepareDraftExit = async () => {
    if (!ownsSession() || liveIntent || preparingProject || bootstrapPending || pendingRef.current || unknownEditRef.current) return false;
    // A failed initial read leaves no editable draft. No write is needed to
    // inspect a fixed version, explicitly create a copy, or leave this session.
    if (!draftRef.current) return !dirty.current.size;
    const selection = selectionRequest.current;
    const saved = await saveEditor();
    return !!saved && ownsSession() && selection === selectionRequest.current;
  };
  const saveCard=()=>saveEditor('card');
  const saveRequirement=()=>saveEditor('requirement');
  const saveField=async()=>{if(await saveEditor('field'))setEditor('summary');};
  const createAndLinkRequirement=()=>saveEditor('link');
  const recordCurrent=async(selection=false,queryPrevious=false)=>{
    if(!ownsSession()||!draftRef.current||pendingRef.current)return;
    const transitionOwner=selectionRequest.current;
    const previous=queryPrevious||!endedCapture(retryCapture.current)?retryCapture.current:null;
    if(queryPrevious&&!previous)return;
    const expected=previous?draftRef.current:await prepareEditorTransition(true);
    if(!expected||!ownsSession()||selectionRequest.current!==transitionOwner){if(selection&&ownsSession()){setLiveIntent(null);await onCancelLive?.();}return;}
    const token=selectionRequest.current,write=++writeRequest.current;
    const current=()=>ownsSession()&&selectionRequest.current===token&&writeRequest.current===write&&draftRef.current?.draftId===expected.draftId;
    pendingRef.current=true;setPending('保存当前结果');setError('');
    try{
      const fresh=selection&&liveIntent!==null&&quickSelection.current===liveIntent;
      const request=previous??{projectId,operationId:crypto.randomUUID(),draftId:expected.draftId,title:selection?'字段现场示例':'当前结果',selection,purpose:selection?'field':'observation',fieldId:selection&&!fresh?fieldId:undefined,selectionId:liveIntent,...(selection?liveScopeRef.current:{}),derivedFrom:selection&&!fresh?cardId:undefined};
      setRetryCapture({...request,stage:'unknown'});
      let result=previous?await callNative('authoringOperation',request):null;if(!current())return;
      if(result?.stage==='source-expired'||result?.stage==='interrupted'){setRetryCapture({...request,stage:result.stage});setError(result.reason||'原采集已中断或来源过期；请重新选择，已保存原件仍保留。');return;}
      if(result?.stage==='acquiring'||result?.stage==='unknown'){setRetryCapture({...request,stage:result.stage});setError(result.reason||'采集结果尚未确认；请查询操作状态，不会再次采集。');return;}
      if(request.paused){if(result?.stage==='receipt-saved')result=await callNative('captureAndAuthor',request);if(!current())return;setRetryCapture({...request,stage:result?.stage??'unknown',recovered:result?.stage==='associated'?result:undefined});if(result?.draft){const associatedDraft=result.draft;draftRef.current=associatedDraft;setDraft(associatedDraft);await Promise.all(COLLECTIONS.map(collection=>loadCollection(associatedDraft,collection,token)));}if(current())setNotice('已查询原操作；当前输入保留。已保存的样例可显式绑定到当前字段。');return;}
      if(result?.stage!=='associated')result=await callNative('captureAndAuthor',request);if(!current())return;
      if(result.status!=='saved'){setRetryCapture({...request,stage:result.stage});setError([result.reason,result.error].filter(Boolean).join(' '));return;}setRetryCapture(null);
      draftRef.current=result.draft;setDraft(result.draft);
      await Promise.all(COLLECTIONS.map(collection=>loadCollection(result.draft,collection,token)));if(!current())return;
      setCardId(result.card.id);setTitle(result.card.title);setNotes(result.card.notes);setKind(result.card.kind);setCardRequirementIds(result.card.requirementIds);setNewCardRequirement('');setAnnotationId('');setAnnotationTarget(null);setAnnotationText('');
      if(request.selection && request.selectionId && quickSelection.current===request.selectionId) {
        resetFieldForm(); setRequirementId('');setRequirementDescription('');setRulesJson('[]');
        setCardListOpen(false);
      }
      if(request.purpose==='field'||request.selection){setEditor('field');setFieldId(request.fieldId??'');markDirty('field');setFieldTarget(result.target ?? null);setFieldCheckpointId(result.card.id);setBindingAction(request.fieldId?'append':'set');setFieldAnnotationId('');if(!fieldDataset)setFieldDataset('records');}
      setNotice(request.selection?'点击时刻已保存为新例证。填写并保存字段后完成标记。':'已保存原始材料并关联同一张可编辑保存点。');
    }catch(failure){if(current()){
      const request=retryCapture.current;
      if(!request){setError('原件已关联，但刷新资料失败。请重新读取工作副本。'+String(failure));return;}
      try{const status=await callNative('authoringOperation',request);if(current())setRetryCapture({...request,stage:status.stage});}catch{if(current())setRetryCapture({...request,stage:'unknown'});}
      if(current())setError(String(failure)+(retryCapture.current?.stage==='unknown'?'；结果未知，请查询操作状态，禁止重复采集。':''));
    }}finally{if(current()){pendingRef.current=false;setPending('');setLiveIntent(null);if(selection)await onCancelLive?.();}}
  };
  useEffect(()=>{
    if(!liveIntent)return;
    const initial=liveScopeRef.current;
    if(initial && (!liveScope || initial.pageId!==liveScope.pageId || initial.generation!==liveScope.generation || initial.leaseEpoch!==liveScope.leaseEpoch)){
      if(!pendingRef.current){setLiveIntent(null);setError('页面或控制权已变化，请重新标记。');}
      return;
    }
    if(liveSelection?.selectionId!==liveIntent)return;
    if(liveSelection?.cancelled){setLiveIntent(null);return;}
    const identity=JSON.stringify(liveSelection?.sample?.ref);
    if(!liveSelection?.sample?.ref||consumedSample.current===identity)return;
    consumedSample.current=identity;void recordCurrent(true);
  },[liveSelection,liveIntent,liveScope?.pageId,liveScope?.generation,liveScope?.leaseEpoch]);
  const beginLive=async(fresh=false)=>{
    if(!ownsSession()||pendingRef.current||!live||!onLiveSelect||liveIntent)return;
    if(!endedCapture(retryCapture.current)){setError('请先查询并完成已有采集操作，避免重复原件。');return;}
    setRetryCapture(null);
    const request=++liveRequest.current, owner=selectionRequest.current;
    setError(''); consumedSample.current=JSON.stringify(liveSelection?.sample?.ref);
    const id=crypto.randomUUID();
    quickSelection.current=fresh?id:null;
    liveScopeRef.current=liveScope;setLiveIntent(id);
    try{await onLiveSelect(id);}
    catch(failure){if(ownsSession()&&liveRequest.current===request&&selectionRequest.current===owner){setLiveIntent(null);setError(String(failure));}}
  };
  const saveAnnotation=async()=>{if(await saveEditor('annotation'))setEditor('summary');};
  const editAnnotation=(item:MaterialAnnotation)=>changeEditor(async()=>{
    item=await readEntity<MaterialAnnotation>('annotations',item.id);setEditor('annotation');pendingSelection.current=null;setAnnotationId(item.id);setAnnotationTarget(item.target??null);setAnnotationText(item.text);setInterpretation(item.interpretation);
  });
  const removeAnnotation=async(item:MaterialAnnotation)=>{
    if(!card||item.checkpointId!==card.id)return;
    const affectedFields=(pages.fields.items as MaterialField[]).filter(field=>field.annotationId===item.id).map(field=>({operation:'upsert' as const,collection:'fields' as const,item:{...field,annotationId:undefined}}));
    if(await mutate([{operation:'remove',collection:'annotations',id:item.id},{operation:'upsert',collection:'checkpoints',item:{...card,annotationIds:card.annotationIds.filter(id=>id!==item.id)}},...affectedFields], '注释已从当前草稿删除；固定版本不变。')){
      if(annotationId===item.id){setAnnotationId('');setAnnotationTarget(null);setAnnotationText('');setInterpretation('observed');}
    }
  };
  const publish = () => directoryAction(async () => {
    if(!ownsSession()||pendingRef.current)return;
    const saved=await saveEditorSnapshot(undefined,true);
    if (!saved || !ownsSession() || draftRef.current?.draftId!==saved.draft.draftId) return;
    const selected=saved.draft;
    pendingRef.current = true;
    const scope = projectId, token = selectionRequest.current, write = ++writeRequest.current;
    const current = () => ownsSession() && selectedDraft(scope, token, selected.draftId, selected.draftRevision) && write === writeRequest.current;
    setPending('发布版本'); setError('');
    let acknowledgedRevision:Revision|null=null;
    try {
      publication.current??={draftId:selected.draftId,draftRevision:selected.draftRevision,operationId:crypto.randomUUID()};
      persistSnapshot({...saved.snapshot,publication:publication.current},true);
      const attempt=publication.current;if(attempt.draftId!==selected.draftId)throw new Error('先完成另一工作副本的存档回执查询。');
      const revision = await call('publishMaterialDraft', { draftId: attempt.draftId, expectedDraftRevision: attempt.draftRevision, operationId: attempt.operationId });
      acknowledgedRevision=revision;setNotice(`固定版本 ${revision.revisionId} 已保存，正在回读资料。`);
      await client.waitAfterWrite?.(revision);if(!current())return;
      if(archiveName.trim()){const directory=await call('materialCatalog');const renamed=await call('manageMaterialCatalog',{kind:'revisions',id:revision.revisionId,name:archiveName.trim(),expectedCatalogRevision:directory.catalogRevision});await client.waitAfterWrite?.(renamed);setArchiveName('');}
      if (!current()) return;
      publication.current=null;persistSnapshot({...saved.snapshot,publication:publication.current},true);
      await openDraft(selected.draftId,true);if(!ownsSession()||draftRef.current?.draftId!==selected.draftId)return;const reopened=selectionRequest.current;await refreshLists();if(!ownsSession()||selectionRequest.current!==reopened||draftRef.current?.draftId!==selected.draftId)return;onPublished?.(revision.revisionId);
      if (ownsSession() && draftRef.current?.draftId === selected.draftId) setNotice(`已保存存档版本 ${revision.revisionId}；发布不表示人工验收通过。${revision.sourceIssues?.length ? "仅供开发，以下来源未核实：" + revision.sourceIssues.join("、") : ""}`);
    } catch (failure) {
      if (current()) {
        if(!acknowledgedRevision&&publication.current)try{const result=await call('materialPublicationStatus',{operationId:publication.current.operationId});if(current()&&result.stage==='not-started')publication.current=null;}catch{/* Unknown status retains the operation ID. */}
        if(current()){setError((acknowledgedRevision?`固定版本 ${acknowledgedRevision.revisionId} 已保存，但后续目录或资料回读未完成。`:'')+String(failure)+(publication.current?'；上次存档结果待恢复，将按同一操作查询，不会另建重复版本。':''));setRetryVersion(value=>value+1);}
      }
    }
    finally { if (scopeRef.current === scope && token === selectionRequest.current && write === writeRequest.current) { pendingRef.current = false; setPending(''); } }
  });
  const createDraft = (baseRevisionId?:string) => directoryAction(async () => {
    if (!await prepareDraftExit() || !ownsSession()) return;
    const scope = projectId, token = ++selectionRequest.current;
    ++writeRequest.current; pendingRef.current = true;
    setPending('新建草稿'); setError('');
    const operationKey=`bes.create.${projectId}.${baseRevisionId??'empty'}`;
    let createdId:string|undefined,currentStage:'not-sent'|'pending'|'confirmed'='not-sent';
    try { const operationId=storage.getItem(operationKey)||crypto.randomUUID();storage.setItem(operationKey,operationId);
      const created: Draft = await call('createMaterialDraft',{...(baseRevisionId?{baseRevisionId}:{}),operationId});
      createdId=created.draftId;
      if(!ownsSession()||selectionRequest.current!==token)return;
      setNotice(`工作副本 ${created.draftId} 已创建，正在设为当前。`);
      await client.waitAfterWrite?.(created);
      if(!ownsSession()||selectionRequest.current!==token)return;
      currentStage='pending';const currentDraft=await call('setWorkingMaterialDraft',{draftId:created.draftId});currentStage='confirmed';
      await client.waitAfterWrite?.(currentDraft);
      if(!ownsSession()||selectionRequest.current!==token)return;
      pendingRef.current=false;await openDraft(created.draftId);await refreshLists();
      if(!ownsSession())return;storage.removeItem(operationKey);setNotice('已创建工作副本并设为当前。');onEditWorkspace?.();
    } catch (failure) { if (ownsSession()&&scopeRef.current === scope && selectionRequest.current === token) setError((createdId?`工作副本 ${createdId} 已创建；${currentStage==='not-sent'?'尚未设为当前':currentStage==='pending'?'设为当前的结果待确认':'已设为当前，但资料回读未完成'}。`:'')+String(failure)); }
    finally { if (scopeRef.current === scope && selectionRequest.current === token) { pendingRef.current = false; setPending(''); } }
  });
  const prepareMapping=async()=>{
    if(!ownsSession()||pendingRef.current)return;
    const saved=await saveEditor();if(!saved||!ownsSession())return;
    const token=selectionRequest.current,write=++writeRequest.current;
    const current=()=>ownsSession()&&selectionRequest.current===token&&writeRequest.current===write&&draftRef.current?.draftId===saved.draftId;
    pendingRef.current=true;setPending('读取实现映射');setError('');
    try{const result=await callNative('previewImplementation',{draftId:saved.draftId});if(current())setMapping({...result,owner:{projectId,draftId:saved.draftId,editorSessionId,token}});}
    catch(failure){if(current())setError(String(failure));}
    finally{if(current()){pendingRef.current=false;setPending('');}}
  };
  const confirmMapping=async()=>{
    if(!ownsSession()||pendingRef.current||!mapping||mapping.owner?.projectId!==projectId||mapping.owner?.draftId!==draftRef.current?.draftId||mapping.owner?.editorSessionId!==editorSessionId||mapping.owner?.token!==selectionRequest.current)return;
    const expected=draftRef.current!,token=selectionRequest.current,write=++writeRequest.current;
    const current=()=>ownsSession()&&selectionRequest.current===token&&writeRequest.current===write&&draftRef.current?.draftId===expected.draftId;
    pendingRef.current=true;setPending('确认实现映射');setError('');
    try{const result=await callNative('confirmImplementation',{draftId:expected.draftId,expectedDraftRevision:mapping.draftRevision,proposalHash:mapping.proposalHash});if(!current())return;
      if(result.status!=='saved')throw new Error('映射确认冲突，输入已保留');draftRef.current=result.draft;setDraft(result.draft);
      await Promise.all(COLLECTIONS.map(collection=>loadCollection(result.draft,collection,token)));if(!current())return;
      setMapping(null);setNotice('技术映射已确认；任务含义不变。固定新版本后执行。');
    }catch(failure){if(current())setError(String(failure));}finally{if(current()){pendingRef.current=false;setPending('');}}
  };
  const viewRevision=async(item:Revision)=>{
    if (!await prepareDraftExit() || !ownsSession()) return;
    const token=++revisionRequest.current,scope=projectId;
    setViewedRevision(null);setViewedPages(empty());setError('');
    try{
      const fixed:Revision=await call('materialRevision',{revisionId:item.revisionId,contentHash:item.contentHash});
      if(scopeRef.current!==scope||revisionRequest.current!==token)return;
      if(fixed.revisionId!==item.revisionId||fixed.contentHash!==item.contentHash)throw new Error('固定版本身份或内容 hash 不匹配。');
      const collections=await Promise.all(COLLECTIONS.map(async collection=>[collection,await call('materialCollection',{kind:'revision',revisionId:item.revisionId,contentHash:item.contentHash,collection,limit:50,maxBytes:EDITOR_COLLECTION_BYTES})] as const));
      if(scopeRef.current!==scope||revisionRequest.current!==token)return;
      setViewedRevision({...fixed,displayNumber:item.displayNumber});setViewedPages({ ...empty(), ...Object.fromEntries(collections) });
    }catch(failure){if(scopeRef.current===scope&&revisionRequest.current===token)setError(`固定版本读取失败：${String(failure)}`);}
  };
  const moreRevisionCollection=async(collection:Collection,cursor:string)=>{
    const fixed=viewedRevision,scope=projectId,token=revisionRequest.current;if(!fixed)return;
    try{
      const page:Page<any>=await call('materialCollection',{kind:'revision',revisionId:fixed.revisionId,contentHash:fixed.contentHash,collection,cursor,limit:50,maxBytes:EDITOR_COLLECTION_BYTES});
      if(scopeRef.current===scope&&revisionRequest.current===token)setViewedPages(previous=>({...previous,[collection]:previous[collection].nextCursor===cursor?{...page,items:[...previous[collection].items,...page.items]}:previous[collection]}));
    }catch(failure){if(scopeRef.current===scope&&revisionRequest.current===token)setError(String(failure));}
  };
  const moreList = async (kind: 'drafts' | 'revisions', cursor: string) => {
    const scope = projectId, token = listRequest.current;
    try { if (kind === 'drafts') {
      const page: Page<DraftSummary> = await call('materialDrafts', { cursor, limit: 50, maxBytes: 24576 });
      if (scopeRef.current === scope && listRequest.current === token) setDrafts(previous => previous.nextCursor === cursor ? { ...page, items: [...previous.items, ...page.items] } : previous);
    } else {
      const page: Page<RevisionSummary> = await call('materialRevisions', { cursor, limit: 50, maxBytes: 24576 });
      if (scopeRef.current === scope && listRequest.current === token) setRevisions(previous => previous.nextCursor === cursor ? { ...page, items: [...previous.items, ...page.items] } : previous);
    } } catch (failure) { if (scopeRef.current === scope && listRequest.current === token) setError(String(failure)); }
  };
  const moreCollection = async (selected: Draft, collection: Collection, cursor: string) => {
    const scope = projectId, token = selectionRequest.current;
    try { await loadCollection(selected, collection, token, cursor); }
    catch (failure) { if (selectedDraft(scope, token, selected.draftId, selected.draftRevision)) setError(String(failure)); }
  };
  const run = (action:()=>Promise<unknown>) => {
    // A rejected action belongs to the session that started it, even if the
    // user switches away and returns to the same project before it settles.
    if(!editable())return;
    ++editorActivity.current;
    void action().catch(failure=>{if(ownsSession())setError(String(failure));});
  };
  const switchDraft = (id:string) => changeEditor(()=>directoryAction(async()=>{ const current=await call('setWorkingMaterialDraft',{draftId:id});setNotice('已设为当前工作副本，正在回读。');await client.waitAfterWrite?.(current);if(!ownsSession())return;await openDraft(id); await refreshLists(); onEditWorkspace?.(); }));
  const manage = async (kind:'drafts'|'revisions',id:string,patch:{name?:string;hidden?:boolean;note?:string},expectedCatalogRevision:number)=>{
    let savedRevision:number|undefined;
    await directoryAction(async()=>{
      setError('');
      // Use the revision displayed when editing began. A fresh revision must
      // never authorize writing a form that was based on older directory data.
      const updated=await call('manageMaterialCatalog',{kind,id,expectedCatalogRevision,...patch}).catch(async failure=>{
        if(!ownsSession())throw failure;
        const current=await call('materialCatalog').catch(()=>null);
        if(current&&ownsSession()&&current.catalogRevision!==expectedCatalogRevision){
          setCatalog(current);
          throw new Error('目录已更新，当前输入已保留。请取消目录修改以读取最新内容，再核对并保存。');
        }
        throw failure;
      });
      if(!ownsSession())return;
      savedRevision=updated.catalogRevision;setCatalog(updated);setNotice('目录信息已保存，正在回读。');
      await client.waitAfterWrite?.(updated);if(!ownsSession())return;
      await refreshLists();if(ownsSession())setNotice('目录信息已保存。');
    });
    return savedRevision;
  };
  const compareDraft = async (id: string) => {
    if (!await prepareDraftExit() || !ownsSession()) throw new Error('请先处理当前工作副本的未保存输入。');
    let cursor: string | undefined;
    const values: MaterialDifference[] = [];
    do {
      const page = await call('materialDraftDiff', { draftId: id, cursor, limit: 100, maxBytes: 28672 });
      if (!ownsSession()) return [];
      values.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    return values;
  };
  const copyWorkingDraft=async(id:string)=>{
    const copyKey=`${projectId}/${id}`;if(copyingDraft.current.has(copyKey))return;copyingDraft.current.add(copyKey);let copiedId:string|undefined;
    try{await directoryAction(async()=>{
    if (!await prepareDraftExit() || !ownsSession()) return;
    const key=`bes.copy.${projectId}.${id}`;
    const prior=storage.getItem(key);
    const original=await call('materialDraft',{draftId:id});
    const request=prior?JSON.parse(prior):{draftId:id,expectedDraftRevision:original.draftRevision,operationId:crypto.randomUUID()};
    storage.setItem(key,JSON.stringify(request));
    const copy=await call('copyMaterialDraft',request);copiedId=copy.draftId;
    if(!ownsSession())return;setNotice(`工作副本 ${copy.draftId} 已复制，正在回读目录。`);
    await client.waitAfterWrite?.(copy);if(!ownsSession())return;
    storage.removeItem(key);await refreshLists();if(ownsSession()){setError('');setNotice('已复制工作副本；可设为当前后继续编辑。');}
    });return copiedId;}finally{copyingDraft.current.delete(copyKey);}
  };
  const copyCard = async()=>{ if(!card)return;const id=card.id;const saved=await saveEditor();if(saved)await mutate([{operation:'copy-checkpoint',checkpointId:id}],'已复制并选中新保存点。',saved); };
  const removeCard = async()=>{if(!card)return;const id=card.id;const saved=await saveEditor();if(saved&&await mutate([{operation:'remove-checkpoint',checkpointId:id}],'已移除保存点；原始录制和固定版本保留。',saved)){setCardId('');setEditor('summary');}};
  const resetFieldForm=()=>{
    setFieldPolicy('any-evidenced');setConfirmClear(false);setWebSample(null);
    pendingSelection.current=null;setEditor('field');setFieldId('');setFieldName('');setFieldDescription('');setFieldDataset('records');setFieldPath('');setFieldValueType('');setSourceProofJson('');setFieldTarget(null);setFieldCheckpointId('');setFieldAnnotationId('');setBindingAction('keep');setTechnicalDirty(false);
  };
  const newField = ()=>changeEditor(()=>{resetFieldForm();const owners=currentRequirements.filter(item=>card?.requirementIds.includes(item.id));if(owners.length===1)void loadRequirement(owners[0].id);else if(currentRequirements.length===1)void loadRequirement(currentRequirements[0].id);else {setRequirementId('');setRequirementDescription('');setRulesJson('[]');}});
  const newAnnotation=()=>changeEditor(()=>{pendingSelection.current=null;setEditor('annotation');setAnnotationId('');setAnnotationTarget(null);setAnnotationText('');setInterpretation('observed');});
  const prepareArchive=async()=>{if(publication.current){await publish();return;}const saved=await saveEditor();if(!saved)return;const impact=await call('prepareMaterialArchive',{draftId:saved.draftId});const open=impact.recordings.filter((item:any)=>['recording','sealing'].includes(item.status)).map((item:any)=>item.id);setArchiveImpact(open);setArchivePrompt(true);};
  const confirmArchive=async()=>{if(archiveImpact.length&&!nativeCall)throw new Error('存在尚未封存的录制，请在本实例的运行控制界面完成封存后刷新。');if(archiveImpact.length){const state=await callNative('state');if(archiveImpact.length!==1||state.active?.id!==archiveImpact[0]||state.active.projectId!==projectId)throw new Error('存在其他未封存录制，请先在对应环境完成收尾。');await callNative('seal');}setArchivePrompt(false);await publish();};
  const startCheckpoint=async()=>{if(captureDisabled)return;if(position){changeEditor(()=>{newCardAnchor.current=structuredClone(position);setCardId('');setTitle('保存点 '+new Date(position.sourceTimeMs).toLocaleTimeString());setNotes('');setKind('observation');setCardRequirementIds([]);setEditor('card');markDirty('card');});}else if(live)await recordCurrent();else if(onStartRecording){await onStartRecording();await recordCurrent();}else throw new Error(client.host==='browser'?'请先选择已封存录制的真实来源位置。':'请打开环境并开始录制，或暂停历史回放。');};
  useEffect(() => {
    if (transitionRef) transitionRef.current = async () => {
      if (archiveExit.current && !archiveExit.current()) return false;
      if (directoryWrite.current) await directoryWrite.current;
      return prepareDraftExit();
    };
    return () => { if (transitionRef) transitionRef.current = null; };
  });
  useEffect(()=>{const key=(event:KeyboardEvent)=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();if(!viewedRevision&&!liveIntent)void saveEditor();}if(event.key==='Escape'&&liveIntent){setLiveIntent(null);void onCancelLive?.();}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);});
  const fields = Object.values(entityCache.current.fields??{}) as MaterialField[];
  const cardFields=fields.filter(field=>field.checkpointId===cardId||field.examples?.some(example=>example.checkpointId===cardId)||card?.requirementIds.some(id=>currentRequirements.find(req=>req.id===id)?.fieldIds.includes(field.id)));
  const annotations=Object.values(entityCache.current.annotations??{}) as MaterialAnnotation[];
  const requirementReadFeedback=requirementReadState==='loading'?<p role="status">正在读取所属需求…</p>:requirementReadState==='failed'?<Button onClick={()=>run(()=>loadRequirement(requirementId))}>重试读取所属需求</Button>:null;
  return <fieldset className="material-workbench" data-view={view} disabled={!writable} inert={!writable}>
    <div className="material-toolbar"><strong>{view==='archives'?'存档中心':view==='implementation'?'实现映射':'保存点工作区'}</strong><span className="muted">{view==='archives'?`当前工作副本：${catalogSession.current===editorSessionId?catalog?.drafts?.[draft?.draftId??'']?.name||'准备中':'准备中'}`:viewedRevision?`存档 V${viewedRevision.displayNumber??'—'} · 只读`:`${catalog?.drafts?.[draft?.draftId??'']?.name||'当前工作副本'} · ${dirty.current.size?'有修改':'已保存'}`}</span></div>
    {error&&<p className="error-inline" role="alert">{error}</p>}{notice&&<div className="material-feedback" role="status"><span>{notice}</span><IconButton icon={X} label="关闭工作区提示" onClick={()=>setNotice('')}/></div>}
    {unknownEdit&&<section className="action-stack" aria-label="资料结果待确认"><p>先核对服务器当前内容。旧输入不会自动重放，复制保存点不会自动重试。</p><Button disabled={!writable||!!pending} onClick={()=>void inspectUncertainResult()}>读取服务器结果并核验</Button>{verifiedResult&&<div className="action-stack"><p>当前修订 {verifiedResult.draft.draftRevision}</p>{COLLECTIONS.map(collection=><div key={collection}><strong>{{checkpoints:'保存点',fields:'字段',annotations:'注释',requirements:'需求',recordingRefs:'来源录制'}[collection]}</strong>{verifiedResult.pages[collection].items.map((item:any,index)=><p key={item.id??index}>{typeof item==='string'?item:item.title??item.name??item.text??item.description??item.id}</p>)}{verifiedResult.pages[collection].nextCursor&&<p>此处为有界摘要；完整内容可继续在工作区读取。</p>}</div>)}<Button onClick={()=>void acceptVerifiedResult()}>已核验，放弃旧输入并继续</Button></div>}</section>}
    <fieldset className="material-edit-surface" disabled={unknownEdit} inert={unknownEdit}>
    {conflict&&<Button onClick={()=>run(async()=>{if(client.host==='browser'){const receipt=publication.current;storage.removeItem(`bes.editor.${projectId}.${conflict.draftId}`);resetEditor();publication.current=receipt;}await openDraft(conflict.draftId,true);})}>读取修订 {conflict.draftRevision} {client.host==='browser'?'并放弃旧输入':'并处理冲突'}</Button>}
    {bindingAction==='review'&&<div role="alert" className="action-stack material-confirm"><p>旧记录未区分追加例证和替换首个绑定。请核对字段「{fieldName}」后选择保存方式。</p><div className="button-row"><Button disabled={!!pending} onClick={()=>{setBindingAction('append');setError('');}}>作为附加例证</Button><Button disabled={!!pending} onClick={()=>{setBindingAction('set');setError('');}}>替换首个绑定</Button></div></div>}
    {liveIntent&&<div className="action-stack material-confirm" role="status"><p>选择实时元素将新增当前现场例证，旧卡片位置保留。</p><Button onClick={()=>{setLiveIntent(null);void onCancelLive?.();}}>取消选择</Button></div>}
    {retryCapture.current&&!pending&&<div className="action-stack material-confirm" data-capture-stage={retryCapture.current.stage} role="status"><p>{captureMessage(retryCapture.current.stage)}</p><div className="button-row"><Button disabled={!!pending} onClick={()=>run(()=>recordCurrent(false,true))}>{retryCapture.current.stage==='receipt-saved'?'重试关联已保存原件':'查询采集操作状态'}</Button><Button onClick={()=>{if(endedCapture(retryCapture.current))setRetryCapture(null);else setRetryCapture({...retryCapture.current,paused:true});}}>保留记录并继续编辑</Button>{retryCapture.current.paused&&retryCapture.current.recovered?.target&&<Button onClick={()=>{const value=retryCapture.current.recovered;markDirty('field');setFieldTarget(value.target);setFieldCheckpointId(value.card.id);setBindingAction(fieldId?'append':'set');setEditor('field');setRetryCapture(null);}}>使用已保存样例绑定当前字段</Button>}</div></div>}
    {recoveryOperations.length>0&&<div className="button-row material-confirm">{recoveryOperations.map(item=><Button key={item.operationId} onClick={()=>setRetryCapture(item)}>恢复采集操作 {item.operationId.slice(0,8)}</Button>)}</div>}
    <div hidden={view!=='archives'}>
      <MaterialArchivePanel active={view==='archives'} key={editorSessionId} catalog={catalogSession.current===editorSessionId?catalog:null} drafts={drafts} revisions={revisions} viewedRevision={viewedRevision} viewedPages={viewedPages} pending={pending || (preparingProject || bootstrapPending ? '正在准备工作副本' : '')} draftReady={!!draft} recordingArchive={recordingArchive} recordingGuardRef={recordingGuardRef} exitGuardRef={archiveExit}
        listState={listState} onRefresh={refreshLists} onPrepareArchive={prepareArchive} recoveringPublication={!!publication.current} publicationOpen={archivePrompt}
        archivePrompt={archivePrompt ? <section className="archive-publish-confirm" role="region" aria-label="确认存档范围"><h3>固定当前工作副本</h3><p>将「{catalog?.drafts?.[draft?.draftId??'']?.name||'当前工作副本'}」中的保存点、字段、注释、任务目标与引用录制保存为一致快照。</p><Label>版本名称<Input value={archiveName} onChange={event=>setArchiveName(event.target.value)}/></Label>{archiveImpact.length>0&&<p>以下录制尚未结束：{archiveImpact.join('、')}。结束后保留浏览页面。</p>}<div className="button-row"><Button disabled={!!pending} onClick={()=>run(confirmArchive)}>{archiveImpact.length?'结束这段录制并保存版本（保留页面）':'确认保存存档版本'}</Button><Button disabled={!!pending} onClick={()=>{setArchivePrompt(false);setArchiveName('');setArchiveImpact([]);onEditWorkspace?.();}}>返回继续编辑</Button></div></section> : null}
        onViewRevision={viewRevision} onClearRevision={()=>{++revisionRequest.current;setViewedRevision(null);setViewedPages(empty());}}
        onReturnToWorkspace={()=>{setViewedRevision(null);onEditWorkspace?.();}} onCreateDraft={createDraft} onCopyDraft={copyWorkingDraft} onSwitchDraft={switchDraft} onManage={manage} onMore={moreList} onMoreRevision={moreRevisionCollection} onOpenReplay={onOpenReplay}
        onCompareDraft={compareDraft}
        onCompareRevision={async(from,to)=>{let cursor:string|undefined;const values:any[]=[];do{const page=await call('materialDiff',{fromRevisionId:from,toRevisionId:to,cursor,limit:100,maxBytes:28672});values.push(...page.items);cursor=page.nextCursor;}while(cursor);return values;}} />
    </div>
    {view==='archives'?null:viewedRevision?<div className="action-stack"><p>正在查看固定版本；内容只读。</p><div className="button-row"><Button onClick={()=>{setViewedRevision(null);onEditWorkspace?.();}}>返回当前工作副本</Button><Button onClick={()=>run(()=>createDraft(viewedRevision.revisionId))}>基于此版继续编辑</Button></div></div>:!draft?<p>正在准备工作副本。</p>:<>
      <div className="material-actions material-save-actions"><Button disabled={!!pending||!!liveIntent||locksEditor(retryCapture.current)||requirementReadState!=='idle'} onClick={()=>run(()=>saveEditor())}>保存修改</Button>{pending&&<span role="status">{pending}</span>}<Button disabled={!!pending||!dirty.current.size} onClick={()=>setDiscardPrompt(true)}>撤销未保存输入</Button></div>{discardPrompt&&<div className="action-stack material-confirm" role="alert"><p>恢复服务器已保存的工作副本，放弃当前未保存输入？</p><div className="button-row"><Button onClick={()=>run(async()=>{if(!draft)return;storage.removeItem(`bes.editor.${projectId}.${draft.draftId}`);setDiscardPrompt(false);await openDraft(draft.draftId);})}>确认撤销输入</Button><Button onClick={()=>setDiscardPrompt(false)}>保留输入</Button></div></div>}
      {view==='implementation'&&!nativeCall?<p>实现映射需要 Electron 工作台。</p>:view==='implementation'?<section className="action-stack material-mapping"><h3>任务目标</h3><p>{draft.taskBrief?.objective||'未填写任务目标'}</p><Button onClick={()=>run(prepareMapping)}>读取实现器映射</Button>{mapping&&<div className="action-stack" role="status"><h4>实现映射待确认</h4>{mapping.fields.map((field:any)=><p key={field.name}><strong>{field.dataset} / {field.name}</strong>：{field.description}<br/>输出 {field.outputPath}；来源要求 {field.sourcePolicy}<br/>值类型 {field.valueType||'未指定'}；需求示例 {field.example||'未绑定'}<br/>{field.verification}</p>)}{mapping.issues?.map((issue:string,index:number)=><p key={index}>{issue}</p>)}<Button disabled={mapping.compatible===false} onClick={()=>run(confirmMapping)}>确认映射并保存工作副本</Button></div>}</section>:<div className="material-checkpoint-surface" inert={!!pending||!!liveIntent||locksEditor(retryCapture.current)}><div className="material-checkpoint-content">
        <div className="material-actions material-create-actions">{nativeCall && quickMark && live && <Button disabled={captureDisabled||!liveScope||!onLiveSelect||requirementReadState!=='idle'} onClick={()=>void changeEditor(()=>beginLive(true))}>标为字段</Button>}<Button disabled={captureDisabled} onClick={()=>run(startCheckpoint)}>新增保存点</Button><Button disabled={!card} onClick={newField}>添加字段</Button><Button disabled={!card} onClick={newAnnotation}>添加注释</Button></div>
        <details className="material-card-navigation" open={cardListOpen} onToggle={event=>setCardListOpen(event.currentTarget.open)}><summary><span>保存点列表 · {pages.checkpoints.items.length}{pages.checkpoints.nextCursor?'＋':''}</span>{!cardListOpen&&card&&<small>{card.title}</small>}</summary><div className="material-navigation-body">
        <div className="material-filters"><Label>来源录制筛选<NativeSelect value={sourceFilter} onChange={event=>setSourceFilter(event.target.value)}><option value="">全部来源</option>{pages.recordingRefs.items.map((id:string)=><option key={id} value={id}>{catalog?.recordings?.[id]?.name||id}</option>)}</NativeSelect></Label><Label>搜索保存点<Input value={search} onChange={event=>setSearch(event.target.value)}/></Label></div><div className="material-card-list">{(pages.checkpoints.items as CheckpointCard[]).filter(item=>(!sourceFilter||item.anchor.recordingId===sourceFilter)&&(item.title+' '+item.notes).includes(search)).map(item=><Button key={item.id} aria-pressed={cardId===item.id} onClick={()=>selectCard(item.id)}><span>{item.title}</span><small>{new Date(item.capturedAt).toLocaleTimeString()}</small></Button>)}</div>{pages.checkpoints.nextCursor&&<Button onClick={()=>run(()=>moreCollection(draft,'checkpoints',pages.checkpoints.nextCursor!))}>更多保存点</Button>}
        </div></details>
        {!card&&editor!=='card'&&<p className="hint">{quickMark && live?'点击“标为字段”，再点网页中的值。系统会保存点击现场。':'新增或选择一个保存点，再添加字段和注释。'}</p>}
        {card&&<section className="material-selected-card" aria-label="保存点摘要"><div className="material-selection-heading"><div><small>当前保存点</small><h3>{card.title}</h3></div>{editor!=='summary'&&<div className="material-actions"><Button title={!nativeCall&&!historicalSelection?'历史回放需要新配对授权':undefined} onClick={()=>onOpenReplay(card.anchor)}>查看来源</Button><Button variant="ghost" onClick={()=>changeEditor(()=>setEditor('summary'))}>返回摘要</Button></div>}</div>
          {editor==='summary'?<><p>{card.notes||'尚无说明'}</p><small>{new Date(card.capturedAt).toLocaleString()} · 来源录制 {card.anchor.recordingId.slice(0,8)}</small>
<div className="material-actions"><Button onClick={()=>changeEditor(()=>{setCardRequirementIds(card.requirementIds);setEditor('card');})}>编辑保存点</Button><Button title={!nativeCall&&!historicalSelection?'历史回放需要新配对授权':undefined} onClick={()=>onOpenReplay(card.anchor)}>查看来源</Button></div><details className="material-card-operations"><summary>更多操作</summary><div className="material-operation-body"><Button onClick={()=>run(copyCard)}>复制保存点</Button><p>移位后该卡片字段与注释的绑定须重新核验。</p><Button disabled={!position} onClick={()=>run(async()=>{const saved=await saveEditor();if(saved&&position)await mutate([{operation:'move-checkpoint',checkpointId:card.id,position}],'位置已移动，旧绑定待复核。',saved);})}>确认移至当前历史位置</Button><p>移除仅影响此工作副本的卡片及其注释；共享需求和字段保留。</p><Button onClick={()=>run(removeCard)}>确认移除保存点</Button></div></details>
<div className="material-summary-items">{cardFields.length>0&&<h4>字段 · {cardFields.length}</h4>}{cardFields.map(field=><Button key={field.id} onClick={()=>selectField(field.id)}>{field.name} · {field.valueType||'未指定类型'} · {field.target?'有来源':'仅说明'}</Button>)}
          {pages.fields.nextCursor&&<Button onClick={()=>run(()=>moreCollection(draft,'fields',pages.fields.nextCursor!))}>更多字段</Button>}{annotations.some(item=>item.checkpointId===card.id)&&<h4>注释</h4>}{annotations.filter(item=>item.checkpointId===card.id).map(item=><div key={item.id}><p>{item.text} · {item.target?item.bindingStatus:'纯文字'}</p><div className="button-row"><Button onClick={()=>editAnnotation(item)}>编辑注释</Button><Button onClick={()=>run(()=>removeAnnotation(item))}>移除注释</Button></div></div>)}
</div></>:<p className="hint">{editor==='card'?'编辑保存点':editor==='field'?'编辑字段':editor==='annotation'?'编辑注释':editor==='brief'?'编辑任务目标':'管理共享需求'} · 修改保存在当前工作副本</p>}
        </section>}
        {editor==='card'&&<section className="material-focused-editor" aria-label="编辑保存点"><h3>编辑保存点</h3><Label>标题<Input autoFocus value={title} onChange={event=>{markDirty('card');setTitle(event.target.value);}}/></Label><Label>说明<Textarea value={notes} onChange={event=>{markDirty('card');setNotes(event.target.value);}}/></Label><details><summary>类型与共享需求</summary><Label>类型<NativeSelect value={kind} onChange={event=>{markDirty('card');setKind(event.target.value as typeof kind);}}><option value="observation">观察</option><option value="requirement">需求示例</option></NativeSelect></Label>{currentRequirements.map(item=><Label key={item.id}><input type="checkbox" checked={cardRequirementIds.includes(item.id)} onChange={event=>{markDirty('card');setCardRequirementIds(current=>event.target.checked?unique([...current,item.id]):current.filter(id=>id!==item.id));}}/>{item.description}</Label>)}<Label>新需求含义<Textarea value={newCardRequirement} onChange={event=>{markDirty('link');setNewCardRequirement(event.target.value);}}/></Label></details><Button onClick={()=>run(async()=>{if(await saveEditor())setEditor('summary');})}>完成保存点编辑</Button></section>}
        {editor==='annotation'&&card&&<section className="material-focused-editor" aria-label="编辑注释"><h3>编辑注释</h3><Label>注释<Textarea autoFocus value={annotationText} onChange={event=>{markDirty('annotation');setAnnotationText(event.target.value);}}/></Label><p>可只写文字；元素绑定可选。</p><Button disabled={!nativeCall&&!historicalSelection} onClick={()=>beginSelection('annotation')}>选择历史元素（可选）{!nativeCall&&!historicalSelection?' · 需回放授权':''}</Button>{annotationTarget&&<details><summary>绑定来源</summary>{nativeCall?<SourceTargetPreview projectId={projectId} target={annotationTarget}/>:<p style={{overflowWrap:"anywhere"}}>历史来源 · {annotationTarget.kind==='dom-node'?`节点 ${annotationTarget.nodeId} / ${annotationTarget.frameId}`:'图像区域'} · {annotationTarget.position.recordingId} · 事件 #{annotationTarget.position.eventSeq}</p>}</details>}<Label>解释层级<NativeSelect value={interpretation} onChange={event=>{markDirty('annotation');setInterpretation(event.target.value as typeof interpretation);}}><option value="observed">观察</option><option value="inferred">推断</option><option value="unverified">未验证</option></NativeSelect></Label><Button disabled={!annotationText.trim()} onClick={()=>run(saveAnnotation)}>保存注释</Button></section>}
        {editor==='field'&&<section ref={fieldEditorRef} className="material-focused-editor" aria-label="编辑字段"><h3>编辑字段</h3>
          {fieldTarget && (nativeCall
            ? <SourceTargetPreview key={JSON.stringify([projectId,fieldTarget])} projectId={projectId} target={fieldTarget} field/>
            : <div className="field-sample">
              <small>历史节点文本 · 不代表已核验显示值</small>
              <strong>{webSample?.target===fieldTarget && webSample.preview?.status==='present'?(webSample.preview.text===''?'空字符串':webSample.preview.text)+(webSample.preview.truncated?'…':''):webSample?.target===fieldTarget && webSample.preview?.status==='redacted'?'已脱敏':'无可用预览，请查看历史来源'}</strong>
            </div>)}
          <Label>字段名<Input autoFocus value={fieldName} onChange={event=>{markDirty('field');setFieldName(event.target.value);}}/></Label><Label>明确含义<Textarea value={fieldDescription} onChange={event=>{markDirty('field');setFieldDescription(event.target.value);}}/></Label>
          <div className="scope-choices"><small>补充取值范围</small>{['只取这一项','每行都取'].map(scope=><Button type="button" key={scope} disabled={!fieldDescription.trim()} title="将取值范围写入字段含义，供实现时参考" variant="outline" onClick={()=>{
            markDirty('field');
            const meaning=fieldDescription.replace(/(?:^|\n)取值范围为(?:只取这一项|每行都取)。$/,'');
            setFieldDescription((meaning?meaning+'\n':'')+'取值范围为'+scope+'。');
          }}>{scope}</Button>)}</div>
          <Label>值类型<NativeSelect value={fieldValueType} onChange={event=>{markDirty('field');setFieldValueType(event.target.value as NonNullable<MaterialField['valueType']> | '');}}><option value="">未指定</option>{['string','number','boolean','object','array','null'].map(value=><option key={value} value={value}>{value}</option>)}</NativeSelect></Label><Label>所属需求<NativeSelect value={requirementId} onChange={event=>run(()=>loadRequirement(event.target.value))}><option value="">自动选择唯一需求 / 创建当前卡片的数据要求</option>{currentRequirements.map(item=><option key={item.id} value={item.id}>{item.description}</option>)}</NativeSelect></Label>{requirementReadFeedback}<Label>来源要求<NativeSelect value={fieldPolicy} onChange={event=>{markDirty('field');setFieldPolicy(event.target.value as MaterialField['sourcePolicy']);}}><option value="any-evidenced">任一有证据来源</option><option value="page-displayed">必须按页面显示值</option></NativeSelect></Label>
          <div className="material-actions"><Button disabled={!card||(!nativeCall&&!historicalSelection)} onClick={()=>beginSelection('field')}>选择当前保存点的元素</Button><Button disabled={!live} onClick={()=>run(beginLive)}>新增实时例证</Button>{fieldTarget&&<Button onClick={()=>setConfirmClear(true)}>解除绑定</Button>}</div><p>历史选择复用当前卡片；新增实时例证会保留旧卡片并创建当前现场。</p>
          {selectedField&&<div><h4>字段例证</h4>{selectedField.target&&<p>首个例证 · {selectedField.checkpointId} · {selectedField.bindingStatus}</p>}{selectedField.examples?.map(example=><p className="field-example" key={example.id}>{example.checkpointId} · {example.bindingStatus}<Button onClick={()=>run(async()=>{const saved=await saveEditor();if(saved)await mutate([{operation:'remove-field-example',fieldId:selectedField.id,exampleId:example.id}],'已移除此例证；其他例证及固定版保留。',saved);})}>移除此例证</Button></p>)}<Button disabled={!card||(!nativeCall&&!historicalSelection)} onClick={()=>beginSelection('field','append')}>添加当前保存点例证</Button><Label>例证保存点<NativeSelect value={cardId} onChange={event=>selectCard(event.target.value)}>{(pages.checkpoints.items as CheckpointCard[]).map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</NativeSelect></Label></div>}
          {confirmClear&&<div className="action-stack" role="alert"><p>只解除首个绑定，保留字段说明及其他例证？</p><div className="button-row"><Button onClick={()=>{markDirty('field');setBindingAction('clear');setFieldTarget(null);setFieldAnnotationId('');setConfirmClear(false);}}>确认解除绑定</Button><Button onClick={()=>setConfirmClear(false)}>保留绑定</Button></div></div>}
          {fieldTarget&&!nativeCall&&<details><summary>查看绑定来源</summary>{<p style={{overflowWrap:"anywhere"}}>历史来源 · {fieldTarget.kind==='dom-node'?`节点 ${fieldTarget.nodeId} / ${fieldTarget.frameId}`:'图像区域'} · {fieldTarget.position.recordingId} · 事件 #{fieldTarget.position.eventSeq}</p>}</details>}
          <details><summary>高级实现信息</summary><Label>数据集<Input value={fieldDataset} onChange={event=>{markDirty('field');setFieldDataset(event.target.value);}}/></Label><Label>输出 JSON Pointer<Input value={fieldPath} onChange={event=>{markDirty('field');setTechnicalDirty(true);setFieldPath(event.target.value);}}/></Label><Label>来源规则 JSON<Textarea value={sourceProofJson} onChange={event=>{markDirty('field');setTechnicalDirty(true);setSourceProofJson(event.target.value);}}/></Label></details><Button disabled={requirementReadState!=='idle'} onClick={()=>run(saveField)}>保存字段</Button>
        </section>}
        </div>
        <details className="material-task-details"><summary>任务目标与共享需求</summary><div className="button-row"><Button onClick={()=>changeEditor(()=>setEditor('brief'))}>编辑任务目标</Button><Button onClick={()=>changeEditor(()=>setEditor('requirement'))}>管理共享需求</Button></div></details>
        {editor==='brief'&&<section className="material-focused-editor" aria-label="编辑任务目标"><h3>编辑任务目标</h3><Label>任务目标<Textarea value={briefObjective} onChange={event=>{markDirty('brief');setBriefObjective(event.target.value);}}/></Label><Label>任务范围<Textarea value={briefScope} onChange={event=>{markDirty('brief');setBriefScope(event.target.value);}}/></Label><Button onClick={()=>run(async()=>{if(await saveEditor('brief'))setEditor('summary');})}>保存任务目标</Button></section>}
        {editor==='requirement'&&<section className="material-focused-editor" aria-label="管理共享需求"><h3>管理共享需求</h3><Label>需求<NativeSelect value={requirementId} onChange={event=>selectRequirement(event.target.value)}><option value="">新需求</option>{currentRequirements.map(item=><option key={item.id} value={item.id}>{item.description}</option>)}</NativeSelect></Label>{requirementReadFeedback}<Label>需求说明<Textarea disabled={requirementReadState!=='idle'} value={requirementDescription} onChange={event=>{markDirty('requirement');setRequirementDescription(event.target.value);}}/></Label><Label>期望记录数（可选）<Input disabled={requirementReadState!=='idle'} type="number" min="0" step="1" value={visibleRules?.find(rule=>rule.type==='row-count')?.count??''} onChange={event=>updateSimpleRule('row-count',event.target.value===''?null:{type:'row-count',count:Number(event.target.value)})}/></Label><Label>不重复的输出标识字段（可选）<Input disabled={requirementReadState!=='idle'} value={visibleRules?.find(rule=>rule.type==='unique')?.field??''} onChange={event=>updateSimpleRule('unique',event.target.value?{type:'unique',field:event.target.value}:null)}/></Label><details><summary>高级规则</summary><Label>规则 JSON<Textarea disabled={requirementReadState!=='idle'} value={rulesJson} onChange={event=>{markDirty('requirement');setRulesJson(event.target.value);}}/></Label></details><Button disabled={requirementReadState!=='idle'} onClick={()=>run(async()=>{if(await saveRequirement())setEditor('summary');})}>保存需求</Button>{pages.requirements.nextCursor&&<Button onClick={()=>run(()=>moreCollection(draft,'requirements',pages.requirements.nextCursor!))}>更多需求</Button>}</section>}
      </div>}
    </>}
    </fieldset>
  </fieldset>;
}

function SourceTargetPreview({ projectId, target, field=false }: { projectId: string; target: HistoricalTarget; field?:boolean }) {
  const client = useWorkbenchClient();
  const [node, setNode] = useState<SourceNode|null>(null);
  const [locators, setLocators] = useState<any[]>([]);
  const [error, setError] = useState('');
  const token = useRef(0);
  const identity = JSON.stringify(target);
  useEffect(() => {
    const current = ++token.current;
    setNode(null); setLocators([]); setError('');
    if (target.kind !== 'dom-node') return;
    void client.call('historicalNode', { projectId, target, maxBytes: 24576, limit: 10 }).then(source=>{
      if(current!==token.current)return;
      if(!source?.ref || source.ref.nodeId!==target.nodeId || source.ref.frameId!==target.frameId ||
        source.ref.mirrorScopeId!==target.mirrorScopeId || !sameReplayPosition(source.ref.position,target.position)) {
        setError('来源位置已变化，请重新选择。');return;
      }
      setNode(source);
    }).catch(failure=>{if(current===token.current)setError(String(failure));});
    void client.call('historicalLocators',{projectId,target,maxBytes:24576,limit:10}).then(candidates=>{
      if(current===token.current)setLocators(candidates.items||[]);
    }).catch(()=>{if(current===token.current)setLocators([]);});
    return () => { ++token.current; };
  }, [projectId, identity]);
  if (target.kind === 'visual-region') return <p className="notice">截图区域仅是视觉引用，不能生成 DOM 定位器或声称页面字段已在 DOM 验证。</p>;
  const observation=node?.presentation;
  const exact=observation?.status==='present'&&sameReplayPosition(observation.value.sampledAt,target.position);
  const visible=exact&&observation.value.visibility==='visible';
  const text=visible?observation.value.text:node?.text?.status==='present'?node.text.value:undefined;
  const sample=observation?.status==='redacted'||node?.text?.status==='redacted'?'已脱敏':
    text===undefined?'未采到可用文本':text===''?'空字符串':text.length>120?text.slice(0,120)+'…':text;
  const info=<div className="source-target"><strong>原始源结构 · 节点 {target.nodeId}</strong><small>{target.position.recordingId} / {target.position.documentId} / event #{target.position.eventSeq}</small>
    {error && <p className="error-inline">源节点暂不可读：{error}</p>}
    {node && <><p>{node.tagName} · {node.metadataComplete ? '元数据完整' : '元数据不完整'}</p><p>源文本：{node.text?.status === 'present' ? String(node.text.value).slice(0, 180) : node.text?.status || '未知'}</p>
      <p>显示采样：{node.presentation?.status === 'present' ? `${node.presentation.value.visibility} · ${String(node.presentation.value.text).slice(0, 100)}` : node.presentation?.status || '未取样'}</p>
      <div>{Object.entries(node.attributes || {}).slice(0, 8).map(([key, value]) => <small key={key}>{key} = {(value as any).status === 'present' ? String((value as any).value).slice(0, 100) : (value as any).status}</small>)}</div></>}
    {locators.length > 0 && <details><summary>原始属性推导的候选定位器（{locators.length}）</summary>{locators.map((item, index) => <p key={index}><code>{item.steps?.map((step: any) => `${step.strategy}:${step.expression}`).join(' → ')}</code><small>{item.historical?.status} · {item.warnings?.join('、') || '无额外警告'}</small></p>)}</details>}
  </div>;
  return field?<><div className="field-sample" role="status">
    <small>{visible?'点击时页面显示':'源节点文本 · 未确认当时显示值'}</small>
    <strong>{error?'来源读取失败':!node?'正在读取…':sample}</strong>
  </div><details><summary>查看绑定来源</summary>{info}</details></>:info;
}
