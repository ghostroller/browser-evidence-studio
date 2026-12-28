import { expect, test } from 'vitest';
import type { CheckpointCard, MaterialAnnotation, MaterialField } from '@/contracts/materials';
import { emptyEditorSnapshot, type EditorSnapshot } from '@/renderer/lib/editor-snapshot';
import { buildMaterialEdits, type MaterialEditContext } from '@/renderer/lib/material-edits';

const position = {
  recordingId: 'recording',
  pageId: 'page',
  documentId: 'doc',
  streamEpoch: 'epoch',
  eventSeq: 5,
  sourceTimeMs: 1000,
};
const target = {
  kind: 'dom-node' as const,
  position,
  frameId: 'frame',
  mirrorScopeId: 'mirror',
  nodeId: 1,
};
const otherTarget = { ...target, nodeId: 2 };
const card: CheckpointCard = {
  id: 'card',
  kind: 'observation',
  anchor: position,
  capturedAt: '1970-01-01T00:00:01.000Z',
  createdAt: '2026-10-03T00:00:00.000Z',
  title: 'Original',
  notes: '',
  requirementIds: [],
  annotationIds: [],
};
const baseContext: MaterialEditContext = {
  currentRequirements: [],
  fields: [],
  annotations: [],
  recordingRefs: [],
  position,
  createdAt: '2026-10-03T01:00:00.000Z',
  ids: {
    checkpoint: 'new-card',
    requirement: 'new-requirement',
    linkedRequirement: 'new-linked-requirement',
    field: 'new-field',
    annotation: 'new-note',
    example: 'new-example',
  },
};
const snapshot = (patch: Partial<EditorSnapshot> = {}): EditorSnapshot => ({
  ...emptyEditorSnapshot({ projectId: 'project', draftId: 'draft' }),
  draftRevision: 1,
  ...patch,
});

test('new cards use the frozen source anchor while existing source identity and timestamps remain intact', () => {
  const frozen = { ...position, eventSeq: 2, sourceTimeMs: 500 };
  const fresh = buildMaterialEdits(
    snapshot({ title: '  New  ', newCardAnchor: frozen, cardRequirementIds: ['req', 'req'] }),
    new Set(['card']),
    baseContext,
  );
  expect(fresh.nextCard).toMatchObject({
    id: 'new-card',
    title: 'New',
    anchor: frozen,
    capturedAt: '1970-01-01T00:00:00.500Z',
    requirementIds: ['req'],
  });
  expect(fresh.edits).toContainEqual({ operation: 'recordings', recordingRefs: ['recording'] });
  const original = structuredClone(card);
  const changed = buildMaterialEdits(
    snapshot({ cardId: card.id, title: 'Edited', newCardAnchor: frozen }),
    new Set(['card']),
    { ...baseContext, card, recordingRefs: ['recording'] },
  );
  expect(changed.nextCard).toMatchObject({
    id: card.id,
    anchor: position,
    capturedAt: card.capturedAt,
    createdAt: card.createdAt,
  });
  expect(changed.edits.some((edit) => edit.operation === 'recordings')).toBe(false);
  expect(card).toEqual(original);
});

test('a field plan composes one requirement, card relationship and exact historical binding without mutating inputs', () => {
  const input = snapshot({
    cardId: card.id,
    fieldName: '  Amount  ',
    fieldDescription: 'Displayed amount',
    fieldDataset: ' records ',
    fieldTarget: target,
    bindingAction: 'set',
    fieldCheckpointId: card.id,
  });
  const context = { ...baseContext, card, bindingCard: card };
  const before = structuredClone({ input, context });
  const plan = buildMaterialEdits(input, new Set(['field']), context);
  expect(plan.nextRequirement).toMatchObject({ id: 'new-requirement', fieldIds: ['new-field'] });
  expect(plan.nextCard?.requirementIds).toEqual(['new-requirement']);
  expect(plan.nextField).toMatchObject({
    id: 'new-field',
    name: 'Amount',
    dataset: 'records',
    target,
    checkpointId: card.id,
    bindingStatus: 'bound',
  });
  expect(plan.edits).toContainEqual({
    operation: 'field-binding',
    fieldId: 'new-field',
    binding: { kind: 'set', target, checkpointId: card.id },
  });
  expect({ input, context }).toEqual(before);
});

test('field ownership and historical targets must be unambiguous', () => {
  const input = snapshot({
    fieldName: 'Amount',
    fieldDescription: 'Amount',
    fieldTarget: target,
    bindingAction: 'set',
    fieldCheckpointId: card.id,
  });
  const requirement = { id: 'one', description: 'One', rules: [], fieldIds: [] };
  expect(() =>
    buildMaterialEdits(input, new Set(['field']), {
      ...baseContext,
      currentRequirements: [requirement, { ...requirement, id: 'two' }],
    }),
  ).toThrow('请按业务名称选择');
  expect(() =>
    buildMaterialEdits(input, new Set(['field']), {
      ...baseContext,
      card,
      bindingCard: { ...card, anchor: { ...position, eventSeq: 6 } },
    }),
  ).toThrow('精确历史位置');
  expect(() =>
    buildMaterialEdits(
      snapshot({
        annotationText: 'Note',
        annotationTarget: { ...target, position: { ...position, documentId: 'other-doc' } },
      }),
      new Set(['annotation']),
      { ...baseContext, card },
    ),
  ).toThrow('精确历史位置');
});

test('rebinding an annotation invalidates dependent field bindings while retaining original source evidence', () => {
  const annotation: MaterialAnnotation = {
    id: 'note',
    checkpointId: card.id,
    text: 'Old',
    target,
    author: 'human',
    interpretation: 'observed',
    bindingStatus: 'bound',
  };
  const field: MaterialField = {
    id: 'field',
    name: 'Amount',
    description: 'Amount',
    dataset: 'records',
    sourcePolicy: 'any-evidenced',
    target,
    annotationId: 'note',
    checkpointId: card.id,
    bindingStatus: 'bound',
  };
  const original = structuredClone({ annotation, field });
  const plan = buildMaterialEdits(
    snapshot({ annotationId: 'note', annotationText: 'New', annotationTarget: otherTarget }),
    new Set(['annotation']),
    {
      ...baseContext,
      card,
      existingAnnotation: annotation,
      annotations: [annotation],
      fields: [field],
    },
  );
  expect(plan.nextAnnotation).toMatchObject({ id: 'note', target: otherTarget });
  expect(plan.edits).toContainEqual({
    operation: 'upsert',
    collection: 'fields',
    item: { ...field, annotationId: undefined, bindingStatus: 'needs-rebind' },
  });
  expect({ annotation, field }).toEqual(original);
});

test('additive field examples preserve the primary target and use a separate edit', () => {
  const field: MaterialField = {
    id: 'field',
    name: 'Amount',
    description: 'Amount',
    dataset: 'records',
    sourcePolicy: 'any-evidenced',
    target,
    checkpointId: 'original-card',
    annotationId: 'first-example-annotation',
    bindingStatus: 'bound',
  };
  const requirement = { id: 'req', description: 'Requirement', rules: [], fieldIds: [field.id] };
  const plan = buildMaterialEdits(
    snapshot({
      fieldId: field.id,
      fieldName: field.name,
      fieldDescription: field.description,
      fieldDataset: field.dataset,
      fieldTarget: otherTarget,
      bindingAction: 'append',
      fieldCheckpointId: 'example-card',
    }),
    new Set(['field']),
    { ...baseContext, selectedField: field, selectedRequirement: requirement },
  );
  expect(plan.nextField?.target).toEqual(target);
  expect(plan.nextField?.annotationId).toBe('first-example-annotation');
  expect(plan.edits).toContainEqual({
    operation: 'add-field-example',
    fieldId: field.id,
    example: {
      id: 'new-example',
      checkpointId: 'example-card',
      target: otherTarget,
      bindingStatus: 'bound',
    },
  });
  expect(plan.edits.some((edit) => edit.operation === 'field-binding')).toBe(false);
});

test('advanced JSON and selected entity loading keep the original failure behavior', () => {
  expect(() =>
    buildMaterialEdits(
      snapshot({ rulesJson: '{}', requirementDescription: 'Requirement' }),
      new Set(['requirement']),
      baseContext,
    ),
  ).toThrow('规则必须是数组');
  expect(() =>
    buildMaterialEdits(
      snapshot({ cardId: 'unloaded', title: 'Title' }),
      new Set(['card']),
      baseContext,
    ),
  ).toThrow('尚未加载');
  expect(() =>
    buildMaterialEdits(
      snapshot({ fieldName: 'Name', fieldDescription: 'Meaning', sourceProofJson: '{' }),
      new Set(['field']),
      baseContext,
    ),
  ).toThrow(SyntaxError);
});

test('brief and linked-requirement plans preserve whitespace input and independent entity identities', () => {
  const plan = buildMaterialEdits(
    snapshot({
      briefObjective: ' Goal ',
      briefScope: ' Scope ',
      newCardRequirement: ' New linked requirement ',
    }),
    new Set(['brief', 'link']),
    { ...baseContext, card },
  );
  expect(plan.edits).toContainEqual({
    operation: 'task-brief',
    taskBrief: { objective: ' Goal ', scope: ' Scope ' },
  });
  expect(plan.linkedRequirement).toMatchObject({
    id: 'new-linked-requirement',
    description: 'New linked requirement',
  });
  expect(plan.nextCard?.requirementIds).toEqual(['new-linked-requirement']);
  expect(card.requirementIds).toEqual([]);
});

test('saving a linked requirement and a new field together allocates independent requirement identities', () => {
  const input = snapshot({
    cardId: card.id,
    newCardRequirement: 'Linked card requirement',
    fieldName: 'Amount',
    fieldDescription: 'Displayed amount',
  });
  const plan = buildMaterialEdits(input, new Set(['link', 'field']), { ...baseContext, card });
  expect(plan.linkedRequirement?.id).toBe('new-linked-requirement');
  expect(plan.nextRequirement?.id).toBe('new-requirement');
  expect(plan.nextCard?.requirementIds).toEqual(['new-linked-requirement', 'new-requirement']);
  expect(plan.linkedRequirement?.fieldIds).toEqual([]);
  expect(plan.nextRequirement?.fieldIds).toEqual(['new-field']);
  expect(
    plan.edits.filter((edit) => edit.operation === 'upsert' && edit.collection === 'requirements'),
  ).toHaveLength(2);
  expect(buildMaterialEdits(input, new Set(['link', 'field']), { ...baseContext, card })).toEqual(
    plan,
  );
});
