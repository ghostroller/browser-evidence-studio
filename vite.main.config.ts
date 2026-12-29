import { protectedBuildPlugin } from './scripts/toolchain-state.mjs';
import { defineConfig, type UserConfig } from 'vite';
import { builtinModules } from 'node:module';
export default defineConfig(async ({ command }): Promise<UserConfig> => ({
  plugins: [await protectedBuildPlugin(import.meta.dirname, command)].filter(Boolean),
  resolve:{tsconfigPaths:true},
  build: { target:'node24',outDir:'.vite/build',emptyOutDir:false,sourcemap:true,minify:false,
    lib:{entry:{index:'src/main/app.ts','runner-worker':'src/runner/worker.ts','archive-worker':'src/main/services/archive-worker.ts'},formats:['es'],fileName:(_format,name)=>name+'.js'},
    rolldownOptions:{
      external:['electron','puppeteer-core','ws',...builtinModules,...builtinModules.map(x=>'node:'+x)],
      // Runtime asset/worker URLs are relative to modules in this build directory.
      output:{chunkFileNames:'[name]-[hash].js'}
    }
  },
  define:{'process.env.BES_RENDERER_URL':JSON.stringify(process.env.BES_RENDERER_URL||'')}
}));
