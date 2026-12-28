import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { createHmrFixture, componentSource } from './hmr-fixture';
import { withResourceCleanup } from './resource-cleanup';

const chromium = process.argv
  .find((argument) => argument.startsWith('--chromium='))
  ?.slice('--chromium='.length);
assert(
  chromium && path.isAbsolute(chromium),
  'Pass an explicit absolute --chromium=<executable> for the synthetic headless HMR check',
);
await mkdir(path.resolve('output'), { recursive: true });
const directory = await mkdtemp(path.resolve('output/hmr-check-'));
const f = await createHmrFixture(directory);
let browser: Awaited<ReturnType<typeof puppeteer.launch>> | undefined;
const evidence: Array<Record<string, unknown>> = [];
try {
  await withResourceCleanup(async () => {
    browser = await puppeteer.launch({
      executablePath: chromium,
      headless: true,
      userDataDir: path.join(directory, 'synthetic-chromium-profile'),
      args: ['--no-first-run', '--no-default-browser-check'],
    });
    for (const entry of ['index.html', 'browser.html', 'node-owner.html']) {
      const initial = `${entry} before edit`,
        updated = `${entry} after edit`;
      await writeFile(f.componentPath, componentSource(initial));
      await writeFile(f.cssPath, '.hmr-probe { color: rgb(1, 2, 3); }');
      const page = await browser.newPage();
      const failures: string[] = [];
      const sample: Record<string, unknown> = { entry, failures };
      evidence.push(sample);
      page.on('pageerror', (failure) => failures.push(String(failure)));
      page.on('console', (message) => {
        if (message.type() === 'error') failures.push(message.text());
      });
      await page.evaluateOnNewDocument(() => {
        const state = window as typeof window & { __hmrCsp: string[] };
        state.__hmrCsp = [];
        document.addEventListener('securitypolicyviolation', (event) =>
          state.__hmrCsp.push(`${event.effectiveDirective}: ${event.blockedURI}`),
        );
      });
      await page.goto(`${f.url}/${entry}`, { waitUntil: 'networkidle0' });
      await page.waitForFunction(
        (label) => document.querySelector('h1')?.textContent === label,
        { timeout: 15000 },
        initial,
      );
      await page.click('button');
      await page.type('input', 'unsaved synthetic draft');
      await page.waitForFunction(
        () => document.querySelector('button')?.textContent === 'count: 1',
      );
      await writeFile(f.componentPath, componentSource(updated));
      await page.waitForFunction(
        (label) => document.querySelector('h1')?.textContent === label,
        { timeout: 15000 },
        updated,
      );
      const afterComponent = await page.evaluate(() => ({
        count: document.querySelector('button')?.textContent,
        draft: document.querySelector('input')?.value,
        boots: (window as typeof window & { __hmrBoots: number }).__hmrBoots,
      }));
      sample.afterComponent = afterComponent;
      assert.deepEqual(
        afterComponent,
        { count: 'count: 1', draft: 'unsaved synthetic draft', boots: 1 },
        `${entry} React state and unsaved input survive TSX HMR`,
      );
      await writeFile(f.cssPath, '.hmr-probe { color: rgb(7, 8, 9); }');
      await page.waitForFunction(
        () => getComputedStyle(document.querySelector('.hmr-probe')!).color === 'rgb(7, 8, 9)',
        { timeout: 15000 },
      );
      const afterCss = await page.evaluate(() => ({
        color: getComputedStyle(document.querySelector('.hmr-probe')!).color,
        boots: (window as typeof window & { __hmrBoots: number }).__hmrBoots,
        csp: (window as typeof window & { __hmrCsp: string[] }).__hmrCsp,
      }));
      sample.afterCss = afterCss;
      assert.equal(afterCss.boots, 1, `${entry} CSS change does not reload the page`);
      assert.deepEqual(afterCss.csp, [], `${entry} has no CSP violations`);
      assert.deepEqual(failures, [], `${entry} has no browser runtime errors`);
      await page.close();
    }
  }, [() => browser?.close(), () => f.server.close()]);
  await writeFile(
    path.join(directory, 'hmr-report.json'),
    JSON.stringify({ status: 'passed', chromium, evidence }, null, 2),
  );
  console.log(
    `HMR passed for Electron, browser, and Node owner entry CSPs: ${path.join(directory, 'hmr-report.json')}`,
  );
} catch (failure) {
  try {
    await writeFile(
      path.join(directory, 'hmr-report.json'),
      JSON.stringify(
        {
          status: 'failed',
          chromium,
          evidence,
          failure: String(failure),
          errors:
            failure instanceof AggregateError ? failure.errors.map(String) : [String(failure)],
        },
        null,
        2,
      ),
    );
  } catch (reportFailure) {
    throw new AggregateError(
      [failure, reportFailure],
      'HMR check and failure report persistence failed',
      { cause: failure },
    );
  }
  throw failure;
}
