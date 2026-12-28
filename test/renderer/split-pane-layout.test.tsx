/** @vitest-environment jsdom */
import React, { useEffect } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

const f = vi.hoisted(() => ({
  save: vi.fn(), preferences: { layout: {} as Record<string, number[]> },
  defaults: {} as Record<string, number>, changed: null as any,
}));
vi.mock('@/renderer/components/theme-provider', () => ({ usePreferences: () => ({ preferences: f.preferences, saveLayout: f.save }) }));
vi.mock('@/renderer/lib/browser-presentation', () => ({ useBrowserLayout: () => undefined }));
vi.mock('@/renderer/components/ui/resizable', () => ({
  ResizablePanelGroup: ({ children, defaultLayout, onLayoutChanged }: any) => {
    f.defaults = defaultLayout; f.changed = onLayoutChanged;
    return <div>{children}</div>;
  },
  ResizablePanel: ({ children }: any) => <div>{children}</div>, ResizableHandle: () => null,
}));
import { SplitPane } from '@/renderer/components/split-pane';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); f.save.mockClear(); f.preferences.layout = {}; });

test('changing workspace content retains the shared ratio and the mounted editor despite legacy tab preferences', () => {
  vi.stubGlobal('requestAnimationFrame', () => 0);
  f.preferences.layout = { workspace: [35, 65], 'workspace-archive': [66, 34], 'workspace-implementation': [62, 38] };
  const mounted = vi.fn(), unmounted = vi.fn();
  function Child({ tab }: { tab: string }) {
    useEffect(() => { mounted(); return unmounted; }, []);
    return <div data-tab={tab}><input defaultValue="retained input" /></div>;
  }
  const element = (tab: string) => <SplitPane name="workspace" label="resize" initial={30} minFirst="320px" minSecond="400px" first={<Child tab={tab} />} second={<p>browser</p>} />;
  const view = render(element('checkpoints'));
  const input = view.container.querySelector('input')!; input.value = 'unsaved input';
  for (const tab of ['archives', 'implementation', 'checkpoints']) {
    view.rerender(element(tab));
    expect(f.defaults).toEqual({ 'workspace-first': 35, 'workspace-second': 65 });
    expect(view.container.querySelector('input')).toBe(input);
    expect(input.value).toBe('unsaved input');
  }
  expect(f.save).not.toHaveBeenCalled(); expect(mounted).toHaveBeenCalledTimes(1); expect(unmounted).not.toHaveBeenCalled();
  f.changed({ 'workspace-first': 40, 'workspace-second': 60 }, { isUserInteraction: true });
  expect(f.save).toHaveBeenCalledWith('workspace', [40, 60]);
});

test('automatic bounds adjustments do not overwrite saved ratios and other split panes keep their own key', () => {
  vi.stubGlobal('requestAnimationFrame', () => 0);
  render(<SplitPane name="evidence" label="resize" initial={24} minFirst="180px" minSecond="320px" first={<p>events</p>} second={<p>replay</p>} />);
  expect(f.defaults).toEqual({ 'evidence-first': 24, 'evidence-second': 76 });
  f.changed({ 'evidence-first': 30, 'evidence-second': 70 }, { isUserInteraction: false });
  expect(f.save).not.toHaveBeenCalled();
  f.changed({ 'evidence-first': 28, 'evidence-second': 72 }, { isUserInteraction: true });
  expect(f.save).toHaveBeenCalledWith('evidence', [28, 72]);
});
