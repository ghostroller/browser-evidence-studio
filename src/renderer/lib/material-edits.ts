import type {
  CheckpointCard,
  MaterialAnnotation,
  MaterialField,
  MaterialRequirement,
} from '@/contracts/materials';
import { sameReplayPosition, type ReplayPosition } from '@/contracts/recording';
import type { MaterialEdit } from '@/contracts/workbench-project';
import type { EditorPart, EditorSnapshot } from './editor-snapshot';

export interface MaterialEditContext {
  card?: CheckpointCard;
  selectedRequirement?: MaterialRequirement;
  selectedField?: MaterialField;
  existingAnnotation?: MaterialAnnotation;
  bindingCard?: CheckpointCard;
  currentRequirements: readonly MaterialRequirement[];
  fields: readonly MaterialField[];
  annotations: readonly MaterialAnnotation[];
  recordingRefs: readonly string[];
  position?: ReplayPosition | null;
  createdAt: string;
  ids: {
    checkpoint: string;
    requirement: string;
    linkedRequirement: string;
    field: string;
    annotation: string;
    example: string;
  };
}
export interface MaterialEditPlan {
  edits: MaterialEdit[];
  nextCard?: CheckpointCard;
  nextRequirement?: MaterialRequirement;
  linkedRequirement?: MaterialRequirement;
  nextField?: MaterialField;
  nextAnnotation?: MaterialAnnotation;
}
const unique = (values: readonly string[]) => [...new Set(values)];

/** Compiles a detached edit plan without IO, React state, identity generation or
 * input mutation. The service validates advanced rule/proof JSON and owns CAS.
 */
export function buildMaterialEdits(
  snapshot: EditorSnapshot,
  parts: ReadonlySet<EditorPart>,
  context: MaterialEditContext,
): MaterialEditPlan {
  const {
    briefObjective,
    briefScope,
    cardId,
    title,
    notes,
    kind,
    cardRequirementIds,
    newCardRequirement,
    requirementId,
    requirementDescription,
    rulesJson,
    fieldId,
    fieldName,
    fieldDescription,
    fieldDataset,
    fieldPath,
    fieldPolicy,
    fieldValueType,
    sourceProofJson,
    technicalDirty,
    fieldTarget,
    fieldCheckpointId,
    fieldAnnotationId,
    annotationId,
    annotationTarget,
    annotationText,
    interpretation,
    bindingAction,
    newCardAnchor,
  } = snapshot;
  const { card, selectedRequirement, selectedField, currentRequirements, position } = context;
  const appendExample = bindingAction === 'append';
  const edits: MaterialEdit[] = [];
  let nextCard = card ? structuredClone(card) : undefined;
  let nextRequirement = selectedRequirement ? structuredClone(selectedRequirement) : undefined;
  let linkedRequirement: MaterialRequirement | undefined;
  let nextField: MaterialField | undefined;
  let nextAnnotation: MaterialAnnotation | undefined;

  if (parts.has('brief'))
    edits.push({
      operation: 'task-brief',
      taskBrief: { objective: briefObjective, scope: briefScope },
    });
  if (parts.has('card')) {
    const anchor = card?.anchor ?? newCardAnchor ?? position;
    if (!anchor) throw new Error('先在可靠的历史时间轴上选择位置。');
    if (!title.trim()) throw new Error('输入 checkpoint 标题。');
    if (cardId && !card) throw new Error('当前卡片尚未加载，不能将它当作新卡片保存。');
    nextCard = {
      ...card,
      id: card?.id ?? context.ids.checkpoint,
      kind,
      anchor,
      capturedAt: card?.capturedAt ?? new Date(anchor.sourceTimeMs).toISOString(),
      createdAt: card?.createdAt ?? context.createdAt,
      title: title.trim(),
      notes,
      requirementIds: unique(cardRequirementIds),
      annotationIds: card?.annotationIds ?? [],
    };
  }
  if (parts.has('requirement')) {
    if (requirementId && !selectedRequirement) throw new Error('当前需求尚未加载。');
    if (!requirementDescription.trim()) throw new Error('输入需求含义。');
    const rules = JSON.parse(rulesJson);
    if (!Array.isArray(rules)) throw new Error('规则必须是数组。');
    nextRequirement = {
      ...selectedRequirement,
      id: selectedRequirement?.id ?? context.ids.requirement,
      description: requirementDescription.trim(),
      rules,
      fieldIds: selectedRequirement?.fieldIds ?? [],
    };
  }
  if (parts.has('link')) {
    if (!nextCard || !newCardRequirement.trim()) throw new Error('先选择卡片并输入新需求的含义。');
    linkedRequirement = {
      id: context.ids.linkedRequirement,
      description: newCardRequirement.trim(),
      rules: [],
      fieldIds: [],
    };
    nextCard.requirementIds = unique([...nextCard.requirementIds, linkedRequirement.id]);
  }
  if (parts.has('annotation')) {
    if (!nextCard || !annotationText.trim()) throw new Error('选择卡片并填写注释；元素可选。');
    if (annotationTarget && !sameReplayPosition(annotationTarget.position, nextCard.anchor))
      throw new Error('注释元素必须来自卡片的精确历史位置。');
    if (annotationId && !context.existingAnnotation) throw new Error('当前注释尚未加载。');
    nextAnnotation = {
      id: annotationId || context.ids.annotation,
      checkpointId: nextCard.id,
      ...(annotationTarget ? { target: annotationTarget } : {}),
      text: annotationText.trim(),
      author: 'human',
      interpretation,
      bindingStatus: annotationTarget ? 'bound' : 'none',
    };
    nextCard.annotationIds = unique([...nextCard.annotationIds, nextAnnotation.id]);
  }
  if (parts.has('field')) {
    if (bindingAction === 'review') throw new Error('请确认旧记录中的字段例证应当追加还是替换。');
    if (appendExample && (!selectedField || !fieldTarget || !fieldCheckpointId))
      throw new Error('追加例证必须指定已有字段、保存点和元素。');
    if (!nextRequirement) {
      if (currentRequirements.length > 1) throw new Error('请按业务名称选择此字段所属需求。');
      nextRequirement =
        currentRequirements.length === 1
          ? structuredClone(currentRequirements[0])
          : {
              id: context.ids.requirement,
              description: requirementDescription.trim() || '当前保存点的数据要求',
              dataset: fieldDataset || 'records',
              rules: [],
              fieldIds: [],
            };
    }
    if (nextCard)
      nextCard.requirementIds = unique([...nextCard.requirementIds, nextRequirement.id]);
    if (fieldId && !selectedField) throw new Error('当前字段尚未加载。');
    if (!fieldName.trim() || !fieldDescription.trim() || !fieldDataset.trim())
      throw new Error('字段需要数据集、名称和明确含义。');
    nextField = {
      ...selectedField,
      id: selectedField?.id ?? context.ids.field,
      dataset: fieldDataset.trim(),
      name: fieldName.trim(),
      description: fieldDescription.trim(),
      sourcePolicy: fieldPolicy,
    };
    if (technicalDirty || !selectedField) {
      if (fieldPath.trim()) nextField.outputPath = fieldPath.trim();
      else delete nextField.outputPath;
      if (sourceProofJson.trim()) nextField.sourceProof = JSON.parse(sourceProofJson);
      else delete nextField.sourceProof;
    }
    if (fieldValueType) nextField.valueType = fieldValueType;
    else delete nextField.valueType;
    const target =
      bindingAction === 'clear'
        ? null
        : bindingAction === 'keep'
          ? (selectedField?.target ?? fieldTarget)
          : fieldTarget;
    if (target && !appendExample) {
      nextField.target = target;
      if (bindingAction === 'set') {
        const bindingCard = fieldCheckpointId ? context.bindingCard : nextCard;
        if (!bindingCard || !sameReplayPosition(target.position, bindingCard.anchor))
          throw new Error('字段元素必须来自其保存点的精确历史位置。');
        nextField.checkpointId = bindingCard.id;
        nextField.bindingStatus = 'bound';
        delete nextField.annotationId;
      }
    }
    if (fieldAnnotationId && !appendExample) {
      const annotation =
        nextAnnotation?.id === fieldAnnotationId
          ? nextAnnotation
          : context.annotations.find((item) => item.id === fieldAnnotationId);
      if (!annotation || JSON.stringify(annotation.target) !== JSON.stringify(target))
        throw new Error('字段注释必须绑定相同的历史元素。');
      nextField.annotationId = annotation.id;
      nextField.checkpointId = annotation.checkpointId;
    } else if (bindingAction !== 'keep' && !appendExample) delete nextField.annotationId;
    nextRequirement.fieldIds = unique([...nextRequirement.fieldIds, nextField.id]);
  }

  if (
    nextCard &&
    ['card', 'annotation', 'link', 'field'].some((part) => parts.has(part as EditorPart))
  ) {
    if (!context.recordingRefs.includes(nextCard.anchor.recordingId))
      edits.push({
        operation: 'recordings',
        recordingRefs: [...context.recordingRefs, nextCard.anchor.recordingId],
      });
    edits.push({ operation: 'upsert', collection: 'checkpoints', item: nextCard });
  }
  if (nextAnnotation) {
    const existing = context.annotations.find((item) => item.id === nextAnnotation.id);
    if (existing && JSON.stringify(existing.target) !== JSON.stringify(nextAnnotation.target)) {
      for (const field of context.fields) {
        if (field.annotationId !== nextAnnotation.id) continue;
        if (nextField?.id === field.id) {
          if (bindingAction !== 'set') {
            delete nextField.annotationId;
            nextField.bindingStatus = 'needs-rebind';
          }
        } else
          edits.push({
            operation: 'upsert',
            collection: 'fields',
            item: { ...field, annotationId: undefined, bindingStatus: 'needs-rebind' },
          });
      }
    }
    edits.push({ operation: 'upsert', collection: 'annotations', item: nextAnnotation });
  }
  if (nextField) edits.push({ operation: 'upsert', collection: 'fields', item: nextField });
  if (nextRequirement && (parts.has('requirement') || parts.has('field')))
    edits.unshift({
      operation: 'upsert',
      collection: 'requirements',
      item: nextRequirement,
    });
  if (linkedRequirement)
    edits.unshift({ operation: 'upsert', collection: 'requirements', item: linkedRequirement });
  if (nextField && appendExample && fieldTarget && fieldCheckpointId)
    edits.push({
      operation: 'add-field-example',
      fieldId: nextField.id,
      example: {
        id: context.ids.example,
        checkpointId: fieldCheckpointId,
        target: fieldTarget,
        bindingStatus: 'bound',
      },
    });
  if (nextField && bindingAction !== 'append' && bindingAction !== 'review')
    edits.push({
      operation: 'field-binding',
      fieldId: nextField.id,
      binding:
        bindingAction === 'set' && fieldTarget && nextField.checkpointId
          ? {
              kind: 'set',
              target: fieldTarget,
              checkpointId: nextField.checkpointId,
              ...(fieldAnnotationId ? { annotationId: fieldAnnotationId } : {}),
            }
          : { kind: bindingAction === 'clear' ? 'clear' : 'keep' },
    });
  return { edits, nextCard, nextRequirement, linkedRequirement, nextField, nextAnnotation };
}
