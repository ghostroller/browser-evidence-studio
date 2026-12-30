import { expect, test, vi } from 'vitest';
import type { Target } from 'puppeteer-core';
import { ExecutionPopups } from '@/main/services/execution-popups';
import { TaskAuthorizations, type TaskAuthorization } from '@/main/services/task-authorization';
import { GateTransport, type ProtocolTransport } from '@/runner/gate';
import { consumePopup } from '@/runner/puppeteer';

const root = { pageId: 'start', targetId: 'root' };
const url = 'https://target.test/ok',
  info = { type: 'page', targetId: 'created', openerId: 'root', url };
function setup() {
  const grant: TaskAuthorization = {
    authorizationId: 'one',
    projectId: 'project',
    status: 'active',
    issuer: 'human',
    capabilities: ['execute', 'page-create'],
    origins: ['https://target.test'],
    pages: [root],
    maxOperations: 25,
    remainingOperations: 22,
    issuedAt: '',
    expiresAt: '',
  };
  let current = true;
  const scope = new ExecutionPopups(root, () => (current ? grant : undefined));
  const register = () =>
    scope.register(
      'root',
      url,
      'created',
      () => current,
      () => url,
    );
  return {
    grant,
    scope,
    register,
    change: (value: boolean) => {
      current = value;
    },
  };
}
test('check the child location again for ordinary commands and before human return', () => {
  const { scope, change } = setup();
  let location = 'about:blank';
  expect(
    scope.register(
      'root',
      url,
      'created',
      () => true,
      () => location,
    ),
  ).toBe(true);
  expect(scope.admit(info)).toBe('created');
  scope.guard({ method: 'Runtime.enable' });
  expect(() => scope.checkScope(true)).toThrow();
  location = url;
  scope.checkScope(true);
  location = 'https://unapproved.test';
  expect(() => scope.checkScope(true)).toThrow();
  expect(() => scope.guard({ method: 'Runtime.evaluate' })).toThrow();
  location = url;
  change(false);
  expect(() => scope.guard({ method: 'Page.captureScreenshot' })).toThrow();
  change(true);
  scope.guard({ method: 'Runtime.evaluate' });
});
test('finishing waits for already admitted popup registration without extending revoked control', async () => {
  const { scope, grant, register } = setup();
  expect(register()).toBe(true);
  const pending = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  };
  const first = pending();
  const second = pending();
  scope.track(first.promise);
  scope.track(second.promise);
  let settled = false;
  const done = scope.finishRegistrations().then(() => {
    settled = true;
  });
  first.resolve();
  await first.promise;
  expect(settled).toBe(false);
  grant.status = 'revoked';
  expect(scope.admit(info)).toBeUndefined();
  second.resolve();
  await done;
  expect(settled).toBe(true);
});
test('nested admission requires the registered parent and exact opener', () => {
  const { grant, scope, register } = setup();
  expect(register()).toBe(true);
  expect(scope.admit(info)).toBe('created');
  expect(scope.canOpen('created', url)).toBe(false);
  grant.pages.push({ pageId: 'child', targetId: 'created' });
  scope.committed('created', 'child', () => true);
  expect(scope.canOpen('created', 'https://other.test')).toBe(false);
  expect(
    scope.register(
      'created',
      url,
      'nested',
      () => true,
      () => url,
    ),
  ).toBe(true);
  expect(scope.admit({ ...info, targetId: 'nested' })).toBeUndefined();
  expect(scope.admit({ ...info, targetId: 'nested', openerId: 'created' })).toBe('nested');
  scope.forget('created');
  expect(scope.canOpen('created', url)).toBe(false);
});
test('a registered parent survives selection changes, but an in-flight admission retains its starting lease', () => {
  const { grant, scope } = setup();
  let epoch = 1;
  let present = true;
  const start = (opener: string, target: string) => {
    const captured = epoch;
    return scope.register(
      opener,
      url,
      target,
      () => captured === epoch,
      () => url,
    );
  };
  expect(start('root', 'created')).toBe(true);
  expect(scope.admit(info)).toBe('created');
  grant.pages.push({ pageId: 'list', targetId: 'created' });
  scope.committed('created', 'list', () => present);
  expect(start('created', 'pending')).toBe(true);
  expect(start('created', 'first')).toBe(true);
  expect(scope.admit({ ...info, targetId: 'first', openerId: 'created' })).toBe('first');
  scope.forget('first');
  epoch++;
  expect(scope.admit({ ...info, targetId: 'pending', openerId: 'created' })).toBeUndefined();
  expect(start('created', 'second')).toBe(true);
  expect(scope.admit({ ...info, targetId: 'second', openerId: 'created' })).toBe('second');
  grant.pages[1] = { pageId: 'unrelated', targetId: 'created' };
  expect(scope.canOpen('created', url)).toBe(false);
  grant.pages[1] = { pageId: 'list', targetId: 'created' };
  present = false;
  expect(scope.canOpen('created', url)).toBe(false);
  present = true;
  grant.status = 'revoked';
  expect(scope.canOpen('created', url)).toBe(false);
});

test('close only the exact execution popup reservation and retain concurrent, pending and ordinary page limits', async () => {
  const tasks = new TaskAuthorizations();
  const issue = () =>
    tasks.issue(
      {
        projectId: 'project',
        sessionId: 'session',
        profileId: 'profile',
        directory: process.cwd(),
      },
      {
        origins: ['https://target.test'],
        pages: [{ pageId: 'a', targetId: 'anchor' }],
        capabilities: ['execute', 'page-create'],
        durationMs: 60000,
        maxOperations: 20,
      },
    );
  try {
    const { authorizationId: id } = await issue();
    const pages = () => tasks.get(id).pages;
    tasks.addExecutionPage(id, root);
    const ordinary = { pageId: 'manual', targetId: 'ordinary' };
    tasks.addPage(id, ordinary);
    const scope = new ExecutionPopups(root, () => tasks.get(id));
    const reserved = pages();
    for (const existing of reserved) {
      expect(() => tasks.addExecutionPopup(id, existing)).toThrow();
      expect(() =>
        tasks.addExecutionPopup(id, { pageId: 'other', targetId: existing.targetId }),
      ).toThrow();
    }
    const add = (i: number) => tasks.addExecutionPopup(id, { pageId: 'p' + i, targetId: 't' + i });
    const close = Array.from({ length: 28 }, (_, i) => add(i));
    expect(
      scope.register(
        'root',
        url,
        'pending',
        () => true,
        () => url,
      ),
    ).toBe(true);
    expect(scope.canOpen('root', url)).toBe(false);
    scope.forget('pending');
    expect(scope.canOpen('root', url)).toBe(true);
    const last = add(28);
    expect(pages()).toHaveLength(32);
    expect(() => add(29)).toThrow();
    expect(scope.canOpen('root', url)).toBe(false);
    last();
    expect(scope.canOpen('root', url)).toBe(true);
    for (let i = 29; i < 80; i++) {
      const release = add(i);
      last();
      expect(pages()).toHaveLength(32);
      expect(scope.canOpen('root', url)).toBe(false);
      release();
      release();
    }
    const next = await issue();
    tasks.addExecutionPopup(next.authorizationId, { pageId: 'p0', targetId: 't0' });
    close.forEach((release) => release());
    expect(pages()).toEqual(reserved);
    expect(tasks.get(next.authorizationId).pages).toHaveLength(2);
    expect(tasks.get(id).remainingOperations).toBe(20);
    tasks.revoke(id);
    expect(() => add(80)).toThrow();
  } finally {
    tasks.close();
  }
});

test('only a fresh direct popup registered by this run can be admitted once', () => {
  const { scope, register } = setup();
  expect(scope.admit(info)).toBeUndefined();
  expect(scope.canOpen('other', url)).toBe(false);
  expect(register()).toBe(true);
  expect(scope.canOpen('created', url)).toBe(false);
  expect(scope.admit({ ...info, type: 'worker' })).toBeUndefined();
  expect(scope.admit({ ...info, openerId: 'other' })).toBeUndefined();
  expect(scope.admit({ ...info, targetId: 'old' })).toBeUndefined();
  expect(scope.admit({ ...info, url: '' })).toBe('created');
  expect(scope.admit(info)).toBeUndefined();
  scope.guard({ method: 'Target.closeTarget', params: { targetId: 'created' } });
  scope.forget('created');
  expect(() =>
    scope.guard({ method: 'Target.activateTarget', params: { targetId: 'created' } }),
  ).toThrow();
});
test.each([
  'about:blank',
  'data:text/html,a',
  'file:///tmp',
  'https://target.test.evil.test',
  'https://test@target.test/',
  'http://target.test',
  'https://target.test:8443',
])('reject popup and navigation to %s', (destination) => {
  const { scope } = setup();
  expect(scope.canOpen('root', destination)).toBe(false);
  expect(() => scope.guard({ method: 'Page.navigate', params: { url: destination } })).toThrow();
});
test('deny redirects outside scope and CDP access to other targets', () => {
  const { scope, register } = setup();
  expect(register()).toBe(true);
  expect(scope.admit({ ...info, url: 'https://other.test/' })).toBeUndefined();
  expect(scope.admit(info)).toBeUndefined();
  for (const method of [
    'Target.attachToTarget',
    'Target.closeTarget',
    'Target.activateTarget',
    'Target.createTarget',
  ])
    expect(() => scope.guard({ method, params: { targetId: 'created' } })).toThrow();
  scope.guard({ method: 'Page.navigate', params: { url } });
  scope.guard({ method: 'Target.attachToTarget', params: { targetId: 'root' } });
});
test('require the exact root, execution and page creation capabilities and available page budget', () => {
  const { grant, scope, register } = setup();
  for (const capability of ['execute', 'page-create'] as const) {
    grant.capabilities = [capability];
    expect(register()).toBe(false);
  }
  grant.capabilities = ['page-create', 'execute'];
  grant.pages = [{ ...root, targetId: 'other' }];
  expect(register()).toBe(false);
  grant.pages = [
    root,
    ...Array.from({ length: 30 }, (_, i) => ({ pageId: 'p' + i, targetId: 't' + i })),
  ];
  expect(register()).toBe(true);
  expect(scope.canOpen('root', url)).toBe(false);
  grant.pages.push({ pageId: 'child', targetId: 'created' });
  scope.committed('created', 'child', () => true);
  expect(scope.canOpen('root', url)).toBe(false);
});
test('revocation, handoff and a changed execution invalidate pending admissions', async () => {
  const { grant, scope, register, change } = setup();
  expect(register()).toBe(true);
  grant.status = 'revoked';
  expect(scope.admit(info)).toBeUndefined();
  expect(() => scope.guard({ method: 'Page.navigate', params: { url } })).toThrow();
  grant.status = 'active';
  change(false);
  expect(register()).toBe(false);
  change(true);
  const raw: ProtocolTransport = { send() {}, close() {} };
  const gate = new GateTransport(raw, { admitPopup: (target) => scope.admit(target) });
  const received: (string | undefined)[] = [];
  gate.onmessage = (_message, id) => received.push(id);
  const attached = () =>
    raw.onmessage?.(
      JSON.stringify({
        method: 'Target.attachedToTarget',
        params: { sessionId: 'session', targetInfo: info },
      }),
    );
  await gate.quiesce();
  attached();
  gate.resume();
  attached();
  expect(received).toEqual([undefined, undefined]);
  expect(register()).toBe(true);
  attached();
  attached();
  expect(received).toEqual([undefined, undefined, 'created', undefined]);
  gate.close();
  attached();
  expect(received).toHaveLength(4);
});
test('Puppeteer requires host admission, matching parent and raw context even for shared default contexts', () => {
  const context = {};
  const parent = {
    browserContext: () => context,
    _getTargetInfo: () => ({ browserContextId: 'verified' }),
  } as unknown as Target;
  const child = {
    type: () => 'page',
    opener: () => parent,
    browserContext: () => context,
    _targetId: 'created',
    _getTargetInfo: () => ({ browserContextId: 'verified' }),
  };
  const testChild = (data: unknown, permits = new Set(['created'])) =>
    consumePopup(data as Target, parent, permits);
  const permits = new Set(['created']);
  expect(testChild(child, permits)).toBe(true);
  expect(testChild(child, permits)).toBe(false);
  expect(testChild({ ...child, opener: () => child })).toBe(false);
  expect(testChild({ ...child, _getTargetInfo: () => ({ browserContextId: 'other' }) })).toBe(
    false,
  );
});

function delayedRegistration() {
  const { scope, grant, register } = setup();
  const sent: string[] = [],
    rejected: number[] = [];
  const raw: ProtocolTransport = {
    send: (message) => sent.push(JSON.parse(message).method),
    close() {},
  };
  const gate = new GateTransport(raw, {
    admitPopup: (target) => scope.admit(target),
    popupBarrier: (id) => scope.popupBarrier(id),
    onCommand: (cmd) => scope.guard(cmd),
  });
  gate.onmessage = (message) => {
    const reply = JSON.parse(message);
    if (reply.error) rejected.push(reply.id);
  };
  expect(register()).toBe(true);
  const attach = (sessionId = 'opening') =>
    raw.onmessage?.(
      JSON.stringify({
        method: 'Target.attachedToTarget',
        params: { sessionId, targetInfo: info },
      }),
    );
  attach();
  const send = (
    id: number,
    method: string,
    sessionId: string | undefined = 'opening',
    params = {},
  ) => gate.send(JSON.stringify({ id, method, sessionId, params }));
  const finish = (live = () => true) => {
    expect(scope.committed('created', 'child', live)).toBe(true);
    grant.pages.push({ pageId: 'child', targetId: 'created' });
    scope.authorized('created');
  };
  return { gate, scope, grant, raw, attach, send, sent, rejected, finish };
}

test('popup setup can resume Chromium immediately but page commands wait for the exact authorized page', async () => {
  const { gate, grant, scope, attach, send, sent, rejected } = delayedRegistration();
  send(1, 'Page.enable');
  send(2, 'Runtime.runIfWaitingForDebugger');
  send(3, 'Input.dispatchMouseEvent');
  attach('secondary');
  send(4, 'Runtime.evaluate', 'secondary');
  gate.send(
    JSON.stringify({ id: 5, method: 'Target.activateTarget', params: { targetId: 'created' } }),
  );
  send(6, 'Runtime.enable', 'unrelated');
  expect(sent).toEqual(['Runtime.runIfWaitingForDebugger', 'Runtime.enable']);
  expect(scope.committed('created', 'child', () => true)).toBe(true);
  await Promise.resolve();
  expect(sent).toHaveLength(2);
  grant.pages.push({ pageId: 'child', targetId: 'created' });
  scope.authorized('created');
  await Promise.resolve();
  expect(sent.slice(2)).toEqual([
    'Page.enable',
    'Input.dispatchMouseEvent',
    'Runtime.evaluate',
    'Target.activateTarget',
  ]);
  expect(rejected).toEqual([]);
  gate.close();
});
test.each(['detached', 'revoked', 'dead', 'forgotten', 'handoff', 'closed', 'wrong-id'])(
  'popup registration must not forward stale commands after %s',
  async (reason) => {
    const { gate, grant, scope, raw, send, finish, sent, rejected } = delayedRegistration();
    send(11, 'Runtime.callFunctionOn');
    expect(() => send(11, 'Page.enable')).toThrow();
    if (reason === 'handoff') {
      await gate.quiesce();
      gate.resume();
    }
    if (reason === 'closed') gate.close();
    if (reason === 'detached')
      raw.onmessage?.(
        JSON.stringify({ method: 'Target.detachedFromTarget', params: { sessionId: 'opening' } }),
      );
    if (reason === 'forgotten') scope.forget('created');
    else finish(() => reason !== 'dead');
    if (reason === 'revoked') grant.status = 'revoked';
    if (reason === 'wrong-id') grant.pages[1].pageId = 'other';
    await Promise.resolve();
    expect(sent).toEqual([]);
    if (reason !== 'closed') expect(rejected).toEqual([11]);
    gate.close();
  },
);

test('forget invalidates the exact CDP session before it receives detach', () => {
  const { gate, scope, send, finish, sent } = delayedRegistration();
  finish();
  send(20, 'Page.enable');
  scope.forget('created');
  expect(() => send(21, 'Runtime.evaluate')).toThrow(/no longer registered/);
  expect(sent).toEqual(['Page.enable']);
  gate.close();
});

test('a popup timed out during startup never receives the late command', async () => {
  vi.useFakeTimers();
  const { gate, send, finish, sent, rejected } = delayedRegistration();
  try {
    send(22, 'Input.dispatchMouseEvent');
    await vi.advanceTimersByTimeAsync(15000);
    expect(rejected).toEqual([22]);
    finish();
    await Promise.resolve();
    expect(sent).toEqual([]);
    expect(rejected).toEqual([22]);
  } finally {
    gate.close();
    vi.useRealTimers();
  }
});
