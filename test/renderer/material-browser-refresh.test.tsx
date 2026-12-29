/** @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { MaterialWorkbench } from '@/renderer/components/material-workbench';
import { decodeEditorSnapshot } from '@/renderer/lib/editor-snapshot';
import { memoryEditorStorage, type MaterialEditorCall, type MaterialWorkbenchClient } from '@/renderer/lib/material-workbench-client';
import type { CheckpointCard } from '@/contracts/materials';
import type { RevisionSummary } from '@/contracts/workbench-project';
import { deferred } from './material-harness';

const position={recordingId:'recording',pageId:'page',documentId:'doc',streamEpoch:'epoch',sourceTimeMs:1000,eventSeq:1};
afterEach(cleanup);
function fixture(empty=false, paged=false) {
  let revision=1;
  let cards:CheckpointCard[]=empty?[]:[{id:'card',title:'Original title',notes:'',kind:'observation',anchor:position,capturedAt:new Date(1000).toISOString(),createdAt:new Date(1000).toISOString(),requirementIds:[],annotationIds:[]}];
  let delay:(()=>Promise<void>)|undefined;
  const draft=()=>({draftId:'draft',draftRevision:revision,taskBrief:{objective:'Goal',scope:''}});
  const listRevisions = vi.fn(async (): Promise<RevisionSummary[]> => []);
  const catalog = { catalogRevision: 1, workingDraftId: 'draft', drafts: {
    draft: { name: 'Current' }, second: { name: 'Older', note: 'Original note' },
  }, revisions: {}, recordings: {} };
  const second = { draftId: 'second', draftRevision: 6, status: 'available' };
  const call=vi.fn(async(method:string,body:any={})=>{
    if(method==='workingMaterialDraft'||method==='materialDraft')return draft();
    if(method==='materialCatalog')return structuredClone(catalog);
    if(method==='materialDrafts')return body.cursor === 'next' ? { items: [second], outputTruncated: false }
      : { items: [{ ...draft(), status: 'available' }], outputTruncated: paged, nextCursor: paged ? 'next' : undefined };
    if(method==='manageMaterialCatalog') {
      if(body.expectedCatalogRevision!==catalog.catalogRevision)throw new Error('catalog conflict');
      catalog.catalogRevision++;
      catalog.drafts.second.note=body.note;
      return structuredClone(catalog);
    }
    if(method==='materialRevisions')return {items:await listRevisions(),outputTruncated:false};
    if(method==='materialEntity')return {item:structuredClone(cards.find(card=>card.id===body.entityId)),draftRevision:revision};
    if(method==='materialCollection'){
      const items=body.collection==='checkpoints'?structuredClone(cards):body.collection==='recordingRefs'?['recording']:[];
      if(body.collection==='checkpoints')await delay?.();
      return {items,outputTruncated:false};
    }
    if(method==='editMaterialDraft'){
      if(body.expectedDraftRevision!==revision)return {status:'conflict',current:draft()};
      for(const edit of body.edits)if(edit.operation==='upsert'&&edit.collection==='checkpoints'){const index=cards.findIndex(card=>card.id===edit.item.id);if(index<0)cards.push(structuredClone(edit.item));else cards[index]=structuredClone(edit.item);}
      revision++;return {status:'saved',draft:draft(),createdIds:[]};
    }
    throw new Error(method);
  });
  const client:MaterialWorkbenchClient={host:'browser',storage:memoryEditorStorage(),canEdit:()=>true,call:call as MaterialEditorCall};
  const transitionRef = React.createRef<() => Promise<boolean>>();
  const props={projectId:'project',client,writable:true,refreshToken:0,position,onOpenReplay:vi.fn(),onSelectTarget:vi.fn(),transitionRef};
  const view=render(<MaterialWorkbench {...props}/>);
  const ready=async()=>{await screen.findByRole('button',{name:'保存修改'});await waitFor(()=>expect(screen.queryByText('读取工作副本')).toBeNull());};
  return {call,props,view,ready,listRevisions,catalog,noMorePages:()=>{paged=false;},cards:()=>cards,setDelay:(value?:()=>Promise<void>)=>{delay=value;},update:()=>{revision++;cards=cards.map(card=>({...card,title:'Server title'}));}};
}
const fixed: RevisionSummary = { revisionId: 'fixed', status: 'available', author: 'human', contentHash: 'hash', createdAt: '2026-12-29T12:00:00Z', displayNumber: 3 };

async function selectLaterDraft() {
  const f = fixture(false, true);
  await screen.findByText(/Current · 已保存/);
  const archive = () => f.view.rerender(<MaterialWorkbench {...f.props} view="archives"/>);
  archive();
  await screen.findByText('还没有存档版本');
  fireEvent.click(screen.getByRole('button', { name: '工作副本' }));
  fireEvent.click(screen.getByRole('button', { name: '返回副本列表' }));
  fireEvent.click(screen.getByRole('button', { name: '更多工作副本' }));
  const row = (await screen.findByText('Older')).closest('section')!;
  const manage = within(row).getByRole<HTMLButtonElement>('button', { name: '管理此副本' });
  await waitFor(() => expect(manage.disabled).toBe(false));
  fireEvent.click(manage);
  const note = screen.getByLabelText<HTMLTextAreaElement>('副本备注');
  expect(note.value).toBe('Original note');
  return { ...f, archive, note };
}

test('a second-page draft keeps its detail and narrow layout back button after reopening archives', async () => {
  const f = await selectLaterDraft();
  f.view.rerender(<MaterialWorkbench {...f.props}/>);
  f.archive();
  await waitFor(() => expect(screen.queryByText('正在读取存档目录…')).toBeNull());
  expect(screen.getByText(/副本修订 6/)).toBeTruthy();
  expect(screen.getByLabelText('副本备注')).toBe(f.note);
  const layout = f.note.closest('.archive-catalog-layout')!;
  expect(layout.classList.contains('has-detail')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '返回副本列表' }));
  expect(layout.classList.contains('has-detail')).toBe(false);
  expect(screen.getByRole('button', { name: '更多工作副本' })).toBeTruthy();
});

test('a missing selection still offers cancellation and a return to the narrow directory', async () => {
  const f = await selectLaterDraft();
  f.noMorePages();
  const gate = deferred<RevisionSummary[]>();
  f.listRevisions.mockReturnValueOnce(gate.promise);
  fireEvent.click(screen.getByRole('button', { name: '刷新存档' }));
  fireEvent.change(f.note, { target: { value: 'Keep until cancelled' } });
  await act(async () => gate.resolve([]));
  await screen.findByText(/当前列表中未找到此副本/);
  expect(screen.getByDisplayValue('Keep until cancelled')).toBe(f.note);
  fireEvent.click(screen.getByRole('button', { name: '取消目录修改' }));
  fireEvent.click(screen.getByRole('button', { name: '返回副本列表' }));
  expect(screen.getByText('Current').closest('.archive-catalog-layout')!.classList.contains('has-detail')).toBe(false);
  expect(f.call.mock.calls.some(([method]) => method === 'manageMaterialCatalog')).toBe(false);
});

test.each(['save', 'conflict'])('input during a slow first-page refresh remains actionable (%s)', async mode => {
  const f = await selectLaterDraft();
  const gate = deferred<RevisionSummary[]>();
  f.listRevisions.mockReturnValueOnce(gate.promise);
  fireEvent.click(screen.getByRole('button', { name: '刷新存档' }));
  await screen.findByText('正在读取存档目录…');
  fireEvent.change(f.note, { target: { value: 'Local note' } });
  if (mode === 'conflict') {
    f.catalog.catalogRevision++;
    f.catalog.drafts.second.note = 'Remote note';
  }
  await act(async () => gate.resolve([]));
  await act(async () => expect(await f.props.transitionRef.current!()).toBe(false));
  expect(screen.getByText(/目录信息有未保存输入/)).toBeTruthy();
  expect(screen.getByLabelText('副本备注')).toBe(f.note);
  expect(f.note.value).toBe('Local note');
  fireEvent.click(screen.getByRole('button', { name: '保存目录信息' }));
  if (mode === 'conflict') {
    await screen.findByText(/目录已更新，当前输入已保留/);
    expect(f.note.value).toBe('Local note');
    fireEvent.click(screen.getByRole('button', { name: '取消目录修改' }));
    expect(f.note.value).toBe('Remote note');
  } else {
    await screen.findByText('目录信息已保存。');
    expect(f.catalog.drafts.second.note).toBe('Local note');
  }
  expect(f.call).toHaveBeenCalledWith('manageMaterialCatalog', {
    projectId: 'project', kind: 'drafts', id: 'second', note: 'Local note', expectedCatalogRevision: 1,
  });
  await act(async () => expect(await f.props.transitionRef.current!()).toBe(true));
});

test('the cached draft name does not make a pending or failed archive read look empty', async () => {
  const f = fixture();
  await screen.findByText(/Current · 已保存/);
  const gate = deferred<void>();
  f.listRevisions.mockImplementationOnce(async () => { await gate.promise; throw new Error('synthetic list refusal'); })
    .mockResolvedValueOnce([fixed]);
  f.view.rerender(<MaterialWorkbench {...f.props} view="archives"/>);
  await screen.findByText('正在读取存档目录…');
  expect(screen.queryByText('还没有存档版本')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '工作副本' }));
  expect(screen.queryByText('还没有工作副本')).toBeNull();
  await act(async () => gate.resolve());
  await screen.findByText(/synthetic list refusal/);
  expect(screen.queryByText('还没有工作副本')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '原始录制' }));
  expect(screen.queryByText(/synthetic list refusal/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '资料版本' }));
  fireEvent.click(screen.getByRole('button', { name: '重试读取存档' }));
  await screen.findByText(/V3 未命名版本/);
  expect(screen.queryByText(/synthetic list refusal/)).toBeNull();
  expect(f.listRevisions).toHaveBeenCalledTimes(2);
});

test('a late list cannot replace a newer empty archive or cross the project boundary', async () => {
  const f = fixture();
  await screen.findByText(/Current · 已保存/);
  const oldRead = deferred<RevisionSummary[]>(), nextRead = deferred<RevisionSummary[]>();
  f.listRevisions.mockReturnValueOnce(oldRead.promise).mockResolvedValueOnce([])
    .mockReturnValueOnce(nextRead.promise).mockResolvedValueOnce([fixed]);
  f.view.rerender(<MaterialWorkbench {...f.props} view="archives"/>);
  fireEvent.click(screen.getByRole('button', { name: '刷新存档' }));
  await screen.findByText('还没有存档版本');
  await act(async () => oldRead.resolve([fixed]));
  expect(screen.queryByText(/V3 未命名版本/)).toBeNull();
  f.view.rerender(<MaterialWorkbench {...f.props} view="archives" refreshToken={1}/>);
  await screen.findByText('正在读取存档目录…');
  f.view.rerender(<MaterialWorkbench {...f.props} view="archives" projectId="other" refreshToken={1}/>);
  await screen.findByText(/V3 未命名版本/);
  await act(async () => nextRead.resolve([]));
  expect(screen.queryByText('还没有存档版本')).toBeNull();
  expect(screen.getByText(/V3 未命名版本/)).toBeTruthy();
});

test('a slower stream of archive responses still displays each newly completed read', async () => {
  const f = fixture();
  await screen.findByText(/Current · 已保存/);
  const first = deferred<RevisionSummary[]>(), second = deferred<RevisionSummary[]>();
  f.listRevisions.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  f.view.rerender(<MaterialWorkbench {...f.props} view="archives"/>);
  f.view.rerender(<MaterialWorkbench {...f.props} view="archives" refreshToken={1}/>);
  await act(async () => first.resolve([fixed]));
  await screen.findByText(/V3 未命名版本/);
  await act(async () => second.resolve([]));
  await screen.findByText('还没有存档版本');
});

test('switching to archives during an external read keeps the same draft refresh alive',async()=>{
  const f=fixture();await f.ready();
  expect(f.call.mock.calls.some(([method])=>method==='materialRevisions')).toBe(false);
  await screen.findByText(/Current · 已保存/);
  let release!:()=>void,entered!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;}),waiting=new Promise<void>(resolve=>{entered=resolve;});
  f.setDelay(async()=>{entered();await gate;});f.update();
  f.view.rerender(<MaterialWorkbench {...f.props} refreshToken={1}/>);
  await act(async()=>{await waiting;});
  f.view.rerender(<MaterialWorkbench {...f.props} view="archives" refreshToken={1}/>);
  await waitFor(()=>expect(f.call.mock.calls.filter(([method])=>method==='materialRevisions')).toHaveLength(1));
  await act(async()=>release());
  f.view.rerender(<MaterialWorkbench {...f.props} refreshToken={1}/>);
  await screen.findByRole('button',{name:/Server title/});
});

test('a complete external projection cannot adopt a new revision over input typed while collections load',async()=>{
  const f=fixture();await f.ready();fireEvent.click(screen.getByRole('button',{name:/Original title/}));
  fireEvent.click(await screen.findByRole('button',{name:'编辑保存点'}));const title=await screen.findByLabelText('标题');
  await waitFor(()=>expect(screen.queryByText('读取编辑对象')).toBeNull());
  let release!:()=>void,entered!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;}),waiting=new Promise<void>(resolve=>{entered=resolve;});
  f.setDelay(async()=>{entered();await gate;});f.update();
  f.view.rerender(<MaterialWorkbench {...f.props} refreshToken={1}/>);
  await act(async()=>{await waiting;});
  fireEvent.change(title,{target:{value:'Local input during refresh'}});
  f.setDelay(undefined);await act(async()=>release());
  await screen.findByText(/本页输入和原修订保留/);
  expect(screen.getByLabelText('标题')).toBe(title);expect((title as HTMLInputElement).value).toBe('Local input during refresh');
  fireEvent.click(screen.getByRole('button',{name:'完成保存点编辑'}));await screen.findByText('本机恢复输入需要先读取当前修订并核对，尚未保存或发布。');
  expect(f.call.mock.calls.filter(([method])=>method==='editMaterialDraft')).toHaveLength(0);
});
test('the generated checkpoint identity survives unmount during the acknowledged write reread', async () => {
  const f = fixture(true);
  await f.ready();
  fireEvent.click(screen.getByRole('button', { name: '新增保存点' }));
  fireEvent.change(await screen.findByLabelText('标题'), { target: { value: 'Only one card' } });
  const gate = deferred<void>(), reading = deferred<void>();
  f.setDelay(() => { reading.resolve(); return gate.promise; });
  let exit: Promise<boolean>;
  await act(async () => {
    exit = f.props.transitionRef.current!();
    await reading.promise;
  });
  expect(f.cards()).toHaveLength(1);
  f.view.unmount();
  gate.resolve();
  await exit!;
  f.setDelay(undefined);
  const saved = f.props.client.storage.getItem('bes.editor.project.draft');
  expect(decodeEditorSnapshot(saved, { projectId: 'project', draftId: 'draft' })).toMatchObject({
    snapshot: { cardId: f.cards()[0].id, dirty: [], draftRevision: 2 },
  });
  render(<MaterialWorkbench {...f.props}/>);
  await f.ready();
  await screen.findByRole('button', { name: /Only one card/ });
  await act(async () => expect(await f.props.transitionRef.current!()).toBe(true));
  expect(f.call.mock.calls.filter(([method]) => method === 'editMaterialDraft')).toHaveLength(1);
  expect(f.cards()).toHaveLength(1);
});

test('a new checkpoint retains the real source chosen when creation began',async()=>{
  const f=fixture(true);await f.ready();fireEvent.click(screen.getByRole('button',{name:'新增保存点'}));
  const title=await screen.findByLabelText('标题');fireEvent.change(title,{target:{value:'Frozen source'}});
  f.view.rerender(<MaterialWorkbench {...f.props} position={{...position,eventSeq:2,sourceTimeMs:2000}}/>);
  fireEvent.click(screen.getByRole('button',{name:'完成保存点编辑'}));await waitFor(()=>expect(f.cards()).toHaveLength(1));
  expect(f.cards()[0].anchor).toEqual(position);
});
