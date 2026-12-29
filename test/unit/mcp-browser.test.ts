import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { startApi } from '@/main/api/server';
import { makeDispatch } from '@/main/services/dispatch';
import type { Studio } from '@/main/services/studio';
import { ChromiumStudio } from '@/node/chromium-studio';
import { connect, withFixture } from './mcp-fixture';

const executablePath = process.env.BES_DEBUG_CHROME;
it.runIf(executablePath)(
  'real stdio client controls only an authorized disposable headless target over BES HTTP',
  async () => {
    const parent = path.resolve('output/mcp-browser');
    await mkdir(parent, { recursive: true });
    const root = await mkdtemp(path.join(parent, 'synthetic-'));
    await withFixture(async (onClose) => {
      onClose(async () => {
        if (path.dirname(root) === parent) await rm(root, { recursive: true, force: true });
      });
      const site = createServer((req, res) => {
        res.setHeader('Content-Type', 'text/html');
        res.end(
          req.url === '/data'
            ? 'OK'
            : '<button>Load</button><script>document.querySelector("button").onclick=()=>{document.querySelector("button").textContent="Clicked";fetch("/data").then(()=>console.log("loaded"))}</script>',
        );
      });
      await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
      onClose(
        () =>
          new Promise<void>((resolve, reject) =>
            site.close((error) => (error ? reject(error) : resolve())),
          ),
      );
      const address = site.address();
      if (!address || typeof address === 'string') throw Error('No test port');
      const origin = 'http://127.0.0.1:' + address.port;
      const studio = new ChromiumStudio(root, process.cwd(), {
        headless: true,
        executablePath: executablePath!,
      });
      onClose(() => studio.close());
      await studio.init();
      const project = await studio.createProject({
        name: 'Synthetic',
        objective: 'MCP',
        operationId: 'project',
      });
      const profile = await studio.createProfile({
        projectId: project.id,
        name: 'Temporary',
        operationId: 'profile',
      });
      const identity = { projectId: project.id, profileId: profile.id };
      await studio.openEnvironment(identity);
      await expect.poll(() => studio.current().page.url()).toBe('about:blank');
      const session = studio.state().session!;
      const grant = await studio.authorizeTask({
        ...identity,
        sessionId: session.sessionId,
        leaseEpoch: session.leaseEpoch,
        pageIds: [session.selectedPageId],
        origins: [origin],
        capabilities: ['page-read', 'page-act', 'page-create'],
        durationMs: 60000,
        maxOperations: 100,
      });
      const api = await startApi({
        root,
        instanceId: studio.instanceId,
        dispatch: makeDispatch(studio as unknown as Studio),
      });
      onClose(() => api.close());
      const mcp = await connect(api.connectionFile, grant.authorizationId);
      onClose(mcp.close);
      const { read, call, finish } = mcp;
      const state = await read('state');
      expect(JSON.stringify(state)).not.toContain('private-value');
      const { sessionId, leaseEpoch } = z
        .object({ sessionId: z.string(), leaseEpoch: z.int() })
        .parse(state.session);
      const lease = { ...identity, sessionId, leaseEpoch };
      async function discover() {
        const pages = await read('pages', lease);
        expect(JSON.stringify(pages)).not.toContain('private-value');
        return z
          .array(z.object({ pageId: z.string(), targetId: z.string(), generation: z.int() }))
          .parse(pages.items);
      }
      const [blank] = await discover();
      expect(blank).toBeDefined();
      expect(state.session).toMatchObject({ selectedPageId: blank.pageId, pages: [blank] });
      const anchor = { ...lease, ...blank };
      expect(await call('snapshot', anchor)).toMatchObject({ isError: true });
      const create = {
        ...anchor,
        startUrl: origin + '/?access_token=private-value',
        idempotencyKey: 'first',
      };
      const deniedCreate = await read('page_create', {
        ...create,
        startUrl: 'https://example.invalid/',
        idempotencyKey: 'outside',
      });
      expect((await finish(deniedCreate, 'failed')).error).toMatchObject({
        code: 'AUTHORIZATION_ORIGIN',
      });
      await finish(await read('page_create', create));
      const initial = (await discover()).find((item) => item.pageId !== blank.pageId);
      if (!initial) throw Error('Missing first business page');
      expect(JSON.stringify(await read('state'))).not.toContain('private-value');
      const target = { ...lease, ...initial };
      expect(await call('snapshot', { ...target, leaseEpoch: leaseEpoch + 1 })).toMatchObject({
        isError: true,
      });
      expect(await call('debug_events', { ...target, targetId: 'wrong' })).toMatchObject({
        isError: true,
      });
      await read('debug_events', target);
      const open = {
        ...target,
        stepId: 'open',
        command: { type: 'navigate', url: origin + '/step' },
        idempotencyKey: 'navigate',
      };
      const accepted = await read('action', open);
      await finish(accepted);
      expect(await read('action', open)).toMatchObject({ jobId: accepted.jobId });
      expect(await call('action', { ...open, stepId: 'changed' })).toMatchObject({
        isError: true,
      });
      expect(await call('debug_events', target)).toMatchObject({ isError: true });
      const current = {
        ...lease,
        ...(await discover()).find((item) => item.pageId === initial.pageId)!,
      };
      expect(current.generation).toBeGreaterThan(target.generation);
      const click = {
        ...current,
        stepId: 'click',
        command: { type: 'click', selector: 'button' },
        idempotencyKey: 'click',
      };
      const clicked = await finish(await read('action', click));
      expect(clicked.result).toMatchObject({
        stepId: 'click',
        completion: 'command-completed',
      });
      await expect
        .poll(async () => (await read('debug_events', current)).items)
        .toEqual(
          expect.arrayContaining([
            expect.objectContaining({ kind: 'console', text: 'loaded' }),
            expect.objectContaining({ kind: 'response', url: origin + '/data', status: 200 }),
          ]),
        );
      expect(JSON.stringify(await read('snapshot', current))).toContain('Clicked');
      const png = await call('debug_screenshot', current);
      expect(png.content[0]).toMatchObject({
        type: 'image',
        mimeType: 'image/png',
        data: expect.stringMatching(/^iVBOR/),
      });
      const denied = await read('action', {
        ...current,
        stepId: 'denied',
        idempotencyKey: 'denied',
        command: { type: 'navigate', url: 'https://example.invalid/' },
      });
      expect((await finish(denied, 'failed')).error).toMatchObject({
        code: 'AUTHORIZATION_ORIGIN',
      });
      await finish(
        await read('page_create', {
          ...current,
          startUrl: origin + '/child',
          idempotencyKey: 'create',
        }),
      );
      const both = await discover();
      expect(both).toHaveLength(3);
      const background = both.find(
        (item) => item.pageId !== initial.pageId && item.pageId !== blank.pageId,
      );
      if (!background) throw Error('Expected the created background target');
      expect(await read('debug_stop', lease)).toMatchObject({
        stopped: true,
        controller: 'human',
      });
      expect(await call('job', { jobId: accepted.jobId })).toMatchObject({ isError: true });
      expect(await call('debug_events', current)).toMatchObject({ isError: true });
      expect(studio.state().session?.controller).toBe('human');
      // Re-grant only the background page while the original foreground stays private.
      const human = studio.state().session!;
      expect(human.selectedPageId).toBe(blank.pageId);
      const nextGrant = await studio.authorizeTask({
        ...identity,
        sessionId: human.sessionId,
        leaseEpoch: human.leaseEpoch,
        pageIds: [background.pageId],
        origins: [origin],
        capabilities: ['page-read', 'page-create'],
        durationMs: 60000,
        maxOperations: 32,
      });
      const next = await connect(api.connectionFile, nextGrant.authorizationId);
      onClose(next.close);
      const nextState = await next.read('state');
      const nextScope = z
        .object({ sessionId: z.string(), leaseEpoch: z.int(), selectedPageId: z.null() })
        .parse(nextState.session);
      const nextLease = {
        ...identity,
        sessionId: nextScope.sessionId,
        leaseEpoch: nextScope.leaseEpoch,
      };
      const listed = await next.read('pages', nextLease);
      expect(listed.items).toMatchObject([{ ...background, url: origin + '/child' }]);
      const job = await next.finish(
        await next.read('page_create', {
          ...nextLease,
          ...background,
          startUrl: origin + '/next',
          idempotencyKey: 'create-from-background',
        }),
      );
      expect(job.result).toMatchObject({
        pageId: expect.any(String),
        targetId: expect.any(String),
        generation: expect.any(Number),
      });
      expect(JSON.stringify([nextState, listed, job])).not.toContain(initial.pageId);
      expect(JSON.stringify([nextState, listed, job])).not.toContain(blank.pageId);
      expect(studio.state().session?.selectedPageId).toBe(blank.pageId);
    });
  },
  45000,
);
