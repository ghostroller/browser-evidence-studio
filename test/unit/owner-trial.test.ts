import { expect, test, vi } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fingerprintWorkflow } from '@/runner/fingerprint';
import { fileDigest, ownerTrial } from '@/main/services/owner-trial';
import type { Studio } from '@/main/services/studio';
test('owner trial requires an idle host, sealed identity, reviewed code and a fresh directory', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'owner-trial-'));
  try {
    const file = path.join(root, 'collect.mjs');
    await writeFile(file, 'export async function collect(){}');
    const hash = fileDigest((await fingerprintWorkflow(root)).files);
    const env = {
      BES_DATA: root,
      BES_TRIAL_ROOT: root,
      BES_TRIAL_DIR: root,
      BES_TRIAL_RUN: 'demo',
      BES_TRIAL_URL: 'https://example.invalid/',
      BES_TRIAL_HASH: hash,
    };
    const validate = vi.fn().mockResolvedValue({ runId: 'trial' }),
      finishOwnerTrial = vi.fn();
    const studio = {
      root,
      projects: [{ id: 'p' }],
      profiles: [{ id: 'a', projectId: 'p' }],
      runs: [{ id: 'demo', projectId: 'p', profileId: 'a', kind: 'demonstrate', status: 'sealed' }],
      validate,
      finishOwnerTrial,
    } as unknown as Studio;
    await ownerTrial(studio, env, true);
    for (const changes of [
      { BES_TRIAL_ROOT: 'other' },
      { BES_TRIAL_RUN: 'other' },
      { BES_TRIAL_HASH: 'other' },
      { BES_TRIAL_URL: 'http://example.invalid/' },
    ])
      await expect(ownerTrial(studio, { ...env, ...changes }, false)).rejects.toThrow();
    expect(validate).not.toHaveBeenCalled();
    await ownerTrial(studio, env, false);
    expect(validate).toHaveBeenCalledWith(
      {
        projectId: 'p',
        profileId: 'a',
        executionMode: 'from-start-validation',
        startUrl: env.BES_TRIAL_URL,
        input: {},
      },
      { localTrial: { directory: root, hash, directPopups: false } },
    );
    expect(finishOwnerTrial).toHaveBeenCalledWith('trial');
    await expect(ownerTrial(studio, env, false)).rejects.toThrow();
    expect(validate).toHaveBeenCalledTimes(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('only a direct child of the active target in the same browser context qualifies', async () => {
  const { directChild } = await import('@/runner/puppeteer');
  type Target = import('puppeteer-core').Target;
  const context = {},
    parent = { browserContext: () => context } as unknown as Target;
  const child = {
    type: () => 'page',
    opener: () => parent,
    browserContext: () => context,
  } as unknown as Target;
  expect(directChild(child)).toBe(false);
  expect(directChild(child, parent)).toBe(true);
  expect(directChild({ ...child, opener: () => child } as unknown as Target, parent)).toBe(false);
  expect(directChild({ ...child, browserContext: () => ({}) } as unknown as Target, parent)).toBe(
    false,
  );
});
