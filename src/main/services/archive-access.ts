import { Worker } from 'node:worker_threads';
import path from 'node:path';
import {
  archiveFilters,
  archiveFormats,
  type ArchiveRequest,
  type ArchiveResponse,
} from '@/contracts/archive';
import { dailySummary } from '@/runner/result-archive';
import { ensure } from '@/shared/errors';
import type { ValidationRecord } from './validation-lifecycle';

export interface ArchiveJob extends ArchiveRequest {
  root: string;
  destination?: string;
  summary: NonNullable<ReturnType<typeof dailySummary>>;
  preview?: unknown;
  samples?: unknown;
}

const index = (value: number) => Number.isSafeInteger(value) && value >= 0;

export function archiveJob(
  root: string,
  validations: readonly ValidationRecord[],
  { ref, action }: ArchiveRequest,
): ArchiveJob {
  ensure(
    ref && typeof ref.id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(ref.id),
    '无效的归档编号',
  );
  const matches = validations.filter((v) => v.id === ref.id);
  const record = matches[0];
  const report = record?.result;
  const binding = report?.executionBinding;
  const summary = dailySummary(report?.output, ref.id, ref.projectId);
  ensure(
    matches.length === 1 &&
      record.projectId === ref.projectId &&
      record.runId === ref.runId &&
      record.profileId === ref.profileId &&
      report &&
      summary &&
      report.inputSha256 === summary.inputHash &&
      report.fingerprintBefore.sha256 === summary.version &&
      ref.version === summary.version &&
      ref.inputHash === summary.inputHash &&
      binding?.executionId === ref.executionId &&
      (!binding ||
        (binding.projectId === ref.projectId &&
          binding.codeFingerprint === ref.version &&
          binding.inputFingerprint === ref.inputHash &&
          binding.mode === record.executionMode &&
          binding.environmentRef.endsWith('/' + ref.profileId))),
    '归档与本次运行的身份不一致',
    409,
  );
  ensure(
    action &&
      ((action.kind === 'rows' &&
        index(action.page) &&
        (action.issuePage === undefined || index(action.issuePage)) &&
        action.page <= summary.records &&
        typeof action.search === 'string' &&
        action.search.length <= 256 &&
        (action.dataset === null ||
          (typeof action.dataset === 'string' && action.dataset.length <= 128)) &&
        archiveFilters.includes(action.filter) &&
        (action.relatedTo === undefined || index(action.relatedTo))) ||
        (action.kind === 'export' && archiveFormats.includes(action.format)) ||
        (action.kind === 'image' &&
          index(action.ordinal) &&
          typeof action.digest === 'string' &&
          /^[a-f0-9]{64}$/.test(action.digest))),
    '无效的归档操作',
  );
  const output = report.output;
  ensure(output && typeof output === 'object', '归档与本次运行的身份不一致', 409);
  return {
    root: path.join(root, 'daily-results'),
    ref,
    action,
    summary,
    preview: 'preview' in output ? output.preview : undefined,
    samples: 'samples' in output ? output.samples : undefined,
  };
}

/** A new read-only connection per request. Scanning JSON never runs on the UI or main thread. */
function runArchiveJob(job: ArchiveJob): Promise<ArchiveResponse> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(import.meta.dirname, 'archive-worker.js'), {
      workerData: job,
    });
    let response: ArchiveResponse | undefined;
    worker.once('message', (value: ArchiveResponse) => {
      response = value;
    });
    let failure: Error | undefined;
    worker.once('error', (error) => {
      failure = error;
    });
    worker.once('exit', (code) => {
      if (failure) reject(failure);
      else if (code === 0 && response) resolve(response);
      else reject(Error('归档处理未完成，请重试。'));
    });
  });
}

/** One desktop owns its queue. Keep at most two scans and the latest waiting request of each kind. */
export class ArchiveQueue {
  private exporting = false;
  private active = 0;
  private closing = false;
  private workers = new Set<Promise<ArchiveResponse>>();
  private pending = new Map<string, { start: () => void; cancel: () => void }>();
  constructor(private readonly run = runArchiveJob) {}
  private async start(job: ArchiveJob) {
    ensure(!this.closing, '归档队列正在关闭');
    const worker = this.run(job);
    this.workers.add(worker);
    try {
      return await worker;
    } finally {
      this.workers.delete(worker);
    }
  }
  async close() {
    this.closing = true;
    for (const request of this.pending.values()) request.cancel();
    this.pending.clear();
    const results = await Promise.allSettled(this.workers);
    const errors = results.flatMap((result) =>
      result.status === 'rejected' ? [result.reason] : [],
    );
    if (errors.length) throw new AggregateError(errors, '归档处理未完成', { cause: errors[0] });
  }
  async export(
    job: ArchiveJob,
    choose: () => Promise<string | undefined>,
  ): Promise<ArchiveResponse> {
    ensure(!this.closing, '归档队列正在关闭');
    ensure(!this.exporting && job.action.kind === 'export', '请等待上一次导出结束');
    this.exporting = true;
    try {
      const destination = await choose();
      if (!destination || this.closing)
        return { kind: 'export', format: job.action.format, directory: null };
      return await this.start({ ...job, destination });
    } finally {
      this.exporting = false;
    }
  }
  submit(job: ArchiveJob): Promise<ArchiveResponse> {
    ensure(!this.closing, '归档队列正在关闭');
    ensure(job.action.kind !== 'export', '导出需要选择保存位置');
    return new Promise((resolve, reject) => {
      const kind = job.action.kind;
      const start = () => {
        this.active++;
        void this.start(job)
          .then(resolve, reject)
          .finally(() => {
            this.active--;
            for (const [key, next] of this.pending) {
              this.pending.delete(key);
              next.start();
              break;
            }
          });
      };
      if (this.active < 2) return start();
      this.pending.get(kind)?.cancel();
      this.pending.set(kind, {
        start,
        cancel: () =>
          reject(Error(this.closing ? '归档队列正在关闭' : '已有更新的归档请求，请重试。')),
      });
    });
  }
}
