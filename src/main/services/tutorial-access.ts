import { createHash, randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { safeFile } from '@/evidence/files';
import { ensure } from '@/shared/errors';
import { buildTutorial, latestDemonstration } from '@/shared/tutorial';
import { connectionFile } from '../api/server';
import { narration } from './narration';
import { tutorialResponse } from './tutorial-response';
import type { Studio } from './studio';
import type { AuthorizeTaskInput } from './client-types';

type Binding = {
  instanceId: string;
  projectId: string;
  runId: string;
  createdAt: string;
  sealedAt: string;
};
type Snapshot = { owner: string; id: string; bytes: Buffer; sha256: string };
type AccessState = { grants: Map<string, Binding>; snapshot?: Snapshot; building?: boolean };
const state = new WeakMap<Studio, AccessState>();
const pageBytes = 22 * 1024;
function access(studio: Studio) {
  let value = state.get(studio);
  if (!value) {
    value = { grants: new Map() };
    state.set(studio, value);
  }
  return value;
}

async function checkedManifest(studio: Studio, binding: Binding) {
  const relative = 'runs/' + binding.runId + '/';
  const file = await safeFile(studio.root, relative + 'manifest.json');
  ensure((await stat(file)).size <= 65536, 'Run manifest exceeds budget', 413);
  const m: unknown = JSON.parse(await readFile(file, 'utf8'));
  ensure(
    m &&
      typeof m === 'object' &&
      'id' in m &&
      m.id === binding.runId &&
      'projectId' in m &&
      m.projectId === binding.projectId &&
      'kind' in m &&
      m.kind === 'demonstrate' &&
      'status' in m &&
      m.status === 'sealed' &&
      'createdAt' in m &&
      m.createdAt === binding.createdAt &&
      'sealedAt' in m &&
      m.sealedAt === binding.sealedAt,
    'Sealed demonstration identity changed',
    409,
  );
  await safeFile(studio.root, relative + 'integrity.json');
  return 'objective' in m && typeof m.objective === 'string' ? m.objective : '';
}

export async function authorizeTutorial(
  studio: Studio,
  body: AuthorizeTaskInput,
  issuer: 'human' | 'local-test' = 'human',
) {
  ensure(
    body.capabilities.length === 1 && body.capabilities[0] === 'tutorial-read',
    'Use a separate tutorial authorization',
    403,
  );
  ensure(studio.connection?.file, 'Local API connection unavailable', 409);
  const run = latestDemonstration(studio.runs, body.projectId);
  ensure(
    run &&
      typeof run.createdAt === 'string' &&
      typeof run.sealedAt === 'string' &&
      Number.isFinite(Date.parse(run.createdAt)) &&
      Number.isFinite(Date.parse(run.sealedAt)) &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(run.id),
    '当前项目没有可用的已封存人工示范',
    404,
  );
  ensure(run.id === body.tutorialRunId, '最近的示范已变化，请核对开始时间后重新授权', 409);
  const binding = {
    instanceId: studio.instanceId,
    projectId: body.projectId,
    runId: run.id,
    createdAt: run.createdAt,
    sealedAt: run.sealedAt,
  };
  await checkedManifest(studio, binding);
  const grant = await studio.authorizeTask(body, issuer);
  try {
    if (issuer === 'human')
      await connectionFile(
        studio.root,
        {
          schemaVersion: 1,
          ...binding,
          authorizationId: grant.authorizationId,
          expiresAt: grant.expiresAt,
        },
        'tutorial-access.json',
      );
    access(studio).grants.set(grant.authorizationId, binding);
    return grant;
  } catch (error) {
    studio.tasks.revoke(grant.authorizationId, 'Tutorial access could not be published');
    throw error;
  }
}

export function queryTutorial(
  studio: Studio,
  method: 'tutorialLatest' | 'tutorialPage',
  body: Record<string, unknown>,
  external?: AbortSignal,
) {
  const { projectId, authorizationId } = body;
  ensure(
    typeof projectId === 'string' && typeof authorizationId === 'string',
    'Project and task authorization required',
    403,
  );
  return studio.tasks.run(
    authorizationId,
    'tutorial-read',
    { projectId },
    async (signal) => {
      const current = access(studio),
        binding = current.grants.get(authorizationId);
      ensure(
        binding && binding.instanceId === studio.instanceId && binding.projectId === projectId,
        'Tutorial grant is not bound to this instance',
        403,
      );
      const run = studio.runs.find((r) => r.id === binding.runId);
      ensure(
        run?.projectId === projectId &&
          run.kind === 'demonstrate' &&
          run.status === 'sealed' &&
          run.sealedAt === binding.sealedAt,
        'Demonstration no longer sealed',
        409,
      );
      const goal = await checkedManifest(studio, binding);
      signal.throwIfAborted();
      if (method === 'tutorialLatest') return binding;
      ensure(
        body.runId === binding.runId &&
          body.sealedAt === binding.sealedAt &&
          body.instanceId === binding.instanceId,
        'Tutorial identity changed',
        409,
      );
      let snapshot = current.snapshot;
      const offset = body.offset ?? 0;
      ensure(
        typeof offset === 'number' &&
          Number.isSafeInteger(offset) &&
          offset >= 0 &&
          offset % pageBytes === 0,
        'Invalid tutorial offset',
      );
      if (body.snapshotId === undefined) {
        ensure(
          offset === 0 && !current.building,
          'Start from the first page when the previous read is complete',
          409,
        );
        current.building = true;
        try {
          const reader = studio.reader(binding.runId);
          const result = await buildTutorial(
            { id: binding.runId, status: 'sealed' },
            goal,
            true,
            true,
            {
              events: (options) => reader.events(options),
              response: (id) => tutorialResponse(reader, binding.runId, id),
              speech: () => narration(studio.root, binding.runId),
              check() {
                signal.throwIfAborted();
              },
            },
          );
          const bytes = Buffer.from(JSON.stringify(result, null, 2));
          ensure(
            bytes.length <= 32 * 1024 * 1024,
            'Tutorial exceeds 32 MiB; no partial export produced',
            413,
          );
          signal.throwIfAborted();
          snapshot = {
            owner: authorizationId,
            id: randomUUID(),
            bytes,
            sha256: createHash('sha256').update(bytes).digest('hex'),
          };
          current.snapshot = snapshot;
          const id = snapshot.id;
          setTimeout(() => {
            if (current.snapshot?.id === id) delete current.snapshot;
          }, 600000).unref();
        } finally {
          current.building = false;
        }
      } else
        ensure(
          snapshot && snapshot.owner === authorizationId && snapshot.id === body.snapshotId,
          'Tutorial snapshot changed; restart at page one',
          409,
        );
      ensure(offset < snapshot.bytes.length, 'Invalid tutorial offset');
      const end = Math.min(snapshot.bytes.length, offset + pageBytes);
      return {
        ...binding,
        snapshotId: snapshot.id,
        sha256: snapshot.sha256,
        totalBytes: snapshot.bytes.length,
        offset,
        nextOffset: end < snapshot.bytes.length ? end : null,
        data: snapshot.bytes.subarray(offset, end).toString('base64'),
      };
    },
    external,
  );
}
