// ==BES==
// @version 1
// @name Synthetic direct popup
// @param childUrl {"type":"string","required":true}
// ==/BES==

async function waitForButton(child) {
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
}

async function openDetail(child, path) {
  const nested = new Promise((resolve) => child.once('popup', resolve));
  if (!(await child.evaluate((url) => !!window.open(url, '_blank'), path)))
    throw Error('Nested popup was denied');
  let timer;
  const detail = await Promise.race([
    nested,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Missing nested popup')), 12000);
    }),
  ]).finally(() => clearTimeout(timer));
  if (
    detail.target().opener() !== child.target() ||
    detail.browserContext() !== child.browserContext()
  )
    throw Error('Invalid nested popup identity');
  return detail;
}

export async function collect(page, { childUrl }) {
  if (new URL(childUrl).hostname !== '127.0.0.1' || new URL(page.url()).hostname !== '127.0.0.1')
    throw Error('Loopback fixtures only');
  const before = await page.browser().pages();
  if (before.length !== 1 || before[0] !== page) throw Error('Unrelated managed page exposed');
  const popup = new Promise((resolve) => page.once('popup', resolve));
  const opened = await page.evaluate((url) => !!window.open(url, '_blank'), childUrl);
  const data = { opened, count: null };
  let pngBase64;
  const details = [];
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
    await waitForButton(child);
    if (child.url() !== childUrl) throw Error('Wrong child URL');
    await child.click('#popup-button');
    data.count = await child.$eval('#popup-count', (el) => el.textContent);
    pngBase64 = await child.screenshot({ encoding: 'base64', type: 'png' });
    // Close the selected detail, then open its sibling from the same live tab.
    for (const id of ['SYN-001', 'SYN-002']) {
      const detail = await openDetail(child, '/orders/' + id);
      await detail.waitForFunction(
        () => !document.hidden && innerWidth && innerHeight && document.querySelector('#amount'),
        { timeout: 8000 },
      );
      await detail.waitForNetworkIdle();
      const record = await detail.$eval('#order-detail', (el) => ({
        id: el.dataset.orderId,
        data: { amount: el.querySelector('#amount').textContent },
      }));
      details.push({
        ...record,
        pngBase64: await detail.screenshot({ encoding: 'base64', type: 'png' }),
      });
      await detail.close();
      await waitForButton(child);
      const live = await page.browser().pages();
      if (!detail.isClosed() || live.length !== 2 || !live.includes(page) || !live.includes(child))
        throw Error('Closing a detail changed the live execution scope');
    }
    // Keep the original same-URL nested popup open for the host identity checks.
    const grandchild = await openDetail(child, '/popup');
    await grandchild.waitForSelector('#popup-button', { visible: true });
    if (await grandchild.evaluate(() => !!window.open('https://denied.invalid/', '_blank')))
      throw Error('Unauthorized origin allowed');
  }
  const pages = await page.browser().pages();
  if (pages.length !== (opened ? 3 : 1)) throw Error('Unexpected page scope');
  return {
    kind: 'bes.records.v1',
    expectedIds: opened ? ['popup', 'SYN-001', 'SYN-002'] : ['popup'],
    records: [{ id: 'popup', data, pngBase64 }, ...details],
  };
}
