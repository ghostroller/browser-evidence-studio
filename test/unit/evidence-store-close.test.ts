import { promises as fs } from 'node:fs';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { EvidenceStore } from '@/evidence/store';
import { EvidenceReader } from '@/evidence/reader';

afterEach(() => vi.restoreAllMocks());
async function fixture() {
  const parent = path.resolve('output/storage-review/evidence');
  await fs.mkdir(parent, { recursive: true });
  const runDir = await fs.mkdtemp(path.join(parent, 'case-'));
  const store = await EvidenceStore.create(runDir, {
    id: 'synthetic-run',
    projectId: 'synthetic-project',
    kind: 'demonstrate',
    mode: 'synthetic',
    objective: 'Storage close failure regression',
  });
  return { runDir, store, marker: path.join(runDir, 'writer.lock') };
}
async function reopen(runDir: string) {
  const store = await EvidenceStore.open(runDir);
  await store.close();
}
async function removePreservedTestMarker(marker: string, original: string) {
  // The injected unlink failure left this exact synthetic owner's marker after
  // releasing its kernel guard. Remove only these verified bytes for reopening.
  expect(await fs.readFile(marker, 'utf8')).toBe(original);
  await fs.unlink(marker);
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test('normal close keeps confirmed originals readable and releases the actual writer', async () => {
  const { runDir, store, marker } = await fixture();
  await store.appendEvent({ type: 'synthetic-confirmed', source: 'test' });
  const source = path.join(runDir, 'journal', 'events-000001.jsonl'),
    original = await fs.readFile(source);
  await store.close();
  await expect(fs.stat(marker)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await fs.readFile(source)).toEqual(original);
  expect((await new EvidenceReader(runDir).events({ limit: 10 })).items).toContainEqual(
    expect.objectContaining({ type: 'synthetic-confirmed' }),
  );
  await reopen(runDir);
});

test('a real index publication failure is retained while close still releases the actual writer', async () => {
  const { runDir, store, marker } = await fixture();
  const failure = Object.assign(new Error('Synthetic index rename denied'), { code: 'EACCES' });
  const rename = fs.rename.bind(fs);
  const denied = vi.spyOn(fs, 'rename').mockImplementation(async (source, target) => {
    if (String(target) === path.join(runDir, 'index', 'state.json')) throw failure;
    await rename(source, target);
  });
  await expect(store.close()).rejects.toBe(failure);
  await expect(fs.stat(marker)).rejects.toMatchObject({ code: 'ENOENT' });
  denied.mockRestore();
  await reopen(runDir);
});

test('a sole writer marker unlink failure retains its identity and preserves the marker', async () => {
  const { runDir, store, marker } = await fixture(),
    original = await fs.readFile(marker, 'utf8');
  const failure = Object.assign(new Error('Synthetic marker unlink denied'), { code: 'EACCES' });
  const unlink = fs.unlink.bind(fs);
  const denied = vi.spyOn(fs, 'unlink').mockImplementation(async (file) => {
    if (String(file) === marker) throw failure;
    await unlink(file);
  });
  await expect(store.close()).rejects.toBe(failure);
  denied.mockRestore();
  await removePreservedTestMarker(marker, original);
  await reopen(runDir);
});

test('capture I/O failure remains the first error when actual writer marker release fails too', async () => {
  const { runDir, store, marker } = await fixture(),
    markerOriginal = await fs.readFile(marker, 'utf8');
  const primary = Object.assign(new Error('Synthetic capture index I/O failure'), { code: 'EIO' });
  const secondary = Object.assign(new Error('Synthetic writer marker unlink denied'), {
    code: 'EACCES',
  });
  const rename = fs.rename.bind(fs),
    unlink = fs.unlink.bind(fs);
  const publication = vi.spyOn(fs, 'rename').mockImplementation(async (source, target) => {
    if (String(target) === path.join(runDir, 'index', 'state.json')) throw primary;
    await rename(source, target);
  });
  await expect(store.appendEvent({ type: 'synthetic-retained', source: 'test' })).rejects.toBe(
    primary,
  );
  publication.mockRestore();
  const source = path.join(runDir, 'journal', 'events-000001.jsonl'),
    original = await fs.readFile(source);
  const release = vi.spyOn(fs, 'unlink').mockImplementation(async (file) => {
    if (String(file) === marker) throw secondary;
    await unlink(file);
  });
  let observed: unknown;
  try {
    await store.close();
  } catch (error) {
    observed = error;
  }
  expect(observed).toBeInstanceOf(AggregateError);
  expect(observed).toMatchObject({ errors: [primary, secondary], cause: primary });
  expect(await fs.readFile(source)).toEqual(original);
  release.mockRestore();
  await removePreservedTestMarker(marker, markerOriginal);
  await reopen(runDir);
});

test('concurrent and synchronous reentrant closes join the barrier until the writer releases', async () => {
  const { runDir, store, marker } = await fixture(),
    gate = deferred(),
    original = await fs.readFile(marker, 'utf8');
  const flush = store.flush.bind(store);
  let nested: Promise<void> | undefined;
  store.flush = () => {
    nested = store.close();
    return gate.promise.then(flush);
  };
  const first = store.close(),
    second = store.close();
  try {
    expect(nested).toBe(first);
    expect(second).toBe(first);
    expect(await fs.readFile(marker, 'utf8')).toBe(original);
    let acknowledged = false;
    void second.then(() => {
      acknowledged = true;
    });
    await Promise.resolve();
    expect(acknowledged).toBe(false);
  } finally {
    gate.resolve();
    await first;
  }
  await expect(fs.stat(marker)).rejects.toMatchObject({ code: 'ENOENT' });
  await reopen(runDir);
});

test('even an undefined flush rejection remains a rejected close while the writer releases', async () => {
  const { runDir, store, marker } = await fixture();
  store.flush = async () => {
    throw undefined;
  };
  const closing = store.close();
  await expect(closing).rejects.toBeUndefined();
  expect(store.close()).toBe(closing);
  await expect(fs.stat(marker)).rejects.toMatchObject({ code: 'ENOENT' });
  await reopen(runDir);
});
