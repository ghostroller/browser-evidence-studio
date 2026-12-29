/** @vitest-environment jsdom */
import { setTestWorkbenchClient, clearTestWorkbenchClient } from './workbench-test-client';

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from './workbench-test-client';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '@/renderer/app';
import { decodeEditorSnapshot } from '@/renderer/lib/editor-snapshot';
import { ThemeProvider } from '@/renderer/components/theme-provider';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { WorkspaceManagement } from '@/main/services/workspace-management';
import { FileMaterialService } from '@/materials/service';

const runA = 'run-a-000001';
const runB = 'run-b-000002';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(complete => { resolve = complete; });
  return { promise, resolve };
}

function history(runId: string, suffix: string) {
  return {
    checkpoints: { items: [{
      id: `checkpoint-${suffix}`, key: `key-${suffix}`, title: `${suffix} 保存点`,
      artifactRefs: [`artifact-${suffix}`], metadata: { artifacts: [{ id: `artifact-${suffix}`, kind: `DOM ${suffix}` }] },
    }] },
  };
}

function stubLayout() {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (timer: number) => clearTimeout(timer));
}

const state = {
  projects: [{ id: 'project-1', name: 'Test project' }],
  profiles: [{ id: 'profile-1', projectId: 'project-1', name: 'Test profile' }],
  runs: [runA, runB].map(id => ({ id, projectId: 'project-1', kind: 'demonstrate', status: 'sealed' })),
};

/** Only the new workspace bootstrap is stubbed; archive reads below retain each
 * test's deferred, run-scoped responses and original stale-result assertions. */
function emptyWorkspace(method: string) {
  const draft = { draftId: 'empty-working-copy', draftRevision: 0, name: '当前工作副本', status: 'available' };
  if (method === 'workingMaterialDraft' || method === 'materialDraft') return draft;
  if (method === 'materialDrafts') return { items: [draft], outputTruncated: false };
  if (['materialRevisions', 'materialCollection', 'authoringRecovery'].includes(method)) return { items: [], outputTruncated: false };
  if (method === 'materialCatalog') return { schemaVersion: 1, catalogRevision: 0, workingDraftId: draft.draftId, drafts: { [draft.draftId]: { name: draft.name, hidden: false } }, revisions: {}, recordings: {} };
  throw new Error(`Unexpected studio method: ${method}`);
}

test('unknown recording ownership is inspectable without attributing another project or starting recovery', async () => {
  stubLayout();
  const call = vi.fn(async (method: string) => {
    if (method === 'state') return { ...state, runs: [{id:runA,status:'unreadable'}, {id:runB,projectId:'foreign',status:'unreadable'}] };
    if (method === 'presentation') return undefined;
    if (method === 'inspectRunRecovery') return {runId:runA,status:'unreadable',inspection:{state:'corrupt',message:'unknown owner'},canRecover:false,canRecoverIndexes:false};
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(<ThemeProvider initial={{ theme: 'light', layout: {} }}><App /></ThemeProvider>);
  fireEvent.click(await screen.findByText('有 1 条录制无法识别所属项目'));
  expect(screen.queryByRole('button',{name:'检查录制 '+runB})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'检查录制 '+runA}));
  await waitFor(()=>expect(call).toHaveBeenCalledWith('inspectRunRecovery',{runId:runA}));
  expect(screen.queryByText('安全恢复存档')).toBeNull();
  expect(call.mock.calls.some(([method])=>method==='recoverRun')).toBe(false);
});

async function recoverOtherProject(options: { mismatch?: boolean; unsaved?: boolean; save?: Promise<void>; previous?: 'replay' | 'diagnosis' } = {}) {
  stubLayout();
  const owner = { id: 'project-2', name: 'Recovered project' };
  const restored = { id: runB, projectId: owner.id, status: 'interrupted', kind: 'demonstrate' };
  let recovered = false;
  const pendingHistory = deferred<ReturnType<typeof history>>();
  const call = vi.fn(async (method: string, body?: { runId?: string }) => {
    if (method === 'history' && body?.runId === runA) {
      return options.previous === 'diagnosis' ? pendingHistory.promise : history(runA, 'A');
    }
    if (method === 'recordingStreams' || method === 'recordingForeground') return { items: [] };
    if (method === 'state') return {
      ...state, projects: [...state.projects, owner],
      runs: [...(options.previous ? [state.runs[0]] : []), recovered ? restored : { id: runB, status: 'unreadable' }],
    };
    if (method === 'presentation') return;
    if (method === 'inspectRunRecovery') return {
      runId: runB, status: 'unreadable', inspection: { state: 'dead', lockFingerprint: 'lock' }, canRecover: true,
    };
    if (method === 'recoverRun') { recovered = true; return { runId: runB, status: 'interrupted' }; }
    if (method === 'history') return {
      ...history(runB, 'B'), summary: { run: options.mismatch ? { ...restored, projectId: 'project-1' } : restored },
    };
    if (method === 'editMaterialDraft') {
      if (!options.save) throw new Error('synthetic save refused');
      await options.save;
      return { status: 'saved', draft: { draftId: 'empty-working-copy', draftRevision: 1 }, createdIds: [] };
    }
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(<ThemeProvider initial={{ theme: 'light', layout: {} }}><App /></ThemeProvider>);
  if (options.unsaved) { await openTaskEditor(); await editObjective('保留原项目的输入'); }
  if (options.previous) {
    await screen.findByText('有 1 条录制无法识别所属项目');
    await showRecordingArchive();
    fireEvent.click(recordingDiagnostics(runA).getByRole('button', { name: '原件诊断' }));
    expect(call).toHaveBeenCalledWith('history', { runId: runA });
    if (options.previous === 'replay') {
      await screen.findByText('A 保存点');
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '返回工作台' }));
      fireEvent.click(screen.getByRole('button', { name: '打开历史回放' }));
      await screen.findByRole('button', { name: '返回实时页面' });
    }
  }
  fireEvent.click(await screen.findByText('有 1 条录制无法识别所属项目'));
  const project = screen.getByLabelText<HTMLSelectElement>('项目');
  expect(project.value).toBe('project-1');
  fireEvent.click(screen.getByRole('button', { name: '检查录制 ' + runB }));
  const dialog = within(await screen.findByRole('dialog'));
  const recover = await dialog.findByRole('button', { name: '安全恢复存档' });
  if (options.previous === 'diagnosis') {
    await act(async () => pendingHistory.resolve(history(runA, 'A')));
    expect(dialog.queryByText('A 保存点')).toBeNull();
    expect(recover.isConnected).toBe(true);
  }
  fireEvent.click(recover);
  const open = await dialog.findByRole<HTMLButtonElement>('button', { name: '查看已保存材料' });
  await waitFor(() => expect(open.disabled).toBe(false));
  expect(call).toHaveBeenCalledWith('recoverRun', { runId: runB, expectedFingerprint: 'lock' });
  expect(project.value).toBe('project-1');
  fireEvent.click(open);
  return { project, owner, call, dialog };
}

test('opening a recovered recording switches to its actual project and reads that recording', async () => {
  const { project, owner, call, dialog } = await recoverOtherProject();
  await dialog.findByText('B 保存点');
  expect(project.value).toBe(owner.id);
  expect(call).toHaveBeenCalledWith('history', { runId: runB });
  expect(dialog.queryByText(/原件与当前录制或项目不匹配/)).toBeNull();
});

test('cross-project recovery closes the old replay before changing its project', async () => {
  const { dialog, call, owner } = await recoverOtherProject({ previous: 'replay' });
  await dialog.findByText('B 保存点');
  expect(screen.queryByRole('button', { name: '返回实时页面', hidden: true })).toBeNull();
  expect(call).not.toHaveBeenCalledWith('recordingStreams', expect.objectContaining({ projectId: owner.id, recordingId: runA }));
});

test('a late diagnosis cannot replace the recovery dialog of another recording', async () => {
  const { dialog } = await recoverOtherProject({ previous: 'diagnosis' });
  await dialog.findByText('B 保存点');
});

test('recovery cannot leave an unsaved project when saving fails', async () => {
  const { project, call, dialog } = await recoverOtherProject({ unsaved: true });
  await dialog.findByText(/未保存/);
  expect(project.value).toBe('project-1');
  expect(call.mock.calls.some(([method]) => method === 'history')).toBe(false);
  fireEvent.click(dialog.getByRole('button', { name: '返回工作台' }));
  await screen.findByDisplayValue('保留原项目的输入');
  expect(screen.getByText(/synthetic save refused/)).toBeTruthy();
});

test('viewing restored evidence waits for the original project to finish saving', async () => {
  const save = deferred<void>();
  const { project, owner, call, dialog } = await recoverOtherProject({ unsaved: true, save: save.promise });
  await waitFor(() => expect(call.mock.calls.some(([method]) => method === 'editMaterialDraft')).toBe(true));
  expect(project.value).toBe('project-1');
  expect(dialog.getByRole<HTMLButtonElement>('button', { name: '查看已保存材料' }).disabled).toBe(true);
  expect(call.mock.calls.some(([method]) => method === 'history')).toBe(false);
  await act(async () => save.resolve());
  await dialog.findByText('B 保存点');
  expect(project.value).toBe(owner.id);
  expect(call.mock.calls.filter(([method]) => method === 'editMaterialDraft')).toHaveLength(1);
});

test('closing the recovery dialog cancels a project switch waiting for a save', async () => {
  const save = deferred<void>();
  const { project, call, dialog } = await recoverOtherProject({ unsaved: true, save: save.promise });
  await waitFor(() => expect(call.mock.calls.some(([method]) => method === 'editMaterialDraft')).toBe(true));
  fireEvent.click(dialog.getByRole('button', { name: '返回工作台' }));
  await act(async () => save.resolve());
  await screen.findByText(/当前工作副本 · 已保存/);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(project.value).toBe('project-1');
  expect(call.mock.calls.some(([method]) => method === 'history')).toBe(false);
});

test('cross-project recovery still rejects receipts that belong to the previous project', async () => {
  const { project, owner, dialog } = await recoverOtherProject({ mismatch: true });
  await dialog.findByText(/原件与当前录制或项目不匹配/);
  expect(project.value).toBe(owner.id);
  expect(dialog.queryByText('B 保存点')).toBeNull();
});

async function showRecordingArchive() {
  const tools = screen.getByRole('button',{name:'更多工具'});
  await waitFor(()=>expect((tools as HTMLButtonElement).disabled).toBe(false));
  if (tools.getAttribute('aria-expanded')!=='true') fireEvent.click(tools);
  await waitFor(() => expect((screen.getByRole('button', { name: '保存修改' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.mouseDown(screen.getByRole('tab', { name: '存档' }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('button', { name: '原始录制' }));
  await screen.findByRole('region', { name: '原始录制存档' });
  await screen.findByRole('heading', { level: 4, name: new RegExp(runA) });
}

function recordingDiagnostics(runId: string) {
  const heading = screen.getByRole('heading', { level: 4, name: new RegExp(runId) });
  fireEvent.click(within(heading.closest('section')!).getByRole('button', { name: '查看录制详情' }));
  const recording = within(screen.getByRole('region', { name: '录制详情' }));
  const summary = recording.getByText('录制管理与诊断');
  if (!(summary.parentElement as HTMLDetailsElement).open) fireEvent.click(summary);
  return recording;
}

test('registered projects default to daily execution without initializing an editor or showing debug controls',async()=>{
  stubLayout();
  const current = {...state, projects:[{...state.projects[0],scriptDirectory:'registered'}, {id:'other',name:'New project'}]};
  const call = vi.fn(async(method:string)=>{
    if(method==='state')return current;
    if(method==='workflowInputSchema')return {schema:null,entryKind:'standalone',scriptFingerprint:'code'};
    if(method==='presentation')return;
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({call,bounds:vi.fn()});
  render(<ThemeProvider initial={{ theme:'light',layout:{} }}><App/></ThemeProvider>);
  await screen.findByText(/普通脚本/);
  expect(screen.getByRole('button',{name:'运行已有任务'}).getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByLabelText('运行方式')).toBeNull();
  expect(screen.queryByText('合成站点')).toBeNull();
  expect(screen.queryByRole('button',{name:'交给 Agent 控制'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'制作新任务'}));
  fireEvent.click(screen.getByRole('button',{name:'审阅并登记脚本'}));
  await screen.findByText(/普通脚本/);
  fireEvent.change(screen.getByLabelText('项目'),{target:{value:'other'}});
  expect(screen.getByRole('button',{name:'制作新任务'}).getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByRole('button',{name:'交给 Agent'})).toBeNull();
  expect(call.mock.calls.some(([method])=>method==='workingMaterialDraft'||method==='materialRevisions')).toBe(false);
});

test('recording, sealing and tutorial preview do not consult legacy evidence until a receipt tab is requested', async () => {
  stubLayout();
  let sealed = false;
  const active = {id:runA,projectId:'project-1',profileId:'profile-1',controller:'human',execution:'ready',capture:'recording',pages:[]};
  const call=vi.fn(async(method:string)=>{
    if(method==='state')return {...state,runs:[{...state.runs[0],status:sealed?'sealed':'recording'}],active:sealed?null:active};
    if(method==='seal'){sealed=true;return {status:'sealed'};}
    if(method==='history')return history(runA,'A');
    if(method==='presentation'||method==='narration')return;
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({call,bounds:vi.fn()});
  render(<ThemeProvider initial={{theme:'light',layout:{}}}><App/></ThemeProvider>);
  fireEvent.click(await screen.findByRole('button',{name:'结束并封存'}));
  const tutorial=await screen.findByRole<HTMLButtonElement>('button',{name:'导出示范教程'});
  await waitFor(()=>expect(tutorial.disabled).toBe(false));
  fireEvent.click(tutorial);
  const dialog = within(await screen.findByRole('dialog'));
  await dialog.findByText('离线教程');
  expect(call.mock.calls.some(([method])=>['history','workingMaterialDraft','materialRevisions'].includes(method))).toBe(false);
  fireEvent.mouseDown(dialog.getByRole('tab',{name:'原件收据'}),{button:0,ctrlKey:false});
  await dialog.findByText('A 保存点');
  expect(call).toHaveBeenCalledWith('history',{runId:runA});
});

test('ordinary results allow review without a demonstration or a history read, keeping original access',async()=>{
  stubLayout();
  let available = false;
  const ordinary = {id:'ordinary',runId:runA,projectId:'project-1',profileId:'profile-1',status:'completed',startedAt:'2026-12-29T11:00:00Z'};
  const call=vi.fn(async(method:string)=>{
    if(method==='state')return {...state,projects:[{...state.projects[0],scriptDirectory:'registered'}],validations:[ordinary]};
    if(method==='workflowInputSchema')return {schema:null,entryKind:'standalone',scriptFingerprint:'code'};
    if(method==='validation')return {...ordinary,result:{durationMs:1,output:{count:1},validation:{requirements:[],overall:'not-run',executionVerdict:'pass',versionVerdict:'pass'}}};
    if(method==='reviews')return {items:[]};
    if(method==='history'){
      if(!available)throw new Error('synthetic receipt unavailable');
      return history(runA,'A');
    }
    if(method==='presentation')return;
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({call,bounds:vi.fn()});
  render(<ThemeProvider initial={{theme:'light',layout:{}}}><App/></ThemeProvider>);
  await screen.findByText(/普通脚本/);
  fireEvent.click(screen.getByText('查看本次结果'));
  const dialog = within(await screen.findByRole('dialog'));
  await dialog.findByText('当前验收尚无人工判定。');
  expect(dialog.queryByLabelText('同项目人工示范')).toBeNull();
  expect(dialog.getByText('执行版本')).toBeTruthy();
  expect(call.mock.calls.some(([method])=>['history','checkpoints','materialRevisions','workingMaterialDraft'].includes(method))).toBe(false);
  fireEvent.mouseDown(dialog.getByRole('tab',{name:'原件收据'}),{button:0,ctrlKey:false});
  await dialog.findByText(/synthetic receipt unavailable/);
  expect(dialog.queryByText(/没有 checkpoint/)).toBeNull();
  expect(call).toHaveBeenCalledWith('history',{runId:runA});
  available=true;
  fireEvent.click(dialog.getByText('重新读取原件'));
  await dialog.findByText('A 保存点');
});

test('an unavailable working copy does not block archive reads or returning to a daily task',async()=>{
  stubLayout();
  const call=vi.fn(async(method:string)=>{
    if(method==='state')return state;
    if(method==='presentation')return;
    if(method==='workingMaterialDraft')throw new Error('synthetic draft unavailable');
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({call,bounds:vi.fn()});
  render(<ThemeProvider initial={{theme:'light',layout:{}}}><App/></ThemeProvider>);
  const tools=await screen.findByRole<HTMLButtonElement>('button',{name:'更多工具'});
  await waitFor(()=>expect(tools.disabled).toBe(false));
  fireEvent.click(tools);
  await screen.findByText(/synthetic draft unavailable/);
  fireEvent.mouseDown(screen.getByRole('tab',{name:'存档'}),{button:0,ctrlKey:false});
  await waitFor(()=>expect(call.mock.calls.filter(([method])=>method==='materialRevisions')).toHaveLength(1));
  fireEvent.click(await screen.findByRole('button',{name:'原始录制'}));
  await screen.findByRole('heading',{level:4,name:new RegExp(runA)});
  fireEvent.click(screen.getByRole('button',{name:'制作新任务'}));
  await waitFor(()=>expect(screen.queryByText('存档中心')).toBeNull());
  expect(screen.getByRole('button',{name:'导出示范教程'})).toBeTruthy();
});

async function openTaskEditor() {
  const tools = await screen.findByRole<HTMLButtonElement>('button', { name: '更多工具' });
  await waitFor(() => expect(tools.disabled).toBe(false));
  fireEvent.click(tools);
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: '保存修改' }).disabled).toBe(false));
  return tools;
}

async function editObjective(value: string) {
  fireEvent.click(screen.getByText('任务目标与共享需求'));
  fireEvent.click(screen.getByRole('button', { name: '编辑任务目标' }));
  const input = await screen.findByLabelText('任务目标');
  await waitFor(() => expect(screen.queryByText('正在处理资料，请稍候…')).toBeNull());
  fireEvent.change(input, { target: { value } });
}

test('leaving a modified editor waits for save and reread, releases navigation and reopens cleanly', async () => {
  stubLayout();
  const save = deferred<void>(), reread = deferred<void>(), reading = deferred<void>();
  const context = { projectId: 'project-1', draftId: 'empty-working-copy' };
  const snapshot = () => decodeEditorSnapshot(localStorage.getItem('bes.editor.project-1.empty-working-copy'), context);
  const objective = '已确认的合成目标';
  let draft = { ...context, draftRevision: 0, taskBrief: { objective: '', scope: '' } };
  const call = vi.fn(async (method: string) => {
    if (method === 'state') return state;
    if (method === 'presentation') return;
    if (method === 'workingMaterialDraft' || method === 'materialDraft') return draft;
    if (method === 'editMaterialDraft') {
      await save.promise;
      draft = { ...draft, draftRevision: 1, taskBrief: { objective, scope: '' } };
      return { status: 'saved', draft, createdIds: [] };
    }
    if (method === 'materialCollection' && draft.draftRevision) {
      reading.resolve();
      await reread.promise;
    }
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(<ThemeProvider initial={{ theme: 'light', layout: {} }}><App /></ThemeProvider>);
  const tools = await openTaskEditor();
  const create = screen.getByRole<HTMLButtonElement>('button', { name: '制作新任务' });
  const run = screen.getByRole<HTMLButtonElement>('button', { name: '运行已有任务' });
  const locks = () => [create.disabled, run.disabled, tools.disabled];
  await editObjective(objective);
  expect(snapshot()).toMatchObject({ snapshot: { draftRevision: 0, dirty: ['brief'] } });
  fireEvent.click(run);
  await waitFor(() => expect(call).toHaveBeenCalledWith('editMaterialDraft', {
    ...context, expectedDraftRevision: 0, edits: [{ operation: 'task-brief', taskBrief: { objective, scope: '' } }],
  }));
  expect(locks()).toEqual([true, true, true]);
  await act(async () => { save.resolve(); await reading.promise; });
  expect(locks()).toEqual([true, true, true]);
  const duringRead = snapshot();
  await act(async () => reread.resolve());
  await screen.findByRole('heading', { name: '运行脚本与查看历史' });
  expect.soft(locks()).toEqual([false, false, false]);
  const clean = { snapshot: { draftRevision: 1, dirty: [], briefObjective: objective } };
  expect.soft(duringRead).toMatchObject(clean);
  expect(snapshot()).toMatchObject(clean);
  expect(screen.queryByText('正在处理资料，请稍候…')).toBeNull();
  fireEvent.click(create);
  await openTaskEditor();
  expect((await screen.findByLabelText<HTMLTextAreaElement>('任务目标')).value).toBe(objective);
  fireEvent.click(tools);
  await waitFor(() => expect(tools.getAttribute('aria-expanded')).toBe('false'));
  expect(call.mock.calls.filter(([method]) => method === 'editMaterialDraft')).toHaveLength(1);
});

test.each(['empty', 'fixed', 'copy'])('a failed initial draft read permits explicit copy creation (%s)', async mode => {
  stubLayout();
  const fixed = { revisionId: 'healthy', contentHash: 'stored-hash', status: 'available', displayNumber: 2 };
  const broken = { draftId: 'broken', status: 'unavailable', reason: 'INVALID_RECORD' };
  const other = { draftId: 'other', draftRevision: 4, status: 'available' };
  const created = { draftId: 'new-copy', draftRevision: 0, status: 'available' };
  let current = broken.draftId, added = false;
  const call = vi.fn(async (method: string, body?: { draftId?: string }) => {
    if (method === 'state') return state;
    if (method === 'presentation') return;
    if (method === 'workingMaterialDraft') throw new Error('synthetic draft unavailable');
    if (method === 'materialDrafts') return { items: added ? [created, broken, other] : [broken, other], outputTruncated: false };
    if (method === 'materialCatalog') return {
      catalogRevision: 1, workingDraftId: current, revisions: {}, recordings: {},
      drafts: { broken: { name: '损坏的工作副本' }, other: { name: '可用副本' }, 'new-copy': { name: '新副本' } },
    };
    if (method === 'materialRevisions') return { items: [fixed], outputTruncated: false };
    if (method === 'materialRevision') return { ...fixed, taskBrief: { objective: '可读的合成版本' } };
    if (method === 'materialDraftDiff') return { items: [], outputTruncated: false };
    if (method === 'materialDraft') return body?.draftId === other.draftId ? other : created;
    if (method === 'copyMaterialDraft' || method === 'createMaterialDraft') { added = true; return created; }
    if (method === 'setWorkingMaterialDraft') { current = created.draftId; return created; }
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(<ThemeProvider initial={{ theme: 'light', layout: {} }}><App /></ThemeProvider>);
  const tools = await screen.findByRole<HTMLButtonElement>('button', { name: '更多工具' });
  await waitFor(() => expect(tools.disabled).toBe(false));
  fireEvent.click(tools);
  await screen.findByText(/synthetic draft unavailable/);
  fireEvent.mouseDown(screen.getByRole('tab', { name: '存档' }), { button: 0 });
  await screen.findByRole('button', { name: '查看固定版本' });
  if (mode === 'fixed') {
    fireEvent.click(screen.getByRole('button', { name: '查看固定版本' }));
    await screen.findByText('可读的合成版本');
    expect(call).toHaveBeenCalledWith('materialRevision', { projectId: 'project-1', revisionId: fixed.revisionId, contentHash: fixed.contentHash });
    expect(call.mock.calls.some(([method]) => method === 'createMaterialDraft')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '基于此版继续编辑' }));
  } else {
    fireEvent.click(screen.getByRole('button', { name: '工作副本' }));
    await screen.findByText(/副本读取失败/);
    if (mode === 'copy') {
      fireEvent.click(screen.getByRole('button', { name: '返回副本列表' }));
      const row = screen.getByText('可用副本').closest('section')!;
      fireEvent.click(within(row).getByRole('button', { name: '管理此副本' }));
      fireEvent.click(screen.getByRole('button', { name: '查看副本差异' }));
      await screen.findByText('没有内容差异');
      fireEvent.click(screen.getByRole('button', { name: '复制工作副本' }));
      await screen.findByText(/已复制工作副本/);
      expect(call).toHaveBeenCalledWith('copyMaterialDraft', {
        projectId: 'project-1', draftId: other.draftId, expectedDraftRevision: 4, operationId: expect.any(String),
      });
      expect(current).toBe(broken.draftId);
      expect(call.mock.calls.some(([method]) => method === 'editMaterialDraft')).toBe(false);
      return;
    }
    fireEvent.click(screen.getByRole('button', { name: '新建工作副本' }));
  }
  await screen.findByText('已创建工作副本并设为当前。');
  expect(call).toHaveBeenCalledWith('createMaterialDraft', {
    projectId: 'project-1', operationId: expect.any(String), ...(mode === 'fixed' ? { baseRevisionId: fixed.revisionId } : {}),
  });
  expect(call).toHaveBeenCalledWith('setWorkingMaterialDraft', { projectId: 'project-1', draftId: created.draftId });
  expect(call.mock.calls.some(([method]) => method === 'editMaterialDraft')).toBe(false);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '保存修改' }).disabled).toBe(false);
});

test('opening run tools lists versions once and only opens the working copy on demand',async()=>{
  stubLayout();
  const fixed={revisionId:'fixed-a',contentHash:'stored-hash',status:'available',name:'Fixed A'};
  const call=vi.fn(async(method:string)=>{
    if(method==='state')return {...state,projects:[{...state.projects[0],scriptDirectory:'registered'}]};
    if(method==='workflowInputSchema')return {schema:null,entryKind:'standalone',scriptFingerprint:'code'};
    if(method==='materialRevisions')return {items:[fixed]};
    if(method==='presentation')return;
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({call,bounds:vi.fn()});
  render(<ThemeProvider initial={{theme:'light',layout:{}}}><App/></ThemeProvider>);
  await screen.findByText(/普通脚本/);
  fireEvent.click(screen.getByRole('button',{name:'更多工具'}));
  await screen.findByRole('option',{name:/Fixed A/});
  expect(call.mock.calls.some(([method])=>['materialDrafts','workingMaterialDraft','previewImplementation'].includes(method))).toBe(false);
  fireEvent.change(screen.getByLabelText('固定任务资料版本'),{target:{value:'fixed-a'}});
  fireEvent.click(screen.getByText('打开实现映射'));
  const mapping=await screen.findByRole<HTMLButtonElement>('button',{name:'读取实现器映射'});
  await waitFor(()=>expect(mapping.disabled).toBe(false));
  expect(call.mock.calls.filter(([method])=>method==='workingMaterialDraft')).toHaveLength(1);
  expect(call.mock.calls.filter(([method])=>method==='materialRevisions')).toHaveLength(1);
  expect(call.mock.calls.some(([method])=>method==='previewImplementation')).toBe(false);
  fireEvent.click(screen.getByRole('button',{name:'运行已有任务'}));
  await waitFor(()=>expect(screen.queryByText('读取实现器映射')).toBeNull());
  expect((screen.getByLabelText('固定任务资料版本') as HTMLSelectElement).value).toBe('fixed-a');
  expect(document.querySelector('.material-workbench')).toBeNull();
});

test('history selection opens the editor for the last active recording after an external seal', async () => {
  stubLayout();
  let changed=()=>{}, sealed=false;
  const call=vi.fn(async(method:string)=>{
    if(method==='state')return {...state,projects:[{...state.projects[0],scriptDirectory:'registered'}],
      runs:[{...state.runs[0],kind:'validate',status:sealed?'sealed':'recording'}],
      active:sealed?null:{id:runA,projectId:'project-1',profileId:'profile-1',controller:'human',execution:'ready',capture:'recording',pages:[]}};
    if(method==='workflowInputSchema')return {schema:null,entryKind:'standalone',scriptFingerprint:'code'};
    if(method==='presentation')return;
    if(method==='history')return history(runA,'A');
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({call,bounds:vi.fn(),onChanged:listener=>{changed=listener;return ()=>{};}});
  render(<ThemeProvider initial={{theme:'light',layout:{}}}><App/></ThemeProvider>);
  await screen.findByText(/普通脚本/);
  sealed=true;changed();
  await waitFor(()=>expect(screen.queryByText('结束并封存')).toBeNull());
  fireEvent.click(screen.getByRole('button',{name:'更多工具'}));
  expect(screen.getByText('打开实现映射')).toBeTruthy();
  fireEvent.click(screen.getByText('选取元素（历史页）'));
  await screen.findByRole('button',{name:'新增保存点'});
  expect(call.mock.calls.some(([method])=>method==='history')).toBe(false);
  fireEvent.click(screen.getByText('打开证据时间线'));
  await screen.findByText('A 保存点');
  expect(call).toHaveBeenCalledWith('history',{runId:runA});
});

test('a slow ordinary report cannot replace the subsequently selected fixed execution', async () => {
  stubLayout();
  const later = deferred<unknown>();
  const ordinary = {id:'ordinary', runId:runA, projectId:'project-1', profileId:'profile-1', status:'completed', startedAt:'2026-12-29T11:00:00Z'};
  const fixed = {...ordinary,id:'fixed',executionId:'fixed',runId:runB,startedAt:'2026-12-29T10:00:00Z'};
  const call=vi.fn(async(method:string)=>{
    if(method==='state')return {...state,projects:[{...state.projects[0],scriptDirectory:'registered'}],validations:[ordinary,fixed]};
    if(method==='workflowInputSchema')return {schema:null,entryKind:'standalone',scriptFingerprint:'code'};
    if(method==='validation')return later.promise;
    if(method==='execution')return {status:'completed',runId:runB,validationId:'fixed',binding:{projectId:'project-1',executionId:'fixed'}};
    if(method==='executionItems'||method==='executionReports')return {items:[]};
    if(method==='presentation')return;
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({call,bounds:vi.fn()});
  render(<ThemeProvider initial={{theme:'light',layout:{}}}><App/></ThemeProvider>);
  await screen.findByText(/普通脚本/);
  const [a,b]=screen.getAllByText('查看本次结果');
  fireEvent.click(b.closest('details')!.querySelector('summary')!);
  fireEvent.click(a);
  fireEvent.click(b);
  await screen.findByText('执行结果中心');
  await act(async()=>{later.resolve(ordinary);});
  expect(screen.getByText('执行结果中心')).toBeTruthy();
  expect(call.mock.calls.some(([method])=>method==='history')).toBe(false);
});

test('capture cancellation targets the visible operation independently of tools and other pending commands', async () => {
  stubLayout();
  const save = deferred<unknown>();
  const active = { id: runA, projectId: 'project-1', profileId: 'profile-1', execution: 'ready', controller: 'human', leaseEpoch: 1, pages: [] };
  let checkpoint: { id: string; phase: string } | null = null;
  const call = vi.fn(async (method: string) => {
    if (method === 'state') return { ...state, active: {...active, locked:!!checkpoint, checkpoint} };
    if (method === 'presentation') return;
    if (method === 'saveProfile') return save.promise;
    if (method === 'cancelCheckpoint') { checkpoint = null; return {cancelled:true,operationId:'capture-2'}; }
    return emptyWorkspace(method);
  });
  let changed = () => {};
  setTestWorkbenchClient({call,bounds:vi.fn(),onChanged:listener=>{changed=listener;return ()=>{};}});
  render(<ThemeProvider initial={{theme:'light',layout:{}}}><App/></ThemeProvider>);
  await screen.findByText('Test project');
  const button = () => screen.getByRole<HTMLButtonElement>('button',{name:'取消采集'});
  fireEvent.click(screen.getByRole('button',{name:'保存登录状态'}));
  checkpoint = {id:'capture-1',phase:'saving'};
  changed();
  await screen.findByText('正在保存原件');
  expect(button().disabled).toBe(true);
  checkpoint = {id:'capture-2',phase:'capturing'};
  changed();
  await waitFor(()=>expect(button().disabled).toBe(false));
  expect((screen.getByRole('button',{name:'恢复人工输入'}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(button());
  await waitFor(()=>expect(screen.queryByText('取消采集')).toBeNull());
  expect(call).toHaveBeenCalledWith('cancelCheckpoint',{runId:runA,operationId:'capture-2'});
  expect((screen.getByRole('button',{name:'保存登录状态'}) as HTMLButtonElement).disabled).toBe(true);
  expect(call.mock.calls.some(([method])=>method==='workingMaterialDraft')).toBe(false);
  await act(async()=>{save.resolve({});});
});

test('urgent stop remains available during an unrelated pending request and targets the active run', async () => {
  stubLayout();
  const pendingSave = deferred<unknown>();
  const active = { id: runA, projectId: 'project-1', profileId: 'profile-1', execution: 'ready', controller: 'human', leaseEpoch: 1, pages: [] };
  const call = vi.fn(async (method: string) => {
    if (method === 'state') return { ...state, active };
    if (method === 'history') return { checkpoints: { items: [] } };
    if (method === 'presentation') return undefined;
    if (method === 'saveProfile') return pendingSave.promise;
    if (method === 'stopRunner') return { stopped: true };
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(<ThemeProvider initial={{ theme: 'light', layout: {} }}><App /></ThemeProvider>);
  await waitFor(() => expect((screen.getByRole('button', { name: '保存登录状态' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button',{name:'运行已有任务'}));
  fireEvent.click(screen.getByRole('button', { name: '保存登录状态' }));
  await waitFor(() => expect(call).toHaveBeenCalledWith('saveProfile', {}));
  const stop = screen.getByRole('button', { name: '停止并接管' }) as HTMLButtonElement;
  expect(stop.disabled).toBe(false);
  expect((screen.getByRole('button', { name: '全局停止自动化' }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(stop);
  await waitFor(() => expect(call).toHaveBeenCalledWith('stopRunner', { runId: runA, sessionId:undefined, validationId: undefined }));
  await act(async () => pendingSave.resolve({}));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  clearTestWorkbenchClient();
});

test('quick project creation retries the same operation after a lost response',async()=>{
  stubLayout();let saved:any,first=true;const receipts=new Map<string,any>();
  const call=vi.fn(async(method:string,body:any={})=>{
    if(method==='state')return {projects:saved?[saved]:[],profiles:[],runs:[]};
    if(method==='presentation')return undefined;
    if(method==='createProject'){
      if(!receipts.has(body.operationId)){saved={id:'project-1',name:body.name,objective:body.objective};receipts.set(body.operationId,saved);}
      if(first){first=false;throw new Error('reply lost');}return receipts.get(body.operationId);
    }
    return emptyWorkspace(method);
  });setTestWorkbenchClient({call,bounds:vi.fn()});
  render(<ThemeProvider initial={{theme:'light',layout:{}}}><App/></ThemeProvider>);
  fireEvent.click(screen.getByRole('button',{name:'新建项目'}));fireEvent.change(screen.getByLabelText('项目名称'),{target:{value:'Synthetic retry'}});
  fireEvent.click(screen.getByRole('button',{name:'创建项目'}));await screen.findAllByText(/reply lost/);
  expect((screen.getByLabelText('项目名称') as HTMLInputElement).value).toBe('Synthetic retry');
  fireEvent.click(screen.getByRole('button',{name:'创建项目'}));await waitFor(()=>expect(screen.queryByLabelText('项目名称')).toBeNull());
  const attempts=call.mock.calls.filter(([method])=>method==='createProject');expect(attempts).toHaveLength(2);expect(attempts[0][1].operationId).toBeTruthy();expect(attempts[1][1].operationId).toBe(attempts[0][1].operationId);expect(receipts.size).toBe(1);
});

test('first management project stays unused across modal close; only opening tools prepares one real workspace',async()=>{
  stubLayout();await mkdir('output/app-management',{recursive:true});const root=await mkdtemp(path.resolve('output/app-management/case-'));
  const host={root,projects:[] as any[],profiles:[] as any[],state:()=>({})},management=new WorkspaceManagement(host),materials=new FileMaterialService(root);
  const materialBootstraps=new Map<string,ReturnType<FileMaterialService['workingDraft']>>();
  const call=vi.fn(async(method:string,body:any={})=>{
    if(method==='state')return {projects:host.projects,profiles:host.profiles,runs:[]};
    if(method==='presentation')return undefined;
    if(['createProject','updateProject','managementDependencies','manageProject'].includes(method))return (management as any)[method](body);
    if(method==='workingMaterialDraft'){const result=materials.workingDraft(body.projectId);materialBootstraps.set(body.projectId,result);return result;}
    if(method==='materialDraft')return materials.getDraft(body.projectId,body.draftId);
    if(method==='materialDrafts')return materials.listDrafts(body.projectId,body);
    if(method==='materialRevisions')return materials.listRevisions(body.projectId,body);
    return emptyWorkspace(method);
  });setTestWorkbenchClient({call,bounds:vi.fn()});
  render(<ThemeProvider initial={{theme:'light',layout:{}}}><App/></ThemeProvider>);
  await waitFor(()=>expect(call).toHaveBeenCalledWith('state', {}));
  fireEvent.click(screen.getByRole('button',{name:'项目与环境管理'}));
  const dialog=within(await screen.findByRole('dialog'));
  fireEvent.click(dialog.getByRole('button',{name:'新建项目'}));fireEvent.change(dialog.getByLabelText('项目名称'),{target:{value:'Unused first project'}});
  fireEvent.click(dialog.getByRole('button',{name:'创建项目'}));await dialog.findByText('项目已创建，可继续修改资料或设为当前浏览项目。');
  const first=host.projects[0];expect((await management.managementDependencies({projectId:first.id})).canDelete).toBe(true);
  fireEvent.click(dialog.getByRole('button',{name:'返回工作台'}));
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());expect((screen.getByLabelText('项目') as HTMLSelectElement).value).toBe('');
  expect(call.mock.calls.some(([method])=>method==='workingMaterialDraft')).toBe(false);
  fireEvent.click(screen.getByRole('button',{name:'项目与环境管理'}));const reopened=within(await screen.findByRole('dialog'));
  fireEvent.click(reopened.getByRole('button',{name:'Unused first project'}));fireEvent.click(reopened.getByText('项目归档与删除'));fireEvent.click(reopened.getByRole('button',{name:'检查并删除空项目'}));
  fireEvent.click(await reopened.findByRole('button',{name:'确认删除空对象'}));await reopened.findByText('管理状态已保存；历史资料保持可读。');
  expect(host.projects).toHaveLength(0);expect(JSON.parse(await readFile(path.join(root,'workspace.json'),'utf8')).projects).toHaveLength(0);
  fireEvent.click(reopened.getByRole('button',{name:'新建项目'}));fireEvent.change(reopened.getByLabelText('项目名称'),{target:{value:'Ready project'}});
  fireEvent.click(reopened.getByRole('button',{name:'创建项目'}));await reopened.findByText('项目已创建，可继续修改资料或设为当前浏览项目。');
  fireEvent.click(reopened.getByRole('button',{name:'设为当前浏览项目'}));
  await reopened.findByText('已切换浏览项目；打开的浏览器环境保持原归属。');
  fireEvent.click(reopened.getByRole('button',{name:'返回工作台'}));
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(()=>expect((screen.getByLabelText('项目') as HTMLSelectElement).value).toBe(host.projects[0].id));
  expect(materialBootstraps.has(host.projects[0].id)).toBe(false);
  fireEvent.click(screen.getByRole('button',{name:'更多工具'}));
  await waitFor(()=>expect(call.mock.calls.some(([method,body])=>method==='workingMaterialDraft'&&body.projectId===host.projects[0].id)).toBe(true));
  // A transport invocation does not mean the real Windows writer has published.
  // Await that actual operation and the UI's authoritative ready state before disk assertions.
  const bootstrap=materialBootstraps.get(host.projects[0].id);expect(bootstrap).toBeDefined();
  await act(async()=>{await bootstrap;});
  await waitFor(()=>expect((screen.getByRole('button',{name:'保存修改'}) as HTMLButtonElement).disabled).toBe(false));
  expect((await materials.listDrafts(host.projects[0].id,{limit:50,maxBytes:24576})).items).toHaveLength(1);
  expect((await management.managementDependencies({projectId:host.projects[0].id})).canDelete).toBe(false);
});

test('a readable sealed run offers explicit trusted index repair with its inspected writer fingerprint', async () => {
  stubLayout();
  const call = vi.fn(async (method: string) => {
    if (method === 'state') return state;
    if (method === 'presentation') return undefined;
    if (method === 'inspectRunRecovery') return {
      runId: runA, status: 'sealed', inspection: { state: 'unlocked', lockFingerprint: 'inspected-lock', message: 'No writer owns this run' },
      canRecover: false, canRecoverIndexes: true,
      indexDiagnostics: { replay: { state: 'missing', reason: 'index-lost' }, resources: { state: 'published', reason: 'generation-manifest-present' } },
    };
    if (method === 'recoverRunIndexes') return { runId: runA, replay: {}, resources: {} };
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });

  render(<ThemeProvider initial={{ theme: 'light', layout: {} }}><App /></ThemeProvider>);
  await showRecordingArchive();
  fireEvent.click(recordingDiagnostics(runA).getByRole('button', { name: '检查/重建索引' }));
  const dialog = await screen.findByRole('dialog');
  await waitFor(() => expect(within(dialog).getByText(/回放索引：missing/)).toBeTruthy());
  fireEvent.click(within(dialog).getByRole('button', { name: '检查并重建回放/资源索引' }));
  await waitFor(() => expect(call).toHaveBeenCalledWith('recoverRunIndexes', { runId: runA, expectedFingerprint: 'inspected-lock' }));
  expect(within(dialog).getByText(/索引已重建/)).toBeTruthy();
});

test('a late history response cannot replace the selected archive or redirect artifact reads', async () => {
  stubLayout();

  const requestA = deferred<ReturnType<typeof history>>();
  const requestB = deferred<ReturnType<typeof history>>();
  const call = vi.fn(async (method: string, body?: unknown) => {
    if (method === 'state') return state;
    if (method === 'presentation') return undefined;
    if (method === 'history') return (body as { runId: string }).runId === runA ? requestA.promise : requestB.promise;
    if (method === 'artifact') return { id: (body as { id: string }).id, value: 'B material' };
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });

  render(<ThemeProvider initial={{ theme: 'light', layout: {} }}><App /></ThemeProvider>);
  await showRecordingArchive();
  await waitFor(() => expect(screen.getByRole('heading', { level: 4, name: new RegExp(runA) })).toBeTruthy());
  fireEvent.click(recordingDiagnostics(runA).getByRole('button', { name: '原件诊断' }));
  fireEvent.click(recordingDiagnostics(runB).getByRole('button', { name: '原件诊断' }));
  expect(call).toHaveBeenCalledWith('history', { runId: runA });
  expect(call).toHaveBeenCalledWith('history', { runId: runB });

  await act(async () => { requestB.resolve(history(runB, 'B')); });
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText(runB)).toBeTruthy();
  expect(within(dialog).getByRole('button', { name: /B 保存点/ })).toBeTruthy();

  await act(async () => { requestA.resolve(history(runA, 'A')); });
  expect(within(dialog).getByText(runB)).toBeTruthy();
  expect(within(dialog).queryByText(runA)).toBeNull();
  expect(within(dialog).getByRole('button', { name: /B 保存点/ })).toBeTruthy();

  fireEvent.click(within(dialog).getByRole('button', { name: /B 保存点/ }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'DOM B' }));
  await waitFor(() => expect(call).toHaveBeenCalledWith('artifact', { runId: runB, id: 'artifact-B' }));
  await waitFor(() => expect(within(dialog).getByText('B material')).toBeTruthy());
});

test('an old artifact response cannot appear in a newly opened archive', async () => {
  stubLayout();
  const oldArtifact = deferred<{ id: string; value: string }>();
  const call = vi.fn(async (method: string, body?: unknown) => {
    if (method === 'state') return state;
    if (method === 'presentation') return undefined;
    if (method === 'history') {
      const runId = (body as { runId: string }).runId;
      return history(runId, runId === runA ? 'A' : 'B');
    }
    if (method === 'artifact') {
      const { id } = body as { id: string };
      return id === 'artifact-A' ? oldArtifact.promise : { id, value: 'B material' };
    }
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });

  render(<ThemeProvider initial={{ theme: 'light', layout: {} }}><App /></ThemeProvider>);
  await showRecordingArchive();
  fireEvent.click(recordingDiagnostics(runA).getByRole('button', { name: '原件诊断' }));
  let dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: /A 保存点/ }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'DOM A' }));
  await waitFor(() => expect(call).toHaveBeenCalledWith('artifact', { runId: runA, id: 'artifact-A' }));

  fireEvent.click(within(dialog).getByRole('button', { name: '返回工作台' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(recordingDiagnostics(runB).getByRole('button', { name: '原件诊断' }));
  dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText(runB)).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: /B 保存点/ }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'DOM B' }));
  await waitFor(() => expect(within(dialog).getByText('B material')).toBeTruthy());
  expect(call).toHaveBeenCalledWith('artifact', { runId: runB, id: 'artifact-B' });

  await act(async () => { oldArtifact.resolve({ id: 'artifact-A', value: 'A material' }); });
  expect(within(dialog).getByText(runB)).toBeTruthy();
  expect(within(dialog).getByText('B material')).toBeTruthy();
  expect(within(dialog).queryByText('A material')).toBeNull();
});

test('a delayed artifact from checkpoint A cannot appear under checkpoint B in the same run', async () => {
  stubLayout();
  const oldArtifact = deferred<{ id: string; value: string }>();
  const both = { checkpoints: { items: [...history(runA, 'A').checkpoints.items, ...history(runA, 'B').checkpoints.items] } };
  const call = vi.fn(async (method: string, body?: unknown) => {
    if (method === 'state') return state;
    if (method === 'presentation') return undefined;
    if (method === 'history') return both;
    if (method === 'artifact') {
      const { id } = body as { id: string };
      return id === 'artifact-A' ? oldArtifact.promise : { id, value: 'B material' };
    }
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });

  render(<ThemeProvider initial={{ theme: 'light', layout: {} }}><App /></ThemeProvider>);
  await showRecordingArchive();
  fireEvent.click(recordingDiagnostics(runA).getByRole('button', { name: '原件诊断' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: /A 保存点/ }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'DOM A' }));
  await waitFor(() => expect(call).toHaveBeenCalledWith('artifact', { runId: runA, id: 'artifact-A' }));
  fireEvent.click(within(dialog).getByRole('button', { name: /B 保存点/ }));

  await act(async () => { oldArtifact.resolve({ id: 'artifact-A', value: 'A material' }); });
  expect(within(dialog).queryByText('A material')).toBeNull();
  expect(within(dialog).getByRole('heading', { name: 'B 保存点' })).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: 'DOM B' }));
  await waitFor(() => expect(within(dialog).getByText('B material')).toBeTruthy());
});

test('changing a timeline range clears its cursor and discards a pending old-range response', async () => {
  stubLayout();
  const oldEvents = deferred<any>();
  let eventCalls = 0;
  const runHistory = {
    checkpoints: { items: [
      { id: 'checkpoint-A', key: 'A', title: 'A 保存点', sequence: 10 },
      { id: 'checkpoint-B', key: 'B', title: 'B 保存点', sequence: 20 },
    ] },
    events: { items: [{ id: 'initial', type: 'initial-event', source: 'test', data: {} }], nextCursor: 'old-cursor' },
  };
  const call = vi.fn(async (method: string, body?: unknown) => {
    if (method === 'state') return state;
    if (method === 'presentation') return undefined;
    if (method === 'history') return runHistory;
    if (method === 'events') {
      ++eventCalls;
      return eventCalls === 1 ? oldEvents.promise : { items: [{ id: 'fresh', type: 'fresh-event', source: 'test', data: {} }] };
    }
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });

  render(<ThemeProvider initial={{ theme: 'light', layout: {} }}><App /></ThemeProvider>);
  await showRecordingArchive();
  fireEvent.click(recordingDiagnostics(runA).getByRole('button', { name: '原件诊断' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.mouseDown(within(dialog).getByRole('tab', { name: '时间线' }), { button: 0, ctrlKey: false });
  expect(within(dialog).getByText('initial-event')).toBeTruthy();
  expect(within(dialog).getByRole('button', { name: '下一页' })).toBeTruthy();

  fireEvent.change(within(dialog).getByRole('combobox', { name: '从 checkpoint' }), { target: { value: 'checkpoint-A' } });
  expect(within(dialog).queryByText('initial-event')).toBeNull();
  expect(within(dialog).queryByRole('button', { name: '下一页' })).toBeNull();
  fireEvent.click(within(dialog).getByRole('button', { name: '读取范围' }));
  await waitFor(() => expect(eventCalls).toBe(1));
  fireEvent.change(within(dialog).getByRole('combobox', { name: '到 checkpoint' }), { target: { value: 'checkpoint-B' } });
  await act(async () => { oldEvents.resolve({ items: [{ id: 'stale', type: 'stale-event', source: 'test', data: {} }], nextCursor: 'stale-cursor' }); });
  expect(within(dialog).queryByText('stale-event')).toBeNull();
  expect(within(dialog).queryByRole('button', { name: '下一页' })).toBeNull();

  fireEvent.click(within(dialog).getByRole('button', { name: '读取范围' }));
  await waitFor(() => expect(within(dialog).getByText('fresh-event')).toBeTruthy());
  expect(call).toHaveBeenCalledWith('events', { runId: runA, fromSequence: 10, toSequence: 20, cursor: undefined, limit: 50, maxBytes: 16000 });
});

test.each([false, true])('injected client refreshes and unsubscribes without a preload global (StrictMode=%s)', async strict => {
  stubLayout();
  const call = vi.fn(async (method: string) => method === 'state' ? { projects: [], profiles: [], runs: [] } : {});
  const unsubscribe = vi.fn();
  let changed!: () => void;
  const onChanged = vi.fn((listener: () => void) => { changed = listener; return unsubscribe; });
  setTestWorkbenchClient({ call, bounds: vi.fn(), onChanged });
  expect(window.studio).toBeUndefined();
  const app = <ThemeProvider initial={{ theme: 'light', layout: {} }}><App /></ThemeProvider>;
  const view = render(app, { reactStrictMode: strict });
  const mounts = strict ? 2 : 1;
  await waitFor(() => expect(call.mock.calls.filter(([method]) => method === 'state')).toHaveLength(mounts));
  expect(onChanged).toHaveBeenCalledTimes(mounts);
  expect(unsubscribe).toHaveBeenCalledTimes(mounts - 1);
  await act(async () => { changed(); changed(); });
  await waitFor(() => expect(call.mock.calls.filter(([method]) => method === 'state')).toHaveLength(mounts + 1));
  view.unmount();
  expect(unsubscribe).toHaveBeenCalledTimes(mounts);
});


test.each(['button','escape'])('management dirty input survives overlay %s close until explicitly discarded', async how => {
 stubLayout();const call=vi.fn(async(method:string)=>method==='state'?state:method==='presentation'?undefined:emptyWorkspace(method));setTestWorkbenchClient({call,bounds:vi.fn()});
 render(<ThemeProvider initial={{theme:'light',layout:{}}}><App/></ThemeProvider>);
 await waitFor(()=>expect((screen.getByLabelText('项目') as HTMLSelectElement).value).toBe('project-1'));
 fireEvent.click(screen.getByRole('button',{name:'项目与环境管理'}));
 const dialog=within(await screen.findByRole('dialog'));fireEvent.change(dialog.getByLabelText('项目名称'),{target:{value:'Unsaved project name'}});
 if(how==='button')fireEvent.click(dialog.getByRole('button',{name:'返回工作台'}));else fireEvent.keyDown(dialog.getByLabelText('项目名称'),{key:'Escape'});
 expect(screen.getByRole('dialog')).toBeTruthy();expect((dialog.getByLabelText('项目名称') as HTMLInputElement).value).toBe('Unsaved project name');
 fireEvent.click(dialog.getByRole('button',{name:'继续编辑'}));expect(screen.getByRole('dialog')).toBeTruthy();
 fireEvent.click(dialog.getByRole('button',{name:'返回工作台'}));fireEvent.click(dialog.getByRole('button',{name:'放弃输入并继续'}));await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
 expect(call.mock.calls.some(([method])=>method==='updateProject')).toBe(false);
});

test('initial material bootstrap visibly disables section navigation until the authoritative draft is ready',async()=>{
 stubLayout();const gate=deferred<any>();const call=vi.fn(async(method:string)=>method==='state'?state:method==='presentation'?undefined:method==='workingMaterialDraft'?gate.promise:emptyWorkspace(method));setTestWorkbenchClient({call,bounds:vi.fn()});
 render(<ThemeProvider initial={{theme:'light',layout:{}}}><App/></ThemeProvider>);
 await waitFor(()=>expect((screen.getByRole('button',{name:'更多工具'}) as HTMLButtonElement).disabled).toBe(false));
 fireEvent.click(screen.getByRole('button',{name:'更多工具'}));
 await waitFor(()=>expect(call.mock.calls.some(([method])=>method==='workingMaterialDraft')).toBe(true));
 await waitFor(()=>expect((screen.getByRole('tab',{name:'存档'}) as HTMLButtonElement).disabled).toBe(true));expect(screen.getByText('正在处理资料，请稍候…')).toBeTruthy();
 await act(async()=>gate.resolve(emptyWorkspace('workingMaterialDraft')));await waitFor(()=>expect((screen.getByRole('tab',{name:'存档'}) as HTMLButtonElement).disabled).toBe(false));
});

test('live environment actions and capture label follow the open session', async () => {
  stubLayout();
  const active = { id: runA, projectId: 'project-1', profileId: 'profile-1', execution: 'ready', controller: 'human', leaseEpoch: 1, pages: [], capture: 'recording' };
  const current = { ...structuredClone(state), active };
  Object.assign(current.profiles[0], { loginStatus: 'verified' });
  current.profiles.push({ ...current.profiles[0], id: 'other', name: 'Other' });
  Object.assign(current.profiles[1], { loginStatus: 'expired' });
  const call = vi.fn(async (method: string, body?: { paused?: boolean }) => {
    if (method === 'state') return structuredClone(current);
    if (method === 'history') return { checkpoints: { items: [] } };
    if (method === 'pauseCapture') current.active.capture = body?.paused ? 'paused' : 'recording';
    if (method === 'presentation' || method === 'pauseCapture') return undefined;
    return emptyWorkspace(method);
  });
  setTestWorkbenchClient({ call, bounds: vi.fn() });
  render(<ThemeProvider initial={{ theme: 'light', layout: {} }}><App /></ThemeProvider>);
  const environment = await screen.findByLabelText('登录环境');
  await waitFor(() => expect((environment as HTMLSelectElement).value).toBe('profile-1'));
  const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
  fireEvent.click(button('运行已有任务'));
  await screen.findByRole('button', { name: '运行脚本' });
  fireEvent.change(environment, { target: { value: 'other' } });
  for (const name of ['检查登录状态', '保存登录状态', '运行脚本']) expect(button(name).disabled).toBe(true);
  expect(screen.getByText(/当前打开：Test profile · 登录已验证/)).toBeTruthy();
  fireEvent.change(environment, { target: { value: 'profile-1' } });
  expect(button('检查登录状态').disabled).toBe(false);
  fireEvent.click(button('暂停录制'));
  await screen.findByText(/实时 · 录制已暂停/);
  await waitFor(() => expect(button('恢复录制').disabled).toBe(false));
  fireEvent.click(button('恢复录制'));
  await screen.findByText(/实时 · 录制中/);
  await waitFor(() => expect(button('暂停录制').disabled).toBe(false));
});
