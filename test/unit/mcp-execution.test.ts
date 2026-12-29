import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { StudioCore } from '@/main/services/studio-core';
import { z } from 'zod';
import { type Data, object } from '@/agent/transport';
import { startApi } from '@/main/api/server';
import { makeDispatch } from '@/main/services/dispatch';
import type { Studio } from '@/main/services/studio';
import { TaskAuthorizations, type TaskCapability } from '@/main/services/task-authorization';
import { ProjectMaterials } from '@/main/services/project-materials';
import { ProjectExecutions } from '@/main/services/project-executions';
import { GateTransport, type ProtocolTransport } from '@/runner/gate';
import { startWorkflow } from '@/runner/manager';
import { connect, withFixture } from './mcp-fixture';

it('rejects navigation during the final revision read before sealing the source', async () => {
  const page = { pageId: 'p', targetId: 'tab', navigationGeneration: 1 };
  const run = {
    id: 'run',
    projectId: 'project',
    profileId: 'profile',
    controller: 'agent',
    leaseEpoch: 1,
    selectedPageId: 'p',
    pages: new Map([['p', page]]),
  };
  const project = { id: 'project', revision: 1, scriptDirectory: 'fixture' };
  const seal = vi.fn();
  const host = {
    active: run,
    projects: [project],
    profiles: [{ id: 'profile', projectId: 'project' }],
    browser: { runtime: run },
    browserSessionId: 'session',
    management: { readProject: async () => project },
    checkExecutionVersion: () => {},
    materials: {
      service: {
        revision: async () => {
          page.navigationGeneration++;
        },
      },
    },
    pageContents: () => ({ getURL: () => 'https://fixture.test/changed' }),
    seal,
  };
  const launch = StudioCore.prototype['launchValidation'];
  await expect(
    launch.call(
      host,
      {
        authorizationId: randomUUID(),
        registeredDirectory: 'fixture',
        executionMode: 'from-start-validation',
        materialRevisionId: 'fixed',
        sessionId: 'session',
        leaseEpoch: 1,
        runId: 'run',
        pageId: 'p',
        targetId: 'tab',
        generation: 1,
      },
      {
        abort: new AbortController(),
        done: Promise.resolve(),
        finish: () => {},
        validationId: 'v',
        validationRunId: 'r',
        claimed: true,
      },
    ),
  ).rejects.toThrow('Execution anchor changed');
  expect(seal).not.toHaveBeenCalled();
});

it('stops only the active task on its own live execution page, including during handoff', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'bes-mcp-execution-stop-'));
  await withFixture(async (onClose) => {
    onClose(() => rm(root, { recursive: true, force: true }));
    const tasks = new TaskAuthorizations();
    onClose(() => tasks.close());
    const session = { sessionId: 'session', projectId: 'project', profileId: 'profile' };
    const anchor = { pageId: 'anchor', targetId: 'original', generation: 1 };
    const execution = { pageId: 'execution', targetId: 'fresh', generation: 3 };
    const url = 'https://fixture.test/';
    const grant = await tasks.issue(
      { ...session, directory: root },
      {
        origins: [url],
        pages: [{ pageId: anchor.pageId, targetId: anchor.targetId }],
        capabilities: ['execute', 'page-act'],
        durationMs: 60000,
        maxOperations: 50,
      },
    );
    // From-start validation adds a new target. The old anchor is still visible and authorized.
    tasks.addExecutionPage(grant.authorizationId, {
      pageId: execution.pageId,
      targetId: execution.targetId,
    });
    const run = {
      ...session,
      id: 'validation-run',
      leaseEpoch: 4,
      controller: 'agent',
      execution: 'running',
      selectedPageId: anchor.pageId,
      pages: new Map(
        [anchor, execution].map((p) => [p.pageId, { ...p, page: { url: () => url } }]),
      ),
      store: { manifest: { kind: 'validate', executionStart: { ...execution, generation: 1 } } },
    };
    const stopRunner = vi.fn(async () => ({
      controller: 'human',
      leaseEpoch: 6,
      pages: ['hidden'],
    }));
    const host = {
      instanceId: randomUUID(),
      projects: [{ id: session.projectId }],
      browser: { runtime: run },
      browserSessionId: session.sessionId,
      browserAuthorizationId: grant.authorizationId,
      executingAuthorizationId: grant.authorizationId,
      workflow: {},
      active: run,
      state: () => ({ session: { ...run, pages: [...run.pages.values()] } }),
      required: () => run,
      live: () => run,
      authorizedOperation: StudioCore.prototype.authorizedOperation,
      assertExecutionStop: StudioCore.prototype.assertExecutionStop,
      stopRunner,
      tasks,
    };
    const api = await startApi({
      root,
      instanceId: host.instanceId,
      dispatch: makeDispatch(host as unknown as Studio),
    });
    onClose(() => api.close());
    const mcp = await connect(api.connectionFile, grant.authorizationId);
    onClose(mcp.close);
    const stop = async (target: typeof execution, status = 'failed') =>
      mcp.finish(
        await mcp.read('execution_stop', {
          ...session,
          ...target,
          runId: run.id,
          leaseEpoch: run.leaseEpoch,
          idempotencyKey: randomUUID(),
        }),
        status,
      );
    expect((await stop(anchor)).error).toMatchObject({ status: 409 });
    expect((await stop({ ...execution, generation: 1 })).error).toMatchObject({ status: 409 });
    host.executingAuthorizationId = randomUUID();
    expect((await stop(execution)).error).toMatchObject({ status: 403 });
    host.executingAuthorizationId = grant.authorizationId;
    run.execution = 'finalizing';
    expect((await stop(execution)).error).toMatchObject({ status: 409 });
    run.execution = 'waiting-human';
    run.controller = 'human';
    run.leaseEpoch++;
    expect(stopRunner).not.toHaveBeenCalled();
    const stopped = await stop(execution, 'succeeded');
    expect(stopped.result).toEqual({ controller: 'human', leaseEpoch: 6 });
    run.pages.delete(execution.pageId);
    run.leaseEpoch++;
    expect((await stop(execution)).error).toMatchObject({ status: 409 });
    expect((await stop(anchor)).error).toMatchObject({ status: 409 });
    expect(stopRunner).toHaveBeenCalledTimes(1);
  });
});

// Controlled execution fixture: no GUI, CDP endpoint or real site. The worker uses the real
// reporter, dataset persistence and assessment paths. The headless browser test stays separate.
it('starts a fixed synthetic worker over MCP, queries typed result pages and safely cancels pending work', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'bes-mcp-execution-'));
  await withFixture(async (onClose) => {
    onClose(() => rm(root, { recursive: true, force: true }));
    const tasks = new TaskAuthorizations();
    onClose(() => tasks.close());
    const projectId = 'project',
      runId = 'run',
      instanceId = randomUUID(),
      executionId = 'execution';
    const target = {
      sessionId: 'session',
      projectId,
      profileId: 'profile',
      pageId: 'page',
      targetId: 'target',
      generation: 3,
      leaseEpoch: 1,
      runId,
    };
    const directory = path.join(root, 'source');
    await mkdir(directory);
    const dependencyLockPath = path.join(directory, 'pnpm-lock.yaml');
    await writeFile(dependencyLockPath, "lockfileVersion: '9.0'\nimporters:\n  .: {}\n");
    await writeFile(
      path.join(root, 'workspace.json'),
      JSON.stringify({ schemaVersion: 1, projects: [{ id: projectId }] }),
    );
    await writeFile(path.join(directory, 'run.mjs'), 'export async function run(){return null;}');
    await writeFile(
      path.join(directory, 'workflow.json'),
      JSON.stringify({
        schemaVersion: 1,
        driver: 'puppeteer',
        workflowId: 'fixture',
        requirements: [{ id: 'synthetic', checkpointKey: 'synthetic', description: 'Test worker' }],
        entry: 'run.mjs',
        exportName: 'run',
      }),
    );
    const workerPath = path.join(root, 'fixture.mjs');
    await writeFile(
      workerPath,
      `
      import {parentPort} from 'node:worker_threads';
      parentPort.on('message',m=>{
        if(m.type==='finish')parentPort.close();
        if(m.type==='reply'){
          if(m.error)throw Error(m.error.message);
          parentPort.postMessage({type:'complete',output:{},nodeVersion:process.versions.node});
        }
      });
      parentPort.postMessage({type:'started',nodeVersion:process.versions.node});
      parentPort.postMessage({type:'reporter',id:1,method:'emitData',args:['orders',[{amount:null},{amount:0}],{origin:'node',sourceRefs:[]}]});
    `,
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
        requirements: [
          {
            id: 'amount',
            description: 'amount',
            dataset: 'orders',
            fieldIds: ['amount'],
            rules: [{ type: 'required', field: 'amount' }],
          },
        ],
        fields: [
          {
            id: 'amount',
            dataset: 'orders',
            name: 'amount',
            description: 'amount',
            sourcePolicy: 'any-evidenced',
            outputPath: '/amount',
          },
        ],
      },
      'human',
    );
    const revision = await materials.service.publish(projectId, draft.draftId, 1, 'human');
    const executions = new ProjectExecutions(root, materials);
    const scope = { ...target, directory, url: 'https://fixture.test/' };
    const grant = await tasks.issue(scope, {
      origins: ['https://fixture.test'],
      pages: [{ pageId: target.pageId, targetId: target.targetId }],
      capabilities: ['execute', 'results-read', 'page-act'],
      durationMs: 60000,
      maxOperations: 100,
    });
    const run = {
      id: runId,
      ...target,
      controller: 'agent',
      execution: 'ready',
      store: { manifest: { kind: 'validate', executionStart: target } },
    };
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const studio = {
      instanceId,
      tasks,
      materials,
      executions,
      active: run,
      projects: [{ id: projectId }],
      required: () => run,
      state: () => ({ session: { ...target, pages: [target], selectedPageId: target.pageId } }),
      authorizedOperation: (
        body: { authorizationId: string },
        capability: TaskCapability,
        operation: (s: AbortSignal) => Promise<unknown>,
        signal?: AbortSignal,
      ) => tasks.run(body.authorizationId, capability, scope, operation, signal),
      serialized: (operation: () => Promise<unknown>) => operation(),
      browser: { runtime: run },
      assertExecutionStop: StudioCore.prototype.assertExecutionStop,
      stopRunner: vi.fn(),
      async validate(body: Data, { signal }: { signal: AbortSignal }) {
        if (object.parse(body.input).wait) {
          entered();
          return new Promise<never>((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
          );
        }
        const managed = await executions.begin({
          projectId,
          executionId,
          runId,
          directory,
          dependencyLockPath,
          pageId: target.pageId,
          environmentRef: 'synthetic',
          materialRevisionId: z.string().parse(body.materialRevisionId),
          materialContentHash: z.string().parse(body.materialContentHash),
          input: body.input,
          mode: z.literal('current-page-test').parse(body.executionMode),
        });
        try {
          const raw: ProtocolTransport = { send: () => {}, close: () => raw.onclose?.() };
          const worker = await startWorkflow({
            directory,
            dependencyLockPath,
            workerPath,
            targetId: target.targetId,
            input: body.input,
            transport: new GateTransport(raw),
            snapshotDirectory: managed.snapshotDirectory,
            execution: {
              binding: managed.binding,
              datasets: managed.datasets,
              saveStep: managed.saveStep,
            },
            beforeWorker: managed.prepared,
            startupSignal: signal,
            hooks: {
              checkpoint: async () => ({ id: 'fixture' }),
              emitData: async () => {},
              assertion: async () => {},
              progress: async () => {},
              requestHuman: async () => {},
              attachArtifact: async () => ({ id: 'fixture' }),
            },
          });
          const result = await worker.done;
          await managed.finish(result);
          run.execution = result.status;
          return { id: executionId, executionId, runId, status: result.status };
        } finally {
          await managed.close();
        }
      },
    };
    const api = await startApi({
      root,
      instanceId,
      dispatch: makeDispatch(studio as unknown as Studio),
    });
    onClose(() => api.close());
    const mcp = await connect(api.connectionFile, grant.authorizationId);
    onClose(mcp.close);
    const { call, read, finish } = mcp;
    const args = {
      ...target,
      materialRevisionId: revision.revisionId,
      materialContentHash: revision.contentHash,
      input: {},
      executionMode: 'current-page-test',
      idempotencyKey: 'run',
    };
    for (const invalid of [
      { materialRevisionId: '' },
      { materialContentHash: 'invalid' },
      { directory },
      { authorizationId: grant.authorizationId },
    ]) {
      await expect(
        call('execute', { ...args, ...invalid }).then(
          (r) => r.isError,
          () => true,
        ),
      ).resolves.toBe(true);
    }
    const stale = await read('execute', { ...args, generation: 1, idempotencyKey: 'stale' });
    expect((await finish(stale, 'failed')).error).toMatchObject({ status: 409 });
    const start = await read('execute', args);
    expect(start.accepted).toBe(true);
    const completed = await finish(start);
    expect(completed.result).toMatchObject({ executionId, status: 'completed' });
    const key = { projectId, executionId };
    expect(await read('execution', key)).toMatchObject({
      status: 'completed',
      counts: { datasets: 1 },
    });
    const sets = await read('execution_items', { ...key, collection: 'datasets' });
    const { attemptId, datasetId } = z.array(object).parse(sets.items)[0];
    const dataset = { ...key, attemptId, datasetId };
    const batches = await read('dataset_batches', dataset);
    const batchId = z.array(object).parse(batches.items)[0].batchId;
    const query = { ...dataset, batchId, limit: 1, fields: ['amount', 'missing'] };
    const first = await read('dataset_records', query);
    expect(first).toMatchObject({
      items: [{ value: { amount: null }, missingFields: ['missing'] }],
      outputTruncated: true,
    });
    expect(await read('dataset_records', { ...query, cursor: first.nextCursor })).toMatchObject({
      items: [{ value: { amount: 0 } }],
      outputTruncated: false,
    });
    expect(await call('dataset_records', { ...query, cursor: 'bad' })).toMatchObject({
      isError: true,
    });
    expect(await read('execution_reports', key)).toMatchObject({ items: [] });
    const assessment = await finish(
      await read('assess_execution', { ...key, idempotencyKey: 'assess' }),
    );
    const report = z
      .object({ reportId: z.uuid(), overall: z.enum(['pass', 'fail', 'inconclusive']) })
      .parse(assessment.result);
    expect(await read('execution_reports', key)).toMatchObject({
      items: [{ reportId: report.reportId }],
    });
    const reportQuery = { ...key, reportId: report.reportId };
    expect(await read('execution_report', reportQuery)).toMatchObject({
      overall: report.overall,
    });
    expect(report.overall).not.toBe('pass');
    expect(
      (await read('execution_report_items', { ...reportQuery, collection: 'requirements' })).items,
    ).toHaveLength(1);
    const ended = await read('execution_stop', { ...target, idempotencyKey: 'stop' });
    expect((await finish(ended, 'failed')).error).toMatchObject({ status: 409 });
    expect(studio.stopRunner).not.toHaveBeenCalled();
    const pending = await read('execute', {
      ...args,
      input: { wait: true },
      idempotencyKey: 'waiting',
    });
    await waiting;
    const cancel = await read('job_cancel', { jobId: pending.jobId });
    expect(cancel).toMatchObject({ cancellationRequested: true });
    await finish(pending, 'cancelled');
    tasks.revoke(grant.authorizationId);
    expect(await call('execution', key)).toMatchObject({ isError: true });
  });
});
