import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { parseWorkflowManifest, type WorkflowManifest } from '@/contracts/workflow';
import { fingerprintWorkflow, loadWorkflow, resolveRegisteredFile } from '@/runner/fingerprint';
import { validateExecution, type ValidationInput } from '@/runner/validation';
import { GateTransport, type ProtocolTransport } from '@/runner/gate';
import { startWorkflow, type RunnerHooks } from '@/runner/manager';

const manifest: WorkflowManifest = {
  schemaVersion: 1, workflowId: 'test', entry: './run.mjs', exportName: 'run', driver: 'puppeteer',
  requirements: [{ id: 'orders', checkpointKey: 'orders', description: 'Complete identifiable orders', dataset: 'orders', rules: [
    { type: 'min-rows', count: 2 }, { type: 'required', field: 'tracking', allowNull: true },
    { type: 'unique', field: 'id' }, { type: 'field-type', field: 'id', valueType: 'string' },
    { type: 'same-entity', field: 'imageId', equalsField: 'id' }, { type: 'pagination-complete', minPages: 2 },
  ] }],
};
function execution(): ValidationInput {
  return {
    manifest: structuredClone(manifest), execution: 'completed', checkpoints: [{ id: 'cp-1', key: 'orders' }],
    datasets: [{ name: 'orders', origin: 'browser', sourceRefs: ['body-1'], records: [{ id: 'a', imageId: 'a', tracking: null }, { id: 'b', imageId: 'b', tracking: 't' }], pagination: { complete: true, pages: 2, terminalReason: 'API hasNext=false' } }], assertions: [],
    fingerprintBefore: { sha256: 'same', dependencyLockSha256: 'lock', files: [] },
    fingerprintAfter: { sha256: 'same', dependencyLockSha256: 'lock', files: [] }, knownSourceRefs: ['body-1'],
  };
}

test('full coverage, preserved null, identity and observed pagination can pass', () => {
  assert.equal(validateExecution(execution()).overall, 'pass');
});

test('wrong image entity, duplicate key, missing field and first-page-only result fail acceptance', () => {
  const cases: ((input: ValidationInput) => void)[] = [
    input => { (input.datasets[0].records[1] as Record<string, unknown>).imageId = 'a'; },
    input => { (input.datasets[0].records[1] as Record<string, unknown>).id = 'a'; },
    input => { delete (input.datasets[0].records[0] as Record<string, unknown>).tracking; },
    input => { input.datasets[0].records.length = 1; input.datasets[0].pagination = { complete: false, pages: 1, terminalReason: 'Stopped early' }; },
  ];
  for (const mutate of cases) { const input = execution(); mutate(input); assert.equal(validateExecution(input).overall, 'fail'); }
});

test('uncovered requirements and missing provenance cannot pass even when the script completes', () => {
  const missing = execution(); missing.checkpoints = [];
  assert.equal(validateExecution(missing).coverageVerdict, 'not-run');
  assert.notEqual(validateExecution(missing).overall, 'pass');
  const unknown = execution(); unknown.datasets[0].origin = 'node'; unknown.datasets[0].sourceRefs = ['invented-ref'];
  assert.equal(validateExecution(unknown).overall, 'inconclusive');
});

test('changed executed version or failed worker cannot inherit a historical pass', () => {
  const changed = execution(); changed.fingerprintAfter.sha256 = 'changed';
  assert.equal(validateExecution(changed).versionVerdict, 'fail');
  assert.equal(validateExecution(changed).overall, 'fail');
  const failed = execution(); failed.execution = 'interrupted';
  assert.equal(validateExecution(failed).executionVerdict, 'fail');
  assert.equal(validateExecution(failed).overall, 'fail');
  const unlocked = execution(); unlocked.fingerprintBefore.dependencyLockSha256 = null;
  assert.equal(validateExecution(unlocked).overall, 'inconclusive');
});

test('manifest rejects unknown data rules and duplicate requirement identity', () => {
  const invalid = structuredClone(manifest) as unknown as { requirements: Record<string, unknown>[] };
  invalid.requirements[0].rules = [{ type: 'execute', command: 'click' }];
  assert.throws(() => parseWorkflowManifest(invalid), /Unknown data rule/);
  const duplicates = structuredClone(manifest); duplicates.requirements.push(duplicates.requirements[0]);
  assert.throws(() => parseWorkflowManifest(duplicates), /Duplicate requirement/);
});

test('fingerprint includes source, build, config and lock; entries cannot escape registered root', async () => {
  const temp = await mkdtemp(path.join(tmpdir(), 'bes-workflow-'));
  try {
    const directory = path.join(temp, 'registered'); await mkdir(directory); await mkdir(path.join(directory, 'dist'));
    await writeFile(path.join(directory, 'workflow.json'), JSON.stringify(manifest));
    await writeFile(path.join(directory, 'run.mjs'), 'export const run = async () => {};');
    await writeFile(path.join(directory, 'dist', 'run.js'), 'export const built = true;');
    await writeFile(path.join(directory, 'config.json'), '{"variant":"a"}');
    await writeFile(path.join(directory, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\nimporters:\n  .: {}\n");
    await writeFile(path.join(temp, 'outside.mjs'), 'export const run = async () => {};');
    const first = await fingerprintWorkflow(directory);
    assert.equal(first.files.length, 5);
    assert.ok(first.dependencyLockSha256);
    assert.equal((await loadWorkflow(directory)).entryPath, await realpath(path.join(directory, 'run.mjs')));
    await writeFile(path.join(directory, 'config.json'), '{"variant":"b"}');
    assert.notEqual((await fingerprintWorkflow(directory)).sha256, first.sha256);
    await assert.rejects(resolveRegisteredFile(directory, '../outside.mjs'), /outside/);
  } finally {
    assert.equal(await realpath(path.dirname(temp)), await realpath(tmpdir()));
    assert.ok(path.basename(temp).startsWith('bes-workflow-'));
    await rm(temp, { recursive: true, force: true });
  }
});

const hooks: RunnerHooks = {
  checkpoint: async key => ({ id: `cp-${key}` }),
  emitData: async () => {}, attachArtifact: async name => ({ id: `artifact-${name}` }),
  assertion: async () => {}, requestHuman: async () => {}, progress: async () => {},
};

async function withWorker(script: string, run: (directory: string, workerPath: string, transport: GateTransport, raw: ProtocolTransport) => Promise<void>, standalone = false): Promise<void> {
  const directory = await mkdtemp(path.join(tmpdir(), 'bes-runner-'));
  try {
    if (!standalone) await writeFile(path.join(directory, 'workflow.json'), JSON.stringify({ ...manifest, humanPoints: [{ id: 'confirm', description: 'Explicit synthetic confirmation' }] }));
    await writeFile(path.join(directory, 'run.mjs'), 'export const run = async () => {};');
    await writeFile(path.join(directory, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\nimporters:\n  .: {}\n");
    const workerPath = path.join(directory, 'test-worker.mjs');
    await writeFile(workerPath, script);
    const raw: ProtocolTransport = { send: () => {}, close: () => raw.onclose?.() };
    await run(directory, workerPath, new GateTransport(raw), raw);
  } finally {
    assert.equal(await realpath(path.dirname(directory)), await realpath(tmpdir()));
    assert.ok(path.basename(directory).startsWith('bes-runner-'));
    await rm(directory, { recursive: true, force: true });
  }
}

test('standalone execution skips v1 placeholders without weakening workflow or version checks', async () => {
  await withWorker(`
    import { parentPort } from 'node:worker_threads';
    parentPort.once('message', () => parentPort.close());
    parentPort.postMessage({type:'complete',output:{count:2},nodeVersion:process.versions.node});
  `, async (directory, workerPath, transport) => {
    const result = await (await startWorkflow({directory,workerPath,transport,targetId:'explicit-target',input:{},hooks,dependencyLockPath:path.join(directory,'pnpm-lock.yaml')})).done;
    assert.equal(result.status,'completed');
    assert.equal(result.fingerprintBefore.standalone,'run.mjs');
    assert.equal(parseWorkflowManifest(result.manifest).requirements[0].id,'development');
    assert.deepEqual(result.validation.requirements,[]);
    assert.equal(result.validation.coverageVerdict,'not-run');
    assert.equal(result.validation.assertionVerdict,'not-run');
    assert.equal(result.validation.overall,'not-run');
    const replay = {...result,execution:result.status,knownSourceRefs:[]};
    assert.equal(validateExecution({...replay,execution:'cancelled'}).overall,'fail');
    assert.equal(validateExecution({...replay,fingerprintAfter:{...result.fingerprintAfter,sha256:'changed'}}).overall,'fail');
    assert.equal(validateExecution({...replay,fingerprintBefore:{...result.fingerprintBefore,dependencyLockSha256:null}}).overall,'inconclusive');
    const declared=execution();
    declared.manifest.workflowId=result.manifest.workflowId;
    assert.equal(validateExecution(declared).requirements[0].id,'orders');
    assert.throws(()=>parseWorkflowManifest({...result.manifest,requirements:[]}),/Invalid workflow/);
  },true);
});

test('standalone worker cannot submit a legacy checkpoint',async()=>{
  await withWorker(`
    import { parentPort } from 'node:worker_threads';
    parentPort.postMessage({type:'reporter',id:1,method:'checkpoint',args:['development']});
    setInterval(()=>{},100);
  `,async(directory,workerPath,transport)=>{
    const checkpoint=vi.fn(hooks.checkpoint);
    const result=await (await startWorkflow({directory,workerPath,transport,targetId:'explicit-target',input:{},hooks:{...hooks,checkpoint}})).done;
    assert.equal(result.status,'failed');
    assert.equal(checkpoint.mock.calls.length,0);
    assert.match(result.error??'',/Standalone scripts/);
  },true);
});

test('legacy schema files still reject invalid input before launch and invalid output before completion',async()=>{
  await withWorker(`
    import { parentPort } from 'node:worker_threads';
    parentPort.postMessage({type:'complete',output:'bad',nodeVersion:process.versions.node});
    setInterval(()=>{},100);
  `,async(directory,workerPath,transport)=>{
    await writeFile(path.join(directory,'workflow.json'),JSON.stringify({...manifest,inputSchema:'number.json',outputSchema:'number.json'}));
    await writeFile(path.join(directory,'number.json'),JSON.stringify({type:'number'}));
    const options={directory,workerPath,transport,targetId:'explicit-target',hooks};
    await assert.rejects(startWorkflow({...options,input:'bad'}),/input violates schema/);
    const result=await (await startWorkflow({...options,input:1})).done;
    assert.equal(result.status,'failed');
    assert.match(result.error??'',/Output violates schema/);
    assert.equal(result.validation.overall,'fail');
  });
});

test('a real worker exiting without completion cannot produce a validation pass', async () => {
  await withWorker('process.exit(0);', async (directory, workerPath, transport) => {
    const handle = await startWorkflow({ directory, workerPath, transport, targetId: 'explicit-target', input: {}, hooks });
    const result = await handle.done;
    assert.equal(result.status, 'interrupted');
    assert.equal(result.validation.overall, 'fail');
    assert.match(result.error ?? '', /without completion/);
    assert.equal(transport.snapshot().state, 'closed');
  });
});

test('cancellation stops a busy worker before resolving, retaining a failed acceptance result', async () => {
  await withWorker('setInterval(() => {}, 100);', async (directory, workerPath, transport) => {
    const handle = await startWorkflow({ directory, workerPath, transport, targetId: 'explicit-target', input: {}, hooks });
    await handle.cancel('Synthetic forced takeover');
    const result = await handle.done;
    assert.equal(result.status, 'cancelled');
    assert.equal(result.validation.overall, 'fail');
    assert.equal(transport.snapshot().state, 'closed');
  });
});

test('cancelling during checkpoint capture aborts the hook and drains pending reports without reopening the gate', { timeout: 6000 }, async t => {
  await withWorker(`
    import { parentPort } from 'node:worker_threads';
    parentPort.postMessage({ type:'reporter', id:1, method:'checkpoint', args:['orders', { title:'Pending synthetic checkpoint' }] });
    setInterval(() => {}, 100);
  `, async (directory, workerPath, transport) => {
    const resume = vi.spyOn(transport, 'resume');
    t.onTestFinished(() => resume.mockRestore());
    let entered!: () => void;
    const hookEntered = new Promise<void>(resolve => { entered = resolve; });
    let releaseForCleanup: (() => void) | undefined;
    let checkpointSignal: AbortSignal | undefined;
    let abortObserved = false;
    let hookSettled = false;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const handle = await startWorkflow({ directory, workerPath, transport, targetId: 'explicit-target', input: {}, maxDurationMs: 4000, hooks: {
      ...hooks, checkpoint: async (_key, _details, signal) => {
        assert.ok(signal, 'Checkpoint capture must receive the runner cancellation signal');
        checkpointSignal = signal;
        assert.equal(signal.aborted, false);
        assert.equal(transport.snapshot().state, 'quiesced');
        let onAbort!: () => void;
        try {
          await new Promise<void>((_resolve, reject) => {
            onAbort = () => { abortObserved = true; reject(signal.reason); };
            releaseForCleanup = () => reject(new Error('Release a stuck checkpoint after test failure'));
            signal.addEventListener('abort', onAbort, { once: true });
            entered();
          });
          return { id: 'must-not-accept-an-aborted-checkpoint' };
        } finally {
          signal.removeEventListener('abort', onAbort);
          hookSettled = true;
        }
      },
    } });
    try {
      await Promise.race([
        hookEntered,
        handle.done.then(result => { throw new Error(`Worker ended before reaching checkpoint capture: ${result.error}`); }),
      ]);
      await Promise.race([
        handle.cancel('User cancelled during checkpoint capture'),
        new Promise<never>((_resolve, reject) => { deadline = setTimeout(() => reject(new Error('Cancellation remained blocked on outstanding checkpoint reports')), 2000); }),
      ]);
      const result = await handle.done;
      assert.equal(abortObserved, true);
      assert.equal(hookSettled, true, 'Cancel must wait for the outstanding reporter operation to settle');
      assert.equal(checkpointSignal?.aborted, true);
      assert.match(String(checkpointSignal?.reason), /User cancelled during checkpoint capture/);
      assert.equal(result.status, 'cancelled');
      assert.equal(result.validation.executionVerdict, 'fail');
      assert.equal(result.validation.overall, 'fail');
      assert.deepEqual(result.checkpoints, [], 'An aborted checkpoint cannot count as covered');
      assert.equal(resume.mock.calls.length, 0, 'Cancellation must never briefly reopen browser operations');
      assert.equal(transport.snapshot().state, 'closed');
    } finally {
      if (deadline) clearTimeout(deadline);
      releaseForCleanup?.();
      await handle.cancel('Test cleanup');
    }
  });
});

test('human assistance timeout is a failure and never resumes the operation connection', async () => {
  await withWorker(`
    import { parentPort } from 'node:worker_threads';
    parentPort.postMessage({ type:'reporter', id:1, method:'requestHuman', args:[{ id:'confirm', instructions:'Confirm synthetic page', timeoutMs:15, completionCheck:{selector:'#confirmed'} }] });
    setInterval(() => {}, 100);
  `, async (directory, workerPath, transport) => {
    let humanOpened = false;
    const handle = await startWorkflow({ directory, workerPath, transport, targetId: 'explicit-target', input: {}, hooks: {
      ...hooks, requestHuman: async () => {
        assert.equal(transport.snapshot().state, 'quiesced'); humanOpened = true;
        await new Promise<void>(() => {});
      },
    } });
    const result = await handle.done;
    assert.equal(humanOpened, true);
    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /timed out/);
    assert.equal(result.humanAttempts[0].status, 'failed');
    assert.equal(transport.snapshot().state, 'closed');
  });
});

test('a timer command during a human window terminates the worker and records failed acceptance', async () => {
  await withWorker(`
    import { parentPort } from 'node:worker_threads';
    parentPort.postMessage({ type:'reporter', id:1, method:'requestHuman', args:[{ id:'confirm', instructions:'Confirm synthetic page', timeoutMs:1000, completionCheck:{selector:'#confirmed'} }] });
    setTimeout(() => parentPort.postMessage({type:'cdp.send', message:JSON.stringify({id:2,method:'Input.dispatchMouseEvent',params:{type:'mousePressed',x:1,y:1}})}), 25);
    setInterval(() => {}, 100);
  `, async (directory, workerPath, transport) => {
    const handle = await startWorkflow({ directory, workerPath, transport, targetId: 'explicit-target', input: {}, hooks: {
      ...hooks, requestHuman: async () => { await new Promise<void>(() => {}); },
    } });
    const result = await handle.done;
    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /control was revoked/);
    assert.match(result.error ?? '', /Input\.dispatchMouseEvent; gate=quiesced/);
    assert.equal(transport.snapshot().rejectedCommands, 1);
    assert.equal(transport.snapshot().state, 'closed');
    assert.equal(result.validation.overall, 'fail');
  });
});

test('worker cleanup before its failure message must preserve the original workflow error', async () => {
  await withWorker(`
    import { parentPort } from 'node:worker_threads';
    parentPort.postMessage({type:'cdp.close'});
    parentPort.postMessage({type:'failed',error:'synthetic original failure',name:'TimeoutError',stack:'TimeoutError: synthetic original failure',nodeVersion:process.versions.node});
    setInterval(() => {}, 100);
  `, async (directory, workerPath, transport) => {
    const result = await (await startWorkflow({directory,workerPath,transport,targetId:'explicit-target',input:{},hooks})).done;
    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /synthetic original failure/);
    assert.equal(result.errorSource, 'worker');
    assert.match(result.errorStack ?? '', /TimeoutError/);
    assert.equal(result.operationTransportClose?.trigger, 'worker');
    assert.equal(result.validation.overall, 'fail');
  });
});

test('worker disconnect without an outcome is bounded and never becomes a pass', async () => {
  await withWorker(`
    import { parentPort } from 'node:worker_threads';
    parentPort.postMessage({type:'cdp.close'});
    setInterval(() => {}, 100);
  `, async (directory, workerPath, transport) => {
    const result = await (await startWorkflow({directory,workerPath,transport,targetId:'explicit-target',input:{},hooks,maxDurationMs:5000})).done;
    assert.equal(result.status, 'failed');
    assert.equal(result.errorSource, 'worker-disconnect');
    assert.match(result.error ?? '', /without reporting its outcome/);
    assert.equal(result.validation.overall, 'fail');
    assert.equal(result.operationTransportClose?.transport.source, 'local');
  });
});

test('remote transport failure retains close identity and fails without waiting for worker cleanup', async () => {
  await withWorker(`
    import { parentPort } from 'node:worker_threads';
    parentPort.postMessage({type:'started',nodeVersion:process.versions.node});
    setInterval(() => {}, 100);
  `, async (directory, workerPath, transport, raw) => {
    const result = await (await startWorkflow({directory,workerPath,transport,targetId:'explicit-target',input:{},hooks,
      onStarted:async()=>{raw.onclose?.({source:'remote',occurredAt:new Date().toISOString(),code:1008,reason:'synthetic peer rejection'});}
    })).done;
    assert.equal(result.status, 'failed');
    assert.equal(result.errorSource, 'transport');
    assert.match(result.error ?? '', /code=1008/);
    assert.equal(result.operationTransportClose?.trigger, 'transport');
    assert.equal(result.operationTransportClose?.transport.reason, 'synthetic peer rejection');
  });
});

test('late worker errors during termination cannot replace cancellation or the first transport failure', async t => {
  const terminate=Worker.prototype.terminate;
  const terminateSpy = vi.spyOn(Worker.prototype,'terminate').mockImplementation(function(this:Worker){
    this.emit('error',new Error('synthetic late worker cleanup error'));
    return terminate.call(this);
  });
  t.onTestFinished(() => terminateSpy.mockRestore());
  await withWorker('setInterval(() => {}, 100);',async(directory,workerPath,transport)=>{
    const handle=await startWorkflow({directory,workerPath,transport,targetId:'explicit-target',input:{},hooks});
    await handle.cancel('original cancellation');
    const result=await handle.done;
    assert.equal(result.status,'cancelled');assert.equal(result.error,'original cancellation');
  });
  await withWorker(`
    import { parentPort } from 'node:worker_threads';
    parentPort.postMessage({type:'started',nodeVersion:process.versions.node});
    setInterval(() => {}, 100);
  `,async(directory,workerPath,transport,raw)=>{
    const result=await(await startWorkflow({directory,workerPath,transport,targetId:'explicit-target',input:{},hooks,
      onStarted:async()=>{raw.onclose?.({source:'remote',occurredAt:new Date().toISOString(),code:1006});}
    })).done;
    assert.equal(result.errorSource,'transport');assert.match(result.error??'',/code=1006/);
  });
});

test('header input is enforced before worker launch and reported as passed to worker',async()=>{
 await withWorker(`import {workerData,parentPort} from 'node:worker_threads';
 parentPort.postMessage({type:'started',nodeVersion:process.versions.node});
 parentPort.postMessage({type:'complete',nodeVersion:process.versions.node,output:workerData.input});`,async(directory,workerPath,transport)=>{
 await writeFile(path.join(directory,'run.mjs'),'// ==BES==\n// @version 1\n// @param year {"type":"integer","required":true,"enum":[2024,2025]}\n// @param flag {"type":"boolean","default":false}\n// ==/BES==');
 const options={directory,workerPath,transport,targetId:'explicit-target',hooks};
 await assert.rejects(startWorkflow({...options,input:{}}),/year/);
 await assert.rejects(startWorkflow({...options,input:{year:'2024'}}),/integer/);
 await assert.rejects(startWorkflow({...options,input:{year:2025},expectedFingerprint:'stale'}),/刷新/);
 const result=await(await startWorkflow({...options,input:{year:2025}})).done;
 assert.deepEqual(result.output,{flag:false,year:2025});
 assert.deepEqual(result.parameters?.input,result.output);
 assert.deepEqual(result.parameters?.defaulted,['flag']);
 assert.equal(result.inputSha256,result.parameters?.inputSha256);
 });
});
