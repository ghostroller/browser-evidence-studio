import type { ConsoleMessage, HTTPRequest, HTTPResponse, Page } from 'puppeteer-core';
import { ensure } from '@/shared/errors';

type Detail = {
  kind: string;
  requestId?: number;
  url?: string;
  method?: string;
  status?: number;
  text?: string;
  level?: string;
};
type Stamp = { stepId: string; generation: number };
type Entry = Detail & Stamp & { sequence: number; at: number };
const streams = new WeakMap<Page, DebugStream>();

export class DebugStream {
  private entries: Entry[] = [];
  private sequence = 0;
  private requests = new WeakMap<HTTPRequest, Stamp & { requestId: number; url: string }>();
  private requestId = 0;
  private stepId = 'attached';
  private closed = false;
  private constructor(
    private page: Page,
    readonly key: string,
    private current: () => boolean,
    private generation: () => number,
    private origins: string[],
  ) {
    page
      .on('request', this.request)
      .on('response', this.response)
      .on('requestfailed', this.failed)
      .on('console', this.consoleMessage)
      .once('close', this.close);
  }
  static detach(page: Page) {
    streams.get(page)?.close();
  }
  static attach(
    page: Page,
    key: string,
    current: () => boolean,
    generation: () => number,
    origins: string[],
  ) {
    let stream = streams.get(page);
    if (stream?.key !== key) {
      stream?.close();
      stream = new DebugStream(page, key, current, generation, origins);
      streams.set(page, stream);
    }
    return stream;
  }
  close = () => {
    if (this.closed) return;
    this.closed = true;
    this.page
      .off('request', this.request)
      .off('response', this.response)
      .off('requestfailed', this.failed)
      .off('console', this.consoleMessage)
      .off('close', this.close);
    streams.delete(this.page);
  };
  private stamp() {
    return { stepId: this.stepId, generation: this.generation() };
  }
  private write(detail: Detail, stamp: Stamp = this.stamp()) {
    if (this.closed || !this.current()) {
      this.close();
      return;
    }
    this.entries.push({ ...stamp, ...detail, sequence: ++this.sequence, at: Date.now() });
    if (this.entries.length > 256) this.entries.shift();
  }
  private url(raw: string) {
    try {
      const url = new URL(raw);
      if (['http:', 'https:'].includes(url.protocol) && this.origins.includes(url.origin))
        return (url.origin + url.pathname).slice(0, 1024);
    } catch {
      return;
    }
  }
  private request = (req: HTTPRequest) => {
    const url = this.url(req.url());
    if (!url) return;
    const record = { ...this.stamp(), requestId: ++this.requestId, url };
    this.requests.set(req, record);
    this.write({ kind: 'request', method: req.method().slice(0, 32) }, record);
  };
  private response = (res: HTTPResponse) => {
    const record = this.requests.get(res.request());
    if (record) this.write({ kind: 'response', status: res.status() }, record);
  };
  private failed = (req: HTTPRequest) => {
    const record = this.requests.get(req);
    if (record) this.write({ kind: 'requestfailed' }, record);
  };
  private consoleMessage = (message: ConsoleMessage) => {
    if (this.url(message.location().url ?? ''))
      this.write({ kind: 'console', level: message.type(), text: message.text().slice(0, 1024) });
  };
  async action<T>(stepId: unknown, run: () => Promise<T>) {
    ensure(typeof stepId === 'string' && /^[\w.-]{1,80}$/.test(stepId), 'Invalid debug stepId');
    this.stepId = stepId;
    const stamp = this.stamp();
    this.write({ kind: 'action' }, stamp);
    try {
      const result = await run();
      this.write({ kind: 'completed' }, stamp);
      return result;
    } catch (error) {
      this.write({ kind: 'failed' }, stamp);
      throw error;
    }
  }
  read(after: unknown = 0) {
    ensure(
      typeof after === 'number' &&
        Number.isSafeInteger(after) &&
        after >= 0 &&
        after <= this.sequence,
      'Invalid debug cursor',
    );
    const items = this.entries.filter((item) => item.sequence > after).slice(0, 50);
    return {
      items,
      afterSequence: items.at(-1)?.sequence ?? after,
      dropped: Math.max(0, this.sequence - this.entries.length - after),
      latest: this.sequence,
    };
  }
}
