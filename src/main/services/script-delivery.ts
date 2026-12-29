import { randomUUID } from 'node:crypto';
import { mkdir, open } from 'node:fs/promises';
import path from 'node:path';
import { atomicFile, hashBytes, safeFile } from '@/evidence/files';
import { parseHeader } from '@/runner/script-inputs';
import { ensure, now, StudioError } from '@/shared/errors';
import { latestDemonstration } from '@/shared/tutorial';
import { connectionFile } from '../api/server';
import { assertProfileProvider } from '../browser/runtime';
import type { AuthorizeTaskInput } from './client-types';
import type { Studio } from './studio';
import type { ScriptDelivery } from './workspace-management';

const limit = 1024 * 1024;
type Binding = Pick<ScriptDelivery, 'profileId' | 'configRevision' | 'runId'> & {
  expectedRevision: number;
  requiresLoginCheck: boolean;
};
const bindings = new WeakMap<Studio, Map<string, Binding>>();

function isCurrentBinding(studio: Studio, projectId: string, binding: Binding) {
  const project = studio.projects.find((p) => p.id === projectId);
  const profile = studio.profiles.find(
    (p) => p.projectId === projectId && p.id === binding.profileId,
  );
  return (
    project &&
    project.lifecycle !== 'archived' &&
    (project.revision ?? 0) === binding.expectedRevision &&
    (project.loginBinding !== undefined) === binding.requiresLoginCheck &&
    profile &&
    profile.lifecycle !== 'disabled' &&
    (profile.configRevision ?? 0) === binding.configRevision
  );
}

// Expose only the caller's issued scope, never its staging path or the mutable map entry.
export function deliveryBinding(studio: Studio, authorizationId: string) {
  const binding = bindings.get(studio)?.get(authorizationId);
  if (!binding) return;
  const grant = studio.tasks.get(authorizationId);
  // Registration bumps the project revision. Preserve the original scope for an
  // idempotent replay, but never stage a new submission against a stale grant.
  if (grant.remainingOperations > 0 && !isCurrentBinding(studio, grant.projectId, binding)) return;
  return { ...binding };
}

export function pendingDeliveries(studio: Studio) {
  const projects = new Set<string>();
  for (const [id, binding] of bindings.get(studio) ?? []) {
    const grant = studio.tasks.get(id);
    if (grant.status !== 'active' || grant.remainingOperations < 1) continue;
    if (isCurrentBinding(studio, grant.projectId, binding)) projects.add(grant.projectId);
  }
  return [...projects];
}

export async function authorizeDelivery(studio: Studio, body: AuthorizeTaskInput) {
  ensure(studio.connection?.file, '本机 Agent 连接不可用', 409);
  ensure(
    body.capabilities.length === 1 &&
      body.capabilities[0] === 'script-deliver' &&
      body.maxOperations === 1 &&
      body.durationMs === 600000,
    '请单独签发十分钟一次性交付授权',
    403,
  );
  const project = studio.projects.find((p) => p.id === body.projectId);
  const profile = studio.profiles.find(
    (p) => p.projectId === body.projectId && p.id === body.profileId,
  );
  ensure(
    project &&
      project.lifecycle !== 'archived' &&
      (project.revision ?? 0) === body.expectedRevision,
    '任务已变化，请重新核对',
    409,
  );
  ensure(
    profile &&
      profile.lifecycle !== 'disabled' &&
      (profile.configRevision ?? 0) === body.configRevision,
    '请核对本任务的登录环境',
    409,
  );
  assertProfileProvider(profile, studio.runtimeProvider);
  const login = project.loginBinding;
  ensure(
    !login ||
      (login.profileId === profile.id &&
        login.directory === project.scriptDirectory &&
        login.configRevision === body.configRevision),
    '请先核对原登录绑定',
    409,
  );
  if (body.tutorialRunId !== undefined) {
    const demo = latestDemonstration(studio.runs, project.id, true);
    ensure(
      demo?.status === 'sealed' && demo.id === body.tutorialRunId,
      '请核对当前任务的封存示范',
      409,
    );
  }
  const binding: Binding = {
    profileId: profile.id,
    configRevision: body.configRevision,
    expectedRevision: body.expectedRevision,
    requiresLoginCheck: login !== undefined,
    runId: body.tutorialRunId,
  };
  const grant = await studio.authorizeTask(body);
  try {
    const directory = path.join(studio.root, 'incoming-' + grant.authorizationId);
    await mkdir(directory, { mode: 0o700 });
    await connectionFile(
      studio.root,
      {
        schemaVersion: 1,
        instanceId: studio.instanceId,
        projectId: project.id,
        authorizationId: grant.authorizationId,
        expiresAt: grant.expiresAt,
        ...binding,
        file: path.join(directory, 'collect.mjs'),
      },
      'script-delivery.json',
    );
    const current = bindings.get(studio) ?? new Map<string, Binding>();
    current.set(grant.authorizationId, binding);
    bindings.set(studio, current);
    return grant;
  } catch (error) {
    studio.tasks.revoke(grant.authorizationId, 'Unable to prepare delivery');
    throw error;
  }
}

// The Agent never chooses a path via HTTP. A link, a file still being written,
// or bytes from a different handoff cannot become the registered script.
async function readScript(root: string, folder: string, sha256: string) {
  const file = await safeFile(root, folder + '/collect.mjs');
  const handle = await open(file, 'r');
  try {
    const info = await handle.stat();
    ensure(
      info.isFile() && info.nlink === 1 && info.size > 0 && info.size <= limit,
      '需要不超过 1 MiB 的普通脚本文件',
    );
    const data = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const bytes = data.subarray(0, offset);
    ensure(
      offset === info.size && hashBytes(bytes) === sha256,
      '脚本内容与 SHA-256 不符，请重新核对',
      409,
    );
    return bytes;
  } finally {
    await handle.close();
  }
}

export async function deliverySource(root: string, delivery: ScriptDelivery, directory: string) {
  ensure(
    /^[a-f0-9-]{36}$/.test(delivery.id) && directory === path.join(root, 'script-' + delivery.id),
    '交付版本与登记目录不一致',
    409,
  );
  return (await readScript(root, 'script-' + delivery.id, delivery.sha256)).toString('utf8');
}

export async function deliverScript(
  studio: Studio,
  body: Record<string, unknown>,
  external?: AbortSignal,
) {
  const { projectId, authorizationId, sha256, instanceId } = body;
  ensure(
    typeof projectId === 'string' &&
      typeof authorizationId === 'string' &&
      instanceId === studio.instanceId,
    '核对交付项目、授权和实例',
    403,
  );
  ensure(
    Object.keys(body).every((k) =>
      ['projectId', 'authorizationId', 'sha256', 'instanceId'].includes(k),
    ) &&
      typeof sha256 === 'string' &&
      /^[a-f0-9]{64}$/.test(sha256),
    '仅提交交付身份和脚本 SHA-256',
  );
  const binding = bindings.get(studio)?.get(authorizationId);
  ensure(binding, '请从桌面重新授权交付', 403);
  let receipt: ScriptDelivery | undefined;
  try {
    return await studio.tasks.run(
      authorizationId,
      'script-deliver',
      { projectId },
      (signal) =>
        studio.serialized(async () => {
          const check = () => {
            signal.throwIfAborted();
            ensure(studio.tasks.get(authorizationId).status === 'active', '交付授权已失效', 403);
          };
          check();
          const { profileId, configRevision, runId, expectedRevision } = binding;
          ensure(isCurrentBinding(studio, projectId, binding), '任务已变化，请重新授权', 409);
          let bytes: Buffer;
          try {
            bytes = await readScript(studio.root, 'incoming-' + authorizationId, sha256);
          } catch (error) {
            if (error instanceof StudioError) throw error;
            throw new StudioError(
              422,
              'DELIVERY_FILE',
              '无法读取授权位置的 collect.mjs，请检查文件和链接',
            );
          }
          let header;
          try {
            header = parseHeader(new TextDecoder('utf8', { fatal: true }).decode(bytes));
          } catch (error) {
            throw new StudioError(422, 'DELIVERY_HEADER', String(error));
          }
          ensure(header, '交付脚本需要 BES v1 参数头');
          const name = header.name ?? 'collect.mjs';
          ensure(name.length <= 200, '脚本名称最多 200 个字符');
          const id = randomUUID(),
            directory = path.join(studio.root, 'script-' + id);
          check();
          await mkdir(directory, { mode: 0o700 });
          await atomicFile(path.join(directory, 'collect.mjs'), bytes);
          const delivery = {
            id,
            profileId,
            configRevision,
            ...(runId ? { runId } : {}),
            name,
            sha256,
            deliveredAt: now(),
          };
          await deliverySource(studio.root, delivery, directory);
          await studio.management.registerDelivery(projectId, expectedRevision, delivery, {
            start(operation) {
              check();
              return operation();
            },
            beforeCommit: check,
          });
          receipt = delivery;
          return delivery;
        }, signal),
      external,
    );
  } catch (error) {
    // A cancellation after atomic publication cannot roll the registration back.
    if (receipt) return receipt;
    throw error;
  }
}
