import assert from 'node:assert/strict';
import { copyFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Studio } from '@/main/services/studio';

export async function verifyDeliveryReview(
  studio: Studio,
  click: (name: string) => Promise<void>,
  source: string,
  frames: { file: string; at: number }[],
  directory: string,
  long: boolean,
) {
  assert.equal(process.env.BES_TEST, '1');
  assert.equal(process.env.BES_TEST_PHASE, 'product-daily');
  assert.equal(path.resolve(studio.root), path.resolve(process.env.BES_DATA ?? ''));
  const host = studio.window.window,
    ui = host.webContents,
    original = host.getBounds();
  const read = <T>(expression: string): Promise<T> => ui.executeJavaScript(expression);
  const until = async (name: string, check: () => Promise<boolean>) => {
    const end = Date.now() + 15000;
    while (Date.now() < end) {
      if (await check()) return;
      await delay(90);
    }
    throw new Error(
      'Review did not reach ' +
        name +
        ' ' +
        JSON.stringify({
          window: host.getSize(),
          visible: studio.current().view.getVisible(),
          state: await read(
            '[innerWidth,innerHeight,document.activeElement?.tagName,document.activeElement?.className,getSelection().toString().length]',
          ),
        }),
    );
  };
  const key = (keyCode: string, modifiers: Array<'control'> = []) => {
    ui.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    ui.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  };
  // These frames come from the existing exact-window recorder, including native views.
  const photograph = async (label: string) => {
    const count = frames.length;
    await until(label + ' native frame', async () => frames.length >= count + 2);
    await copyFile(path.join(directory, frames.at(-1)!.file), path.join(directory, label + '.png'));
  };
  const measurements = [];
  try {
    for (const [width, height, label] of (long
      ? [
          [1100, 760, 'narrow'],
          [1460, 940, 'wide'],
        ]
      : [[original.width, original.height, 'update']]) as Array<[number, number, string]>) {
      if (long) host.setSize(width, height);
      await until('resized and visible page', async () => {
        const viewport = await read<number>('window.innerWidth');
        return (
          studio.current().view.getVisible() &&
          (label === 'update' ||
            (label === 'narrow' ? viewport >= 1000 && viewport <= 1160 : viewport >= 1350))
        );
      });
      const viewport = await read<[number, number]>('[innerWidth,innerHeight]');
      const action = '审阅交付代码 · collect.mjs';
      const trigger =
        "[...document.querySelectorAll('.workspace-panel button')].find(b=>b.textContent.trim()==='" +
        action +
        "')";
      await until('review trigger', () => read<boolean>('!!(' + trigger + ')'));
      const panel = await read<{ scrolls: number; overflows: boolean; width: number }>(`(()=>{
        const aside=document.querySelector('.workspace-panel');
        const scrolls=[aside,...aside.querySelectorAll('*')].filter(el=>el.clientHeight&&el.scrollHeight>el.clientHeight+1&&['auto','scroll'].includes(getComputedStyle(el).overflowY));
        return {scrolls:scrolls.length,overflows:aside.scrollWidth>aside.clientWidth+1,width:aside.clientWidth};
      })()`);
      assert.equal(panel.scrolls, 1, JSON.stringify(panel));
      assert(!panel.overflows, JSON.stringify(panel));
      if (long) {
        assert.ok(source.split('\n').length > 300);
        if (label === 'narrow') {
          await click('查看日常运行与重试');
          await until('history focus', () =>
            read<boolean>("document.activeElement.id==='daily-history'"),
          );
        }
        await photograph('run-' + label);
      }
      await click(action);
      await until(
        'native view hidden and code focused',
        async () =>
          !studio.current().view.getVisible() &&
          (await read<boolean>("document.activeElement.matches('[role=dialog] .delivery-source')")),
      );
      const before = await read<number>("document.querySelector('.workspace-panel').scrollTop");
      assert.equal(
        await read<string>("document.querySelector('.delivery-source').textContent"),
        source,
      );
      assert(
        await read<boolean>(
          "document.querySelector('[role=dialog] h2').textContent.includes('collect.mjs')",
        ),
      );
      if (long) {
        const metrics = await read<{
          width: number;
          height: number;
          content: number;
          overflow: number;
        }>(`(()=>{
          const node=document.querySelector('.delivery-source');
          return {width:node.clientWidth,height:node.clientHeight,content:node.scrollHeight,overflow:node.scrollWidth-node.clientWidth};
        })()`);
        assert(
          metrics.height > 300 &&
            metrics.content > metrics.height &&
            metrics.width > panel.width &&
            metrics.overflow <= 1,
          JSON.stringify(metrics),
        );
        await photograph('review-' + label);
        key('End');
        await until('end of full source', () =>
          read<boolean>(
            "(()=>{const el=document.querySelector('.delivery-source');return el.scrollTop+el.clientHeight>=el.scrollHeight-2})()",
          ),
        );
        assert.equal(
          await read<number>("document.querySelector('.workspace-panel').scrollTop"),
          before,
        );
        key('A', ['control']);
        await until(
          'only source selected',
          async () => (await read<string>('getSelection().toString()')) === source,
        );
        measurements.push({
          width,
          height,
          viewport,
          actual: host.getSize(),
          label,
          panel,
          metrics,
        });
      }
      if (label === 'narrow') key('Escape');
      else await click('返回工作台');
      await until(
        'return to opener and live page',
        async () =>
          studio.current().view.getVisible() &&
          (await read<boolean>(
            "!document.querySelector('[role=dialog]')&&document.activeElement===(" + trigger + ')',
          )),
      );
      assert.equal(
        await read<number>("document.querySelector('.workspace-panel').scrollTop"),
        before,
      );
    }
  } finally {
    if (long) host.setBounds(original);
  }
  return measurements;
}
