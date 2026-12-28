import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { BoundedPage, HistoricalTarget, ReadBudget, ReplayPosition } from '@/contracts/recording';
import type { DraftUpdateResult, MaterialAuthor, MaterialContent, MaterialDifference, MaterialService, TaskMaterialDraft, TaskMaterialRevision } from '@/contracts/materials';
import { atomicFile, safeFile } from '@/evidence/files';
import { readWorkspaceManifest } from '@/shared/workspace-storage';
import { claimWriterLock, WriterLockError } from '@/evidence/writer-lock';
import { MaterialConflictError, MaterialError, MaterialPartialPublishError } from './errors';
import { id, validateContent } from './validate';
import { measured } from './paging';
import type { MaterialCatalog } from '@/contracts/workspace';

const MAX_FILE_BYTES = 3 * 1024 * 1024;
// The old writer indented each nested array item. Only those material records
// may use this bounded compatibility path, never run manifests or source logs.
const MAX_INDENTED_BYTES = 16 * 1024 * 1024;
const tooLarge = () => new MaterialError('MATERIAL_TOO_LARGE', 'Material record exceeds its storage budget.', 413);
function encodedRecord(value: unknown): Buffer {
  const bytes = Buffer.from(JSON.stringify(value) + '\n');
  if (bytes.length > MAX_FILE_BYTES) throw tooLarge();
  return bytes;
}
function writeRecord(file: string, value: unknown): Promise<void> {
  return atomicFile(file, encodedRecord(value));
}
const UNAVAILABLE_RECORD_CODES = new Set(['INVALID_RECORD', 'INVALID_MATERIAL', 'INVALID_AUTHOR', 'INVALID_HASH', 'HASH_MISMATCH', 'NOT_FOUND', 'MATERIAL_TOO_LARGE']);
/** Only persisted record corruption is isolatable; authority, paths and I/O fail closed. */
const unavailableRecord = (error: unknown): error is MaterialError => error instanceof MaterialError && UNAVAILABLE_RECORD_CODES.has(error.code);
const EMPTY: MaterialContent = { requirements: [], fields: [], checkpoints: [], annotations: [], recordingRefs: [] };
const clone = <T>(value: T): T => structuredClone(value);
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const authorOf = (value: unknown): MaterialAuthor => {
  if (value !== 'human' && value !== 'agent') throw new MaterialError('INVALID_AUTHOR', 'Author must be human or agent.');
  return value;
};
const revisionNumber = (value: unknown): number => {
  if (!Number.isSafeInteger(value) || Number(value) < 0) throw new MaterialError('INVALID_REVISION', 'Expected draft revision must be a nonnegative integer.');
  return value as number;
};
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (isRecord(value)) return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
export function materialContentHash(content: MaterialContent): string {
  return createHash('sha256').update(stable(validateContent(content))).digest('hex');
}
function checkHash(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) throw new MaterialError('INVALID_HASH', 'Material hash must be SHA-256.');
  return value;
}
async function directory(parent: string, segment: string): Promise<string> {
  const result = path.join(parent, segment);
  try { await fs.mkdir(result); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  const stat = await fs.lstat(result);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new MaterialError('INVALID_PATH', 'Material directory is not a regular directory.');
  return result;
}
async function readJson(file: string, root: string, allowIndented = false): Promise<unknown> {
  let bytes: string;
  try {
    const resolved = await safeFile(root, path.relative(root, file).replaceAll('\\', '/'));
    if ((await fs.stat(resolved)).size > (allowIndented ? MAX_INDENTED_BYTES : MAX_FILE_BYTES)) throw tooLarge();
    bytes = await fs.readFile(resolved, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new MaterialError('NOT_FOUND', 'Material record does not exist.', 404);
    throw error;
  }
  if (Buffer.byteLength(bytes) > MAX_FILE_BYTES) {
    // Retain the original bytes and enforce the same compact size as a new write.
    if (!allowIndented || !bytes.startsWith('{\n  "')) throw tooLarge();
    try {
      const value: unknown = JSON.parse(bytes);
      encodedRecord(value);
      return value;
    } catch { throw tooLarge(); }
  }
  try { return JSON.parse(bytes) as unknown; }
  catch { throw new MaterialError('INVALID_RECORD', 'Material record is unreadable or damaged.', 500); }
}
async function createJson(file: string, value: unknown): Promise<void> {
  const bytes = encodedRecord(value);
  const temporary = `${file}.${randomUUID()}.tmp`;
  const handle = await fs.open(temporary, 'wx');
  let failure: unknown;
  try {
    try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
    await fs.link(temporary, file);
  } catch (error) { failure = error; }
  try { await fs.unlink(temporary); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      if (failure) throw new AggregateError([failure, error], 'Material manifest creation and temporary-file cleanup both failed.');
      throw error;
    }
  }
  if (failure) throw failure;
}

interface ProjectPaths { projectId: string; objective: string; material: string; drafts: string; revisions: string }
export type DraftSummary = { draftId: string; status: 'available'; draftRevision: number; updatedAt: string; author: MaterialAuthor; baseRevisionId?: string; name?: string; hidden?: boolean; current?: boolean } |
  { draftId: string; status: 'unavailable'; reason: string };
export type RevisionSummary = { revisionId: string; status: 'available'; contentHash: string; createdAt: string; author: MaterialAuthor; parentRevisionId?: string; name?: string; hidden?: boolean; displayNumber?: number } |
  { revisionId: string; status: 'unavailable'; reason: string };
/** Production adapter must resolve these against A's recorded replay/source index. */
export interface MaterialSourceVerifier {
  position(position: ReplayPosition): Promise<'reliable' | 'gap' | 'unsupported'>;
  target(target: HistoricalTarget): Promise<boolean>;
}
/** Optional scoped browser authority. Existing Electron callers are unchanged.
 * A check at read entry is not a write permit: locked() checks again after the
 * domain writer is acquired, immediately before invoking the real operation. */
export interface MaterialAccessScope {
  authorize(): void;
  verifyMaterialReference?(projectId: string, recordingId: string): Promise<void>;
  verifyRecording(projectId: string, recordingId: string): Promise<void>;
}
type CollectionKey = Exclude<keyof MaterialContent,'taskBrief'>;
type CollectionSource = {kind:'draft'; id:string} | {kind:'revision'; id:string; expectedHash?:string};
type EntityReference = {id:string; readStatus:'use-materialEntity'; exampleCount?:number};
export class FileMaterialService implements MaterialService {
  onChanged: (projectId: string) => void = () => {};
  private changed(projectId: string): void { try { this.onChanged(projectId); } catch { /* A notification cannot roll back an atomic write. */ } }
  private readonly access = new AsyncLocalStorage<MaterialAccessScope>();
  withAccess<T>(scope: MaterialAccessScope, operation: () => Promise<T>): Promise<T> {
    return this.access.run(scope, operation);
  }
  private async checkScopedSources(projectId: string, content: MaterialContent, reading = false): Promise<void> {
    const scope = this.access.getStore();
    if (!scope) return;
    const refs = new Set([...content.recordingRefs, ...content.checkpoints.map(card => card.anchor.recordingId),
      ...content.annotations.flatMap(note => note.target ? [note.target.position.recordingId] : []),
      ...content.fields.flatMap(field => [...(field.target ? [field.target.position.recordingId] : []), ...(field.examples ?? []).map(example => example.target.position.recordingId)])]);
    for (const recordingId of refs) {
      if (reading && scope.verifyMaterialReference) await scope.verifyMaterialReference(projectId, recordingId);
      else await scope.verifyRecording(projectId, recordingId);
    }
  }
  constructor(private readonly dataRoot: string, private readonly sourceVerifier?: MaterialSourceVerifier) {}

  private async readCatalog(root: string, paths: ProjectPaths): Promise<MaterialCatalog> {
    try {
      const value = await readJson(path.join(paths.material, 'catalog.json'), root, true);
      if (!isRecord(value) || value.schemaVersion !== 1 || !Number.isSafeInteger(value.catalogRevision) || !isRecord(value.drafts) || !isRecord(value.revisions) || !isRecord(value.recordings)) throw new MaterialError('INVALID_CATALOG', 'Material directory is damaged; original content was retained.', 500);
      for (const entries of [value.drafts, value.revisions, value.recordings]) for (const [key, entry] of Object.entries(entries)) {
        id(key, 'catalog identity');
        if (!isRecord(entry) || typeof entry.name !== 'string' || typeof entry.hidden !== 'boolean' || entry.displayNumber !== undefined && (!Number.isSafeInteger(entry.displayNumber) || Number(entry.displayNumber) < 1)) throw new MaterialError('INVALID_CATALOG', 'Material directory entry is damaged.', 500);
      }
      const numbers=Object.values(value.revisions).map(entry=>(entry as Record<string,unknown>).displayNumber);
      if(numbers.some(number=>number===undefined)||new Set(numbers).size!==numbers.length)throw new MaterialError('INVALID_CATALOG','Version display numbers are missing or duplicated.',500);
      if (value.workingDraftId !== undefined) id(value.workingDraftId, 'workingDraftId');
      return value as unknown as MaterialCatalog;
    } catch (error) {
      if (!(error instanceof MaterialError) || error.code !== 'NOT_FOUND') throw error;
      return { schemaVersion: 1, catalogRevision: 0, drafts: {}, revisions: {}, recordings: {} };
    }
  }
  private async saveCatalog(paths: ProjectPaths, catalog: MaterialCatalog) {
    await writeRecord(path.join(paths.material, 'catalog.json'), { ...catalog, catalogRevision: catalog.catalogRevision + 1 });
    this.changed(paths.projectId);
  }
  private async fileIds(folder: string) {
    const result: string[] = [];
    for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
      if (!entry.name.endsWith('.json')) continue;
      if (!entry.isFile() || entry.isSymbolicLink()) throw new MaterialError('INVALID_PATH', 'Material directory contains a non-file entry.');
      result.push(id(entry.name.slice(0, -5), 'material file ID'));
    }
    return result;
  }
  /** Migrate the complete legacy collection once, under the same writer as publication. */
  private async catalog(projectId: string, root: string, paths: ProjectPaths) {
    const catalog = await this.readCatalog(root, paths);
    let changed = false;
    const missing: Array<{ id: string; at: string }> = [];
    for (const revisionId of await this.fileIds(paths.revisions)) if (!catalog.revisions[revisionId]) {
      try { missing.push({ id: revisionId, at: (await this.storedRevision(projectId, revisionId, root, paths)).createdAt }); }
      catch (error) { if (!unavailableRecord(error)) throw error; }
    }
    let number = Math.max(0, ...Object.values(catalog.revisions).map(entry => entry.displayNumber ?? 0));
    for (const value of missing.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))) {
      catalog.revisions[value.id] = { name: '', hidden: false, displayNumber: ++number }; changed = true;
    }
    if (changed) { await this.saveCatalog(paths, catalog); catalog.catalogRevision++; }
    return catalog;
  }
  workspaceCatalog(projectId: string) {
    return this.locked(projectId, (root, paths) => this.catalog(projectId, root, paths));
  }
  async manageCatalog(projectId: string, input: { kind: 'drafts' | 'revisions' | 'recordings'; id: string; expectedCatalogRevision: number; name?: string; note?: string; hidden?: boolean }) {
    return this.locked(projectId, async (root, paths) => {
      id(input.id, 'catalog identity');
      if (!['drafts', 'revisions', 'recordings'].includes(input.kind)) throw new MaterialError('INVALID_COLLECTION', 'Unknown directory collection.');
      const catalog = await this.catalog(projectId, root, paths);
      if (input.expectedCatalogRevision !== catalog.catalogRevision) throw new MaterialError('CATALOG_CONFLICT', 'Directory changed; reload before saving.', 409);
      if (input.kind === 'drafts') {
        await this.storedDraft(projectId, input.id, root, paths);
        if (input.hidden) {
          let files: string[] = [];
          try { files = await this.fileIds(path.join(root, 'authoring')); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
          for (const operationId of files) {
            const operation = await readJson(path.join(root, 'authoring', `${operationId}.json`), root) as Record<string, unknown>;
            if (operation.projectId === projectId && operation.draftId === input.id && !['associated', 'interrupted', 'source-expired', 'not-captured'].includes(String(operation.stage))) throw new MaterialError('PENDING_AUTHORING', 'Resolve the retained capture operation before removing this working copy.', 409);
          }
          if (catalog.workingDraftId === input.id) throw new MaterialError('CURRENT_WORKING_COPY', 'Set another working copy as current before removing this one.', 409);
        }
      } else if (input.kind === 'revisions') await this.storedRevision(projectId, input.id, root, paths);
      else {
        const manifest = await readJson(path.join(root, 'runs', input.id, 'manifest.json'), root) as Record<string, unknown>;
        if (manifest.projectId !== projectId || manifest.id !== input.id) throw new MaterialError('INVALID_SOURCE', 'Recording belongs to another project.', 403);
      }
      if (input.name !== undefined && (typeof input.name !== 'string' || input.name.length > 200)) throw new MaterialError('INVALID_CATALOG', 'Name must be at most 200 characters.');
      if (input.note !== undefined && (typeof input.note !== 'string' || input.note.length > 4000)) throw new MaterialError('INVALID_CATALOG', 'Note must be at most 4000 characters.');
      if (input.hidden !== undefined && typeof input.hidden !== 'boolean') throw new MaterialError('INVALID_CATALOG', 'Hidden must be boolean.');
      catalog[input.kind][input.id] = { ...(catalog[input.kind][input.id] ?? { name: '', hidden: false }),
        ...(input.name === undefined ? {} : { name: input.name.trim() }), ...(input.note === undefined ? {} : { note: input.note }), ...(input.hidden === undefined ? {} : { hidden: input.hidden }) };
      await this.saveCatalog(paths, catalog); return { ...catalog, catalogRevision: catalog.catalogRevision + 1 };
    });
  }
  async copyDraft(projectId:string,draftId:string,expectedDraftRevision:number,operationId:string){
    return this.locked(projectId,async(root,paths)=>{
      id(operationId,'operationId');revisionNumber(expectedDraftRevision);
      const receiptFile=path.join(paths.material,`copy-${operationId}.receipt`);
      let receipt:{sourceId:string;revision:number;draftId:string;copy?:TaskMaterialDraft;name?:string}|undefined;
      try{receipt=await readJson(receiptFile,root,true) as typeof receipt;}
      catch(error){if(!(error instanceof MaterialError)||error.code!=='NOT_FOUND')throw error;}
      if(receipt){
        if(receipt.sourceId!==draftId||receipt.revision!==expectedDraftRevision)throw new MaterialError('OPERATION_CONFLICT','Copy operation belongs to another source.',409);
        if(receipt.name!==undefined&&(typeof receipt.name!=='string'||receipt.name.length>200))throw new MaterialError('INVALID_RECORD','Copy directory receipt is damaged.',409);
      }else{
        const source=await this.storedDraft(projectId,draftId,root,paths);
        if(source.draftRevision!==expectedDraftRevision)throw new MaterialConflictError(source,expectedDraftRevision);
        const copy={...clone(source),draftId:`copy-${operationId}`,draftRevision:0,author:'human' as const,updatedAt:new Date().toISOString()};
        const catalog=await this.catalog(projectId,root,paths);
        const name=(catalog.drafts[draftId]?.name||'工作副本').slice(0,197)+' 副本';
        receipt={sourceId:draftId,revision:expectedDraftRevision,draftId:copy.draftId,copy,name};
        // Persist the source snapshot before allocating a copy. Lost replies and
        // failed manifest writes recover this exact operation after restart.
        await writeRecord(receiptFile,receipt);
      }
      let copy:TaskMaterialDraft;
      try{copy=await this.storedDraft(projectId,receipt.draftId,root,paths);}
      catch(error){
        if(!(error instanceof MaterialError)||error.code!=='NOT_FOUND')throw error;
        if(!receipt.copy||receipt.copy.projectId!==projectId||receipt.copy.draftId!==receipt.draftId)throw new MaterialError('INVALID_RECORD','Copy receipt is damaged.',409);
        validateContent(receipt.copy.content);await this.checkScopedSources(projectId,receipt.copy.content);
        await createJson(path.join(paths.drafts,`${receipt.draftId}.json`),receipt.copy);this.changed(projectId);copy=receipt.copy;
      }
      // The receipt owns both content and its initial directory entry. Retry a
      // partially saved copy under this writer without overwriting later edits.
      const catalog=await this.catalog(projectId,root,paths);
      if(!catalog.drafts[copy.draftId]){
        catalog.drafts[copy.draftId]={name:receipt.name??(catalog.drafts[draftId]?.name||'工作副本').slice(0,197)+' 副本',hidden:false};
        await this.saveCatalog(paths,catalog);
      }
      return copy;
    });
  }
  async workingDraft(projectId: string): Promise<TaskMaterialDraft> {
    return this.locked(projectId, async (root, paths) => {
      const catalog = await this.catalog(projectId, root, paths);
      if (catalog.workingDraftId) {
        if (catalog.drafts[catalog.workingDraftId]?.hidden) throw new MaterialError('INVALID_CATALOG', 'Current working copy is removed.', 409);
        return this.storedDraft(projectId, catalog.workingDraftId, root, paths);
      }
      const candidates: TaskMaterialDraft[] = [];
      for (const draftId of await this.fileIds(paths.drafts)) {
        if (catalog.drafts[draftId]?.hidden) continue;
        const candidate = await this.storedDraft(projectId, draftId, root, paths);
        if (candidate.author === 'human') candidates.push(candidate);
      }
      candidates.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.draftId.localeCompare(b.draftId));
      const draft = candidates[0] ?? await this.newDraft(projectId, 'human', root, paths);
      catalog.workingDraftId = draft.draftId;
      catalog.drafts[draft.draftId] ??= { name: '默认工作副本', hidden: false };
      await this.saveCatalog(paths, catalog);
      return draft;
    });
  }
  async setWorkingDraft(projectId: string, draftId: string) {
    return this.locked(projectId, async (root, paths) => {
      const draft = await this.storedDraft(projectId, draftId, root, paths), catalog = await this.catalog(projectId, root, paths);
      if (draft.author !== 'human' || catalog.drafts[draftId]?.hidden) throw new MaterialError('INVALID_WORKING_COPY', 'Choose an available human working copy.', 409);
      catalog.workingDraftId = draftId;
      catalog.drafts[draftId] ??= { name: '工作副本', hidden: false };
      await this.saveCatalog(paths, catalog); return draft;
    });
  }
  async entity(projectId: string, source: { kind: 'draft' | 'revision'; id: string; expectedHash?: string }, collection: Exclude<keyof MaterialContent, 'taskBrief' | 'recordingRefs'>, entityId: string) {
    if (!['requirements', 'fields', 'checkpoints', 'annotations'].includes(collection)) throw new MaterialError('INVALID_COLLECTION', 'Unknown entity collection.');
    id(entityId, 'entityId');
    const material = source.kind === 'draft' ? await this.getDraft(projectId, source.id) : await this.revision(projectId, source.id, source.expectedHash);
    const item = material.content[collection].find(value => value.id === entityId);
    if (!item) throw new MaterialError('NOT_FOUND', 'Material entity does not exist.', 404);
    const ownerRequirementIds=collection==='fields'?material.content.requirements.filter(value=>value.fieldIds.includes(entityId)).map(value=>value.id):undefined;
    return { item, ownerRequirementIds, draftRevision: 'draftRevision' in material ? material.draftRevision : undefined, contentHash: 'contentHash' in material ? material.contentHash : undefined };
  }
  async recordingUsage(projectId: string, recordingId: string) {
    id(recordingId, 'recordingId');
    return this.locked(projectId, async(root, paths) => {
      const manifest=await readJson(path.join(root,'runs',recordingId,'manifest.json'),root) as {projectId:string;id:string};
      if(manifest.projectId!==projectId||manifest.id!==recordingId)throw new MaterialError('INVALID_SOURCE','Recording belongs to another project.',403);
      const catalog=await this.catalog(projectId,root,paths);
      const revisions:Array<{revisionId:string;displayNumber?:number;cards:number}>=[];
      const drafts:Array<{draftId:string;name:string;cards:number}>=[];
      for(const revisionId of await this.fileIds(paths.revisions)) {
        const material=await this.storedRevision(projectId,revisionId,root,paths);
        if(material.content.recordingRefs.includes(recordingId))revisions.push({revisionId,displayNumber:catalog.revisions[revisionId]?.displayNumber,cards:material.content.checkpoints.filter(card=>card.anchor.recordingId===recordingId).length});
      }
      for(const draftId of await this.fileIds(paths.drafts)) {
        const material=await this.storedDraft(projectId,draftId,root,paths);
        if(material.content.recordingRefs.includes(recordingId))drafts.push({draftId,name:catalog.drafts[draftId]?.name||'工作副本',cards:material.content.checkpoints.filter(card=>card.anchor.recordingId===recordingId).length});
      }
      return {revisions,drafts};
    });
  }

  private async root(): Promise<string> {
    const root = await fs.realpath(this.dataRoot);
    if (!(await fs.stat(root)).isDirectory()) throw new MaterialError('INVALID_DATA_ROOT', 'BES_DATA must be a directory.');
    return root;
  }
  private async project(root: string, projectId: string): Promise<ProjectPaths> {
    id(projectId, 'projectId');
    let workspace: unknown;
    try { workspace = await readWorkspaceManifest(root); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new MaterialError('NOT_FOUND', 'Workspace does not exist.', 404);
      if (error instanceof SyntaxError) throw new MaterialError('INVALID_RECORD', 'Workspace is unreadable or damaged.', 500);
      throw error;
    }
    const matches = isRecord(workspace) && workspace.schemaVersion === 1 && Array.isArray(workspace.projects)
      ? workspace.projects.filter((item: unknown): item is Record<string, unknown> => isRecord(item) && item.id === projectId) : [];
    if (matches.length !== 1) {
      throw new MaterialError('UNKNOWN_PROJECT', 'Project is not registered in this data root.', 404);
    }
    const objective = matches[0].objective ?? '';
    if (typeof objective !== 'string') throw new MaterialError('INVALID_RECORD', 'Invalid project objective.', 500);
    this.access.getStore()?.authorize();
    const projects = await directory(root, 'projects');
    const project = await directory(projects, projectId);
    const material = await directory(project, 'materials');
    return { projectId, objective, material, drafts: await directory(material, 'drafts'), revisions: await directory(material, 'revisions') };
  }
  private async withProject<T>(projectId: string, operation: (root: string, paths: ProjectPaths) => Promise<T>): Promise<T> {
    this.access.getStore()?.authorize();
    const root = await this.root();
    const paths = await this.project(root, projectId);
    this.access.getStore()?.authorize();
    return operation(root, paths);
  }
  private async locked<T>(projectId: string, operation: (root: string, paths: ProjectPaths) => Promise<T>): Promise<T> {
    return this.withProject(projectId, async (root, paths) => {
      let lock: Awaited<ReturnType<typeof claimWriterLock>> | undefined;
      for (let attempt = 0; attempt < 30; attempt++) {
        try { lock = await claimWriterLock(paths.material); break; }
        catch (error) {
          if (!(error instanceof WriterLockError) || error.code !== 'WRITER_BUSY' || attempt === 29) throw error;
          await delay(Math.min(20 * (attempt + 1), 200));
        }
      }
      if (!lock) throw new MaterialError('WRITER_BUSY', 'Material writer did not become available.', 409);
      try { this.access.getStore()?.authorize(); return await operation(root, paths); } finally { await lock.release(); }
    });
  }
  private async storedDraft(projectId: string, draftId: string, root: string, paths: ProjectPaths): Promise<TaskMaterialDraft> {
    id(draftId, 'draftId');
    const raw = await readJson(path.join(paths.drafts, `${draftId}.json`), root, true);
    if (!isRecord(raw) || raw.schemaVersion !== 1 || raw.projectId !== projectId || raw.draftId !== draftId ||
      !Number.isSafeInteger(raw.draftRevision) || Number(raw.draftRevision) < 0 ||
      (raw.baseRevisionId !== undefined && typeof raw.baseRevisionId !== 'string') ||
      typeof raw.updatedAt !== 'string') throw new MaterialError('INVALID_RECORD', 'Draft identity or schema is damaged.', 500);
    const content = validateContent(raw.content);
    await this.checkScopedSources(projectId, content, true);
    return { schemaVersion: 1, projectId, draftId, draftRevision: raw.draftRevision as number,
      ...(raw.baseRevisionId === undefined ? {} : { baseRevisionId: id(raw.baseRevisionId, 'baseRevisionId') }),
      author: authorOf(raw.author), updatedAt: raw.updatedAt, content };
  }
  private async storedRevision(projectId: string, revisionId: string, root: string, paths: ProjectPaths): Promise<TaskMaterialRevision> {
    id(revisionId, 'revisionId');
    const raw = await readJson(path.join(paths.revisions, `${revisionId}.json`), root, true);
    if (!isRecord(raw) || raw.schemaVersion !== 1 || raw.projectId !== projectId || raw.revisionId !== revisionId ||
      (raw.parentRevisionId !== undefined && typeof raw.parentRevisionId !== 'string') || typeof raw.createdAt !== 'string') {
      throw new MaterialError('INVALID_RECORD', 'Revision identity or schema is damaged.', 500);
    }
    const content = validateContent(raw.content);
    const contentHash = checkHash(raw.contentHash);
    if (materialContentHash(content) !== contentHash) throw new MaterialError('HASH_MISMATCH', 'Revision content differs from its immutable hash.', 409);
    await this.checkScopedSources(projectId, content, true);
    return { schemaVersion: 1, projectId, revisionId,
      ...(raw.parentRevisionId === undefined ? {} : { parentRevisionId: id(raw.parentRevisionId, 'parentRevisionId') }),
      ...(Array.isArray(raw.sourceIssues) && raw.sourceIssues.every(item => typeof item === 'string') ? { sourceIssues: raw.sourceIssues } : {}),
      contentHash, createdAt: raw.createdAt, author: authorOf(raw.author), content };
  }
  private async checkRecordingRefs(root: string, projectId: string, content: MaterialContent, previous?: MaterialContent): Promise<void> {
    await this.checkScopedSources(projectId, content);
    for (const recordingId of content.recordingRefs) {
      if(previous?.recordingRefs.includes(recordingId))continue;
      id(recordingId, 'recordingId');
      const runs = path.join(root, 'runs');
      const run = path.join(runs, recordingId);
      let manifest: unknown;
      try { manifest = await readJson(path.join(run, 'manifest.json'), root); }
      catch (error) {
        if (error instanceof MaterialError && error.code === 'NOT_FOUND') throw new MaterialError('INVALID_SOURCE', `Recording ${recordingId} does not exist.`, 422);
        throw error;
      }
      if (!isRecord(manifest) || manifest.id !== recordingId || manifest.projectId !== projectId ||
        manifest.schemaVersion !== 1 && manifest.schemaVersion !== 2) {
        throw new MaterialError('INVALID_SOURCE', `Recording ${recordingId} does not belong to this project or has an unsupported manifest.`, 422);
      }
    }
    if (content.checkpoints.length && !this.sourceVerifier) throw new MaterialError('SOURCE_VERIFIER_REQUIRED', 'Checkpoint anchors require a recording source verifier.', 409);
    for (const checkpoint of content.checkpoints) {
      if(previous?.checkpoints.some(old=>old.id===checkpoint.id&&JSON.stringify(old.anchor)===JSON.stringify(checkpoint.anchor)))continue;
      const reliability = await this.sourceVerifier!.position(checkpoint.anchor);
      if (reliability === 'unsupported') throw new MaterialError('INVALID_SOURCE', `Checkpoint ${checkpoint.id} has unsupported historical identity.`);
      if (reliability !== 'reliable' && content.annotations.some(annotation => annotation.checkpointId === checkpoint.id && annotation.bindingStatus === 'bound')) {
        throw new MaterialError('INVALID_SOURCE', `Checkpoint ${checkpoint.id} cannot have bound elements in a source gap.`);
      }
    }
    for (const annotation of content.annotations) {
      if(previous?.annotations.some(old=>old.id===annotation.id&&old.bindingStatus===annotation.bindingStatus&&JSON.stringify(old.target)===JSON.stringify(annotation.target)))continue;
      if (annotation.bindingStatus === 'bound' && annotation.target && !await this.sourceVerifier!.target(annotation.target)) throw new MaterialError('INVALID_SOURCE', `Annotation ${annotation.id} target is not recorded.`);
    }
    for (const field of content.fields) {
      for (const example of field.examples ?? []) {
        const prior = previous?.fields.find(item => item.id === field.id)?.examples?.find(item => item.id === example.id);
        if (prior && stable(prior) === stable(example)) continue;
        if (example.bindingStatus === 'bound' && (!this.sourceVerifier || await this.sourceVerifier.position(example.target.position) !== 'reliable' || !await this.sourceVerifier.target(example.target))) throw new MaterialError('INVALID_SOURCE', `Field example ${example.id} is not reliable recorded source.`);
      }
      if(previous?.fields.some(old=>old.id===field.id&&old.bindingStatus===field.bindingStatus&&JSON.stringify(old.target)===JSON.stringify(field.target)))continue;
      if (field.target && field.bindingStatus === 'bound') {
        if (!this.sourceVerifier || await this.sourceVerifier.position(field.target.position) !== 'reliable' || !await this.sourceVerifier.target(field.target)) {
          throw new MaterialError('INVALID_SOURCE', `Field ${field.id} target is not reliable recorded source.`);
        }
      }
    }
  }
  private async newDraft(projectId: string, author: MaterialAuthor, root: string, paths: ProjectPaths, baseRevisionId?: string, operationId?:string): Promise<TaskMaterialDraft> {
    let receipt:TaskMaterialDraft|undefined;
    const receiptFile=operationId?path.join(paths.material,`create-${operationId}.receipt`):undefined;
    if(receiptFile){
      try{receipt=await readJson(receiptFile,root,true) as TaskMaterialDraft;}
      catch(error){if(!(error instanceof MaterialError)||error.code!=='NOT_FOUND')throw error;}
      if(receipt){
        if(receipt.schemaVersion!==1||receipt.draftRevision!==0||typeof receipt.updatedAt!=='string')throw new MaterialError('INVALID_RECORD','Creation receipt is damaged.',409);
        if(receipt.projectId!==projectId||receipt.author!==author||receipt.baseRevisionId!==baseRevisionId||receipt.draftId!==`create-${operationId}`)throw new MaterialError('OPERATION_CONFLICT','Creation operation belongs to another request.',409);
        try{return await this.storedDraft(projectId,receipt.draftId,root,paths);}
        catch(error){if(!(error instanceof MaterialError)||error.code!=='NOT_FOUND')throw error;}
        validateContent(receipt.content);await this.checkScopedSources(projectId,receipt.content);
        await createJson(path.join(paths.drafts,`${receipt.draftId}.json`),receipt);this.changed(projectId);return receipt;
      }
    }
    const base = baseRevisionId === undefined ? undefined : await this.storedRevision(projectId, baseRevisionId, root, paths);
    const draft: TaskMaterialDraft = { schemaVersion: 1, projectId, draftId: operationId?`create-${operationId}`:randomUUID(), draftRevision: 0,
      ...(base ? { baseRevisionId: base.revisionId } : {}), author, updatedAt: new Date().toISOString(),
      content: clone(base?.content ?? { ...EMPTY, taskBrief: { objective: paths.objective, scope: '' } }) };
    if(receiptFile)await writeRecord(receiptFile,draft);
    await createJson(path.join(paths.drafts, `${draft.draftId}.json`), draft);
    this.changed(projectId);
    return draft;
  }
  async createDraft(projectId: string, author: MaterialAuthor, baseRevisionId?: string, operationId?:string): Promise<TaskMaterialDraft> {
    authorOf(author);if(operationId){id(operationId,'operationId');id(`create-${operationId}`,'created draftId');}
    return this.locked(projectId, (root, paths) => this.newDraft(projectId, author, root, paths, baseRevisionId,operationId));
  }
  getDraft(projectId: string, draftId: string): Promise<TaskMaterialDraft> {
    return this.withProject(projectId, (root, paths) => this.storedDraft(projectId, draftId, root, paths));
  }
  async updateDraft(projectId: string, draftId: string, expectedDraftRevision: number, content: MaterialContent, author: MaterialAuthor): Promise<DraftUpdateResult> {
    revisionNumber(expectedDraftRevision); authorOf(author);
    const validated = validateContent(content);
    return this.locked(projectId, async (root, paths) => {
      const current = await this.storedDraft(projectId, draftId, root, paths);
      if (current.draftRevision !== expectedDraftRevision) return { status: 'conflict', current, expectedDraftRevision };
      await this.checkRecordingRefs(root, projectId, validated, current.content);
      const draft: TaskMaterialDraft = { ...current, draftRevision: current.draftRevision + 1, author, updatedAt: new Date().toISOString(), content: validated };
      await writeRecord(path.join(paths.drafts, `${draftId}.json`), draft);
      this.changed(projectId);
      return { status: 'saved', draft };
    });
  }
  private async developmentIssues(root: string, projectId: string, content: MaterialContent) {
    const recordings = await this.archiveSources(root, projectId, content, false, true);
    const issues = recordings.filter(item => item.status !== 'sealed').map(item => 'recording:' + item.id);
    const verifier = this.sourceVerifier;
    async function check(key: string, verify: () => Promise<boolean>) {
      try { if (await verify()) return; }
      catch { issues.push(key + ':unavailable'); return; }
      issues.push(key);
    }
    for (const card of content.checkpoints) {
      await check('checkpoint:' + card.id, async () => await verifier?.position(card.anchor) === 'reliable');
    }
    const reliable = async (target: Parameters<MaterialSourceVerifier['target']>[0]) =>
      !!verifier && await verifier.position(target.position) === 'reliable' && await verifier.target(target);
    for (const note of content.annotations) {
      if (note.bindingStatus === 'bound' && note.target) await check('annotation:' + note.id, () => reliable(note.target!));
    }
    for (const field of content.fields) {
      if (field.bindingStatus === 'bound' && field.target) await check('field:' + field.id, () => reliable(field.target!));
      for (const example of field.examples ?? []) {
        if (example.bindingStatus === 'bound') await check('example:' + field.id + ':' + example.id, () => reliable(example.target));
      }
    }
    return issues;
  }
  private async archiveSources(root: string, projectId: string, content: MaterialContent, preparing = false, development = false) {
    const recordings: Array<{id:string; status:string}> = [];
    for (const recordingId of content.recordingRefs) {
      const manifest = await readJson(path.join(root, 'runs', recordingId, 'manifest.json'), root);
      if (!isRecord(manifest) || manifest.projectId !== projectId || manifest.id !== recordingId ||
          (manifest.schemaVersion !== 1 && manifest.schemaVersion !== 2)) {
        throw new MaterialError('INVALID_SOURCE', 'Recording identity or project mismatch.', 403);
      }
      const { status, sealedAt } = manifest;
      // Recovery retains sealedAt when a prior seal fails integrity checks.
      if (((preparing || development) && status === 'interrupted' && sealedAt === undefined) || (preparing && (status === 'recording' || status === 'sealing'))) {
        recordings.push({ id: recordingId, status });
        continue;
      }
      if (status !== 'sealed' || typeof sealedAt !== 'string' || !Number.isFinite(Date.parse(sealedAt))) {
        throw new MaterialError('RECORDING_NOT_SEALED', `录制 ${recordingId} 未确认封存，无法保存存档版本。请检查来源，工作副本已保留。`, 409);
      }
      recordings.push({ id: recordingId, status });
    }
    return recordings;
  }
  async prepareArchive(projectId: string, draftId: string) {
    return this.withProject(projectId, async(root, paths) => {
      const draft = await this.storedDraft(projectId, draftId, root, paths);
      const recordings = await this.archiveSources(root, projectId, draft.content, true);
      return {draftId,draftRevision:draft.draftRevision,recordings};
    });
  }
  async publicationStatus(projectId:string,operationId:string){
    id(operationId,'operationId');
    return this.withProject(projectId,async(root,paths)=>{
      let journal:{draftId:string;expectedDraftRevision:number;revision:TaskMaterialRevision};
      try { journal=await readJson(path.join(paths.material,`publish-${operationId}.receipt`),root,true) as typeof journal; }
      catch(error){if(error instanceof MaterialError&&error.code==='NOT_FOUND')return {stage:'not-started' as const};throw error;}
      const identity={draftId:journal.draftId,expectedDraftRevision:journal.expectedDraftRevision,revisionId:journal.revision.revisionId,contentHash:journal.revision.contentHash};
      try{await this.storedRevision(projectId,journal.revision.revisionId,root,paths);return {stage:'manifest-saved' as const,...identity};}
      catch(error){if(error instanceof MaterialError&&error.code==='NOT_FOUND')return {stage:'prepared' as const,...identity};throw error;}
    });
  }
  async publish(projectId: string, draftId: string, expectedDraftRevision: number, author: MaterialAuthor, operationId?: string): Promise<TaskMaterialRevision> {
    revisionNumber(expectedDraftRevision); authorOf(author);
    if(operationId)id(operationId,'operationId');
    return this.locked(projectId, async (root, paths) => {
      const draft = await this.storedDraft(projectId, draftId, root, paths);
      const journalFile = operationId ? path.join(paths.material,`publish-${operationId}.receipt`) : undefined;
      let revision:TaskMaterialRevision|undefined;
      let manifestSaved = false;
      if(journalFile) {
        try {
          const journal=await readJson(journalFile,root,true) as {draftId:string;expectedDraftRevision:number;author:MaterialAuthor;revision:TaskMaterialRevision};
          if(journal.draftId!==draftId||journal.expectedDraftRevision!==expectedDraftRevision||journal.author!==author)throw new MaterialError('OPERATION_CONFLICT','Archive operation belongs to a different draft snapshot.',409);
          revision=journal.revision;
          if(revision.projectId!==projectId||materialContentHash(revision.content)!==revision.contentHash)throw new MaterialError('INVALID_RECORD','Archive operation receipt is damaged.',409);
          id(revision.revisionId, 'revisionId');
        } catch(error) { if(!(error instanceof MaterialError)||error.code!=='NOT_FOUND')throw error; }
      }
      if (revision) {
        // A committed revision remains readable after source recovery. Only a
        // prepared receipt needs to establish a new seal before creating it.
        let stored: TaskMaterialRevision | undefined;
        try { stored = await this.storedRevision(projectId, revision.revisionId, root, paths); }
        catch (error) { if (!(error instanceof MaterialError) || error.code !== 'NOT_FOUND') throw error; }
        if (stored) {
          if (stable(stored) !== stable(revision)) throw new MaterialError('OPERATION_CONFLICT','Saved archive manifest differs from its operation receipt.',409);
          manifestSaved = true;
        } else {
          if (revision.sourceIssues) {
            const issues = await this.developmentIssues(root, projectId, revision.content);
            if (stable(issues) !== stable(revision.sourceIssues)) throw new MaterialError('OPERATION_CONFLICT', 'Source diagnostics changed during recovery.', 409);
          } else {
            await this.checkRecordingRefs(root, projectId, revision.content);
            await this.archiveSources(root, projectId, revision.content);
          }
        }
      } else {
        if (draft.draftRevision !== expectedDraftRevision) throw new MaterialConflictError(draft, expectedDraftRevision);
        const sourceIssues = await this.developmentIssues(root, projectId, draft.content);
        revision={schemaVersion:1,...(sourceIssues.length ? {sourceIssues} : {}),projectId,revisionId:randomUUID(),...(draft.baseRevisionId?{parentRevisionId:draft.baseRevisionId}:{}),contentHash:materialContentHash(draft.content),createdAt:new Date().toISOString(),author,content:clone(draft.content)};
        if(journalFile)await writeRecord(journalFile,{draftId,expectedDraftRevision,author,revision});
      }
      if (!manifestSaved) {
        await createJson(path.join(paths.revisions, `${revision.revisionId}.json`), revision);
        this.changed(projectId);
      }
      try {
        if(draft.draftRevision===expectedDraftRevision) {
          if(materialContentHash(draft.content)!==revision.contentHash)throw new MaterialError('OPERATION_CONFLICT','Draft content differs from the saved archive operation.',409);
          await writeRecord(path.join(paths.drafts,`${draftId}.json`),{...draft,draftRevision:draft.draftRevision+1,baseRevisionId:revision.revisionId,updatedAt:new Date().toISOString(),author} satisfies TaskMaterialDraft);
          this.changed(projectId);
        } else if(!journalFile)throw new MaterialConflictError(draft,expectedDraftRevision);
        // On retry after later edits, only complete the directory. Never rewind a draft.
        await this.catalog(projectId,root,paths);
      } catch(error) { throw new MaterialPartialPublishError(revision.revisionId,revision.contentHash,error); }
      return revision;
    });
  }
  async revision(projectId: string, revisionId: string, expectedHash?: string): Promise<TaskMaterialRevision> {
    if (expectedHash !== undefined) checkHash(expectedHash);
    return this.withProject(projectId, async (root, paths) => {
      const revision = await this.storedRevision(projectId, revisionId, root, paths);
      if (expectedHash !== undefined && revision.contentHash !== expectedHash) throw new MaterialError('HASH_MISMATCH', 'Requested material hash does not match the revision.', 409);
      return revision;
    });
  }
  async entityChunk(projectId:string,revisionId:string,expectedHash:string,collection:Exclude<keyof MaterialContent,'taskBrief'|'recordingRefs'>,entityId:string,budget:ReadBudget,exampleIndex?:number) {
    const {item}=await this.entity(projectId,{kind:'revision',id:revisionId,expectedHash},collection,entityId);
    const examples = 'examples' in item ? item.examples ?? [] : [];
    if(exampleIndex!==undefined && (collection!=='fields'||!Number.isSafeInteger(exampleIndex)||exampleIndex<0||exampleIndex>=examples.length))throw new MaterialError('INVALID_REQUEST','Unknown example.');
    const bytes=Buffer.from(JSON.stringify(exampleIndex===undefined?item:examples[exampleIndex]));
    const query=createHash('sha256').update(JSON.stringify([projectId,revisionId,expectedHash,collection,entityId,exampleIndex])).digest('hex');
    const {cursor,maxBytes}=budget;
    if(!Number.isSafeInteger(maxBytes)||maxBytes<1024||maxBytes>28672)throw new MaterialError('INVALID_BUDGET','Invalid entity budget.');
    const offset=cursor===undefined?0:Number(cursor.split('.')[1]);
    if(!Number.isSafeInteger(offset)||offset<0||offset>=bytes.length||(cursor!==undefined&&cursor!==query+'.'+offset))throw new MaterialError('INVALID_CURSOR','Cursor does not belong to this entity.');
    const end=Math.min(bytes.length,offset+Math.floor((maxBytes-512)/4)*3);
    return {encoding:'base64',data:bytes.subarray(offset,end).toString('base64'),offset,totalBytes:bytes.length,exampleCount:examples.length,...(end<bytes.length?{nextCursor:query+'.'+end}:{})};
  }
  pageCollection<K extends CollectionKey>(projectId:string,source:CollectionSource,collection:K,budget:ReadBudget):Promise<BoundedPage<MaterialContent[K][number]>>;
  pageCollection<K extends CollectionKey>(projectId:string,source:CollectionSource,collection:K,budget:ReadBudget,compact:boolean):Promise<BoundedPage<MaterialContent[K][number]|EntityReference>>;
  async pageCollection<K extends Exclude<keyof MaterialContent,"taskBrief">>(projectId: string,
    source: { kind: 'draft'; id: string } | { kind: 'revision'; id: string; expectedHash?: string },
    collection: K, budget: ReadBudget, compact = false): Promise<BoundedPage<MaterialContent[K][number]|EntityReference>> {
    if (!['requirements', 'fields', 'checkpoints', 'annotations', 'recordingRefs'].includes(collection)) throw new MaterialError('INVALID_COLLECTION', 'Unknown material collection.');
    const { maxBytes, limit, cursor } = budget;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1024 || maxBytes > 1024 * 1024 || !Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
      throw new MaterialError('INVALID_BUDGET', 'Material page budget is outside supported limits.');
    }
    const material = source.kind === 'draft' ? await this.getDraft(projectId, source.id) : await this.revision(projectId, source.id, source.expectedHash);
    const identity = 'draftRevision' in material ? `${material.draftRevision}:${materialContentHash(material.content)}` : material.contentHash;
    const query = createHash('sha256').update(`${projectId}:${source.kind}:${source.id}:${identity}:${collection}:${compact}`).digest('hex');
    let offset = 0;
    if (cursor !== undefined) {
      if (cursor.length > 4096) throw new MaterialError('INVALID_CURSOR', 'Material cursor is too long.');
      let parsed: unknown;
      try { parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')); } catch { throw new MaterialError('INVALID_CURSOR', 'Material cursor is malformed.'); }
      if (!isRecord(parsed) || parsed.query !== query || !Number.isSafeInteger(parsed.offset) || Number(parsed.offset) < 0) throw new MaterialError('INVALID_CURSOR', 'Material cursor is stale or belongs to another collection.');
      offset = parsed.offset as number;
    }
    const all = material.content[collection];
    if (offset > all.length) throw new MaterialError('INVALID_CURSOR', 'Material cursor is past the end.');
    const items: (MaterialContent[K][number]|EntityReference)[] = [];
    for (let index = offset; index < all.length && items.length < limit; index++) {
      const next = all[index] as MaterialContent[K][number];
      const candidate = [...items, next];
      const after = index + 1;
      const preview = measured<BoundedPage<MaterialContent[K][number]|EntityReference>>({ items: candidate, outputTruncated: after < all.length,
        ...(after < all.length ? { nextCursor: Buffer.from(JSON.stringify({ query, offset: after })).toString('base64url') } : {}) });
      if (preview.returnedBytes > maxBytes) {
        if (!items.length && compact && typeof next==='object' && next && 'id' in next) {
          const field=collection==='fields'?material.content.fields[index]:undefined;
          const stub:EntityReference={id:next.id,readStatus:'use-materialEntity',...(field?{exampleCount:field.examples?.length??0}:{})};
          items.push(stub);
          break;
        }
        if (!items.length) throw new MaterialError('READ_BUDGET_EXCEEDED', 'One material item exceeds maxBytes; increase the read budget.', 413);
        break;
      }
      items.push(next);
    }
    const next = offset + items.length;
    const page = measured<BoundedPage<MaterialContent[K][number]|EntityReference>>({ items, outputTruncated: next < all.length,
      ...(next < all.length ? { nextCursor: Buffer.from(JSON.stringify({ query, offset: next })).toString('base64url') } : {}) });
    if (page.returnedBytes > maxBytes) throw new MaterialError('READ_BUDGET_EXCEEDED', 'Material page exceeds maxBytes.', 413);
    return page;
  }
  listDrafts(projectId: string, budget: ReadBudget): Promise<BoundedPage<DraftSummary>> {
    return this.listSummaries(projectId, 'draft', budget);
  }
  listRevisions(projectId: string, budget: ReadBudget): Promise<BoundedPage<RevisionSummary>> {
    return this.listSummaries(projectId, 'revision', budget);
  }
  private async listSummaries(projectId: string, kind: 'draft', budget: ReadBudget): Promise<BoundedPage<DraftSummary>>;
  private async listSummaries(projectId: string, kind: 'revision', budget: ReadBudget): Promise<BoundedPage<RevisionSummary>>;
  private async listSummaries(projectId: string, kind: 'draft' | 'revision', budget: ReadBudget): Promise<BoundedPage<DraftSummary | RevisionSummary>> {
    const { maxBytes, limit, cursor } = budget;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1024 || maxBytes > 1024 * 1024 || !Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
      throw new MaterialError('INVALID_BUDGET', 'Material listing budget is outside supported limits.');
    }
    return this.locked(projectId, async (root, paths) => {
      const catalog = await this.catalog(projectId, root, paths);
      const entries: Array<DraftSummary | RevisionSummary> = [];
      for (const key of await this.fileIds(kind === 'draft' ? paths.drafts : paths.revisions)) {
        try {
          if (kind === 'draft') {
            const value = await this.storedDraft(projectId, key, root, paths);
            entries.push({ draftId: key, status: 'available', draftRevision: value.draftRevision, updatedAt: value.updatedAt, author: value.author, baseRevisionId: value.baseRevisionId,
              ...catalog.drafts[key], current: catalog.workingDraftId === key });
          } else {
            const value = await this.storedRevision(projectId, key, root, paths);
            entries.push({ revisionId: key, status: 'available', contentHash: value.contentHash, createdAt: value.createdAt, author: value.author, parentRevisionId: value.parentRevisionId, ...catalog.revisions[key] });
          }
        } catch (error) {
          if (!unavailableRecord(error)) throw error;
          entries.push(kind === 'draft' ? { draftId: key, status: 'unavailable', reason: error.code } : { revisionId: key, status: 'unavailable', reason: error.code });
        }
      }
      const key = (entry: DraftSummary | RevisionSummary) => 'draftId' in entry ? entry.draftId : entry.revisionId;
      const date = (entry: DraftSummary | RevisionSummary) => entry.status === 'available' ? ('updatedAt' in entry ? entry.updatedAt : entry.createdAt) : '';
      entries.sort((a,b)=>date(b).localeCompare(date(a))||(kind==='revision'?Number('displayNumber' in b?b.displayNumber:0)-Number('displayNumber' in a?a.displayNumber:0):0)||key(b).localeCompare(key(a)));
      const query = createHash('sha256').update(JSON.stringify([projectId, kind, catalog.catalogRevision, entries])).digest('hex');
      let offset = 0;
      if (cursor !== undefined) {
        let parsed: unknown;
        try { if (cursor.length > 4096) throw new Error(); parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')); } catch { throw new MaterialError('INVALID_CURSOR', 'Material listing cursor is malformed.'); }
        if (!isRecord(parsed) || parsed.query !== query || !Number.isSafeInteger(parsed.offset) || Number(parsed.offset) < 0 || Number(parsed.offset) > entries.length) throw new MaterialError('INVALID_CURSOR', 'Material listing changed; restart from the first page.');
        offset = Number(parsed.offset);
      }
      const items: Array<DraftSummary | RevisionSummary> = [];
      const pageFor = (values: Array<DraftSummary | RevisionSummary>) => {
        const next = offset + values.length, more = next < entries.length;
        return measured<BoundedPage<DraftSummary | RevisionSummary>>({ items: values, outputTruncated: more,
          ...(more ? { nextCursor: Buffer.from(JSON.stringify({ query, offset: next })).toString('base64url') } : {}) });
      };
      for (const entry of entries.slice(offset, offset + limit)) {
        if (pageFor([...items, entry]).returnedBytes > maxBytes) {
          if (!items.length) throw new MaterialError('READ_BUDGET_EXCEEDED', 'One material summary exceeds maxBytes.', 413);
          break;
        }
        items.push(entry);
      }
      return pageFor(items);
    });
  }

  async diff(projectId: string, fromRevisionId: string, toRevisionId: string, budget: ReadBudget): Promise<BoundedPage<MaterialDifference>> {
    const [before,after]=await Promise.all([this.revision(projectId,fromRevisionId),this.revision(projectId,toRevisionId)]);
    return this.differencePage(before.content,after.content,`${projectId}:${before.revisionId}:${before.contentHash}:${after.revisionId}:${after.contentHash}`,budget);
  }
  async draftDiff(projectId:string,draftId:string,budget:ReadBudget){
    const draft=await this.getDraft(projectId,draftId),before=draft.baseRevisionId?(await this.revision(projectId,draft.baseRevisionId)).content:EMPTY;
    return this.differencePage(before,draft.content,`${projectId}:${draftId}:${draft.draftRevision}:${materialContentHash(draft.content)}`,budget);
  }
  private differencePage(before:MaterialContent,after:MaterialContent,identity:string,budget:ReadBudget):BoundedPage<MaterialDifference>{
    const {maxBytes,limit,cursor}=budget;
    if(!Number.isSafeInteger(maxBytes)||maxBytes<1024||maxBytes>1024*1024||!Number.isSafeInteger(limit)||limit<1||limit>500)throw new MaterialError('INVALID_BUDGET','Diff budget is outside supported limits.');
    const query=createHash('sha256').update(identity).digest('hex');
    let offset = 0;
    if (cursor !== undefined) {
      if (cursor.length > 4096) throw new MaterialError('INVALID_CURSOR', 'Diff cursor is too long.');
      let parsed: unknown;
      try { parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')); } catch { throw new MaterialError('INVALID_CURSOR', 'Diff cursor is malformed.'); }
      if (!isRecord(parsed) || parsed.query !== query || !Number.isSafeInteger(parsed.offset) || Number(parsed.offset) < 0) throw new MaterialError('INVALID_CURSOR', 'Diff cursor does not match this revision pair.');
      offset = parsed.offset as number;
    }
    const all = differences(before, after);
    if (offset > all.length) throw new MaterialError('INVALID_CURSOR', 'Diff cursor is past the end.');
    const items: MaterialDifference[] = [];
    for (let n = offset; n < all.length && items.length < limit; n++) {
      const after = n + 1;
      const preview = measured<BoundedPage<MaterialDifference>>({ items: [...items, all[n]], outputTruncated: after < all.length,
        ...(after < all.length ? { nextCursor: Buffer.from(JSON.stringify({ query, offset: after })).toString('base64url') } : {}) });
      if (preview.returnedBytes > maxBytes) {
        if (!items.length) throw new MaterialError('READ_BUDGET_EXCEEDED', 'One difference exceeds maxBytes; increase the read budget.', 413);
        break;
      }
      items.push(all[n]);
    }
    const next = offset + items.length;
    const page = measured<BoundedPage<MaterialDifference>>({ items, outputTruncated: next < all.length,
      ...(next < all.length ? { nextCursor: Buffer.from(JSON.stringify({ query, offset: next })).toString('base64url') } : {}) });
    if (page.returnedBytes > maxBytes) throw new MaterialError('READ_BUDGET_EXCEEDED', 'Difference page exceeds maxBytes.', 413);
    return page;
  }
}

function differences(before: MaterialContent, after: MaterialContent): MaterialDifference[] {
  const result: MaterialDifference[] = [];
  if (stable(before.taskBrief) !== stable(after.taskBrief)) result.push({ collection: 'taskBrief', id: 'taskBrief', change: !before.taskBrief ? 'added' : !after.taskBrief ? 'removed' : 'changed', changedFields: ['objective', 'scope'].filter(key => stable(before.taskBrief?.[key as 'objective' | 'scope']) !== stable(after.taskBrief?.[key as 'objective' | 'scope'])) });
  for (const collection of ['requirements', 'fields', 'checkpoints', 'annotations'] as const) {
    const left = new Map(before[collection].map(item => [item.id, item]));
    const right = new Map(after[collection].map(item => [item.id, item]));
    for (const entryId of [...new Set([...left.keys(), ...right.keys()])].sort()) {
      const a = left.get(entryId), b = right.get(entryId);
      if (!a || !b) result.push({ collection, id: entryId, change: a ? 'removed' : 'added', changedFields: [] });
      else if (stable(a) !== stable(b)) {
        const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(key => stable((a as unknown as Record<string, unknown>)[key]) !== stable((b as unknown as Record<string, unknown>)[key]));
        result.push({ collection, id: entryId, change: 'changed', changedFields: fields.map(key =>
          collection === 'checkpoints' && key === 'anchor' ? 'checkpoint-anchor-moved' :
          (collection === 'fields' || collection === 'annotations') && key === 'target' ? 'element-rebound' :
          collection === 'requirements' && key === 'rules' ? 'validation-rules' : key) });
      }
    }
  }
  for (const recordingId of [...new Set([...before.recordingRefs, ...after.recordingRefs])].sort()) {
    if (!before.recordingRefs.includes(recordingId) || !after.recordingRefs.includes(recordingId)) result.push({ collection: 'recordingRefs', id: recordingId,
      change: before.recordingRefs.includes(recordingId) ? 'removed' : 'added', changedFields: [] });
  }
  return result;
}
