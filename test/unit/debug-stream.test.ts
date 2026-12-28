import { EventEmitter } from 'node:events';
import type { Page } from 'puppeteer-core';
import { DebugStream } from '@/main/services/debug-stream';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { startApi } from '@/main/api/server';
import { makeDispatch } from '@/main/services/dispatch';
import type { Studio } from '@/main/services/studio';
import { ChromiumStudio } from '@/node/chromium-studio';

const executablePath = process.env.BES_DEBUG_CHROME;
it.runIf(executablePath)(
  'debug session over loopback HTTP and disposable Chromium',
  async () => {
    const parent = path.resolve('output/debug-http');
    await mkdir(parent, { recursive: true });
    const root = await mkdtemp(path.join(parent, 'synthetic-'));
    const site = createServer((req, res) => {
      res.setHeader('Content-Type', 'text/html');
      res.end(
        req.url === '/data'
          ? 'OK'
          : `<button>Load</button><script>document.querySelector('button').onclick=()=>{document.querySelector('button').textContent='Clicked';fetch('/data').then(()=>console.log('loaded'))}</script>`,
      );
    });
    await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
    const address = site.address();
    if (!address || typeof address === 'string') throw Error('No port');
    const origin = 'http://127.0.0.1:' + address.port;
    const studio = new ChromiumStudio(root, process.cwd(), {
      headless: true,
      executablePath: executablePath!,
    });
    try {
      await studio.init();
      const project = await studio.createProject({
        name: 'Synthetic',
        objective: 'Debug',
        operationId: 'create-project',
      });
      const profile = await studio.createProfile({
        projectId: project.id,
        name: 'Synthetic',
        entryUrl: origin,
        operationId: 'create-profile',
      });
      const context = { projectId: project.id, profileId: profile.id };
      await studio.openEnvironment(context);
      await studio.current().page.waitForSelector('button');
      const session = studio.state().session!;
      const grant = await studio.authorizeTask({
        ...context,
        sessionId: session.sessionId,
        leaseEpoch: session.leaseEpoch,
        pageIds: [session.selectedPageId],
        origins: [origin],
        capabilities: ['page-read', 'page-act', 'page-create'],
        durationMs: 60000,
        maxOperations: 100,
      });
      const api = await startApi({ root, dispatch: makeDispatch(studio as unknown as Studio) });
      try {
        const { token } = JSON.parse(await readFile(api.connectionFile, 'utf8')) as {
          token: string;
        };
        const base = '/v1/sessions/' + session.sessionId;
        const call = (route: string, body?: object) =>
          fetch(api.address + route, {
            method: body ? 'POST' : 'GET',
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
        const auth = '?authorizationId=' + grant.authorizationId;
        const pages = (await (await call(base + '/pages' + auth)).json()) as {
          items: { pageId: string; targetId: string; generation: number }[];
        };
        expect(pages.items).toHaveLength(1);
        const { pageId, targetId, generation } = pages.items[0];
        const scope = {
          ...context,
          pageId,
          targetId,
          generation,
          authorizationId: grant.authorizationId,
          leaseEpoch: studio.state().session!.leaseEpoch,
        };
        let query =
          '?' +
          new URLSearchParams({
            ...scope,
            leaseEpoch: String(scope.leaseEpoch),
            generation: String(generation),
          });
        expect((await call(base + '/debug/events' + query)).status).toBe(200);
        expect((await call(base + '/debug/events' + query.replace(targetId, 'wrong'))).ok).toBe(
          false,
        );
        const action = async (stepId: string, type: 'navigate' | 'click', selector?: string) => {
          const response = await call(base + '/actions', {
            ...scope,
            stepId,
            type,
            url: origin + '/step',
            selector,
          });
          const job = (await response.json()) as { jobId: string };
          expect(response.status, JSON.stringify(job)).toBe(202);
          await expect
            .poll(
              async () =>
                ((await (await call('/v1/jobs/' + job.jobId + auth)).json()) as { status: string })
                  .status,
            )
            .toBe(selector === '#missing' ? 'failed' : 'succeeded');
        };
        await action('open', 'navigate');
        expect((await call(base + '/debug/events' + query)).ok).toBe(false);
        scope.generation = (
          (await (await call(base + '/pages' + auth)).json()) as typeof pages
        ).items[0].generation;
        query = query.replace('generation=' + generation, 'generation=' + scope.generation);
        await action('load', 'click', 'button');
        const events = async () =>
          ((await (await call(base + '/debug/events' + query)).json()) as { items: unknown[] })
            .items;
        await expect.poll(events).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ kind: 'console', stepId: 'load', text: 'loaded' }),
            expect.objectContaining({
              kind: 'response',
              stepId: 'load',
              url: origin + '/data',
              status: 200,
            }),
          ]),
        );
        await action('missing', 'click', '#missing');
        expect(await events()).toContainEqual(
          expect.objectContaining({ kind: 'failed', stepId: 'missing' }),
        );
        expect(await (await call(base + '/snapshot' + query)).text()).toContain('Clicked');
        expect(
          new Uint8Array(
            await (await call(base + '/debug/screenshot' + query)).arrayBuffer(),
          ).slice(0, 4),
        ).toEqual(Uint8Array.from([137, 80, 78, 71]));
        const created = await call(base + '/pages', { ...scope, startUrl: origin + '/child' });
        expect(created.status).toBe(202);
        const createJob = (await created.json()) as { jobId: string };
        await expect
          .poll(async () => await (await call('/v1/jobs/' + createJob.jobId + auth)).json())
          .toMatchObject({ status: 'succeeded' });
        await expect
          .poll(
            async () => ((await (await call(base + '/pages' + auth)).json()) as typeof pages).items,
          )
          .toHaveLength(2);
        expect(
          (await call(base + '/debug/stop', { ...scope, leaseEpoch: scope.leaseEpoch + 1 })).ok,
        ).toBe(false);
        expect((await call(base + '/debug/stop', scope)).status).toBe(200);
        expect(studio.state().session?.controller).toBe('human');
        expect((await call(base + '/debug/events' + query)).ok).toBe(false);
      } finally {
        await api.close();
      }
    } finally {
      site.close();
      await studio.close();
      if (path.dirname(root) === parent) await rm(root, { recursive: true, force: true });
    }
  },
  45000,
);
it('pairs delayed responses, bounds history and detaches on takeover', async () => {
  const emitter = new EventEmitter();
  let active = true;
  const stream = DebugStream.attach(
    emitter as unknown as Page,
    'lease',
    () => active,
    () => 2,
    ['https://example.test'],
  );
  const request = { url: () => 'https://example.test/path?private', method: () => 'GET' };
  await stream.action('a', async () => emitter.emit('request', request));
  await expect(stream.action('a', async () => {})).rejects.toThrow(/repeated/);
  await stream.action('b', async () =>
    emitter.emit('response', { request: () => request, status: () => 201 }),
  );
  expect(stream.read().items).toContainEqual(
    expect.objectContaining({
      kind: 'response',
      stepId: 'a',
      requestId: 1,
      url: 'https://example.test/path',
    }),
  );
  emitter.emit('request', { url: () => 'https://other.test' });
  expect(stream.read().latest).toBe(6);
  for (let i = 0; i < 260; i++) emitter.emit('request', request);
  expect(stream.read().dropped).toBe(10);
  expect(stream.read().items).toHaveLength(50);
  for (let i = 0; i < 256; i++)
    emitter.emit('console', {
      location: () => ({ url: request.url() }),
      type: () => 'log',
      text: () => '测'.repeat(1024),
    });
  let after = stream.read().latest - 256;
  const end = after + 256;
  while (after < end) {
    const batch = stream.read(after);
    expect(Buffer.byteLength(JSON.stringify(batch))).toBeLessThan(32768);
    expect(batch.afterSequence).toBeGreaterThan(after);
    after = batch.afterSequence;
  }
  active = false;
  emitter.emit('request', request);
  expect(emitter.listenerCount('console')).toBe(0);
});
