import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from 'puppeteer-core';
import { expect } from 'vitest';
import { hashBytes } from '@/evidence/files';
import { SocketTransport } from '@/main/browser/connection';
import { deliverySource } from '@/main/services/script-delivery';
import type { ChromiumStudio } from '@/node/chromium-studio';
import { childEnvironment } from '@/node/environment';
import { GateTransport } from '@/runner/gate';
import { startWorkflow, type WorkflowHandle } from '@/runner/manager';
import { resolveInputs } from '@/runner/script-inputs';
import { loginForRun } from '@/shared/login-binding';
import { withResourceCleanup } from '../../scripts/resource-cleanup';
import { acquireToolchainLease, verifyBuildManifest } from '../../scripts/toolchain-state.mjs';

// Only the standalone collect entry is supported. No reporter calls or human handoff.
async function unsupported(): Promise<never> {
  throw Error('Unexpected workflow hook in synthetic collect run');
}

// The caller owns an independent disposable fixture page. Never enable interactive
// execution on a headless ChromiumStudio session or reuse the demonstration page.
export async function runDelivered(
  studio: Pick<ChromiumStudio, 'projects' | 'profiles' | 'scriptInputs' | 'root'>,
  page: Page,
  scope: { projectId: string; profileId: string; sha256: string; runId?: string },
  input: Record<string, unknown>,
) {
  const { projectId, profileId, sha256, runId } = scope;
  const project = studio.projects.find((p) => p.id === projectId);
  if (!project?.scriptDirectory || !project.delivery) throw Error('Missing registered script');
  const directory = project.scriptDirectory;
  expect(project.delivery).toMatchObject({ profileId, sha256 });
  expect(project.delivery.runId).toBe(runId);
  expect(hashBytes(await deliverySource(studio.root, project.delivery, directory))).toBe(sha256);
  const loginBinding = loginForRun(
    project,
    studio.profiles,
    profileId,
    directory,
    'from-start-validation',
    page.url(),
  );
  const { header, scriptFingerprint } = await studio.scriptInputs(directory, projectId);
  if (!header) throw Error('Missing BES header');
  const parameters = resolveInputs(header, input, 'BES');
  expect(parameters.input).toEqual(input);

  const cdp = await page.createCDPSession();
  const { targetInfo } = await withResourceCleanup(
    () => cdp.send('Target.getTargetInfo'),
    [() => cdp.detach()],
  );
  const root = process.cwd();
  const lease = await acquireToolchainLease(root, { mode: 'read' });
  const controller = new AbortController();
  let transport: GateTransport | undefined;
  let handle: WorkflowHandle | undefined;
  const unwatch = lease.onLost((error) => {
    controller.abort(error);
    transport?.close();
    void handle?.cancel('Checkout protection lost');
  });
  const { signal } = controller;
  return withResourceCleanup(async () => {
    const { manifestSha256 } = verifyBuildManifest(root, { target: 'node' });
    transport = new GateTransport(
      await SocketTransport.connect(page.browser().wsEndpoint(), signal),
    );
    handle = await startWorkflow({
      directory,
      input,
      loginBinding,
      transport,
      expectedFingerprint: scriptFingerprint,
      targetId: targetInfo.targetId,
      workerPath: resolve('.vite/node/runner-worker.js'),
      workerEnvironment: childEnvironment(),
      dependencyLockPath: resolve('pnpm-lock.yaml'),
      startupSignal: signal,
      maxDurationMs: 60000,
      beforeWorker: async (prepared) => {
        expect(prepared.inputSha256).toBe(parameters.inputSha256);
        expect(hashBytes(await readFile(prepared.entryPath))).toBe(sha256);
        signal.throwIfAborted();
      },
      hooks: {
        checkpoint: unsupported,
        emitData: unsupported,
        assertion: unsupported,
        progress: unsupported,
        requestHuman: unsupported,
        attachArtifact: unsupported,
      },
    });
    const result = await handle.done;
    signal.throwIfAborted();
    expect(result.parameters).toEqual(parameters);
    expect(result.fingerprintAfter.sha256).toBe(scriptFingerprint);
    expect(verifyBuildManifest(root, { target: 'node' }).manifestSha256).toBe(manifestSha256);
    return {
      manifestSha256,
      scriptFingerprint,
      parameters,
      status: result.status,
      error: result.error,
      runtimeNodeVersion: result.runtimeNodeVersion,
      output: result.output,
    };
  }, [() => transport?.close(), unwatch, () => lease.release()]);
}
