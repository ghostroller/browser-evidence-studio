import react from '@vitejs/plugin-react';
import type { HtmlTagDescriptor, IndexHtmlTransformHook, Plugin } from 'vite';

export const REACT_PREAMBLE_PATH = '/@bes-react-refresh-preamble';
const resolvedPreamble = '\0bes-react-refresh-preamble';

/** Keep Fast Refresh's bootstrap compatible with the trusted UI's script-src 'self'.
 * The pinned React plugin decides whether a development preamble is needed. Only
 * its HTML bootstrap becomes an external same-origin module; runtime transforms
 * and production behavior remain owned by the official plugin. */
export function reactWithExternalPreamble(): Plugin[] {
  const plugins = react();
  const refresh = plugins.find(plugin => plugin.name === 'vite:react-refresh');
  const originalHook = refresh?.transformIndexHtml;
  if (!refresh || typeof originalHook !== 'function') {
    throw new Error('React Fast Refresh HTML hook changed; review the CSP preamble adapter.');
  }
  let base = '/';
  const externalize: IndexHtmlTransformHook = async function (html, context) {
    const result = await originalHook.call(this, html, context);
    if (!result) return result;
    if (!Array.isArray(result)) throw new Error('React Fast Refresh HTML result changed; review the CSP preamble adapter.');
    return result.map((tag: HtmlTagDescriptor) => {
      if (tag.tag !== 'script' || tag.attrs?.type !== 'module' || !tag.children || tag.attrs?.src) {
        throw new Error('React Fast Refresh bootstrap changed; review the CSP preamble adapter.');
      }
      const { children: _inlinePreamble, ...externalTag } = tag;
      return { ...externalTag, attrs: { ...tag.attrs, src: base + REACT_PREAMBLE_PATH.slice(1) } };
    });
  };
  refresh.transformIndexHtml = externalize;
  return [...plugins, {
    name: 'bes:external-react-refresh-preamble',
    apply: 'serve',
    configResolved(config) { base = config.base; },
    resolveId(id) { if (id === REACT_PREAMBLE_PATH || id === resolvedPreamble) return resolvedPreamble; },
    load(id) { if (id === resolvedPreamble) return "import '@vitejs/plugin-react/preamble';"; },
  }];
}
