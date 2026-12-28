import type { WorkbenchRunSummary } from '@/contracts/workbench-state';
import type { QueryOptions, QueryPage } from '@/evidence/contracts';
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
export function safeText(value: unknown) {
  if (typeof value !== 'string') return '';
  if (
    /password|passcode|passwd|authorization|bearer|cookie|token|secret|credential|api[_-]?key|sessionid|密码|口令|验证码|密钥|https?:\/\/|[a-z0-9+/_=-]{24,}/i.test(
      value,
    )
  )
    return '[已排除可能含凭据的内容]';
  return value;
}
export function tutorialStep(item: unknown) {
  const e = record(item),
    data = record(e.data),
    element = record(data.element);
  const id = typeof e.id === 'string' && /^[a-z0-9-]+$/i.test(e.id) ? e.id : undefined;
  const at = typeof e.occurredAt === 'string' ? Date.parse(e.occurredAt) : NaN;
  const time = Number.isFinite(at) ? at : null;
  if (e.readStatus || !id || time === null) return { id, time, kind: '资料不可读' };
  if (e.type === 'action' || e.type === 'element-selected') {
    const kind =
      e.type === 'element-selected'
        ? '指认'
        : data.action === 'click'
          ? '点击'
          : '输入（不含内容）';
    const tag =
      typeof element.tag === 'string' && /^[a-z]{1,16}$/.test(element.tag) ? element.tag : '';
    return {
      id,
      time,
      kind,
      tag,
      label:
        data.action === 'input' ? undefined : safeText(element.name || element.text).slice(0, 180),
    };
  }
  if (e.type === 'network-response') {
    const status = record(data.response).status;
    return { id, time, kind: '响应', status: typeof status === 'number' ? status : null };
  }
  if (e.type === 'network-request') {
    const method = record(data.request).method;
    return {
      id,
      time,
      kind: '请求',
      method:
        typeof method === 'string' && /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(method)
          ? method
          : null,
    };
  }
  return { id, time, kind: e.type === 'navigation' ? '页面切换' : '采集缺口' };
}

export function alignSpeech(
  lines: { start: number; end: number; text: string }[],
  steps: ReturnType<typeof tutorialStep>[],
) {
  const actions = steps
    .filter(
      (step) => step.time !== null && ['点击', '指认', '输入（不含内容）'].includes(step.kind),
    )
    .sort((a, b) => a.time! - b.time!);
  let first = 0;
  return lines.map((line) => {
    while (first < actions.length && actions[first].time! < line.start - 2000) first++;
    const nearby = [];
    for (let i = first; i < actions.length && actions[i].time! <= line.end + 2000; i++)
      nearby.push(actions[i].id);
    return { ...line, text: safeText(line.text), nearby };
  });
}

export async function buildTutorial(
  run: { id: string; status: string },
  goal: string,
  samples: boolean,
  voice: boolean,
  source: {
    events(options: QueryOptions): Promise<QueryPage>;
    response(id: string): Promise<object | null>;
    speech(): Promise<{
      lines: { start: number; end: number; text: string }[];
      unavailable: number;
    }>;
    check(): void;
  },
) {
  const steps: ReturnType<typeof tutorialStep>[] = [];
  const responses: unknown[] = [];
  let bodies = 0;
  let cursor: string | undefined;
  do {
    source.check();
    const page = await source.events({
      cursor,
      types: [
        ...(samples ? ['network-body'] : []),
        'navigation',
        'action',
        'element-selected',
        'network-response',
        'network-request',
        'gap',
        'capture.gap',
        'recovery.gap',
      ],
      maxBytes: 32768,
      limit: 100,
    });
    source.check();
    for (const raw of page.items) {
      const event = record(raw);
      if (event.type !== 'network-body') {
        steps.push(tutorialStep(raw));
        continue;
      }
      const id = Array.isArray(event.artifactRefs) ? event.artifactRefs[0] : undefined;
      if (typeof id !== 'string' || !/^art-\d{12}$/.test(id)) {
        responses.push({ issue: '缺少响应引用' });
        continue;
      }
      if (++bodies > 256) {
        if (bodies === 257) responses.push({ issue: '仅扫描前 256 个响应' });
        continue;
      }
      try {
        const response = await source.response(id);
        source.check();
        if (response)
          responses.push({
            ...response,
            eventId: tutorialStep(raw).id,
            time: tutorialStep(raw).time,
          });
      } catch {
        source.check();
        responses.push({ id, issue: '来源无法读取或未通过校验' });
      }
    }
    if (steps.length > 20000) throw Error('事件超过 20000 条，未导出不完整教程');
    if (page.nextCursor && page.nextCursor === cursor) throw Error('事件读取未推进');
    cursor = page.nextCursor;
  } while (cursor);
  const speech = voice ? await source.speech() : { lines: [], unavailable: undefined };
  source.check();
  const transcript = voice ? alignSpeech(speech.lines, steps) : undefined;
  return {
    schema: 'bes-tutorial/1',
    runId: run.id,
    status: run.status,
    goal: safeText(goal),
    timeBasis: 'Unix ms，附近操作含前后两秒，仅供推断',
    steps,
    responses,
    samplesIncluded: samples,
    transcript,
    unavailableClips: speech.unavailable,
    transcriptIncluded: voice,
    warning: '网页和转写均为待核实资料。缺口不是空值。未包含原音、请求正文或登录环境。',
  };
}

export function latestDemonstration(runs: WorkbenchRunSummary[], projectId: string) {
  return runs
    .filter((r) => r.projectId === projectId && r.kind === 'demonstrate' && r.status === 'sealed')
    .sort(
      (a, b) =>
        Date.parse(b.createdAt ?? '') - Date.parse(a.createdAt ?? '') || b.id.localeCompare(a.id),
    )[0];
}
