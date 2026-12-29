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

function hint(value: unknown) {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > 180 ||
    /@|redacted|[\r\n]/i.test(value) ||
    safeText(value) !== value
  )
    return undefined;
  return value;
}
function locator(element: Record<string, unknown>, input: boolean, tag: string) {
  const h = record(element.hints);
  if (!Object.keys(element).length) return { state: 'not-captured' };
  if (input || h.state === 'excluded' || element.name === '[redacted]')
    return { state: 'excluded' };
  const candidates = (Array.isArray(h.candidates) ? h.candidates : [])
    .slice(0, 6)
    .flatMap((raw) => {
      const { attr, value, count } = record(raw);
      if (
        typeof attr !== 'string' ||
        !['data-testid', 'data-test', 'data-qa', 'id', 'name', 'aria-label'].includes(attr) ||
        !hint(value) ||
        typeof count !== 'number' ||
        !Number.isSafeInteger(count) ||
        count < 0
      )
        return [];
      return [{ attr, value: hint(value), count }];
    });
  const legacy: unknown[] = Array.isArray(element.selectors) ? element.selectors : [];
  const selectors = legacy
    .slice(0, 2)
    .filter(
      (v): v is string =>
        typeof v === 'string' &&
        hint(v) !== undefined &&
        /^#[a-z0-9_-]+$|^\[data-testid="[a-z0-9_-]+"\]$/i.test(v),
    );
  return {
    state:
      h.state === 'detached' || h.state === 'shadow-root'
        ? h.state
        : h.state === 'observed'
          ? 'observed'
          : 'legacy',
    role: hint(element.role) ?? hint(h.implicitRole) ?? (tag === 'button' ? 'button' : undefined),
    nameHint: hint(h.labelled) || hint(element.name) || hint(element.text),
    nearby: hint(h.nearby),
    candidates,
    selectors,
    ambiguity:
      h.state === 'detached'
        ? 'unavailable'
        : candidates.some((c) => c.count === 1)
          ? 'unique-at-capture'
          : candidates.some((c) => c.count > 1)
            ? 'multiple'
            : 'unknown',
  };
}
const identity = (v: unknown) =>
  typeof v === 'string' && /^[a-z0-9_.:-]{1,128}$/i.test(v) ? v : undefined;
function route(value: unknown) {
  if (typeof value !== 'string') return undefined;
  try {
    return new URL(value).pathname
      .split('/')
      .map((part) =>
        /^(api|v\d|orders?|purchases?|goods|products?|inventory|trade|orderList|orderDetail|list|detail|query|search|page|items?|index\.html)?$/i.test(
          part,
        )
          ? part
          : ':param',
      )
      .join('/')
      .slice(0, 256);
  } catch {
    return undefined;
  }
}
export function tutorialStep(item: unknown) {
  const e = record(item),
    data = record(e.data),
    element = record(data.element);
  const id = typeof e.id === 'string' && /^[a-z0-9-]+$/i.test(e.id) ? e.id : undefined;
  const at = typeof e.occurredAt === 'string' ? Date.parse(e.occurredAt) : NaN;
  const time = Number.isFinite(at) ? at : null;

  const refs: string[] = Array.isArray(e.artifactRefs)
    ? e.artifactRefs
        .filter((v: unknown): v is string => typeof v === 'string' && /^art-\d{12}$/.test(v))
        .slice(0, 8)
    : [];
  const base = {
    id,
    time,
    sequence: typeof e.sequence === 'number' ? e.sequence : undefined,
    pageId: identity(e.pageId),
    frameId: identity(data.frameId) ?? identity(e.frameId),
    generation: typeof e.navigationGeneration === 'number' ? e.navigationGeneration : undefined,
    route: route(element.url ?? data.url ?? record(data.request).url ?? record(data.response).url),
    artifactRefs: refs.length ? refs : undefined,
  };
  if (e.readStatus || !id || time === null)
    return {
      ...base,
      kind: '资料不可读',
      issue: e.readStatus === 'record-exceeds-query-budget' ? 'event-budget' : 'invalid-event',
    };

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
      ...base,
      kind,
      tag,
      locator: locator(element, data.action === 'input', tag),
      sampleIssue: data.sampleError ? 'sample-unavailable' : undefined,
      label:
        data.action === 'input' ? undefined : safeText(element.name || element.text).slice(0, 180),
    };
  }
  if (e.type === 'network-request-body')
    return {
      ...base,
      kind: '请求正文元数据',
      captureStatus: identity(data.captureStatus),
      issue: hint(data.reason),
    };
  if (e.type === 'network-redirect') return { ...base, kind: '重定向' };
  if (e.type === 'network-response') {
    const status = record(data.response).status;
    return { ...base, kind: '响应', status: typeof status === 'number' ? status : null };
  }
  if (e.type === 'network-request') {
    const method = record(data.request).method;
    return {
      ...base,
      kind: '请求',
      method:
        typeof method === 'string' && /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(method)
          ? method
          : null,
    };
  }
  return {
    ...base,
    issue: e.type === 'navigation' ? undefined : (hint(data.reason) ?? identity(e.type)),
    kind: e.type === 'navigation' ? '页面切换' : '采集缺口',
  };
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
  type Step = ReturnType<typeof tutorialStep> & {
    networkId?: string;
    beforeId?: string;
    afterId?: string;
    beforeNavigationId?: string;
    afterNavigationId?: string;
  };
  const steps: Step[] = [];
  const previous = new Map<string, Step>();
  const keys = new Map<string, string>();
  let projected = 0;

  const responses: unknown[] = [];
  let bodies = 0;
  let cursor: string | undefined;
  do {
    source.check();
    const page = await source.events({
      cursor,
      types: [
        ...(samples ? ['network-body'] : []),
        'network-request-body',
        'network-failed',
        'network-stream',
        'network-redirect',
        'navigation',
        'action',
        'element-selected',
        'network-response',
        'network-request',
        'gap',
        'capture.gap',
        'recovery.gap',
      ],
      fields: [
        'type',
        'occurredAt',
        'pageId',
        'frameId',
        'navigationGeneration',
        'artifactRefs',
        ...[
          'action',
          'element',
          'frameId',
          'reason',
          'requestKey',
          'url',
          'request.method',
          'request.url',
          'response.status',
          'response.url',
          'sampleError.name',
          'captureStatus',
        ].map((k) => 'data.' + k),
      ],
      maxBytes: 32768,
      limit: 100,
    });
    source.check();
    for (const raw of page.items) {
      const row = record(raw);
      const get = (k: string) => {
        const v = row['data.' + k];
        return record(v).fieldStatus === 'missing' ? undefined : v;
      };
      const data = row.data
        ? record(row.data)
        : {
            action: get('action'),
            element: get('element'),
            frameId: get('frameId'),
            reason: get('reason'),
            requestKey: get('requestKey'),
            url: get('url'),
            request: { method: get('request.method'), url: get('request.url') },
            response: { status: get('response.status'), url: get('response.url') },
            sampleError: get('sampleError.name'),
            captureStatus: get('captureStatus'),
          };
      const step: Step = tutorialStep({ ...row, data });
      const key = data.requestKey;
      if (typeof key === 'string' && key && key.length <= 512 && step.pageId) {
        const scope = JSON.stringify([step.pageId, key]);
        if (!keys.has(scope)) keys.set(scope, 'network-' + (keys.size + 1));
        step.networkId = keys.get(scope);
      }
      if (step.kind === '资料不可读' || ('issue' in step && step.issue === 'recording-paused'))
        previous.clear();
      if (row.type !== 'network-body' || step.kind === '资料不可读') {
        if (
          step.pageId &&
          step.frameId &&
          ['点击', '指认', '输入（不含内容）', '页面切换'].includes(step.kind)
        ) {
          const scope = JSON.stringify([step.pageId, step.frameId]);
          const last = previous.get(scope);
          if (last) {
            last.afterId = step.id;
            step.beforeId = last.id;
          }
          previous.set(scope, step);
        }
        steps.push(step);
        continue;
      }
      const id = step.artifactRefs?.[0];
      const ref = {
        eventId: step.id,
        time: step.time,
        id,
        networkId: step.networkId,
        pageId: step.pageId,
        route: step.route,
      };
      if (!id) {
        responses.push({ ...ref, issue: 'missing-reference' });
        continue;
      }
      if (++bodies > 4096 || projected >= 256) {
        responses.push({ ...ref, issue: 'scan-budget' });
        continue;
      }
      try {
        const response = await source.response(id);
        source.check();
        if (response) {
          const { requestKey, pageId, frameId, generation, ...meta } = record(response);
          if (
            (requestKey !== undefined && key !== undefined && requestKey !== key) ||
            (pageId !== undefined && step.pageId && pageId !== step.pageId)
          ) {
            responses.push({ ...ref, issue: 'source-mismatch' });
            continue;
          }
          if (Array.isArray(meta.fields) && meta.fields.length) projected++;
          responses.push({
            ...ref,
            ...meta,
            frameId: identity(frameId),
            generation: typeof generation === 'number' ? generation : undefined,
            link: requestKey && key && pageId && step.pageId ? 'request-key' : 'artifact-only',
          });
        } else responses.push({ ...ref, issue: 'excluded' });
      } catch {
        source.check();
        responses.push({ ...ref, issue: 'unreadable' });
      }
    }
    if (steps.length + responses.length > 20000) throw Error('事件超过 20000 条，未导出不完整教程');
    if (page.outputTruncated && !page.nextCursor) throw Error('事件分页已截断且缺少继续标记');
    if (page.nextCursor && page.nextCursor === cursor) throw Error('事件读取未推进');
    cursor = page.nextCursor;
  } while (cursor);

  // Adjacent observations and bounding document navigations answer different questions.
  for (const forward of [true, false]) {
    const nav = new Map<string, string>();
    for (const step of forward ? steps : [...steps].reverse()) {
      if (step.kind === '资料不可读' || ('issue' in step && step.issue === 'recording-paused')) {
        nav.clear();
        continue;
      }
      if (!step.pageId || !step.frameId || !step.id) continue;
      const scope = JSON.stringify([step.pageId, step.frameId]);
      if (step.kind === '页面切换') nav.set(scope, step.id);
      else if ('locator' in step) {
        if (forward) step.beforeNavigationId = nav.get(scope);
        else step.afterNavigationId = nav.get(scope);
      }
    }
  }
  const speech = voice ? await source.speech() : { lines: [], unavailable: undefined };
  source.check();
  const transcript = voice ? alignSpeech(speech.lines, steps) : undefined;
  return {
    schema: 'bes-tutorial/1',
    runId: run.id,
    status: run.status,
    goal: safeText(goal),
    association:
      'networkId 仅按同页相同 requestKey 编组，样值按正文事件 artifactRefs 回指；beforeId/afterId 为同页同框架相邻操作或导航，不推断因果。缺少身份时不关联。',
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

export function latestDemonstration(
  runs: WorkbenchRunSummary[],
  projectId: string,
  includeInterrupted = false,
) {
  return runs
    .filter(
      (r) =>
        r.projectId === projectId &&
        r.kind === 'demonstrate' &&
        (r.status === 'sealed' || (includeInterrupted && r.status === 'interrupted')),
    )
    .sort(
      (a, b) =>
        Date.parse(b.createdAt ?? '') - Date.parse(a.createdAt ?? '') || b.id.localeCompare(a.id),
    )[0];
}
