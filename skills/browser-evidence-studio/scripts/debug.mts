import { randomUUID } from 'node:crypto';
import { lstat, open, readFile } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

class DebugError extends Error {}
function requireValue(
  condition: unknown,
  message = 'Invalid or stale debug identity',
): asserts condition {
  if (!condition) throw new DebugError(message);
}
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function id(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(value);
}
function number(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
async function metadata(path: string) {
  requireValue(isAbsolute(path), 'Use absolute paths');
  const info = await lstat(path);
  requireValue(info.isFile() && info.size < 16384);
  const data: unknown = JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
  requireValue(object(data));
  return data;
}

type Attempt = {
  stepId: string;
  idempotencyKey: string;
  jobId?: string;
  status: 'unknown' | 'failed' | 'succeeded';
};
type Trace = { attempt?: Attempt };
async function observe(
  command: string,
  file: string,
  binding: string,
  trace: Trace,
  selector?: string,
) {
  requireValue(basename(file) === 'agent-connection.json');
  const { address, token, instanceId } = await metadata(file);
  const scope = await metadata(binding);
  const { sessionId, authorizationId, projectId, profileId, leaseEpoch } = scope;
  requireValue(
    typeof address === 'string' &&
      /^http:\/\/127\.0\.0\.1:\d+$/.test(address) &&
      typeof token === 'string' &&
      /^[A-Za-z0-9_-]{43}$/.test(token) &&
      id(instanceId) &&
      scope.instanceId === instanceId &&
      id(sessionId) &&
      id(authorizationId) &&
      id(projectId) &&
      id(profileId) &&
      number(leaseEpoch) &&
      leaseEpoch > 0,
  );
  const base = '/v1/sessions/' + sessionId;
  const lease = { authorizationId, projectId, profileId, leaseEpoch };
  const signal = AbortSignal.timeout(30000);
  async function request(path: string, body?: object, key: string = randomUUID()) {
    const res = await fetch(String(address) + path, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        ...(body ? { 'Idempotency-Key': key } : {}),
      },
      body: JSON.stringify(body),
    });
    requireValue(res.ok, 'Debug HTTP ' + res.status + ' — stop and verify control');
    const data: unknown = await res.json();
    requireValue(object(data));
    return data;
  }
  const health = await request('/v1/health');
  requireValue(health.instanceId === instanceId && health.status === 'ready');
  if (command === 'stop' || command === 'business-stop') {
    const stopped = await request(base + '/debug/stop', lease);
    requireValue(
      stopped.stopped === true && stopped.controller === 'human',
      'Check control in trusted client',
    );
    return { status: command === 'stop' ? 'stopped' : 'business-ambiguity', controller: 'human' };
  }

  const { pageId, targetId, generation, origin, openerPageId } = scope;
  requireValue(
    id(pageId) &&
      id(targetId) &&
      number(generation) &&
      typeof origin === 'string' &&
      /^https?:\/\//.test(origin) &&
      new URL(origin).origin === origin &&
      (openerPageId === undefined || id(openerPageId)),
  );
  const pages = await request(
    base + '/pages?' + new URLSearchParams({ authorizationId, projectId, profileId }),
  );
  requireValue(Array.isArray(pages.items));
  const matches = (pages.items as unknown[]).filter(
    (p) => object(p) && p.pageId === pageId && p.targetId === targetId,
  );
  const page = matches[0];
  requireValue(
    matches.length === 1 &&
      object(page) &&
      page.generation === generation &&
      page.openerPageId === openerPageId &&
      typeof page.url === 'string' &&
      new URL(page.url).origin === origin,
  );
  const target = { ...lease, pageId, targetId, generation };
  const query =
    '?' +
    new URLSearchParams({
      ...target,
      leaseEpoch: String(leaseEpoch),
      generation: String(generation),
    });
  const events = (cursor: number) =>
    request(base + '/debug/events' + query + '&afterSequence=' + cursor);
  const attached = await events(0);
  requireValue(
    attached.pageId === pageId &&
      attached.targetId === targetId &&
      attached.generation === generation &&
      number(attached.latest),
  );
  const snapshotAtTarget = async () => {
    const snapshot = await request(base + '/snapshot' + query + '&maxBytes=16000');
    requireValue(
      snapshot.pageId === pageId &&
        snapshot.generation === generation &&
        Array.isArray(snapshot.elements),
    );
    return { elements: snapshot.elements as unknown[], outputTruncated: snapshot.outputTruncated };
  };
  let preflight: 'snapshot-truncated' | 'selector-missing' | 'selector-ambiguous' | undefined;
  if (command === 'click') {
    const before = await snapshotAtTarget();
    const count = before.elements.filter((el) => object(el) && el.selector === selector).length;
    if (before.outputTruncated !== false) preflight = 'snapshot-truncated';
    else if (!count) preflight = 'selector-missing';
    else if (count > 1) preflight = 'selector-ambiguous';
  }
  if (command === 'click' && !preflight) {
    const stepId = randomUUID();
    const action: Attempt = { stepId, idempotencyKey: randomUUID(), status: 'unknown' };
    trace.attempt = action;
    const { jobId } = await request(
      base + '/actions',
      {
        ...target,
        stepId,
        type: 'click',
        selector,
      },
      action.idempotencyKey,
    );
    requireValue(id(jobId));
    action.jobId = jobId;
    for (;;) {
      const job = await request(
        '/v1/jobs/' + jobId + '?' + new URLSearchParams({ authorizationId, projectId }),
      );
      requireValue(job.id === jobId && job.operation === 'action' && !job.cancellationRequested);
      if (job.status === 'failed' || job.status === 'succeeded') {
        action.status = job.status;
        break;
      }
      requireValue(
        job.status === 'queued' || job.status === 'running',
        'Stop — action no longer active',
      );
      await pause(100, undefined, { signal });
    }
  }
  const snapshot = await snapshotAtTarget();
  const items: unknown[] = [];
  let cursor = 0,
    dropped = 0;
  let end: number | undefined;
  do {
    const batch = await events(cursor);
    requireValue(
      batch.pageId === pageId &&
        batch.targetId === targetId &&
        batch.generation === generation &&
        number(batch.dropped) &&
        number(batch.afterSequence) &&
        number(batch.latest) &&
        Array.isArray(batch.items) &&
        batch.afterSequence <= batch.latest &&
        batch.afterSequence >= cursor &&
        (batch.afterSequence > cursor || cursor === batch.latest),
    );
    end ??= batch.latest;
    requireValue(
      batch.latest >= end && items.length + batch.items.length <= 512,
      'Event stream changed or exceeded budget',
    );
    cursor = batch.afterSequence;
    dropped += batch.dropped;
    items.push(...batch.items);
  } while (cursor < end);
  return {
    status: preflight ? 'failed' : (trace.attempt?.status ?? 'observed'),
    preflight,
    instanceId,
    sessionId,
    projectId,
    profileId,
    leaseEpoch,
    pageId,
    targetId,
    generation,
    origin,
    action: trace.attempt,
    afterAttach: attached.latest,
    elements: snapshot.elements,
    outputTruncated: snapshot.outputTruncated,
    events: items,
    dropped,
    cursor,
  };
}

export async function debug([command, file, binding, output, selector, ...extra]: string[]) {
  requireValue(
    file &&
      binding &&
      output &&
      isAbsolute(output) &&
      !extra.length &&
      (command === 'click'
        ? selector?.trim() && selector.length <= 500
        : ['inspect', 'stop', 'business-stop'].includes(command) && selector === undefined),
    'inspect|click|stop|business-stop CONNECTION BINDING NEW_OUTPUT [SELECTOR]',
  );
  // Reserve the new record before clicking. Never replay an uncertain operation.
  const handle = await open(output, 'wx', 0o600);
  const trace: Trace = {};
  try {
    const result = await observe(command, file, binding, trace, selector).catch(async (error) => {
      await handle.writeFile(
        JSON.stringify({ status: 'incomplete', action: trace.attempt, replay: false }, null, 2),
      );
      throw error;
    });
    await handle.writeFile(JSON.stringify(result, null, 2));
    return result.status;
  } finally {
    await handle.close();
  }
}

if (import.meta.main) {
  try {
    const status = await debug(process.argv.slice(2));
    console.log(status);
    if (status === 'failed') process.exitCode = 1;
    if (status === 'business-ambiguity') process.exitCode = 2;
  } catch (error) {
    console.error(
      error instanceof DebugError
        ? error.message
        : 'Debug incomplete — check control before any further action',
    );
    process.exitCode = 1;
  }
}
