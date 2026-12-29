import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { expect } from 'vitest';
import { z } from 'zod';
import { object, type Data } from '@/agent/transport';
import { withResourceCleanup } from '../../scripts/resource-cleanup';

type Close = () => void | Promise<void>;
export function withFixture(work: (onClose: (close: Close) => void) => Promise<void>) {
  const stops: Close[] = [];
  return withResourceCleanup(
    () =>
      work((close) => {
        stops.unshift(close);
      }),
    stops,
  );
}

export async function connect(file: string, authorizationId?: string, modern = false) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['scripts/start-mcp.ts'],
    env: {
      BES_CONNECTION_FILE: file,
      ...(authorizationId ? { BES_AUTHORIZATION_ID: authorizationId } : {}),
    },
    stderr: 'pipe',
  });
  let stderr = '';
  transport.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
  });
  const client = new Client(
    { name: 'bes-synthetic', version: '1.0.0' },
    { versionNegotiation: { mode: modern ? { pin: '2026-07-28' } : 'legacy' } },
  );
  try {
    await client.connect(transport);
    expect(client.getServerVersion()?.name).toBe('browser-evidence-studio');
    expect(client.getServerCapabilities()?.tools).toBeDefined();
  } catch (error) {
    return await withResourceCleanup(async (): Promise<never> => {
      throw error;
    }, [() => client.close()]);
  }
  const call = (name: string, args: Record<string, unknown> = {}) =>
    client.callTool({ name: 'bes_' + name, arguments: args });
  async function read(name: string, args: Data = {}) {
    const result = await call(name, args);
    expect(result.isError, JSON.stringify(result.content).slice(0, 400)).not.toBe(true);
    return object.parse(result.structuredContent);
  }
  async function finish(accepted: Data, status = 'succeeded') {
    const jobId = z.uuid().parse(accepted.jobId);
    let job: Data = {};
    await expect
      .poll(async () => {
        job = await read('job', { jobId });
        return job;
      })
      .toMatchObject({ status });
    return job;
  }
  return {
    read,
    finish,
    client,
    call,
    async close() {
      await client.close();
      expect(stderr).toBe('');
    },
  };
}
