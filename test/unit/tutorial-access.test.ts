import { buildTutorial } from '@/shared/tutorial';
import { tutorialResponse } from '@/main/services/tutorial-response';
import { localAgent, tutorialTestAgent } from '@/main/services/local-agent';
import { test, expect } from 'vitest';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { EvidenceStore } from '@/evidence/store';
import { EvidenceReader } from '@/evidence/reader';
import { startApi } from '@/main/api/server';
import { makeDispatch } from '@/main/services/dispatch';
import { TaskAuthorizations } from '@/main/services/task-authorization';
import type { Studio } from '@/main/services/studio';
import type { AuthorizeTaskInput } from '@/main/services/client-types';
import { narration } from '@/main/services/narration';

test.each([true, false])(
  'local test %s sealed demonstration via HTTP: pinned project, speech, samples, large pages and revocation',
  async (enabled) => {
    const root = await mkdtemp(path.join(tmpdir(), 'bes-tutorial-http-'));
    const runDir = path.join(root, 'runs', 'demo');
    const store = await EvidenceStore.create(runDir, {
      id: 'demo',
      kind: 'demonstrate',
      mode: 'synthetic',
      projectId: 'project',
      objective: '合成目标',
    });
    const tasks = new TaskAuthorizations();
    const runs = [{ ...store.manifest }];
    const instanceId = randomUUID();
    const studio = {
      root,
      instanceId,
      tasks,
      projects: [{ id: 'second' }, { id: 'project' }],
      runs,
      reader: (id: string) => new EvidenceReader(path.join(root, 'runs', id)),
      authorizeTask: (input: AuthorizeTaskInput, issuer: 'human' | 'local-test' = 'human') =>
        tasks.issue({ projectId: input.projectId }, { ...input, issuer, origins: [], pages: [] }),
    } as unknown as Studio;
    const dispatch = makeDispatch(studio);
    const api = await startApi({
      root,
      instanceId,
      dispatch,
      localAgent: enabled ? localAgent(studio) : undefined,
    });
    studio.connection = { file: api.connectionFile, address: api.address };
    try {
      const at = Date.now();
      await store.appendEvent({
        type: 'action',
        source: 'test',
        data: { action: 'click', element: { text: '下一页' } },
      });
      const artifact = await store.putArtifact({
        kind: 'response-body',
        mediaType: 'application/json',
        data: JSON.stringify({ page: 1, items: [{ amountCents: 0 }], token: 'never-visible' }),
        source: { recordingId: 'demo', url: 'https://example.test/orders?token=never-visible' },
      });
      await store.appendEvent({
        type: 'network-body',
        source: 'test',
        artifactRefs: [artifact.id],
        data: {},
      });
      await store.appendEvent({ type: 'gap', source: 'test', data: { reason: 'synthetic' } });
      for (let i = 0; i < 160; i++)
        await store.appendEvent({
          type: 'action',
          source: 'test',
          data: { action: 'click', element: { text: '合成'.repeat(76) } },
        });
      await store.seal();
      await store.close();
      runs[0] = { ...store.manifest };
      for (const kind of ['interrupted', 'validate', 'second'] as const)
        runs.push({
          ...store.manifest,
          id: kind,
          createdAt: new Date(at + 60000).toISOString(),
          ...(kind === 'validate'
            ? { kind: 'validate' }
            : kind === 'second'
              ? { projectId: 'second' }
              : { status: 'interrupted' }),
        });
      const env = { BES_DATA: root, BES_TUTORIAL_TEST_ROOT: root, BES_TUTORIAL_TEST_RUN: 'demo' };
      expect(tutorialTestAgent(studio, env, true)).toBeUndefined();
      expect(tutorialTestAgent(studio, { ...env, BES_DATA: root + '2' }, false)).toBeUndefined();
      expect(
        tutorialTestAgent(studio, { ...env, BES_TUTORIAL_TEST_RUN: '' }, false),
      ).toBeUndefined();
      const pinned = tutorialTestAgent(studio, env, false)!;
      expect(await pinned({ action: 'projects' })).toEqual([{ id: 'project' }]);
      const scoped = { action: 'tutorial', projectId: 'project', runId: 'demo' };
      for (const change of [
        { action: 'task' },
        { action: 'session' },
        { projectId: 'second' },
        { runId: 'other' },
      ])
        await expect(pinned({ ...scoped, ...change })).rejects.toThrow();
      expect(await pinned(scoped)).toMatchObject({ projectId: 'project', runId: 'demo' });
      const file = process.env.BES_TEST_SYNTHETIC;
      if (file) {
        const speech = await narration(root, 'demo', {
          at,
          audio: new Uint8Array(await readFile(file)).buffer,
        });
        expect(speech.lines.length).toBeGreaterThan(0);
      } else {
        const clip = path.join(root, 'narration', 'demo', at + '-' + randomUUID());
        await mkdir(clip, { recursive: true });
        await writeFile(
          path.join(clip, 'speech.json'),
          JSON.stringify({ transcription: [{ text: '示范', offsets: { from: 0, to: 200 } }] }),
        );
      }
      const { token } = JSON.parse(await readFile(api.connectionFile, 'utf8')) as { token: string };
      const local = (body: Record<string, unknown>, headers: Record<string, string> = {}) =>
        fetch(api.address + '/v1/local-agent', {
          method: 'POST',
          headers: {
            authorization: 'Bearer ' + token,
            'content-type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({ instanceId, ...body }),
        });
      if (enabled) {
        expect((await local({ action: 'projects' }, { authorization: '' })).status).toBe(401);
        expect((await local({ action: 'projects' }, { origin: api.address })).status).toBe(403);
        expect((await local({ action: 'projects', instanceId: 'wrong' })).status).toBe(409);
        expect(await (await local({ action: 'projects' })).json()).toMatchObject({
          result: [{ id: 'second' }, { id: 'project' }],
        });
        const task = {
          action: 'task',
          projectId: 'project',
          capabilities: [
            'materials-read',
            'materials-edit',
            'history-read',
            'results-read',
            'handoff-export',
          ],
        };
        expect(await (await local(task)).json()).toMatchObject({
          result: { issuer: 'local-test', projectId: 'project', capabilities: task.capabilities },
        });
        expect((await local({ ...task, capabilities: ['execute'] })).status).toBe(422);
        expect((await local({ ...task, capabilities: ['tutorial-read'] })).status).toBe(422);
        const inspect = await promisify(execFile)(
          process.execPath,
          [
            'skills/browser-evidence-studio/scripts/tutorial.mjs',
            '--connection',
            api.connectionFile,
            '--project',
            'project',
            '--run',
            'demo',
            '--inspect',
          ],
          { windowsHide: true },
        );
        expect(inspect.stdout).not.toContain(token);
        expect((await local({ action: 'tutorial' })).status).toBe(404);
        expect(
          (await local({ action: 'tutorial', projectId: 'project', runId: 'second' })).status,
        ).toBe(409);
      } else expect((await local({ action: 'projects' })).status).toBe(404);
      const post = (operation: string, body: Record<string, unknown>, project = 'project') =>
        fetch(api.address + '/v1/projects/' + project + '/query/' + operation, {
          method: 'POST',
          headers: { authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      const input = { projectId: 'project', durationMs: 600000, maxOperations: 100 };
      const prior = await dispatch(
        'authorizeTask',
        { ...input, capabilities: ['history-read'] },
        'ui',
      );
      expect(
        (await post('tutorialLatest', { authorizationId: prior.authorizationId })).status,
      ).toBe(403);
      await expect(
        dispatch(
          'authorizeTask',
          { ...input, capabilities: ['tutorial-read'], tutorialRunId: 'stale' },
          'ui',
        ),
      ).rejects.toThrow('最近的示范已变化');
      const grant = await dispatch(
        'authorizeTask',
        { ...input, capabilities: ['tutorial-read'], tutorialRunId: 'demo' },
        'ui',
      );
      const auth = { authorizationId: grant.authorizationId };
      expect((await post('tutorialLatest', auth, 'second')).status).toBe(403);
      runs.push({ ...store.manifest, id: 'later', createdAt: new Date(at + 120000).toISOString() });
      expect(
        (
          await fetch(
            api.address + '/v1/runs/demo/events?authorizationId=' + grant.authorizationId,
            {
              headers: { authorization: 'Bearer ' + token },
            },
          )
        ).status,
      ).toBe(403);
      const head = await post('tutorialLatest', auth);
      expect(head.status).toBe(200);
      const binding = await head.json();
      expect(binding).toMatchObject({ instanceId, projectId: 'project', runId: 'demo' });
      const body = { ...auth, runId: 'demo', instanceId, sealedAt: binding.sealedAt };
      expect((await post('tutorialPage', { ...body, runId: 'validate' })).status).toBe(409);
      expect((await post('tutorialPage', { ...body, instanceId: 'other' })).status).toBe(409);
      const first = await post('tutorialPage', body);
      expect(first.status).toBe(200);
      const page = await first.json();
      expect(page.totalBytes).toBeGreaterThan(65536);
      expect(page.nextOffset).toBeGreaterThan(0);
      const next = { ...body, snapshotId: page.snapshotId, offset: page.nextOffset };
      expect((await post('tutorialPage', { ...next, snapshotId: 'wrong' })).status).toBe(409);
      // Remove the synthetic index entry with no manifest after checking the pinned grant.
      if (enabled) runs.pop();
      const out = path.join(root, 'tutorial.json');
      const cli = () =>
        promisify(execFile)(
          process.execPath,
          [
            'skills/browser-evidence-studio/scripts/tutorial.mjs',
            '--connection',
            api.connectionFile,
            '--project',
            'project',
            '--output',
            out,
          ],
          { windowsHide: true },
        );
      const result = await cli();
      expect(result.stdout).not.toContain('合成');
      const before = await readFile(out, 'utf8');
      expect(before).not.toContain('never-visible');
      const reader = new EvidenceReader(runDir);
      const ui = await buildTutorial({ id: 'demo', status: 'sealed' }, '合成目标', true, true, {
        events: (o) => reader.events(o),
        response: (id) => tutorialResponse(reader, 'demo', id),
        speech: () => narration(root, 'demo'),
        check() {},
      });
      expect(before).toBe(JSON.stringify(ui, null, 2));
      const parsed = JSON.parse(before);
      expect(parsed.steps).toHaveLength(162);
      expect(parsed.steps[1].kind).toBe('采集缺口');
      expect(parsed.transcript[0].nearby).toContain(parsed.steps[0].id);
      expect(parsed.responses[0]).toMatchObject({
        id: artifact.id,
        sha256: artifact.sha256,
        route: '/orders',
      });
      await expect(cli()).rejects.toMatchObject({ code: 1 });
      expect(await readFile(out, 'utf8')).toBe(before);
      const fresh = await (await post('tutorialPage', body)).json();
      tasks.revoke(grant.authorizationId);
      expect((await post('tutorialPage', { ...next, snapshotId: fresh.snapshotId })).status).toBe(
        403,
      );
      expect((await post('tutorialLatest', auth)).status).toBe(403);
    } finally {
      tasks.close();
      await api.close();
      await store.close();
      await rm(root, { recursive: true, force: true });
    }
  },
  60000,
);
