import { test, expect, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { EventEmitter } from 'node:events';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { collect } from './collect.mjs';
import { archive } from './archive.mjs';
import { DatabaseSync } from 'node:sqlite';
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';
function fixture(ids, blocked = false, extra = '') {
  const trace = [];
  class Page extends EventEmitter {
    constructor() {
      super();
      this.href = 'https://www.jd.com/';
      this.html(blocked ? '请登录' : '已登录');
    }
    url() {
      return this.href;
    }
    html(s) {
      this.dom?.window.close();
      this.dom = new JSDOM('<!DOCTYPE html><html><body>' + s + '</body></html>', {
        runScripts: 'outside-only',
      });
      const w = this.dom.window;
      Object.defineProperty(w.HTMLElement.prototype, 'innerText', {
        get() {
          return this.textContent;
        },
      });
      w.HTMLElement.prototype.getClientRects = function () {
        return [
          {
            width: this.style.width === '0px' ? 0 : 100,
            height: this.style.height === '0px' ? 0 : 24,
          },
        ];
      };
      w.HTMLElement.prototype.scrollIntoView = () => {};
      w.HTMLElement.prototype.getBoundingClientRect = () => ({ x: 2, y: 2, width: 20, height: 20 });
      Object.defineProperty(w.document, 'scrollingElement', { value: w.document.documentElement });
    }
    async goto(url) {
      this.href = url;
      if (url === 'https://home.jd.com/') {
        this.html('<div class="_addressLink_fixture">地址管理</div>');
        this.dom.window.document.querySelector('div').onclick = () => {
          const p = new Page();
          void p.goto('https://easybuy.jd.com/address/getEasyBuyList.action');
          if (extra.includes('data-transient'))
            setTimeout(() => p.dom.window.document.querySelector('#ttbar-login').remove(), 6000);
          this.emit('popup', p);
        };
      } else if (url.includes('easybuy'))
        this.html(
          '<div id="addressList"><div class="sm"><div class="items"><div class="label">收货人：</div><div>合成</div></div></div></div>' +
            extra,
        );
      else if (url.includes('/user/info'))
        this.html(
          '<div class="user-set"><div class="form"><div class="item"><span class="label">*昵称：</span><input type="text" value="合成"></div></div></div>',
        );
      else {
        this.orders(0, false);
        const doc = this.dom.window.document;
        doc.body.insertAdjacentHTML('afterbegin', '<div id="shortcut"><a>你好，请登录</a></div>');
        setTimeout(() => doc.querySelector('#shortcut').remove(), 500);
      }
      return { status: () => 200 };
    }
    orders(i, year) {
      const last = i === ids.length - 1;
      this.html(
        '<div class="filterOptionsTitleLeft-x"><div class="selectContainer-x"><div class="select-x">' +
          (year ? '今年内订单' : '近3个月订单') +
          '</div></div></div><div class="activePage-x">' +
          (i + 1) +
          '</div><div class="orderCard-x"><div class="orderMetas-x">' +
          (i === 2 ? '子单号：' : '订单号：') +
          ids[i] +
          '</div><div class="detailLink-x"><span>订单详情</span><span class="arrowIcon-x"></span></div>' +
          '</div><button type="button" class="nextBtn-x" ' +
          (last ? 'disabled' : '') +
          '>下一页</button>',
      );
      const doc = this.dom.window.document;
      let obscured = true;
      this.dom.window.scrollBy = () => {
        obscured = false;
      };
      doc.elementFromPoint = () => (obscured ? doc.body : doc.querySelector('.detailLink-x span'));
      this.mouse = {
        move: async (x) => {
          doc.querySelector('.tooltipContent-x')?.remove();
          if (i === 1 && x !== 1)
            doc.body.insertAdjacentHTML(
              'beforeend',
              '<div class="tooltipContent-x">请在手机APP端查看详情</div>',
            );
        },
      };
      doc.querySelector('.select-x').onclick = () => {
        const menu = doc.createElement('div');
        menu.className = 'selectList-x';
        menu.innerHTML = '<div class="item-x">今年内订单</div>';
        menu.firstChild.onclick = () => this.orders(0, true);
        doc.querySelector('.selectContainer-x').append(menu);
      };
      doc.querySelector('button').onclick = () => this.orders(i + 1, true);
      doc.querySelector('.detailLink-x span').onclick = () => {
        trace.push('detail' + i);
        const p = new Page();
        p.href =
          i === 2
            ? 'https://svp.jd.com/order/detail/' + ids[i]
            : 'https://details.jd.com/normal/item.action';
        const tag = i === 2 ? 'section' : 'main';
        p.html('<' + tag + '>订单号：' + ids[i] + '<p>数量：2</p></' + tag + '>');
        this.emit('popup', p);
      };
    }
    evaluate(fn, ...args) {
      return this.dom.window.eval('(' + fn.toString() + ')')(...args);
    }
    async waitForNetworkIdle() {}
    async screenshot() {
      trace.push('shot');
      return png;
    }
    async close() {
      this.dom.window.close();
    }
  }
  return { page: new Page(), trace };
}
test.each([
  ['101', '202', '303'],
  ['998', '456', '123'],
])('new list before details %s', async (a, b, c) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bes-synthetic-'));
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  const { page, trace } = fixture([a, b, c]);
  try {
    const result = collect(page);
    await vi.runAllTimersAsync();
    const out = await result;
    expect(out.status, JSON.stringify(out.issues)).toBe('complete');
    expect(trace).toEqual([
      'shot',
      'shot',
      'shot',
      'shot',
      'shot',
      'detail0',
      'shot',
      'detail2',
      'shot',
    ]);
    expect(out.years[0].pages.map((p) => p.orders[0].id)).toEqual([a, b, c]);
    expect(out.years[0].pages[2].orders[0].isSuborder).toBe(true);
    writeFileSync(path.join(dir, 'result.data'), JSON.stringify(out));
    expect(archive(dir)).toMatchObject({
      addresses: 1,
      profile: 1,
      orders: 3,
      pages: 3,
      collected: 2,
      skipped: 1,
      images: 7,
      complete: true,
    });
    expect(() => archive(dir)).toThrow();
    const db = new DatabaseSync(path.join(dir, 'records.sqlite'), { readOnly: true });
    try {
      const rows = db
        .prepare(
          `SELECT o.external_id AS id,p.number,d.status,i.kind FROM orders o JOIN pages p ON p.id=o.page JOIN details d ON d.order_id=o.id LEFT JOIN images i ON d.image=i.id ORDER BY p.number,o.ordinal`,
        )
        .all();
      expect(rows).toEqual([
        { id: a, number: 1, status: 'collected', kind: 'detail' },
        { id: b, number: 2, status: 'app-only', kind: null },
        { id: c, number: 3, status: 'collected', kind: 'detail' },
      ]);
      expect(
        db
          .prepare(
            'SELECT count(*) AS rows FROM pages p JOIN images i ON p.image=i.id WHERE i.kind=?',
          )
          .get('list').rows,
      ).toBe(3);
    } finally {
      db.close();
    }
  } finally {
    vi.useRealTimers();
    await page.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
const headerLogin =
  '<li id="ttbar-login"><a href="https://passport.jd.com/new/login">请登录</a></li>';
test.each([
  [headerLogin, 'persistent-header-login'],
  [headerLogin + '<div>安全验证</div>', 'challenge-text'],
  [headerLogin + '<div>请登录</div>', 'login-text'],
  [headerLogin + '<input type="password">', 'password-control'],
  [headerLogin.replace('<li ', '<li data-transient '), null],
  [headerLogin.replace('<li ', '<li data-transient ').replace('请登录', '你好，请登录'), null],
  [headerLogin.replace('请登录', '你好，请登录'), 'persistent-header-login'],
  ['<iframe src="https://passport.example.invalid/" style="width:0;height:0"></iframe>', null],
  ['<div>请先登录</div>', 'login-text'],
  ['<div>扫码登录</div>', 'login-text'],
  ['<input type="password">', 'password-control'],
  ['<div>输入验证码</div>', 'challenge-text'],
  ['<div>安全验证</div>', 'challenge-text'],
  ['<iframe src="https://passport.example.invalid/"></iframe>', 'login-frame'],
  ['<div id="captcha"></div>', 'challenge-control'],
])('guard address controls %s', async (extra, signal) => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  const { page, trace } = fixture(['567'], false, extra);
  try {
    const result = collect(page);
    await vi.runAllTimersAsync();
    const value = await result;
    if (!signal) {
      expect(value.status).toBe('complete');
      expect(value.diagnostics).toContain(
        extra.includes('data-transient') ? 'header-resolved' : 'not-rendered:login-frame',
      );
    } else {
      expect(value.reason).toBe('verification');
      expect(value.diagnostics).toContain(signal);
      expect(trace).toHaveLength(0);
    }
  } finally {
    vi.useRealTimers();
    await page.close();
  }
});
test.each([true, false])(
  'stop before details on challenge or repeated orders %s',
  async (blocked) => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const { page, trace } = fixture(['123', '567', '123'], blocked);
    try {
      const result = collect(page);
      await vi.runAllTimersAsync();
      expect((await result).reason).toBe(blocked ? 'verification' : 'duplicate');
      expect(trace.some((x) => x.startsWith('detail'))).toBe(false);
    } finally {
      vi.useRealTimers();
      await page.close();
    }
  },
);
