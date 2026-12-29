import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { evaluate, hash } from './run.mts';

const brief = resolve(
  import.meta.dirname,
  '../../skills/browser-evidence-studio/references/blind.md',
);
const tutorialFields = new Set([
  'schema',
  'status',
  'runId',
  'goal',
  'steps',
  'responses',
  'transcript',
  'samplesIncluded',
  'transcriptIncluded',
  'unavailableClips',
  'warning',
  'association',
  'timeBasis',
]);
const modes = ['simulation', 'shared-agent', 'external-agent'];
const stops = ['business-ambiguity', 'contaminated', 'cancelled'];
// Allow only the current tutorial projection. Keep bytes intact and fail closed
// on additions, including review or answer keys nested under a step or sample.
const evidenceFields = new Set([
  'id',
  'time',
  'sequence',
  'pageId',
  'frameId',
  'generation',
  'route',
  'artifactRefs',
  'kind',
  'issue',
  'tag',
  'locator',
  'sampleIssue',
  'label',
  'captureStatus',
  'status',
  'method',
  'networkId',
  'beforeId',
  'afterId',
  'beforeNavigationId',
  'afterNavigationId',
  'state',
  'role',
  'nameHint',
  'nearby',
  'candidates',
  'selectors',
  'ambiguity',
  'attr',
  'value',
  'count',
  'eventId',
  'queryKeys',
  'sha256',
  'link',
  'fields',
  'truncated',
  'excluded',
  'emptyContainers',
  'path',
]);
function evidence(value: unknown, depth = 0): boolean {
  if (depth > 8) return false;
  if (Array.isArray(value)) return value.every((v) => evidence(v, depth + 1));
  return (
    !object(value) ||
    Object.entries(value).every(
      ([key, nested]) => evidenceFields.has(key) && evidence(nested, depth + 1),
    )
  );
}
function speech(value: unknown) {
  return (
    object(value) &&
    Object.keys(value).every((key) => ['start', 'end', 'text', 'nearby'].includes(key)) &&
    typeof value.text === 'string' &&
    typeof value.start === 'number' &&
    Number.isSafeInteger(value.start) &&
    typeof value.end === 'number' &&
    Number.isSafeInteger(value.end) &&
    value.end >= value.start &&
    (value.nearby === undefined || (Array.isArray(value.nearby) && value.nearby.every(note)))
  );
}
function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw Error(reason);
}
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function note(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 500;
}
async function bytes(path: string) {
  check((await lstat(path)).isFile(), 'Expected regular file');
  return readFile(path);
}
function json(buffer: Buffer) {
  const value: unknown = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
  check(object(value), 'Invalid record');
  return value;
}
function save(file: string, value: Buffer | object) {
  return writeFile(file, Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2), {
    flag: 'wx',
    mode: 0o600,
  });
}

async function prepare(root: string, file: string, mode: string, agent: string, collect: boolean) {
  check(modes.includes(mode) && note(agent), 'Expected generation mode and agent/configuration');
  const tutorial = await bytes(file);
  const t = json(tutorial);
  check(
    t.schema === 'bes-tutorial/1' &&
      t.status === 'sealed' &&
      note(t.runId) &&
      Array.isArray(t.steps) &&
      t.steps.every((s: unknown) => object(s) && evidence(s)) &&
      Array.isArray(t.responses) &&
      t.responses.every((s: unknown) => object(s) && evidence(s)) &&
      Object.entries(t).every(
        ([key, value]) =>
          tutorialFields.has(key) &&
          (['steps', 'responses', 'transcript'].includes(key) ||
            value === null ||
            typeof value !== 'object'),
      ) &&
      (t.transcript === undefined
        ? t.transcriptIncluded !== true
        : Array.isArray(t.transcript) &&
          t.transcript.every(speech) &&
          (!t.transcript.length || t.transcriptIncluded !== false)),
    'Expected raw sealed tutorial without additional material',
  );
  const prompt = await bytes(
    collect ? join(import.meta.dirname, 'collect-instructions.md') : brief,
  );
  await mkdir(root, { mode: 0o700 });
  const packet = join(root, 'packet');
  await mkdir(packet, { mode: 0o700 });
  await mkdir(join(root, 'history'), { mode: 0o700 });
  await save(join(packet, 'tutorial.json'), tutorial);
  await save(join(packet, 'instructions.md'), prompt);
  await save(join(root, 'trial.json'), {
    schema: 'bes-blind/1',
    id: randomUUID(),
    createdAt: new Date(),
    runId: t.runId,
    tutorial: hash(tutorial),
    prompt: hash(prompt),
    mode,
    ...(collect ? { entry: 'collect' } : {}),
    agent,
    cost: null,
  });
}

// Each command exclusively claims the next sequence number. An interrupted write
// leaves an incomplete directory and blocks further execution, never a new first try.
async function history(root: string) {
  const header = await bytes(join(root, 'trial.json'));
  const trial = json(header);
  const packet = join(root, 'packet');
  check(
    trial.schema === 'bes-blind/1' &&
      note(trial.id) &&
      note(trial.mode) &&
      modes.includes(trial.mode) &&
      note(trial.agent) &&
      (trial.entry === undefined || trial.entry === 'collect'),
    'Invalid trial',
  );
  check(
    (await lstat(packet)).isDirectory() &&
      (await readdir(packet)).sort().join('|') === 'instructions.md|tutorial.json',
    'Packet contaminated',
  );
  const tutorial = await bytes(join(packet, 'tutorial.json'));
  const prompt = await bytes(join(packet, 'instructions.md'));
  check(hash(tutorial) === trial.tutorial && hash(prompt) === trial.prompt, 'Packet changed');
  const base = join(root, 'history');
  const names = await readdir(base);
  let previous = hash(header);
  let frozen: Buffer | undefined;
  let tested = false;
  let revisions = 0;
  let developmentRuns = 0;
  let lastDevelopment: {
    number: number;
    runId: string;
    sceneAvailable: boolean;
    failures: unknown[];
  } | null = null;
  const interventions: string[] = [];
  const results: { pass: boolean; runId: string; script: string; failures: unknown[] }[] = [];
  let stop: string | undefined;
  for (let n = 1; n <= names.length; n++) {
    const dir = join(base, String(n));
    check(!stop && (await lstat(dir)).isDirectory(), 'Invalid history');
    const raw = await bytes(join(dir, 'event.json'));
    const item = json(raw);
    check(item.previous === previous && item.number === n, 'History changed');
    previous = hash(raw);
    if (item.action === 'freeze') {
      check(!frozen || tested, 'Untested version');
      frozen = await bytes(join(dir, 'run.mjs'));
      check(item.script === hash(frozen), 'Frozen script changed');
      tested = false;
      revisions++;
    } else if (item.action === 'test' || item.action === 'debug') {
      check(frozen && (item.action === 'test' || tested), 'Missing frozen first attempt');
      const rawReport = await bytes(join(dir, 'report.json'));
      const report = json(rawReport);
      const script = hash(frozen);
      check(
        hash(rawReport) === item.report &&
          report.script === script &&
          report.tutorial === trial.tutorial &&
          report.prompt === trial.prompt &&
          report.entry === trial.entry &&
          note(report.runId) &&
          Array.isArray(report.failures),
        'Report mismatch',
      );
      if (item.action === 'test') {
        check(
          report.kind === 'blind' && typeof report.pass === 'boolean',
          'Expected independent result',
        );
        tested = true;
        results.push({ pass: report.pass, runId: report.runId, script, failures: report.failures });
      } else {
        check(
          report.kind === 'development' &&
            report.pass === null &&
            hash(await bytes(join(dir, 'scene.json'))) === item.scene,
          'Invalid development observation',
        );
        developmentRuns++;
        lastDevelopment = {
          number: n,
          runId: report.runId,
          failures: report.failures,
          sceneAvailable: object(report.diagnosis) && object(report.diagnosis.scene),
        };
      }
    } else if (item.action === 'human' && note(item.reason)) interventions.push(item.reason);
    else if (item.action === 'stop' && note(item.reason) && stops.includes(item.reason))
      stop = item.reason;
    else throw Error('Invalid event');
  }
  const number = names.length + 1;
  const summary = {
    schema: trial.schema,
    id: trial.id,
    createdAt: trial.createdAt,
    runId: trial.runId,
    mode: trial.mode,
    entry: trial.entry,
    agent: trial.agent,
    tutorial: trial.tutorial,
    prompt: trial.prompt,
    cost: trial.cost,
    firstResult: results.at(0) ?? null,
    lastResult: results.at(-1) ?? null,
    tests: results.length,
    developmentRuns,
    lastDevelopment,
    revisions: Math.max(0, revisions - 1),
    humanInterventions: interventions.length,
    interventions,
    stop: stop ?? null,
    frozen: frozen ? hash(frozen) : null,
    awaitingTest: !!frozen && !tested,
  };
  return { summary, frozen, previous, number, dir: join(base, String(number)), prompt, tutorial };
}

export async function frozenCollect(root: string) {
  const { summary, frozen, prompt, tutorial } = await history(root);
  check(
    summary.entry === 'collect' && frozen && !summary.stop,
    'Expected an active frozen collect trial',
  );
  return { summary, frozen, prompt, tutorial };
}

export async function blind([action, path, ...args]: string[]) {
  check(path, 'Expected command and trial directory');
  const root = resolve(path);
  if (action === 'prepare' || action === 'prepare-collect') {
    check(args.length === 3, 'prepare NEW_DIR TUTORIAL MODE AGENT');
    await prepare(root, args[0], args[1], args[2], action === 'prepare-collect');
    return (await history(root)).summary;
  }
  const { summary, frozen, dir, number, previous, prompt, tutorial } = await history(root);
  if (action === 'summary' && !args.length) return summary;
  check(!summary.stop, 'Trial stopped');
  const claim = () => mkdir(dir, { mode: 0o700 });
  const record = (data: object) =>
    save(join(dir, 'event.json'), { action, number, previous, at: new Date(), ...data });
  if (action === 'freeze') {
    check(
      !summary.awaitingTest && args.length === 1,
      'Freeze one explicit script and test it before any revision',
    );
    const source = await bytes(args[0]);
    check(source.length && hash(source) !== summary.frozen, 'Empty or unchanged script');
    await claim();
    await save(join(dir, 'run.mjs'), source);
    await record({ script: hash(source) });
  } else if (action === 'human' || action === 'stop') {
    check(
      note(args[0]) &&
        (action === 'human'
          ? args.length === 1
          : stops.includes(args[0]) && args.length === 2 && note(args[1])),
      'Expected intervention note or stop category and reason',
    );
    await claim();
    await record({ reason: args[0], detail: args[1] });
  } else {
    check(
      (action === 'test' || action === 'debug') && frozen && args.length === 0,
      'Expected test or debug after freeze',
    );
    check(action === 'test' || !summary.awaitingTest, 'Test frozen version before debugging');
    await claim();
    const { evidence } = await evaluate({
      source: frozen,
      entry: summary.entry === 'collect' ? 'collect' : undefined,
      prompt,
      tutorial,
      variant: 'duplicate',
      kind: action === 'test' ? 'blind' : 'development',
    });
    const report = Buffer.from(JSON.stringify(evidence, null, 2));
    await save(join(dir, 'report.json'), report);
    const scene = evidence.diagnosis && Buffer.from(JSON.stringify(evidence.diagnosis, null, 2));
    if (scene) await save(join(dir, 'scene.json'), scene);
    await record({ report: hash(report), scene: scene && hash(scene) });
  }
  return (await history(root)).summary;
}

if (import.meta.main) {
  const summary = await blind(process.argv.slice(2));
  console.log(JSON.stringify(summary, null, 2));
  if (process.argv[2] === 'test' && !summary.lastResult?.pass) process.exitCode = 1;
  if (
    process.argv[2] === 'debug' &&
    (!summary.lastDevelopment?.sceneAvailable ||
      summary.lastDevelopment.failures.some((item) => item !== 'execution'))
  )
    process.exitCode = 1;
  if (summary.stop) process.exitCode = 2;
}
