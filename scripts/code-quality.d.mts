import type { Project } from 'typescript/unstable/sync';
export function floatingPromises(
  project: Project,
  files: string[],
): { file: string; line: number; column: number; message: string }[];
export function explicitAny(
  project: Project,
  files: string[],
): { file: string; line: number; column: number; message: string }[];
export function closeCompiler(api: { close(): void }): void;
