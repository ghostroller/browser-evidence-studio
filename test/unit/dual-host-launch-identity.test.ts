import { expect, test } from 'vitest';
import path from 'node:path';
import {
  assertNoElectronDependency,
  chromiumRootIn,
  ownedProcessTree,
} from '../dual-host/process-evidence.mjs';
// @ts-expect-error Shared with the ordinary Node dual-host runner.
import { verifyOwnedLaunch } from '../dual-host/launch-identity.mjs';

const expected = {
  host: 'electron',
  launchId: 'owned-launch',
  launcherProcessId: 123,
  buildManifestSha256: 'owned-build',
};
const manifest = {
  status: 'ready',
  backendKind: 'electron-companion',
  launchId: 'owned-launch',
  launcherProcessId: 123,
  companionProcessId: 456,
  buildManifestSha256: 'owned-build',
};
test('owned ready manifest verifies its invocation, actual launcher process and preflight build', () => {
  expect(verifyOwnedLaunch(manifest, expected)).toBe(manifest);
  expect(verifyOwnedLaunch({ ...manifest, status: 'starting' }, expected)).toBeUndefined();
});
test.each([
  [{ launchId: 'other-launch' }, 'different invocation'],
  [{ launcherProcessId: 999 }, 'different process'],
  [{ backendKind: 'node' }, 'wrong host'],
  [{ companionProcessId: undefined }, 'runtime identity'],
  [{ buildManifestSha256: 'other-build' }, 'differs from acceptance'],
  [{ status: 'closed' }, 'stopped before readiness'],
])(
  'another synthetic instance cannot be selected through a valid-looking manifest: %j',
  (changed, message) => {
    expect(() => verifyOwnedLaunch({ ...manifest, ...changed }, expected)).toThrow(message);
  },
);
test('Node identity additionally binds the runtime to the actual child PID', () => {
  const node = { ...manifest, backendKind: 'node', processId: 123 };
  expect(verifyOwnedLaunch(node, { ...expected, host: 'node' })).toBe(node);
  expect(() =>
    verifyOwnedLaunch({ ...node, processId: 456 }, { ...expected, host: 'node' }),
  ).toThrow('Node runtime');
});

test('provider evidence matches a single quoted synthetic profile and rejects lookalikes', () => {
  const directory = path.resolve('synthetic profile', '登录环境');
  const provider = {
    pid: 123,
    command: 'chrome.exe',
    args: `chrome.exe "--user-data-dir=${directory}"`,
  };
  const renderer = { ...provider, pid: 124, args: provider.args + ' --type=renderer' };
  const tree = { processes: [provider, renderer] };
  assertNoElectronDependency(tree);
  expect(chromiumRootIn(tree, directory).pid).toBe(123);
  expect(() => chromiumRootIn(tree, directory.slice(0, -1))).toThrow('exact registered');
  expect(() => chromiumRootIn({ processes: [provider, provider] }, directory)).toThrow(
    'One dedicated',
  );
  expect(() =>
    assertNoElectronDependency({ processes: [{ command: 'Electron.exe', args: '.' }] }),
  ).toThrow('Electron');
  expect(() => ownedProcessTree([0])).toThrow();
});
