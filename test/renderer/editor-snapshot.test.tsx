/** @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { MaterialWorkbench } from '@/renderer/components/material-workbench';
import {
  memoryEditorStorage,
  type MaterialEditorCall,
  type MaterialWorkbenchClient,
} from '@/renderer/lib/material-workbench-client';
import {
  decodeEditorSnapshot,
  emptyEditorSnapshot,
  encodeEditorSnapshot,
} from '@/renderer/lib/editor-snapshot';
import type { WorkspaceView } from '@/contracts/workspace';

const position = {
  recordingId: 'recording',
  pageId: 'page',
  documentId: 'doc',
  streamEpoch: 'epoch',
  eventSeq: 1,
  sourceTimeMs: 1000,
};
const cacheKey = 'bes.editor.project.draft';
const snapshotContext = { projectId: 'project', draftId: 'draft' };
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

class Boundary extends React.Component<
  { children: React.ReactNode; errors: unknown[] },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    this.props.errors.push(error);
  }
  render() {
    return this.state.failed ? <p>Editor failed</p> : this.props.children;
  }
}
function fixture(raw: string | null, options: { isolationFails?: boolean } = {}) {
  const storage = memoryEditorStorage();
  if (raw !== null) storage.setItem(cacheKey, raw);
  const setItem = storage.setItem;
  vi.spyOn(storage, 'setItem').mockImplementation((key, value) => {
    if (options.isolationFails && key.includes('.retained.')) throw new Error('quota');
    setItem(key, value);
  });
  const errors: unknown[] = [];
  const card = {
    id: 'card',
    title: 'Authoritative card',
    notes: '',
    kind: 'observation',
    anchor: position,
    capturedAt: new Date(1000).toISOString(),
    createdAt: new Date(1000).toISOString(),
    requirementIds: ['requirement'],
    annotationIds: [],
  };
  const requirement = {
    id: 'requirement',
    description: 'Authoritative requirement',
    rules: [],
    fieldIds: [],
  };
  const draft = {
    draftId: 'draft',
    draftRevision: 1,
    taskBrief: { objective: 'Authoritative goal', scope: '' },
  };
  const call = vi.fn(async (method: string, body: Record<string, unknown> = {}) => {
    if (method === 'workingMaterialDraft' || method === 'materialDraft') return draft;
    if (method === 'materialDrafts') return { items: [draft], outputTruncated: false };
    if (method === 'materialRevisions') return { items: [], outputTruncated: false };
    if (method === 'materialCatalog')
      return {
        catalogRevision: 1,
        workingDraftId: 'draft',
        drafts: { draft: { name: 'Current' } },
        revisions: {},
        recordings: {},
      };
    if (method === 'materialCollection')
      return {
        items:
          body.collection === 'checkpoints'
            ? [card]
            : body.collection === 'requirements'
              ? [requirement]
              : body.collection === 'recordingRefs'
                ? ['recording']
                : [],
        outputTruncated: false,
      };
    if (method === 'materialEntity')
      return { item: body.collection === 'checkpoints' ? card : requirement, draftRevision: 1 };
    if (method === 'prepareMaterialArchive') return { recordings: [] };
    if (method === 'publishMaterialDraft') throw new Error('response lost');
    if (method === 'materialPublicationStatus') return { stage: 'unknown' };
    throw new Error('Unexpected call: ' + method);
  });
  const client: MaterialWorkbenchClient = {
    host: 'browser',
    storage,
    canEdit: () => true,
    call: call as MaterialEditorCall,
  };
  function Container() {
    const [view, setView] = React.useState<WorkspaceView>('checkpoints');
    return (
      <>
        <button onClick={() => setView('archives')}>存档</button>
        <MaterialWorkbench
          projectId="project"
          client={client}
          position={position}
          onOpenReplay={vi.fn()}
          onSelectTarget={vi.fn()}
          view={view}
        />
      </>
    );
  }
  render(
    <Boundary errors={errors}>
      <Container />
    </Boundary>,
  );
  const ready = async () => {
    await waitFor(() =>
      expect((screen.getByRole('button', { name: '保存修改' }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
  };
  return { storage, errors, call, ready };
}
async function archive() {
  fireEvent.click(screen.getByRole('button', { name: '存档' }));
  fireEvent.click(await screen.findByRole('button', { name: '保存存档版本' }));
  fireEvent.click(await screen.findByRole('button', { name: '确认保存存档版本' }));
}

test('a malformed cache remains byte-for-byte intact after authoritative loading and subsequent input', async () => {
  const raw = '{"title":';
  const f = fixture(raw);
  await f.ready();
  expect(f.storage.getItem(cacheKey)).toBe(raw);
  expect(f.storage.getItem(cacheKey + '.retained.corrupt')).toBe(raw);
  expect(f.errors).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: /Authoritative card/ }));
  fireEvent.click(await screen.findByRole('button', { name: '编辑保存点' }));
  fireEvent.change(await screen.findByLabelText('标题'), {
    target: { value: 'New unsaved input' },
  });
  await act(async () => {});
  expect(f.storage.getItem(cacheKey)).toBe(raw);
});
test('a structurally invalid cache never supplies values to the React editor state', async () => {
  const raw = JSON.stringify({
    draftRevision: 1,
    editor: 'card',
    cardId: 'card',
    title: 'Untrusted cached title',
    cardRequirementIds: null,
    dirty: ['card'],
  });
  const f = fixture(raw);
  await act(async () => {});
  expect(f.errors).toEqual([]);
  await f.ready();
  expect(f.storage.getItem(cacheKey)).toBe(raw);
  expect(screen.queryByDisplayValue('Untrusted cached title')).toBeNull();
});
test('a valid legacy editor migrates to the versioned format while retaining its original bytes', async () => {
  const raw = JSON.stringify({
    draftRevision: 1,
    editor: 'card',
    cardId: 'card',
    title: 'Legacy unsaved title',
    dirty: ['card'],
  });
  const f = fixture(raw);
  await f.ready();
  expect(await screen.findByDisplayValue('Legacy unsaved title')).toBeTruthy();
  expect(f.storage.getItem(cacheKey + '.retained.legacy')).toBe(raw);
  expect(decodeEditorSnapshot(f.storage.getItem(cacheKey), snapshotContext)).toMatchObject({
    kind: 'current',
    needsReview: false,
    snapshot: { title: 'Legacy unsaved title', dirty: ['card'], draftRevision: 1 },
  });
});
test('a legacy buffer with no CAS baseline stays visible but cannot silently save', async () => {
  const f = fixture(JSON.stringify({ editor: 'card', cardId: 'card', title: 'Old unsaved title' }));
  await f.ready();
  expect(await screen.findByDisplayValue('Old unsaved title')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  expect(await screen.findByText(/本机恢复输入需要先读取/)).toBeTruthy();
  expect(f.call.mock.calls.some(([method]) => method === 'editMaterialDraft')).toBe(false);
  expect(decodeEditorSnapshot(f.storage.getItem(cacheKey), snapshotContext)).toMatchObject({
    kind: 'current',
    needsReview: true,
    snapshot: { draftRevision: null },
  });
});
test('a persisted legacy unknown-CAS sentinel retains input and still prevents silent saving', async () => {
  const raw = JSON.stringify({
    draftRevision: -1,
    editor: 'card',
    cardId: 'card',
    title: 'Retained unknown revision',
    dirty: ['card'],
  });
  const f = fixture(raw);
  await f.ready();
  expect(await screen.findByDisplayValue('Retained unknown revision')).toBeTruthy();
  expect(f.storage.getItem(cacheKey + '.retained.legacy')).toBe(raw);
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  expect(await screen.findByText(/本机恢复输入需要先读取/)).toBeTruthy();
  expect(f.call.mock.calls.some(([method]) => method === 'editMaterialDraft')).toBe(false);
  expect(decodeEditorSnapshot(f.storage.getItem(cacheKey), snapshotContext)).toMatchObject({
    kind: 'current',
    needsReview: true,
    snapshot: { draftRevision: null, title: 'Retained unknown revision' },
  });
});

test('failed legacy isolation explains that later input cannot be automatically persisted', async () => {
  const raw = JSON.stringify({
    draftRevision: 1,
    editor: 'card',
    cardId: 'card',
    title: 'Legacy input',
    dirty: ['card'],
  });
  const f = fixture(raw, { isolationFails: true });
  await f.ready();
  expect(await screen.findByText(/新的未提交输入不会自动保存/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: 'New legacy edit' } });
  await act(async () => {});
  expect(f.storage.getItem(cacheKey)).toBe(raw);
  expect(screen.getByDisplayValue('New legacy edit')).toBeTruthy();
});

test('isolation failure blocks archive before a mutation and keeps rejected raw intact', async () => {
  const raw = '{"title":';
  const f = fixture(raw, { isolationFails: true });
  await f.ready();
  await archive();
  expect(await screen.findByText(/恢复记录尚无法隔离保留/)).toBeTruthy();
  expect(f.call.mock.calls.some(([method]) => method === 'publishMaterialDraft')).toBe(false);
  expect(f.storage.getItem(cacheKey)).toBe(raw);
});
test('explicit archive keeps rejected bytes isolated and persists its pending operation before sending', async () => {
  const raw = '{"title":';
  const f = fixture(raw);
  await f.ready();
  await archive();
  expect(await screen.findByText(/上次存档结果待恢复/)).toBeTruthy();
  const attempts = f.call.mock.calls.filter(([method]) => method === 'publishMaterialDraft');
  expect(attempts).toHaveLength(1);
  expect(f.storage.getItem(cacheKey + '.retained.corrupt')).toBe(raw);
  expect(decodeEditorSnapshot(f.storage.getItem(cacheKey), snapshotContext)).toMatchObject({
    kind: 'current',
    snapshot: {
      publication: { draftId: 'draft', draftRevision: 1, operationId: attempts[0][1]!.operationId },
    },
  });
});
test('a restored archive operation retries the same identity without creating a new operation', async () => {
  const saved = {
    ...emptyEditorSnapshot(snapshotContext),
    draftRevision: 1,
    publication: { draftId: 'draft', draftRevision: 1, operationId: 'original-publication' },
  };
  const f = fixture(encodeEditorSnapshot(saved));
  await f.ready();
  fireEvent.click(screen.getByRole('button', { name: '存档' }));
  fireEvent.click(await screen.findByRole('button', { name: '恢复上次存档操作' }));
  expect(await screen.findByText(/上次存档结果待恢复/)).toBeTruthy();
  expect(f.call.mock.calls.filter(([method]) => method === 'publishMaterialDraft')).toEqual([
    [
      'publishMaterialDraft',
      {
        projectId: 'project',
        draftId: 'draft',
        expectedDraftRevision: 1,
        operationId: 'original-publication',
      },
    ],
  ]);
});
