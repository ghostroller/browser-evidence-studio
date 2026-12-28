import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, vi, onTestFinished } from 'vitest';
import { createServer } from 'vite';
import { createHmrFixture } from '../../scripts/hmr-fixture';
vi.mock('vite', async (load) => ({
  ...(await load<typeof import('vite')>()),
  createServer: vi.fn(),
}));

test.each(['listen', 'address'])(
  'HMR fixture closes its server after %s startup fails',
  async (stage) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'bes-hmr-cleanup-'));
    onTestFinished(async () => {
      expect(path.dirname(root)).toBe(os.tmpdir());
      expect(path.basename(root)).toMatch(/^bes-hmr-cleanup-/);
      await rm(root, { recursive: true, force: true });
    });
    const failure = new Error('listen failed');
    const close = vi.fn(async () => {});
    vi.mocked(createServer).mockResolvedValue({
      listen:
        stage === 'listen'
          ? vi.fn(async () => {
              throw failure;
            })
          : vi.fn(async () => {}),
      close,
      httpServer: { address: () => null },
    } as unknown as Awaited<ReturnType<typeof createServer>>);
    await expect(createHmrFixture(root)).rejects.toThrow(
      stage === 'listen' ? failure : 'no TCP address',
    );
    expect(close).toHaveBeenCalledOnce();
  },
);
