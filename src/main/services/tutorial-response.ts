import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import type { EvidenceReader } from '@/evidence/reader';

const containers = new Set([
  'data',
  'result',
  'list',
  'rows',
  'items',
  'orders',
  'order',
  'records',
  'details',
  'products',
  'goods',
  'pagination',
  'pageInfo',
]);
const numeric = new Set([
  'page',
  'pageSize',
  'pageNum',
  'currentPage',
  'total',
  'totalCount',
  'totalPages',
  'amountCents',
  'price',
  'amount',
  'quantity',
  'stock',
  'count',
  'paidAmount',
  'unitPrice',
]);
const labels = new Set([
  'id',
  'orderId',
  'orderNo',
  'orderSn',
  'orderNumber',
  'sku',
  'productId',
  'name',
  'title',
  'productName',
  'goodsName',
  'status',
  'trackingId',
  'imageOrderId',
  'createdAt',
  'orderStatus',
]);
const restricted =
  /password|passcode|passwd|authorization|bearer|cookie|token|secret|credential|api[_-]?key|sessionid|密码|口令|验证码|密钥|https?:|@|[a-z0-9+/_=-]{24,}/i;

export function orderProjection(value: unknown) {
  const fields: Array<{ path: string; value: string | number | boolean | null }> = [];
  let truncated = false,
    excluded = false;
  const emptyContainers: string[] = [];
  function visit(current: unknown, prefix: string, depth: number) {
    if (depth > 8 || fields.length + emptyContainers.length >= 60) {
      truncated = true;
      return;
    }
    if (Array.isArray(current)) {
      if (!current.length) emptyContainers.push(prefix);
      if (current.length > 3) truncated = true;
      current.slice(0, 3).forEach((entry, i) => visit(entry, prefix + '[' + i + ']', depth + 1));
      return;
    }
    if (!current || typeof current !== 'object') {
      excluded = true;
      return;
    }
    for (const [key, v] of Object.entries(current)) {
      if (fields.length + emptyContainers.length >= 60) {
        truncated = true;
        return;
      }
      const path = prefix + '.' + key;
      if (containers.has(key)) {
        if (v === null) fields.push({ path, value: null });
        else visit(v, path, depth + 1);
        continue;
      }
      const before = fields.length;
      if (
        (numeric.has(key) || ['hasNext', 'hasMore', 'complete'].includes(key)) &&
        (v === null || v === '')
      )
        fields.push({ path, value: v });
      if (
        numeric.has(key) &&
        ((typeof v === 'number' && Number.isFinite(v)) ||
          (typeof v === 'string' && /^-?\d{1,16}(\.\d{1,6})?$/.test(v)))
      )
        fields.push({ path, value: v });
      if (
        labels.has(key) &&
        (v === null ||
          (typeof v === 'number' && Number.isSafeInteger(v)) ||
          (typeof v === 'string' && v.length <= 100 && !restricted.test(v) && v !== '[redacted]'))
      )
        fields.push({ path, value: v });
      if (['hasNext', 'hasMore', 'complete'].includes(key) && typeof v === 'boolean')
        fields.push({ path, value: v });
      if (fields.length === before) excluded = true;
    }
  }
  visit(value, '$', 0);
  return { fields, truncated, excluded, emptyContainers };
}

export async function tutorialResponse(reader: EvidenceReader, runId: string, id: string) {
  const artifact = await reader.artifactMetadata(id);
  if (artifact.kind !== 'response-body') throw Error('Invalid response reference');
  if (!/json/i.test(artifact.mediaType))
    return {
      id,
      captureStatus: artifact.captureStatus,
      issue: artifact.captureStatus === 'complete' ? 'excluded' : artifact.captureStatus,
    };
  const source = artifact.source;
  if (
    !source ||
    typeof source !== 'object' ||
    source.recordingId !== runId ||
    typeof source.url !== 'string'
  )
    throw Error('Response scope unavailable');
  if (source.url === '[redacted]')
    return { id, issue: 'excluded', captureStatus: artifact.captureStatus };
  const url = new URL(source.url);
  if (
    !/\b(orders?|purchases?|goods|products?|inventory|trade|orderList|orderDetail)\b/i.test(
      url.pathname,
    )
  )
    return null;
  const route = url.pathname
    .split('/')
    .map((s) =>
      /^(api|v\d|orders?|purchases?|goods|products?|inventory|trade|orderList|orderDetail|list|detail|query|search|page|items?)?$/i.test(
        s,
      )
        ? s
        : ':param',
    )
    .join('/');
  const queryKeys = [...new Set(url.searchParams.keys())].filter((k) =>
    ['page', 'pageNum', 'pageSize', 'offset', 'limit', 'cursor', 'orderId', 'status'].includes(k),
  );
  const ref = {
    id,
    requestKey: source.requestKey,
    pageId: source.pageId,
    frameId: source.frameId,
    generation: source.navigationGeneration,
    route,
    queryKeys,
    captureStatus: artifact.captureStatus,
    sha256: artifact.sha256,
  };
  if (artifact.captureStatus !== 'complete') return { ...ref, issue: artifact.captureStatus };
  if (artifact.capturedBytes > 2 * 1024 * 1024) return { ...ref, issue: '超过样值读取预算' };
  const checked = await reader.artifactFile(id);
  const data = await readFile(checked.path);
  if (createHash('sha256').update(data).digest('hex') !== artifact.sha256)
    throw Error('Artifact changed');
  return {
    ...ref,
    ...orderProjection(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data))),
  };
}
