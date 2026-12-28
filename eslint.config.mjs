import reactHooks from 'eslint-plugin-react-hooks';
import { typescriptProcessor, noHostImport } from './scripts/eslint-typescript.mjs';

export default [
  {
    ignores: [
      'node_modules/**',
      '.vite/**',
      'output/**',
      'out/**',
      'docs/**',
      'review-evidence/**',
      'examples/**',
      'skills/**',
    ],
  },
  {
    plugins: {
      bes: {
        processors: { typescript: typescriptProcessor },
        rules: { 'no-host-import': noHostImport },
      },
    },
  },
  { files: ['**/*.{ts,tsx,mts,cts}'], processor: 'bes/typescript' },
  {
    files: ['**/*.{js,mjs,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      'no-unreachable': 'error',
      'no-constant-binary-expression': 'error',
    },
  },
  {
    files: ['src/renderer/**/*.{ts,tsx,mts,cts}/**', 'src/renderer/**/*.{js,mjs,jsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'bes/no-host-import': 'error',
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'node:*',
                'electron',
                'puppeteer-core',
                '@/main/**',
                '@/capture/**',
                '@/evidence/**',
                '@/runner/**',
              ],
              message: 'Renderer runtime imports must stay behind the workbench client boundary.',
            },
          ],
        },
      ],
    },
  },
  // Adopt dependency checking as components are repaired, rather than silently
  // adding unstable closures to every legacy dependency array.
  {
    files: ['src/renderer/components/result-center.tsx/**'],
    rules: { 'react-hooks/exhaustive-deps': 'error' },
  },
];
