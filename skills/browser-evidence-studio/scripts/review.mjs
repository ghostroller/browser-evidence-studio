import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

/** @param {unknown} ok @param {string} message */
function check(ok, message) {
  if (!ok) throw new Error(message);
}
/** @param {unknown} value */
function words(value) {
  return typeof value === 'string' && !!value.trim();
}

/** @param {unknown} value @param {string[]} fields */
function shape(value, fields) {
  check(
    value &&
      typeof value === 'object' &&
      isDeepStrictEqual(Object.keys(value).sort(), fields.sort()),
    '记录字段不符',
  );
}

/** @param {string} path */
function read(path) {
  const bytes = readFileSync(path);
  return { bytes, data: JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')) };
}

function main() {
  const [mode, file, input, output, ...extra] = process.argv.slice(2);
  const draft = mode === 'init' || mode === 'blind';
  check(
    !extra.length &&
      file &&
      input &&
      (draft
        ? !output
        : (mode === 'save' || mode === 'verify') && (mode === 'save' ? !!output : !output)),
    '用法 init|blind 教程 新文件 / save 教程 草稿 新记录 / verify 教程 记录',
  );
  const { bytes, data: t } = read(file);
  check(
    t?.schema === 'bes-tutorial/1' &&
      t.status === 'sealed' &&
      words(t.runId) &&
      Array.isArray(t.steps) &&
      Array.isArray(t.responses),
    '需要已封存教程',
  );
  const speech = t.transcript === undefined && t.transcriptIncluded !== true ? [] : t.transcript;
  check(
    Array.isArray(speech) && !(t.transcriptIncluded === false && speech.length),
    '讲解状态不符',
  );
  const source = { runId: t.runId, sha256: createHash('sha256').update(bytes).digest('hex') };
  const lines = [];
  for (const line of speech) {
    check(
      Number.isSafeInteger(line?.start) &&
        Number.isSafeInteger(line.end) &&
        line.start <= line.end &&
        typeof line.text === 'string',
      '原句时间或文本无效',
    );
    lines.push({
      start: line.start,
      end: line.end,
      original: line.text,
      corrected: line.text,
      reason: '',
      evidence: [],
    });
  }
  const schema = 'bes-review/1';
  if (draft) {
    const result =
      mode === 'blind'
        ? { schema, source, mode, lines }
        : { schema, source, mode: 'review', lines, questions: [] };
    writeFileSync(input, JSON.stringify(result, null, 2), { flag: 'wx', mode: 0o600 });
    return;
  }
  const { data: r } = read(input);
  shape(r, ['schema', 'source', 'mode', 'lines', 'questions']);
  check(
    r.schema === schema &&
      r.mode === 'review' &&
      isDeepStrictEqual(r.source, source) &&
      Array.isArray(r.lines) &&
      r.lines.length === lines.length &&
      Array.isArray(r.questions),
    '教程身份或记录类型不符',
  );
  /** @param {unknown} refs @param {number} [self] */
  function evidence(refs, self) {
    if (!Array.isArray(refs) || !refs.length) throw new Error('缺少依据');
    for (const ref of refs) {
      check(words(ref), '引用格式错误');
      const match = /^\/(steps|responses|transcript)\/(0|[1-9]\d*)(\/.*)?$/.exec(ref);
      if (!match || (match[1] === 'transcript' && Number(match[2]) === self))
        throw new Error('需引用其他证据');
      let value = t;
      for (const key of ref.slice(1).split('/')) {
        check(
          value !== null &&
            typeof value === 'object' &&
            Object.hasOwn(value, key) &&
            (!Array.isArray(value) || /^(0|[1-9]\d*)$/.test(key)),
          '依据路径不存在',
        );
        value = value[key];
      }
      check(value !== null && value !== '', '依据为空');
    }
  }
  for (const [i, base] of lines.entries()) {
    const line = r.lines[i];
    shape(line, Object.keys(base));
    check(
      line.start === base.start && line.end === base.end && line.original === base.original,
      '原句或时间被修改',
    );
    if (line.corrected === base.original)
      check(isDeepStrictEqual(line, base), '未改句应保留初始值');
    else {
      check(
        words(base.original) && words(line.corrected) && words(line.reason),
        '缺少校正文或理由',
      );
      evidence(line.evidence, i);
    }
  }
  let pending = 0;
  for (const q of r.questions) {
    shape(q, ['question', 'impact', 'options', 'scope', 'evidence', 'answer']);
    check(
      words(q.question) &&
        words(q.impact) &&
        words(q.scope) &&
        Array.isArray(q.options) &&
        q.options.every(words) &&
        new Set(q.options.map((/** @type {string} */ s) => s.trim())).size === q.options.length &&
        q.options.length >= 2,
      '问题需要影响、范围和不同选项',
    );
    evidence(q.evidence);
    if (q.answer === null) {
      pending++;
      continue;
    }
    shape(q.answer, ['kind', 'text']);
    check(
      words(q.answer.text) &&
        (q.answer.kind === 'custom' ||
          (q.answer.kind === 'option' && q.options.includes(q.answer.text))),
      '确认内容无效',
    );
  }
  if (mode === 'save')
    writeFileSync(output, JSON.stringify(r, null, 2), { flag: 'wx', mode: 0o600 });
  console.log('结构及来源已核对，待确认问题数 ' + pending);
  if (pending) process.exitCode = 2;
}

try {
  main();
} catch (error) {
  console.error(
    error instanceof Error && error.constructor === Error && !('code' in error)
      ? error.message
      : '文件读写或 JSON 解析失败，请检查输入和新文件路径',
  );
  process.exitCode = 1;
}
