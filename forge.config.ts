import type { ForgeConfig } from '@electron-forge/shared-types';
import { acquireToolchainLease } from './scripts/toolchain-state.mjs';

let checkoutLease: { release(): void } | undefined;
async function protectBuild() {
  checkoutLease ??= await acquireToolchainLease(import.meta.dirname, { mode: 'write', inheritedOnly: true });
}
process.once('exit', () => checkoutLease?.release());

export default {
  hooks: { generateAssets: protectBuild },
  packagerConfig: {
    asar: true, executableName: 'BrowserEvidenceStudio',
    // Keep the skill and copyable business project readable by ordinary Node
    // processes after Studio exits. They contain no account data or profiles.
    extraResource: ['skills/browser-evidence-studio', 'examples/orders', '.vite/build/portable-runner.mjs'],
    ...(process.env.ELECTRON_ZIP_DIR ? { electronZipDir: process.env.ELECTRON_ZIP_DIR } : {}),
    // Puppeteer and ws remain runtime dependencies; Packager prunes development packages.
    ignore: file => {
      if (!file) return false;
      const normalized = file.replaceAll('\\', '/');
      const developmentCache = /(?:^|\/)node_modules\/\.vite(?:-temp)?(?:\/|$)|^\/\.vite\/vitest(?:\/|$)/.test(normalized);
      return developmentCache || !/^\/(?:\.vite(?:\/|$)|node_modules(?:\/|$)|package(?:-lock)?\.json$)/.test(normalized);
    },
  },
  makers: [{ name: '@electron-forge/maker-zip', platforms: ['win32'], config: {} }],
  plugins: [{ name: '@electron-forge/plugin-vite', config: {
    build: [
      { entry:'src/main/app.ts',config:'vite.main.config.ts',target:'main' },
      { entry:'src/preload/ui.ts',config:'vite.preload.config.ts',target:'preload' },
      { entry:'src/runner/portable.ts',config:'vite.portable.config.ts',target:'main' }
    ],
    renderer: [{name:'main_window',config:'vite.renderer.config.ts'}]
  } }]
} satisfies ForgeConfig;
