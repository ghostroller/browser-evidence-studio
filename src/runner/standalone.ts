import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { Browser, Page } from 'puppeteer-core';
import { parseHeader, resolveInputs, type Header } from './script-inputs';
import { inputObject } from '../shared/input-json';
import { archiveResult, isDailyResult } from './result-archive';

async function argumentsFor(header: Header, args: string[]) {
  if (args[0] === '--input') {
    if (args.length !== 2 || !args[1] || args[1].startsWith('--'))
      throw Error('--input 需要单独指定文件');
    return resolveInputs(header, inputObject(await readFile(args[1], 'utf8')), 'file');
  }
  const data: Record<string, unknown> = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i].slice(2),
      v = args[i + 1];
    if (
      !args[i].startsWith('--') ||
      !Object.hasOwn(header.schema.properties, key) ||
      Object.hasOwn(data, key) ||
      v === undefined ||
      v.startsWith('--')
    )
      throw Error('未知、重复或缺值参数 ' + args[i]);
    const type = header.schema.properties[key].type;
    if (type === 'string') data[key] = v;
    else if (type === 'boolean' && /^(true|false)$/.test(v)) data[key] = v === 'true';
    else if (
      (type === 'integer' || type === 'number') &&
      /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(v)
    )
      data[key] = Number(v);
    else throw Error(key + ' 需要 ' + type);
  }
  return resolveInputs(header, data, 'argv');
}
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export async function runStandalone(
  url: string,
  collect: (page: Page, input: Record<string, unknown>) => Promise<unknown>,
  args = process.argv.slice(2),
) {
  const file = fileURLToPath(url),
    id = randomUUID();
  const report: Record<string, unknown> = {
    id,
    entry: path.basename(file),
    node: process.version,
    status: 'failed',
    stage: 'parameters',
  };
  let browser: Browser | undefined,
    page: Page | undefined,
    closing: Promise<void> | undefined,
    cancelled = false;
  const close = () =>
    (closing ??= (async () => {
      const errors: unknown[] = [];
      try {
        await page?.close();
      } catch (e) {
        errors.push(e);
      }
      try {
        await browser?.close();
      } catch (e) {
        errors.push(e);
      }
      if (errors.length) throw new AggregateError(errors, '资源关闭失败');
    })());
  const stop = () => {
    cancelled = true;
    if (browser) void close().catch(() => undefined);
  };
  let code = 2,
    result: string | undefined;
  try {
    const bytes = await readFile(file);
    report.entrySha256 = digest(bytes);
    report.runtimeSha256 = digest(await readFile(new URL(import.meta.url)));
    for (const name of ['pnpm-lock.yaml', 'package-lock.json']) {
      try {
        report.dependencyLockSha256 = digest(await readFile(path.join(path.dirname(file), name)));
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    }
    const header = parseHeader(
      new TextDecoder('utf8', { fatal: true }).decode(bytes),
      path.basename(file),
    );
    if (!header) throw Error('缺少 BES 头部');
    report.protocol = header.version;
    if (args.length === 1 && args[0] === '--help') {
      console.log(
        header.name ?? report.entry,
        '\nnode ' + report.entry + ' [--input FILE | options]',
      );
      for (const [key, f] of Object.entries(header.schema.properties))
        console.log(
          '--' + key,
          '<' + f.type + '>',
          f.title ?? key,
          header.schema.required.includes(key) ? '必填' : '可选',
          f.enum?.join(' | ') ?? '',
          f.description ?? '',
          f.default === undefined ? '' : '默认 ' + JSON.stringify(f.default),
          f.minimum === undefined ? '' : '≥' + f.minimum,
          f.maximum === undefined ? '' : '≤' + f.maximum,
        );
      return;
    }
    const resolved = await argumentsFor(header, args);
    Object.assign(report, structuredClone(resolved), { stage: 'execution' });
    code = 1;
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
    const moduleName = executablePath ? 'puppeteer-core' : 'puppeteer';
    const puppeteer: typeof import('puppeteer-core') = await import(
      /* @vite-ignore */ import.meta.resolve(moduleName)
    );
    if (cancelled) throw Error('取消');
    browser = await puppeteer.launch({ executablePath, handleSIGINT: false, handleSIGTERM: false });
    if (cancelled) throw Error('取消');
    page = await browser.newPage();
    if (cancelled) throw Error('取消');
    const returned = await collect(page, resolved.input);
    if (cancelled) throw Error('取消');
    if (isDailyResult(returned)) {
      const archive = archiveResult(
        {
          root: path.resolve('daily-results'),
          task: digest(Buffer.from(path.resolve(file))),
          version: digest(bytes),
          attempt: id,
          environment: 'standalone',
          inputHash: resolved.inputSha256,
        },
        returned,
      );
      report.archive = archive;
      result = JSON.stringify(archive);
    } else result = JSON.stringify(returned);
    if (result === undefined) throw Error('缺少 JSON 结果');
    code = 0;
  } catch (e) {
    report.reason = code === 2 ? String(e) : '采集执行失败';
    console.error(report.reason);
  } finally {
    try {
      await close();
    } catch {
      report.closeFailed = true;
      code = 1;
    }
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
  if (cancelled) code = 1;
  report.status = cancelled ? 'cancelled' : code ? 'failed' : 'completed';
  report.gaps = [...(!report.dependencyLockSha256 ? ['缺少依赖锁'] : []), '业务完整性及来源未核验'];
  await writeFile(id + '.bes-report', JSON.stringify(report, null, 2), { flag: 'wx', mode: 0o600 });
  process.exitCode = code;
  if (!code) console.log(result);
}
