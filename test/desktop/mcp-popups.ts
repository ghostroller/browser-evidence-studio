import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { CaptureCoordinator } from '@/capture/coordinator';
import { makeDispatch } from '@/main/services/dispatch';
import type { Studio } from '@/main/services/studio';
import { withResourceCleanup } from '../../scripts/resource-cleanup';
import { startFixture } from '../fixtures/site';
import { selectWorkspaceProject } from './ui-layout';

// Use the refactor-handoff synthetic harness only. The client cannot grant itself access.
export async function runMcpPopups(studio: Studio, siteUrl: string) {
  assert.equal(process.env.BES_TEST, '1');
  assert.equal(process.env.BES_TEST_PHASE, 'refactor-handoff');
  assert.equal(process.env.BES_DATA, studio.root);
  assert.equal(path.dirname(studio.root), path.resolve('output'));
  assert.match(path.basename(studio.root), /^desktop-\d+$/);
  assert.equal(studio.state().session, null);
  assert.equal(studio.projects.length, 0);
  assert.equal(new URL(siteUrl).hostname, '127.0.0.1');
  const child = await startFixture();
  return withResourceCleanup(async () => {
    const { id: projectId } = await studio.createProject({
      name: 'MCP synthetic direct popup',
      objective: 'Check direct popup scope',
      scriptDirectory: path.resolve('test/fixtures/mcp-popup'),
    });
    const { id: profileId } = await studio.createProfile({ projectId, name: 'Local fixture' });
    await selectWorkspaceProject(studio, projectId);
    await studio.startRun({ projectId, profileId, kind: 'demonstrate', url: siteUrl + '/lab' });
    await studio.current().page.waitForSelector('#lab-result');
    const demo = await studio.seal();
    assert.equal(demo.status, 'sealed');
    // Publish the real sealed fixture reference only. No hand-authored results or assertions.
    const dispatch = makeDispatch(studio);
    const draft = await dispatch('createMaterialDraft', { projectId }, 'ui');
    const edited = await dispatch(
      'editMaterialDraft',
      {
        projectId,
        draftId: draft.draftId,
        expectedDraftRevision: draft.draftRevision,
        edits: [{ operation: 'recordings', recordingRefs: [demo.id] }],
      },
      'ui',
    );
    assert.equal(edited.status, 'saved');
    const { revisionId, contentHash } = await dispatch(
      'publishMaterialDraft',
      {
        projectId,
        draftId: draft.draftId,
        expectedDraftRevision: edited.draft.draftRevision,
      },
      'ui',
    );
    const cases = [];
    for (const mode of ['no-create', 'denied-origin', 'allowed', 'immediate']) {
      const session = studio.state().session;
      assert(session && session.controller === 'human');
      const anchor = session.pages.find((p) => p.pageId === session.selectedPageId);
      assert(anchor);
      const { sessionId, leaseEpoch } = session;
      const { pageId, targetId } = anchor;
      const { authorizationId } = await studio.authorizeTask(
        {
          projectId,
          profileId,
          sessionId,
          leaseEpoch,
          pageIds: [pageId],
          origins: mode === 'denied-origin' ? [siteUrl] : [siteUrl, child.url],
          capabilities: [
            'page-read',
            'results-read',
            'execute',
            ...(mode === 'no-create' ? [] : ['page-create']),
          ],
          durationMs: 120000,
          maxOperations: 1000,
        },
        'local-test',
      );
      const startCapture = CaptureCoordinator.prototype.start;
      const result = await withResourceCleanup(async () => {
        const scope = {
          instanceId: studio.instanceId,
          projectId,
          profileId,
          sessionId,
          pageId,
          targetId,
          mode,
          revisionId,
          contentHash,
          startUrl: siteUrl + '/lab?run=' + mode,
          childUrl: child.url + '/popup',
        };
        let delayedPageId: string | undefined;
        if (mode === 'allowed') {
          CaptureCoordinator.prototype.start = async function () {
            await startCapture.call(this);
            const { openerPageId, pageId } = this.identity;
            const active = studio.active;
            if (
              delayedPageId ||
              !openerPageId ||
              active?.store !== this.store ||
              active.pages.get(openerPageId)?.page.url() !== scope.startUrl
            )
              return;
            // The observer is independent of the Worker. Simulate a slow capture
            // startup after the button is visible and before addExecutionPopup.
            await this.page.waitForSelector('#open-popup', { visible: true, timeout: 8000 });
            assert.equal(this.page.url(), child.url + '/orders');
            assert(!studio.tasks.get(authorizationId).pages.some((p) => p.pageId === pageId));
            delayedPageId = pageId;
            await delay(1000);
          };
        }
        const { stdout } = await promisify(execFile)('node', ['test/desktop/mcp-popup-client.ts'], {
          windowsHide: true,
          timeout: 75000,
          env: {
            ...process.env,
            BES_AUTHORIZATION_ID: authorizationId,
            BES_POPUP_SCOPE: JSON.stringify(scope),
          },
        });
        const { executionId, runId }: { executionId: string; runId: string } = JSON.parse(stdout);
        const state = studio.state();
        const active = state.active;
        assert(active && active.id === runId && runId !== demo.id);
        const root = active.pages.find((page) => page.url === scope.startUrl);
        assert(root && root.targetId !== targetId);
        const extra = active.pages.filter(
          (p) => !session.pages.some((old) => p.pageId === old.pageId) && p.pageId !== root.pageId,
        );
        const allowed = mode === 'allowed' || mode === 'immediate';
        assert.equal(extra.length, mode === 'allowed' ? 2 : allowed ? 1 : 0, mode);
        if (mode === 'allowed') {
          assert.equal(extra[0].pageId, delayedPageId, 'Expected a slow direct popup registration');
          assert.equal(extra[1].openerPageId, extra[0].pageId);
          assert.equal(extra[1].url, scope.childUrl);
          assert.notEqual(extra[1].targetId, extra[0].targetId);
        }
        if (allowed) {
          assert.equal(extra[0].openerPageId, root.pageId);
          assert.equal(extra[0].url, scope.childUrl);
          assert.notEqual(extra[0].targetId, root.targetId);
        }
        if (mode === 'immediate') {
          const prior = session.pages.filter((p) => p.url === scope.childUrl);
          assert.equal(prior.length, 2);
          for (const old of prior) {
            assert.notEqual(old.targetId, extra[0].targetId);
            assert(
              active.pages.some((p) => p.pageId === old.pageId && p.targetId === old.targetId),
            );
          }
        }
        const validation = state.validations.find((r) => r.id === executionId && r.runId === runId);
        assert.equal(validation?.daily?.status, 'completed');
        return {
          executionId,
          runId,
          mode,
          children: extra.length,
          detailOpener: mode === 'allowed' ? extra[0].pageId : undefined,
          records: validation.daily.records,
          images: validation.daily.images,
        };
      }, [
        () => {
          CaptureCoordinator.prototype.start = startCapture;
        },
        () => studio.revokeTask({ projectId, authorizationId }),
      ]);
      assert.equal(studio.state().session?.controller, 'human');
      assert.equal((await studio.seal()).status, 'sealed');
      if (result.detailOpener) {
        // Only closing a selected, registered page emits this foreground transition.
        const foreground = await studio.reader(result.runId).events({
          types: ['page-foreground'],
          fields: ['data'],
          limit: 16,
          maxBytes: 16384,
        });
        const closed = new Set<string>();
        for (const item of foreground.items) {
          assert(item && typeof item === 'object' && 'data' in item);
          const { data } = item;
          assert(data && typeof data === 'object' && 'reason' in data);
          if (data.reason !== 'page-closed') continue;
          assert('selectedPageId' in data && data.selectedPageId === result.detailOpener);
          assert('previousPageId' in data && typeof data.previousPageId === 'string');
          assert(!studio.state().session?.pages.some((p) => p.pageId === data.previousPageId));
          closed.add(data.previousPageId);
        }
        assert.equal(
          closed.size,
          3,
          'The early popup and both details must restore their live opener',
        );
      }
      cases.push(result);
    }
    return { passed: true, cases };
  }, [
    async () => {
      if (studio.active) await studio.seal();
    },
    async () => {
      if (studio.state().session) await studio.closeSession();
    },
    () => child.close(),
  ]);
}
