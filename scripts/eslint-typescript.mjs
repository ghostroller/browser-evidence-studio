import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'rolldown/utils';
import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping';

// typescript-eslint excludes TS 7; use the same parser as Vite to erase types.
// JSX/control flow remain intact and diagnostics map back to the original source.
/** @type {Map<string, TraceMap>} */
const maps = new Map();
/** @type {import('eslint').Linter.Processor} */
export const typescriptProcessor = {
  meta: { name: 'bes-typescript-processor', version: '1.0.0' },
  supportsAutofix: false,
  preprocess(source, filename) {
    if (/\.d\.[cm]?ts$/.test(filename)) return [];
    const compiled = transformSync(filename, source, {
      lang: filename.endsWith('.tsx') ? 'tsx' : 'ts',
      target: 'esnext',
      sourcemap: true,
      jsx: 'preserve',
      typescript: { onlyRemoveTypeImports: true },
    });
    if (compiled.errors.length)
      throw new Error(compiled.errors.map((error) => error.message).join('\n'));
    if (!compiled.map) throw new Error('Lint transformation did not produce a source map');
    maps.set(filename, new TraceMap(JSON.stringify(compiled.map)));
    return [{ text: compiled.code, filename: 'compiled.jsx' }];
  },
  postprocess(groups, filename) {
    const map = maps.get(filename);
    maps.delete(filename);
    if (!map) {
      if (groups.flat().length) throw new Error('Lint source map is absent');
      return [];
    }
    return groups.flat().map((message) => {
      const start = originalPositionFor(map, {
        line: message.line || 1,
        column: Math.max(0, (message.column ?? 1) - 1),
      });
      const end = message.endLine
        ? originalPositionFor(map, { line: message.endLine, column: (message.endColumn ?? 1) - 1 })
        : undefined;
      // Never apply fixes against generated JS positions in the original TS file.
      const { fix, suggestions, ...diagnostic } = message;
      return {
        ...diagnostic,
        line: start.line ?? message.line,
        column: start.column === null ? message.column : start.column + 1,
        ...(end?.line ? { endLine: end.line, endColumn: (end.column ?? 0) + 1 } : {}),
      };
    });
  },
};

/** Type imports are erased before this rule; remaining imports are runtime edges. */
/** @type {import('eslint').Rule.RuleModule} */
export const noHostImport = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { boundary: 'Renderer runtime import crosses the host boundary: {{source}}' },
  },
  create(context) {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
    /** @param {import('estree').ImportDeclaration | import('estree').ExportNamedDeclaration | import('estree').ExportAllDeclaration | import('estree').ImportExpression} node */
    const visit = (node) => {
      const source = node.source;
      if (!source) return;
      if (source.type !== 'Literal' || typeof source.value !== 'string') {
        if (node.type === 'ImportExpression')
          context.report({
            node: source,
            messageId: 'boundary',
            data: {
              source: 'computed dynamic import requires an audited explicit browser dependency',
            },
          });
        return;
      }
      const specifier = source.value;
      const target = specifier.startsWith('@/')
        ? path.resolve(root, specifier.slice(2))
        : specifier.startsWith('.')
          ? path.resolve(path.dirname(context.physicalFilename), specifier)
          : undefined;
      const packageHost =
        specifier.startsWith('node:') ||
        builtinModules.includes(specifier) ||
        ['electron', 'puppeteer-core'].some(
          (name) => specifier === name || specifier.startsWith(name + '/'),
        );
      if (
        packageHost ||
        (target &&
          ['main', 'node', 'capture', 'evidence', 'runner'].some(
            (layer) =>
              target === path.join(root, layer) ||
              target.startsWith(path.join(root, layer) + path.sep),
          ))
      )
        context.report({ node: source, messageId: 'boundary', data: { source: specifier } });
    };
    return {
      ImportExpression: visit,
      ImportDeclaration: visit,
      ExportNamedDeclaration: visit,
      ExportAllDeclaration: visit,
    };
  },
};
