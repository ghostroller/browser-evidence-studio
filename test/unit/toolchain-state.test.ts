import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'vitest';
import { build } from 'vite';
import { acquireToolchainLease, sourceSnapshot, verifyBuildManifest, writeBuildManifest, protectedBuildPlugin } from '../../scripts/toolchain-state.mjs';

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bes-toolchain-'));
  t.onTestFinished(async () => { assert(path.isAbsolute(root) && path.dirname(root) === os.tmpdir() && path.basename(root).startsWith('bes-toolchain-')); await rm(root, { recursive: true, force: true }); });
  await mkdir(path.join(root, 'src/renderer'), { recursive: true });
  await mkdir(path.join(root, 'scripts'));
  await writeFile(path.join(root, 'scripts/toolchain-lock-broker.mjs'), await readFile(path.resolve(import.meta.dirname, '../../scripts/toolchain-lock-broker.mjs')));
  for (const [name, text] of Object.entries({
    'package.json': '{"type":"module"}', 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
    'pnpm-workspace.yaml': 'nodeLinker: hoisted\n',
    'tsconfig.json': '{}', 'forge.config.ts': 'export default {}',
    'src/main.ts': 'backend v1', 'src/renderer/app.tsx': 'frontend v1',
    'scripts/build.mjs': 'build input',
  })) await writeFile(path.join(root, name), text);
  return root;
}
async function electronArtifacts(root: string) {
  for (const name of ['.vite/build/index.js', '.vite/build/preload.cjs', '.vite/build/runner-worker.js', '.vite/build/archive-worker.js', '.vite/build/portable-runner.mjs', '.vite/renderer/main_window/index.html', '.vite/renderer/main_window/assets/app.js', '.vite/renderer/main_window/assets/app.css']) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), 'actual synthetic bytes: ' + name);
  }
}
const emptyEnv = {};

test('shared runtime readers reject a writer and remain protected when the first reader leaves', async t => {
  const root = await fixture(t);
  const first = await acquireToolchainLease(root, { mode: 'read', env: emptyEnv });
  const second = await acquireToolchainLease(root, { mode: 'read', env: emptyEnv });
  try {
    await assert.rejects(acquireToolchainLease(root, { mode: 'write', env: emptyEnv }), /active build or runtime/);
    first.release();
    await new Promise(resolve => setTimeout(resolve, 50));
    await assert.rejects(acquireToolchainLease(root, { mode: 'write', env: emptyEnv }), /active build or runtime/);
  } finally { first.release(); second.release(); }
  await new Promise(resolve => setTimeout(resolve, 50));
  const writer = await acquireToolchainLease(root, { mode: 'write', env: emptyEnv });
  writer.release();
});

test('writer blocks unrelated readers but its child group retains protection after the parent leaves', async t => {
  const root = await fixture(t);
  const parent = await acquireToolchainLease(root, { mode: 'write', env: emptyEnv });
  const child = await acquireToolchainLease(root, { mode: 'read', env: parent.env });
  try {
    await assert.rejects(acquireToolchainLease(root, { mode: 'read', env: emptyEnv }), /active build or runtime/);
    parent.release();
    await new Promise(resolve => setTimeout(resolve, 50));
    await assert.rejects(acquireToolchainLease(root, { mode: 'write', env: emptyEnv }), /active build or runtime/);
  } finally { parent.release(); child.release(); }
});

test('direct mutating entry and an inherited lease from another worktree fail closed', async t => {
  const root = await fixture(t), other = await fixture(t);
  await assert.rejects(acquireToolchainLease(root, { mode: 'write', env: emptyEnv, inheritedOnly: true }), /guarded pnpm/);
  const lease = await acquireToolchainLease(root, { mode: 'read', env: emptyEnv });
  try { await assert.rejects(acquireToolchainLease(other, { mode: 'read', env: lease.env }), /different worktree/); }
  finally { lease.release(); }
});

test('full artifact manifest detects missing preload, renderer drift, and backend source drift', async t => {
  const root = await fixture(t);
  assert.throws(() => verifyBuildManifest(root, { target: 'electron' }), /missing or unreadable/);
  await electronArtifacts(root);
  const before = sourceSnapshot(root);
  const identity = writeBuildManifest(root, { target: 'electron', sourcesBefore: before });
  assert.equal(identity.manifest.artifacts.length, 8);
  await rm(path.join(root, '.vite/build/archive-worker.js'));
  assert.throws(() => verifyBuildManifest(root, { target: 'electron' }), /missing/);
  await electronArtifacts(root);
  await writeFile(path.join(root, 'src/renderer/app.tsx'), 'frontend v2');
  assert.throws(() => verifyBuildManifest(root, { target: 'electron' }), /stale/);
  const live = verifyBuildManifest(root, { target: 'electron', allowRendererChanges: true });
  assert.notEqual(live.frontendSourceSha256, identity.frontendSourceSha256);
  await writeFile(path.join(root, 'src/main.ts'), 'backend v2');
  assert.throws(() => verifyBuildManifest(root, { target: 'electron', allowRendererChanges: true }), /stale/);
  await writeFile(path.join(root, 'src/main.ts'), 'backend v1');
  await rm(path.join(root, '.vite/build/preload.cjs'));
  assert.throws(() => verifyBuildManifest(root, { target: 'electron', allowRendererChanges: true }), /missing/);
});

test('lock/config changes during a build cannot be published and artifact tampering cannot be accepted', async t => {
  const root = await fixture(t);
  await electronArtifacts(root);
  const before = sourceSnapshot(root);
  await writeFile(path.join(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n# changed\n");
  assert.throws(() => writeBuildManifest(root, { target: 'electron', sourcesBefore: before }), /changed while building/);
  writeBuildManifest(root, { target: 'electron' });
  await writeFile(path.join(root, '.vite/renderer/main_window/assets/app.css'), 'tampered asset');
  assert.throws(() => verifyBuildManifest(root, { target: 'electron' }), /artifacts differ/);
});

test.for(['pnpm-lock.yaml', 'pnpm-workspace.yaml'])('both builds require %s and refuse dependency drift even during HMR', async (name, t) => {
  const root = await fixture(t);
  await electronArtifacts(root);
  await mkdir(path.join(root, '.vite/node'), { recursive: true });
  await writeFile(path.join(root, '.vite/node/node-studio.js'), 'node app');
  await writeFile(path.join(root, '.vite/node/runner-worker.js'), 'worker');
  const targets = ['node', 'electron'] as const;
  for (const target of targets) writeBuildManifest(root, { target });
  await writeFile(path.join(root, name), '# changed\n');
  for (const target of targets)
    assert.throws(() => verifyBuildManifest(root, { target, allowRendererChanges: true }), /stale/);
  await rm(path.join(root, name));
  assert.throws(() => sourceSnapshot(root), /missing pnpm-/);
});

test('Node manifest binds worker and configuration and ordinary documentation does not invalidate it', async t => {
  const root = await fixture(t);
  await mkdir(path.join(root, '.vite/node'), { recursive: true });
  await writeFile(path.join(root, '.vite/node/node-studio.js'), 'node app');
  await writeFile(path.join(root, '.vite/node/runner-worker.js'), 'worker');
  const identity = writeBuildManifest(root, { target: 'node' });
  await writeFile(path.join(root, 'README.md'), 'documentation only');
  assert.equal(verifyBuildManifest(root, { target: 'node' }).manifestSha256, identity.manifestSha256);
  await writeFile(path.join(root, 'forge.config.ts'), 'changed build config');
  assert.throws(() => verifyBuildManifest(root, { target: 'node' }), /stale/);
  assert((await readFile(identity.manifestPath, 'utf8')).includes('runner-worker.js'));
});


test('direct Vite cannot clear a shared output without a writer lease but an independent output still builds', async t => {
  const root = await fixture(t);
  await writeFile(path.join(root, 'src/main.ts'), 'export const value = 1;');
  await mkdir(path.join(root, '.vite/build'), { recursive: true });
  const sentinel = path.join(root, '.vite/build/preserved.js');
  await writeFile(sentinel, 'live runtime bytes');
  const options = { root, configFile: false as const, logLevel: 'silent' as const, plugins: [await protectedBuildPlugin(root, 'build')],
    build: { outDir: '.vite/build', emptyOutDir: true, lib: { entry: path.join(root, 'src/main.ts'), formats: ['es' as const], fileName: 'app' } } };
  await assert.rejects(build(options), /guarded pnpm|different worktree/);
  assert.equal(await readFile(sentinel, 'utf8'), 'live runtime bytes');
  await build({ root, configFile: false, logLevel: 'silent', plugins: [await protectedBuildPlugin(root, 'build')], build: { outDir: 'output/independent', emptyOutDir: true, lib: { entry: path.join(root, 'src/main.ts'), formats: ['es'], fileName: 'app' } } });
  assert((await readFile(path.join(root, 'output/independent/app.js'), 'utf8')).includes('value'));
});

test('embedded desktop and fixture sources invalidate a build while standalone unit tests do not', async t => {
  const root = await fixture(t);
  await mkdir(path.join(root, 'test/desktop'), { recursive: true });
  await mkdir(path.join(root, 'test/fixtures'), { recursive: true });
  await mkdir(path.join(root, 'test/unit'), { recursive: true });
  await writeFile(path.join(root, 'test/desktop/journey.ts'), 'embedded test v1');
  await writeFile(path.join(root, 'test/fixtures/site.ts'), 'fixture v1');
  await electronArtifacts(root);
  writeBuildManifest(root, { target: 'electron' });
  await writeFile(path.join(root, 'test/unit/pure.test.ts'), 'unit only');
  verifyBuildManifest(root, { target: 'electron' });
  await writeFile(path.join(root, 'test/desktop/journey.ts'), 'embedded test v2');
  assert.throws(() => verifyBuildManifest(root, { target: 'electron' }), /stale/);
});

test('an otherwise completed protected command exits naturally and releases its OS lease', async t => {
  const root = await fixture(t);
  const helper = pathToFileURL(path.resolve(import.meta.dirname, '../../scripts/toolchain-state.mjs')).href;
  const child = spawn(process.execPath, ['--input-type=module', '-e', `const {acquireToolchainLease}=await import(${JSON.stringify(helper)}); await acquireToolchainLease(${JSON.stringify(root)},{mode:'write',env:{}}); console.log('protected command complete');`], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let output = '';
  child.stdout.on('data', bytes => { output += bytes.toString(); });
  const timeout = setTimeout(() => child.kill(), 3000);
  const result = await new Promise<{code:number|null;signal:NodeJS.Signals|null}>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  clearTimeout(timeout);
  assert.equal(result.code, 0); assert.equal(result.signal, null);
  assert.match(output, /protected command complete/);
  const next = await acquireToolchainLease(root, { mode: 'read', env: emptyEnv });
  next.release();
});
