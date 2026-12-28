import { test, expect } from 'vitest';
import puppeteer from 'puppeteer-core';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CaptureCoordinator } from '@/capture/coordinator';
import { EvidenceStore } from '@/evidence/store';
import { EvidenceReader } from '@/evidence/reader';
import { buildTutorial } from '@/shared/tutorial';
import { tutorialResponse } from '@/main/services/tutorial-response';
import { createServer } from 'node:http';
import { once } from 'node:events';

test.skipIf(!process.env.BES_TUTORIAL_CHROME)(
  'sealed browser demonstration locates the same control after data and order change',
  async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'bes-blind-'));
    const server = createServer((req, res) => {
      if (req.url === '/orders') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ items: [{ price: null }] }));
        return;
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      const controls = ['discard', 'advance'].map(
        (action) =>
          '<button data-testid="' +
          action +
          '" aria-label="继续" onclick="fetch(\'/orders\').then(r=>r.json()).then(()=>document.title=this.dataset.testid)"><span>' +
          req.url +
          '</span></button>',
      );
      res.end(
        '<nav aria-label="订单">' +
          (req.url === '/A' ? controls : controls.reverse()).join('') +
          '</nav>',
      );
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw Error();
    const base = 'http://127.0.0.1:' + address.port;
    try {
      const browser = await puppeteer.launch({
        executablePath: process.env.BES_TUTORIAL_CHROME,
        headless: true,
        pipe: true,
      });
      try {
        const page = await browser.newPage();
        let selector = '';
        for (const run of ['A', 'B']) {
          await page.goto(base + '/' + run);
          const store = await EvidenceStore.create(path.join(root, run), {
            id: run,
            kind: 'demonstrate',
            mode: 'synthetic',
            projectId: 'demo',
            objective: 'demo',
          });
          const capture = new CaptureCoordinator(
            page,
            { pageId: 'page', targetId: 'target', navigationGeneration: 0 },
            store,
          );
          try {
            await capture.start();
            await page.reload();
            await page.click(selector || 'button:nth-child(2) span');
            await page.waitForFunction(() => document.title === 'advance');
            await page.waitForNetworkIdle();
            await page.goto(base + '/detail');
            await capture.stop();
            await store.seal();
          } finally {
            await store.close();
          }
          const reader = new EvidenceReader(store.runDir);
          const result = await buildTutorial({ id: run, status: 'sealed' }, '', true, false, {
            events: (o) => reader.events(o),
            response: (id) => tutorialResponse(reader, run, id),
            check() {},
            async speech() {
              return { lines: [], unavailable: 0 };
            },
          });
          const action = result.steps.find((s) => s.kind === '点击');
          expect(action).toMatchObject({
            pageId: 'page',
            beforeNavigationId: expect.any(String),
            afterNavigationId: expect.any(String),
            locator: {
              role: 'button',
              nameHint: '继续',
              nearby: '订单',
              ambiguity: 'unique-at-capture',
            },
          });
          if (!action || !('locator' in action)) throw Error('Missing click');
          const choice = action.locator?.candidates?.find((c) => c.count === 1);
          if (!choice) throw Error('Missing unique locator');
          selector = '[' + choice.attr + '=' + JSON.stringify(choice.value) + ']';
          const request = result.steps.find((s) => s.kind === '请求' && s.route === '/orders');
          expect(request?.networkId).toBeTruthy();
          expect(result.steps).toContainEqual(
            expect.objectContaining({ kind: '响应', networkId: request?.networkId }),
          );
          expect(result.responses).toContainEqual(
            expect.objectContaining({
              networkId: request?.networkId,
              link: 'request-key',
              fields: [{ path: '$.items[0].price', value: null }],
            }),
          );
        }
      } finally {
        await browser.close();
      }
    } finally {
      server.close();
      await rm(root, { recursive: true, force: true });
    }
  },
  30000,
);
