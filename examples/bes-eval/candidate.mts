import puppeteer from 'puppeteer-core';
import { pathToFileURL } from 'node:url';
const [file, browserWSEndpoint, baseUrl, variant] = process.argv.slice(2);
const browser = await puppeteer.connect({ browserWSEndpoint });
try {
  const [page] = await browser.pages();
  const script = await import(pathToFileURL(file).href);
  const result: unknown = await script.run({ page, input: { baseUrl, variant } });
  process.send!({ result });
} finally {
  await browser.disconnect();
}
