import { readFile, writeFile } from 'node:fs/promises';
import * as prettier from 'prettier';
import { formattedFiles } from './quality-files.mjs';

const write = process.argv.includes('--write');
let failed = false;
for (const file of formattedFiles) {
  const source = await readFile(file, 'utf8');
  const options = { ...(await prettier.resolveConfig(file)), filepath: file };
  if (write) await writeFile(file, await prettier.format(source, options));
  else if (!(await prettier.check(source, options))) {
    console.error('Formatting differs: ' + file);
    failed = true;
  }
}
if (failed) process.exitCode = 1;
