import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { binding, deliveryFile } from '@/agent/handoff';
import { EvidenceStore } from '@/evidence/store';
import { startApi } from '@/main/api/server';
import { makeDispatch } from '@/main/services/dispatch';
import { Studio } from '@/main/services/studio';
import type { StudioWindow } from '@/main/window';
import { connect, withFixture } from './mcp-fixture';

vi.mock('electron', () => ({
  app: { getAppPath: () => process.cwd() },
  session: {},
  BrowserWindow: class {},
  WebContentsView: class {},
}));

it('reads a multi-page synthetic sealed tutorial and transcript, then separately hands off a script once', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'bes-mcp-handoff-'));
  await withFixture(async (onClose) => {
    onClose(() => rm(root, { recursive: true, force: true }));
    const studio = new Studio(root, {} as StudioWindow, '');
    onClose(() => studio.tasks.close());
    const dispatch = makeDispatch(studio);
    const api = await startApi({ root, instanceId: studio.instanceId, dispatch });
    onClose(() => api.close());
    const mcp = await connect(api.connectionFile);
    onClose(mcp.close);
    const { call, read, finish } = mcp;
    await studio.init();
    studio.connection = { file: api.connectionFile, address: api.address };
    const project = await studio.createProject({
      name: '合成',
      objective: '仅测试',
      operationId: 'project',
    });
    const projectId = project.id;
    const profile = await studio.createProfile({
      projectId,
      name: '隔离环境',
      operationId: 'profile',
    });
    const profileId = profile.id;
    const runId = 'demo';
    const store = await EvidenceStore.create(path.join(root, 'runs', runId), {
      id: runId,
      kind: 'demonstrate',
      mode: 'synthetic',
      objective: '合成步骤',
      projectId,
    });
    const at = Date.now();
    try {
      for (let i = 0; i < 90; i++)
        await store.appendEvent({
          type: 'action',
          source: 'test',
          data: { action: 'click', element: { text: '合成'.repeat(70) } },
        });
      await store.appendEvent({ type: 'gap', source: 'test', data: { reason: 'unavailable' } });
      const body = await store.putArtifact({
        kind: 'response-body',
        mediaType: 'application/json',
        data: JSON.stringify({ items: [{ amount: null }], token: 'never-visible' }),
        source: { recordingId: runId, url: 'https://example.test/orders?token=never-visible' },
      });
      await store.appendEvent({
        type: 'network-body',
        artifactRefs: [body.id],
        source: 'test',
        data: {},
      });
      await store.seal();
    } finally {
      await store.close();
    }
    studio.runs.push(store.manifest);
    const clip = path.join(root, 'narration', runId, at + '-' + randomUUID());
    await mkdir(clip, { recursive: true });
    await writeFile(
      path.join(clip, 'speech.json'),
      JSON.stringify({
        transcription: [
          { text: '示范讲解', offsets: { from: 0, to: 200 } },
          { text: '长段🌱'.repeat(3200), offsets: { from: 300, to: 600 } },
        ],
      }),
    );
    expect(await call('tutorial_latest')).toMatchObject({ isError: true });
    const grant = await dispatch(
      'authorizeTask',
      {
        projectId,
        capabilities: ['tutorial-read'],
        tutorialRunId: runId,
        durationMs: 600000,
        maxOperations: 100,
      },
      'ui',
    );
    const latest = await read('tutorial_latest');
    expect(latest).toMatchObject({ projectId, runId, instanceId: studio.instanceId });
    const query = { projectId, runId, binding: latest.binding };
    const summary = await read('tutorial_read', { ...query, section: 'summary' });
    expect(summary).toMatchObject({
      schema: 'bes-tutorial/1',
      counts: { steps: 91, transcript: 2, responses: 1 },
    });
    expect(summary.totalBytes).toBeGreaterThan(22528);
    const steps = await read('tutorial_read', { ...query, section: 'steps', limit: 1 });
    const next = await read('tutorial_read', {
      ...query,
      section: 'steps',
      cursor: steps.nextCursor,
    });
    expect(next).toMatchObject({ offset: 1, sha256: steps.sha256 });
    expect(
      await call('tutorial_read', { ...query, section: 'responses', cursor: steps.nextCursor }),
    ).toMatchObject({ isError: true });
    const transcript = await read('tutorial_read', { ...query, section: 'transcript' });
    expect(JSON.stringify(transcript)).toContain('示范讲解');
    let cursor = transcript.nextCursor;
    let joined = '';
    for (let part = 0; cursor && part < 10; part++) {
      const chunk = await read('tutorial_read', { ...query, section: 'transcript', cursor });
      const [fragment] = z
        .array(
          z.object({
            readStatus: z.literal('json-fragment'),
            part: z.literal(part),
            text: z.string(),
          }),
        )
        .parse(chunk.items);
      joined += fragment.text;
      cursor = chunk.nextCursor;
    }
    expect(cursor).toBeNull();
    expect(JSON.parse(joined)).toMatchObject({ text: '长段🌱'.repeat(3200) });
    const responses = await read('tutorial_read', { ...query, section: 'responses' });
    expect(JSON.stringify(responses)).not.toContain('never-visible');
    expect(JSON.stringify([latest, summary, steps, transcript, responses])).not.toContain(
      grant.authorizationId,
    );
    studio.tasks.revoke(grant.authorizationId);
    expect(await call('tutorial_read', { ...query, section: 'summary' })).toMatchObject({
      isError: true,
    });
    const issue = (withDemo = true) =>
      dispatch(
        'authorizeTask',
        {
          projectId,
          profileId,
          configRevision: profile.configRevision,
          expectedRevision: studio.projects[0].revision,
          tutorialRunId: withDemo ? runId : undefined,
          capabilities: ['script-deliver'],
          durationMs: 600000,
          maxOperations: 1,
        },
        'ui',
      );
    await issue(false);
    const old = await read('delivery_inspect');
    expect(old.runId).toBeNull();
    const current = await issue();
    const receipt = await read('delivery_inspect');
    expect(receipt).toMatchObject({
      projectId,
      profileId,
      runId,
      remainingOperations: 1,
      requiresLoginCheck: false,
    });
    const source =
      '// ==BES==\n// @version 1\n// @name 合成采集\n// ==/BES==\nthrow Error("never run during registration");\nexport async function collect(){return 1;}\n';
    const input = {
      projectId,
      profileId,
      runId,
      binding: receipt.binding,
      source,
      idempotencyKey: 'single',
    };
    // A locally consistent digest must not override the binding retained by the desktop.
    const file = path.join(root, 'connection', 'script-delivery.json');
    const original = await readFile(file, 'utf8');
    const issued = deliveryFile.parse(JSON.parse(original));
    for (const change of [
      { profileId: 'other-profile' },
      { runId: 'other-run' },
      { runId: undefined },
      { expectedRevision: issued.expectedRevision + 1 },
      { configRevision: issued.configRevision + 1 },
      { requiresLoginCheck: true },
    ]) {
      const altered = { ...issued, ...change };
      await writeFile(file, JSON.stringify(altered));
      const submit = {
        ...input,
        binding: binding(altered),
        profileId: altered.profileId,
        runId: altered.runId ?? null,
      };
      for (const result of [await call('delivery_inspect'), await call('deliver_script', submit)]) {
        expect(result.isError).toBe(true);
        expect(JSON.stringify(result.content)).toContain('DELIVERY_CHANGED');
      }
      await expect(readFile(issued.file)).rejects.toMatchObject({ code: 'ENOENT' });
      expect(studio.tasks.get(issued.authorizationId).remainingOperations).toBe(1);
      expect(studio.projects[0].scriptDirectory).toBeFalsy();
    }
    await writeFile(file, original);
    expect(await call('deliver_script', { ...input, binding: old.binding })).toMatchObject({
      isError: true,
    });
    expect(await call('deliver_script', { ...input, runId: null })).toMatchObject({
      isError: true,
    });
    const accepted = await read('deliver_script', input);
    const job = await finish(accepted);
    expect(job.result).toMatchObject({ profileId, runId, name: '合成采集' });
    expect(await read('deliver_script', input)).toMatchObject({ jobId: accepted.jobId });
    expect(await call('deliver_script', { ...input, source: source + ' ' })).toMatchObject({
      isError: true,
    });
    const registered = z.string().parse(studio.projects[0].scriptDirectory);
    expect(await readFile(path.join(registered, 'collect.mjs'), 'utf8')).toBe(source);
    expect(JSON.stringify([receipt, accepted, job])).not.toContain(current.authorizationId);
    expect(JSON.stringify([receipt, accepted, job])).not.toContain('incoming-');
    studio.tasks.revoke(current.authorizationId);
    expect(await call('job', { jobId: accepted.jobId })).toMatchObject({ isError: true });
    expect(await read('job_cancel', { jobId: accepted.jobId })).toMatchObject({
      status: 'succeeded',
      cancellationRequested: false,
    });
    expect(await call('job_cancel', { jobId: randomUUID() })).toMatchObject({ isError: true });
    await issue();
    const legacy = await read('delivery_inspect');
    expect(legacy.requiresLoginCheck).toBe(false);
    await finish(
      await read('deliver_script', { ...input, binding: legacy.binding, idempotencyKey: 'legacy' }),
    );
    await issue();
    const beforeBinding = await read('delivery_inspect');
    const loginBinding = {
      profileId,
      entry: 'https://example.test/private',
      account: 'private-account',
    };
    await studio.updateProject({
      projectId,
      expectedRevision: studio.projects[0].revision,
      operationId: randomUUID(),
      loginBinding,
    });
    // Do not stage a collect-only update under the previous, still unclaimed revision.
    expect(await call('delivery_inspect')).toMatchObject({ isError: true });
    expect(
      await call('deliver_script', {
        ...input,
        binding: beforeBinding.binding,
        idempotencyKey: 'stale',
      }),
    ).toMatchObject({ isError: true });
    await issue();
    const bound = await read('delivery_inspect');
    expect(bound).toMatchObject({
      requiresLoginCheck: true,
      expectedRevision: studio.projects[0].revision,
    });
    expect(JSON.stringify(bound)).not.toContain('private');
    const raw = await readFile(file, 'utf8');
    expect(JSON.parse(raw)).toMatchObject({ requiresLoginCheck: true });
    expect(raw).not.toContain('private-account');
    for (const requiresLoginCheck of [undefined, false, 'true']) {
      await writeFile(file, JSON.stringify({ ...JSON.parse(raw), requiresLoginCheck }));
      expect(await call('delivery_inspect')).toMatchObject({ isError: true });
      expect(await call('deliver_script', { ...input, binding: bound.binding })).toMatchObject({
        isError: true,
      });
    }
    await writeFile(file, raw);
    await finish(
      await read('deliver_script', {
        ...input,
        binding: bound.binding,
        idempotencyKey: 'bound',
        source: source + 'export async function checkLogin(){return {status:"expired"}}',
      }),
    );
    expect(studio.projects[0].loginBinding).toMatchObject({
      ...loginBinding,
      directory: studio.projects[0].scriptDirectory,
    });
  });
});
