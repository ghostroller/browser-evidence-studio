import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { resolve } from 'node:path';
import { z } from 'zod';
import { withResourceCleanup } from './resource-cleanup.ts';

const project = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/);
// Health, capabilities and jobs are handled directly by the HTTP server. Only
// routed operations appear in the capabilities directory.
const endpoints = {
  bes_health: null,
  bes_capabilities: null,
  bes_task: 'POST taskAuthorizations',
  bes_state: 'GET state',
  bes_job: null,
  bes_job_cancel: null,
  bes_tutorial_latest: 'POST tutorialLatest',
  bes_tutorial_read: 'POST tutorialPage',
  bes_delivery_inspect: 'POST taskAuthorizations',
  bes_deliver_script: 'POST deliverScript',
  bes_pages: 'GET pages',
  bes_snapshot: 'GET snapshot',
  bes_action: 'POST action',
  bes_page_create: 'POST createPage',
  bes_debug_events: 'GET debugEvents',
  bes_debug_screenshot: 'GET debugScreenshot',
  bes_debug_stop: 'POST debugStop',
  bes_execute: 'POST startValidation',
  bes_execution_stop: 'POST stopRunner',
  bes_execution: 'POST execution',
  bes_execution_items: 'POST executionItems',
  bes_dataset_batches: 'POST datasetBatches',
  bes_dataset_records: 'POST datasetRecords',
  bes_assess_execution: 'POST assessExecution',
  bes_execution_reports: 'POST executionReports',
  bes_execution_report: 'POST executionReport',
  bes_execution_report_items: 'POST executionReportItems',
};
const specialGrants = ['tutorial-read', 'script-deliver'];
const requiredCapabilities = [
  ...specialGrants,
  'page-read',
  'page-act',
  'page-create',
  'execute',
  'results-read',
];
const stages = {
  arguments: '只接受可选的 --project 项目标识',
  environment: '请从可信宿主设置当前实例连接，检查普通任务时还需要该任务授权',
  handshake: '请检查 pnpm、仓库依赖和 start:mcp',
  discovery: '请核对服务端身份和版本，当前目录应完整列出 27 个工具，无重复或额外工具',
  health: '请核对 BES 进程、当前连接文件和实例身份',
  capabilities: '请核对 BES 版本和 HTTP 能力清单，确认当前工具所需的操作与授权类型均已声明',
  task: '请核对项目、有效期和剩余次数，普通任务不能使用教程或交付专项授权',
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
      const { tools, nextCursor } = await client.listTools();
      const names = new Set(tools.map((t) => t.name));
      const expected = Object.keys(endpoints);
      if (
        nextCursor !== undefined ||
        tools.length !== expected.length ||
        !expected.every((name) => names.has(name))
      )
        throw Error();
      stage = 'health';
      z.object({
        status: z.literal('ready'),
        schemaVersion: z.literal(1),
        instanceId: z.string().min(1),
        processId: z.int().positive(),
      }).parse(await toolResult(client, 'bes_health'));
      stage = 'capabilities';
      const directory = z
        .object({
          schemaVersion: z.literal(1),
          taskAuthorization: z.object({ capabilities: z.array(z.string()) }),
          operations: z.array(z.object({ method: z.string(), operation: z.string() })),
        })
        .parse(await toolResult(client, 'bes_capabilities'));
      const operations = new Set(directory.operations.map((op) => op.method + ' ' + op.operation));
      const capabilities = new Set(directory.taskAuthorization.capabilities);
      if (
        !Object.values(endpoints).every((op) => op === null || operations.has(op)) ||
        !requiredCapabilities.every((name) => capabilities.has(name))
      )
        throw Error();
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
        if (
          !(Date.parse(grant.expiresAt) > Date.now()) ||
          grant.capabilities.some((name) => specialGrants.includes(name) || !capabilities.has(name))
        )
          throw Error();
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
      ok: true as const,
      ...discovered,
      health: 'ready',
      capabilities: true,
      taskChecked: !!projectId,
    };
  } catch {
    return { ok: false as const, stage, hint: stages[stage] };
  }
}

if (import.meta.main) {
  const result = await checkMcp(process.argv.slice(2), process.env);
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
