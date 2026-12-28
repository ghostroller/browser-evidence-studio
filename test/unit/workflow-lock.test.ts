import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { fingerprintWorkflow } from '@/runner/fingerprint';

const pnpm = "lockfileVersion: '9.0'\r\nimporters:\r\n  .: {}\r\n";
const npm = '{"lockfileVersion":3}\n';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');

async function fixture() {
  const parent = await mkdtemp(path.join(tmpdir(), 'bes-workflow-lock-'));
  onTestFinished(() => rm(parent, { recursive: true, force: true }));
  const root = path.join(parent, 'workflow');
  await mkdir(root);
  return { root, runtime: path.join(parent, 'pnpm-lock.yaml') };
}

test.each([
  ['pnpm-lock.yaml', pnpm],
  ['package-lock.json', npm],
])('a standalone workflow fingerprints the original bytes of %s', async (name, contents) => {
  const { root } = await fixture();
  await writeFile(path.join(root, name), contents);
  const dependencyLockSha256 = hash(contents);
  const files = [{ path: name, sha256: dependencyLockSha256, bytes: Buffer.byteLength(contents) }];
  expect(await fingerprintWorkflow(root)).toEqual({
    sha256: hash(JSON.stringify({ files, dependencyLockSha256 })),
    files,
    dependencyLockSha256,
  });
});

test('nested lockfiles count as source files only', async () => {
  const { root } = await fixture();
  await mkdir(path.join(root, 'module'));
  await writeFile(path.join(root, 'module', 'pnpm-lock.yaml'), pnpm);
  const result = await fingerprintWorkflow(root);
  expect(result.dependencyLockSha256).toBeNull();
  expect(result.files.map((file) => file.path)).toEqual(['module/pnpm-lock.yaml']);
});

test('the Studio runtime lock is required separately from a legacy workflow lock', async () => {
  const { root, runtime } = await fixture();
  await writeFile(path.join(root, 'package-lock.json'), npm);
  await expect(fingerprintWorkflow(root, runtime)).rejects.toMatchObject({ code: 'ENOENT' });
  await writeFile(runtime, 'corrupt');
  await expect(fingerprintWorkflow(root, runtime)).rejects.toThrow('Invalid pnpm-lock.yaml');
  await writeFile(runtime, pnpm);
  const before = await fingerprintWorkflow(root, runtime);
  expect(before.dependencyLockSha256).toBe(hash(pnpm));
  expect(before.files[0].sha256).toBe(hash(npm));
  await writeFile(runtime, pnpm + '# changed\n');
  expect((await fingerprintWorkflow(root, runtime)).sha256).not.toBe(before.sha256);
});

test('ambiguous, non-file and damaged workflow locks cannot appear unlocked', async () => {
  const { root } = await fixture();
  const lock = path.join(root, 'pnpm-lock.yaml');
  await mkdir(lock);
  await expect(fingerprintWorkflow(root)).rejects.toThrow('regular file');
  await rm(lock, { recursive: true });
  await writeFile(lock, '');
  await expect(fingerprintWorkflow(root)).rejects.toThrow('Invalid pnpm-lock.yaml');
  await writeFile(lock, pnpm);
  await writeFile(path.join(root, 'package-lock.json'), npm);
  await expect(fingerprintWorkflow(root)).rejects.toThrow(
    'both pnpm-lock.yaml and package-lock.json',
  );
});

test('a malformed legacy lock cannot be accepted as a valid dependency fingerprint', async () => {
  const { root } = await fixture();
  const lock = path.join(root, 'package-lock.json');
  await writeFile(lock, '{');
  await expect(fingerprintWorkflow(root)).rejects.toThrow(SyntaxError);
  await writeFile(lock, '{}');
  await expect(fingerprintWorkflow(root)).rejects.toThrow('Invalid package-lock.json');
});
