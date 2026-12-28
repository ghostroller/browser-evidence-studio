import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ['test/unit/**/*.test.ts', 'test/fixtures/site/site.test.ts', 'test/renderer/**/*.test.tsx', 'examples/bes-eval/collect.test.mjs'],
    environment: 'node',
    setupFiles: ['test/renderer/react-synchronization-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
