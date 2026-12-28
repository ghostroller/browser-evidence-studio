/** @vitest-environment jsdom */
import React from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  clearTestWorkbenchClient,
  fireEvent,
  render,
  screen,
  waitFor,
} from './workbench-test-client';
import { completeClientAction } from './client-action-completion';
import { fixture, Harness, target } from './material-harness';
import type { SelectionRequest } from '@/renderer/selection-session';
import { emptyEditorSnapshot } from '@/renderer/lib/editor-snapshot';

afterEach(() => {
  cleanup();
  localStorage.clear();
  clearTestWorkbenchClient();
});

type MaterialFixture = Awaited<ReturnType<typeof fixture>>;
async function mount(f: MaterialFixture, ui = <Harness />) {
  let view!: ReturnType<typeof render>;
  await completeClientAction(
    () => f.call.mock.results,
    () => {
      view = render(ui);
    },
  );
  await screen.findByRole('button', { name: '保存修改' });
  return view;
}
async function click(f: MaterialFixture, name: string | RegExp, conflict = false) {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => {
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.closest('[inert]')).toBeNull();
  });
  await completeClientAction(
    () =>
      f.call.mock.results.map((result, index) => {
        if (
          !conflict ||
          result.type !== 'return' ||
          f.call.mock.calls[index][0] !== 'manageMaterialCatalog'
        )
          return result;
        return {
          ...result,
          value: result.value.catch((failure: unknown) => {
            if (!(failure instanceof Error) || !failure.message.includes('Directory changed'))
              throw failure;
          }),
        };
      }),
    () => {
      fireEvent.click(button);
    },
  );
  expect(screen.queryAllByText(/^(保存资料|保存编辑快照|读取编辑对象|读取工作副本)$/)).toHaveLength(
    0,
  );
}
const extra = { ...target, nodeId: 12 };
async function selectExample() {
  const f = await fixture();
  const select = vi.fn<(request: SelectionRequest) => void>();
  const view = await mount(f, <Harness onSelectTarget={select} />);
  await click(f, /^Example 2/);
  await click(f, /^Paid amount/);
  await click(f, '添加当前保存点例证');
  const request = select.mock.calls[0][0];
  return { ...f, view, select, request };
}

test('reloading a pending additional example preserves the first binding and the chosen target', async () => {
  const f = await selectExample();
  f.view.rerender(
    <Harness
      onSelectTarget={f.select}
      selectedTarget={{ request: f.request, target: extra, replayId: 'history', generation: 1 }}
    />,
  );
  await screen.findByText(/有修改/);
  f.view.unmount();
  await mount(f);
  await click(f, '保存修改');
  await waitFor(() => {
    const restored = JSON.parse(
      localStorage.getItem('bes.editor.project.' + f.draft.draftId)!,
    ) as unknown;
    expect(restored).toMatchObject({
      bindingAction: 'keep',
      fieldTarget: target,
      fieldCheckpointId: 'card-0',
      dirty: [],
    });
  });
  fireEvent.change(screen.getByLabelText('明确含义'), { target: { value: 'Edited after append' } });
  await click(f, '保存字段');
  await screen.findByRole('button', { name: /^Paid amount/ });
  const field = (await f.get()).content.fields[0];
  expect(field).toMatchObject({
    target,
    description: 'Edited after append',
    checkpointId: 'card-0',
    examples: [{ target: extra, checkpointId: 'card-1' }],
  });
});

test('leaving selection without a receipt and saving the description cannot duplicate an example', async () => {
  const f = await selectExample();
  f.view.rerender(<Harness onSelectTarget={f.select} selectedTarget={null} />);
  fireEvent.change(screen.getByLabelText('明确含义'), {
    target: { value: 'Only this description' },
  });
  await click(f, '保存字段');
  await screen.findByRole('button', { name: /^Paid amount/ });
  const field = (await f.get()).content.fields[0];
  expect(field).toMatchObject({
    target,
    checkpointId: 'card-0',
    description: 'Only this description',
  });
  expect(field.examples ?? []).toHaveLength(0);
});

test('old ambiguous selections are retained and require an explicit choice even after another reload', async () => {
  const f = await fixture();
  const key = 'bes.editor.project.' + f.draft.draftId;
  const raw = JSON.stringify({
    ...emptyEditorSnapshot({ projectId: 'project', draftId: f.draft.draftId }),
    schemaVersion: 1,
    draftRevision: f.draft.draftRevision,
    cardId: 'card-1',
    editor: 'field',
    fieldId: 'amount',
    fieldName: 'Paid amount',
    fieldDescription: 'Recovered',
    fieldTarget: extra,
    fieldCheckpointId: 'card-1',
    bindingAction: 'set',
    dirty: ['field'],
    requirementId: 'requirement',
  });
  localStorage.setItem(key, raw);
  const view = await mount(f);
  await screen.findByDisplayValue('Recovered');
  await waitFor(() => expect(screen.queryByText('读取工作副本')).toBeNull());
  expect(localStorage.getItem(key + '.retained.legacy')).toBe(raw);
  view.unmount();
  await mount(f);
  await screen.findByDisplayValue('Recovered');
  await waitFor(() => expect(screen.queryByText('读取工作副本')).toBeNull());
  fireEvent.keyDown(window, { key: 's', ctrlKey: true });
  expect(f.call.mock.calls.some(([method]) => method === 'editMaterialDraft')).toBe(false);
  await click(f, '作为附加例证');
  await click(f, '保存字段');
  await screen.findByRole('button', { name: /^Paid amount/ });
  expect((await f.get()).content.fields[0]).toMatchObject({
    target,
    checkpointId: 'card-0',
    examples: [{ target: extra, checkpointId: 'card-1' }],
  });
});

test('editing the selected card after saving a new field keeps its automatic requirement', async () => {
  const f = await fixture({ empty: true });
  await mount(f);
  await click(f, '新增保存点');
  fireEvent.change(await screen.findByLabelText('标题'), { target: { value: 'Original' } });
  await click(f, '完成保存点编辑');
  await click(f, '添加字段');
  fireEvent.change(await screen.findByLabelText('字段名'), { target: { value: 'Plain amount' } });
  fireEvent.change(screen.getByLabelText('明确含义'), { target: { value: 'No element binding' } });
  await click(f, '保存字段');
  await screen.findByRole('button', { name: /^Plain amount/ });
  const requirement = (await f.get()).content.requirements[0];
  await click(f, '编辑保存点');
  fireEvent.change(await screen.findByLabelText('标题'), { target: { value: 'Renamed' } });
  await click(f, '完成保存点编辑');
  await screen.findByRole('heading', { name: 'Renamed' });
  expect((await f.get()).content.checkpoints[0]).toMatchObject({
    title: 'Renamed',
    requirementIds: [requirement.id],
  });
  expect(screen.getByRole('button', { name: /^Plain amount/ })).toBeTruthy();
});

for (const kind of ['drafts', 'revisions'] as const) {
  test(kind + ' catalog edits retain local input and reject a stale form revision', async () => {
    const f = await fixture();
    const service = f.materials.service;
    const isDraft = kind === 'drafts';
    const id = isDraft
      ? f.draft.draftId
      : (await service.publish('project', f.draft.draftId, f.draft.draftRevision, 'human'))
          .revisionId;
    await mount(f);
    await screen.findByRole('button', { name: '保存修改' });
    await click(f, '存档');
    await click(f, isDraft ? '工作副本' : '查看固定版本');
    const note = await screen.findByLabelText(isDraft ? '副本备注' : '版本备注');
    fireEvent.change(note, { target: { value: 'Unsubmitted note' } });
    const before = await service.workspaceCatalog('project');
    const other = await service.manageCatalog('project', {
      kind,
      id,
      name: 'Saved elsewhere',
      expectedCatalogRevision: before.catalogRevision,
    });
    await click(f, '保存目录信息', true);
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: '取消目录修改' }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    expect(screen.getByDisplayValue('Unsubmitted note')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/目录已更新/);
    expect((await service.workspaceCatalog('project'))[kind][id]).toEqual(other[kind][id]);
    await click(f, '取消目录修改');
    await screen.findByDisplayValue('Saved elsewhere');
    fireEvent.change(note, { target: { value: 'Reconciled note' } });
    await click(f, '保存目录信息');
    await screen.findByText('目录信息已保存。');
    expect((await service.workspaceCatalog('project'))[kind][id]).toMatchObject({
      name: 'Saved elsewhere',
      note: 'Reconciled note',
    });
  });
}
