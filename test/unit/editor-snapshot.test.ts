import { describe, expect, test } from 'vitest';
import {
  decodeEditorSnapshot,
  emptyEditorSnapshot,
  encodeEditorSnapshot,
  preserveEditorSnapshot,
} from '@/renderer/lib/editor-snapshot';
import { memoryEditorStorage, type EditorStorage } from '@/renderer/lib/material-workbench-client';

const context = {
  projectId: 'project',
  draftId: 'draft',
  objective: 'Server objective',
  scope: 'Server scope',
};
const position = {
  recordingId: 'recording',
  pageId: 'page',
  documentId: 'doc',
  streamEpoch: 'epoch',
  eventSeq: 7,
  sourceTimeMs: 1500,
};
const target = {
  kind: 'dom-node' as const,
  position,
  frameId: 'frame',
  mirrorScopeId: 'mirror',
  nodeId: 12,
};

test('current snapshots round trip editor input, exact source identity and pending operation IDs', () => {
  const snapshot = {
    ...emptyEditorSnapshot(context),
    draftRevision: 3,
    editor: 'field' as const,
    fieldName: 'Revenue',
    fieldDescription: 'Displayed amount',
    fieldTarget: target,
    annotationTarget: {
      kind: 'visual-region' as const,
      position,
      artifactId: 'screenshot',
      rect: { x: 1, y: 2, width: 3, height: 4 },
    },
    dirty: ['field' as const],
    publication: { draftId: 'draft', draftRevision: 3, operationId: 'archive-operation' },
    retryCapture: {
      projectId: 'project',
      draftId: 'draft',
      operationId: 'capture-operation',
      stage: 'receipt-saved' as const,
      purpose: 'field' as const,
      generation: null,
      leaseEpoch: null,
      selectionId: null,
      paused: true,
      recovered: { card: { id: 'card' }, target },
    },
  };
  const decoded = decodeEditorSnapshot(encodeEditorSnapshot(snapshot), context);
  expect(decoded).toEqual({ kind: 'current', snapshot, needsReview: false });
});

test('missing storage, an empty record, and a valid empty editor have distinct outcomes', () => {
  expect(decodeEditorSnapshot(null, context)).toEqual({ kind: 'missing' });
  expect(decodeEditorSnapshot('', context)).toMatchObject({ kind: 'corrupt', raw: '' });
  expect(
    decodeEditorSnapshot(encodeEditorSnapshot(emptyEditorSnapshot(context)), context),
  ).toMatchObject({ kind: 'current', needsReview: true });
});

test('legacy records retain supplied values and safely default absent fields', () => {
  const decoded = decodeEditorSnapshot(
    JSON.stringify({
      draftRevision: 2,
      editor: 'card',
      cardId: 'card',
      title: 'Unsaved title',
      dirty: ['card'],
    }),
    context,
  );
  expect(decoded).toEqual({
    kind: 'legacy',
    needsReview: false,
    snapshot: {
      ...emptyEditorSnapshot(context),
      draftRevision: 2,
      editor: 'card',
      cardId: 'card',
      title: 'Unsaved title',
      dirty: ['card'],
    },
  });
});

test('legacy records lacking a CAS revision or dirty set explicitly require review', () => {
  const decoded = decodeEditorSnapshot(
    JSON.stringify({ cardId: 'card', title: 'Old buffer', fieldName: 'Old field' }),
    context,
  );
  expect(decoded).toMatchObject({
    kind: 'legacy',
    needsReview: true,
    snapshot: { draftRevision: null, editor: 'card', dirty: ['card', 'field'] },
  });
});

test('persisted legacy unknown-CAS sentinel migrates to a review-required snapshot', () => {
  const raw = JSON.stringify({
    draftRevision: -1,
    editor: 'card',
    cardId: 'card',
    title: 'Recovered old input',
    dirty: ['card'],
  });
  expect(decodeEditorSnapshot(raw, context)).toMatchObject({
    kind: 'legacy',
    needsReview: true,
    snapshot: { draftRevision: null, title: 'Recovered old input', dirty: ['card'] },
  });
  expect(
    decodeEditorSnapshot(
      JSON.stringify({ ...emptyEditorSnapshot(context), draftRevision: -1 }),
      context,
    ),
  ).toMatchObject({ kind: 'corrupt' });
});

describe('reject an entire snapshot before updating any editor state', () => {
  test.each([
    ['null identity list', { cardRequirementIds: null }],
    ['non-string input', { title: { injected: true } }],
    ['unknown mode', { editor: 'execute' }],
    ['unknown policy', { fieldPolicy: 'trust-all' }],
    ['unknown value type', { fieldValueType: 'date' }],
    ['unknown dirty part', { dirty: ['publish'] }],
    ['non-boolean flag', { technicalDirty: 'false' }],
    ['invalid source boundary', { newCardAnchor: { ...position, eventSeq: -1 } }],
    ['invalid node target', { fieldTarget: { ...target, nodeId: '12' } }],
    [
      'invalid visual dimensions',
      {
        annotationTarget: {
          kind: 'visual-region',
          position,
          artifactId: 'screenshot',
          rect: { x: 1, y: 2, width: 0, height: 4 },
        },
      },
    ],
    [
      'other draft publication',
      { publication: { draftId: 'other', draftRevision: 1, operationId: 'archive' } },
    ],
    [
      'other project capture',
      {
        retryCapture: {
          projectId: 'other',
          draftId: 'draft',
          operationId: 'capture',
          stage: 'unknown',
        },
      },
    ],
    [
      'invalid capture stage',
      {
        retryCapture: {
          projectId: 'project',
          draftId: 'draft',
          operationId: 'capture',
          stage: 'ready',
        },
      },
    ],
    ['invalid CAS number', { draftRevision: 1.5 }],
  ])('%s', (_, patch) => {
    const raw = JSON.stringify({
      ...emptyEditorSnapshot(context),
      title: 'Must never enter state',
      ...patch,
    });
    expect(decodeEditorSnapshot(raw, context)).toMatchObject({ kind: 'corrupt', raw });
  });
  test('current formats require the declared version, matching scope and all known fields', () => {
    const snapshot = emptyEditorSnapshot(context);
    for (const record of [
      { ...snapshot, schemaVersion: snapshot.schemaVersion + 1 },
      { ...snapshot, bindingAction: 'append' },
      { ...snapshot, schemaVersion: 1, projectId: 'other' },
      { ...snapshot, schemaVersion: 1, bindingAction: 'append' },
      { ...snapshot, projectId: 'other' },
      { ...snapshot, draftId: 'other' },
    ]) {
      expect(decodeEditorSnapshot(JSON.stringify(record), context).kind).toBe('corrupt');
    }
    const { fieldTarget: _unused, ...incomplete } = snapshot;
    expect(decodeEditorSnapshot(JSON.stringify(incomplete), context).kind).toBe('corrupt');
  });
});

test('isolation keeps original bytes and reuses identical backups without replacing different retained bytes', () => {
  const storage = memoryEditorStorage(),
    key = 'bes.editor.project.draft',
    raw = '{"title":';
  storage.setItem(key, raw);
  const first = preserveEditorSnapshot(storage, key, raw, 'corrupt');
  expect(first).not.toBeNull();
  expect(storage.getItem(first!)).toBe(raw);
  expect(storage.getItem(key)).toBe(raw);
  expect(preserveEditorSnapshot(storage, key, raw, 'corrupt')).toBe(first);
  const different = preserveEditorSnapshot(storage, key, 'null', 'corrupt');
  expect(different).not.toBe(first);
  expect(storage.getItem(first!)).toBe(raw);
  expect(storage.getItem(different!)).toBe('null');
});

test('a failed isolation copy reports failure and never rewrites the original key', () => {
  const base = memoryEditorStorage(),
    key = 'editor',
    raw = 'broken';
  base.setItem(key, raw);
  const storage: EditorStorage = {
    ...base,
    setItem: () => {
      throw new Error('quota');
    },
  };
  expect(preserveEditorSnapshot(storage, key, raw, 'corrupt')).toBeNull();
  expect(base.getItem(key)).toBe(raw);
});
