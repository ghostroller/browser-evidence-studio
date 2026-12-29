import { z } from 'zod';
import { digest, id, object } from './transport.ts';

const key = z.string().regex(/^[A-Za-z0-9_.:-]{1,200}$/);
const url = z
  .url({ protocol: /^https?$/ })
  .max(4096)
  .refine((v) => {
    const value = URL.parse(v);
    return !!value && !value.username && !value.password && /^https?:\/\//.test(v);
  });
const selector = z.string().min(1).max(4096);
const command = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('navigate'), url }),
  z.strictObject({ type: z.literal('click'), selector }),
  z.strictObject({ type: z.literal('fill'), selector, value: z.string() }),
  z.strictObject({ type: z.literal('select'), selector, value: z.string() }),
  z.strictObject({ type: z.literal('press'), key: z.string().min(1).max(80) }),
  z.strictObject({ type: z.literal('scroll'), x: z.number(), y: z.number() }),
]);
const lease = { projectId: id, sessionId: id, profileId: id, leaseEpoch: z.int().positive() };
const target = { ...lease, pageId: id, targetId: id, generation: z.int().nonnegative() };
export const browser = {
  pages: lease,
  snapshot: { ...target, maxBytes: z.int().min(512).max(16000).optional() },
  events: { ...target, afterSequence: z.int().nonnegative().optional() },
  screenshot: target,
  debugStop: lease,
  action: {
    ...target,
    stepId: z
      .string()
      .regex(/^[A-Za-z0-9_.-]{1,80}$/)
      .refine((v) => v !== 'attached'),
    command,
    idempotencyKey: key,
  },
  createPage: { ...target, startUrl: url, idempotencyKey: key },
  execute: {
    ...target,
    executionMode: z.enum(['current-page-test', 'from-start-validation']),
    materialRevisionId: id,
    materialContentHash: digest,
    input: object,
    runId: id.optional(),
    startUrl: url.optional(),
    idempotencyKey: key,
  },
  stop: { ...target, runId: id, idempotencyKey: key },
};

const execution = { projectId: id, executionId: id };
export const assess = { ...execution, idempotencyKey: key };
const budget = {
  maxBytes: z.int().min(1024).max(28672).optional(),
  limit: z.int().min(1).max(100).optional(),
  cursor: z.string().min(1).max(4096).optional(),
};
const dataset = { ...execution, attemptId: id, datasetId: id, ...budget };
const field = z.string().min(1).max(128);
export const results = {
  execution,
  executionItems: { ...execution, ...budget, collection: z.enum(['steps', 'datasets']) },
  datasetBatches: dataset,
  datasetRecords: {
    ...dataset,
    batchId: id,
    fields: z.array(field).min(1).max(64).optional(),
    entity: z
      .strictObject({ field, equals: z.union([z.string(), z.number(), z.boolean(), z.null()]) })
      .optional(),
  },
  executionReports: { ...execution, ...budget },
  executionReport: { ...execution, reportId: id },
  executionReportItems: {
    ...execution,
    reportId: id,
    collection: z.enum(['requirements', 'datasets']),
    ...budget,
  },
};
export const tutorialRead = {
  projectId: id,
  runId: id,
  binding: digest,
  section: z.enum(['summary', 'steps', 'responses', 'transcript']),
  cursor: z.string().min(1).max(200).optional(),
  limit: z.int().min(1).max(100).optional(),
};
export const deliver = {
  projectId: id,
  profileId: id,
  runId: id.nullable(),
  binding: digest,
  source: z
    .string()
    .min(1)
    .max(1024 * 1024),
  idempotencyKey: key,
};
export type Input<S extends z.ZodRawShape> = z.output<z.ZodObject<S>>;
