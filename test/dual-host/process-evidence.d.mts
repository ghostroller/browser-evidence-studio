interface ProcessIdentity {
  pid: number;
  ppid: number;
  command: string;
  args: string;
}
interface ProcessTree {
  capturedAt: string;
  roots: number[];
  processes: ProcessIdentity[];
}
export function ownedProcessTree(rootPids: number[]): ProcessTree;
export function isAlive(pid: number): boolean;
export function assertNoElectronDependency(tree: {
  processes: Pick<ProcessIdentity, 'command' | 'args'>[];
}): void;
export function chromiumRootIn<T extends Pick<ProcessIdentity, 'args' | 'pid'>>(
  tree: { processes: T[] },
  storage: string,
): T;
