import { expect, test } from 'vitest';
import type { Target } from 'puppeteer-core';
import { ExecutionPopups } from '@/main/services/execution-popups';
import type { TaskAuthorization } from '@/main/services/task-authorization';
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
  scope.committed('created');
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
  scope.committed('created');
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
