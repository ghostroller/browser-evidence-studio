import type { Plugin } from 'vite';
export interface BuildFile { path: string; sha256: string; bytes: number }
export interface BuildManifest { schemaVersion: 1; target: 'electron' | 'node'; createdAt: string; sources: BuildFile[]; artifacts: BuildFile[] }
export interface BuildIdentity { manifestPath: string; manifestSha256: string; manifest: BuildManifest; frontendSources: BuildFile[]; frontendSourceSha256: string }
export interface ToolchainLease { mode: 'read' | 'write'; env: { BES_TOOLCHAIN_LEASE: string }; onLost(listener: (error: Error) => void): () => void; release(): void }
export function acquireToolchainLease(workspace: string, options?: { mode?: 'read' | 'write'; env?: NodeJS.ProcessEnv; inheritedOnly?: boolean }): Promise<ToolchainLease>;
export function checkoutAuthority(workspace: string): { key: string; port: number };
export function sourceSnapshot(workspace: string): BuildFile[];
export function isDevelopmentCache(entry: string): boolean;
export function buildManifestPath(workspace: string, target: 'electron' | 'node'): string;
export function writeBuildManifest(workspace: string, options: { target: 'electron' | 'node'; sourcesBefore?: BuildFile[] }): BuildIdentity;
export function verifyBuildManifest(workspace: string, options: { target: 'electron' | 'node'; allowRendererChanges?: boolean }): BuildIdentity;
export function protectedBuildPlugin(workspace: string, command: 'build' | 'serve'): Promise<Plugin | undefined>;
