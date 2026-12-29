import {authorizeDelivery,deliverScript} from './script-delivery';
import {authorizeTutorial, queryTutorial} from './tutorial-access';
import type { Studio } from './studio';
import { app } from 'electron';
import path from 'node:path';
import type { TaskCapability } from './task-authorization';
import { MATERIAL_COLLECTIONS, materialBudget, materialSummary } from './project-materials';
import { parseReplayPosition } from '@/contracts/recording';
import { ensure } from '@/shared/errors';

export const PROJECT_METHODS = new Set(['deliverScript','tutorialLatest','tutorialPage','materialDraftDiff','materialPublicationStatus','prepareMaterialArchive','recordingUsage','manageMaterialCatalog','copyMaterialDraft','materialEntity','materialCatalog','setWorkingMaterialDraft','previewImplementation','confirmImplementation','taskAuthorizations', 'authorizeTask', 'revokeTask', 'exportFixedTaskHandoff', 'taskChanges', 'materialDrafts', 'materialRevisions', 'materialDraft', 'materialRevision', 'materialCollection', 'createMaterialDraft', 'editMaterialDraft', 'publishMaterialDraft', 'materialDiff', 'recordingStreams', 'recordingForeground', 'recordingPositions', 'resolveRecordingTime', 'historicalState', 'historicalNode', 'historicalLocators', 'execution', 'executionItems', 'datasetBatches', 'datasetRecords', 'assessExecution', 'executionReport', 'executionReportItems', 'reviewExecution']);
const EDIT = new Set(['createMaterialDraft', 'editMaterialDraft', 'publishMaterialDraft']);
const HISTORY = new Set(['recordingStreams', 'recordingForeground', 'recordingPositions', 'resolveRecordingTime', 'historicalState', 'historicalNode', 'historicalLocators']);
const RESULTS = new Set(['execution','executionItems','datasetBatches','datasetRecords','assessExecution','executionReport','executionReports','executionReportItems','reviewExecution']);
for(const method of RESULTS)PROJECT_METHODS.add(method);

/** B's writer/version guard serializes material changes. Historical reads never
 * enter Studio's browser-operation queue or change the selected live page. */
export async function dispatchProject(studio: Studio, method: string, body: any, source: 'api' | 'ui' | 'local-test', signal?: AbortSignal): Promise<unknown> {
  ensure(typeof body.projectId === 'string' && studio.projects.some(project => project.id === body.projectId), 'Unknown project', 404);
  if (method === 'materialPublicationStatus') { ensure(source==='ui','Publication recovery requires trusted UI',403);return studio.materials.service.publicationStatus(body.projectId,body.operationId); }
  if (method === 'prepareMaterialArchive') { ensure(source==='ui','Archive preparation requires trusted UI',403);return studio.materials.service.prepareArchive(body.projectId,body.draftId); }
  if (method === 'recordingUsage') { ensure(source==='ui','Recording management requires trusted UI',403);return studio.materials.service.recordingUsage(body.projectId,body.recordingId); }
  if (method === 'manageMaterialCatalog' || method === 'copyMaterialDraft') {
    ensure(source === 'ui', 'Directory management requires trusted UI', 403);
    return method === 'manageMaterialCatalog' ? studio.materials.service.manageCatalog(body.projectId, body) : materialSummary(await studio.materials.service.copyDraft(body.projectId, body.draftId, body.expectedDraftRevision, body.operationId));
  }
  if (method === 'materialCatalog' || method === 'setWorkingMaterialDraft') {
    ensure(source === 'ui', 'Workspace directory requires trusted UI', 403);
    return method === 'materialCatalog' ? studio.materials.service.workspaceCatalog(body.projectId) : materialSummary(await studio.materials.service.setWorkingDraft(body.projectId, body.draftId));
  }
  if(method==='previewImplementation'||method==='confirmImplementation'){
    ensure(source==='ui','Mapping confirmation requires trusted UI',403);
    const { implementationMapping } = await import('./implementation-mapping');
    return implementationMapping(studio,body,method==='confirmImplementation');
  }
  if (method === 'deliverScript') {
    ensure(source==='api','Use the authorized delivery endpoint',403);
    return deliverScript(studio,body,signal);
  }
  if (method === 'authorizeTask') {
    ensure(source === 'ui', 'Only the trusted client can authorize a task', 403);
    if (body.capabilities?.includes('script-deliver')) return authorizeDelivery(studio,body);
    return body.capabilities?.includes('tutorial-read') ? authorizeTutorial(studio,body) : studio.authorizeTask(body);
  }
  if (method === 'revokeTask') { ensure(source === 'ui', 'Only the trusted client can revoke task authorization', 403); return studio.revokeTask(body); }
  if (method === 'exportFixedTaskHandoff') {
    ensure(source === 'ui'||source==='local-test', 'A fixed task handoff must be prepared in the trusted client', 403);
    ensure(typeof body.authorizationId === 'string' && typeof body.revisionId === 'string' && typeof body.contentHash === 'string', 'Choose a task authorization and fixed revision', 422);
    ensure(typeof studio.connection?.file === 'string', 'The current local API connection is unavailable', 409);
    const { exportFixedTaskHandoff } = await import('./fixed-task-handoff');
    const grant = studio.tasks.get(body.authorizationId);
    const scriptDirectory = studio.projects.find(project => project.id === body.projectId)?.scriptDirectory;
    if (grant.directory) ensure(scriptDirectory, 'The registered workflow directory is unavailable', 409);
    return exportFixedTaskHandoff(studio.root, studio.materials.service, studio.tasks, {
      projectId: body.projectId, revisionId: body.revisionId, contentHash: body.contentHash,
      authorizationId: body.authorizationId, instanceId: studio.instanceId,
      connectionFile: studio.connection.file,
      skillFile: app.isPackaged
        ? path.join(process.resourcesPath, 'browser-evidence-studio', 'SKILL.md')
        : path.join(app.getAppPath(), 'skills', 'browser-evidence-studio', 'SKILL.md'),
      ...(grant.directory ? { scriptDirectory } : {}),
      signal,
    });
  }
  ensure(source!=='local-test','Only fixed handoff export is available through this entry',403);
  // Discovery reveals scope and status, never a browser credential or API token.
  if (method === 'taskAuthorizations') return { instanceId: studio.instanceId, items: studio.tasks.list(body.projectId) };
  if(method==='tutorialLatest'||method==='tutorialPage')return queryTutorial(studio,method,body,signal);
  const capability: TaskCapability = EDIT.has(method) ? 'materials-edit' : HISTORY.has(method) ? 'history-read' : RESULTS.has(method) ? 'results-read' : 'materials-read';
  const perform = async (operationSignal?: AbortSignal) => {
    operationSignal?.throwIfAborted();
    const service = studio.materials.service, budget = materialBudget(body, source === 'ui' && method === 'materialCollection');
    switch (method) {
      case 'execution': return studio.executions.summary(body.projectId,body.executionId);
      case 'executionItems': return studio.executions.items(body.projectId,body.executionId,body.collection,budget);
      case 'datasetBatches': return studio.executions.batches(body.projectId,{executionId:body.executionId,attemptId:body.attemptId,datasetId:body.datasetId},budget);
      case 'datasetRecords': return studio.executions.records(body.projectId,{executionId:body.executionId,attemptId:body.attemptId,datasetId:body.datasetId},body.batchId,body);
      case 'assessExecution': return studio.executions.assess(body.projectId,body.executionId,body.datasetIdentities,
        operationSignal,source==='api'?()=>studio.tasks.requireActive(body.authorizationId):undefined);
      case 'executionReport': return studio.executions.reportSummary(body.projectId,body.executionId,body.reportId);
      case 'executionReports': return studio.executions.reports(body.projectId,body.executionId,budget);
      case 'executionReportItems': return studio.executions.reportItems(body.projectId,body.executionId,body.reportId,body.collection,budget);
      case 'reviewExecution': ensure(source==='ui','Human reviews must originate in the trusted client',403);return studio.executions.review(body.projectId,body.executionId,body.reportId,body);
      case 'taskChanges': return { instanceId: studio.instanceId, ...studio.tasks.changes(body.projectId, body.afterSequence ?? 0, budget.limit) };
      case 'materialEntity':
        if(source==='api'){
          ensure(body.kind==='revision' && typeof body.contentHash==='string','Fixed revision required');
          return service.entityChunk(body.projectId,body.revisionId,body.contentHash,body.collection,body.entityId,budget,body.exampleIndex);
        }
        ensure(body.kind === 'draft' || body.kind === 'revision', 'Choose draft or revision'); if(body.kind === 'revision') ensure(typeof body.contentHash === 'string', 'Fixed revision contentHash is required'); return service.entity(body.projectId, { kind: body.kind, id: body.kind === 'draft' ? body.draftId : body.revisionId, expectedHash: body.contentHash }, body.collection, body.entityId);
      case 'materialDraftDiff':return service.draftDiff(body.projectId,body.draftId,budget);
      case 'materialDrafts': return service.listDrafts(body.projectId, budget);
      case 'materialRevisions': return service.listRevisions(body.projectId, budget);
      case 'materialDraft': return materialSummary(await service.getDraft(body.projectId, body.draftId));
      case 'materialRevision': ensure(typeof body.contentHash === 'string', 'Fixed revision contentHash is required'); return materialSummary(await service.revision(body.projectId, body.revisionId, body.contentHash));
      case 'materialCollection': {
        ensure(MATERIAL_COLLECTIONS.includes(body.collection), 'Unknown material collection');
        ensure(body.kind === 'draft' || body.kind === 'revision', 'Choose draft or revision');
        if (body.kind === 'revision') ensure(typeof body.contentHash === 'string', 'Fixed revision contentHash is required');
        return service.pageCollection(body.projectId, { kind: body.kind, id: body.kind === 'draft' ? body.draftId : body.revisionId, expectedHash: body.contentHash }, body.collection, budget,source==='api'&&body.kind==='revision');
      }
      case 'createMaterialDraft': return materialSummary(await service.createDraft(body.projectId, source === 'api' ? 'agent' : 'human', body.baseRevisionId,body.operationId));
      case 'editMaterialDraft': {
        const result = await studio.materials.edit(body.projectId, body.draftId, body.expectedDraftRevision, body.edits, source);
        return result;
      }
      case 'publishMaterialDraft': {
        const draft = await service.getDraft(body.projectId, body.draftId);
        ensure(source === 'ui' || draft.author === 'agent', 'Agent may publish its candidate draft only', 403);
        const revision = await studio.materials.publish(body.projectId, body.draftId, body.expectedDraftRevision, source === 'api' ? 'agent' : 'human', body.operationId);
        return materialSummary(revision);
      }
      case 'materialDiff': return service.diff(body.projectId, body.fromRevisionId, body.toRevisionId, budget);
      case 'recordingStreams': return (await studio.materials.replay(body.recordingId, body.projectId)).archive.streams(budget.limit, body.cursor);
      case 'recordingForeground': return (await studio.materials.replay(body.recordingId, body.projectId)).archive.foreground(budget.limit, body.cursor);
      case 'recordingPositions': {
        const position = parseReplayPosition(body.position);
        return (await studio.materials.replay(position.recordingId, body.projectId)).archive.positions(position, budget.limit, body.ordinal ?? 0);
      }
      case 'resolveRecordingTime': {
        const position = parseReplayPosition(body.position);
        return (await studio.materials.replay(position.recordingId, body.projectId)).archive.resolveTime(position, body.sourceTimeMs);
      }
      case 'historicalState': {
        const position = parseReplayPosition(body.position);
        return (await studio.materials.replay(position.recordingId, body.projectId)).state(position, budget, operationSignal);
      }
      case 'historicalNode': case 'historicalLocators': {
        const position = parseReplayPosition(body.target?.position);
        const replay = await studio.materials.replay(position.recordingId, body.projectId);
        return method === 'historicalNode' ? replay.node(body.target, budget, operationSignal) : replay.locators(body.target, budget, operationSignal);
      }
      default: ensure(false, 'Unknown project operation', 404);
    }
  };
  if(source==='ui')return perform(signal);
  if(method==='assessExecution'&&signal){
    // HTTP cancellation applies until the immutable write starts. The task
    // signal still gates the receipt if access is revoked during the write.
    signal.throwIfAborted();
    return studio.tasks.run(body.authorizationId,capability,{projectId:body.projectId},
      taskSignal=>perform(AbortSignal.any([taskSignal,signal])));
  }
  return studio.tasks.run(body.authorizationId, capability, { projectId: body.projectId }, perform, signal);
}
