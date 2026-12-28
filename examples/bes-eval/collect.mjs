// Reviewed desktop read-only collector. No account setup, inputs, form submits or raw URL export.
function inspect(mode, n, id) {
  const all = (s, e = document) =>
    Array.from(e.querySelectorAll(s)).filter(
      (x) => x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden',
    );
  const txt = (e) => e?.innerText?.trim() || '';
  const compact = (e) => txt(e).replace(/\s/g, '');
  const body = compact(document.body);
  const css = (k) => '[class^="' + k + '-"],[class*=" ' + k + '-"]';
  const els = (k, e = document) => all(css(k), e);
  const limited = (s) =>
    /(仅|请|需|只能).{0,16}(手机京东|京东手机|手机端|客户端|京东APP|APP端).{0,20}(查看|查询|操作)/i.test(
      s,
    );
  const ignored = [];
  const login = /请先登录|请登录|扫码登录|账号登录|登录已失效|登录已过期|重新登录/g;
  const loginTexts = body.match(login) ?? [];
  const header = all('#ttbar-login a,#shortcut a,.shortcut_btn a').find((el) =>
    /^(?:你好[，,！!]?)?请登录$/.test(compact(el)),
  );
  const pendingHeader = header && loginTexts.length === 1 && loginTexts[0] === '请登录';
  if (loginTexts.length && !pendingHeader) return { blocked: 'login-text' };
  if (
    /安全验证|完成验证|滑动验证|访问受限|拖动滑块|输入验证码|风险验证|操作频繁|访问异常|访问过于频繁/.test(
      body,
    )
  )
    return { blocked: 'challenge-text' };
  for (const [selector, code] of [
    ['input[type=password]', 'password-control'],
    ['a[href*="passport.jd.com/new/login"]', 'login-link'],
    ['iframe[src*="captcha"],[class*="captcha"],[id*="captcha"]', 'challenge-control'],
    ['iframe[src*="passport"]', 'login-frame'],
  ]) {
    for (const el of all(selector)) {
      if (code === 'login-link' && pendingHeader && el === header) continue;
      const visible = [...el.getClientRects()].some((r) => r.width > 0 && r.height > 0);
      const zeroFrame =
        el.tagName === 'IFRAME' &&
        [getComputedStyle(el).width, getComputedStyle(el).height].includes('0px');
      if (
        (visible && !zeroFrame) ||
        all('input,button,iframe', el).some((c) =>
          [...c.getClientRects()].some((r) => r.width > 0 && r.height > 0),
        )
      )
        return {
          blocked: code,
          ready: document.readyState === 'complete',
          tiny: el.offsetWidth <= 2 || el.offsetHeight <= 2,
          addressList: !!all('#addressList .items').length,
        };
      ignored.push('not-rendered:' + code);
    }
  }
  if (pendingHeader) return { pendingHeader: true };
  if (mode === 'guard') return { ready: document.readyState === 'complete', ignored };
  if (mode === 'scroll') {
    const el = document.scrollingElement;
    el.scrollTop = n === 0 ? 0 : el.scrollTop + innerHeight * 0.8;
    return { end: el.scrollTop + innerHeight >= el.scrollHeight - 2, height: el.scrollHeight };
  }
  if (mode === 'addressControl' || mode === 'addressClick') {
    const controls = all('div[class*="_addressLink_"]').filter(
      (el) => compact(el) === '地址管理' && !el.closest('a,form'),
    );
    if (controls.length !== 1) return {};
    if (mode === 'addressClick') controls[0].click();
    return { found: true };
  }
  if (mode === 'addresses') {
    const items = all('#addressList .sm .items,.easebuy-m .items')
      .map((e) => {
        const fields = all('.label', e)
          .map((l) => [txt(l).replace(/[:：]$/, ''), txt(l.nextElementSibling)])
          .filter(([k]) => k);
        return { fields };
      })
      .filter((i) => i.fields.some(([k]) => k === '收货人'));
    return { items, empty: /暂无收货地址|还没有收货地址/.test(body) };
  }
  if (mode === 'profile') {
    const items = [];
    for (const row of all('.user-set .form > .item,#user-info .form > .item')) {
      const label = compact(all('.label', row)[0])
        .replace(/^[*＊]+/, '')
        .replace(/[:：]$/, '');
      if (
        !/^(昵称|用户名|登录名|性别|生日|出生日期|真实姓名|姓名|邮箱|所在地|兴趣爱好|婚姻状况|职业|教育程度|手机号|会员等级)$/.test(
          label,
        )
      )
        continue;
      const choices = all(
        'input[type=text],select,textarea,input[type=radio]:checked,input[type=checkbox]:checked',
        row,
      )
        .filter((el) => !el.autocomplete?.includes('password'))
        .map((el) =>
          el.selectedOptions
            ? [...el.selectedOptions].map(txt).join(' ')
            : el.type === 'radio'
              ? txt(el.labels?.[0]) || el.value
              : el.value,
        );
      items.push({
        label,
        value: choices.length
          ? choices.join(' ')
          : txt(row).split(/[：:]/).slice(1).join(':').trim(),
      });
    }
    return { items };
  }
  if (mode === 'detail') {
    if (limited(body)) return { app: true };
    const root = n === 'alternate' ? document.body : all('#container,#content,main')[0];
    if (!root) return {};
    const text = txt(root);
    const number = text.replace(/\s/g, '').match(/订单(?:编号|号)[：:]?(\d+)/)?.[1];
    const fields = all('li,dd .item,dl,p', root)
      .map((el) => txt(el).match(/^([^：:\n]{1,24})[：:]\s*([\s\S]*)$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2]]);
    return {
      number,
      data: {
        text,
        fields,
        tables: all('table', root).map((t) => [...t.rows].map((r) => [...r.cells].map(txt))),
      },
    };
  }
  const filterHeader = els('filterOptionsTitleLeft')[0];
  const box =
    filterHeader &&
    els('selectContainer', filterHeader).find((e) => /订单|个月|年内/.test(compact(e)));
  const sel = box && els('select', box)[0];
  const year = compact(sel);
  const choose = (e) => {
    if (!e || e.closest('form,a') || e.disabled || e.getAttribute('aria-disabled') === 'true')
      return {};
    e.click();
    return { clicked: true };
  };
  if (mode === 'menu') return choose(sel);
  if (mode === 'year')
    return choose(
      box &&
        els('selectList', box)
          .flatMap((e) => els('item', e))
          .find((x) => compact(x) === '今年内订单'),
    );
  const current = Number(compact(els('activePage')[0]));
  const next = els('nextBtn').find((x) => x.tagName === 'BUTTON' && compact(x) === '下一页');
  const cards = els('orderCard');
  const readId = (e) =>
    els('orderMetas', e)
      .map((m) => compact(m).match(/^(?:订单号|子单号)[：:]?(\d+)/)?.[1])
      .find(Boolean) || null;
  const rows = cards.map((e) => ({
    id: readId(e),
    isSuborder: els('orderMetas', e).some((m) => compact(m).startsWith('子单号')),
    text: txt(e),
    time: txt(els('orderTime', e)[0]),
    status: txt(els('statusText', e)[0]),
    amount: txt(els('priceRow', e)[0]),
    products: els('productItem', e).map((p) => ({
      name: txt(els('productTitle', p)[0]),
      quantity: txt(els('productCount', p)[0]),
      text: txt(p),
    })),
    app: limited(compact(e)),
  }));
  const state = {
    year,
    current,
    rows,
    empty: /暂无订单|没有符合条件的订单|没有相关订单/.test(body),
    end: !!next && next.disabled,
    hasNext: !!next && !next.disabled,
    total: parseInt(compact(els('totalText')[0]).match(/共(\d+)页/)?.[1] || '0', 10),
  };
  if (mode === 'list') return state;
  if (year !== '今年内订单' || current !== n) return {};
  if (mode === 'next') return choose(next);
  if (mode === 'open' || mode.startsWith('hover-') || mode === 'tooltip') {
    const matches = cards.filter((e) => readId(e) === id);
    if (matches.length !== 1) return {};
    const links = els('detailLink', matches[0]).filter((e) => compact(e) === '订单详情');
    if (links.length !== 1) return {};
    const labels = all('span', links[0]).filter((el) => compact(el) === '订单详情');
    if (labels.length !== 1) return {};
    const link = labels[0];
    const mobile = els('tooltipContent').some((t) => compact(t).includes('请在手机APP端查看详情'));
    if (mode === 'tooltip') return { mobile };
    if (mode.startsWith('hover-')) {
      link.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = link.getBoundingClientRect();
      const ratio = Number(mode.slice(6));
      if (ratio !== 0.5)
        window.scrollBy({ top: r.y + r.height / 2 - innerHeight * ratio, behavior: 'instant' });
    }
    const rect = link.getBoundingClientRect();
    let obstruction = 'covered';
    for (const fraction of [0.5, 0.2, 0.8]) {
      const x = rect.x + rect.width * fraction,
        y = rect.y + rect.height / 2;
      const hit = document.elementFromPoint(x, y);
      if (!hit) {
        obstruction = 'offscreen';
        continue;
      }
      if (hit !== link && hit !== links[0]) {
        if (hit.closest('[class*="elevator"],[class*="plugin"]')) obstruction = 'sidebar';
        continue;
      }
      if (mode === 'open') return mobile ? { mobile } : choose(link);
      return { x, y, mobile };
    }
    return { obstruction };
  }
  return {};
}
export async function collect(page) {
  const group = {
    year: Number(
      new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Shanghai' }).format(
        new Date(),
      ),
    ),
    pages: [],
    listComplete: false,
  };
  const out = {
    status: 'partial',
    addresses: null,
    profile: null,
    years: [group],
    issues: [],
    diagnostics: [],
  };
  function verify(signal) {
    out.diagnostics.push(signal);
    stop('verification');
  }
  const urls = {
    center: 'https://home.jd.com/',
    home: 'https://www.jd.com/',
    addresses: 'https://easybuy.jd.com/address/getEasyBuyList.action',
    profile: 'https://i.jd.com/user/info',
    orders: 'https://order.jd.com/center/list.action',
    detail: 'https://details.jd.com/normal/item.action',
  };
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  let stage = 'home';
  let expectedDetail;
  function stop(code) {
    out.reason = code;
    throw Error(code);
  }
  async function read(p, kind, mode = 'guard', n, id) {
    const guard = () => {
      const route = p.url().split(/[?#]/)[0];
      const alt =
        kind === 'detail' && route.match(/^https:\/\/svp\.jd\.com\/order\/detail\/(\d+)\/?$/);
      if (alt) {
        if (alt[1] !== expectedDetail) stop('detail-mismatch');
        if (mode === 'detail') n = 'alternate';
        return;
      }
      if (route !== urls[kind]) {
        if (/passport|login|captcha|verify|risk|safe\.jd/i.test(route))
          verify('verification-route');
        stop('unexpected-route');
      }
    };
    guard();
    let s = await p.evaluate(inspect, mode, n, id);
    if (s.pendingHeader) {
      out.diagnostics.push('header-pending');
      for (let i = 0; i < 40 && s.pendingHeader; i++) {
        await delay(250);
        guard();
        s = await p.evaluate(inspect, mode, n, id);
      }
      if (s.pendingHeader) verify('persistent-header-login');
      if (!s.blocked) out.diagnostics.push('header-resolved');
    }
    guard();
    if (s.blocked) {
      if (s.ready !== undefined)
        out.diagnostics.push(
          s.ready ? 'loaded' : 'loading',
          s.tiny ? 'tiny-control' : 'visible-control',
          s.addressList ? 'address-present' : 'no-address',
        );
      verify(s.blocked);
    }
    for (const signal of s.ignored ?? [])
      if (!out.diagnostics.includes(signal)) out.diagnostics.push(signal);
    return s;
  }
  async function wait(fn) {
    for (let i = 0; i < 40; i++) {
      const z = await fn();
      if (z) return z;
      await delay(250);
    }
    stop('unrecognized');
  }
  async function visit(kind) {
    await read(page, stage);
    stage = kind;
    const response = await page.goto(urls[kind], { waitUntil: 'domcontentloaded', timeout: 30000 });
    if ([401, 403, 429].includes(response?.status())) verify('http-' + response.status());
    if (!response || response.status() >= 400) stop('http-error');
    await read(page, stage);
    await page.waitForNetworkIdle({ idleTime: 500, timeout: 5000 }).catch(() => {});
    await read(page, stage);
  }
  async function shot(p, kind) {
    let last = -1;
    for (let i = 1; i <= 100; i++) {
      const s = await read(p, kind, 'scroll', i);
      if (s.end && s.height === last) break;
      if (i === 100) stop('scroll-incomplete');
      last = s.height;
      await delay(s.end ? 450 : 180);
    }
    await read(p, kind, 'scroll', 0);
    await delay(250);
    await read(p, kind);
    const png = await p.screenshot({ fullPage: true, encoding: 'base64' });
    await read(p, kind);
    return png;
  }
  async function list(n, prev = '') {
    return wait(async () => {
      const s = await read(page, stage, 'list');
      if (
        s.year === '今年内订单' &&
        ((s.current === n && s.rows.length && s.rows.map((x) => x.id).join(',') !== prev) ||
          (s.empty && !s.rows.length && n === 1))
      )
        return s;
    });
  }
  const signature = (s) => s.rows.map((row) => row.id).join(',');
  async function action(mode, n, id) {
    if (!(await read(page, stage, mode, n, id)).clicked) stop('missing-' + mode);
  }
  async function first() {
    await visit('orders');
    const initial = await wait(async () => {
      const s = await read(page, stage, 'list');
      if (s.year) return s;
    });
    if (initial.year !== '今年内订单') {
      await action('menu');
      await delay(400);
      await action('year');
      await delay(800);
    }
    return list(1);
  }
  try {
    await read(page, 'home');
    await visit('center');
    await wait(async () => (await read(page, stage, 'addressControl')).found);
    const tab = new Promise((resolve) => page.once('popup', resolve));
    if (!(await read(page, stage, 'addressClick')).found) stop('address-changed');
    const address = await Promise.race([tab, delay(6000).then(() => null)]);
    const center = page;
    if (address) page = address;
    stage = 'addresses';
    await wait(async () => page.url() !== 'about:blank' && (await read(page, stage)).ready);
    for (const k of ['addresses', 'profile']) {
      if (k === 'profile') await visit(k);
      const data = await wait(async () => {
        const x = await read(page, k, k);
        return x.items.length || x.empty ? x : null;
      });
      data.pngBase64 = await shot(page, k);
      out[k] = data;
      if (k === 'addresses' && address) {
        await address.close();
        page = center;
        stage = 'center';
        await read(page, stage);
      }
    }
    let s = await first();
    const ids = new Set();
    for (let n = 1; n <= 100; n++) {
      const pngBase64 = await shot(page, stage);
      const stable = await list(n);
      if (signature(s) !== signature(stable)) stop('page-changed');
      const part = {
        page: n,
        pngBase64,
        orders: stable.rows.map(({ app, ...row }) => ({
          ...row,
          detail: { status: app ? 'app-only' : 'pending' },
        })),
      };
      group.pages.push(part);
      for (const row of part.orders) {
        if (!row.id) stop('missing-id');
        if (ids.has(row.id)) stop('duplicate');
        ids.add(row.id);
      }
      if (stable.end || (stable.empty && !stable.rows.length)) {
        if (stable.total && stable.total !== n) stop('page-count');
        group.listComplete = true;
        break;
      }
      if (!stable.hasNext || n === 100) stop('pagination-incomplete');
      await action('next', n);
      await delay(700);
      s = await list(n + 1, signature(stable));
    }
    for (const part of group.pages) {
      const n = part.page;
      if (n === 1 && group.pages.length > 1) s = await first();
      if (n > 1) {
        await action('next', n - 1);
        await delay(700);
        s = await list(n, signature(s));
      }
      if (signature(s) !== signature({ rows: part.orders })) stop('page-changed');
      for (const row of part.orders) {
        if (row.detail.status === 'app-only') continue;
        await page.mouse.move(1, 1);
        await delay(250);
        let pos;
        for (const ratio of [0.5, 0.3, 0.7, 0.22, 0.82]) {
          pos = await read(page, stage, 'hover-' + ratio, n, row.id);
          if (!pos.obstruction) break;
          if (!out.diagnostics.includes(pos.obstruction)) out.diagnostics.push(pos.obstruction);
          await delay(250);
        }
        if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y) || pos.mobile)
          stop('ambiguous-hover');
        await page.mouse.move(pos.x, pos.y);
        await delay(650);
        if ((await read(page, stage, 'tooltip', n, row.id)).mobile) {
          row.detail = { status: 'app-only' };
          continue;
        }
        const popup = new Promise((resolve) => page.once('popup', resolve));
        await action('open', n, row.id);
        const p = await Promise.race([popup, delay(8000).then(() => null)]);
        if (!p) stop('no-detail-tab');
        stage = 'detail';
        expectedDetail = row.id;
        await wait(async () => {
          if (p.url() === 'about:blank') return false;
          return (await read(p, 'detail')).ready;
        });
        const detail = await wait(async () => {
          const x = await read(p, 'detail', 'detail');
          return x.app || x.number ? x : null;
        });
        if (detail.app) row.detail = { status: 'app-only' };
        else {
          if (detail.number !== row.id) stop('detail-mismatch');
          const pngBase64 = await shot(p, 'detail');
          const checked = await read(p, 'detail', 'detail');
          if (checked.number !== row.id) stop('detail-mismatch');
          row.detail = { status: 'collected', ...checked.data, pngBase64 };
        }
        await p.close();
        stage = 'orders';
        await read(page, stage);
      }
    }
    out.status = 'complete';
  } catch {
    out.status = 'stopped';
    out.reason ??= 'page-error';
    out.issues.push({ code: out.reason, where: stage });
  }
  return out;
}
