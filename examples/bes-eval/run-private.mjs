import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { collect } from './collect.mjs';
export async function run({ page, input }) {
  const r = await collect(page, input);
  await writeFile(path.join(process.env.BES_TRIAL_DIR, 'result.data'), JSON.stringify(r), {
    flag: 'wx',
    mode: 0o600,
  });
  return {
    status: r.status,
    issues: r.issues.length,
    pages: r.years.reduce((n, g) => n + g.pages.length, 0),
  };
}
