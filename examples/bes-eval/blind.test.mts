import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { blind, frozenCollect } from './blind.mts';
import { evaluate, hash } from './run.mts';

const tutorial = join(import.meta.dirname, 'synthetic-tutorial.json');
async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'bes-blind-'));
  const root = join(dir, 'trial');
  const source = join(dir, 'submission.mjs');
  const call = (op: string, ...args: string[]) => blind([op, root, ...args]);
  const init = await call('prepare', tutorial, 'simulation', 'test fixture');
  return { dir, root, source, call, init };
}
test('only two inputs, no extras, edits or silent legacy defaults', async () => {
  const { dir, root, call, init } = await setup();
  const packet = join(root, 'packet');
  assert.deepEqual((await readdir(packet)).sort(), ['instructions.md', 'tutorial.json']);
  assert.equal(init.tutorial, hash(await readFile(tutorial)));
  assert.deepEqual(await readFile(join(packet, 'tutorial.json')), await readFile(tutorial));
  await assert.rejects(call('prepare', tutorial, 'simulation', 'second'), /EEXIST/);
  await assert.rejects(call('freeze'), /explicit/);
  await assert.rejects(call('test'), /freeze/);
  await assert.rejects(call('debug'), /freeze/);
  const bad = join(dir, 'bad.json');
  for (const added of [
    { answers: [] },
    { status: 'interrupted' },
    { schema: 'bes-review/1' },
    { steps: [{ locator: { answers: [] } }] },
    { responses: [{ fields: [{ path: 'x', value: { script: 'x' } }] }] },
    { transcript: [{ text: 'ok', start: 0, end: 1, corrected: 'review' }] },
    { transcript: [{ text: 'ok', start: 1, end: 0 }] },
  ]) {
    await writeFile(
      bad,
      JSON.stringify({ ...JSON.parse(await readFile(tutorial, 'utf8')), ...added }),
    );
    await assert.rejects(
      blind(['prepare', join(dir, 'other'), bad, 'simulation', 'test']),
      /raw sealed/,
    );
  }
  await writeFile(join(packet, 'instructions.md'), 'replaced');
  await assert.rejects(call('summary'), /Packet changed/);
  await writeFile(join(packet, 'old.mjs'), '');
  await assert.rejects(call('summary'), /contaminated/);
});
test('collect requires its own instructions, an explicit submission and an active intact trial', async () => {
  const { root, dir, source, call } = await setup();
  await writeFile(source, 'export async function collect() {}');
  await call('freeze', source);
  await assert.rejects(frozenCollect(root), /active frozen collect/);
  const other = join(dir, 'collect');
  const summary = await blind([
    'prepare-collect',
    other,
    tutorial,
    'simulation',
    'negative control',
  ]);
  assert.equal(summary.entry, 'collect');
  const brief = await readFile(join(other, 'packet', 'instructions.md'), 'utf8');
  assert.match(brief, /pages .*列表页总数.*整数/);
  assert.match(brief, /complete .*布尔值/);
  assert.match(brief, /expectedTotal .*订单总数.*整数/);
  assert.deepEqual((await readdir(join(other, 'packet'))).sort(), [
    'instructions.md',
    'tutorial.json',
  ]);
  await assert.rejects(frozenCollect(other), /active frozen collect/);
  await blind(['freeze', other, source]);
  const { frozen } = await frozenCollect(other);
  assert.deepEqual(frozen, await readFile(source));
  await blind(['stop', other, 'contaminated', 'input leaked']);
  await assert.rejects(frozenCollect(other), /active frozen collect/);
});
test('freeze before testing, prevent revision before score, detect changes', async () => {
  const { root, source, call } = await setup();
  await writeFile(source, 'throw Error("unexecuted")');
  await call('freeze', source);
  await assert.rejects(call('debug'), /before debugging/);
  await assert.rejects(call('freeze', source), /before any revision/);
  await writeFile(join(root, 'history', '1', 'run.mjs'), 'changed');
  await assert.rejects(call('test'), /Frozen script changed/);
});
test('unresolved business meaning stops before generating or running', async () => {
  const { call, source } = await setup();
  const stopped = await call('stop', 'business-ambiguity', '订单或商品粒度不明确，核对行数不同');
  assert.equal(stopped.firstResult, null);
  assert.equal(stopped.humanInterventions, 0);
  assert.equal(stopped.stop, 'business-ambiguity');
  for (const op of ['freeze', 'test', 'debug', 'human'])
    await assert.rejects(call(op, source), /stopped/);
});

test('a missing browser remains an environment failure and produces no usable scene', async () => {
  const { call, source } = await setup();
  await writeFile(source, 'export async function run() {}');
  await call('freeze', source);
  const browser = process.env.BROWSER_EXECUTABLE_PATH;
  delete process.env.BROWSER_EXECUTABLE_PATH;
  try {
    const first = await call('test');
    assert.deepEqual(first.firstResult?.failures, ['environment']);
    const observation = await call('debug');
    assert.equal(observation.lastDevelopment?.sceneAvailable, false);
    assert.deepEqual(observation.lastDevelopment.failures, ['environment']);
    assert.deepEqual(observation.firstResult, first.firstResult);
  } finally {
    if (browser !== undefined) process.env.BROWSER_EXECUTABLE_PATH = browser;
  }
});

test(
  'concurrent development and acceptance cannot share fixture rows',
  { skip: !process.env.BROWSER_EXECUTABLE_PATH },
  async () => {
    const input = {
      source: Buffer.from(`export async function run({page,input}){
      const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/orders'),
        page.goto(input.baseUrl+'/orders?variant='+input.variant)]);
      return (await response.json()).items[0].id;
    }`),
      prompt: Buffer.from('test'),
      tutorial: await readFile(tutorial),
      variant: 'duplicate',
    };
    const [acceptance, development] = await Promise.all([
      evaluate({ ...input, kind: 'blind' }),
      evaluate({ ...input, kind: 'development' }),
    ]);
    assert.match(String(acceptance.evidence.result), /^SYN-[1-9]\d\d$/);
    assert.equal(development.evidence.result, 'SYN-001');
    assert.equal(development.evidence.pass, null);
    assert.equal(acceptance.evidence.diagnosis, undefined);
  },
);

// Deliberately scripted repair, not a model. Uses only visible controls, observed
// responses and the current detail page. No access to fixture internals.
const candidate = (selector: string) => `
export async function run({page,input}) {
  const records = new Map();
  const load=async action=>{
    const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/orders'),action()]);
    const data=await response.json();
    await page.waitForFunction(n=>document.querySelector('#page-label')?.textContent==='第 '+n+' 页'&&document.querySelector('#api-state')?.textContent==='已就绪',{},data.page);
    for(const row of data.items)records.set(row.id,row);
    return data;
  };
  let data=await load(()=>page.goto(input.baseUrl+'/orders?variant='+input.variant));
  while(data.hasNext){
    const selector=${JSON.stringify(selector)};
    if(await page.$$eval(selector, nodes=>nodes.length)!==1)throw Error('pagination control missing');
    data=await load(()=>page.click(selector));
  }
  const orders=[...records.values()],details=[];
  for(const row of orders){
    await page.goto(input.baseUrl+'/orders/'+row.id+'?variant='+input.variant);
    const trackingId=await page.$eval('#tracking',node=>node.textContent);
    details.push({...row,trackingId:trackingId==='尚未发货'?null:trackingId});
  }
  return {orders,details,pagination:{complete:true,pages:data.page,expectedTotal:data.total}};
}`;

test(
  'fresh execution after repair preserves first failure and independent evidence',
  {
    skip: !process.env.BROWSER_EXECUTABLE_PATH,
  },
  async () => {
    const { source, root, call } = await setup();
    const file = (n: number, name = 'report.json') => join(root, 'history', String(n), name);
    await writeFile(source, candidate('#obsolete'));
    const { frozen } = await call('freeze', source);
    await writeFile(source, 'throw Error("modified submission")');
    const first = await call('test');
    assert.equal(first.firstResult?.pass, false);
    assert.deepEqual(first.firstResult?.failures, ['execution']);
    assert.equal(first.firstResult.script, frozen);
    const before = await readFile(file(2));
    const development = await call('debug');
    assert.equal(development.developmentRuns, 1);
    assert.equal(development.lastDevelopment?.sceneAvailable, true);
    assert.equal(development.lastDevelopment.number, 3);
    assert.equal(development.tests, 1);
    const scene = JSON.parse(await readFile(file(3, 'scene.json'), 'utf8')) as {
      failure: string;
      scene: { controls: { label: string; id: string; matches: number; disabled: boolean }[] };
    };
    assert.deepEqual(Object.keys(scene).sort(), [
      'executionId',
      'failure',
      'network',
      'scene',
      'script',
    ]);
    assert.equal(scene.failure, 'pagination control missing');
    const next = scene.scene.controls.filter(
      (c) => c.label === '下一页' && c.matches === 1 && !c.disabled,
    );
    assert.equal(next.length, 1);
    await writeFile(source, candidate('#' + next[0].id));
    await call('freeze', source);
    const repaired = await call('test');
    assert.equal(repaired.lastResult?.pass, true);
    assert.equal(repaired.humanInterventions, 0);
    assert.equal(repaired.revisions, 1);
    assert.deepEqual(repaired.firstResult, first.firstResult);
    assert.notEqual(repaired.lastResult.script, frozen);
    const again = await call('test');
    assert.equal(again.tests, 3);
    assert.equal(again.lastResult?.pass, true);
    assert.equal(again.lastResult.script, repaired.lastResult.script);
    const reports = await Promise.all(
      [2, 3, 5, 6].map(
        async (n) =>
          JSON.parse(await readFile(file(n), 'utf8')) as {
            executionId: string;
            dataset: string;
            pass: boolean | null;
          },
      ),
    );
    assert.equal(new Set(reports.map((r) => r.executionId)).size, 4);
    assert.equal(new Set(reports.map((r) => r.dataset)).size, 4);
    assert.equal(reports[1].pass, null);
    const noted = await call('human', '模拟介入，仅用于计数负控');
    assert.equal(noted.humanInterventions, 1);
    assert.deepEqual(await readFile(file(2)), before);
    const corrupted = root + '-damaged-copy';
    await cp(root, corrupted, { recursive: true, errorOnExist: true, force: false });
    await writeFile(join(corrupted, 'history', '2', 'report.json'), await readFile(file(5)));
    await assert.rejects(blind(['summary', corrupted]), /Report mismatch/);
  },
);
