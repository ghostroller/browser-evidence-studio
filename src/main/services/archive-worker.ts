import { parentPort, workerData } from 'node:worker_threads';
import { readArchive } from './archive-reader';
import type { ArchiveJob } from './archive-access';

if (!parentPort) throw Error('缺少归档读取通道');
parentPort.postMessage(readArchive(workerData as ArchiveJob));
