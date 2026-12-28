import type { MaterialAnnotation, MaterialField } from '@/contracts/materials';
import {
  parseReplayPosition,
  type HistoricalElementRef,
  type HistoricalTarget,
  type ReplayPosition,
} from '@/contracts/recording';
import type { AuthoringInput, AuthoringStage } from '@/contracts/workbench-project';
import type { EditorStorage } from './material-workbench-client';

export const EDITOR_SNAPSHOT_VERSION = 2 as const;
export type EditorPart = 'brief' | 'card' | 'field' | 'annotation' | 'requirement' | 'link';
export type EditorMode = 'summary' | 'card' | 'field' | 'annotation' | 'requirement' | 'brief';
export interface PublicationIdentity {
  draftId: string;
  draftRevision: number;
  operationId: string;
}
export interface RetryCapture extends AuthoringInput {
  stage: AuthoringStage;
  paused?: boolean;
  reason?: string;
  recovered?: { target?: HistoricalElementRef; card: { id: string } };
}
export interface EditorSnapshot {
  schemaVersion: typeof EDITOR_SNAPSHOT_VERSION;
  projectId: string;
  draftId: string;
  draftRevision: number | null;
  publication: PublicationIdentity | null;
  newCardAnchor: ReplayPosition | null;
  editor: EditorMode;
  briefObjective: string;
  briefScope: string;
  cardId: string;
  title: string;
  notes: string;
  kind: 'observation' | 'requirement';
  cardRequirementIds: string[];
  newCardRequirement: string;
  requirementId: string;
  requirementDescription: string;
  rulesJson: string;
  fieldId: string;
  fieldName: string;
  fieldDescription: string;
  fieldDataset: string;
  fieldPath: string;
  fieldPolicy: MaterialField['sourcePolicy'];
  fieldValueType: NonNullable<MaterialField['valueType']> | '';
  sourceProofJson: string;
  technicalDirty: boolean;
  fieldTarget: HistoricalTarget | null;
  fieldCheckpointId: string;
  fieldAnnotationId: string;
  annotationId: string;
  annotationTarget: HistoricalTarget | null;
  annotationText: string;
  interpretation: MaterialAnnotation['interpretation'];
  bindingAction: 'keep' | 'set' | 'clear' | 'append' | 'review';
  dirty: EditorPart[];
  retryCapture: RetryCapture | null;
}
export interface SnapshotContext {
  projectId: string;
  draftId: string;
  objective?: string;
  scope?: string;
}
export type SnapshotRead =
  | { kind: 'missing' }
  | { kind: 'current' | 'legacy'; snapshot: EditorSnapshot; needsReview: boolean }
  | { kind: 'corrupt'; raw: string; reason: string };

export function emptyEditorSnapshot(context: SnapshotContext): EditorSnapshot {
  return {
    schemaVersion: EDITOR_SNAPSHOT_VERSION,
    projectId: context.projectId,
    draftId: context.draftId,
    draftRevision: null,
    publication: null,
    newCardAnchor: null,
    editor: 'summary',
    briefObjective: context.objective ?? '',
    briefScope: context.scope ?? '',
    cardId: '',
    title: '',
    notes: '',
    kind: 'observation',
    cardRequirementIds: [],
    newCardRequirement: '',
    requirementId: '',
    requirementDescription: '',
    rulesJson: '[]',
    fieldId: '',
    fieldName: '',
    fieldDescription: '',
    fieldDataset: 'records',
    fieldPath: '',
    fieldPolicy: 'any-evidenced',
    fieldValueType: '',
    sourceProofJson: '',
    technicalDirty: false,
    fieldTarget: null,
    fieldCheckpointId: '',
    fieldAnnotationId: '',
    annotationId: '',
    annotationTarget: null,
    annotationText: '',
    interpretation: 'observed',
    bindingAction: 'keep',
    dirty: [],
    retryCapture: null,
  };
}
const strings = [
  'briefObjective',
  'briefScope',
  'cardId',
  'title',
  'notes',
  'newCardRequirement',
  'requirementId',
  'requirementDescription',
  'rulesJson',
  'fieldId',
  'fieldName',
  'fieldDescription',
  'fieldDataset',
  'fieldPath',
  'sourceProofJson',
  'fieldCheckpointId',
  'fieldAnnotationId',
  'annotationId',
  'annotationText',
] as const;
const parts: readonly EditorPart[] = [
  'brief',
  'card',
  'field',
  'annotation',
  'requirement',
  'link',
];
const modes: readonly EditorMode[] = [
  'summary',
  'card',
  'field',
  'annotation',
  'requirement',
  'brief',
];
const stages: readonly AuthoringStage[] = [
  'not-captured',
  'acquiring',
  'unknown',
  'interrupted',
  'source-expired',
  'receipt-saved',
  'associated',
];
const own = (item: Record<string, unknown>, key: string) => Object.hasOwn(item, key);
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('恢复记录必须是对象。');
  return value as Record<string, unknown>;
};
function text(value: unknown, name: string): string {
  if (typeof value !== 'string') throw new Error(name + ' 必须是文字。');
  return value;
}
function identity(value: unknown, name: string): string {
  const result = text(value, name);
  if (!result.trim()) throw new Error(name + ' 缺少标识。');
  return result;
}
function integer(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error(name + ' 必须是非负整数。');
  return value;
}
function boolean(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new Error(name + ' 必须是布尔值。');
  return value;
}
function member<T extends string>(value: unknown, allowed: readonly T[], name: string): T {
  if (typeof value !== 'string' || !allowed.includes(value as T))
    throw new Error(name + ' 含有不支持的值。');
  return value as T;
}
function target(value: unknown): HistoricalTarget {
  const item = object(value),
    position = parseReplayPosition(item.position);
  if (item.kind === 'dom-node')
    return {
      kind: 'dom-node',
      position,
      frameId: identity(item.frameId, 'frameId'),
      mirrorScopeId: identity(item.mirrorScopeId, 'mirrorScopeId'),
      nodeId: integer(item.nodeId, 'nodeId'),
    };
  if (item.kind !== 'visual-region') throw new Error('历史目标类型不可识别。');
  const rect = object(item.rect);
  for (const key of ['x', 'y', 'width', 'height'])
    if (typeof rect[key] !== 'number' || !Number.isFinite(rect[key]))
      throw new Error('历史区域坐标无效。');
  if ((rect.width as number) <= 0 || (rect.height as number) <= 0)
    throw new Error('历史区域尺寸无效。');
  return {
    kind: 'visual-region',
    position,
    artifactId: identity(item.artifactId, 'artifactId'),
    rect: {
      x: rect.x as number,
      y: rect.y as number,
      width: rect.width as number,
      height: rect.height as number,
    },
  };
}
function publication(value: unknown, context: SnapshotContext): PublicationIdentity | null {
  if (value === null) return null;
  const item = object(value);
  const result = {
    draftId: identity(item.draftId, 'draftId'),
    draftRevision: integer(item.draftRevision, 'draftRevision'),
    operationId: identity(item.operationId, 'operationId'),
  };
  if (result.draftId !== context.draftId) throw new Error('存档回执属于其他工作副本。');
  return result;
}
function retry(value: unknown, context: SnapshotContext): RetryCapture | null {
  if (value === null) return null;
  const item = object(value);
  const result: RetryCapture = {
    projectId: identity(item.projectId, 'projectId'),
    draftId: identity(item.draftId, 'draftId'),
    operationId: identity(item.operationId, 'operationId'),
    stage: member(item.stage, stages, 'stage'),
  };
  if (result.projectId !== context.projectId || result.draftId !== context.draftId)
    throw new Error('采集恢复操作属于其他资料。');
  for (const key of ['title', 'notes', 'fieldId', 'pageId', 'derivedFrom', 'reason'] as const)
    if (own(item, key)) result[key] = text(item[key], key);
  for (const key of ['selection', 'paused'] as const)
    if (own(item, key)) result[key] = boolean(item[key], key);
  if (own(item, 'purpose'))
    result.purpose = member(item.purpose, ['field', 'observation'] as const, 'purpose');
  if (own(item, 'selectionId'))
    result.selectionId = item.selectionId === null ? null : text(item.selectionId, 'selectionId');
  for (const key of ['generation', 'leaseEpoch'] as const)
    if (own(item, key)) result[key] = item[key] === null ? null : integer(item[key], key);
  if (own(item, 'recovered')) {
    const recovered = object(item.recovered),
      card = object(recovered.card);
    result.recovered = { card: { id: identity(card.id, 'card.id') } };
    if (own(recovered, 'target')) {
      const recoveredTarget = target(recovered.target);
      if (recoveredTarget.kind !== 'dom-node') throw new Error('采集元素类型无效。');
      result.recovered.target = recoveredTarget;
    }
  }
  return result;
}
/** No parsed value reaches React state until the whole snapshot is validated. */
export function decodeEditorSnapshot(raw: string | null, context: SnapshotContext): SnapshotRead {
  if (raw === null) return { kind: 'missing' };
  try {
    const item = object(JSON.parse(raw) as unknown),
      legacy = !own(item, 'schemaVersion');
    const oldBinding = legacy || item.schemaVersion === 1;
    if (!oldBinding && item.schemaVersion !== EDITOR_SNAPSHOT_VERSION)
      throw new Error('恢复记录版本不受支持。');
    if (!legacy && (item.projectId !== context.projectId || item.draftId !== context.draftId))
      throw new Error('恢复记录属于其他资料。');
    const snapshot = emptyEditorSnapshot(context);
    const present = (key: string) => {
      if (own(item, key)) return true;
      if (legacy) return false;
      throw new Error('恢复记录缺少 ' + key + '。');
    };
    for (const key of strings) if (present(key)) snapshot[key] = text(item[key], key);
    if (present('draftRevision'))
      snapshot.draftRevision =
        // The old editor persisted -1 after restoring a missing CAS revision.
        // Migrate only that legacy sentinel; current negatives remain invalid.
        (legacy && item.draftRevision === -1) || (item.draftRevision === null && !legacy)
          ? null
          : integer(item.draftRevision, 'draftRevision');
    if (present('editor')) snapshot.editor = member(item.editor, modes, 'editor');
    else if (legacy) snapshot.editor = 'card';
    if (present('kind')) snapshot.kind = member(item.kind, ['observation', 'requirement'], 'kind');
    if (present('fieldPolicy'))
      snapshot.fieldPolicy = member(
        item.fieldPolicy,
        ['any-evidenced', 'page-displayed'],
        'fieldPolicy',
      );
    if (present('fieldValueType'))
      snapshot.fieldValueType = member(
        item.fieldValueType,
        ['', 'string', 'number', 'boolean', 'object', 'array', 'null'],
        'fieldValueType',
      );
    if (present('interpretation'))
      snapshot.interpretation = member(
        item.interpretation,
        ['observed', 'inferred', 'unverified'],
        'interpretation',
      );
    if (present('bindingAction'))
      snapshot.bindingAction = member(
        item.bindingAction,
        oldBinding ? ['keep', 'set', 'clear'] : ['keep', 'set', 'clear', 'append', 'review'],
        'bindingAction',
      );
    if (present('technicalDirty'))
      snapshot.technicalDirty = boolean(item.technicalDirty, 'technicalDirty');
    if (present('cardRequirementIds')) {
      if (!Array.isArray(item.cardRequirementIds))
        throw new Error('cardRequirementIds 必须是标识数组。');
      snapshot.cardRequirementIds = item.cardRequirementIds.map((value) =>
        identity(value, 'requirementId'),
      );
    }
    if (present('dirty')) {
      if (!Array.isArray(item.dirty)) throw new Error('dirty 必须是编辑范围数组。');
      snapshot.dirty = item.dirty.map((value) => member(value, parts, 'dirty'));
    } else
      snapshot.dirty = [
        ...(snapshot.cardId ? ['card' as const] : []),
        ...(snapshot.requirementId ? ['requirement' as const] : []),
        ...(snapshot.fieldName ? ['field' as const] : []),
        ...(snapshot.annotationText ? ['annotation' as const] : []),
      ];
    if (present('newCardAnchor'))
      snapshot.newCardAnchor =
        item.newCardAnchor === null ? null : parseReplayPosition(item.newCardAnchor);
    if (present('fieldTarget'))
      snapshot.fieldTarget = item.fieldTarget === null ? null : target(item.fieldTarget);
    // V1 wrote "set" for both replacement and addition. Never infer which
    // choice the author made for an existing field, even on a second reload.
    if (oldBinding && snapshot.bindingAction === 'set' && snapshot.fieldId)
      snapshot.bindingAction = 'review';
    if (snapshot.bindingAction === 'append' || snapshot.bindingAction === 'review') {
      if (
        !snapshot.fieldId ||
        !snapshot.fieldTarget ||
        !snapshot.fieldCheckpointId ||
        !snapshot.dirty.includes('field')
      )
        throw new Error('字段例证缺少完整的绑定意图。');
    }
    if (present('annotationTarget'))
      snapshot.annotationTarget =
        item.annotationTarget === null ? null : target(item.annotationTarget);
    if (present('publication')) snapshot.publication = publication(item.publication, context);
    if (present('retryCapture')) snapshot.retryCapture = retry(item.retryCapture, context);
    return {
      kind: oldBinding ? 'legacy' : 'current',
      snapshot,
      needsReview: snapshot.draftRevision === null || !own(item, 'dirty'),
    };
  } catch (error) {
    return {
      kind: 'corrupt',
      raw,
      reason: error instanceof Error ? error.message : '恢复记录不可读。',
    };
  }
}
export function encodeEditorSnapshot(snapshot: EditorSnapshot): string {
  return JSON.stringify(snapshot);
}
/** Keep rejected/legacy bytes at a separate key; a failed copy never authorizes overwrite. */
export function preserveEditorSnapshot(
  storage: EditorStorage,
  key: string,
  raw: string,
  kind: 'corrupt' | 'legacy',
): string | null {
  const base = key + '.retained.' + kind;
  try {
    const existing = storage.getItem(base);
    if (existing === raw) return base;
    const retainedKey = existing === null ? base : base + '.' + crypto.randomUUID();
    storage.setItem(retainedKey, raw);
    return retainedKey;
  } catch {
    return null;
  }
}
