import { defineConfig, type UserConfig } from 'vite';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { reactWithExternalPreamble } from './scripts/vite-react';
import { protectedBuildPlugin } from './scripts/toolchain-state.mjs';
export default defineConfig(async ({ command }): Promise<UserConfig> => ({
  root:'src/renderer',base:'./',
  // Desktop regressions must not reuse or invalidate a developer's dependency cache.
  ...(process.env.BES_TEST && process.env.BES_DATA ? { cacheDir:path.join(process.env.BES_DATA,'vite-cache') } : {}),
  plugins:[...reactWithExternalPreamble(),tailwindcss(),await protectedBuildPlugin(import.meta.dirname,command)],
  resolve:{tsconfigPaths:true},
  build:{outDir:path.resolve('.vite/renderer/main_window'),emptyOutDir:true,sourcemap:true},
  // Let Windows choose an available port; 5173 can fall in a TCP exclusion range.
  // Forge injects the actual listening URL into the main-process bundle.
  server:{host:'127.0.0.1',port:0}
}));
