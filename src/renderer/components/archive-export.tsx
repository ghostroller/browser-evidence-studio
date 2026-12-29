import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { archiveFormats, type ArchiveRef, type ArchiveFormat } from '@/contracts/archive';
import { useWorkbenchClient } from '../lib/workbench-client';
import { NativeSelect } from './ui/native-select';
import { Button } from './ui/button';

const labels: Record<ArchiveFormat, string> = {
  xlsx: 'Excel (.xlsx)',
  csv: 'CSV',
  json: 'JSON',
  sqlite: 'SQLite（含截图）',
  images: '截图附件（PNG）',
};
export function ArchiveExport({ scope }: { scope: ArchiveRef }) {
  const client = useWorkbenchClient();
  const [format, setFormat] = useState<ArchiveFormat>('xlsx');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const save = async () => {
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const value = await client.call('dailyArchive', {
        ref: scope,
        action: { kind: 'export', format },
      });
      if (value.kind !== 'export' || value.format !== format) throw Error('导出回执不匹配');
      setMessage(value.directory ? '已导出至 ' + value.directory : '已取消导出');
    } catch (reason) {
      setError(String(reason));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div>
      <div className="archive-tools">
        <NativeSelect
          size="sm"
          aria-label="导出格式"
          disabled={saving}
          value={format}
          onChange={(event) => {
            setFormat(archiveFormats[event.target.selectedIndex]);
            setMessage('');
            setError('');
          }}
        >
          {archiveFormats.map((name) => (
            <option key={name} value={name}>
              {labels[name]}
            </option>
          ))}
        </NativeSelect>
        <Button size="sm" onClick={() => void save()} disabled={saving}>
          <Download />
          {saving ? '正在导出…' : '导出本次全部'}
        </Button>
        <small className="hint">
          包含全部数据集，忽略筛选。在所选位置新建目录。文件可能包含私有信息。
        </small>
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
