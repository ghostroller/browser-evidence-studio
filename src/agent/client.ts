import { z } from 'zod';
import { LocalTransport, check, id } from './transport.ts';

const page = z.object({ pageId: id, targetId: id });
const grant = z.object({
  authorizationId: z.uuid(),
  projectId: id,
  sessionId: id.optional(),
  profileId: id.optional(),
  origins: z.array(z.string()),
  pages: z.array(page),
  capabilities: z.array(z.string()).nonempty(),
  issuedAt: z.string(),
  expiresAt: z.string(),
  status: z.literal('active'),
  maxOperations: z.int(),
  remainingOperations: z.int(),
  issuer: z.enum(['human', 'local-test']),
});
const capabilities = z.object({
  schemaVersion: z.literal(1),
  asyncMutations: z.boolean(),
  bodyLimitBytes: z.int(),
  taskAuthorization: z.object({ issuer: z.string(), capabilities: z.array(z.string()) }),
  operations: z.array(z.object({ method: z.string(), operation: z.string() })),
  unsupported: z.array(z.string()),
});
const session = z.object({
  projectId: id,
  profileId: id,
  sessionId: id,
  leaseEpoch: z.int(),
  controller: z.string(),
  recordingId: id.nullish(),
  selectedPageId: id.nullish(),
  locked: z.boolean(),
  pages: z.array(
    page.extend({
      generation: z.int(),
      openerPageId: id.nullish(),
      origin: z.string().optional(),
    }),
  ),
});
const state = z.object({
  instanceId: id,
  projects: z.array(z.object({ id, name: z.string() })),
  active: z.object({ id, execution: z.string(), capture: z.string() }).nullable(),
  session: session.nullable(),
  validations: z.array(z.object({ id, runId: id, status: z.string(), executionId: id.nullish() })),
  validationsTruncated: z.boolean().optional(),
});

/** Internal BES client. Scope one instance to one trusted connection and ordinary task. */
export class BesClient extends LocalTransport {
  async capabilities(signal?: AbortSignal) {
    await this.health(signal);
    return capabilities.parse(await this.request('/capabilities', {}, signal));
  }

  protected async grant(projectId: string, owner: string, signal?: AbortSignal) {
    const reply = z
      .object({ instanceId: id, items: z.tuple([grant]) })
      .parse(
        await this.request(
          '/projects/' + id.parse(projectId) + '/query/taskAuthorizations',
          { body: { authorizationId: owner } },
          signal,
        ),
      );
    const { authorizationId, ...task } = reply.items[0];
    check(
      reply.instanceId === this.instanceId &&
        task.projectId === projectId &&
        authorizationId === owner,
    );
    return task;
  }

  async task(projectId: string, signal?: AbortSignal) {
    await this.health(signal);
    return this.grant(projectId, this.taskId, signal);
  }

  async state(signal?: AbortSignal) {
    await this.health(signal);
    const data = state.parse(
      await this.request(
        '/state',
        { query: { authorizationId: this.taskId, view: 'identities' } },
        signal,
      ),
    );
    check(data.instanceId === this.instanceId);
    // An older HTTP host may ignore view=identities. Do not forward raw page data.
    if (data.session) {
      const visible = new Set(data.session.pages.map((item) => item.pageId));
      for (const item of data.session.pages) {
        if (item.openerPageId && !visible.has(item.openerPageId)) delete item.openerPageId;
      }
    }
    return data;
  }
}
