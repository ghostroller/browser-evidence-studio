import { expect, test } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

function fixture() {
  const cwd = mkdtempSync(join(tmpdir(), 'bes-review-'));
  const write = (name: string, value: unknown) =>
    writeFileSync(join(cwd, name), JSON.stringify(value));
  const read = (name: string) => readFileSync(join(cwd, name), 'utf8');
  const cli = (...args: string[]) =>
    spawnSync(
      process.execPath,
      [resolve('skills/browser-evidence-studio/scripts/review.mjs'), ...args],
      { cwd, encoding: 'utf8' },
    );
  const tutorial = {
    schema: 'bes-tutorial/1',
    runId: 'demo',
    status: 'sealed',
    steps: [{ id: 'a', kind: '点击', label: '筛选', locator: { nameHint: '筛选' } }],
    responses: [
      { eventId: 'b', networkId: 'network-1', fields: [{ path: '$.status', value: 'active' }] },
    ],
    transcript: [
      { start: 10, end: 20, text: '刷选', nearby: ['a'] },
      { start: 22, end: 30, text: '按状态' },
    ],
  };
  write('tutorial', tutorial);
  return { read, write, cli, tutorial };
}

test('校正可追溯，问题待答和两类确认独立留存', () => {
  const { read, write, cli, tutorial } = fixture();
  expect(cli('init', 'tutorial', 'draft').status).toBe(0);
  const base = JSON.parse(read('draft')) as { lines: Record<string, unknown>[] };
  expect(base.lines[0]).toMatchObject({ start: 10, end: 20, original: '刷选' });
  Object.assign(base.lines[0], {
    corrected: '筛选',
    reason: '后句与按钮和响应一致',
    evidence: ['/steps/0/locator/nameHint', '/responses/0/fields/0/value', '/transcript/1'],
  });
  const q = {
    question: '哪些状态需要保留？',
    impact: '影响行数',
    scope: '本任务列表',
    options: ['全部', '仅启用'],
    evidence: ['/transcript/1'],
    answer: null,
  };
  write('edit', { ...base, questions: [q] });
  expect(cli('save', 'tutorial', 'edit', 'pending').status).toBe(2);
  expect(cli('verify', 'tutorial', 'pending').status).toBe(2);
  for (const answer of [
    { kind: 'option', text: '全部' },
    { kind: 'custom', text: '仅停用' },
  ]) {
    write('edit', { ...base, questions: [{ ...q, answer }] });
    expect(cli('save', 'tutorial', 'edit', answer.kind).status).toBe(0);
    expect(cli('verify', 'tutorial', answer.kind).status).toBe(0);
    expect(read(answer.kind)).toContain(answer.text);
    expect(cli('save', 'tutorial', 'edit', answer.kind).status).toBe(1);
  }
  expect(read('tutorial')).toBe(JSON.stringify(tutorial));
  write('tutorial', { ...tutorial, steps: [] });
  expect(cli('verify', 'tutorial', 'custom').status).toBe(1);
});

test('拒绝漂移、无效引用及伪造选项', () => {
  const { read, write, cli } = fixture();
  cli('init', 'tutorial', 'draft');
  const base = JSON.parse(read('draft')) as { lines: Record<string, unknown>[] };
  for (const patch of [
    { start: 11 },
    { original: '改写' },
    { evidence: [] },
    { evidence: ['/steps/1'] },
    { evidence: ['/transcript/0/text'] },
    { evidence: ['/steps/0/constructor'] },
  ]) {
    write('edit', {
      ...base,
      lines: [
        { ...base.lines[0], corrected: '筛选', reason: '按钮', evidence: ['/steps/0'], ...patch },
        base.lines[1],
      ],
    });
    expect(cli('verify', 'tutorial', 'edit').status).toBe(1);
  }
  write('edit', {
    ...base,
    questions: [
      {
        question: '范围？',
        impact: '行数',
        scope: '本次',
        options: ['甲', '乙'],
        evidence: ['/steps/0'],
        answer: { kind: 'option', text: '丙' },
      },
    ],
  });
  expect(cli('verify', 'tutorial', 'edit').status).toBe(1);
});

test('盲测不接收确认文件，旧教程可无讲解', () => {
  const { read, write, cli, tutorial } = fixture();
  write('old', { ...tutorial, transcript: undefined, questions: ['外来答案'] });
  expect(cli('blind', 'old', 'result').status).toBe(0);
  expect(read('result')).not.toContain('外来答案');
  expect(JSON.parse(read('result'))).toMatchObject({ lines: [], mode: 'blind' });
  expect(cli('blind', 'old', 'result', 'new').status).toBe(1);
  expect(cli('verify', 'old', 'result').status).toBe(1);
});
