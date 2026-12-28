import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import * as files from '@/evidence/files';
import { ProjectExecutions } from '@/main/services/project-executions';
import { ProjectMaterials } from '@/main/services/project-materials';
import { GateTransport, type ProtocolTransport } from '@/runner/gate';
import { startWorkflow, type WorkflowHandle } from '@/runner/manager';

const workerSource = `import { parentPort, workerData } from 'node:worker_threads';
let sequence = 0;
function call(method, ...args) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    parentPort.once('message', reply => {
      if (reply.type !== 'reply' || reply.id !== id || reply.error) reject(new Error(reply.error ?? 'unexpected message'));
      else resolve();
    });
    parentPort.postMessage({ type:'reporter', method, args, id });
  });
}
const identity = { executionId: workerData.execution.binding.executionId, attemptId: workerData.execution.attemptId, datasetId: 'orders' };
const provenance = { origin: 'browser', sourceRefs: [] };
if (workerData.input.legacy) {
  await call('emitData', 'orders', [{ id: 'last' }], provenance);
} else {
  await call('beginDataset', identity);
  await call('appendBatch', { ...identity, batchId: 'first', records: [{ id: 'first' }], provenance });
  await call('appendBatch', { ...identity, batchId: 'last', records: [{ id: 'last' }], provenance });
}
`;

test.each([false, true])(
  'cancellation during the last durable batch keeps acknowledged data readable after reopen (legacy=%s)',
  async (legacy) => {
    const parent = path.resolve(process.env.BES_DATA ?? 'output/data-runner');
    await mkdir(parent, { recursive: true });
    const root = await mkdtemp(path.join(parent, 'cancel-commit-'));
    const directory = path.join(root, 'source');
    await mkdir(directory);
    const workerPath = path.join(root, 'worker.mjs');
    const dependencyLockPath = path.join(directory, 'pnpm-lock.yaml');
    await writeFile(workerPath, workerSource);
    await writeFile(dependencyLockPath, "lockfileVersion: '9.0'\nimporters:\n  .: {}\n");
    await writeFile(path.join(directory, 'run.mjs'), 'export async function run() {}');
    await writeFile(
      path.join(directory, 'workflow.json'),
      JSON.stringify({
        schemaVersion: 1,
        driver: 'puppeteer',
        workflowId: 'cancel-commit',
        entry: 'run.mjs',
        exportName: 'run',
        requirements: [
          { id: 'orders', checkpointKey: 'orders', description: 'Orders', dataset: 'orders' },
        ],
      }),
    );
    const projectId = 'project',
      executionId = 'execution',
      input = { legacy };
    await writeFile(
      path.join(root, 'workspace.json'),
      JSON.stringify({ schemaVersion: 1, projects: [{ id: projectId }] }),
    );
    const materials = new ProjectMaterials(root);
    const draft = await materials.service.createDraft(projectId, 'human');
    await materials.service.updateDraft(
      projectId,
      draft.draftId,
      0,
      {
        checkpoints: [],
        annotations: [],
        recordingRefs: [],
        fields: [],
        requirements: [
          { id: 'orders', description: 'Orders', dataset: 'orders', fieldIds: [], rules: [] },
        ],
      },
      'human',
    );
    const revision = await materials.service.publish(projectId, draft.draftId, 1, 'human');
    const managed = await new ProjectExecutions(root, materials).begin({
      executionId,
      projectId,
      directory,
      dependencyLockPath,
      input,
      materialRevisionId: revision.revisionId,
      materialContentHash: revision.contentHash,
      mode: 'current-page-test',
      runId: 'run',
      pageId: 'page',
      environmentRef: 'synthetic',
    });
    const expected = legacy ? ['legacy-emitData'] : ['first', 'last'];
    const original = files.atomicJson;
    let reached!: () => void, release!: () => void;
    const atCommit = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const resume = new Promise<void>((resolve) => {
      release = resolve;
    });
    const writes = vi.spyOn(files, 'atomicJson').mockImplementation(async (file, value) => {
      if (
        file.startsWith(root + path.sep) &&
        path.basename(file) === 'state.json' &&
        value &&
        typeof value === 'object' &&
        'committedBatches' in value &&
        value.committedBatches === expected.length
      ) {
        reached();
        await resume;
      }
      await original(file, value);
    });
    const transport: ProtocolTransport = { send() {}, close: () => transport.onclose?.() };
    let handle: WorkflowHandle | undefined;
    try {
      handle = await startWorkflow({
        directory,
        workerPath,
        dependencyLockPath,
        input,
        targetId: 'target',
        transport: new GateTransport(transport),
        snapshotDirectory: managed.snapshotDirectory,
        execution: managed,
        beforeWorker: managed.prepared,
        hooks: {
          checkpoint: async (id) => ({ id }),
          emitData: async () => {},
          attachArtifact: async (id) => ({ id }),
          assertion: async () => {},
          requestHuman: async () => {},
          progress: async () => {},
        },
      });
      await Promise.race([
        atCommit,
        handle.done.then((result) => {
          throw new Error(result.error ?? 'Worker exited before commit');
        }),
      ]);
      const stopped = handle.cancel('stop while committing');
      release();
      await stopped;
      const result = await handle.done;
      expect(result.status).toBe('cancelled');
      await managed.finish(result);
      await managed.close();
      const reopened = new ProjectExecutions(root, new ProjectMaterials(root));
      const budget = { limit: 5, maxBytes: 8192 };
      const identity = { executionId, datasetId: 'orders', attemptId: result.workflowAttemptId! };
      const batches = await reopened.batches(projectId, identity, budget);
      expect(batches.items.map((item) => item.batchId)).toEqual(expected);
      for (const batch of expected) {
        const records = await reopened.records(projectId, identity, batch, budget);
        expect(records.items[0].value).toEqual({ id: batch === 'first' ? 'first' : 'last' });
      }
      expect(result.datasetSummaries).toEqual([
        {
          ...identity,
          status: 'unfinished',
          committedBatches: expected.length,
          committedRecords: expected.length,
        },
      ]);
    } finally {
      release();
      writes.mockRestore();
      await handle?.cancel();
      await managed.close();
    }
  },
);
