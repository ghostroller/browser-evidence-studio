import { promises as fs } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TaskMaterialDraft, TaskMaterialRevision } from '@/contracts/materials';
import { FileMaterialService } from '@/materials/service';

const projectId = 'synthetic-project';
const budget = { limit: 100, maxBytes: 28000 };
let root: string;
let service: FileMaterialService;

beforeEach(async () => {
  const parent = path.resolve('output/storage-review/materials');
  await fs.mkdir(parent, { recursive: true });
  root = await fs.mkdtemp(path.join(parent, 'case-'));
  await fs.writeFile(
    path.join(root, 'workspace.json'),
    JSON.stringify({ schemaVersion: 1, projects: [{ id: projectId }] }),
  );
  service = new FileMaterialService(root);
});
afterEach(() => vi.restoreAllMocks());

function materialFile(kind: 'drafts' | 'revisions', id: string) {
  return path.join(root, 'projects', projectId, 'materials', kind, `${id}.json`);
}
async function corrupt<T extends TaskMaterialDraft | TaskMaterialRevision>(
  kind: 'drafts' | 'revisions',
  value: T,
  patch: Record<string, unknown>,
) {
  const id = 'draftId' in value ? value.draftId : value.revisionId;
  const file = materialFile(kind, id);
  const raw = `${JSON.stringify({ ...value, ...patch })}\n`;
  await fs.writeFile(file, raw);
  return { file, raw };
}

const damageCases = [
  {
    name: 'invalid content shape',
    patch: {
      content: {
        requirements: null,
        fields: [],
        checkpoints: [],
        annotations: [],
        recordingRefs: [],
      },
    },
    code: 'INVALID_MATERIAL',
  },
  {
    name: 'invalid material enum',
    patch: {
      content: {
        requirements: [],
        fields: [
          { id: 'field', dataset: 'rows', name: 'Field', description: '', sourcePolicy: 'unknown' },
        ],
        checkpoints: [],
        annotations: [],
        recordingRefs: [],
      },
    },
    code: 'INVALID_MATERIAL',
  },
  { name: 'invalid author', patch: { author: 'unknown' }, code: 'INVALID_AUTHOR' },
];

describe('material directory corruption isolation', () => {
  for (const damage of damageCases) {
    test(`lists healthy drafts beside ${damage.name} without rewriting damaged bytes`, async () => {
      const healthy = await service.createDraft(projectId, 'human');
      const broken = await service.createDraft(projectId, 'agent');
      const preserved = await corrupt('drafts', broken, damage.patch);
      const page = await new FileMaterialService(root).listDrafts(projectId, budget);
      expect(page.items).toContainEqual(
        expect.objectContaining({ draftId: healthy.draftId, status: 'available' }),
      );
      expect(page.items).toContainEqual({
        draftId: broken.draftId,
        status: 'unavailable',
        reason: damage.code,
      });
      expect(await fs.readFile(preserved.file, 'utf8')).toBe(preserved.raw);
      await expect(service.getDraft(projectId, broken.draftId)).rejects.toMatchObject({
        code: damage.code,
      });
    });
  }
  for (const damage of [
    ...damageCases,
    { name: 'invalid hash', patch: { contentHash: 'damaged' }, code: 'INVALID_HASH' },
  ]) {
    for (const legacy of [false, true]) {
      test(`lists healthy revisions beside ${damage.name} (legacy catalog=${legacy})`, async () => {
        const draft = await service.createDraft(projectId, 'human');
        const healthy = await service.publish(projectId, draft.draftId, 0, 'human');
        const broken = await service.publish(projectId, draft.draftId, 1, 'human');
        const preserved = await corrupt('revisions', broken, damage.patch);
        if (legacy)
          await fs.unlink(path.join(root, 'projects', projectId, 'materials', 'catalog.json'));
        const restarted = new FileMaterialService(root);
        const catalog = await restarted.workspaceCatalog(projectId);
        expect(catalog.revisions[healthy.revisionId]?.displayNumber).toBe(1);
        const page = await restarted.listRevisions(projectId, budget);
        expect(page.items).toContainEqual(
          expect.objectContaining({ revisionId: healthy.revisionId, status: 'available' }),
        );
        expect(page.items).toContainEqual({
          revisionId: broken.revisionId,
          status: 'unavailable',
          reason: damage.code,
        });
        expect(await fs.readFile(preserved.file, 'utf8')).toBe(preserved.raw);
        await expect(restarted.revision(projectId, broken.revisionId)).rejects.toMatchObject({
          code: damage.code,
        });
      });
    }
  }
  for (const code of ['EACCES', 'EIO']) {
    for (const kind of ['drafts', 'revisions'] as const) {
      test(`fails closed when an individual ${kind} file read rejects ${code}`, async () => {
        const draft = await service.createDraft(projectId, 'human');
        const value =
          kind === 'drafts' ? draft : await service.publish(projectId, draft.draftId, 0, 'human');
        const id = 'draftId' in value ? value.draftId : value.revisionId;
        const file = materialFile(kind, id),
          original = await fs.readFile(file, 'utf8');
        const failure = Object.assign(new Error(`Synthetic ${code} read failure`), { code });
        const readFile = fs.readFile.bind(fs);
        const denied = vi.spyOn(fs, 'readFile').mockImplementation((...args) => {
          if (String(args[0]) === file) return Promise.reject(failure);
          return Reflect.apply(readFile, fs, args) as ReturnType<typeof fs.readFile>;
        });
        const read =
          kind === 'drafts'
            ? service.listDrafts(projectId, budget)
            : service.listRevisions(projectId, budget);
        await expect(read).rejects.toBe(failure);
        denied.mockRestore();
        expect(await fs.readFile(file, 'utf8')).toBe(original);
      });
    }
  }
  test('legacy catalog migration propagates individual revision I/O errors', async () => {
    const draft = await service.createDraft(projectId, 'human'),
      revision = await service.publish(projectId, draft.draftId, 0, 'human');
    await fs.unlink(path.join(root, 'projects', projectId, 'materials', 'catalog.json'));
    const file = materialFile('revisions', revision.revisionId),
      failure = Object.assign(new Error('Synthetic migration read denied'), { code: 'EACCES' });
    const readFile = fs.readFile.bind(fs);
    vi.spyOn(fs, 'readFile').mockImplementation((...args) => {
      if (String(args[0]) === file) return Promise.reject(failure);
      return Reflect.apply(readFile, fs, args) as ReturnType<typeof fs.readFile>;
    });
    await expect(service.workspaceCatalog(projectId)).rejects.toBe(failure);
  });
  test('unsafe non-file entries still reject the directory instead of being isolated', async () => {
    await service.createDraft(projectId, 'human');
    await fs.mkdir(materialFile('drafts', 'unsafe'));
    await expect(service.listDrafts(projectId, budget)).rejects.toMatchObject({
      code: 'INVALID_PATH',
    });
  });
  test('scoped source denial remains a failed directory read', async () => {
    const draft = await service.createDraft(projectId, 'human');
    const run = path.join(root, 'runs', 'recording');
    await fs.mkdir(run, { recursive: true });
    await fs.writeFile(
      path.join(run, 'manifest.json'),
      JSON.stringify({ schemaVersion: 1, id: 'recording', projectId }),
    );
    await service.updateDraft(
      projectId,
      draft.draftId,
      0,
      { ...draft.content, recordingRefs: ['recording'] },
      'human',
    );
    const denied = Object.assign(new Error('Synthetic scope denied'), { statusCode: 403 });
    await expect(
      service.withAccess(
        {
          authorize: () => {},
          verifyRecording: async () => {
            throw denied;
          },
        },
        () => service.listDrafts(projectId, budget),
      ),
    ).rejects.toBe(denied);
  });
});

test('missing records keep NOT_FOUND and late ENOENT is isolated without changing the source', async () => {
  await expect(service.getDraft(projectId, 'missing')).rejects.toMatchObject({
    code: 'NOT_FOUND',
    statusCode: 404,
  });
  const draft = await service.createDraft(projectId, 'human'),
    file = materialFile('drafts', draft.draftId),
    original = await fs.readFile(file, 'utf8');
  const failure = Object.assign(new Error('Synthetic file removed after path inspection'), {
      code: 'ENOENT',
    }),
    readFile = fs.readFile.bind(fs);
  const missing = vi.spyOn(fs, 'readFile').mockImplementation((...args) => {
    if (String(args[0]) === file) return Promise.reject(failure);
    return Reflect.apply(readFile, fs, args) as ReturnType<typeof fs.readFile>;
  });
  const page = await service.listDrafts(projectId, budget);
  expect(page.items).toEqual([
    { draftId: draft.draftId, status: 'unavailable', reason: 'NOT_FOUND' },
  ]);
  missing.mockRestore();
  expect(await fs.readFile(file, 'utf8')).toBe(original);
});

test('bad JSON and over-budget records stay unavailable with their original classification and bytes', async () => {
  const healthy = await service.createDraft(projectId, 'human'),
    damaged = await service.createDraft(projectId, 'human'),
    oversized = await service.createDraft(projectId, 'human');
  const damagedFile = materialFile('drafts', damaged.draftId),
    oversizedFile = materialFile('drafts', oversized.draftId);
  const badJson = '{damaged',
    tooLarge = ' '.repeat(3 * 1024 * 1024 + 1);
  await fs.writeFile(damagedFile, badJson);
  await fs.writeFile(oversizedFile, tooLarge);
  const page = await service.listDrafts(projectId, budget);
  expect(page.items).toContainEqual(
    expect.objectContaining({ draftId: healthy.draftId, status: 'available' }),
  );
  expect(page.items).toContainEqual({
    draftId: damaged.draftId,
    status: 'unavailable',
    reason: 'INVALID_RECORD',
  });
  expect(page.items).toContainEqual({
    draftId: oversized.draftId,
    status: 'unavailable',
    reason: 'MATERIAL_TOO_LARGE',
  });
  expect(await fs.readFile(damagedFile, 'utf8')).toBe(badJson);
  expect(await fs.readFile(oversizedFile, 'utf8')).toBe(tooLarge);
});
