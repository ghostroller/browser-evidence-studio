import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { inflateRawSync } from 'node:zlib';
import { dialog } from 'electron';
import type { Studio } from '@/main/services/studio';

const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const checks = {
  records: 1,
  duplicates: 0,
  missing: 0,
  failures: 0,
  images: 1,
  missingImages: 0,
  noData: 0,
  nullData: 0,
  emptyText: 0,
};

// Read the two small ZIP32 worksheet entries independently of the production writer.
function checkWorkbook(file: Buffer, image: string) {
  const sheets = new Map<string, string>();
  let offset = 0;
  while (file.readUInt32LE(offset) === 0x04034b50) {
    const nameStart = offset + 30;
    const nameEnd = nameStart + file.readUInt16LE(offset + 26);
    const name = file.toString('utf8', nameStart, nameEnd);
    const start = nameEnd + file.readUInt16LE(offset + 28);
    const end = start + file.readUInt32LE(offset + 18);
    assert.equal(file.readUInt16LE(offset + 8), 8);
    sheets.set(
      name,
      inflateRawSync(file.subarray(start, end), { maxOutputLength: 65536 }).toString('utf8'),
    );
    offset = end;
  }
  assert.equal(file.readUInt32LE(offset), 0x02014b50);
  const records = sheets.get('xl/worksheets/sheet1.xml');
  const issues = sheets.get('xl/worksheets/sheet2.xml');
  assert(records && issues);
  assert.equal(records.match(/<row /g)?.length, 2);
  assert.equal(issues.match(/<row /g)?.length, 1);
  assert(issues.includes('异常类型'));
  assert(records.includes('字段 · year') && records.includes(image));
  assert.equal(records.match(/>2025<\/t>/g)?.length, 2);
}

function readRecord(file: string) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
    assert.equal(db.prepare('SELECT count(*) AS total FROM issues').get()?.total, 0);
    const rows = db
      .prepare(
        'SELECT task,version,input_hash,attempt,environment,ordinal,id,content,image,png FROM run CROSS JOIN records JOIN images ON image=sha256',
      )
      .all();
    assert.equal(rows.length, 1);
    const row = rows[0];
    assert.equal(typeof row.version, 'string');
    assert(row.png instanceof Uint8Array);
    const digest = hash(row.png);
    assert.equal(row.image, digest);
    assert.equal(row.id, '2025');
    assert.equal(row.ordinal, 0);
    assert.deepEqual(JSON.parse(String(row.content)), { year: 2025 });
    return {
      id: row.attempt,
      version: row.version,
      inputHash: row.input_hash,
      projectId: row.task,
      profileId: row.environment,
      image: digest,
    };
  } finally {
    db.close();
  }
}

/** Called only from the ordinary result dialog in the second synthetic daily process. */
export async function verifyDailyArchive(studio: Studio, click: (name: string) => Promise<void>) {
  assert.equal(process.env.BES_TEST, '1');
  assert.equal(process.env.BES_TEST_PHASE, 'product-daily-reopen');
  assert.equal(path.resolve(studio.root), path.resolve(process.env.BES_DATA ?? ''));
  const host = studio.window.window;
  const ui = host.webContents;
  const read = <T>(expression: string): Promise<T> =>
    ui.executeJavaScript(`(()=>{
    const root=document.querySelector('[role="dialog"] [aria-label="业务记录"]');
    const find=selector=>root?.querySelector(selector);
    return (${expression});
  })()`);
  async function waitFor(expression: string, label: string) {
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      if (await read<boolean>(expression)) return;
      const error = await read<string | undefined>(`find('[role="alert"]')?.innerText`);
      if (error) throw Error(label + ' ' + error);
      await delay(75);
    }
    throw Error(
      label + ' ' + (await read<string>(`root?.innerText.slice(-900)??'archive unavailable'`)),
    );
  }
  // Locate the visible select and use the same native pointer and key events as the journey.
  async function choose(label: string, value: string) {
    const selector = JSON.stringify('select[aria-label="' + label + '"]');
    await waitFor(
      `find(${selector})?.getClientRects().length && !find(${selector}).disabled`,
      label,
    );
    const point = await read<{ x: number; y: number; index: number; hit: boolean }>(`(()=>{
      const field=find(${selector});
      field.scrollIntoView({block:'center',inline:'nearest'});
      const box=field.getBoundingClientRect(),x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
      return {x,y,index:[...field.options].findIndex(o=>o.value===${JSON.stringify(value)}),hit:document.elementFromPoint(x,y)===field};
    })()`);
    assert(point.hit && point.index >= 0, label + ' ' + value);
    const { x, y, index } = point;
    host.focus();
    ui.focus();
    ui.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, x, y });
    ui.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, x, y });
    await waitFor(`document.activeElement===find(${selector})`, 'focus ' + label);
    for (const keyCode of ['HOME', ...Array<string>(index).fill('DOWN'), 'ENTER']) {
      ui.sendInputEvent({ type: 'keyDown', keyCode });
      ui.sendInputEvent({ type: 'keyUp', keyCode });
    }
    await waitFor(`find(${selector})?.value===${JSON.stringify(value)}`, label + ' ' + value);
  }

  const table = `find('table[aria-label="业务数据"]')`;
  await waitFor(`${table}?.getClientRects().length`, 'loaded business table');
  const capture = await read<{
    projectId: string;
    profileId: string;
    runId: string;
    file: string;
  }>(`({
    projectId:document.querySelector('select[aria-label="项目"]').value,
    profileId:document.querySelector('select[aria-label="登录环境"]').value,
    runId:document.querySelector('[role="dialog"] [aria-label="本次结果摘要"] small span').textContent.trim(),
    file:document.querySelector('[aria-label="日常运行"] details[open] code').textContent.trim()
  })`);
  assert(capture.projectId && capture.profileId && capture.runId);
  const id = path.basename(capture.file, '.sqlite');
  assert.match(id, /^[a-zA-Z0-9_-]{1,128}$/);
  const file = path.join('daily-results', hash(capture.projectId), id + '.sqlite');
  assert.equal(path.normalize(capture.file), file);
  const source = readRecord(path.join(studio.root, file));
  assert.equal(source.id, id);
  assert.equal(source.projectId, capture.projectId);
  assert.equal(source.profileId, capture.profileId);
  assert.equal(source.inputHash, hash('{"year":2025}'));
  const { image, ...identity } = source;
  assert.deepEqual(
    await read<string[]>(`[...${table}.querySelectorAll('thead th')].map(e=>e.innerText.trim())`),
    ['序号', '编号', '数据集', '截图', '异常', 'year'],
  );
  assert.deepEqual(
    await read<string[]>(`[...${table}.querySelectorAll('tbody td')].map(e=>e.innerText.trim())`),
    ['1 · 详情', '2025', '记录', '有截图', '—', '2025'],
  );
  const checkText = () =>
    read<string>(`find('[aria-label="本次归档轻量检查"]').innerText.replace(/\\s+/g,' ').trim()`);
  const initial = await checkText();
  assert(initial.includes('整次运行 1 条'));
  assert(initial.includes('重复 0 · 漏项 0 · 异常 0 · 截图关联 1'));
  assert(initial.includes('整条数据缺失 0 · 空值 (null) 0 · 空字符串 0'));

  await choose('记录筛选', '有截图');
  await waitFor(`${table}?.rows.length===2`, 'record with screenshot');
  await click('查看第 1 条详情');
  await waitFor(`find('.archive-selection')?.innerText.includes('2025')`, 'record detail');
  assert.equal(await read<string>(`find('.archive-selection dt').innerText`), 'year');
  assert.equal(await read<string>(`find('.archive-selection dd').innerText`), '2025');
  await click('查看截图');
  await waitFor(
    `find('.archive-selection img')?.complete && find('.archive-selection img').naturalWidth>0`,
    'decoded screenshot',
  );
  const src = await read<string>(`find('img[alt="第 1 条记录的截图"]').src`);
  assert(src.startsWith('data:image/png;base64,'));
  assert.equal(hash(Buffer.from(src.split(',')[1], 'base64')), image);
  await click('返回表格');
  await waitFor(
    `${table}?.rows.length===2 && find('select[aria-label="记录筛选"]').value==='有截图'`,
    'restored filter',
  );
  await choose('记录筛选', '无截图');
  await waitFor(
    `root?.innerText.includes('当前范围内没有记录') && !${table}`,
    'empty filtered result',
  );
  assert.equal(await checkText(), initial, 'Checks still cover the full archive');

  // Only the native folder dialog is substituted. All exports run through React and the archive worker.
  const target = await mkdtemp(path.join(studio.root, 'daily-export-'));
  const original = dialog.showOpenDialog;
  let prompts = 0;
  const exported: string[] = [];
  const files = async (directory: string, name: string): Promise<unknown> =>
    JSON.parse(await readFile(path.join(directory, name), 'utf8'));
  try {
    dialog.showOpenDialog = async (...args: unknown[]) => {
      assert.equal(args[0], host);
      assert.deepEqual(args[1], {
        title: '选择本次归档的导出位置',
        properties: ['openDirectory', 'createDirectory'],
      });
      const canceled = ++prompts === 1;
      return { canceled, filePaths: canceled ? [] : [target] };
    };
    await click('导出本次全部');
    await waitFor(`root?.innerText.includes('已取消导出')`, 'cancel export');
    assert.deepEqual(await readdir(target), []);
    for (const format of ['xlsx', 'csv', 'json', 'sqlite', 'images']) {
      if (format !== 'xlsx') await choose('导出格式', format);
      await click('导出本次全部');
      const prefix = 'BES-' + id.slice(0, 12) + '-' + format + '-';
      await waitFor(
        `root?.innerText.includes(${JSON.stringify('已导出至 ' + path.join(target, prefix))})`,
        'export ' + format,
      );
      const names = (await readdir(target)).filter((name) => name.startsWith(prefix));
      assert.equal(names.length, 1);
      const dir = path.join(target, names[0]);
      const manifest = await files(dir, 'manifest.json');
      assert(
        manifest &&
          typeof manifest === 'object' &&
          'created' in manifest &&
          typeof manifest.created === 'string',
      );
      assert(Number.isFinite(Date.parse(manifest.created)));
      assert.deepEqual(manifest, {
        kind: 'bes.archive-export.v1',
        format,
        ...identity,
        runId: capture.runId,
        status: 'completed',
        checks,
        created: manifest.created,
      });
      switch (format) {
        case 'xlsx':
          checkWorkbook(await readFile(path.join(dir, 'records.xlsx')), image);
          break;
        case 'csv': {
          const csv = await readFile(path.join(dir, 'records.csv'), 'utf8');
          assert(csv.startsWith('\ufeff') && csv.includes('"字段 · year"'));
          assert.deepEqual(csv.split('\r\n').slice(1), [
            '"1","2025","记录","否","","' + image + '","有数据","2025"',
            '',
          ]);
          assert.equal(
            await readFile(path.join(dir, 'issues.csv'), 'utf8'),
            '\ufeff"异常类型","编号","序号","原因"\r\n',
          );
          break;
        }
        case 'json':
          assert.deepEqual(await files(dir, 'records.json'), [
            {
              ordinal: 0,
              id: '2025',
              dataset: '',
              data: { year: 2025 },
              error: null,
              duplicate: false,
              image,
            },
          ]);
          assert.deepEqual(await files(dir, 'issues.json'), []);
          break;
        case 'sqlite':
          assert.deepEqual(readRecord(path.join(dir, 'records.sqlite')), source);
          break;
        case 'images':
          assert.deepEqual(await files(dir, 'images.json'), [
            { ordinal: 0, id: '2025', image, file: image + '.png' },
          ]);
          assert.equal(hash(await readFile(path.join(dir, image + '.png'))), image);
          break;
      }
      exported.push(format);
    }
    assert.equal(prompts, 6);
    assert.equal((await readdir(target)).length, 5);
  } finally {
    dialog.showOpenDialog = original;
  }
  await click('重置');
  await waitFor(
    `${table}?.rows.length===2 && find('select[aria-label="记录筛选"]').value==='全部记录'`,
    'unfiltered table restored',
  );
  return {
    id,
    runId: capture.runId,
    checks,
    image,
    exported,
    target,
    folderDialog: 'synthetic directory, first choice cancelled',
  };
}
