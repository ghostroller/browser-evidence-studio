import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

/** @typedef {import('./toolchain-state.d.mts').BuildFile} BuildFile */
/** @typedef {import('./toolchain-state.d.mts').BuildManifest} BuildManifest */
/** @typedef {import('./toolchain-state.d.mts').BuildIdentity} BuildIdentity */
/** @typedef {import('./toolchain-state.d.mts').ToolchainLease} ToolchainLease */
/** @typedef {'electron' | 'node'} BuildTarget */
/** @typedef {'read' | 'write'} LeaseMode */
/** @param {unknown} value @returns {value is Record<string, unknown>} */
const record = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** @param {unknown} value @returns {value is BuildFile} */
const buildFile = (value) =>
  record(value) &&
  typeof value.path === 'string' &&
  typeof value.sha256 === 'string' &&
  Number.isSafeInteger(value.bytes) &&
  Number(value.bytes) >= 0;
/** @param {import('node:crypto').BinaryLike} bytes */
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
/** @param {string} value */
const slash = (value) => value.split(path.sep).join('/');
/** @param {string} workspace */
function canonicalWorkspace(workspace) {
  const resolved = realpathSync(path.resolve(workspace));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}
/** @param {string} workspace */
export function checkoutAuthority(workspace) {
  const key = digest(canonicalWorkspace(workspace));
  return { key, port: 41000 + (parseInt(key.slice(0, 8), 16) % 20000) };
}
/** @param {{key:string, port:number}} authority @param {LeaseMode} mode @param {string} [join] @returns {Promise<ToolchainLease>} */
function connectLease(authority, mode, join) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port: authority.port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('Checkout lease coordinator did not confirm ownership.'));
    }, 2000);
    let text = '',
      confirmed = false;
    socket.once('connect', () =>
      socket.write(JSON.stringify({ key: authority.key, mode, ...(join ? { join } : {}) }) + '\n'),
    );
    socket.on('error', (error) => {
      if (!confirmed) {
        clearTimeout(timer);
        reject(error);
      }
    });
    socket.on('data', (bytes) => {
      if (confirmed) return;
      text += bytes.toString('utf8');
      if (text.length > 4096) {
        clearTimeout(timer);
        socket.destroy();
        reject(new Error('Invalid checkout lease response.'));
        return;
      }
      if (!text.includes('\n')) return;
      clearTimeout(timer);
      /** @type {unknown} */
      let response;
      try {
        response = JSON.parse(text.slice(0, text.indexOf('\n')));
      } catch {
        socket.destroy();
        reject(new Error('Invalid checkout lease response.'));
        return;
      }
      if (
        !record(response) ||
        response.error ||
        response.key !== authority.key ||
        (response.mode !== 'read' && response.mode !== 'write') ||
        typeof response.token !== 'string'
      ) {
        socket.destroy();
        reject(
          new Error(
            record(response) && response.error
              ? String(response.error)
              : 'Checkout lease authority mismatch; another service may own its port.',
          ),
        );
        return;
      }
      confirmed = true;
      // The lease protects actual process lifetime without keeping a completed
      // Forge/Vite command alive solely for its guard connection.
      socket.unref();
      let released = false;
      /** @type {Error | undefined} */
      let loss;
      /** @type {Set<(error: Error) => void>} */
      const listeners = new Set();
      /** @param {Error} error */
      const lost = (error) => {
        if (!released && !loss) {
          loss = error;
          for (const listener of listeners) listener(error);
        }
      };
      socket.on('error', (error) => lost(error));
      socket.once('close', () =>
        lost(new Error('Checkout build protection was lost; stop this owned operation.')),
      );
      resolve({
        mode: response.mode,
        env: { BES_TOOLCHAIN_LEASE: JSON.stringify({ ...authority, token: response.token }) },
        onLost(listener) {
          listeners.add(listener);
          if (loss) listener(loss);
          return () => listeners.delete(listener);
        },
        release() {
          released = true;
          socket.destroy();
        },
      });
    });
    socket.once('close', () => {
      if (!confirmed) {
        clearTimeout(timer);
        reject(new Error('Checkout lease coordinator closed before confirmation.'));
      }
    });
  });
}
/** An OS-backed shared-reader/exclusive-writer lease. The separate coordinator
 * survives an initiating reader while other readers still hold connections. */
/** @param {string} workspace @param {{mode?: LeaseMode, env?:NodeJS.ProcessEnv, inheritedOnly?:boolean}} [options] @returns {Promise<ToolchainLease>} */
export async function acquireToolchainLease(
  workspace,
  { mode = 'read', env = process.env, inheritedOnly = false } = {},
) {
  if (!['read', 'write'].includes(mode)) throw new Error('Invalid checkout lease mode.');
  const authority = checkoutAuthority(workspace);
  if (env.BES_TOOLCHAIN_LEASE) {
    /** @type {unknown} */
    let inherited;
    try {
      inherited = JSON.parse(env.BES_TOOLCHAIN_LEASE);
    } catch {
      throw new Error('Malformed inherited checkout lease.');
    }
    if (
      !record(inherited) ||
      inherited.key !== authority.key ||
      inherited.port !== authority.port ||
      typeof inherited.token !== 'string'
    )
      throw new Error('Inherited checkout lease belongs to a different worktree.');
    return connectLease(authority, mode, inherited.token);
  }
  if (inheritedOnly)
    throw new Error('Use the guarded pnpm toolchain entry; direct Forge/Vite mutation is refused.');
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      return await connectLease(authority, mode);
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ECONNREFUSED'))
        throw error;
      if (attempt === 0) {
        const broker = path.join(workspace, 'scripts/toolchain-lock-broker.mjs');
        if (!existsSync(broker))
          throw new Error(
            'Checkout lease coordinator script is missing; restore the checkout before running its toolchain.',
          );
        const child = spawn(process.execPath, [broker, authority.key, String(authority.port)], {
          detached: true,
          windowsHide: true,
          stdio: 'ignore',
          env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
        });
        child.once('error', () => {});
        child.unref();
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw new Error('Checkout lease coordinator could not start.');
}
/** @param {string} workspace @param {string} relative @returns {BuildFile[]} */
function filesBelow(workspace, relative) {
  const directory = path.join(workspace, relative);
  if (!existsSync(directory)) throw new Error('Required build path is missing: ' + relative);
  /** @type {BuildFile[]} */
  const result = [];
  /** @param {string} folder @param {string} prefix */
  const visit = (folder, prefix) => {
    for (const entry of readdirSync(folder).sort()) {
      const absolute = path.join(folder, entry),
        name = slash(path.join(prefix, entry)),
        stat = lstatSync(absolute);
      if (stat.isSymbolicLink())
        throw new Error('Build identity does not follow symlinks: ' + name);
      if (stat.isDirectory()) visit(absolute, name);
      else if (stat.isFile())
        result.push({ path: name, sha256: digest(readFileSync(absolute)), bytes: stat.size });
    }
  };
  visit(directory, relative);
  return result;
}
/** @param {string} workspace @returns {BuildFile[]} */
export function sourceSnapshot(workspace) {
  const rootFiles = readdirSync(workspace)
    .filter((name) =>
      /^(?:package\.json|pnpm-(?:lock|workspace)\.yaml|tsconfig(?:\.tooling)?\.json|forge\.config\.ts|vitest\.config\.ts|vite\..*\.config\.ts|\.npmrc|\.node-version)$/.test(
        name,
      ),
    )
    .sort();
  const files = [
    ...filesBelow(workspace, 'src'),
    ...filesBelow(workspace, 'scripts'),
    ...['test/desktop', 'test/fixtures']
      .filter((folder) => existsSync(path.join(workspace, folder)))
      .flatMap((folder) => filesBelow(workspace, folder)),
    ...rootFiles.map((name) => ({
      path: name,
      sha256: digest(readFileSync(path.join(workspace, name))),
      bytes: lstatSync(path.join(workspace, name)).size,
    })),
  ].sort((a, b) => a.path.localeCompare(b.path));
  for (const required of [
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'tsconfig.json',
    'forge.config.ts',
  ])
    if (!files.some((file) => file.path === required))
      throw new Error('Build source identity is missing ' + required);
  return files;
}
/** @param {string} entry */
export function isDevelopmentCache(entry) {
  const file = slash(entry).replace(/^\/+/, '');
  return /(?:^|\/)node_modules\/\.(?:vite(?:-temp)?|pnpm|modules\.yaml|pnpm-workspace-state-v\d+\.json|package-lock\.json|bin)(?:\/|$)|^\.vite\/vitest(?:\/|$)/.test(
    file,
  );
}
/** @param {string} workspace @param {BuildTarget} target @returns {BuildFile[]} */
function artifactSnapshot(workspace, target) {
  if (!['electron', 'node'].includes(target)) throw new Error('Unknown build target.');
  const folders =
    target === 'electron' ? ['.vite/build', '.vite/renderer/main_window'] : ['.vite/node'];
  const files = folders
    .flatMap((folder) => filesBelow(workspace, folder))
    .sort((a, b) => a.path.localeCompare(b.path));
  const required =
    target === 'electron'
      ? [
          '.vite/build/index.js',
          '.vite/build/preload.cjs',
          '.vite/build/runner-worker.js',
          '.vite/build/archive-worker.js',
          '.vite/build/portable-runner.mjs',
          '.vite/renderer/main_window/index.html',
        ]
      : ['.vite/node/node-studio.js', '.vite/node/runner-worker.js'];
  for (const requiredFile of required)
    if (!files.some((file) => file.path === requiredFile))
      throw new Error('Build artifact is missing: ' + requiredFile);
  return files;
}
/** @param {string} workspace @param {BuildTarget} target */
export function buildManifestPath(workspace, target) {
  return path.resolve(workspace, '.vite', 'build-manifest-' + target + '.json');
}
/** @param {string} workspace @param {{target:BuildTarget, sourcesBefore?:BuildFile[]}} options @returns {BuildIdentity} */
export function writeBuildManifest(workspace, { target, sourcesBefore }) {
  const sources = sourceSnapshot(workspace);
  if (sourcesBefore && JSON.stringify(sourcesBefore) !== JSON.stringify(sources))
    throw new Error(
      'Source/config/lock changed while building; candidate is not publishable. Rebuild after edits stop.',
    );
  /** @type {BuildManifest} */
  const manifest = {
    schemaVersion: 1,
    target,
    createdAt: new Date().toISOString(),
    sources,
    artifacts: artifactSnapshot(workspace, target),
  };
  const manifestPath = buildManifestPath(workspace, target),
    temporary = manifestPath + '.' + randomUUID() + '.tmp';
  mkdirSync(path.dirname(manifestPath), { recursive: true });
  writeFileSync(temporary, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  renameSync(temporary, manifestPath);
  return verifyBuildManifest(workspace, { target });
}
/** @param {string} workspace @param {{target:BuildTarget, allowRendererChanges?:boolean}} options @returns {BuildIdentity} */
export function verifyBuildManifest(workspace, { target, allowRendererChanges = false }) {
  const manifestPath = buildManifestPath(workspace, target);
  /** @type {Buffer} */
  let bytes;
  /** @type {unknown} */
  let decoded;
  try {
    bytes = readFileSync(manifestPath);
    decoded = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error(
      'Build manifest missing or unreadable; run the guarded build for ' + target + '.',
    );
  }
  if (
    !record(decoded) ||
    decoded.schemaVersion !== 1 ||
    decoded.target !== target ||
    typeof decoded.createdAt !== 'string' ||
    !Array.isArray(decoded.sources) ||
    !decoded.sources.every(buildFile) ||
    !Array.isArray(decoded.artifacts) ||
    !decoded.artifacts.every(buildFile)
  )
    throw new Error('Invalid build manifest.');
  /** @type {BuildManifest} */
  const manifest = {
    schemaVersion: 1,
    target,
    createdAt: decoded.createdAt,
    sources: decoded.sources,
    artifacts: decoded.artifacts,
  };
  const currentSources = sourceSnapshot(workspace);
  /** @param {BuildFile[]} values */
  const filter = (values) =>
    allowRendererChanges ? values.filter((item) => !item.path.startsWith('src/renderer/')) : values;
  if (JSON.stringify(filter(manifest.sources)) !== JSON.stringify(filter(currentSources)))
    throw new Error(
      'Build source/config/lock is stale; rebuild ' + target + ' before launching or accepting it.',
    );
  if (JSON.stringify(manifest.artifacts) !== JSON.stringify(artifactSnapshot(workspace, target)))
    throw new Error('Build artifacts differ from their manifest; rebuild ' + target + '.');
  return {
    manifestPath,
    manifestSha256: digest(bytes),
    manifest,
    frontendSources: currentSources.filter((file) => file.path.startsWith('src/renderer/')),
    frontendSourceSha256: digest(
      JSON.stringify(currentSources.filter((file) => file.path.startsWith('src/renderer/'))),
    ),
  };
}

/** configResolved runs before Vite clears output. Independent baseline output
 * stays independent; only writes into this checkout's .vite need its writer. */
/** @param {string} workspace @param {'build'|'serve'} command @returns {Promise<import('vite').Plugin | undefined>} */
export async function protectedBuildPlugin(workspace, command) {
  if (command !== 'build') return undefined;
  /** @type {ToolchainLease | undefined} */
  let lease;
  return {
    name: 'checkout-build-lease',
    async configResolved(config) {
      const output = path.resolve(config.root, config.build.outDir);
      const shared = path.resolve(workspace, '.vite');
      if (output === shared || output.startsWith(shared + path.sep))
        lease = await acquireToolchainLease(workspace, { mode: 'write', inheritedOnly: true });
    },
    closeBundle() {
      lease?.release();
    },
  };
}
