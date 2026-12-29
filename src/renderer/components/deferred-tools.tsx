import React, { lazy, Suspense } from 'react';

// Both hosts can show project controls without opening an editor or a report.
const Editor = lazy(async () => ({
  default: (await import('./material-workbench')).MaterialWorkbench,
}));
const Results = lazy(async () => ({
  default: (await import('./result-center')).ResultCenter,
}));

export function MaterialWorkbench(props: React.ComponentProps<typeof Editor>) {
  return (
    <Suspense fallback={<p role="status">正在加载资料工具…</p>}>
      <Editor {...props} />
    </Suspense>
  );
}

export function ResultCenter(props: React.ComponentProps<typeof Results>) {
  return (
    <Suspense fallback={<p role="status">正在加载结果中心…</p>}>
      <Results {...props} />
    </Suspense>
  );
}
