import React, { useRef, useState } from 'react';
import { Button } from './ui/button';

export function DeliveryReview({
  source,
  name,
  sha256,
}: {
  source: string;
  name: string;
  sha256: string;
}) {
  const code = useRef<HTMLPreElement>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const select = () => {
    const node = code.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  };
  const copy = async () => {
    setBusy(true);
    try {
      await navigator.clipboard.writeText(source);
      setStatus('已复制全部代码');
    } catch {
      select();
      setStatus('请按 Ctrl+C 或 ⌘C 复制选中的代码');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="delivery-review-tools">
        <div>
          <strong>{name}</strong>
          <span>
            {' · '}
            {source.split('\n').length} 行
          </span>
          <code>SHA-256 {sha256}</code>
        </div>
        <span role="status">{status}</span>
        <Button disabled={busy} onClick={() => void copy()}>
          复制全部
        </Button>
      </div>
      <pre
        className="delivery-source"
        ref={code}
        tabIndex={0}
        aria-label="交付脚本源码"
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
            event.preventDefault();
            select();
          }
        }}
      >
        {source}
      </pre>
    </>
  );
}
