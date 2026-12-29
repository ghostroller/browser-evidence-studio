import { expect, test } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createPackage } from '@electron/asar';
// @ts-expect-error The release checker is also an ordinary Node ESM entry.
import { verifyReleaseAssetClosure, releaseEntrypoints } from '../release/asset-closure.mjs';

function fixture() {
  return new Map<string, string>([
    ['.vite/build/index.js', "import './shared-main.js'; import('node:fs');"],
    ['.vite/build/shared-main.js', "export { value } from './nested.js';"],
    ['.vite/build/nested.js', 'export const value = 1;'],
    ['.vite/build/runner-worker.js', "const data = await import('./worker-data.js');"],
    ['.vite/build/archive-worker.js', "import 'node:sqlite';"],
    ['.vite/build/worker-data.js', 'export const data = 1;'],
    ['.vite/build/preload.cjs', "const shared = require('./preload-shared.cjs');"],
    ['.vite/build/preload-shared.cjs', 'module.exports = 1;'],
    ['.vite/build/portable-runner.mjs', 'export const run = () => {};'],
    ['.vite/renderer/main_window/index.html', '<script type="module" src="./assets/main.js"></script><link rel="stylesheet" href="./assets/main.css"><link rel="modulepreload" href="./assets/eager.js">'],
    ['.vite/renderer/main_window/assets/main.js', "import('./lazy.js'); const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=['assets/lazy.css'])))=>i.map(i=>d[i]);"],
    ['.vite/renderer/main_window/assets/main.css', '@import "./theme.css"; body { color: red; }'],
    ['.vite/renderer/main_window/assets/theme.css', 'body { background: white; }'],
    ['.vite/renderer/main_window/assets/eager.js', 'export const eager = 1;'],
    ['.vite/renderer/main_window/assets/lazy.js', 'export const lazy = 1;'],
    ['.vite/renderer/main_window/assets/lazy.css', 'body { opacity: 1; }'],
  ]);
}
function verify(files: Map<string, string>) {
  return verifyReleaseAssetClosure({ entries: new Set(files.keys()), readFile: (file: string) => Buffer.from(files.get(file)!) });
}
test('release checks HTML assets, dynamic chunks, preload maps and main/worker/preload relative dependencies', () => {
  const files = fixture();
  expect(verify(files).files).toEqual([...files.keys()].sort());
  expect(releaseEntrypoints).toContain('.vite/renderer/main_window/index.html');
});
test.each([
  '.vite/renderer/main_window/index.html', '.vite/renderer/main_window/assets/main.js',
  '.vite/renderer/main_window/assets/main.css', '.vite/renderer/main_window/assets/lazy.js',
  '.vite/renderer/main_window/assets/lazy.css', '.vite/renderer/main_window/assets/theme.css',
  '.vite/build/nested.js', '.vite/build/worker-data.js', '.vite/build/preload-shared.cjs',
  '.vite/build/archive-worker.js',
])('release rejects a missing reachable asset: %s', file => {
  const files = fixture(); files.delete(file);
  expect(() => verify(files)).toThrow('Packaged file is missing');
});
test.each([
  ['.vite/build/index.js', "import '../../private.js';"],
  ['.vite/build/runner-worker.js', "import('../../private.js');"],
  ['.vite/build/preload.cjs', "require('../../private.cjs');"],
  ['.vite/renderer/main_window/assets/main.js', "import '../../../build/index.js';"],
  ['.vite/renderer/main_window/index.html', '<script src="%2e%2e/%2e%2e/build/index.js"></script>'],
])('release rejects asset traversal in %s', (file, source) => {
  const files = fixture(); files.set(file, source);
  expect(() => verify(files)).toThrow('escapes its boundary');
});
test('release rejects absolute and remote renderer script URLs and empty dependency bytes', () => {
  const files = fixture(); files.set('.vite/renderer/main_window/index.html', '<script src="/assets/main.js"></script>');
  expect(() => verify(files)).toThrow('must be local');
  files.set('.vite/renderer/main_window/index.html', '<script src="https://example.invalid/main.js"></script>');
  expect(() => verify(files)).toThrow('must be local');
  const empty = fixture(); empty.set('.vite/build/nested.js', '');
  expect(() => verify(empty)).toThrow('Packaged file is empty');
});
test('string contents and comments that resemble imports do not invent dependencies', () => {
  const files = fixture(); files.set('.vite/build/nested.js', `const label = "import './missing.js'"; // require('./also-missing.cjs')\nexport { label };`);
  expect(() => verify(files)).not.toThrow();
});

test('invalid packaged JavaScript cannot hide a missing dependency behind parser recovery', () => {
  const files = fixture(); files.set('.vite/build/index.js', "import './missing.js'; export const broken = ;");
  expect(() => verify(files)).toThrow('Invalid packaged JavaScript');
});
test.each([
  'node_modules/.vite/deps/cached-runtime.js',
  'node_modules/.vite-temp/vite.config.timestamp.mjs',
  '.vite/vitest/results.json',
  'node_modules/package/node_modules/.vite/deps/cached-runtime.js',
  'node_modules/.vite',
  'node_modules/.modules.yaml',
  'node_modules/.pnpm-workspace-state-v1.json',
  'node_modules/.pnpm/lock.yaml',
  'node_modules/nested/node_modules/.pnpm',
  'node_modules/.bin/vite',
])('release rejects unreferenced development cache content: %s', file => {
  const files = fixture(); files.set(file, 'development cache');
  expect(() => verify(files)).toThrow('Development cache entered the release: ' + file);
});

test('release cache exclusions preserve normal production directories and output assets', () => {
  const files = fixture();
  for (const file of ['node_modules/vite/dist/index.js', 'node_modules/.vite-production/index.js', 'node_modules/package/templates/.vite/example.js', '.vite/build/vitest-runtime.js']) files.set(file, 'export const production = 1;');
  expect(() => verify(files)).not.toThrow();
});

test.each([
  { title: 'missing packaged chunk', mutate: (files: Map<string, string>) => files.delete('.vite/build/nested.js'), expected: 'Packaged file is missing: .vite/build/nested.js' },
  { title: 'unreferenced development cache', mutate: (files: Map<string, string>) => files.set('.vite/vitest/results.json', '{}'), expected: 'Development cache entered the release: .vite/vitest' },
])('the ordinary Node release command loads the ESM ASAR API and rejects $title', async ({ mutate, expected }) => {
  const root = await mkdtemp(path.join(tmpdir(), 'bes-release-assets-'));
  try {
    const files = fixture(); mutate(files);
    const source = path.join(root, 'source'), archive = path.join(root, 'app.asar');
    for (const [relative, contents] of files) {
      const file = path.join(source, relative);
      await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, contents);
    }
    await createPackage(source, archive);
    let failure: { code?: number; stderr?: string } | undefined;
    try { await promisify(execFile)(process.execPath, [path.resolve('test/release/package-assets.mjs'), archive], { windowsHide: true, timeout: 10_000 }); }
    catch (error) { failure = error as typeof failure; }
    expect(failure?.code).toBe(1);
    expect(failure?.stderr).toContain(expected);
  } finally {
    expect(path.dirname(path.resolve(root))).toBe(path.resolve(tmpdir()));
    expect(path.basename(root)).toMatch(/^bes-release-assets-/);
    await rm(root, { recursive: true, force: true });
  }
});
