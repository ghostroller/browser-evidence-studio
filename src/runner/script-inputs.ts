import Ajv from 'ajv';
import { readFile } from 'node:fs/promises';
import { inputObject } from '../shared/input-json';
import { fingerprintInput } from './fingerprint';
type Field = {
  type: 'number' | 'integer' | 'boolean' | 'string';
  title?: string;
  description?: string;
  minimum?: number;
  maximum?: number;
  enum?: (string | number | boolean)[];
  default?: string | number | boolean;
};
function valid(field: Field, v: unknown) {
  return field.type === 'integer'
    ? Number.isSafeInteger(v)
    : field.type === 'number'
      ? Number.isFinite(v)
      : typeof v === field.type;
}
export function parseHeader(source: string, file = 'collect.mjs', legacy?: string) {
  const lines = source.replace(/^\uFEFF/, '').split('\n');
  let start = lines[0].startsWith('#!') ? 1 : 0;
  while (start < lines.length && !lines[start].trim()) start++;
  const properties: Record<string, Field> = {};
  const required: string[] = [];
  let version = false,
    name: string | undefined,
    open = false,
    end = false,
    bytes = 0;
  let i = 0;
  try {
    for (; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!open && !/^\/\/\s*==\/?BES==/.test(line)) continue;
      bytes += Buffer.byteLength(lines[i]) + (i === lines.length - 1 ? 0 : 1);
      if (bytes > 32768) throw Error('头部超过 32 KiB');
      if (!open) {
        if (i !== start || !/^\/\/\s*==BES==$/.test(line)) throw Error('BES 标记重复或错位');
        if (legacy !== undefined) throw Error('manifest.inputSchema 冲突');
        open = true;
        continue;
      }
      if (/^\/\/\s*==\/BES==$/.test(line)) {
        if (!version) throw Error('缺少 version');
        open = false;
        end = true;
        continue;
      }
      const match = line.match(/^\/\/\s*@(\w+)\s+(.+)$/);
      if (!match) throw Error('非法头部行');
      const [, tag, text] = match;
      if (tag === 'version' && !version && text === '1') {
        version = true;
        continue;
      }
      if (tag === 'name' && !name) {
        name = text;
        continue;
      }
      const param = text.match(/^([A-Za-z][A-Za-z0-9_]*)\s+(.+)$/);
      if (tag !== 'param' || !param) throw Error('未知或重复指令 @' + tag);
      const [, key, json] = param;
      if (key in properties || ['help', 'input', 'prototype'].includes(key))
        throw Error('重复或保留字段 ' + key);
      const { required: req = false, ...raw } = inputObject(json);
      const field = raw as Field;
      const { type, minimum, maximum, enum: choices } = field;
      if (
        typeof req !== 'boolean' ||
        !['string', 'boolean', 'number', 'integer'].includes(type) ||
        Object.keys(raw).some(
          (k) =>
            !['type', 'minimum', 'maximum', 'title', 'description', 'enum', 'default'].includes(k),
        ) ||
        [field.title, field.description].some((v) => v !== undefined && typeof v !== 'string') ||
        [minimum, maximum].some(
          (v) => v !== undefined && (!Number.isFinite(v) || !['integer', 'number'].includes(type)),
        ) ||
        (minimum !== undefined && maximum !== undefined && minimum > maximum)
      )
        throw Error(key + ' 属性或范围错误');
      const allowed = (v: unknown) =>
        valid(field, v) &&
        (minimum === undefined || Number(v) >= minimum) &&
        (maximum === undefined || Number(v) <= maximum);
      if (
        choices !== undefined &&
        (!Array.isArray(choices) ||
          !choices.length ||
          new Set(choices).size !== choices.length ||
          !choices.every(allowed))
      )
        throw Error(key + ' enum 错误');
      if (
        field.default !== undefined &&
        (req || !allowed(field.default) || (choices && !choices.includes(field.default)))
      )
        throw Error(key + ' default 错误');
      if (req) required.push(key);
      properties[key] = field;
    }
    if (open) {
      i--;
      throw Error('缺少 ==/BES==');
    }
  } catch (error) {
    throw Error(file + ':' + (i + 1) + ' ' + String(error));
  }
  return end
    ? {
        version: 1,
        name,
        schema: { type: 'object', properties, required, additionalProperties: false },
      }
    : null;
}
export type Header = NonNullable<ReturnType<typeof parseHeader>>;
export async function readHeader(file: string, legacy?: string) {
  return parseHeader(
    new TextDecoder('utf8', { fatal: true }).decode(await readFile(file)),
    file,
    legacy,
  );
}
export function resolveInputs(header: Header, value: unknown, source: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('需要参数对象');
  const data: Record<string, unknown> = { ...value };
  const defaulted: string[] = [];
  const { properties, required } = header.schema;
  for (const key of Object.keys(data))
    if (!Object.hasOwn(properties, key)) throw Error('未知参数 ' + key);
  for (const [key, f] of Object.entries(properties)) {
    if (!Object.hasOwn(data, key)) {
      if (required.includes(key)) throw Error(key + ' 必填，请选择' + (f.title || key));
      if (f.default === undefined) continue;
      data[key] = f.default;
      defaulted.push(key);
    }
    if (!valid(f, data[key])) throw Error(key + ' 需要 ' + f.type);
  }
  const input = Object.fromEntries(
    Object.keys(data)
      .sort()
      .map((k) => [k, data[k]]),
  );
  const ajv = new Ajv({ strict: true, allErrors: true });
  const validate = ajv.compile(header.schema);
  if (!validate(input))
    throw Error(
      validate.errors
        ?.map((e) => e.instancePath + ' ' + e.message + ' ' + JSON.stringify(e.params))
        .join(', '),
    );
  return {
    protocol: header.version,
    source,
    defaulted,
    input,
    inputSha256: fingerprintInput(input),
  };
}
