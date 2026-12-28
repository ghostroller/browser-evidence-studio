/** @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { fixture, position } from './material-harness';
import { completeClientAction } from './client-action-completion';
import { clearTestWorkbenchClient } from './workbench-test-client';
import { MaterialWorkbench } from '@/renderer/components/material-workbench';
import {
  emptyEditorSnapshot,
  encodeEditorSnapshot,
  type EditorSnapshot,
} from '@/renderer/lib/editor-snapshot';
import {
  memoryEditorStorage,
  type MaterialEditorCall,
  type MaterialWorkbenchClient,
} from '@/renderer/lib/material-workbench-client';
import type { WorkspaceView } from '@/contracts/workspace';

afterEach(() => {
  cleanup();
  clearTestWorkbenchClient();
  localStorage.clear();
  vi.restoreAllMocks();
});

async function publicationFixture() {
  const f = await fixture({ empty: true }),
    storage = memoryEditorStorage();
  const key = 'bes.editor.project.' + f.draft.draftId;
  storage.setItem(
    key,
    encodeEditorSnapshot({
      ...emptyEditorSnapshot({ projectId: 'project', draftId: f.draft.draftId }),
      draftRevision: f.draft.draftRevision,
      publication: {
        draftId: f.draft.draftId,
        draftRevision: f.draft.draftRevision,
        operationId: 'pending-original-publication',
      },
    }),
  );
  const original = f.call.getMockImplementation()!;
  const pending = new Set<Promise<unknown>>();
  let sentSnapshot: EditorSnapshot | undefined;
  let resolveSent!: () => void;
  const sent = new Promise<void>((resolve) => {
    resolveSent = resolve;
  });
  const call = vi.fn((method: string, body: Record<string, unknown>) => {
    if (method === 'publishMaterialDraft') {
      // Capture at the transport boundary, before any response, render or effect.
      sentSnapshot = JSON.parse(storage.getItem(key)!) as EditorSnapshot;
      resolveSent();
      return new Promise<never>(() => {});
    }
    const request = original(method, body);
    pending.add(request);
    const remove = () => {
      pending.delete(request);
    };
    void request.then(remove, remove);
    return request;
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
          view={view}
          onOpenReplay={vi.fn()}
          onSelectTarget={vi.fn()}
        />
      </>
    );
  }
  await completeClientAction(
    () => call.mock.results,
    () => {
      render(<Container />);
    },
  );
  await waitFor(() =>
    expect((screen.getByRole('button', { name: '保存修改' }) as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  async function completeAction(action: () => void) {
    await act(async () => {
      action();
      for (let round = 0; round < 20; round++) {
        await Promise.resolve();
        const batch = [...pending];
        if (!batch.length) return;
        await Promise.all(batch);
      }
      throw new Error('Material request chain did not settle.');
    });
  }
  async function publishPending() {
    await completeAction(() => fireEvent.click(screen.getByRole('button', { name: '存档' })));
    const button = await screen.findByRole('button', { name: '恢复上次存档操作' });
    await act(async () => {
      fireEvent.click(button);
      await sent;
    });
    expect(call.mock.calls.filter(([method]) => method === 'publishMaterialDraft')).toHaveLength(1);
    expect(sentSnapshot).toBeDefined();
    return sentSnapshot!;
  }
  return { ...f, call, completeAction, publishPending };
}

test('an archive request persists the newly saved card identity together with its acknowledged revision', async () => {
  const f = await publicationFixture();
  await f.completeAction(() => fireEvent.click(screen.getByRole('button', { name: '新增保存点' })));
  fireEvent.change(await screen.findByLabelText('标题'), { target: { value: 'New archive card' } });
  const beforeResponse = await f.publishPending(),
    authoritative = await f.get();
  expect(authoritative.content.checkpoints).toHaveLength(1);
  expect(beforeResponse.draftRevision).toBe(authoritative.draftRevision);
  expect(beforeResponse.dirty).toEqual([]);
  expect(beforeResponse.cardId).toBe(authoritative.content.checkpoints[0].id);
});

test('an archive request persists newly saved field and automatic requirement identities before transport', async () => {
  const f = await publicationFixture();
  await f.completeAction(() => fireEvent.click(screen.getByRole('button', { name: '新增保存点' })));
  fireEvent.change(await screen.findByLabelText('标题'), {
    target: { value: 'Field archive card' },
  });
  await f.completeAction(() =>
    fireEvent.click(screen.getByRole('button', { name: '完成保存点编辑' })),
  );
  await f.completeAction(() => fireEvent.click(screen.getByRole('button', { name: '添加字段' })));
  fireEvent.change(await screen.findByLabelText('字段名'), { target: { value: 'Archive amount' } });
  fireEvent.change(screen.getByLabelText('明确含义'), {
    target: { value: 'Amount displayed in the source' },
  });
  const beforeResponse = await f.publishPending(),
    authoritative = await f.get();
  expect(authoritative.content.fields).toHaveLength(1);
  expect(authoritative.content.requirements).toHaveLength(1);
  expect(beforeResponse.draftRevision).toBe(authoritative.draftRevision);
  expect(beforeResponse.dirty).toEqual([]);
  expect(beforeResponse.cardId).toBe(authoritative.content.checkpoints[0].id);
  expect(beforeResponse).toMatchObject({
    fieldId: authoritative.content.fields[0].id,
    requirementId: authoritative.content.requirements[0].id,
    cardRequirementIds: [authoritative.content.requirements[0].id],
  });
});
