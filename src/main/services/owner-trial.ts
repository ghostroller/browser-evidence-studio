import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fingerprintWorkflow } from '@/runner/fingerprint';
import { ensure } from '@/shared/errors';
import type { Studio } from './studio';

export function fileDigest(files: { path: string; sha256: string }[]) {
  return createHash('sha256')
    .update(JSON.stringify(files.map((f) => [f.path, f.sha256])))
    .digest('hex');
}

// Process-local owner instruction. Never registered as an IPC or HTTP operation.
export async function ownerTrial(studio: Studio, env: NodeJS.ProcessEnv, packaged: boolean) {
  const {
    BES_TRIAL_DIR: directory,
    BES_TRIAL_ROOT: root,
    BES_TRIAL_RUN: runId,
    BES_TRIAL_HASH: hash,
    BES_TRIAL_URL: startUrl,
  } = env;
  if (!directory || packaged) return;
  ensure(
    root === env.BES_DATA &&
      root === studio.root &&
      path.isAbsolute(root) &&
      path.isAbsolute(directory) &&
      startUrl &&
      hash &&
      runId,
    'Missing local trial scope',
  );
  const url = new URL(startUrl);
  ensure(
    url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash,
    'Invalid start',
  );
  const run = studio.runs.find(
    (r) => r.id === runId && r.kind === 'demonstrate' && r.status === 'sealed',
  );
  const projectId = run?.projectId,
    profileId = run?.profileId;
  ensure(
    projectId &&
      profileId &&
      studio.projects.some((p) => p.id === projectId && p.lifecycle !== 'archived') &&
      studio.profiles.some(
        (p) => p.id === profileId && p.projectId === projectId && p.lifecycle !== 'disabled',
      ),
    'Inactive trial scope',
  );
  const fp = await fingerprintWorkflow(directory);
  ensure(fileDigest(fp.files) === hash, 'Trial files changed');
  await writeFile(path.join(directory, '.claimed'), '1', { flag: 'wx' });
  ensure(!studio.active && !studio.browserSessionId, 'Trial needs an idle host');
  const attempt = await studio.validate(
    { projectId, profileId, startUrl, executionMode: 'from-start-validation', input: {} },
    { localTrial: { directory, hash, directPopups: env.BES_TRIAL_DIRECT_POPUPS === '1' } },
  );
  await studio.finishOwnerTrial(attempt.runId);
}
