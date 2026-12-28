import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { atomicFile, hashBytes, safeFile } from '@/evidence/files';
import { ensure } from './errors';

export interface ReceiptDirectory {
  managementOperations?: Record<string, { fingerprint: string; result: unknown }>;
  managementHistory?: string;
}

// Management and materials read the same atomic manifest, including legacy
// manifests with inline receipts larger than an individual material record.
export async function readWorkspaceManifest(root: string): Promise<unknown> {
  return JSON.parse(await readFile(await safeFile(root, 'workspace.json'), 'utf8'));
}

const rotationBytes = 512 * 1024;
function historyFile(digest: string) {
  ensure(
    typeof digest === 'string' && /^[0-9a-f]{64}$/.test(digest),
    'Invalid management history reference',
    500,
  );
  return 'workspace-receipts-' + digest + '.json';
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function receipt(value: unknown) {
  ensure(
    isObject(value) && typeof value.fingerprint === 'string' && Object.hasOwn(value, 'result'),
    'Damaged management receipt',
    500,
  );
  return { fingerprint: value.fingerprint, result: value.result };
}

/** Only the workspace manifest commits the operation. An interrupted rotation
 * may leave a detached history file, but cannot apply a failed operation. */
export class ManagementReceipts {
  // Cache membership only. Replays verify the actual bytes before returning a result.
  private readonly index = new Map<string, { ids: Set<string>; previous?: string }>();
  constructor(private readonly root: string) {}

  async find(directory: ReceiptDirectory, operationId: string) {
    const inline = directory.managementOperations;
    if (inline && Object.hasOwn(inline, operationId)) return receipt(inline[operationId]);
    let digest = directory.managementHistory;
    const visited = new Set<string>();
    while (digest !== undefined) {
      ensure(!visited.has(digest), 'Cyclic management receipt history', 500);
      visited.add(digest);
      const known = this.index.get(digest);
      if (known && !known.ids.has(operationId)) {
        digest = known.previous;
        continue;
      }
      const bytes = await readFile(await safeFile(this.root, historyFile(digest)));
      ensure(hashBytes(bytes) === digest, 'Damaged management receipt history', 500);
      const page: unknown = JSON.parse(bytes.toString('utf8'));
      ensure(
        isObject(page) &&
          page.schemaVersion === 1 &&
          isObject(page.operations) &&
          (page.previous === undefined || typeof page.previous === 'string'),
        'Invalid management receipt history',
        500,
      );
      this.index.set(digest, {
        ids: new Set(Object.keys(page.operations)),
        previous: page.previous,
      });
      if (Object.hasOwn(page.operations, operationId)) return receipt(page.operations[operationId]);
      digest = page.previous;
    }
    return undefined;
  }

  async append(
    candidate: ReceiptDirectory,
    operationId: string,
    fingerprint: string,
    result: unknown,
  ) {
    const previous = candidate.managementOperations;
    if (previous && Buffer.byteLength(JSON.stringify(previous)) >= rotationBytes) {
      // Archive exclusively previously committed operations. The new receipt
      // remains inline with the state change, even after a lost response.
      const page = {
        schemaVersion: 1,
        previous: candidate.managementHistory,
        operations: previous,
      };
      const bytes = Buffer.from(JSON.stringify(page));
      const digest = hashBytes(bytes);
      await atomicFile(path.join(this.root, historyFile(digest)), bytes);
      candidate.managementHistory = digest;
      candidate.managementOperations = {};
    }
    candidate.managementOperations = {
      ...candidate.managementOperations,
      [operationId]: { fingerprint, result },
    };
  }
}
