import { expect, expectTypeOf, test } from 'vitest';
import type { WorkbenchResult, WorkbenchState } from '@/contracts/workbench';
import type { WorkbenchConnection, WorkbenchHandoff } from '@/contracts/workbench-state';

// These compile-time checks deliberately fail if legacy any returns to the state port.
expectTypeOf<WorkbenchResult<'state'>>().toEqualTypeOf<WorkbenchState>();
expectTypeOf<WorkbenchState['runs'][number]['projectId']>().toEqualTypeOf<string | undefined>();
expectTypeOf<WorkbenchState['connection']>().toEqualTypeOf<WorkbenchConnection | undefined>();
expectTypeOf<
  NonNullable<NonNullable<WorkbenchState['active']>['handoff']>
>().toEqualTypeOf<WorkbenchHandoff>();
expectTypeOf<NonNullable<WorkbenchState['active']>['selection']>().toEqualTypeOf<unknown>();
function contractChecks(state: WorkbenchState) {
  // @ts-expect-error Run identities cannot silently accept numeric project IDs.
  state.runs[0].projectId = 1;
  // @ts-expect-error Connection address is a string, rather than any.
  state.connection!.address = false;
  // @ts-expect-error Handoff completion checks have an explicit selector contract.
  state.active!.handoff!.completionCheck.selector = 2;
}
void contractChecks;

test('initial state can represent absent connection and no live browser without invented identities', () => {
  const state: WorkbenchState = {
    instanceId: 'synthetic-instance',
    projects: [],
    profiles: [],
    runs: [{ id: 'unreadable-run', status: 'unreadable', error: 'manifest unavailable' }],
    active: null,
    session: null,
    validationStarting: null,
    validations: [],
    validationRecovery: { diagnostics: [], catalogStatus: 'rebuilt' },
    versions: { node: 'synthetic', puppeteer: 'synthetic', rrweb: 'synthetic' },
  };
  expect(state.connection).toBeUndefined();
  expect(state.runs[0].projectId).toBeUndefined();
  expect(state.active).toBeNull();
});
