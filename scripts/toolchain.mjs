import { spawn, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  acquireToolchainLease,
  buildManifestPath,
  sourceSnapshot,
  verifyBuildManifest,
  writeBuildManifest,
} from './toolchain-state.mjs';

const workspace = fileURLToPath(new URL('../', import.meta.url));
const operation = process.argv[2],
  extra = process.argv.slice(3);
const writers = new Set(['start', 'build', 'build-node', 'package', 'make', 'startup-dev']);
const readers = new Set(['start-workbench', 'start-node', 'desktop', 'script-inputs']);
if (!writers.has(operation) && !readers.has(operation))
  throw new Error('Unknown guarded toolchain operation.');
const lease = await acquireToolchainLease(workspace, {
  mode: writers.has(operation) ? 'write' : 'read',
});
/** @type {NodeJS.ProcessEnv} */
const env = { ...process.env, ...lease.env, BES_TOOLCHAIN_OPERATION: operation };
delete env.ELECTRON_RUN_AS_NODE;
const forge = path.join(workspace, 'node_modules/@electron-forge/cli/dist/electron-forge.js');
const vite = path.join(workspace, 'node_modules/vite/bin/vite.js');
/** @type {import('node:child_process').ChildProcess | undefined} */
let child;
/** @type {Error | undefined} */
let protectionLost;
const stopChild = () => {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32')
    spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
      windowsHide: true,
      stdio: 'ignore',
    });
  else child.kill('SIGTERM');
};
const unwatch = lease.onLost((error) => {
  protectionLost = error;
  stopChild();
});
const signal = () => stopChild();
process.on('SIGINT', signal);
process.on('SIGTERM', signal);
/** @param {string[]} args */
async function run(args) {
  if (protectionLost) throw protectionLost;
  const running = spawn(process.execPath, args, {
    cwd: workspace,
    env,
    stdio: 'inherit',
    windowsHide: true,
  });
  child = running;
  const code = await new Promise((resolve, reject) => {
    running.once('error', reject);
    running.once('close', (code, signal) => resolve(signal ? 1 : (code ?? 1)));
  });
  child = undefined;
  if (protectionLost) throw protectionLost;
  if (code !== 0) throw new Error('Guarded ' + operation + ' subprocess exited ' + code + '.');
}
try {
  if (['build', 'build-node', 'package', 'make'].includes(operation)) {
    if (extra.length) throw new Error(operation + ' accepts no arguments.');
    const target = operation === 'build-node' ? 'node' : 'electron';
    const sourcesBefore = sourceSnapshot(workspace);
    rmSync(buildManifestPath(workspace, target), { force: true });
    if (operation === 'build' || operation === 'build-node') {
      const directories =
        operation === 'build' ? ['.vite/build', '.vite/renderer/main_window'] : ['.vite/node'];
      for (const relative of directories) {
        const absolute = path.resolve(workspace, relative);
        if (!absolute.startsWith(path.resolve(workspace, '.vite') + path.sep))
          throw new Error('Invalid build output directory.');
        rmSync(absolute, { recursive: true, force: true });
      }
      const configs =
        operation === 'build-node'
          ? ['vite.node.config.ts', 'vite.standalone.config.ts']
          : [
              'vite.main.config.ts',
              'vite.preload.config.ts',
              'vite.renderer.config.ts',
              'vite.portable.config.ts',
            ];
      for (const config of configs) await run([vite, 'build', '--config', config]);
    } else await run([forge, operation]);
    const identity = writeBuildManifest(workspace, { target, sourcesBefore });
    console.log('Build identity: ' + identity.manifestPath + ' (' + identity.manifestSha256 + ')');
  } else if (operation === 'start') {
    if (extra.length) throw new Error('start accepts no arguments.');
    await run([forge, 'start']);
  } else if (operation === 'startup-dev')
    await run([
      path.join(workspace, 'test/desktop/launch.js'),
      '--startup-only',
      '--dev',
      ...extra,
    ]);
  else if (operation === 'start-workbench')
    await run([path.join(workspace, 'scripts/start-workbench.mjs'), ...extra]);
  else if (operation === 'script-inputs') {
    verifyBuildManifest(workspace, { target: 'node' });
    await run(['--test', path.join(workspace, 'test/release/script-inputs.test.mjs')]);
  } else if (operation === 'start-node')
    await run([path.join(workspace, '.vite/node/node-studio.js'), ...extra]);
  else {
    if (!extra.some((value) => value.startsWith('--executable=')))
      verifyBuildManifest(workspace, { target: 'electron' });
    await run([path.join(workspace, 'test/desktop/launch.js'), ...extra]);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Guarded toolchain failed.');
  process.exitCode = 1;
} finally {
  unwatch();
  lease.release();
  process.off('SIGINT', signal);
  process.off('SIGTERM', signal);
}
