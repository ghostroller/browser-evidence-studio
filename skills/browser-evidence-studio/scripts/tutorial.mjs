import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, open, link, unlink, lstat } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

class ExportFailure extends Error {}
function check(ok, message = '教程身份、分页或完整性校验失败') {
  if (!ok) throw new ExportFailure(message);
}
async function metadata(file) {
  const info = await lstat(file);
  check(info.isFile() && info.size < 16384);
  return JSON.parse(await readFile(file, 'utf8'));
}
async function save(file, bytes) {
  const tmp = path.join(path.dirname(file), '.bes-' + randomUUID() + '.tmp');
  const handle = await open(tmp, 'wx', 0o600);
  try {
    try {
      if (process.platform === 'win32') {
        const sid = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'ignore'],
        })
          .toString()
          .match(/S-1-\d+(?:-\d+)+/)?.[0];
        check(sid, '无法确认文件权限');
        execFileSync('icacls.exe', [tmp, '/inheritance:r', '/grant:r', '*' + sid + ':(F)'], {
          windowsHide: true,
          stdio: 'ignore',
        });
      }
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await link(tmp, file);
  } finally {
    await unlink(tmp);
  }
}
async function main() {
  const { values } = parseArgs({
    options: {
      connection: { type: 'string' },
      output: { type: 'string' },
      projects: { type: 'boolean' },
      inspect: { type: 'boolean' },
      project: { type: 'string' },
      run: { type: 'string' },
    },
  });
  const file =
    values.connection ||
    (process.env.BES_DATA &&
      path.join(process.env.BES_DATA, 'connection', 'agent-connection.json'));
  check(
    file &&
      path.isAbsolute(file) &&
      path.basename(file) === 'agent-connection.json' &&
      [values.output, values.inspect, values.projects].filter(Boolean).length === 1,
    '指定绝对路径 --connection，并选择 --inspect 或 --output 新文件',
  );
  const { address, token, instanceId } = await metadata(file);
  check(
    /^http:\/\/127\.0\.0\.1:\d+$/.test(address) &&
      /^[A-Za-z0-9_-]{43}$/.test(token) &&
      typeof instanceId === 'string',
  );
  const health = await request();
  async function local(action) {
    const res = await fetch(address + '/v1/local-agent', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ instanceId, action, projectId: values.project, runId: values.run }),
    });
    check(res.ok, 'Local test request failed: ' + res.status);
    const data = await res.json();
    check(data.instanceId === instanceId);
    return data.result;
  }
  if (values.projects) {
    check(health.localAgentTest, 'Local test instance required');
    console.log(JSON.stringify(await local('projects')));
    return;
  }
  if (health.localAgentTest) check(values.project, 'Specify --project after --projects');
  const access = health.localAgentTest
    ? await local('tutorial')
    : await metadata(path.join(path.dirname(file), 'tutorial-access.json')).catch(() => null);
  check(
    access?.instanceId === instanceId && Date.parse(access.expiresAt) > Date.now(),
    '请在当前项目的任务授权中授权读取最近一次已封存示范',
  );
  const { projectId, runId, sealedAt, authorizationId } = access;
  check(
    [projectId, runId, authorizationId].every(
      (x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(x),
    ),
  );
  check(
    (!values.project || projectId === values.project) && (!values.run || runId === values.run),
    '不匹配指定的项目或示范',
  );
  async function request(method, params) {
    const res = await fetch(
      address + (method ? '/v1/projects/' + projectId + '/query/' + method : '/v1/health'),
      {
        method: method ? 'POST' : 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(120000),
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: method ? JSON.stringify({ authorizationId, ...params }) : undefined,
      },
    );
    check(
      res.ok,
      res.status === 403 ? '授权已撤销、已过期或范围不匹配' : '教程读取失败，请核对版本及授权',
    );
    const value = await res.json();
    check(
      value.instanceId === instanceId &&
        (!method ||
          (value.projectId === projectId && value.runId === runId && value.sealedAt === sealedAt)),
    );
    return value;
  }

  const binding = await request('tutorialLatest');
  check(binding.createdAt === access.createdAt);
  if (values.inspect) {
    console.log('已确认本次授权绑定的已封存示范');
    return;
  }
  const chunks = [];
  let offset = 0,
    snapshotId,
    digest,
    total;
  do {
    const page = await request('tutorialPage', { instanceId, runId, sealedAt, snapshotId, offset });
    if (!offset) {
      snapshotId = page.snapshotId;
      digest = page.sha256;
      total = page.totalBytes;
    }
    check(
      typeof snapshotId === 'string' &&
        page.snapshotId === snapshotId &&
        page.sha256 === digest &&
        page.offset === offset &&
        Number.isSafeInteger(total) &&
        total === page.totalBytes &&
        total <= 32 * 1024 * 1024,
    );
    const data = Buffer.from(page.data, 'base64');
    check(data.length && data.toString('base64') === page.data && data.length <= 22528);
    offset += data.length;
    check(offset <= total && page.nextOffset === (offset === total ? null : offset));
    chunks.push(data);
  } while (offset < total);
  const bytes = Buffer.concat(chunks);
  check(createHash('sha256').update(bytes).digest('hex') === digest);
  const tutorial = JSON.parse(bytes.toString('utf8'));
  check(
    tutorial.schema === 'bes-tutorial/1' &&
      tutorial.status === 'sealed' &&
      tutorial.runId === runId,
  );
  await save(path.resolve(values.output), bytes);
  console.log(
    '教程已校验并保存。分页数 ' + chunks.length + '，不可读讲解段数 ' + tutorial.unavailableClips,
  );
}
main().catch((e) => {
  console.error(
    e instanceof ExportFailure
      ? e.message
      : e.code === 'EEXIST'
        ? '目标文件已存在，未覆盖'
        : '无法完成导出，请检查本机连接、授权及输出目录',
  );
  process.exitCode = 1;
});
