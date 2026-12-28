import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, stat, lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { safeFile } from '@/evidence/files';
import { ensure } from '@/shared/errors';

const execute = promisify(execFile);
export interface SpokenLine {
  start: number;
  end: number;
  text: string;
}

export function decodeSpeech(value: unknown, at: number): SpokenLine[] {
  if (
    !value ||
    typeof value !== 'object' ||
    !('transcription' in value) ||
    !Array.isArray(value.transcription)
  )
    throw Error('转写文件格式不受支持');
  return value.transcription.map((line: unknown) => {
    if (
      !line ||
      typeof line !== 'object' ||
      !('text' in line) ||
      typeof line.text !== 'string' ||
      !('offsets' in line)
    )
      throw Error('转写片段损坏');
    const o = line.offsets;
    if (
      !o ||
      typeof o !== 'object' ||
      !('from' in o) ||
      !('to' in o) ||
      typeof o.from !== 'number' ||
      typeof o.to !== 'number' ||
      !Number.isSafeInteger(o.from) ||
      !Number.isSafeInteger(o.to) ||
      o.from < 0 ||
      o.to < o.from
    )
      throw Error('转写时间损坏');
    return { start: at + o.from, end: at + o.to, text: line.text.trim() };
  });
}

export async function narration(
  root: string,
  runId: string,
  clip?: { at: number; audio: ArrayBuffer },
  retry = false,
) {
  ensure(typeof runId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(runId), 'Invalid run');
  const manifest = JSON.parse(
    await readFile(await safeFile(root, 'runs/' + runId + '/manifest.json'), 'utf8'),
  );
  ensure(manifest.id === runId && manifest.kind === 'demonstrate', '需要示范录制');
  let dir = root;
  for (const part of ['narration', runId]) {
    dir = path.join(dir, part);
    if (
      !clip &&
      !retry &&
      !(await lstat(dir).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'ENOENT') throw e;
        return null;
      }))
    )
      return { lines: [], unavailable: 0, total: 0, missing: (await speechTools()).missing };
    if (clip || retry)
      await mkdir(dir).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'EEXIST') throw e;
      });
    const info = await lstat(dir);
    ensure(info.isDirectory() && !info.isSymbolicLink(), 'Invalid voice directory');
  }
  let saved: string | undefined;
  if (clip) {
    ensure(
      Number.isSafeInteger(clip.at) &&
        clip.at >= Date.parse(manifest.createdAt) &&
        clip.at <= Date.now() &&
        clip.audio instanceof ArrayBuffer &&
        clip.audio.byteLength > 0 &&
        clip.audio.byteLength <= 64 * 1024 * 1024,
      '录音为空、时间无效或超过 64 MiB',
    );
    const folder = path.join(dir, String(clip.at) + '-' + randomUUID());
    await mkdir(folder);
    const original = path.join(folder, 'original.webm');
    await writeFile(original, new Uint8Array(clip.audio), { flag: 'wx', flush: true });

    saved = path.basename(folder);
  }
  const lines: SpokenLine[] = [];
  let unavailable = 0,
    total = 0;
  const { missing, ffmpeg, whisper, model } = await speechTools();
  for (const item of await readdir(dir, { withFileTypes: true })) {
    if (!item.isDirectory() || !/^\d{13}-[a-f0-9-]{36}$/.test(item.name)) continue;
    total++;
    const base = path.join(dir, item.name);
    const read = async (relative: string) => {
      const file = await safeFile(dir, item.name + '/' + relative);
      ensure((await stat(file)).size <= 4 * 1024 * 1024, '转写过大');
      return decodeSpeech(JSON.parse(await readFile(file, 'utf8')), Number(item.name.slice(0, 13)));
    };
    try {
      const attempts = (await readdir(base, { withFileTypes: true })).filter(
        (a) => a.isDirectory() && /^attempt-[a-f0-9-]{36}$/.test(a.name),
      );
      let found: SpokenLine[] | undefined;
      for (const relative of ['speech.json', ...attempts.map((a) => a.name + '/complete.json')]) {
        try {
          found = await read(relative);
          break;
        } catch {
          continue;
        }
      }
      if (found) {
        lines.push(...found);
        continue;
      }
      if ((!retry && saved !== item.name) || missing.length || processing.has(base)) {
        unavailable++;
        continue;
      }
      processing.add(base);
      try {
        const original = await safeFile(dir, item.name + '/original.webm');
        const name = 'attempt-' + randomUUID();
        const folder = path.join(base, name);
        await mkdir(folder);
        const wav = path.join(folder, 'speech.wav');
        const options = { windowsHide: true, timeout: 600000, maxBuffer: 1024 * 1024 };

        await execute(
          ffmpeg,
          [
            '-nostdin',
            '-v',
            'error',
            '-protocol_whitelist',
            'file',
            '-f',
            'webm',
            '-i',
            original,
            '-ar',
            '16000',
            '-ac',
            '1',
            '-c:a',
            'pcm_s16le',
            wav,
          ],
          options,
        );
        await execute(
          whisper,
          ['-m', model, '-f', wav, '-l', 'auto', '-oj', '-of', path.join(folder, 'speech')],
          options,
        );

        const decoded = await read(name + '/speech.json');
        await writeFile(
          path.join(folder, 'complete.json'),
          await readFile(await safeFile(dir, item.name + '/' + name + '/speech.json')),
          { flag: 'wx', flush: true },
        );
        lines.push(...decoded);
      } finally {
        processing.delete(base);
      }
    } catch {
      unavailable++;
    }
  }
  return { lines: lines.sort((a, b) => a.start - b.start), unavailable, total, missing };
}
const processing = new Set<string>();
export async function speechTools() {
  const {
    BES_FFMPEG: ffmpeg = '',
    BES_WHISPER_CLI: whisper = '',
    BES_WHISPER_MODEL: model = '',
  } = process.env;
  const missing: string[] = [];
  for (const [key, value] of Object.entries({
    BES_FFMPEG: ffmpeg,
    BES_WHISPER_CLI: whisper,
    BES_WHISPER_MODEL: model,
  })) {
    if (
      !path.isAbsolute(value) ||
      !(await stat(value).then(
        (info) => info.isFile() && info.size > 0,
        () => false,
      ))
    )
      missing.push(key);
  }
  return { missing, ffmpeg, whisper, model };
}
