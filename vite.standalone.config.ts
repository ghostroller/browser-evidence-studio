import { protectedBuildPlugin } from './scripts/toolchain-state.mjs';
import { builtinModules } from 'node:module';
import { defineConfig, type UserConfig } from 'vite';

/** A single copyable Node ESM helper. */
export default defineConfig(async ({ command }): Promise<UserConfig> => ({
  plugins: [await protectedBuildPlugin(import.meta.dirname, command)].filter(Boolean),
  resolve: { tsconfigPaths: true },
  build: {
    target: 'node24',
    outDir: '.vite/node',
    emptyOutDir: false,
    sourcemap: false,
    minify: false,
    lib: { entry: 'src/runner/standalone.ts', formats: ['es'], fileName: () => 'bes-runtime.mjs' },
    rolldownOptions: {
      external: [...builtinModules, ...builtinModules.map((name) => 'node:' + name)],
    },
  },
}));
