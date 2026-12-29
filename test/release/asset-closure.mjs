import assert from 'node:assert/strict';
import path from 'node:path';
import { parse } from 'parse5';
import { parseSync } from 'vite';
import { isDevelopmentCache } from '../../scripts/toolchain-state.mjs';

export const releaseEntrypoints = [
  '.vite/build/index.js',
  '.vite/build/runner-worker.js',
  '.vite/build/archive-worker.js',
  '.vite/build/preload.cjs',
  '.vite/build/portable-runner.mjs',
  '.vite/renderer/main_window/index.html',
];
const rendererRoot = '.vite/renderer/main_window';
const isInside = (file, root) => file.startsWith(root + '/');

function localAsset(from, reference, boundary, base = path.posix.dirname(from)) {
  assert.equal(typeof reference, 'string', `Invalid packaged asset reference in ${from}`);
  assert.ok(
    reference && !/^[\\/]|^[a-z][a-z0-9+.-]*:/i.test(reference),
    `Packaged asset must be local: ${from} -> ${reference}`,
  );
  let decoded;
  try {
    decoded = decodeURIComponent(reference.split(/[?#]/, 1)[0]);
  } catch {
    throw new Error(`Invalid packaged asset URL: ${from} -> ${reference}`);
  }
  assert.ok(
    decoded &&
      !decoded.includes('\\') &&
      !decoded.includes('\0') &&
      !path.posix.isAbsolute(decoded),
    `Invalid packaged asset path: ${from} -> ${reference}`,
  );
  const target = path.posix.normalize(path.posix.join(base, decoded));
  assert.ok(
    isInside(target, boundary),
    `Packaged asset escapes its boundary: ${from} -> ${reference}`,
  );
  return target;
}

function htmlReferences(text) {
  const references = [];
  function walk(node) {
    const attributes = Object.fromEntries(
      (node.attrs ?? []).map(({ name, value }) => [name, value]),
    );
    if (node.tagName === 'script' && attributes.src) references.push(attributes.src);
    if (node.tagName === 'link' && attributes.href) {
      const rel = (attributes.rel ?? '').toLowerCase().split(/\s+/);
      if (
        rel.includes('stylesheet') ||
        rel.includes('modulepreload') ||
        (rel.includes('preload') && ['script', 'style'].includes(attributes.as))
      )
        references.push(attributes.href);
    }
    for (const child of node.childNodes ?? []) walk(child);
    if (node.content) walk(node.content);
  }
  walk(parse(text));
  return references;
}

function moduleReferences(text, file) {
  const parsed = parseSync(file, text, { lang: 'js', sourceType: 'unambiguous' });
  assert.ok(
    !parsed.errors.some((error) => error.severity === 'Error'),
    `Invalid packaged JavaScript: ${file}`,
  );
  const references = [];
  const literal = (node) =>
    node?.type === 'Literal' && typeof node.value === 'string'
      ? node.value
      : node?.type === 'TemplateLiteral' && node.expressions.length === 0
        ? node.quasis[0].value.cooked
        : undefined;
  const addModule = (node) => {
    const reference = literal(node);
    if (reference && (/^[.\\/]/.test(reference) || /^(?:[a-z]:|file:|https?:)/i.test(reference)))
      references.push({ reference });
  };
  const children = (node) =>
    Object.values(node).flatMap((value) =>
      Array.isArray(value) ? value.filter((child) => child?.type) : value?.type ? [value] : [],
    );
  function visit(node) {
    if (
      [
        'ImportDeclaration',
        'ExportNamedDeclaration',
        'ExportAllDeclaration',
        'ImportExpression',
      ].includes(node.type)
    )
      addModule(node.source);
    if (
      node.type === 'CallExpression' &&
      node.callee.type === 'Identifier' &&
      node.callee.name === 'require'
    )
      addModule(node.arguments[0]);
    const base = node.type === 'NewExpression' && node.arguments?.[1];
    if (
      node.type === 'NewExpression' &&
      node.callee.type === 'Identifier' &&
      node.callee.name === 'URL' &&
      base?.type === 'MemberExpression' &&
      base.object.type === 'MetaProperty' &&
      base.object.meta.name === 'import' &&
      base.object.property.name === 'meta' &&
      base.property.name === 'url'
    ) {
      const reference = literal(node.arguments[0]);
      if (reference) references.push({ reference });
    }
    // Vite's preload map also contains CSS references that are not JS imports.
    if (
      node.type === 'VariableDeclarator' &&
      node.id.type === 'Identifier' &&
      node.id.name === '__vite__mapDeps'
    ) {
      const collect = (child) => {
        const reference = literal(child);
        if (reference && /\.(?:m?js|css)(?:[?#]|$)/.test(reference))
          references.push({
            reference,
            base: isInside(file, rendererRoot) ? rendererRoot : undefined,
          });
        for (const descendant of children(child)) collect(descendant);
      };
      for (const child of children(node)) collect(child);
    }
    for (const child of children(node)) visit(child);
  }
  visit(parsed.program);
  return references;
}
function cssReferences(text) {
  const references = [];
  const withoutComments = text.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const match of withoutComments.matchAll(
    /@import\s+(?:url\(\s*)?(?:"([^"]+)"|'([^']+)'|([^\s;)]+))/gi,
  ))
    references.push(match[1] ?? match[2] ?? match[3]);
  return references;
}

/** Caches are forbidden even when no shipped entry references their files. */
export function verifyNoDevelopmentCaches(entries) {
  for (const entry of entries) {
    const file = entry.replaceAll('\\', '/').replace(/^\/+/, '');
    assert.ok(!isDevelopmentCache(file), `Development cache entered the release: ${file}`);
  }
}

/** Validate only shipped code/assets. readFile must read the supplied archive entry. */
export function verifyReleaseAssetClosure({ entries, readFile, entrypoints = releaseEntrypoints }) {
  verifyNoDevelopmentCaches(entries);
  const visited = new Set();
  const pending = [...entrypoints];
  while (pending.length) {
    const file = pending.pop();
    if (visited.has(file)) continue;
    assert.ok(entries.has(file), `Packaged file is missing: ${file}`);
    const bytes = readFile(file);
    assert.ok(bytes.length > 0, `Packaged file is empty: ${file}`);
    visited.add(file);
    const text = bytes.toString('utf8');
    const boundary = isInside(file, rendererRoot) ? rendererRoot : '.vite';
    if (/\.html$/.test(file)) {
      for (const reference of htmlReferences(text))
        pending.push(localAsset(file, reference, boundary));
    } else if (/\.(?:m?js|cjs)$/.test(file)) {
      for (const { reference, base } of moduleReferences(text, file))
        pending.push(localAsset(file, reference, boundary, base));
    } else if (/\.css$/.test(file)) {
      for (const reference of cssReferences(text))
        pending.push(localAsset(file, reference, boundary));
    }
  }
  return { files: [...visited].sort() };
}
