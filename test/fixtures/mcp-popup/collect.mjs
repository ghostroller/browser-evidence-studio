// ==BES==
// @version 1
// @name Synthetic direct popup
// @param childUrl {"type":"string","required":true}
// ==/BES==

export async function collect(page, { childUrl }) {
  if (new URL(childUrl).hostname !== '127.0.0.1' || new URL(page.url()).hostname !== '127.0.0.1')
    throw Error('Loopback fixtures only');
  const before = await page.browser().pages();
  if (before.length !== 1 || before[0] !== page) throw Error('Unrelated managed page exposed');
  const popup = new Promise((resolve) => page.once('popup', resolve));
  const opened = await page.evaluate((url) => !!window.open(url, '_blank'), childUrl);
  const data = { opened, count: null };
  let pngBase64;
  if (opened) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Worker did not receive popup')), 12000);
    });
    const child = await Promise.race([popup, timeout]).finally(() => clearTimeout(timer));
    if (
      !child ||
      child.target().opener() !== page.target() ||
      child.browserContext() !== page.browserContext()
    )
      throw Error('Invalid child identity');
    // Settle directly after the event. The host still has to register the tab.
    if (new URL(page.url()).searchParams.get('run') === 'immediate')
      return { kind: 'bes.records.v1', expectedIds: ['popup'], records: [{ id: 'popup', data }] };
    await child.waitForFunction(
      () => {
        const button = document.getElementById('popup-button');
        if (!button || document.hidden || !innerWidth || !innerHeight) return false;
        const box = button.getBoundingClientRect();
        return button.contains(
          document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
        );
      },
      { timeout: 8000 },
    );
    if (child.url() !== childUrl) throw Error('Wrong child URL');
    await child.click('#popup-button');
    data.count = await child.$eval('#popup-count', (el) => el.textContent);
    pngBase64 = await child.screenshot({ encoding: 'base64', type: 'png' });
    const nested = new Promise((resolve) => child.once('popup', resolve));
    if (!(await child.evaluate(() => !!window.open('/popup', '_blank'))))
      throw Error('Nested popup was denied');
    const grandchild = await Promise.race([
      nested,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Missing nested popup')), 12000);
      }),
    ]).finally(() => clearTimeout(timer));
    if (grandchild.target().opener() !== child.target()) throw Error('Wrong nested opener');
    await grandchild.waitForSelector('#popup-button', { visible: true });
    if (await grandchild.evaluate(() => !!window.open('https://denied.invalid/', '_blank')))
      throw Error('Unauthorized origin allowed');
  }
  const pages = await page.browser().pages();
  if (pages.length !== (opened ? 3 : 1)) throw Error('Unexpected page scope');
  return {
    kind: 'bes.records.v1',
    expectedIds: ['popup'],
    records: [{ id: 'popup', data, pngBase64 }],
  };
}
