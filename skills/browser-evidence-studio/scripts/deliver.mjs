import { createHash } from 'node:crypto';
import { lstat, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';

class DeliveryError extends Error {}
function check(ok, message = '交付身份或授权不匹配，请重新核对桌面任务。') {
  if (!ok) throw new DeliveryError(message);
}
const hash = (data) => createHash('sha256').update(data).digest('hex');
const key = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
async function bytes(file, limit) {
  const info = await lstat(file);
  check(
    info.isFile() && info.nlink === 1 && info.size > 0 && info.size <= limit,
    '需要大小合规且无链接的普通文件。',
  );
  const data = await readFile(file);
  check(data.length === info.size);
  return data;
}
async function metadata(file) {
  return JSON.parse((await bytes(file, 16384)).toString('utf8'));
}
async function deliver() {
  const arg = { type: 'string' };
  const { values: v } = parseArgs({
    options: {
      connection: arg,
      project: arg,
      profile: arg,
      run: arg,
      script: arg,
      authorization: arg,
      inspect: { type: 'boolean' },
    },
  });
  check(
    v.connection &&
      path.isAbsolute(v.connection) &&
      path.basename(v.connection) === 'agent-connection.json',
    '请指定可信的 --connection 绝对路径。',
  );
  const dir = path.dirname(v.connection);
  const { instanceId, address, token } = await metadata(v.connection);
  check(
    key(instanceId) && /^http:\/\/127\.0\.0\.1:\d+$/.test(address) && /^[\w-]{43}$/.test(token),
  );
  const grant = await metadata(path.join(dir, 'script-delivery.json'));
  const {
    authorizationId,
    projectId,
    profileId,
    runId,
    file,
    expiresAt,
    configRevision,
    expectedRevision,
    requiresLoginCheck,
  } = grant;
  check(
    grant.schemaVersion === 1 &&
      grant.instanceId === instanceId &&
      [authorizationId, projectId, profileId].every(key) &&
      (runId === undefined || key(runId)) &&
      typeof requiresLoginCheck === 'boolean' &&
      [configRevision, expectedRevision].every((n) => Number.isSafeInteger(n) && n >= 0) &&
      Date.parse(expiresAt) > Date.now(),
  );
  const folder = path.join(path.dirname(dir), 'incoming-' + authorizationId);
  check(file === path.join(folder, 'collect.mjs') && (await lstat(folder)).isDirectory());
  const request = async (route, body, mutation = false) => {
    const response = await fetch(address + route, {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: 'Bearer ' + token,
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(mutation ? { 'idempotency-key': authorizationId } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    check(
      response.status === (mutation ? 202 : 200),
      '交付请求未完成，HTTP ' + response.status + '。请核对实例与授权。',
    );
    return response.json();
  };
  check((await request('/v1/health')).instanceId === instanceId);
  const task = await request('/v1/projects/' + projectId + '/query/taskAuthorizations', {
    authorizationId,
  });
  const issued = task.items?.[0];
  const scope = issued?.deliveryBinding;
  check(
    task.instanceId === instanceId &&
      issued?.authorizationId === authorizationId &&
      issued.projectId === projectId &&
      issued.expiresAt === expiresAt &&
      scope?.profileId === profileId &&
      scope.runId === runId &&
      scope.configRevision === configRevision &&
      scope.expectedRevision === expectedRevision &&
      scope.requiresLoginCheck === requiresLoginCheck,
  );
  if (v.inspect) {
    check(!v.script);
    return {
      instanceId,
      authorizationId,
      projectId,
      profileId,
      runId,
      configRevision,
      expectedRevision,
      requiresLoginCheck,
      expiresAt,
    };
  }
  check(
    v.project === projectId &&
      v.profile === profileId &&
      v.authorization === authorizationId &&
      v.run === runId,
  );
  check(
    v.script && path.isAbsolute(v.script) && path.basename(v.script) === 'collect.mjs',
    '请指定准备交付的 --script collect.mjs 绝对路径。',
  );
  const data = await bytes(v.script, 1024 * 1024);
  const sha256 = hash(data);
  try {
    await writeFile(file, data, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    check(
      hash(await bytes(file, 1024 * 1024)) === sha256,
      '此轮已投递其他内容，不能覆盖。修改后需要新授权。',
    );
  }
  const { jobId } = await request(
    '/v1/projects/' + projectId + '/operations/deliverScript',
    {
      instanceId,
      authorizationId,
      sha256,
    },
    true,
  );
  check(key(jobId));
  const until = Math.min(Date.parse(expiresAt), Date.now() + 60000);
  while (Date.now() < until) {
    const job = await request('/v1/jobs/' + jobId + '?authorizationId=' + authorizationId);
    check(job.id === jobId && job.operation === 'deliverScript');
    if (job.status === 'succeeded') {
      const result = job.result;
      check(
        result?.sha256 === sha256 &&
          result.profileId === profileId &&
          result.configRevision === configRevision &&
          result.runId === runId &&
          key(result.id),
      );
      return { status: 'succeeded', projectId, profileId, runId, id: result.id, sha256 };
    }
    check(
      job.status === 'queued' || job.status === 'running',
      '交付失败或已取消。请在桌面核对当前版本并重新授权。',
    );
    await wait(180);
  }
  throw new DeliveryError('未确认交付。请核对桌面，在授权有效期内用同一文件和原参数重试。');
}
try {
  console.log(JSON.stringify(await deliver()));
} catch (error) {
  console.error(
    error instanceof DeliveryError ? error.message : '未确认交付。请核对连接、交付授权和本地文件。',
  );
  process.exitCode = 1;
}
