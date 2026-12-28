import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { MaterialContent } from '@/contracts/materials';
import { atomicJson } from '@/evidence/files';
import {
  WorkspaceManagement,
  type WorkspaceManagementHost,
} from '@/main/services/workspace-management';
import { FileMaterialService } from '@/materials/service';

async function fixture() {
  const parent = path.resolve('output/material-storage');
  await mkdir(parent, { recursive: true });
  const root = await mkdtemp(path.join(parent, 'case-'));
  const host: WorkspaceManagementHost = { root, projects: [], profiles: [], state: () => ({}) };
  const management = new WorkspaceManagement(host);
  const create = { name: 'Original', operationId: 'first' };
  const project = await management.createProject(create);
  const service = new FileMaterialService(root);
  const dir = path.join(root, 'projects', project.id, 'materials');
  return { root, host, management, project, service, dir, create };
}

const limit = 3 * 1024 * 1024;
function largeContent(empty: MaterialContent): MaterialContent {
  const rules = Array.from({ length: 100 }, (_, n) => ({
    type: 'required' as const,
    field: 'column' + n,
  }));
  return {
    ...empty,
    requirements: Array.from({ length: 380 }, (_, n) => ({
      id: 'requirement-' + n,
      description: 'A set of checks',
      fieldIds: [],
      rules,
    })),
  };
}

test('large valid compact content round trips through draft, copy, revision and operation receipts', async () => {
  const {
    service,
    root,
    project: { id },
    dir,
  } = await fixture();
  const draft = await service.createDraft(id, 'human');
  const content = largeContent(draft.content);
  expect(Buffer.byteLength(JSON.stringify(content))).toBeLessThan(2 * 1024 * 1024);
  expect(Buffer.byteLength(JSON.stringify({ ...draft, content }, null, 2))).toBeGreaterThan(limit);
  expect((await service.updateDraft(id, draft.draftId, 0, content, 'human')).status).toBe('saved');
  const saved = await service.getDraft(id, draft.draftId);
  expect(saved.content.requirements).toHaveLength(380);
  const copy = await service.copyDraft(id, draft.draftId, 1, 'copy');
  const fixed = await service.publish(id, draft.draftId, 1, 'human', 'publish');
  const derived = await service.createDraft(id, 'human', fixed.revisionId, 'derive');
  const files = [
    path.join('drafts', draft.draftId + '.json'),
    path.join('revisions', fixed.revisionId + '.json'),
    'publish-publish.receipt',
    'copy-copy.receipt',
    'create-derive.receipt',
  ];
  const legacy = new Map<string, string>();
  for (const relative of files) {
    const file = path.join(dir, relative);
    const raw = await readFile(file, 'utf8');
    expect(Buffer.byteLength(raw)).toBeLessThanOrEqual(limit);
    const previous = JSON.stringify(JSON.parse(raw), null, 2) + '\n';
    expect(Buffer.byteLength(previous)).toBeGreaterThan(limit);
    await writeFile(file, previous);
    legacy.set(file, previous);
  }
  const restart = new FileMaterialService(root);
  expect((await restart.getDraft(id, draft.draftId)).draftRevision).toBe(2);
  expect(
    (await restart.revision(id, fixed.revisionId, fixed.contentHash)).content.requirements,
  ).toHaveLength(380);
  expect((await restart.copyDraft(id, draft.draftId, 1, 'copy')).draftId).toBe(copy.draftId);
  expect((await restart.createDraft(id, 'human', fixed.revisionId, 'derive')).draftId).toBe(
    derived.draftId,
  );
  expect((await restart.publicationStatus(id, 'publish')).stage).toBe('manifest-saved');
  expect((await restart.publish(id, draft.draftId, 1, 'human', 'publish')).revisionId).toBe(
    fixed.revisionId,
  );
  for (const [file, previous] of legacy) expect(await readFile(file, 'utf8')).toBe(previous);
});

test('large historical workspace receipts keep prior results, CAS and atomic retry across rotation', async () => {
  const { root, host, project, service, create } = await fixture();
  const workspace = path.join(root, 'workspace.json');
  const old = JSON.parse(await readFile(workspace, 'utf8'));
  for (let n = 0; n < 275; n++) {
    const operationId = 'old-' + n;
    old.managementOperations[operationId] = {
      fingerprint: 'a'.repeat(64),
      result: { ...project, objective: '中'.repeat(4000), operationId },
    };
  }
  await atomicJson(workspace, old);
  const previous = await readFile(workspace, 'utf8');
  expect(Buffer.byteLength(previous)).toBeGreaterThan(limit);
  const draft = await service.createDraft(project.id, 'human');
  expect(await readFile(workspace, 'utf8')).toBe(previous);
  const update = { projectId: project.id, expectedRevision: 1, name: 'New', operationId: 'rotate' };
  const denied = new WorkspaceManagement(host, async () => {
    throw new Error('workspace write denied');
  });
  await expect(denied.updateProject(update)).rejects.toThrow('workspace write denied');
  expect(await readFile(workspace, 'utf8')).toBe(previous);
  expect(host.projects[0].name).toBe('Original');
  const lost = new WorkspaceManagement(host, async (file, value) => {
    await atomicJson(file, value);
    throw new Error('reply lost');
  });
  await expect(lost.updateProject(update)).rejects.toThrow('reply lost');
  const committed = await readFile(workspace, 'utf8');
  expect(Buffer.byteLength(committed)).toBeLessThan(limit);
  const restarted = new WorkspaceManagement(host);
  await restarted.init();
  expect(await restarted.updateProject(update)).toMatchObject({ revision: 2, name: 'New' });
  expect(await restarted.createProject(create)).toEqual(project);
  expect(host.projects).toHaveLength(1);
  expect(host.projects[0].name).toBe('New');
  await expect(restarted.createProject({ ...create, name: 'different' })).rejects.toThrow(
    'already used',
  );
  expect(await readFile(workspace, 'utf8')).toBe(committed);
  expect((await service.getDraft(project.id, draft.draftId)).draftId).toBe(draft.draftId);
  const history = (await readdir(root)).find((name) => name.startsWith('workspace-receipts-'));
  if (!history) throw new Error('Missing immutable receipt history');
  await writeFile(path.join(root, history), '{}');
  await expect(new WorkspaceManagement(host).createProject(create)).rejects.toThrow();
  expect(await readFile(workspace, 'utf8')).toBe(committed);
});

test.each(['interrupted', 'unknown', 'sealing', 'recording', undefined, 'sealed'])(
  'a new publication requires a confirmed seal and valid timestamp (%s)',
  async (status) => {
    const {
      root,
      service,
      project: { id },
      dir,
    } = await fixture();
    const draft = await service.createDraft(id, 'human');
    const source = path.join(root, 'runs', 'source', 'manifest.json');
    await atomicJson(source, {
      schemaVersion: 1,
      id: 'source',
      projectId: id,
      status,
      sealedAt: status === 'sealed' ? 'invalid' : new Date().toISOString(),
    });
    await service.updateDraft(
      id,
      draft.draftId,
      0,
      { ...draft.content, recordingRefs: ['source'] },
      'human',
    );
    const preparation = service.prepareArchive(id, draft.draftId);
    if (status === 'recording' || status === 'sealing') {
      expect((await preparation).recordings).toEqual([{ id: 'source', status }]);
    } else {
      await expect(preparation).rejects.toMatchObject({ code: 'RECORDING_NOT_SEALED' });
    }
    await expect(service.publish(id, draft.draftId, 1, 'human', 'rejected')).rejects.toMatchObject({
      code: 'RECORDING_NOT_SEALED',
    });
    expect((await service.publicationStatus(id, 'rejected')).stage).toBe('not-started');
    expect(await readdir(path.join(dir, 'revisions'))).toEqual([]);
    expect((await service.getDraft(id, draft.draftId)).draftRevision).toBe(1);
  },
);
