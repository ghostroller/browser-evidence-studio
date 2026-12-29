import React, { useState, useEffect } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, ImageIcon, Search } from 'lucide-react';
import {
  archivePageSize,
  archiveFilters,
  type ArchiveQuery,
  type ArchiveRef,
  type ArchivePage,
  type ArchiveChecks,
  type ArchiveRow,
} from '@/contracts/archive';
import type { WorkbenchValidationSummary } from '@/contracts/workbench-state';
import { useWorkbenchClient } from '../lib/workbench-client';
import { ArchiveExport } from './archive-export';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { NativeSelect } from './ui/native-select';
import './archive-table.css';

const initial: ArchiveQuery = {
  kind: 'rows',
  search: '',
  page: 0,
  filter: '全部记录',
  dataset: null,
};

export function ArchiveTable({
  run,
}: {
  run: Pick<
    WorkbenchValidationSummary,
    'id' | 'projectId' | 'runId' | 'profileId' | 'daily' | 'executionId'
  >;
}) {
  const client = useWorkbenchClient();
  const [owner, setOwner] = useState({ client, epoch: 0 });
  if (owner.client !== client) {
    setOwner({ client, epoch: owner.epoch + 1 });
    return null;
  }
  const { id, projectId, runId, profileId, executionId, daily } = run;
  if (!daily) return null;
  const scope = {
    id,
    projectId,
    runId,
    profileId,
    executionId,
    version: daily.version,
    inputHash: daily.inputHash,
  };
  return <TableView key={JSON.stringify([owner.epoch, scope])} identity={scope} />;
}

function Screenshot({ scope, row }: { scope: ArchiveRef; row: ArchiveRow }) {
  const client = useWorkbenchClient();
  const [attempt, retry] = useState(0);
  const [png, setPng] = useState('');
  const [error, setError] = useState('');
  const { ordinal, image } = row;
  useEffect(() => {
    if (!attempt || !image) return;
    let current = true;
    void client
      .call('dailyArchive', { ref: scope, action: { kind: 'image', ordinal, digest: image } })
      .then((value) => {
        if (value.kind !== 'image' || value.ordinal !== ordinal || value.digest !== image)
          throw Error('截图归属不一致');
        if (current) setPng(value.png);
      })
      .catch((reason) => {
        if (current) setError(String(reason));
      });
    return () => {
      current = false;
    };
  }, [scope, ordinal, image, client, attempt]);
  if (!image) return <span>没有关联截图</span>;
  return (
    <div>
      {error && <p role="alert">{error}</p>}
      {png ? (
        <img
          src={'data:image/png;base64,' + png}
          alt={'第 ' + (ordinal + 1) + ' 条记录的截图'}
          onError={() => {
            setPng('');
            setError('图片解码失败');
          }}
        />
      ) : (
        <Button
          size="sm"
          disabled={!!attempt && !error}
          onClick={() => {
            setError('');
            retry((n) => n + 1);
          }}
        >
          <ImageIcon />
          {error ? '重试读取截图' : attempt ? '正在读取截图…' : '查看截图'}
        </Button>
      )}
    </div>
  );
}

function Checks({
  checks,
  page: active,
  turn,
  inspect,
}: {
  checks: ArchiveChecks;
  page?: number;
  turn: (page: number) => void;
  inspect: (ordinal: number) => void;
}) {
  const page = active ?? 0;
  const total = checks.duplicates + checks.failures + (checks.missing ?? 0);
  return (
    <section className="archive-checks" aria-label="本次归档轻量检查">
      <strong>轻量检查 · 整次运行 {checks.records} 条</strong>
      <p>
        重复 {checks.duplicates} · 漏项 {checks.missing ?? '未核对'} · 异常 {checks.failures} ·
        截图关联 {checks.images}
      </p>
      <p>
        整条数据缺失 {checks.noData} · 空值 (null) {checks.nullData} · 空字符串 {checks.emptyText}
      </p>
      {checks.missingImages > 0 && (
        <p role="alert">有 {checks.missingImages} 条记录的截图附件缺失。</p>
      )}
      <p className="hint">
        只核对本次归档的条数、编号与异常清单。
        {checks.missing === null && '未提供预期编号，无法判断漏项。'}正式来源核验与人工判定另列。
      </p>
      {total > 0 && (
        <details open={active !== undefined || undefined}>
          <summary>异常清单 · {total} 项</summary>
          <ul>
            {checks.issues.map((issue, i) => (
              <li key={i}>
                <strong>{issue.kind}</strong> {issue.id ?? ''} {issue.reason}
                {issue.ordinal !== null && (
                  <Button size="xs" onClick={() => inspect(issue.ordinal!)}>
                    查看第 {issue.ordinal + 1} 条
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {total > archivePageSize && (
            <div className="archive-tools">
              第 {page + 1} / {Math.ceil(total / archivePageSize)} 页
              <Button size="xs" disabled={page === 0} onClick={() => turn(page - 1)}>
                上一页异常
              </Button>
              <Button
                size="xs"
                disabled={(page + 1) * archivePageSize >= total}
                onClick={() => turn(page + 1)}
              >
                下一页异常
              </Button>
            </div>
          )}
        </details>
      )}
    </section>
  );
}

function TableView({ identity }: { identity: ArchiveRef }) {
  const client = useWorkbenchClient();
  const [scope] = useState(identity);
  const [query, setQuery] = useState(initial);
  const [back, setBack] = useState(initial);
  const [draft, setDraft] = useState('');
  const [response, setResponse] = useState<{
    query: ArchiveQuery;
    page?: ArchivePage;
    error?: string;
  }>();
  useEffect(() => {
    let current = true;
    void client
      .call('dailyArchive', { ref: scope, action: query })
      .then((page) => {
        if (page.kind !== 'rows' || page.selected?.ordinal !== query.relatedTo)
          throw Error('归档响应不匹配');
        if (current) setResponse({ query, page });
      })
      .catch((reason) => {
        if (current) setResponse({ query, error: String(reason) });
      });
    return () => {
      current = false;
    };
  }, [query, client, scope]);
  const loaded = response?.query === query ? response : undefined;
  const page = loaded?.page;
  const selected = page?.selected;
  const names = [...new Set(page?.rows.flatMap((row) => row.fields.map((field) => field.name)))];
  const change = (patch: Partial<ArchiveQuery>) => setQuery({ ...query, page: 0, ...patch });
  const inspect = (ordinal: number) => {
    if (query.relatedTo === undefined) setBack(query);
    setDraft('');
    setQuery({ ...initial, relatedTo: ordinal });
  };
  const groups = page?.datasets ?? response?.page?.datasets ?? [];
  return (
    <section className="archive-table" aria-label="业务记录">
      <div className="archive-tools">
        <h3>{query.relatedTo === undefined ? '业务记录' : '记录详情'}</h3>
        {query.relatedTo !== undefined && (
          <Button
            size="sm"
            onClick={() => {
              setDraft(back.search);
              setQuery(back);
            }}
          >
            <ArrowLeft />
            返回表格
          </Button>
        )}
      </div>
      <div hidden={query.relatedTo !== undefined}>
        <ArchiveExport scope={scope} />
      </div>
      {page && !selected && (
        <Checks
          checks={page.checks}
          page={query.issuePage}
          turn={(issuePage) => change({ page: query.page, issuePage })}
          inspect={inspect}
        />
      )}
      {selected && (
        <div className="archive-selection">
          <strong>
            第 {selected.ordinal + 1} 条 · {selected.dataset || '记录'} ·{' '}
            {selected.id ?? '缺少编号'}
          </strong>
          {selected.error && <p className="error-inline">{selected.error}</p>}
          <dl>
            {selected.fields.map((field) => (
              <div key={field.name}>
                <dt>{field.name || '空字段名'}</dt>
                <dd>{field.value}</dd>
              </div>
            ))}
          </dl>
          {selected.content === null ? (
            <p>缺少数据</p>
          ) : (
            <details>
              <summary>查看原始字段{selected.truncated ? '（内容截断）' : ''}</summary>
              <pre>{selected.content}</pre>
            </details>
          )}
          <Screenshot key={selected.ordinal} row={selected} scope={scope} />
          <strong>关联记录</strong>
          <p className="hint">
            仅列本次运行中编号相同、明确关联或订单号相同的记录，重复项分别列出。
          </p>
        </div>
      )}
      <form
        className="archive-tools"
        onSubmit={(event) => {
          event.preventDefault();
          change({ search: draft.trim() });
        }}
      >
        <NativeSelect
          aria-label="数据集"
          size="sm"
          value={query.dataset === null ? 'all' : 'group:' + query.dataset}
          onChange={(event) =>
            change({ dataset: event.target.value === 'all' ? null : event.target.value.slice(6) })
          }
        >
          <option value="all">全部数据集</option>
          {groups.map((group) => (
            <option key={group.name} value={'group:' + group.name}>
              {group.name || '记录'} · {group.count}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="记录筛选"
          size="sm"
          value={query.filter}
          onChange={(event) => change({ filter: archiveFilters[event.target.selectedIndex] })}
        >
          {archiveFilters.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </NativeSelect>
        <Input
          type="search"
          aria-label="搜索业务记录"
          placeholder="编号、字段或异常"
          value={draft}
          maxLength={256}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button size="sm" type="submit">
          <Search />
          搜索
        </Button>
        <Button
          size="sm"
          variant="ghost"
          type="button"
          onClick={() => {
            setDraft('');
            setQuery({ ...initial, relatedTo: query.relatedTo });
          }}
        >
          重置
        </Button>
      </form>
      {!loaded && <p role="status">正在读取本次归档…</p>}
      {loaded?.error && (
        <div role="alert">
          {loaded.error}{' '}
          <Button size="sm" onClick={() => change({ page: query.page })}>
            重试读取
          </Button>
        </div>
      )}
      {page && (
        <>
          <div className="archive-tools">
            <span role="status">
              {query.search && '搜索“' + query.search + '” · '}共 {page.total} 条
              {page.total > 0 &&
                ' · 第 ' +
                  (query.page + 1) +
                  ' / ' +
                  Math.ceil(page.total / archivePageSize) +
                  ' 页'}
            </span>
            <Button
              size="sm"
              disabled={!query.page}
              onClick={() => change({ page: query.page - 1 })}
            >
              <ChevronLeft />
              上一页
            </Button>
            <Button
              size="sm"
              disabled={(query.page + 1) * archivePageSize >= page.total}
              onClick={() => change({ page: query.page + 1 })}
            >
              下一页
              <ChevronRight />
            </Button>
          </div>
          {page.rows.length ? (
            <div className="archive-scroll" tabIndex={0}>
              <table aria-label={selected ? '关联记录' : '业务数据'}>
                <thead>
                  <tr>
                    <th>序号</th>
                    <th>编号</th>
                    <th>数据集</th>
                    <th>截图</th>
                    <th>异常</th>
                    {names.map((name) => (
                      <th key={name}>{name || '空字段名'}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {page.rows.map((row) => (
                    <tr key={row.ordinal}>
                      <td>
                        <Button
                          size="xs"
                          aria-label={'查看第 ' + (row.ordinal + 1) + ' 条详情'}
                          onClick={() => inspect(row.ordinal)}
                        >
                          {row.ordinal + 1} · 详情
                        </Button>
                      </td>
                      <td>{row.id ?? '缺少编号'}</td>
                      <td>{row.dataset || '记录'}</td>
                      <td>
                        {row.image ? (
                          <Button size="xs" onClick={() => inspect(row.ordinal)}>
                            <ImageIcon />
                            有截图
                          </Button>
                        ) : (
                          '无'
                        )}
                      </td>
                      <td>
                        {row.duplicate && <strong>重复编号 </strong>}
                        {row.error ?? (!row.duplicate ? '—' : '')}
                      </td>
                      {names.map((name) => (
                        <td key={name}>
                          {row.fields.find((field) => field.name === name)?.value ??
                            (row.more ? '见详情' : '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>{selected ? '未找到符合条件的关联记录。' : '当前范围内没有记录。'}</p>
          )}
          {page.rows.length > 0 && (
            <p className="hint">
              表格每条最多显示 16 个字段，长内容省略。点击详情查看原始字段和关联记录。— 表示无此项。
            </p>
          )}
        </>
      )}
    </section>
  );
}
