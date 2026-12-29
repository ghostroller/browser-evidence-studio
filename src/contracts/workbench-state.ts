/** Serializable workbench state, independent of the Studio implementation.
 * Unknown legacy manifest/selection metadata remains unknown at the UI boundary. */
import type { Project, Profile } from '@/main/services/workspace-management';
import type { BrowserPageStatus, BrowserSessionStatus } from '@/main/browser/browser-controls';
import type {
  ValidationRecord,
  ValidationRecoveryDiagnostic,
} from '@/main/services/validation-lifecycle';
import type { ValidationStartGrant } from '@/main/services/validation-start-grants';
import type { WorkflowRunResult } from '@/runner/manager';
import type { RunManifest } from '@/evidence/contracts';
import type { HumanRequest } from './workflow';

export interface WorkbenchRunSummary {
  id: string;
  status: RunManifest['status'] | 'unreadable';
  projectId?: string;
  profileId?: string;
  kind?: RunManifest['kind'];
  createdAt?: string;
  updatedAt?: string;
  objective?: string;
  capture?: string;
  execution?: string;
  error?: string;
  [key: string]: unknown;
}
export interface WorkbenchConnection {
  skillDirectory?: string;
  address: string;
  file: string;
}
export interface WorkbenchHandoff extends Omit<HumanRequest, 'completionCheck'> {
  completionCheck: HumanRequest['completionCheck'] & { attribute?: string; equals?: string };
  handoffId: string;
  pageId: string;
  owner: 'runner' | 'agent';
  status: 'waiting' | 'needs-attention' | 'completed' | 'cancelled';
  resumeExecution: string;
  startedAt: string;
  attempt: number;
}
type PageIdentity =
  | { provider: 'electron'; webContentsId: number }
  | { provider: 'chromium'; browserInstanceId: string };
export type WorkbenchActivePage = Pick<
  BrowserPageStatus,
  'pageId' | 'targetId' | 'url' | 'title' | 'generation' | 'inspecting' | 'openerPageId'
> &
  PageIdentity;
export interface WorkbenchActiveRun {
  id: string;
  projectId: string;
  profileId: string;
  /** Legacy active-only views do not include the separate browser session ID. */
  sessionId?: string;
  controller: 'human' | 'agent' | 'none';
  leaseEpoch: number;
  capture: string;
  execution: string;
  locked: boolean;
  checkpoint: {
    id: string;
    pageId: string;
    phase: 'draining' | 'capturing' | 'saving';
    startedAt: string;
  } | null;
  pages: WorkbenchActivePage[];
  selectedPageId: string;
  validationStartGrant?: ValidationStartGrant | null;
  handoff?: WorkbenchHandoff;
  selection?: unknown;
}
export interface WorkbenchValidationSummary extends Omit<ValidationRecord, 'result'> {
  loginNotice?: string;
  executionId?: string;
  executionBinding?: WorkflowRunResult['executionBinding'];
  daily?: ReturnType<typeof import('../runner/result-archive').dailySummary>;
  validation?: WorkflowRunResult['validation'];
}
export interface WorkbenchState {
  pendingDeliveries?: string[];
  instanceId: string;
  projects: Project[];
  profiles: Profile[];
  runs: WorkbenchRunSummary[];
  session: BrowserSessionStatus | null;
  active: WorkbenchActiveRun | null;
  validationStarting: { validationId: string; validationRunId: string } | null;
  validations: WorkbenchValidationSummary[];
  validationRecovery: {
    diagnostics: ValidationRecoveryDiagnostic[];
    catalogStatus: 'rebuilt' | 'write-failed';
  };
  connection?: WorkbenchConnection;
  fixtureUrl?: string;
  versions: {
    node: string;
    electron?: string;
    chromium?: string;
    puppeteer: string;
    rrweb: string;
  };
}
