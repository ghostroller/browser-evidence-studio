import { useWorkbenchClient } from '../lib/workbench-client';
import React, { useEffect, useState } from 'react';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { NativeSelect } from './ui/native-select';
import { Label } from './ui/label';

/** Plain scalar schemas get ordinary controls; complex schemas retain exact JSON. */
type Property = {
  type: string;
  title?: string;
  description?: string;
  minimum?: number;
  maximum?: number;
  enum?: unknown[];
  default?: unknown;
  oneOf?: unknown;
  anyOf?: unknown;
  $ref?: unknown;
};
type Schema = { type?: string; properties?: Record<string, Property>; required?: string[] };
import { inputObject } from '../../shared/input-json';
export function WorkflowInputs({
  projectId,
  directory,
  value,
  onChange,
  review,
  ready,
}: {
  projectId: string;
  directory?: string;
  value: string;
  onChange(value: string): void;
  review?: (source: string, trigger: HTMLButtonElement) => void;
  ready?: (identity: string, fingerprint?: string, protocol?: number) => void;
}) {
  const client = useWorkbenchClient();
  const [schema, setSchema] = useState<Schema | null>(null),
    [sourceText, setSourceText] = useState<string>(),
    [error, setError] = useState(''),
    [kind, setKind] = useState<'standalone' | 'workflow'>(),
    [revision, refresh] = useState(0),
    [name, setName] = useState<string>();
  useEffect(() => {
    let alive = true;
    setSchema(null);
    setSourceText(undefined);
    setKind(undefined);
    setName(undefined);
    setError('');
    ready?.('');
    if (projectId && directory)
      void client
        .call('workflowInputSchema', { projectId, directory })
        .then((result) => {
          if (!alive) return;
          setSchema(result.schema as Schema | null);
          setSourceText(result.sourceText);
          setName(result.name);
          setKind(result.entryKind);
          ready?.(
            JSON.stringify([projectId, directory, result.scriptFingerprint]),
            result.scriptFingerprint,
            result.protocol,
          );
        })
        .catch((e) => {
          if (alive) setError(String(e));
        });
    return () => {
      alive = false;
    };
  }, [projectId, directory, revision, ready, client]);
  let data: Record<string, unknown> | undefined,
    invalid = '';
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = inputObject(value);
  } catch (e) {
    invalid = String(e);
  }
  const input = data ?? {};
  const entries = Object.entries(schema?.properties ?? {});
  const supported =
    schema?.type === 'object' &&
    entries.length > 0 &&
    entries.length <= 50 &&
    entries.every(
      ([, property]) =>
        property &&
        ['string', 'number', 'integer', 'boolean'].includes(property.type) &&
        (!property.enum || Array.isArray(property.enum)) &&
        !property.oneOf &&
        !property.anyOf &&
        !property.$ref,
    );
  const editable = !!data;
  const change = (key: string, next: unknown) => {
    if (!editable) return;
    const result = { ...input };
    if (next === undefined) delete result[key];
    else
      Object.defineProperty(result, key, {
        value: next,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    onChange(JSON.stringify(result, null, 2));
  };
  const json = (
    <Label>
      输入 JSON
      <Textarea
        className="code-input"
        rows={7}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        spellCheck={false}
      />
    </Label>
  );
  return (
    <section aria-label="运行参数">
      {name && <strong>{name}</strong>}
      {sourceText && (
        <>
          <p className="hint">
            Agent 已登记此版本，尚需自行核对代码、访问范围和写入位置。运行脚本会执行本机代码。
          </p>
          <button
            type="button"
            aria-haspopup="dialog"
            disabled={!review}
            onClick={(event) => review?.(sourceText, event.currentTarget)}
          >
            审阅交付代码 · collect.mjs
          </button>
        </>
      )}
      <button type="button" onClick={() => refresh((n) => n + 1)}>
        刷新参数
      </button>
      {invalid && <p role="alert">{invalid}</p>}
      {error && <p role="alert">参数表单读取失败：{error}。原输入保留。</p>}
      {kind && (
        <p className="hint">
          {kind === 'standalone'
            ? '普通脚本 · 可返回数据或按次归档。此入口不支持提交来源核验批次，选择固定资料也不会改变这一点。'
            : '清单脚本 · 可提交数据批次。独立核验还需固定资料和本次来源。'}
        </p>
      )}
      {supported && editable ? (
        <>
          {entries.map(([key, property]) => {
            const v = Object.hasOwn(input, key) ? input[key] : undefined;
            const required = Array.isArray(schema.required) && schema.required.includes(key);
            const problem =
              v === undefined
                ? required
                  ? key + ' 必填，请选择' + (property.title || key)
                  : ''
                : property.enum && !property.enum.includes(v)
                  ? '允许值 ' + property.enum.join(' | ')
                  : (
                        property.type === 'integer'
                          ? !Number.isSafeInteger(v)
                          : typeof v !== property.type
                      )
                    ? key + ' 需要 ' + property.type
                    : typeof v === 'number' &&
                        (v < (property.minimum ?? -Infinity) || v > (property.maximum ?? Infinity))
                      ? '超出范围'
                      : '';
            return (
              <div key={key}>
                <Label>
                  {property.title || key}
                  {required ? '（必填）' : ''}
                  {property.description && <small>{property.description}</small>}
                  {property.enum ? (
                    <NativeSelect
                      value={JSON.stringify(input[key]) ?? ''}
                      onChange={(e) =>
                        change(key, e.target.value === '' ? undefined : JSON.parse(e.target.value))
                      }
                    >
                      <option value="">未设置</option>
                      {property.enum.map((option: unknown, index: number) => (
                        <option key={index} value={JSON.stringify(option)}>
                          {String(option)}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : property.type === 'boolean' ? (
                    <NativeSelect
                      value={input[key] === undefined ? '' : String(input[key])}
                      onChange={(e) =>
                        change(key, e.target.value === '' ? undefined : e.target.value === 'true')
                      }
                    >
                      <option value="">未设置</option>
                      <option value="true">是</option>
                      <option value="false">否</option>
                    </NativeSelect>
                  ) : (
                    <Input
                      type={property.type === 'string' ? 'text' : 'number'}
                      step={property.type === 'integer' ? 1 : 'any'}
                      min={property.minimum}
                      max={property.maximum}
                      value={typeof v === 'number' || typeof v === 'string' ? v : ''}
                      onChange={(e) =>
                        change(
                          key,
                          property.type === 'string'
                            ? e.target.value
                            : e.target.value === ''
                              ? undefined
                              : Number(e.target.value),
                        )
                      }
                    />
                  )}
                </Label>
                {property.minimum !== undefined && <small> ≥ {property.minimum}</small>}
                {property.maximum !== undefined && <small> ≤ {property.maximum}</small>}
                {property.default !== undefined && (
                  <small> 未设置时使用脚本默认值 {JSON.stringify(property.default)}</small>
                )}
                {v !== undefined && (
                  <button type="button" onClick={() => change(key, undefined)}>
                    清除 {key}
                  </button>
                )}
                {problem && <small role="alert">{problem}</small>}
              </div>
            );
          })}
          <details>
            <summary>高级输入 JSON</summary>
            {json}
          </details>
        </>
      ) : (
        json
      )}
    </section>
  );
}
