import assert from 'node:assert/strict';

/** Validate the manifest selected by this launch, before connecting to its UI. */
export function verifyOwnedLaunch(manifest, { host, launchId, launcherProcessId, buildManifestSha256 }) {
  assert.equal(manifest.launchId, launchId, 'Launch manifest belongs to a different invocation');
  assert.ok(Number.isSafeInteger(launcherProcessId) && launcherProcessId > 0, 'Actual launcher PID is required');
  assert.equal(manifest.launcherProcessId, launcherProcessId, 'Launch manifest belongs to a different process');
  assert.equal(manifest.backendKind, host === 'node' ? 'node' : 'electron-companion', 'Launch manifest has the wrong host');
  if (host === 'node') assert.equal(manifest.processId, launcherProcessId, 'Node runtime is not the launched process');
  else assert.ok(Number.isSafeInteger(manifest.companionProcessId) && manifest.companionProcessId > 0, 'Electron runtime identity is missing');
  if (buildManifestSha256) assert.equal(manifest.buildManifestSha256, buildManifestSha256, 'Launched build differs from acceptance preflight');
  assert.ok(['starting', 'ready'].includes(manifest.status), 'Owned launcher stopped before readiness');
  return manifest.status === 'ready' ? manifest : undefined;
}
