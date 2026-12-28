/** @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { CheckpointCard, MaterialContent, MaterialRequirement } from '@/contracts/materials';
import type {
  MaterialEdit,
  MaterialCollection,
  MaterialEntityResult,
} from '@/contracts/workbench-project';
import { MaterialWorkbench } from '@/renderer/components/material-workbench';
import {
  memoryEditorStorage,
  type MaterialEditorCall,
  type MaterialWorkbenchClient,
} from '@/renderer/lib/material-workbench-client';

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
const position = {
  recordingId: 'recording',
  pageId: 'page',
  documentId: 'document',
  streamEpoch: 'epoch',
  eventSeq: 1,
  sourceTimeMs: 1000,
};
interface Request {
  projectId: string;
  collection?: MaterialCollection;
  entityId?: string;
  expectedDraftRevision?: number;
  edits?: MaterialEdit[];
}
function fixture(automatic = true) {
  let revision = 1;
  const requirements: MaterialRequirement[] = ['a', 'b'].map((id) => ({
    id,
    description: 'Requirement ' + id.toUpperCase(),
    dataset: 'records',
    rules: [],
    fieldIds: [],
  }));
  const card: CheckpointCard = {
    id: 'card',
    title: 'Card',
    notes: '',
    kind: 'observation',
    anchor: position,
    createdAt: '2026-10-03T00:00:00Z',
    capturedAt: '2026-10-03T00:00:00Z',
    requirementIds: automatic ? ['a'] : [],
    annotationIds: [],
  };
  const content: MaterialContent = {
    requirements,
    fields: [],
    checkpoints: [card],
    annotations: [],
    recordingRefs: ['recording'],
  };
  let delayed: {
    projectId: string;
    id: string;
    result: ReturnType<typeof deferred<MaterialEntityResult>>;
  } | null = null;
  const draft = (projectId: string) => ({
    draftId: projectId + '-draft',
    draftRevision: revision,
    taskBrief: { objective: 'Goal', scope: '' },
  });
  const call = vi.fn(async (method: string, body: Request): Promise<unknown> => {
    if (method === 'workingMaterialDraft' || method === 'materialDraft')
      return draft(body.projectId);
    if (method === 'materialDrafts')
      return { items: [draft(body.projectId)], outputTruncated: false };
    if (method === 'materialRevisions') return { items: [], outputTruncated: false };
    if (method === 'materialCatalog')
      return {
        catalogRevision: 1,
        workingDraftId: body.projectId + '-draft',
        drafts: { [body.projectId + '-draft']: { name: 'Draft' } },
        revisions: {},
        recordings: {},
      };
    if (method === 'materialCollection')
      return { items: structuredClone(content[body.collection!]), outputTruncated: false };
    if (method === 'materialEntity') {
      if (
        body.collection === 'requirements' &&
        delayed?.projectId === body.projectId &&
        delayed.id === body.entityId
      )
        return delayed.result.promise;
      const item =
        body.collection === 'checkpoints'
          ? card
          : requirements.find((value) => value.id === body.entityId);
      return { item: structuredClone(item), draftRevision: revision };
    }
    if (method === 'editMaterialDraft') {
      if (body.expectedDraftRevision !== revision)
        return { status: 'conflict', current: draft(body.projectId) };
      for (const edit of body.edits ?? []) {
        if (edit.operation !== 'upsert') continue;
        if (edit.collection === 'requirements' && 'fieldIds' in edit.item) {
          const index = requirements.findIndex((value) => value.id === edit.item.id);
          requirements[index] = structuredClone(edit.item);
        }
        if (edit.collection === 'fields' && 'sourcePolicy' in edit.item)
          content.fields.push(structuredClone(edit.item));
      }
      revision++;
      return { status: 'saved', draft: draft(body.projectId), createdIds: [] };
    }
    throw new Error(method);
  });
  const client: MaterialWorkbenchClient = {
    host: 'browser',
    storage: memoryEditorStorage(),
    canEdit: () => true,
    call: call as MaterialEditorCall,
  };
  const element = (projectId = 'project') => (
    <MaterialWorkbench
      client={client}
      projectId={projectId}
      position={position}
      onOpenReplay={() => {}}
      onSelectTarget={() => {}}
    />
  );
  const view = render(element());
  const openField = async () => {
    await waitFor(() =>
      expect((screen.getByRole('button', { name: '保存修改' }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /Card/ }));
    await screen.findByRole('heading', { name: 'Card' });
    await waitFor(() => expect(screen.queryByText('读取编辑对象')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: '添加字段' }));
    await screen.findByLabelText('所属需求');
  };
  const delay = (id: string, projectId = 'project') => {
    const result = deferred<MaterialEntityResult>();
    delayed = { id, projectId, result };
    return result;
  };
  const result = (id: string): MaterialEntityResult => ({
    item: structuredClone(requirements.find((value) => value.id === id)!),
    draftRevision: revision,
  });
  const fillField = () => {
    fireEvent.change(screen.getByLabelText('字段名'), { target: { value: 'Amount' } });
    fireEvent.change(screen.getByLabelText('明确含义'), { target: { value: 'Displayed amount' } });
  };
  return {
    call,
    view,
    element,
    openField,
    delay,
    result,
    fillField,
    content,
    storage: client.storage,
  };
}
afterEach(cleanup);

test('late automatic ownership cannot replace an explicit requirement or save to the wrong owner', async () => {
  const f = fixture();
  // Delay only the automatic owner read, after selecting the checkpoint.
  await waitFor(() =>
    expect((screen.getByRole('button', { name: '保存修改' }) as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: /Card/ }));
  await screen.findByRole('heading', { name: 'Card' });
  await waitFor(() => expect(screen.queryByText('读取编辑对象')).toBeNull());
  const automatic = f.delay('a');
  fireEvent.click(screen.getByRole('button', { name: '添加字段' }));
  const owner = await screen.findByLabelText('所属需求');
  fireEvent.change(owner, { target: { value: 'b' } });
  await waitFor(() => expect((owner as HTMLSelectElement).value).toBe('b'));
  await act(async () => automatic.resolve(f.result('a')));
  expect((owner as HTMLSelectElement).value).toBe('b');
  f.fillField();
  fireEvent.click(screen.getByRole('button', { name: '保存字段' }));
  await waitFor(() => expect(f.content.fields).toHaveLength(1));
  await waitFor(() => expect(screen.queryByLabelText('字段名')).toBeNull());
  expect(f.content.requirements.find((value) => value.id === 'b')!.fieldIds).toEqual([
    f.content.fields[0].id,
  ]);
  expect(f.content.requirements.find((value) => value.id === 'a')!.fieldIds).toEqual([]);
});

test.each(['success', 'failure'] as const)(
  'an older explicit owner %s cannot replace the latest selection or error',
  async (outcome) => {
    const f = fixture(false);
    await f.openField();
    const old = f.delay('a');
    fireEvent.change(screen.getByLabelText('所属需求'), { target: { value: 'a' } });
    fireEvent.change(screen.getByLabelText('所属需求'), { target: { value: 'b' } });
    await waitFor(() =>
      expect((screen.getByLabelText('所属需求') as HTMLSelectElement).value).toBe('b'),
    );
    await act(async () => {
      if (outcome === 'success') old.resolve(f.result('a'));
      else old.reject(new Error('Old owner failure'));
    });
    expect((screen.getByLabelText('所属需求') as HTMLSelectElement).value).toBe('b');
    expect(screen.queryByText(/Old owner failure/)).toBeNull();
  },
);

test('a pending or failed owner read cannot save the previous requirement, and explicit retry recovers it', async () => {
  const f = fixture(false);
  await f.openField();
  fireEvent.change(screen.getByLabelText('所属需求'), { target: { value: 'a' } });
  await waitFor(() =>
    expect((screen.getByLabelText('所属需求') as HTMLSelectElement).value).toBe('a'),
  );
  const current = f.delay('b');
  fireEvent.change(screen.getByLabelText('所属需求'), { target: { value: 'b' } });
  f.fillField();
  expect((screen.getByRole('button', { name: '保存字段' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  fireEvent.keyDown(screen.getByLabelText('字段名'), { key: 's', ctrlKey: true });
  expect(f.call.mock.calls.some(([method]) => method === 'editMaterialDraft')).toBe(false);
  await act(async () => current.reject(new Error('Current owner failure')));
  expect(screen.getByText(/Current owner failure/)).toBeTruthy();
  expect((screen.getByRole('button', { name: '保存字段' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  const retry = f.delay('b');
  fireEvent.click(screen.getByRole('button', { name: '重试读取所属需求' }));
  await act(async () => retry.resolve(f.result('b')));
  await waitFor(() =>
    expect((screen.getByRole('button', { name: '保存字段' }) as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: '保存字段' }));
  await waitFor(() => expect(screen.queryByLabelText('字段名')).toBeNull());
  expect(f.content.requirements.find((value) => value.id === 'b')!.fieldIds).toEqual([
    f.content.fields[0].id,
  ]);
});

test.each(['success', 'failure'] as const)(
  'a replaced project ignores the old owner %s',
  async (outcome) => {
    const f = fixture(false);
    await f.openField();
    const old = f.delay('a');
    fireEvent.change(screen.getByLabelText('所属需求'), { target: { value: 'a' } });
    f.view.rerender(f.element('other-project'));
    await waitFor(() =>
      expect((screen.getByRole('button', { name: '保存修改' }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /Card/ }));
    await screen.findByRole('heading', { name: 'Card' });
    await waitFor(() => expect(screen.queryByText('读取编辑对象')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: '添加字段' }));
    await screen.findByLabelText('所属需求');
    fireEvent.change(screen.getByLabelText('所属需求'), { target: { value: 'b' } });
    await waitFor(() =>
      expect((screen.getByLabelText('所属需求') as HTMLSelectElement).value).toBe('b'),
    );
    await act(async () => {
      if (outcome === 'success') old.resolve(f.result('a'));
      else old.reject(new Error('Other project owner failure'));
    });
    expect((screen.getByLabelText('所属需求') as HTMLSelectElement).value).toBe('b');
    expect(screen.queryByText(/Other project owner failure|编辑上下文已切换/)).toBeNull();
  },
);

test.each(['annotation', 'card', 'field'] as const)(
  'leaving an owner read through the %s editor invalidates its late success and failure',
  async (editor) => {
    const f = fixture(false);
    await f.openField();
    const old = f.delay('a');
    fireEvent.change(screen.getByLabelText('所属需求'), { target: { value: 'a' } });
    if (editor === 'annotation') {
      fireEvent.click(screen.getByRole('button', { name: '添加注释' }));
      await screen.findByLabelText('注释');
    } else if (editor === 'card') {
      fireEvent.click(screen.getByRole('button', { name: '返回摘要' }));
      await screen.findByRole('button', { name: '编辑保存点' });
    }
    fireEvent.click(screen.getByRole('button', { name: '添加字段' }));
    const owner = await screen.findByLabelText('所属需求');
    await waitFor(() => expect((owner as HTMLSelectElement).value).toBe(''));
    await act(async () => old.resolve(f.result('a')));
    expect((owner as HTMLSelectElement).value).toBe('');
    const abandoned = f.delay('b');
    fireEvent.change(owner, { target: { value: 'b' } });
    fireEvent.click(screen.getByRole('button', { name: '添加注释' }));
    await screen.findByLabelText('注释');
    await act(async () => abandoned.reject(new Error('Abandoned editor owner failure')));
    expect(screen.queryByText(/Abandoned editor owner failure/)).toBeNull();
  },
);

test('a cached pending field owner remains unconfirmed after remount until its exact entity read succeeds', async () => {
  const f = fixture(false);
  await f.openField();
  fireEvent.change(screen.getByLabelText('所属需求'), { target: { value: 'a' } });
  await waitFor(() => expect(screen.queryByText('正在读取所属需求…')).toBeNull());
  const current = f.delay('b');
  fireEvent.change(screen.getByLabelText('所属需求'), { target: { value: 'b' } });
  f.fillField();
  f.view.unmount();
  render(f.element());
  await screen.findByLabelText('字段名');
  expect((screen.getByLabelText('字段名') as HTMLInputElement).value).toBe('Amount');
  expect((screen.getByRole('button', { name: '保存字段' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  await waitFor(() =>
    expect(
      f.call.mock.calls.filter(
        ([method, body]) => method === 'materialEntity' && body.entityId === 'b',
      ),
    ).toHaveLength(2),
  );
  await act(async () => current.resolve(f.result('b')));
  await waitFor(() =>
    expect((screen.getByRole('button', { name: '保存字段' }) as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: '保存字段' }));
  await waitFor(() => expect(screen.queryByLabelText('字段名')).toBeNull());
  expect(f.content.requirements.find((value) => value.id === 'b')!.fieldIds).toEqual([
    f.content.fields[0].id,
  ]);
});

test('a failed shared requirement selection has a retry and cannot edit stale text or restore as confirmed', async () => {
  const f = fixture(false);
  await f.openField();
  fireEvent.change(screen.getByLabelText('所属需求'), { target: { value: 'a' } });
  await waitFor(() => expect(screen.queryByText('正在读取所属需求…')).toBeNull());
  fireEvent.click(screen.getByText('任务目标与共享需求'));
  fireEvent.click(screen.getByRole('button', { name: '管理共享需求' }));
  await screen.findByLabelText('需求说明');
  const current = f.delay('b');
  fireEvent.change(screen.getByLabelText('需求'), { target: { value: 'b' } });
  await screen.findByText('正在读取所属需求…');
  expect((screen.getByLabelText('需求说明') as HTMLTextAreaElement).disabled).toBe(true);
  await act(async () => current.reject(new Error('Shared requirement failure')));
  expect(screen.getByRole('button', { name: '重试读取所属需求' })).toBeTruthy();
  expect((screen.getByLabelText('规则 JSON') as HTMLTextAreaElement).disabled).toBe(true);
  f.view.unmount();
  render(f.element());
  await screen.findByLabelText('需求说明');
  expect((screen.getByRole('button', { name: '保存需求' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  const retry = f.delay('b');
  fireEvent.click(screen.getByRole('button', { name: '重试读取所属需求' }));
  await act(async () => retry.resolve(f.result('b')));
  await waitFor(() =>
    expect((screen.getByLabelText('需求说明') as HTMLTextAreaElement).disabled).toBe(false),
  );
  expect((screen.getByLabelText('需求说明') as HTMLTextAreaElement).value).toBe('Requirement B');
  fireEvent.change(screen.getByLabelText('需求说明'), { target: { value: 'Reviewed B' } });
  fireEvent.click(screen.getByRole('button', { name: '保存需求' }));
  await waitFor(() => expect(screen.queryByLabelText('需求说明')).toBeNull());
  expect(f.content.requirements.find((value) => value.id === 'b')!.description).toBe('Reviewed B');
  expect(f.content.requirements.find((value) => value.id === 'a')!.description).toBe(
    'Requirement A',
  );
});

test('failed restoration preserves the exact cache bytes and field input while keeping save disabled', async () => {
  const f = fixture(false);
  await f.openField();
  fireEvent.change(screen.getByLabelText('所属需求'), { target: { value: 'a' } });
  await waitFor(() => expect(screen.queryByText('正在读取所属需求…')).toBeNull());
  f.fillField();
  const raw = f.storage.getItem('bes.editor.project.project-draft');
  expect(raw).toBeTruthy();
  f.view.unmount();
  const restore = f.delay('a');
  render(f.element());
  await screen.findByText('正在读取所属需求…');
  await act(async () => restore.reject(new Error('Restored owner unavailable')));
  expect(screen.getByText(/Restored owner unavailable/)).toBeTruthy();
  expect((screen.getByRole('button', { name: '保存字段' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  expect((screen.getByLabelText('字段名') as HTMLInputElement).value).toBe('Amount');
  expect(f.storage.getItem('bes.editor.project.project-draft')).toBe(raw);
});

test('confirmed unsaved requirement text survives restoration and its precise revalidation read', async () => {
  const f = fixture(false);
  await f.openField();
  fireEvent.change(screen.getByLabelText('所属需求'), { target: { value: 'a' } });
  await waitFor(() => expect(screen.queryByText('正在读取所属需求…')).toBeNull());
  fireEvent.click(screen.getByText('任务目标与共享需求'));
  fireEvent.click(screen.getByRole('button', { name: '管理共享需求' }));
  const description = await screen.findByLabelText('需求说明');
  fireEvent.change(description, { target: { value: 'Unsaved confirmed A' } });
  f.view.unmount();
  const restore = f.delay('a');
  render(f.element());
  await screen.findByLabelText('需求说明');
  expect((screen.getByLabelText('需求说明') as HTMLTextAreaElement).value).toBe(
    'Unsaved confirmed A',
  );
  await act(async () => restore.resolve(f.result('a')));
  await waitFor(() =>
    expect((screen.getByRole('button', { name: '保存需求' }) as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  expect((screen.getByLabelText('需求说明') as HTMLTextAreaElement).value).toBe(
    'Unsaved confirmed A',
  );
  fireEvent.click(screen.getByRole('button', { name: '保存需求' }));
  await waitFor(() => expect(screen.queryByLabelText('需求说明')).toBeNull());
  expect(f.content.requirements.find((value) => value.id === 'a')!.description).toBe(
    'Unsaved confirmed A',
  );
});

test.each(['pending', 'failed'] as const)(
  'leaving an unconfirmed %s owner cannot make it editable as a shared requirement',
  async (outcome) => {
    const f = fixture(false);
    await f.openField();
    const owner = f.delay('b');
    fireEvent.change(screen.getByLabelText('所属需求'), { target: { value: 'b' } });
    await screen.findByText('正在读取所属需求…');
    if (outcome === 'failed')
      await act(async () => owner.reject(new Error('Unconfirmed owner failure')));
    fireEvent.click(screen.getByRole('button', { name: '添加注释' }));
    await screen.findByLabelText('注释');
    fireEvent.click(screen.getByText('任务目标与共享需求'));
    fireEvent.click(screen.getByRole('button', { name: '管理共享需求' }));
    await screen.findByLabelText('需求说明');
    expect((screen.getByLabelText('需求') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('需求说明') as HTMLTextAreaElement).value).toBe('');
    if (outcome === 'pending') await act(async () => owner.resolve(f.result('b')));
    expect((screen.getByLabelText('需求') as HTMLSelectElement).value).toBe('');
    expect(f.content.requirements.find((value) => value.id === 'b')!.description).toBe(
      'Requirement B',
    );
  },
);
