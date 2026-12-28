import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'vitest';
import { build } from 'vite';
import { createHmrFixture } from '../../scripts/hmr-fixture';
import { reactWithExternalPreamble, REACT_PREAMBLE_PATH } from '../../scripts/vite-react';

async function fixture() {
  // Keep dependency lookup inside this checkout and caches away from developer Vite.
  await mkdir(path.resolve('output'), { recursive: true });
  const directory = await mkdtemp(path.resolve('output/hmr-unit-'));
  return { directory, ...await createHmrFixture(directory) };
}

test('React refresh uses a trusted external preamble for all UI entry CSPs', async t => {
  const f = await fixture();
  t.onTestFinished(async () => {
    await f.server.close();
    await rm(f.directory, { recursive: true, force: true });
  });
  for (const entry of ['index.html', 'browser.html', 'node-owner.html']) {
    const response = await fetch(`${f.url}/${entry}`);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /script-src 'self'/);
    assert.doesNotMatch(html, /script-src[^;]*unsafe-(?:inline|eval)/);
    assert.match(html, /src="\/@bes-react-refresh-preamble"/);
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
    assert(scripts.length >= 3);
    assert(scripts.every(script => /\bsrc=/.test(script[1]) && !script[2].trim()), 'UI HTML has no inline executable bootstrap');
  }
  const preamble = await (await fetch(f.url + REACT_PREAMBLE_PATH)).text();
  assert.match(preamble, /import .*plugin-react\/preamble/);
  const component = await (await fetch(f.url + '/probe.tsx')).text();
  assert.match(component, /import\.meta\.hot\.accept/);
  assert.match(component, /\$RefreshReg\$/);
  const css = await (await fetch(f.url + '/style.css')).text();
  assert.match(css, /import\.meta\.hot\.accept/);
});

test('production output keeps CSP and omits every development refresh bootstrap', async t => {
  const f = await fixture();
  t.onTestFinished(async () => {
    await f.server.close();
    await rm(f.directory, { recursive: true, force: true });
  });
  // Close the development server before building the same synthetic source.
  await f.server.close();
  const outDir = path.join(f.directory, 'production');
  await build({ configFile: false, root: f.sourceDirectory, base: './', plugins: reactWithExternalPreamble(), logLevel: 'silent',
    build: { outDir, rolldownOptions: { input: ['index.html', 'browser.html', 'node-owner.html'].map(entry => path.join(f.sourceDirectory, entry)) } },
  });
  for (const entry of ['index.html', 'browser.html', 'node-owner.html']) {
    const html = await readFile(path.join(outDir, entry), 'utf8');
    assert.match(html, /script-src 'self'/);
    assert.doesNotMatch(html, /@bes-react-refresh-preamble|@react-refresh|plugin-react\/preamble|@vite\/client/);
  }
});
