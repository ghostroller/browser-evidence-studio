import path from 'node:path';
import { ensure } from '@/shared/errors';
import { latestDemonstration } from '@/shared/tutorial';
import type { Studio } from './studio';
import { authorizeTutorial } from './tutorial-access';
import { TASK_CAPABILITIES, type TaskCapability } from './task-authorization';
import { dispatchProject } from './project-dispatch';

const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((x) => typeof x === 'string');
export function tutorialTestAgent(studio: Studio, env: NodeJS.ProcessEnv, packaged: boolean) {
  const { BES_TUTORIAL_TEST_ROOT: root, BES_TUTORIAL_TEST_RUN: runId } = env;
  if (
    packaged ||
    !root ||
    !path.isAbsolute(root) ||
    root !== env.BES_DATA ||
    root !== studio.root ||
    !runId
  )
    return undefined;
  const run = studio.runs.find((r) => r.id === runId);
  if (!run?.projectId || latestDemonstration(studio.runs, run.projectId)?.id !== runId)
    return undefined;
  const projectId = run.projectId;
  const expires = Date.now() + 600000;
  const dispatch = localAgent(studio);
  return async (body: Record<string, unknown>) => {
    ensure(Date.now() < expires, 'Tutorial test expired', 403);
    if (body.action === 'projects')
      return studio.projects
        .filter((p) => p.id === projectId && p.lifecycle !== 'archived')
        .map(({ id, name }) => ({ id, name }));
    ensure(
      body.action === 'tutorial' && body.projectId === projectId && body.runId === runId,
      'Use the pinned demonstration only',
      403,
    );
    return dispatch(body);
  };
}

export function localAgent(studio: Studio) {
  return async (body: Record<string, unknown>) => {
    const { action, projectId, capabilities } = body;
    if (action === 'projects')
      return studio.projects
        .filter((p) => p.lifecycle !== 'archived')
        .map(({ id, name }) => ({ id, name }));
    ensure(
      typeof projectId === 'string' &&
        studio.projects.some((p) => p.id === projectId && p.lifecycle !== 'archived'),
      'Specify an active project',
      404,
    );
    if (action === 'tutorial') {
      const run = latestDemonstration(studio.runs, projectId);
      ensure(run, 'No sealed demonstration', 404);
      ensure(
        body.runId === undefined || body.runId === run.id,
        'Latest demonstration changed',
        409,
      );
      const grant = await authorizeTutorial(
        studio,
        {
          projectId,
          tutorialRunId: run.id,
          capabilities: ['tutorial-read'],
          durationMs: 600000,
          maxOperations: 2048,
        },
        'local-test',
      );
      return {
        instanceId: studio.instanceId,
        projectId,
        runId: run.id,
        createdAt: run.createdAt,
        sealedAt: run.sealedAt,
        authorizationId: grant.authorizationId,
        expiresAt: grant.expiresAt,
      };
    }
    if (action === 'handoff') {
      ensure(
        typeof body.authorizationId === 'string' &&
          studio.tasks.get(body.authorizationId).issuer === 'local-test',
        'Use a test grant',
        403,
      );
      return dispatchProject(
        studio,
        'exportFixedTaskHandoff',
        {
          projectId,
          authorizationId: body.authorizationId,
          revisionId: body.revisionId,
          contentHash: body.contentHash,
        },
        'local-test',
      );
    }
    if (action === 'session') {
      const session = studio.state().session;
      ensure(session?.projectId === projectId, 'No matching session', 409);
      const { sessionId, profileId, leaseEpoch, controller, pages } = session;
      return {
        sessionId,
        profileId,
        leaseEpoch,
        controller,
        pages: pages.map(({ pageId, targetId, url }) => ({ pageId, targetId, url })),
      };
    }
    ensure(
      action === 'task' &&
        strings(capabilities) &&
        capabilities.length > 0 &&
        capabilities.every(
          (c) =>
            c !== 'tutorial-read' &&
            c !== 'script-deliver' &&
            TASK_CAPABILITIES.some((t) => t === c),
        ),
      'Choose task capabilities',
    );
    const input = {
      projectId,
      capabilities: capabilities as TaskCapability[],
      durationMs: 28800000,
      maxOperations: 10000,
    };
    if (!capabilities.some((c) => ['page-read', 'page-act', 'page-create', 'execute'].includes(c)))
      return studio.authorizeTask(input, 'local-test');
    const { sessionId, profileId, leaseEpoch, pageIds, origins } = body;
    ensure(
      typeof sessionId === 'string' &&
        typeof profileId === 'string' &&
        typeof leaseEpoch === 'number' &&
        strings(pageIds) &&
        strings(origins),
      'Specify session scope',
    );
    return studio.authorizeTask(
      { ...input, sessionId, profileId, leaseEpoch, pageIds, origins },
      'local-test',
    );
  };
}
