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
) {
  ensure(typeof runId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(runId), 'Invalid run');
  const manifest = JSON.parse(
    await readFile(await safeFile(root, 'runs/' + runId + '/manifest.json'), 'utf8'),
  );
  ensure(manifest.id === runId && manifest.kind === 'demonstrate', '需要示范录制');
  let dir = root;
  for (const part of ['narration', runId]) {
    dir = path.join(dir, part);
    await mkdir(dir).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'EEXIST') throw e;
    });
    const info = await lstat(dir);
    ensure(info.isDirectory() && !info.isSymbolicLink(), 'Invalid voice directory');
  }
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
    await writeFile(original, new Uint8Array(clip.audio), { flag: 'wx' });
    const { BES_FFMPEG: ffmpeg, BES_WHISPER_CLI: whisper, BES_WHISPER_MODEL: model } = process.env;
    if (!ffmpeg || !whisper || !model || ![ffmpeg, whisper, model].every((v) => path.isAbsolute(v)))
      throw Error(
        '原音已保留，离线转写未配置。请设置 BES_FFMPEG、BES_WHISPER_CLI 和 BES_WHISPER_MODEL。',
      );
    const wav = path.join(folder, 'speech.wav');
    const options = { windowsHide: true, timeout: 600000, maxBuffer: 1024 * 1024 };
    try {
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
    } catch {
      throw Error('原音已保留，本机解码或转写失败。');
    }
  }
  const lines: SpokenLine[] = [];
  let unavailable = 0;
  for (const item of await readdir(dir, { withFileTypes: true })) {
    if (!item.isDirectory() || !/^\d{13}-[a-f0-9-]{36}$/.test(item.name)) continue;
    try {
      const file = await safeFile(dir, item.name + '/speech.json');
      ensure((await stat(file)).size <= 4 * 1024 * 1024, '转写过大');
      lines.push(
        ...decodeSpeech(JSON.parse(await readFile(file, 'utf8')), Number(item.name.slice(0, 13))),
      );
    } catch {
      unavailable++;
    }
  }
  return { lines: lines.sort((a, b) => a.start - b.start), unavailable };
}
