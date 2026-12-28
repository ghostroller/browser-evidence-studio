import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync, readFileSync, statSync } from 'node:fs';
import * as asar from '@electron/asar';
import { releaseEntrypoints, verifyReleaseAssetClosure } from './asset-closure.mjs';

const archive = process.argv[2];
if (!archive) throw new Error('Usage: node test/release/package-assets.mjs PATH_TO_APP_ASAR');
assert.ok(statSync(archive).isFile(), 'Packaged app.asar is required');
const entries = new Set(
  asar
    .listPackage(archive, { isPack: false })
    .map((item) => item.replace(/^[\\/]+/, '').replaceAll('\\', '/')),
);
const closure = verifyReleaseAssetClosure({
  entries,
  readFile: (file) => asar.extractFile(archive, file.replaceAll('/', path.sep)),
});
const resources = path.dirname(archive);
const external = [
  'browser-evidence-studio/SKILL.md',
  'browser-evidence-studio/references/api.md',
  'browser-evidence-studio/references/handoff.md',
  'browser-evidence-studio/references/explore.md',
  'browser-evidence-studio/references/validation.md',
  'browser-evidence-studio/references/workflow.md',
  'orders/package.json',
  'orders/pnpm-lock.yaml',
  'orders/pnpm-workspace.yaml',
  'orders/standalone.mjs',
  'orders/run.mjs',
  'orders/input.schema.json',
  'orders/output.schema.json',
  'portable-runner.mjs',
];
for (const file of external)
  assert.ok(statSync(path.join(resources, file)).isFile(), `External resource is missing: ${file}`);
const skillRoot = path.join(resources, 'browser-evidence-studio');
for (const file of external.filter(
  (item) => item.startsWith('browser-evidence-studio/') && item.endsWith('.md'),
)) {
  const source = path.join(resources, file);
  for (const [, link] of readFileSync(source, 'utf8').matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(link)) continue;
    const destination = path.resolve(path.dirname(source), decodeURIComponent(link));
    const relative = path.relative(skillRoot, destination);
    assert.ok(
      relative &&
        relative !== '..' &&
        !relative.startsWith(`..${path.sep}`) &&
        !path.isAbsolute(relative),
      `Packaged skill link leaves its resource directory: ${file} -> ${link}`,
    );
    assert.ok(statSync(destination).isFile(), `Packaged skill link is missing: ${file} -> ${link}`);
  }
}
assert.ok(
  !entries.has('examples/jd-account-export/run.mjs'),
  'Account example must not enter the application archive',
);
assert.ok(
  !entries.has('skills/browser-evidence-studio/SKILL.md'),
  'Agent skill should be externally readable after Studio exits',
);
assert.ok(
  !entries.has('examples/orders/standalone.mjs'),
  'Business script should be externally copyable',
);
assert.ok(
  ![...entries].some((file) => /^(?:output|docs|\.git|test)\//.test(file)),
  'Development evidence or source tests entered the release',
);
const packageJson = JSON.parse(asar.extractFile(archive, 'package.json').toString('utf8'));
assert.equal(packageJson.main, '.vite/build/index.js');
const workspace = path.resolve(import.meta.dirname, '../..');
// Packager strips packageManager from app.asar. Match the shipped runtime
// dependencies and lock bytes, and check the manager on the installable project.
const project = JSON.parse(readFileSync(path.join(workspace, 'package.json'), 'utf8'));
assert.deepEqual(packageJson.dependencies, project.dependencies);
assert.ok(entries.has('pnpm-lock.yaml'), 'Missing Studio runtime lock');
assert.ok(!entries.has('package-lock.json'), 'Unexpected npm runtime lock');
assert.deepEqual(
  asar.extractFile(archive, 'pnpm-lock.yaml'),
  readFileSync(path.join(workspace, 'pnpm-lock.yaml')),
  'Studio runtime lock differs from the checkout',
);
for (const name of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']) {
  assert.deepEqual(
    readFileSync(path.join(resources, 'orders', name)),
    readFileSync(path.join(workspace, 'examples/orders', name)),
    'Standalone dependency input differs: ' + name,
  );
}
for (const name of ['package-lock.json', 'node_modules']) {
  assert.ok(
    !existsSync(path.join(resources, 'orders', name)),
    'Unexpected standalone resource: ' + name,
  );
}
const example = JSON.parse(readFileSync(path.join(resources, 'orders/package.json'), 'utf8'));
assert.match(example.packageManager, /^pnpm@/);
assert.equal(example.packageManager, project.packageManager);
assert.ok(
  example.dependencies['puppeteer-core'] && example.dependencies.ajv,
  'Independent dependencies must be declared',
);
assert.doesNotMatch(
  readFileSync(path.join(resources, 'portable-runner.mjs'), 'utf8'),
  /(?:from|import\s*\()\s*['"](?:electron|puppeteer|vite|\.)/,
);
console.log(
  JSON.stringify({
    archive: path.resolve(archive),
    requiredFiles: releaseEntrypoints.length,
    closureFiles: closure.files.length,
    externalFiles: external.length,
    entries: entries.size,
    skill: path.join(resources, 'browser-evidence-studio/SKILL.md'),
    standalone: path.join(resources, 'orders/standalone.mjs'),
  }),
);
