import { createHash } from 'node:crypto';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { parseWorkflowManifest, type WorkflowManifest } from '@/contracts/workflow';

export interface WorkflowFingerprint {
  standalone?: string;
  sha256: string;
  files: { path: string; sha256: string; bytes: number }[];
  dependencyLockSha256: string | null;
}

const excluded = new Set(['node_modules', '.git']);
const sourceExtensions = new Set(['.js', '.cjs', '.mjs', '.ts', '.mts', '.cts', '.json', '.yaml', '.yml']);
const hash = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
const lockNames = new Set(['pnpm-lock.yaml', 'package-lock.json']);

// Preserve the exact bytes in the fingerprint. The package manager checks the
// complete dependency graph during a frozen install.
function lockHash(name: string, data: Uint8Array): string {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  if (name === 'pnpm-lock.yaml') {
    if (!/^lockfileVersion:[ \t]*(['"]?)\d+(?:\.\d+)?\1[ \t]*(?:#.*)?$/m.test(text))
      throw new Error('Invalid pnpm-lock.yaml version');
  } else if (name === 'package-lock.json') {
    const lock: unknown = JSON.parse(text);
    if (!lock || typeof lock !== 'object' || !('lockfileVersion' in lock) ||
        typeof lock.lockfileVersion !== 'number' || !Number.isInteger(lock.lockfileVersion) || lock.lockfileVersion < 1)
      throw new Error('Invalid package-lock.json version');
  }
  return hash(data);
}

/** Resolve symlinks and reject every entry outside the registered script root. */
export async function resolveRegisteredFile(registeredRoot: string, requestedPath: string): Promise<string> {
  const root = await realpath(registeredRoot);
  const file = await realpath(path.resolve(root, requestedPath));
  const relative = path.relative(root, file);
  if (!relative || relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) throw new Error('Workflow file is outside its registered directory');
  if (!(await stat(file)).isFile()) throw new Error('Workflow entry must be a regular file');
  return file;
}

async function standaloneEntry(root: string) {
  const entries = await readdir(root, { withFileTypes: true });
  if (entries.some(file => file.name.toLowerCase() === 'workflow.json')) return;
  const candidates = entries.filter(file => ['collect.mjs', 'collect.js', 'run.mjs'].includes(file.name));
  if (!candidates.length) return;
  if (candidates.length !== 1 || !candidates[0].isFile()) throw new Error('Choose one regular collect.mjs, collect.js or run.mjs');
  return candidates[0].name;
}

export async function loadWorkflow(registeredRoot: string, manifestPath = 'workflow.json'): Promise<{ standalone?: string; manifest: WorkflowManifest; entryPath: string; manifestPath: string }> {
  const standalone = manifestPath === 'workflow.json' && await standaloneEntry(registeredRoot);
  if (standalone) {
    const entryPath = await resolveRegisteredFile(registeredRoot, standalone);
    // Preserve the v1 manifest returned to HTTP clients and persisted with reports.
    // Its placeholder describes the entry only. It is never a coverage target.
    const manifest: WorkflowManifest = { schemaVersion: 1, workflowId: 'standalone-collect', driver: 'puppeteer',
      entry: standalone, exportName: standalone === 'run.mjs' ? 'run' : 'collect', requirements: [{ id: 'development', checkpointKey: 'development', description: '开发试跑，来源未核验' }] };
    return { manifest, standalone, entryPath, manifestPath: entryPath };
  }
  const file = await resolveRegisteredFile(registeredRoot, manifestPath);
  const manifest = parseWorkflowManifest(JSON.parse(await readFile(file, 'utf8')));
  const entryPath = await resolveRegisteredFile(registeredRoot, path.resolve(path.dirname(file), manifest.entry));
  if (!['.js', '.cjs', '.mjs'].includes(path.extname(entryPath))) throw new Error('Workflow entry must be built JavaScript (.js, .cjs or .mjs)');
  return { manifest, entryPath, manifestPath: file };
}

/** Snapshot all source/build/config files; no user-selected list can omit changed code. */
export async function fingerprintWorkflow(registeredRoot: string, dependencyLockPath?: string): Promise<WorkflowFingerprint> {
  const root = await realpath(registeredRoot);
  const standalone = await standaloneEntry(root);
  const files: WorkflowFingerprint['files'] = [];
  let workflowLock: string | null = null;
  let totalBytes = 0;
  async function walk(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    if (!standalone && directory === root && entries.filter(entry => lockNames.has(entry.name)).length > 1)
      throw new Error('Workflow contains both pnpm-lock.yaml and package-lock.json');
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (standalone && entry.name !== standalone) continue;
      if (excluded.has(entry.name)) continue;
      const filename = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Workflow fingerprint rejects symbolic links: ${entry.name}`);
      const isLock = directory === root && lockNames.has(entry.name);
      if (isLock && !entry.isFile()) throw new Error('Workflow lock must be a regular file: ' + entry.name);
      if (entry.isDirectory()) { await walk(filename); continue; }
      if (!entry.isFile() || (!sourceExtensions.has(path.extname(entry.name)) && entry.name !== '.node-version' && entry.name !== '.npmrc')) continue;
      const info = await stat(filename);
      totalBytes += info.size;
      if (files.length >= 2_000 || totalBytes > 64 * 1024 * 1024) throw new Error('Workflow fingerprint exceeds the 2,000-file / 64 MiB budget');
      const data = await readFile(filename);
      const sha256 = isLock ? lockHash(entry.name, data) : hash(data);
      if (isLock) workflowLock = sha256;
      files.push({ path: path.relative(root, filename).split(path.sep).join('/'), sha256, bytes: data.length });
    }
  }
  await walk(root);
  // Studio supplies its own runtime lock, even for an older npm workflow.
  // A missing or unreadable runtime lock must never fall back to the workflow.
  const dependencyLockSha256 = dependencyLockPath === undefined
    ? workflowLock
    : lockHash(path.basename(dependencyLockPath), await readFile(dependencyLockPath));
  return { ...(standalone ? { standalone } : {}), sha256: hash(JSON.stringify({ files, dependencyLockSha256 })), files, dependencyLockSha256 };
}

export function fingerprintInput(input: unknown): string {
  return hash(JSON.stringify(input));
}
