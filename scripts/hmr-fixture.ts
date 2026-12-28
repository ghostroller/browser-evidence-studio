import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { reactWithExternalPreamble } from './vite-react';

export function componentSource(label: string) {
  return `import { useState } from 'react';
export function HmrProbe() {
  const [count, setCount] = useState(0);
  return <main className="hmr-probe"><h1>${label}</h1><button onClick={() => setCount(value => value + 1)}>count: {count}</button><input aria-label="unsaved draft" /></main>;
}`;
}

/** A standalone synthetic React page, never a business project or profile. */
export async function createHmrFixture(directory: string) {
  const sourceDirectory = path.join(directory, 'renderer');
  await mkdir(sourceDirectory, { recursive: true });
  for (const entry of ['index.html', 'browser.html', 'node-owner.html']) {
    const html = await readFile(path.resolve('src/renderer', entry), 'utf8');
    await writeFile(
      path.join(sourceDirectory, entry),
      html
        .replace(/src="\.\/(?:index|node-owner)\.tsx"/, 'src="./entry.tsx"')
        .replace('</head>', '<link rel="icon" href="data:,"></head>'),
    );
  }
  const componentPath = path.join(sourceDirectory, 'probe.tsx');
  const cssPath = path.join(sourceDirectory, 'style.css');
  await writeFile(componentPath, componentSource('before edit'));
  await writeFile(cssPath, '.hmr-probe { color: rgb(1, 2, 3); }');
  await writeFile(
    path.join(sourceDirectory, 'entry.tsx'),
    `import { createRoot } from 'react-dom/client';
import { HmrProbe } from './probe';
import './style.css';
window.__hmrBoots = (window.__hmrBoots || 0) + 1;
createRoot(document.getElementById('root')).render(<HmrProbe />);`,
  );
  const server: ViteDevServer = await createServer({
    configFile: false,
    root: sourceDirectory,
    base: './',
    cacheDir: path.join(directory, 'vite-cache'),
    plugins: reactWithExternalPreamble(),
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0 },
    optimizeDeps: { include: ['react', 'react-dom/client'] },
  });
  try {
    await server.listen();
    const address = server.httpServer!.address();
    if (!address || typeof address === 'string')
      throw new Error('Synthetic HMR server has no TCP address');
    return {
      server,
      sourceDirectory,
      componentPath,
      cssPath,
      url: `http://127.0.0.1:${address.port}`,
    };
  } catch (failure) {
    try {
      await server.close();
    } catch (cleanupFailure) {
      throw new AggregateError(
        [failure, cleanupFailure],
        'HMR fixture startup and cleanup failed',
        { cause: failure },
      );
    }
    throw failure;
  }
}
