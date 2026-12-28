import { expect, test } from 'vitest';
import { parseHeader, resolveInputs } from '@/runner/script-inputs';
const source =
  '// ==BES==\n// @version 1\n// @param year {"type":"integer","required":true,"enum":[2024,2025]}\n// @param empty {"type":"string","default":"x"}\n// @param enabled {"type":"boolean","default":true}\n// @param count {"type":"number","minimum":0,"default":1}\n// ==/BES==\nthrow Error("never execute")';
test('static UTF-8 header, defaults and exact values', () => {
  const header = parseHeader(
    '\uFEFF#!/usr/bin/env node\r\n\r\n' + source.replaceAll('\n', '\r\n'),
  )!;
  const input = { count: 0, empty: '', enabled: false, year: 2025 };
  expect(resolveInputs(header, input, 'test').input).toEqual(input);
  expect(resolveInputs(header, { year: 2024 }, 'test').defaulted).toEqual([
    'empty',
    'enabled',
    'count',
  ]);
  for (const v of [
    {},
    { year: null },
    { year: '2024' },
    { year: 2026 },
    { ...input, count: -1 },
    { ...input, extra: 1 },
    null,
    [],
  ])
    expect(() => resolveInputs(header, v, 'test')).toThrow();
  expect(parseHeader('export function run(){}')).toBeNull();
  expect(() => parseHeader(source, 'run.js', 'legacy')).toThrow(/inputSchema/);
});
test.each([
  'run()\n' + source,
  source + '\n' + source,
  source.replace('version 1', 'version 2'),
  source.replace('year', 'constructor'),
  source.replace('year', 'empty'),
  source.replace('"type":"integer"', '"typ\\u0065":"integer","type":"integer"'),
  source.replace('2025', '2024'),
  source.replace('minimum', 'unknown'),
  source.replace('minimum":0', 'minimum":2'),
  source.replace('==/BES==', ''),
  source.replace('year', 'x'.repeat(32768)),
])('reject invalid header %#', (value) =>
  expect(() => parseHeader(value)).toThrow(/collect.mjs:\d+/),
);
