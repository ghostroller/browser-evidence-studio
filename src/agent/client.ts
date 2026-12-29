import { z } from 'zod';
import path from 'node:path';
import { redactUrlText } from '../capture/url-privacy.ts';
import { LocalTransport, check, id, object, readConfig, type Data } from './transport.ts';
import { assess, browser, deliver, results, tutorialRead, type Input } from './contracts.ts';
import {
  binding,
  deliveryFile,
  discover,
  stageScript,
  tutorialFile,
  TutorialReader,
} from './handoff.ts';

type ExpectedDelivery = {
  sha256: string;
  profileId: string;
  configRevision: number;
  runId?: string;
};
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
  deliveryBinding: deliveryFile
    .pick({
      profileId: true,
      runId: true,
      configRevision: true,
      expectedRevision: true,
      requiresLoginCheck: true,
    })
    .optional(),
});
const capabilities = z.object({
  schemaVersion: z.literal(1),
  asyncMutations: z.boolean(),
  bodyLimitBytes: z.int(),
  taskAuthorization: z.object({ issuer: z.string(), capabilities: z.array(z.string()) }),
  operations: z.array(z.object({ method: z.string(), operation: z.string() })),
  unsupported: z.array(z.string()),
});
const listedPages = z.array(
  page.extend({
    generation: z.int(),
    openerPageId: id.nullish(),
    url: z.string().transform(redactUrlText),
    title: z.string().transform(redactUrlText),
  }),
);
function restrictOpeners<T extends { pageId: string; openerPageId?: string | null }>(pages: T[]) {
  const visible = new Set(pages.map((item) => item.pageId));
  for (const item of pages) {
    if (item.openerPageId && !visible.has(item.openerPageId)) delete item.openerPageId;
  }
  return pages;
}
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
    if (data.session) restrictOpeners(data.session.pages);
    return data;
  }

  readonly #reader = new TutorialReader();
  readonly #jobs = new Map<
    string,
    { owner: string; operation: string; delivery?: ExpectedDelivery }
  >();

  async #access<T extends { authorizationId: string; instanceId: string; expiresAt: string }>(
    file: string,
    schema: z.ZodType<T>,
    signal?: AbortSignal,
  ) {
    await this.health(signal);
    const access = await readConfig(path.join(this.directory, file), schema);
    check(
      access.instanceId === this.instanceId,
      'INSTANCE_MISMATCH',
      'Grant belongs to another BES instance.',
    );
    check(
      Date.parse(access.expiresAt) > Date.now(),
      'GRANT_EXPIRED',
      'Request a fresh desktop grant.',
    );
    this.remember(access.authorizationId);
    return access;
  }

  async tutorialLatest(signal?: AbortSignal) {
    const access = await this.#access('tutorial-access.json', tutorialFile, signal);
    return discover(access, () =>
      this.request(
        '/projects/' + access.projectId + '/query/tutorialLatest',
        { body: { authorizationId: access.authorizationId } },
        signal,
      ),
    );
  }

  async readTutorial(input: Input<typeof tutorialRead>, signal?: AbortSignal) {
    const args = z.strictObject(tutorialRead).parse(input);
    const access = await this.#access('tutorial-access.json', tutorialFile, signal);
    return this.#reader.read(access, args, (body) =>
      this.request(
        '/projects/' + access.projectId + '/query/tutorialPage',
        { body: { ...body, authorizationId: access.authorizationId } },
        signal,
      ),
    );
  }

  async #delivery(signal?: AbortSignal) {
    const access = await this.#access('script-delivery.json', deliveryFile, signal);
    const task = await this.grant(access.projectId, access.authorizationId, signal);
    check(
      task.issuer === 'human' &&
        task.capabilities.length === 1 &&
        task.capabilities[0] === 'script-deliver' &&
        task.expiresAt === access.expiresAt &&
        task.maxOperations === 1,
      'DELIVERY_REQUIRED',
      'Inspect an active desktop delivery grant.',
    );
    const scope = task.deliveryBinding;
    check(
      scope &&
        scope.profileId === access.profileId &&
        scope.runId === access.runId &&
        scope.configRevision === access.configRevision &&
        scope.expectedRevision === access.expectedRevision &&
        scope.requiresLoginCheck === access.requiresLoginCheck,
      'DELIVERY_CHANGED',
      'Verify the delivery file against the current desktop grant.',
    );
    return { access, remainingOperations: task.remainingOperations };
  }

  async inspectDelivery(signal?: AbortSignal) {
    const { access, remainingOperations } = await this.#delivery(signal);
    const { instanceId, projectId, profileId, runId, configRevision, expectedRevision, expiresAt } =
      access;
    return {
      instanceId,
      projectId,
      profileId,
      runId: runId ?? null,
      configRevision,
      expectedRevision,
      requiresLoginCheck: access.requiresLoginCheck,
      expiresAt,
      binding: binding(access),
      remainingOperations,
    };
  }

  async deliverScript(input: Input<typeof deliver>, signal?: AbortSignal) {
    const args = z.strictObject(deliver).parse(input);
    const { access } = await this.#delivery(signal);
    check(
      args.binding === binding(access) &&
        access.projectId === args.projectId &&
        access.profileId === args.profileId &&
        (access.runId ?? null) === args.runId,
      'DELIVERY_CHANGED',
      'Check the delivery task, environment and demonstration again.',
    );
    const sha256 = await stageScript(this.directory, access, args.source, signal);
    return this.#submit(
      'deliverScript',
      '/projects/' + access.projectId + '/operations/deliverScript',
      { sha256, instanceId: access.instanceId },
      args.idempotencyKey,
      access.authorizationId,
      signal,
      {
        sha256,
        profileId: args.profileId,
        configRevision: access.configRevision,
        runId: access.runId,
      },
    );
  }

  async #submit(
    operation: string,
    route: string,
    body: Data,
    key: string,
    owner: string,
    signal?: AbortSignal,
    delivery?: ExpectedDelivery,
  ) {
    signal?.throwIfAborted();
    // Finish reading an in-flight acceptance to retain its identity on MCP cancellation.
    const receipt = z
      .object({ jobId: z.uuid(), status: z.string(), idempotencyKey: z.literal(key) })
      .parse(await this.request(route, { body: { ...body, authorizationId: owner }, key }));
    this.#jobs.set(receipt.jobId, { owner, operation, delivery });
    if (signal?.aborted) await this.cancelJob(receipt.jobId);
    return { accepted: true, operation, ...receipt };
  }

  #owner(jobId: string) {
    const task = this.#jobs.get(z.uuid().parse(jobId));
    check(task, 'UNKNOWN_JOB', 'Only jobs submitted by this MCP process can be accessed.');
    return task;
  }

  async job(jobId: string, signal?: AbortSignal) {
    const { owner, operation, delivery } = this.#owner(jobId);
    await this.health(signal);
    const result = object.parse(
      await this.request('/jobs/' + jobId, { query: { authorizationId: owner } }, signal),
    );
    check(
      result.id === jobId && result.operation === operation && typeof result.status === 'string',
    );
    if (delivery && result.status === 'succeeded') {
      const receipt = z
        .object({
          id: z.uuid(),
          profileId: z.literal(delivery.profileId),
          configRevision: z.literal(delivery.configRevision),
          runId: delivery.runId === undefined ? z.undefined() : z.literal(delivery.runId),
          sha256: z.literal(delivery.sha256),
          name: z.string(),
          deliveredAt: z.iso.datetime(),
        })
        .safeParse(result.result);
      check(
        receipt.success,
        'DELIVERY_UNVERIFIED',
        'Registration receipt does not match the submitted script. Inspect BES before retrying.',
      );
      result.result = receipt.data;
    }
    // A background page receipt can include an unrelated foreground selection.
    if (operation === 'createPage' && result.result) {
      result.result = z
        .union([
          page.extend({ sessionId: id, profileId: id, runId: id.optional(), generation: z.int() }),
          z.object({ outputTruncated: z.literal(true) }),
        ])
        .parse(result.result);
    }
    // stopRunner may return full session state, including pages outside the task.
    if (operation === 'stopRunner' && result.result) {
      result.result = z
        .object({
          controller: z.string().optional(),
          leaseEpoch: z.int().optional(),
          execution: z.string().optional(),
          outputTruncated: z.boolean().optional(),
        })
        .parse(result.result);
    }
    return result;
  }

  async cancelJob(jobId: string, signal?: AbortSignal) {
    const { owner } = this.#owner(jobId);
    await this.health(signal);
    // The HTTP contract permits stopping one's own pending job even after revocation.
    return z
      .object({ jobId: z.literal(jobId), status: z.string(), cancellationRequested: z.boolean() })
      .parse(
        await this.request(
          '/jobs/' + jobId + '/cancel',
          { body: { authorizationId: owner } },
          signal,
        ),
      );
  }

  async pages(input: Input<typeof browser.pages>, signal?: AbortSignal) {
    const args = z.strictObject(browser.pages).parse(input);
    await this.health(signal);
    return z
      .object({ items: listedPages.transform(restrictOpeners) })
      .parse(
        await this.request(
          '/sessions/' + args.sessionId + '/pages',
          { query: { ...args, authorizationId: this.taskId } },
          signal,
        ),
      );
  }

  async snapshot(input: Input<typeof browser.snapshot>, signal?: AbortSignal) {
    const args = z.strictObject(browser.snapshot).parse(input);
    await this.health(signal);
    return object.parse(
      await this.request(
        '/sessions/' + args.sessionId + '/snapshot',
        { query: { ...args, authorizationId: this.taskId } },
        signal,
      ),
    );
  }

  async events(input: Input<typeof browser.events>, signal?: AbortSignal) {
    const args = z.strictObject(browser.events).parse(input);
    await this.health(signal);
    return object.parse(
      await this.request(
        '/sessions/' + args.sessionId + '/debug/events',
        { query: { ...args, authorizationId: this.taskId } },
        signal,
      ),
    );
  }

  async screenshot(input: Input<typeof browser.screenshot>, signal?: AbortSignal) {
    const args = z.strictObject(browser.screenshot).parse(input);
    await this.health(signal);
    return z
      .instanceof(Buffer)
      .parse(
        await this.request(
          '/sessions/' + args.sessionId + '/debug/screenshot',
          { query: { ...args, authorizationId: this.taskId }, png: true },
          signal,
        ),
      );
  }

  async stopDebug(input: Input<typeof browser.debugStop>, signal?: AbortSignal) {
    const args = z.strictObject(browser.debugStop).parse(input);
    await this.health(signal);
    return object.parse(
      await this.request(
        '/sessions/' + args.sessionId + '/debug/stop',
        { body: { ...args, authorizationId: this.taskId } },
        signal,
      ),
    );
  }

  async action(input: Input<typeof browser.action>, signal?: AbortSignal) {
    const { command, idempotencyKey, ...target } = z.strictObject(browser.action).parse(input);
    await this.health(signal);
    return this.#submit(
      'action',
      '/sessions/' + target.sessionId + '/actions',
      { ...target, ...command },
      idempotencyKey,
      this.taskId,
      signal,
    );
  }

  async createPage(input: Input<typeof browser.createPage>, signal?: AbortSignal) {
    const { idempotencyKey, ...args } = z.strictObject(browser.createPage).parse(input);
    await this.health(signal);
    return this.#submit(
      'createPage',
      '/sessions/' + args.sessionId + '/pages',
      args,
      idempotencyKey,
      this.taskId,
      signal,
    );
  }

  async execute(input: Input<typeof browser.execute>, signal?: AbortSignal) {
    const { idempotencyKey, ...args } = z.strictObject(browser.execute).parse(input);
    check(
      args.executionMode !== 'current-page-test' || !args.startUrl,
      'INVALID_INPUT',
      'Current-page tests do not accept startUrl.',
    );
    await this.health(signal);
    const route = args.runId ? '/runs/' + args.runId + '/validations' : '/validations';
    return this.#submit('startValidation', route, args, idempotencyKey, this.taskId, signal);
  }

  async stop(input: Input<typeof browser.stop>, signal?: AbortSignal) {
    const { idempotencyKey, ...args } = z.strictObject(browser.stop).parse(input);
    await this.health(signal);
    return this.#submit(
      'stopRunner',
      '/runs/' + args.runId + '/stop',
      args,
      idempotencyKey,
      this.taskId,
      signal,
    );
  }

  async assess(input: Input<typeof assess>, signal?: AbortSignal) {
    const { projectId, executionId, idempotencyKey } = z.strictObject(assess).parse(input);
    await this.health(signal);
    return this.#submit(
      'assessExecution',
      '/projects/' + projectId + '/operations/assessExecution',
      { executionId },
      idempotencyKey,
      this.taskId,
      signal,
    );
  }

  async result<K extends keyof typeof results>(
    operation: K,
    input: Input<(typeof results)[K]>,
    signal?: AbortSignal,
  ) {
    check(Object.hasOwn(results, operation), 'UNKNOWN_QUERY', 'Use a supported result operation.');
    const args: Data = z.strictObject(results[operation]).parse(input);
    await this.health(signal);
    return object.parse(
      await this.request(
        '/projects/' + args.projectId + '/query/' + operation,
        { body: { ...args, authorizationId: this.taskId } },
        signal,
      ),
    );
  }
}
