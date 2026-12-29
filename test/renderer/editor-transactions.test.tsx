/** @vitest-environment jsdom */
import { clearTestWorkbenchClient } from './workbench-test-client';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from './workbench-test-client';
import { afterEach, expect, test, vi } from 'vitest';
import { Harness, fixture, deferred, position, target } from './material-harness';
import { completeClientAction } from './client-action-completion';
import { materialSummary } from '@/main/services/project-materials';

afterEach(() => {
  cleanup();
  localStorage.clear();
  clearTestWorkbenchClient();
});
type MaterialFixture = Awaited<ReturnType<typeof fixture>>;
async function expectEditorIdle() {
  await waitFor(() =>
    expect(
      screen.queryAllByText(/^(保存资料|保存编辑快照|读取编辑对象|读取工作副本|保存当前结果)$/),
    ).toHaveLength(0),
  );
}
function actions(f: MaterialFixture) {
  // Do not wait for intentionally held receipts. The test that creates the
  // deferred request resolves it under act after switching projects.
  const complete = (action: () => void, held?: Promise<unknown>) =>
    completeClientAction(
      () => f.call.mock.results.filter((result) => !held || result.value !== held),
      action,
    );
  async function mount(ui = <Harness />, held?: Promise<unknown>) {
    let view!: ReturnType<typeof render>;
    await complete(() => {
      view = render(ui);
    }, held);
    return view;
  }
  async function start(name: string | RegExp) {
    if (name instanceof RegExp && name.source.startsWith('^Example')) {
      const list = document.querySelector<HTMLDetailsElement>('.material-card-navigation');
      if (list && !list.open) fireEvent.click(list.querySelector('summary')!);
    }
    const button = await screen.findByRole('button', { name });
    await waitFor(() => {
      expect((button as HTMLButtonElement).disabled).toBe(false);
      expect(button.closest('[inert]')).toBeNull();
    });
    return () => {
      fireEvent.click(button);
    };
  }
  async function click(name: string | RegExp, held?: Promise<unknown>) {
    await complete(await start(name), held);
    if (!held) await expectEditorIdle();
    if (name instanceof RegExp && name.source.startsWith('^Example'))
      await waitFor(() =>
        expect(screen.getByRole('button', { name }).getAttribute('aria-pressed')).toBe('true'),
      );
    if (name === '工作区') await screen.findByRole('button', { name: '保存修改' });
  }
  async function card(n = 1) {
    await click(new RegExp(`^Example ${n}`));
    await screen.findByRole('region', { name: '保存点摘要' });
  }
  async function editCard() {
    await click('编辑保存点');
    return screen.findByLabelText('说明');
  }
  return { mount, complete, click, start, card, editCard };
}

test('dirty same-card reselection reads the saved entity instead of the old list closure', async () => {
  const f = await fixture();
  const { mount, complete, click, card, editCard } = actions(f);
  await mount();
  await card();
  await editCard();
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: 'Renamed' } });
  fireEvent.click(document.querySelector('.material-card-navigation > summary')!);
  await complete(() => {
    fireEvent.click(screen.getByRole('button', { name: /^Example 1/ }));
  });
  expect((await f.get()).content.checkpoints[0].title).toBe('Renamed');
  await click('编辑保存点');
  expect((screen.getByLabelText('标题') as HTMLInputElement).value).toBe('Renamed');
});
test('copy first saves dirty edits, focuses independent copy and preserves original annotation', async () => {
  const f = await fixture();
  const { mount, click, card, editCard } = actions(f);
  await mount();
  await card();
  await editCard();
  fireEvent.change(screen.getByLabelText('说明'), { target: { value: 'Keep original' } });
  await click('返回摘要');
  fireEvent.click(screen.getByText('更多操作'));
  await click('复制保存点');
  await waitFor(() =>
    expect((screen.getByLabelText('标题') as HTMLInputElement).value).toBe('Example 1 副本'),
  );
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: 'Copy name' } });
  await click('保存修改');
  const value = await f.get();
  expect(value.content.checkpoints).toHaveLength(3);
  expect(value.content.checkpoints[0]).toMatchObject({
    title: 'Example 1',
    notes: 'Keep original',
  });
  expect(value.content.checkpoints[2]).toMatchObject({
    title: 'Copy name',
    derivedFrom: 'card-0',
  });
  expect(value.content.checkpoints[2].annotationIds[0]).not.toBe('note');
  expect(value.content.annotations[0].text).toBe('Original note');
});
test('ordinary annotation saves before switching card and remains text-only', async () => {
  const f = await fixture();
  const { mount, click, card } = actions(f);
  await mount();
  await card();
  await click('添加注释');
  fireEvent.change(screen.getByLabelText('注释'), { target: { value: 'Pure note' } });
  await click(/^Example 2/);
  const note = (await f.get()).content.annotations.find((item) => item.text === 'Pure note');
  expect(note).toMatchObject({ checkpointId: 'card-0', bindingStatus: 'none' });
  expect(note?.target).toBeUndefined();
});
test('two fields on one frozen card reuse its anchor without capture or duplicate card', async () => {
  const f = await fixture();
  const { mount, click, card } = actions(f);
  const select = vi.fn();
  const view = await mount(<Harness onSelectTarget={select} />);
  await card();
  for (const name of ['Tax', 'Total']) {
    await click('添加字段');
    fireEvent.change(screen.getByLabelText('字段名'), { target: { value: name } });
    fireEvent.change(screen.getByLabelText('明确含义'), { target: { value: name + ' displayed' } });
    await click('选择当前保存点的元素');
    const request = select.mock.calls.at(-1)![0];
    view.rerender(
      <Harness
        onSelectTarget={select}
        selectedTarget={{ request, target, replayId: 'replay', generation: 1 }}
      />,
    );
    await click('保存字段');
    expect((await f.get()).content.fields.some((item) => item.name === name)).toBe(true);
  }
  expect((await f.get()).content.checkpoints).toHaveLength(2);
  expect(f.call.mock.calls.some(([method]) => method === 'captureAndAuthor')).toBe(false);
});
test('dirty save failure preserves input and prevents archive version', async () => {
  const f = await fixture();
  const { mount, click, start, card, editCard } = actions(f);
  await mount();
  await card();
  await editCard();
  fireEvent.change(screen.getByLabelText('说明'), { target: { value: 'Never discard' } });
  f.fail();
  await click('存档');
  (await start('保存存档版本'))();
  await screen.findByText(/disk unavailable/);
  await expectEditorIdle();
  expect(f.fixed).toHaveLength(0);
  await click('工作区');
  expect((screen.getByLabelText('说明') as HTMLTextAreaElement).value).toBe('Never discard');
});
test('editor buffer survives remount and stale draft revision is an explicit conflict', async () => {
  const f = await fixture();
  const { mount, click, card, editCard } = actions(f);
  const view = await mount();
  await card();
  await editCard();
  fireEvent.change(screen.getByLabelText('说明'), { target: { value: 'Recovered buffer' } });
  view.unmount();
  const old = await f.get();
  await f.materials.service.updateDraft(
    'project',
    old.draftId,
    old.draftRevision,
    old.content,
    'human',
  );
  await mount();
  await screen.findByDisplayValue('Recovered buffer');
  await click('保存修改');
  await screen.findByText(/本机恢复输入需要先读取/);
  expect((await f.get()).content.checkpoints[0].notes).toBe('');
});
test('editing a page-two card stays on exact identity after the list reloads page one', async () => {
  const f = await fixture({ cards: 65 });
  const { mount, click, card, editCard } = actions(f);
  await mount();
  await click('更多保存点');
  await card(61);
  await editCard();
  fireEvent.change(screen.getByLabelText('说明'), { target: { value: 'Page two edit' } });
  await click('保存修改');
  expect((await f.get()).content.checkpoints[60].notes).toBe('Page two edit');
  expect((screen.getByLabelText('说明') as HTMLTextAreaElement).value).toBe('Page two edit');
  fireEvent.change(screen.getByLabelText('说明'), { target: { value: 'Second edit' } });
  await click('保存修改');
  const saved = await f.get();
  expect(saved.content.checkpoints[60].notes).toBe('Second edit');
  expect(saved.content.checkpoints).toHaveLength(65);
});
test('late project bootstrap cannot clear or select the newer project', async () => {
  const f = await fixture(),
    first = deferred<unknown>(),
    original = f.call.getMockImplementation()!;
  const { mount, complete } = actions(f);
  f.call.mockImplementation((method, body) =>
    method === 'workingMaterialDraft' && body.projectId === 'project'
      ? first.promise
      : original(method, body),
  );
  const view = await mount(<Harness />, first.promise);
  await complete(() => view.rerender(<Harness projectId="other-project" />));
  await screen.findByRole('button', { name: '保存修改' });
  await act(async () => first.resolve(materialSummary(f.draft)));
  expect(
    f.call.mock.calls.some(
      ([method, body]) => method === 'materialDraft' && body.draftId === f.draft.draftId,
    ),
  ).toBe(false);
});
test('late archive completion never publishes into another project UI', async () => {
  const f = await fixture(),
    reopen = deferred<unknown>(),
    original = f.call.getMockImplementation()!,
    published = vi.fn();
  const { mount, complete, click } = actions(f);
  let publishing = false;
  f.call.mockImplementation((method, body) => {
    if (method === 'publishMaterialDraft') publishing = true;
    if (method === 'materialDraft' && publishing && body.projectId === 'project')
      return reopen.promise;
    return original(method, body);
  });
  const view = await mount(<Harness onPublished={published} />);
  await screen.findByRole('button', { name: '保存修改' });
  await click('存档');
  await click('保存存档版本');
  await click('确认保存存档版本', reopen.promise);
  await waitFor(() =>
    expect(f.call.mock.results.some((result) => result.value === reopen.promise)).toBe(true),
  );
  await waitFor(() => expect(f.fixed).toHaveLength(1));
  await complete(() =>
    view.rerender(<Harness projectId="other-project" onPublished={published} />),
  );
  await act(async () => reopen.resolve(materialSummary(await f.get())));
  await expectEditorIdle();
  expect(published).not.toHaveBeenCalled();
});
test('unknown capture queries never issue a second acquisition and can be parked', async () => {
  const f = await fixture(),
    original = f.call.getMockImplementation()!;
  const { mount, click, start, card, editCard } = actions(f);
  f.call.mockImplementation((method, body) => {
    if (method === 'captureAndAuthor') throw new Error('response lost');
    if (method === 'authoringOperation') return Promise.resolve({ stage: 'unknown' });
    return original(method, body);
  });
  await mount(<Harness position={null} live />);
  (await start('新增保存点'))();
  await screen.findByRole('button', { name: '查询采集操作状态' });
  expect(screen.getByText('采集结果暂时无法确认，请先查询原操作。')).toBeTruthy();
  await expectEditorIdle();
  await click('查询采集操作状态');
  expect(f.call.mock.calls.filter(([method]) => method === 'captureAndAuthor')).toHaveLength(1);
  await click('保留记录并继续编辑');
  await card();
  await editCard();
  fireEvent.change(screen.getByLabelText('说明'), { target: { value: 'Still editable' } });
  await click('保存修改');
  expect((await f.get()).content.checkpoints[0].notes).toBe('Still editable');
});
test('a new savepoint after cancellation uses a fresh intent while status checks keep the old one', async () => {
  const f = await fixture(),
    original = f.call.getMockImplementation()!;
  const { mount, click } = actions(f);
  const ids: string[] = [];
  const interrupted = {
    status: 'partial',
    stage: 'interrupted',
    receiptId: 'partial',
    reason: '采集已取消',
  };
  f.call.mockImplementation(async (method, body) => {
    if (method === 'authoringOperation') return interrupted;
    if (method !== 'captureAndAuthor') return original(method, body);
    ids.push(body.operationId);
    if (ids.length === 1) return interrupted;
    const authored = await f.materials.authorReceipt('project', {
      ...body,
      receiptId: 'fresh',
      position,
      title: 'New savepoint',
      notes: '',
    });
    return { status: 'saved', stage: 'associated', ...authored };
  });
  await mount(<Harness position={null} live />);
  const before = (await f.get()).content.checkpoints.length;
  await click('新增保存点');
  await click('查询采集操作状态');
  expect(
    f.call.mock.calls.find(([method]) => method === 'authoringOperation')?.[1].operationId,
  ).toBe(ids[0]);
  expect((await f.get()).content.checkpoints).toHaveLength(before);
  await click('新增保存点');
  expect(ids).toHaveLength(2);
  expect(ids[1]).not.toBe(ids[0]);
  expect((await f.get()).content.checkpoints).toHaveLength(before + 1);
});
test('partial receipt retries original operation and associates exactly one card', async () => {
  const f = await fixture(),
    original = f.call.getMockImplementation()!;
  const { mount, click } = actions(f);
  let first = true;
  f.call.mockImplementation(async (method, body) => {
    if (method === 'authoringOperation') return { stage: 'receipt-saved' };
    if (method === 'captureAndAuthor') {
      if (first) {
        first = false;
        return {
          status: 'partial',
          stage: 'receipt-saved',
          receiptId: 'receipt',
          reason: 'association failed',
        };
      }
      const authored = await f.materials.authorReceipt('project', {
        ...body,
        receiptId: 'receipt',
        position,
        title: 'Recovered',
        notes: '',
      });
      return { status: 'saved', stage: 'associated', ...authored };
    }
    return original(method, body);
  });
  await mount(<Harness position={null} live />);
  await click('新增保存点');
  await click('重试关联已保存原件');
  expect((await f.get()).content.checkpoints).toHaveLength(3);
  const requests = f.call.mock.calls.filter(([method]) => method === 'captureAndAuthor');
  expect(requests[0][1].operationId).toBe(requests[1][1].operationId);
});
test('late capture receipt cannot replace another project editing context', async () => {
  const f = await fixture(),
    capture = deferred<unknown>(),
    original = f.call.getMockImplementation()!;
  const { mount, complete, click } = actions(f);
  f.call.mockImplementation((method, body) =>
    method === 'captureAndAuthor' ? capture.promise : original(method, body),
  );
  const view = await mount(<Harness position={null} live />);
  await click('新增保存点', capture.promise);
  expect(screen.queryByRole('button', { name: '保留记录并继续编辑' })).toBeNull();
  await waitFor(() =>
    expect(f.call.mock.calls.some(([method]) => method === 'captureAndAuthor')).toBe(true),
  );
  await complete(() => view.rerender(<Harness projectId="other-project" />));
  await act(async () =>
    capture.resolve({
      status: 'saved',
      stage: 'associated',
      draft: materialSummary(f.draft),
      card: f.draft.content.checkpoints[0],
    }),
  );
  await screen.findByRole('button', { name: '保存修改' });
  await expectEditorIdle();
  expect(screen.queryByText('Example 1')).toBeNull();
});
