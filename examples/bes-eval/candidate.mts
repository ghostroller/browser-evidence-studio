import puppeteer from 'puppeteer-core';
import { pathToFileURL } from 'node:url';
const [file, browserWSEndpoint, baseUrl, variant, entry] = process.argv.slice(2);
const browser = await puppeteer.connect({ browserWSEndpoint });
try {
  const [page] = await browser.pages();
  const script = await import(pathToFileURL(file).href);
  const input = { baseUrl, variant };
  const result: unknown =
    entry === 'collect' ? await script.collect(page, input) : await script.run({ page, input });
  process.send!({ result });
} catch (error) {
  process.send!({
    failure: error instanceof Error ? error.message.slice(0, 500) : 'Script failed',
  });
  process.exitCode = 1;
} finally {
  await browser.disconnect();
}
