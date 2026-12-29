import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { resolve } from 'node:path';
import { z } from 'zod';
import { withResourceCleanup } from './resource-cleanup.ts';

const project = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/);
const stages = {
  arguments: '只接受可选的 --project 项目标识',
  environment: '请从可信宿主设置当前实例连接，检查普通任务时还需要该任务授权',
  handshake: '请检查 pnpm、仓库依赖和 start:mcp',
  discovery: '请检查服务端身份、版本和工具目录',
  health: '请核对 BES 进程、当前连接文件和实例身份',
  capabilities: '请核对 BES 能力接口及版本',
  task: '请核对项目、授权类型、有效期和剩余操作次数',
  close: '关闭 MCP 客户端失败',
};

export async function withBesMcp<T>(
  connectionFile: string,
  authorizationId: string | undefined,
  action: (client: Client) => Promise<T>,
) {
  const client = new Client({ name: 'bes-check', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: 'pnpm',
    args: ['--silent', 'run', 'start:mcp'],
    cwd: resolve(import.meta.dirname, '..'),
    env: {
      ...(process.env.COREPACK_HOME ? { COREPACK_HOME: process.env.COREPACK_HOME } : {}),
      BES_CONNECTION_FILE: connectionFile,
      ...(authorizationId ? { BES_AUTHORIZATION_ID: authorizationId } : {}),
    },
    stderr: 'ignore',
  });
  return withResourceCleanup(async () => {
    await client.connect(transport);
    return action(client);
  }, [() => client.close(), () => transport.close()]);
}

export async function toolResult(client: Client, name: string, args: Record<string, unknown> = {}) {
  const reply = await client.callTool({ name, arguments: args });
  if (reply.isError || !reply.structuredContent) throw Error('BES tool failed: ' + name);
  return z.record(z.string(), z.unknown()).parse(reply.structuredContent);
}

// Never relay server text, SDK errors, arguments, project data or credentials to the terminal.
export async function checkMcp(args: string[], env: NodeJS.ProcessEnv) {
  let stage: keyof typeof stages = 'arguments';
  try {
    const projectId = args.length
      ? z.tuple([z.literal('--project'), project]).parse(args)[1]
      : undefined;
    stage = 'environment';
    const file = env.BES_CONNECTION_FILE;
    const grant = projectId ? env.BES_AUTHORIZATION_ID : undefined;
    if (!file || (projectId && !grant)) throw Error();
    stage = 'handshake';
    const discovered = await withBesMcp(file, grant, async (client) => {
      stage = 'discovery';
      if (
        client.getServerVersion()?.name !== 'browser-evidence-studio' ||
        !client.getServerCapabilities()?.tools
      )
        throw Error();
      const { tools } = await client.listTools();
      const names = new Set(tools.map((t) => t.name));
      if (!['bes_health', 'bes_capabilities', 'bes_task', 'bes_state'].every((n) => names.has(n)))
        throw Error();
      stage = 'health';
      z.object({
        status: z.literal('ready'),
        schemaVersion: z.literal(1),
        instanceId: z.string().min(1),
        processId: z.int().positive(),
      }).parse(await toolResult(client, 'bes_health'));
      stage = 'capabilities';
      z.object({
        schemaVersion: z.literal(1),
        operations: z.array(z.object({ method: z.string(), operation: z.string() })).nonempty(),
      }).parse(await toolResult(client, 'bes_capabilities'));
      if (projectId) {
        stage = 'task';
        const grant = z
          .object({
            status: z.literal('active'),
            projectId: z.literal(projectId),
            remainingOperations: z.int().positive(),
            expiresAt: z.string(),
            capabilities: z.array(z.string()).nonempty(),
          })
          .parse(await toolResult(client, 'bes_task', { projectId }));
        if (!(Date.parse(grant.expiresAt) > Date.now())) throw Error();
      }
      stage = 'close';
      return {
        tools: tools.length,
        tutorialTools: names.has('bes_tutorial_latest') && names.has('bes_tutorial_read'),
        deliveryTools: ['bes_delivery_inspect', 'bes_deliver_script', 'bes_job'].every((name) =>
          names.has(name),
        ),
      };
    });
    return {
      ok: true,
      ...discovered,
      health: 'ready',
      capabilities: true,
      taskChecked: !!projectId,
    };
  } catch {
    return { ok: false, stage, hint: stages[stage] };
  }
}

if (import.meta.main) {
  const result = await checkMcp(process.argv.slice(2), process.env);
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
