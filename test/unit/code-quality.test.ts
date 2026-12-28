import { ESLint } from 'eslint';
import { API } from 'typescript/unstable/sync';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
// JavaScript analysis helper is exercised with synthetic compiler source below.
import { floatingPromises, explicitAny, closeCompiler } from '../../scripts/code-quality.mjs';

test('renderer runtime imports and hook dependencies are checked against original TS lines', async () => {
  const eslint = new ESLint();
  const source = `import { useEffect } from 'react';
import { readFile } from 'node:fs/promises';\nimport { Studio } from '../../main/services/studio';
interface Props { value: string }
export function Probe({value}: Props) {
  useEffect(() => { console.log(value); }, []);
  return <span>{value}</span>;
}
`;
  const [result] = await eslint.lintText(source, {
    filePath: 'src/renderer/components/result-center.tsx',
  });
  expect(result.messages).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ ruleId: 'no-restricted-imports', line: 2 }),
      expect.objectContaining({ ruleId: 'react-hooks/exhaustive-deps', line: 6 }),
      expect.objectContaining({ ruleId: 'bes/no-host-import', line: 3 }),
    ]),
  );
});
test('dynamic and computed renderer imports cannot bypass the host boundary', async () => {
  const eslint = new ESLint();
  const source =
    "await import('../../main/services/studio');\nawait import('fs');\nawait import('puppeteer-core/lib/x');\nawait import('../../node/main');\nconst target = 'x'; await import(target);\n";
  for (const filePath of [
    'src/renderer/components/probe.tsx',
    'src/renderer/components/probe.mjs',
  ]) {
    const [result] = await eslint.lintText(source, { filePath });
    expect(
      result.messages
        .filter((message) => message.ruleId === 'bes/no-host-import')
        .map((message) => message.line),
    ).toEqual([1, 2, 3, 4, 5]);
  }
});
test('bare and optional Promise calls fail but deliberate async ownership is allowed', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bes-quality-'));
  t.onTestFinished(async () => {
    expect(path.dirname(root)).toBe(os.tmpdir());
    expect(path.basename(root)).toMatch(/^bes-quality-/);
    await rm(root, { recursive: true, force: true });
  });
  const filename = path.join(root, 'quality-synthetic.ts');
  const config = path.join(root, 'tsconfig.json');
  await writeFile(
    filename,
    `declare function fetchValue(): Promise<string>;
fetchValue();
void fetchValue();
async function run() { await fetchValue(); }
declare function optional(): Promise<string> | undefined;
optional();
let invalid: any;
(fetchValue(), console.log('done'));
['a'].map(async () => fetchValue());
fetchValue().catch(undefined);
fetchValue().catch(() => {});
optional() && console.log('done');
true ? fetchValue() : undefined;
`,
  );
  await writeFile(
    config,
    JSON.stringify({
      compilerOptions: { target: 'ES2022', strict: true, noEmit: true },
      files: [filename],
    }),
  );
  const api = new API({ cwd: root });
  try {
    const snapshot = api.updateSnapshot({ openProjects: [config] });
    const project = snapshot.getProject(config);
    expect(project).toBeTruthy();
    expect(explicitAny(project!, [filename])).toEqual([expect.objectContaining({ line: 7 })]);
    expect(floatingPromises(project!, [filename])).toEqual([
      expect.objectContaining({ line: 2 }),
      expect.objectContaining({ line: 6 }),
      expect.objectContaining({ line: 8 }),
      expect.objectContaining({ line: 9 }),
      expect.objectContaining({ line: 10 }),
      expect.objectContaining({ line: 12 }),
      expect.objectContaining({ line: 13 }),
    ]);
  } finally {
    api.close();
  }
});

test('compiler shutdown retry preserves the first close failure', () => {
  const first = new Error('snapshot release RPC failed');
  const close = vi
    .fn()
    .mockImplementationOnce(() => {
      throw first;
    })
    .mockImplementationOnce(() => {});
  expect(() => closeCompiler({ close })).toThrow(first);
  expect(close).toHaveBeenCalledTimes(2);
});

test('compiler shutdown double failure retains both close errors in order', () => {
  const first = new Error('snapshot release failed'),
    second = new Error('compiler shutdown failed');
  const close = vi
    .fn()
    .mockImplementationOnce(() => {
      throw first;
    })
    .mockImplementationOnce(() => {
      throw second;
    });
  expect(() => closeCompiler({ close })).toThrow(
    expect.objectContaining({ cause: first, errors: [first, second] }),
  );
  expect(close).toHaveBeenCalledTimes(2);
});
