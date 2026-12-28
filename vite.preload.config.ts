import { protectedBuildPlugin } from './scripts/toolchain-state.mjs';
import { defineConfig, type UserConfig } from 'vite';
export default defineConfig(async ({ command }): Promise<UserConfig> => ({
  plugins: [await protectedBuildPlugin(import.meta.dirname, command)].filter(Boolean),
  resolve:{tsconfigPaths:true},
  build:{
    outDir:'.vite/build',emptyOutDir:false,sourcemap:true,minify:false,
    // Electron's sandboxed preload cannot load ESM; keep this boundary bundled.
    lib:{entry:'src/preload/ui.ts',formats:['cjs'],fileName:()=> 'preload.cjs'},
    rolldownOptions:{external:['electron'],output:{entryFileNames:'preload.cjs',codeSplitting:false}}
  }
}));
