import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fingerprintInput, fingerprintWorkflow, loadWorkflow } from '@/runner/fingerprint';
import { dailySummary } from '@/runner/result-archive';
import { readHeader } from '@/runner/script-inputs';
import { ensure, now } from '@/shared/errors';
import type { ValidationRecord } from './validation-lifecycle';
import type { Project, ScriptDelivery, WorkspaceManagementHost } from './workspace-management';
import { deliverySource } from './script-delivery';

export interface PreviousScript {
  id: string;
  directory: string;
  name: string;
  filesHash: string;
  retainedAt: string;
  delivery?: ScriptDelivery;
  completedValidationId?: string;
}

function validDelivery(root: string, delivery: unknown, directory: unknown) {
  if (!delivery || typeof delivery !== 'object') return false;
  const d = delivery as Partial<ScriptDelivery>;
  return (
    typeof d.id === 'string' &&
    /^[a-f0-9-]{36}$/.test(d.id) &&
    directory === path.join(root, 'script-' + d.id) &&
    typeof d.profileId === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(d.profileId) &&
    typeof d.configRevision === 'number' &&
    Number.isSafeInteger(d.configRevision) &&
    d.configRevision >= 0 &&
    typeof d.name === 'string' &&
    d.name.length > 0 &&
    d.name.length <= 200 &&
    typeof d.sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(d.sha256) &&
    typeof d.deliveredAt === 'string' &&
    Number.isFinite(Date.parse(d.deliveredAt)) &&
    (d.runId === undefined || typeof d.runId === 'string')
  );
}

export function checkScriptMetadata(root: string, project: Project) {
  if (project.delivery !== undefined)
    ensure(
      validDelivery(root, project.delivery, project.scriptDirectory),
      '脚本交付记录损坏，已保留原文',
      500,
    );
  const previous = project.previousScript;
  if (previous !== undefined)
    ensure(
      previous &&
        typeof previous.id === 'string' &&
        /^[a-f0-9-]{36}$/.test(previous.id) &&
        typeof previous.directory === 'string' &&
        path.isAbsolute(previous.directory) &&
        typeof previous.name === 'string' &&
        typeof previous.filesHash === 'string' &&
        /^[a-f0-9]{64}$/.test(previous.filesHash) &&
        typeof previous.retainedAt === 'string' &&
        Number.isFinite(Date.parse(previous.retainedAt)) &&
        (previous.completedValidationId === undefined ||
          typeof previous.completedValidationId === 'string') &&
        (previous.delivery === undefined ||
          validDelivery(root, previous.delivery, previous.directory)),
      '脚本恢复记录损坏，已保留原文',
      500,
    );
  ensure(
    project.retentionNotice === undefined || typeof project.retentionNotice === 'string',
    '脚本恢复提示损坏，已保留原文',
    500,
  );
}

export function scriptUsage(
  records: ValidationRecord[],
  projectId: string,
  directory: string,
  filesHash: string,
) {
  const attempts = records.filter(
    (r) =>
      r.projectId === projectId &&
      r.directory === directory &&
      r.executionMode !== 'current-page-test',
  );
  const completed = attempts
    .filter((r) => {
      const result = r.result;
      if (
        !result ||
        r.recovery?.state !== 'verified' ||
        r.status !== 'completed' ||
        result.status !== 'completed' ||
        result.validation.overall === 'fail' ||
        !result.fingerprintBefore?.files ||
        result.fingerprintBefore.sha256 !== result.fingerprintAfter?.sha256 ||
        fingerprintInput(result.fingerprintBefore.files) !== filesHash
      )
        return false;
      const daily = dailySummary(result.output, r.id, projectId);
      const archived =
        result.output &&
        typeof result.output === 'object' &&
        'kind' in result.output &&
        result.output.kind === 'bes.archive.v1';
      return (
        !archived ||
        (daily?.status === 'completed' &&
          daily.version === result.fingerprintBefore.sha256 &&
          daily.inputHash === result.inputSha256)
      );
    })
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  return { attempted: attempts.length > 0, completedValidationId: completed?.id };
}

async function inspect(root: string, directory: string, delivery?: ScriptDelivery) {
  ensure(path.isAbsolute(directory), '原脚本目录无效', 409);
  if (delivery) await deliverySource(root, delivery, directory);
  const loaded = await loadWorkflow(directory);
  const before = await fingerprintWorkflow(directory);
  const header = await readHeader(loaded.entryPath, loaded.manifest.inputSchema);
  if (delivery)
    ensure(
      loaded.standalone === 'collect.mjs' && before.files[0]?.sha256 === delivery.sha256 && header,
      '交付版本与原件不符',
      409,
    );
  ensure((await fingerprintWorkflow(directory)).sha256 === before.sha256, '脚本正在变化', 409);
  return {
    name: header?.name ?? loaded.standalone ?? loaded.manifest.workflowId,
    filesHash: fingerprintInput(before.files),
  };
}

// Keep one pointer to a separate, already registered version. Never rewrite a
// prior directory and never promote a failed update over a working version.
export async function retainPrevious(host: WorkspaceManagementHost, project: Project) {
  const directory = project.scriptDirectory;
  if (!directory) return;
  let snapshot;
  try {
    snapshot = await inspect(host.root, directory, project.delivery);
  } catch {
    project.retentionNotice = '旧脚本缺失、损坏或正在变化，未将它设为恢复版本。';
    return;
  }
  const usage = host.scriptUsage?.(project.id, directory, snapshot.filesHash);
  if (
    !usage?.completedValidationId &&
    (usage?.attempted || project.previousScript?.completedValidationId)
  ) {
    project.retentionNotice = '旧脚本没有可核对的成功运行，未将它设为恢复版本。';
    return;
  }
  project.previousScript = {
    id: randomUUID(),
    directory,
    ...snapshot,
    delivery: project.delivery,
    retainedAt: now(),
    completedValidationId: usage?.completedValidationId,
  };
  delete project.retentionNotice;
}

export async function verifyPrevious(host: WorkspaceManagementHost, project: Project, id: string) {
  const previous = project.previousScript;
  ensure(
    previous && previous.id === id && previous.directory !== project.scriptDirectory,
    '待恢复的版本已变化，请刷新后重新核对',
    409,
  );
  let snapshot;
  try {
    snapshot = await inspect(host.root, previous.directory, previous.delivery);
  } catch {
    throw new Error('无法核对旧脚本，请检查文件是否缺失或损坏。当前脚本未变更。');
  }
  ensure(
    snapshot.filesHash === previous.filesHash,
    '旧脚本内容已改变，不能恢复。当前脚本未变更。',
    409,
  );
  return previous;
}
