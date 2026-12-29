import { parentPort, workerData } from 'node:worker_threads';
import { readArchive } from './archive-reader';
import { exportArchive } from './archive-export';
import type { ArchiveJob } from './archive-access';

if (!parentPort) throw Error('缺少归档读取通道');
const job = workerData as ArchiveJob;
parentPort.postMessage(job.action.kind === 'export' ? exportArchive(job) : readArchive(job));
