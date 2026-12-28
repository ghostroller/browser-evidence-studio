import React, { useState, useRef, useEffect } from 'react';
import { useWorkbenchClient } from '../lib/workbench-client';
import { Button } from './ui/button';
import type { WorkbenchRunSummary } from '@/contracts/workbench-state';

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
export function Microphone({ runId }: { runId?: string }) {
  const client = useWorkbenchClient();
  const [status, setStatus] = useState('');
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    setLive(false);
    setBusy(false);
    setStatus('');
    return () => {
      generation.current++;
      const r = recorder.current;
      recorder.current = null;
      if (r && r.state !== 'inactive') r.stop();
      r?.stream.getTracks().forEach((t) => t.stop());
    };
  }, [runId]);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!runId) return;
    let valid = true;
    setNotice('检查离线转写配置中…');
    void client.call('speechStatus', {}).then(
      (missing) => {
        if (valid)
          setNotice(
            missing.length
              ? '缺少 ' + missing.join('、') + '，可先录音，稍后补转。'
              : '离线转写文件已就绪',
          );
      },
      () => {
        if (valid) setNotice('无法检查转写配置，可先录音。');
      },
    );
    return () => {
      valid = false;
    };
  }, [runId, client]);
  async function begin() {
    if (!runId || busy || recorder.current) return;
    const current = generation.current;
    setBusy(true);
    setStatus('');
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (current !== generation.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const r = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });
      const chunks: Blob[] = [];
      let bytes = 0;
      r.ondataavailable = (e) => {
        chunks.push(e.data);
        bytes += e.data.size;
        if (bytes >= 60 * 1024 * 1024 && r.state === 'recording') r.stop();
      };
      const at = Date.now();
      r.onstop = async () => {
        r.stream.getTracks().forEach((t) => t.stop());
        if (current === generation.current) {
          recorder.current = null;
          setLive(false);
          setStatus('保存原音并离线转写中…');
        }
        try {
          const audio = await new Blob(chunks).arrayBuffer();
          const result = await client.call('narration', { runId, clip: { at, audio } });
          if (current === generation.current)
            setStatus(
              result.unavailable
                ? '原音已保存，' + result.unavailable + ' 段未转写。请在运行摘要补转。'
                : '原音与转写已分开保存',
            );
        } catch {
          if (current === generation.current)
            setStatus('未能确认原音保存，请保留窗口并检查磁盘和录制状态。');
        } finally {
          if (current === generation.current) setBusy(false);
        }
      };
      r.start(1000);
      recorder.current = r;
      setLive(true);
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop());
      if (current === generation.current) {
        setBusy(false);
        setStatus(String(e));
      }
    }
  }
  if (!runId) return null;
  return (
    <>
      <Button
        disabled={busy && !live}
        title="可选，仅本机保存。请勿口述密码、验证码或其他凭据。"
        onClick={() => {
          if (live) {
            if (recorder.current?.state === 'recording') recorder.current.stop();
          } else void begin();
        }}
      >
        {live ? '● 停止讲解' : '录制讲解'}
      </Button>
      <small>{notice}</small>
      {status && <small role="status">{status}</small>}
    </>
  );
}

export function Tutorial({ run }: { run: WorkbenchRunSummary }) {
  const client = useWorkbenchClient();
  const [pending, setPending] = useState(false);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [voice, setVoice] = useState(true);
  const [samples, setSamples] = useState(true);
  const [goal, setGoal] = useState(safeText(run.objective));
  const round = useRef(0);
  useEffect(
    () => () => {
      round.current++;
    },
    [],
  );
  const [speech, setSpeech] = useState('');
  async function retrySpeech() {
    const token = ++round.current;
    setPending(true);
    setPreview('');
    setError('');
    setSpeech('正在检查并补转原音…');
    try {
      const result = await client.call('narration', { runId: run.id, retry: true });
      if (token !== round.current) return;
      setSpeech(
        !result.total
          ? '未找到已保存的讲解片段。'
          : result.unavailable
            ? result.unavailable +
              ' 段未转写。' +
              (result.missing.length
                ? '请配置 ' + result.missing.join('、') + ' 后重启再试。'
                : '请检查原音和本机转写工具后重试。')
            : result.total + ' 段转写可读，请重新预览教程。',
      );
    } catch {
      if (token === round.current) setSpeech('无法读取讲解目录，请检查录制及本机文件权限。');
    } finally {
      if (token === round.current) setPending(false);
    }
  }
  async function prepare() {
    const token = ++round.current;
    setPending(true);
    setError('');
    setPreview('');
    try {
      const steps: ReturnType<typeof tutorialStep>[] = [];
      const responses: unknown[] = [];
      let bodies = 0;
      let cursor: string | undefined;
      do {
        const page = await client.call('events', {
          runId: run.id,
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
        if (token !== round.current) return;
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
            const response = await client.call('tutorialResponse', { runId: run.id, id });
            if (token !== round.current) return;
            if (response)
              responses.push({
                ...response,
                eventId: tutorialStep(raw).id,
                time: tutorialStep(raw).time,
              });
          } catch {
            responses.push({ id, issue: '来源无法读取或未通过校验' });
          }
        }
        if (steps.length > 20000) throw Error('事件超过 20000 条，未导出不完整教程');
        if (page.nextCursor && page.nextCursor === cursor) throw Error('事件读取未推进');
        cursor = page.nextCursor;
      } while (cursor);
      const speech = voice
        ? await client.call('narration', { runId: run.id })
        : { lines: [], unavailable: undefined };
      if (token !== round.current) return;
      const transcript = voice ? alignSpeech(speech.lines, steps) : undefined;
      if (speech.unavailable)
        setError(
          '有 ' +
            speech.unavailable +
            ' 段讲解暂时无法读取。原音不随教程导出，转写完成后请重新预览。',
        );
      setPreview(
        JSON.stringify(
          {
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
          },
          null,
          2,
        ),
      );
    } catch (e) {
      if (token === round.current) setError(String(e));
    } finally {
      if (token === round.current) setPending(false);
    }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([preview], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tutorial-' + run.id + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  return (
    <section className="action-stack">
      <h3>离线教程</h3>
      <label>
        <input
          type="checkbox"
          disabled={pending}
          checked={samples}
          onChange={(e) => {
            setSamples(e.target.checked);
            setPreview('');
          }}
        />
        包含订单接口结构及已核对原件的样值（每组至多三行）
      </label>
      <label>
        业务目标（请说明独立运行的起点，不要填写登录凭据）
        <textarea
          disabled={pending}
          value={goal}
          onChange={(e) => {
            setGoal(e.target.value);
            setPreview('');
          }}
        />
      </label>
      <label>
        <input
          type="checkbox"
          disabled={pending}
          checked={voice}
          onChange={(e) => {
            setVoice(e.target.checked);
            setPreview('');
          }}
        />
        包含讲解文字与附近操作
      </label>
      <Button disabled={pending} onClick={() => void retrySpeech()}>
        补转未完成的讲解
      </Button>
      {speech && <p role="status">{speech}</p>}
      <Button disabled={pending} onClick={() => void prepare()}>
        {pending ? '正在读取…' : '预览教程'}
      </Button>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <p>请核对全部文字，排除敏感信息。离线副本不能通过撤销授权收回。</p>
          <pre style={{ maxHeight: 280, overflow: 'auto' }}>{preview}</pre>
          <Button onClick={download}>下载已预览的教程 JSON</Button>
        </>
      )}
      <details>
        <summary>如何注册 BES Skill</summary>
        <p>
          将仓库 skills/browser-evidence-studio 整个目录放入外部 Agent 的技能目录（Codex 可用
          ~/.agents/skills/），保留 references。新建会话，确认能找到
          browser-evidence-studio。仅提供已检查的教程文件，要求生成独立 Puppeteer
          脚本。在线补查需另行授权。
        </p>
      </details>
    </section>
  );
}
