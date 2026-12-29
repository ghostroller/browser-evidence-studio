import React, { useState, useRef, useEffect } from 'react';
import { useWorkbenchClient } from '../lib/workbench-client';
import { Button } from './ui/button';
import type { WorkbenchRunSummary } from '@/contracts/workbench-state';

import { buildTutorial, safeText } from '@/shared/tutorial';
export { safeText, tutorialStep, alignSpeech } from '@/shared/tutorial';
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
              ? '可先录音，稍后补转。缺少 ' + missing.join('、')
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
      <small className="speech-note" title={notice}>
        {notice.split('缺少 ')[0]}
      </small>
      {status && <small role="status">{status}</small>}
    </>
  );
}

export function TutorialIdentity({ run }: { run: WorkbenchRunSummary }) {
  const started = Date.parse(run.createdAt ?? '');
  return (
    <p className="hint">
      {Number.isFinite(started) ? (
        <time dateTime={run.createdAt}>{new Date(started).toLocaleString('zh-CN')} 开始</time>
      ) : (
        '开始时间未知'
      )}
      {run.projectId && (
        <>
          {' '}
          · 项目 <code>{run.projectId}</code>
        </>
      )}
      <br />
      录制 <code>{run.id}</code>
    </p>
  );
}

export function Tutorial({ run }: { run: WorkbenchRunSummary }) {
  return <TutorialEditor key={JSON.stringify([run.projectId, run.id, run.status])} run={run} />;
}

function TutorialEditor({ run }: { run: WorkbenchRunSummary }) {
  const client = useWorkbenchClient();
  const [pending, setPending] = useState(false);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [voice, setVoice] = useState(true);
  const [samples, setSamples] = useState(true);
  const [goal, setGoal] = useState(safeText(run.objective));
  const round = useRef(0);
  useEffect(() => {
    setPending(false);
    setPreview('');
    setSpeech('');
    setError('');
    return () => {
      round.current++;
    };
  }, [client]);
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
      const tutorial = await buildTutorial(run, goal, samples, voice, {
        events: (options) => client.call('events', { ...options, runId: run.id }),
        response: (id) => client.call('tutorialResponse', { runId: run.id, id }),
        speech: () => client.call('narration', { runId: run.id }),
        check() {
          if (token !== round.current) throw Error('已切换录制');
        },
      });
      if (token !== round.current) return;
      if (tutorial.unavailableClips)
        setError(
          '有 ' +
            tutorial.unavailableClips +
            ' 段讲解暂时无法读取。原音不随教程导出，转写完成后请重新预览。',
        );
      setPreview(JSON.stringify(tutorial, null, 2));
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
    <section className="tutorial-editor">
      <div className="tutorial-options">
        <h3>离线教程</h3>
        <TutorialIdentity run={run} />
        {run.status === 'interrupted' && (
          <p role="alert">这次示范已中断。只能导出可读部分，请核对缺口后再分享。</p>
        )}
        <p>以下选择仅适用于离线文件，不会改变在线授权。仅分享已核对的文件。</p>

        <label>
          业务目标与起点（请勿填写登录凭据）
          <textarea
            rows={4}
            placeholder="例如，从订单列表开始，汇总上周已完成的订单。"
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
            checked={samples}
            onChange={(e) => {
              setSamples(e.target.checked);
              setPreview('');
            }}
          />
          包含订单接口结构及已核对原件的样值（每组至多三行）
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
        <Button variant="default" disabled={pending} onClick={() => void prepare()}>
          {pending ? '正在读取…' : '预览教程'}
        </Button>
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="tutorial-output">
        <h3>导出内容</h3>
        {!preview && <p>选择要分享的内容，点击“预览教程”核对文件。原音不会导出。</p>}
        {preview && (
          <>
            <p>请核对全部文字，排除敏感信息。离线副本不能通过撤销授权收回。</p>
            <pre tabIndex={0} aria-label="教程 JSON">
              {preview}
            </pre>
            <Button variant="default" onClick={download}>
              下载已预览的教程 JSON
            </Button>
          </>
        )}
        <details>
          <summary>如何注册 BES Skill</summary>
          <p>
            打开“连接信息”查看 Skill 路径。将 browser-evidence-studio 整个目录放入外部 Agent
            的技能目录（Codex 可用 ~/.agents/skills/），保留 references。新建会话，确认能找到
            browser-evidence-studio。请 Agent 先读已核对的教程文件，确认需求后生成独立 Puppeteer
            脚本。在线补查需另行授权。
          </p>
        </details>
      </div>
    </section>
  );
}
