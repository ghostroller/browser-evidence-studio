import type { ForgeConfig } from '@electron-forge/shared-types';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { acquireToolchainLease, isDevelopmentCache } from './scripts/toolchain-state.mjs';

let checkoutLease: { release(): void } | undefined;
async function protectBuild() {
  checkoutLease ??= await acquireToolchainLease(import.meta.dirname, { mode: 'write', inheritedOnly: true });
}
process.once('exit', () => checkoutLease?.release());

// extraResource bypasses Packager's ignore filter. Never copy a local install
// or private output from the independently installable orders project.
const orders = path.join(import.meta.dirname, 'output', 'package-' + randomUUID(), 'orders');
async function stageOrders() {
  await mkdir(orders, { recursive: true });
  for (const name of [
    'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'README.md', 'workflow.json',
    'standalone.mjs', 'run.mjs', 'input.schema.json', 'output.schema.json',
  ]) {
    await copyFile(path.join(import.meta.dirname, 'examples/orders', name), path.join(orders, name));
  }
}

export default {
  hooks: { generateAssets: protectBuild, prePackage: stageOrders },
  packagerConfig: {
    asar: true, executableName: 'BrowserEvidenceStudio',
    // Keep the skill and copyable business project readable by ordinary Node
    // processes after Studio exits. They contain no account data or profiles.
    extraResource: ['skills/browser-evidence-studio', orders, '.vite/build/portable-runner.mjs'],
    ...(process.env.ELECTRON_ZIP_DIR ? { electronZipDir: process.env.ELECTRON_ZIP_DIR } : {}),
    // Puppeteer and ws remain runtime dependencies; Packager prunes development packages.
    ignore: file => {
      if (!file) return false;
      const normalized = file.replaceAll('\\', '/');
      return isDevelopmentCache(normalized) || !/^\/(?:\.vite(?:\/|$)|node_modules(?:\/|$)|package\.json$|pnpm-lock\.yaml$)/.test(normalized);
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
