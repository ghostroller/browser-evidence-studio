import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

export const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/);
export const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const object = z.record(z.string(), z.unknown());
export type Data = Record<string, unknown>;
const connection = z.object({
  schemaVersion: z.literal(1),
  instanceId: id,
  processId: z.int().positive(),
  address: z
    .string()
    .regex(/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/)
    .refine((v) => Number(v.split(':')[2]) <= 65535),
  token: z.string().regex(/^[a-zA-Z0-9_-]{43}$/),
});
const health = z.object({
  schemaVersion: z.literal(1),
  instanceId: id,
  processId: z.int().positive(),
  transport: z.literal('loopback-http'),
  status: z.literal('ready'),
  localAgentTest: z.boolean().optional(),
});
const failure = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

export class BesError extends Error {
  readonly code: string;
  readonly status?: number;
  constructor(code: string, message: string, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function check(
  condition: unknown,
  code = 'INVALID_RESPONSE',
  message = 'BES returned invalid or inconsistent data.',
): asserts condition {
  if (!condition) throw new BesError(code, message);
}

export async function readConfig<T>(file: string, schema: z.ZodType<T>): Promise<T> {
  try {
    const info = await lstat(file);
    if (!info.isFile() || info.size > 65536 || info.nlink !== 1) throw Error();
    return schema.parse(JSON.parse(await readFile(file, 'utf8')));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      throw new BesError(
        'CONFIG_MISSING',
        'Check the current BES connection and the required desktop grant.',
      );
    throw new BesError('CONFIG_INVALID', 'Expected a trusted BES connection or grant file.');
  }
}

export type BesOptions = { connectionFile?: string; authorizationId?: string };

// Only domain methods are public. No tool controls the host, request path, headers or credentials.
export abstract class LocalTransport {
  readonly #options: BesOptions;
  #pinned?: z.infer<typeof connection>;
  readonly #secrets = new Set<string>();
  constructor(options: BesOptions) {
    this.#options = { ...options };
    if (options.authorizationId && z.uuid().safeParse(options.authorizationId).success)
      this.#secrets.add(options.authorizationId);
  }
  protected get directory() {
    return path.dirname(this.#options.connectionFile!);
  }
  protected get instanceId() {
    return this.#pinned!.instanceId;
  }
  protected get taskId() {
    const value = this.#options.authorizationId;
    check(
      value && z.uuid().safeParse(value).success,
      'TASK_REQUIRED',
      'Configure a desktop task authorization in the MCP host.',
    );
    return value;
  }
  protected remember(secret: string) {
    this.#secrets.add(secret);
  }
  // Do not send even echoed credentials (including those embedded in an error) to the model.
  safeText(value: unknown) {
    let data = JSON.stringify(value);
    for (const secret of this.#secrets) data = data.replaceAll(secret, '[BES credential]');
    return data;
  }

  async health(signal?: AbortSignal) {
    const file = this.#options.connectionFile;
    check(
      file &&
        path.isAbsolute(file) &&
        path.basename(file) === 'agent-connection.json' &&
        !/^[\\/]{2}/.test(file),
      'CONNECTION_REQUIRED',
      'Set BES_CONNECTION_FILE to the absolute local agent-connection.json path.',
    );
    const next = await readConfig(file, connection);
    const previous = this.#pinned;
    check(
      !previous || JSON.stringify(previous) === JSON.stringify(next),
      'INSTANCE_CHANGED',
      'BES connection changed. Check the instance and restart MCP.',
    );
    this.#pinned = next;
    this.remember(next.token);
    const current = health.parse(await this.request('/health', {}, signal));
    check(
      current.instanceId === next.instanceId && current.processId === next.processId,
      'INSTANCE_MISMATCH',
      'BES health does not match the connection file.',
    );
    return current;
  }

  protected async request(
    route: string,
    options: { body?: Data; query?: Data; key?: string; png?: boolean },
    signal?: AbortSignal,
  ): Promise<unknown> {
    const api = this.#pinned;
    check(api, 'CONNECTION_REQUIRED', 'Check BES health first.');
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(options.query ?? {}))
      if (value !== undefined) query.set(key, String(value));
    const body = options.body && JSON.stringify(options.body);
    if (body && Buffer.byteLength(body) > 65536)
      throw new BesError('BODY_TOO_LARGE', 'BES accepts at most 64 KiB per HTTP request.', 413);
    const timeout = AbortSignal.timeout(30000);
    try {
      const response = await fetch(api.address + '/v1' + route + (query.size ? '?' + query : ''), {
        method: body ? 'POST' : 'GET',
        body,
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: {
          Authorization: 'Bearer ' + api.token,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(options.key ? { 'Idempotency-Key': options.key } : {}),
        },
      });
      const png = options.png && response.ok;
      const size = Number(response.headers.get('content-length'));
      if (
        !Number.isSafeInteger(size) ||
        size < 1 ||
        size > (png ? 8 * 1024 * 1024 : 32768) ||
        response.headers.has('content-encoding')
      ) {
        await response.body?.cancel();
        throw new BesError('INVALID_RESPONSE', 'Invalid BES response size.');
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      check(bytes.length === size);
      if (png) {
        check(
          response.headers.get('content-type') === 'image/png' &&
            bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
        );
        return bytes;
      }
      check(response.headers.get('content-type')?.startsWith('application/json'));
      const data: unknown = JSON.parse(bytes.toString('utf8'));
      if (!response.ok) {
        const { error } = failure.parse(data);
        throw new BesError(error.code, error.message, response.status);
      }
      check(response.status === (options.key || route.endsWith('/cancel') ? 202 : 200));
      return data;
    } catch (error) {
      if (error instanceof BesError) throw error;
      if (signal?.aborted)
        throw new BesError(
          'CANCELLED',
          'MCP request cancelled. Check any submitted job separately.',
        );
      if (timeout.aborted)
        throw new BesError(
          'TIMEOUT',
          'BES timed out. The outcome of a submitted operation may be unknown.',
        );
      if (error instanceof SyntaxError || error instanceof z.ZodError)
        throw new BesError('INVALID_RESPONSE', 'Invalid BES response.');
      throw new BesError('UNAVAILABLE', 'Cannot reach the configured local BES instance.');
    }
  }
}
