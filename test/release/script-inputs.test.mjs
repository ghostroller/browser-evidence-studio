import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const runtime = new URL('../../.vite/node/bes-runtime.mjs', import.meta.url);
test('same daily script archives independent runs with matching input and PNG', async (t) => {
  await mkdir(path.resolve('output'), { recursive: true });
  const cwd = await mkdtemp(path.resolve('output/daily-cli-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(path.join(cwd, 'bes-runtime.mjs'), await readFile(runtime));
  await writeFile(
    path.join(cwd, 'collect.mjs'),
    await readFile(new URL('../fixtures/daily-collect.txt', import.meta.url)),
  );
  const attempts = new Set();
  for (const year of [2024, 2025]) {
    const p = spawnSync(process.execPath, ['collect.mjs', '--year', String(year)], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, PUPPETEER_EXECUTABLE_PATH: chrome },
      timeout: 30000,
    });
    assert.equal(p.status, 0, p.stderr);
    const summary = JSON.parse(p.stdout);
    const report = JSON.parse(
      await readFile(path.join(cwd, summary.attempt + '.bes-report'), 'utf8'),
    );
    assert.equal(report.inputSha256, summary.inputHash);
    assert.equal(
      summary.inputHash,
      createHash('sha256').update(JSON.stringify({ year })).digest('hex'),
    );
    assert.deepEqual(report.archive, summary);
    const db = new DatabaseSync(path.join(cwd, 'daily-results', summary.file), { readOnly: true });
    try {
      const row = db
        .prepare('SELECT content,length(png) bytes FROM records JOIN images ON image=sha256')
        .get();
      assert.ok(row && Number(row.bytes) > 8);
      assert.equal(JSON.parse(String(row.content)).year, year);
      attempts.add(summary.attempt);
    } finally {
      db.close();
    }
  }
  assert.equal(attempts.size, 2);
});
const chrome =
  process.env.PUPPETEER_EXECUTABLE_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
test('standalone JS and MJS, year filtering, diagnostics and fingerprints', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'bes-years-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const entry = `// ==BES==
// @version 1
// @name 合成年份
// @param year {"type":"integer","required":true,"enum":[2024,2025]}
// ==/BES==
export async function collect(page,{year}){
 if(process.env.SYNTHETIC_CANCEL)process.emit('SIGINT')
 await page.setContent('<select><option>2024</option><option>2025</option></select><p>2024-A</p><p>2025-B</p><p>2025-B</p><p>2025-C</p>')
 await page.select('select',String(year))
 return page.evaluate(()=>[...new Set([...document.querySelectorAll('p')].map(p=>p.textContent).filter(id=>id.startsWith(document.querySelector('select').value)))])
}
if(import.meta.main)await (await import('${runtime.href}')).runStandalone(import.meta.url,collect)`;
  for (const name of ['collect.mjs', 'collect.js']) await writeFile(path.join(cwd, name), entry);
  await writeFile(path.join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(path.join(cwd, 'year.json'), '{"year":2025}');
  const run = (args, code, bin = 'missing-browser', cancel = false) => {
    const p = spawnSync(process.execPath, args, {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, PUPPETEER_EXECUTABLE_PATH: bin, SYNTHETIC_CANCEL: cancel ? '1' : '' },
      timeout: 25000,
    });
    assert.equal(p.status, code, p.stderr);
    return p.stdout;
  };
  assert.equal(run(['--input-type=module', '-e', "import './collect.mjs'"], 0), '');
  assert.match(run(['collect.js', '--help'], 0), /--year <integer>/);
  for (const args of [
    [],
    ['--year'],
    ['--year', '2023'],
    ['--year', '02024'],
    ['--year', '2024', '--year', '2025'],
    ['--input', 'year.json', '--year', '2024'],
    ['--unknown', '1'],
  ])
    assert.equal(run(['collect.mjs', ...args], 2), '');
  run(['collect.mjs', '--year', '2025'], 1);
  assert.ok(existsSync(chrome), 'Set PUPPETEER_EXECUTABLE_PATH');
  for (const [name, ...args] of [
    ['collect.mjs', '--year', '2024'],
    ['collect.mjs', '--year', '2025'],
    ['collect.mjs', '--input', 'year.json'],
    ['collect.js', '--year', '2025'],
  ]) {
    assert.deepEqual(
      JSON.parse(run([name, ...args], 0, chrome)),
      args.includes('2024') ? ['2024-A'] : ['2025-B', '2025-C'],
    );
  }
  run(['collect.mjs', '--year', '2025'], 1, chrome, true);
  const reports = await Promise.all(
    (await readdir(cwd))
      .filter((f) => f.endsWith('.bes-report'))
      .map(async (f) => JSON.parse(await readFile(path.join(cwd, f), 'utf8'))),
  );
  assert.equal(reports.length, 13);
  assert.equal(reports.filter((r) => r.status === 'cancelled' && !r.closeFailed).length, 1);
  assert.equal(reports.filter((r) => !r.input && r.stage === 'parameters').length, 7);
  const matches = reports.filter((r) => r.status === 'completed' && r.input.year === 2025);
  assert.equal(matches.length, 3);
  assert.equal(new Set(matches.map((r) => r.inputSha256)).size, 1);
});
