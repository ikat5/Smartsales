import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import prettier from 'eslint-config-prettier'
import boundaries from 'eslint-plugin-boundaries'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

const allow = (from, to) => ({
  from: { element: { type: from } },
  allow: { to: to.map((type) => ({ element: { type } })) },
})

export default defineConfig(
  globalIgnores([
    'dist',
    'src/shared/api/generated',
    'src/routeTree.gen.ts',
    'public/mockServiceWorker.js',
    'playwright-report',
    'test-results',
    '.venv',
    '.cache',
  ]),
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  reactHooks.configs.flat.recommended,
  jsxA11y.flatConfigs.recommended,
  {
    languageOptions: {
      globals: globals.browser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { attributes: false } },
      ],
      // The React Compiler is not used.
      'react-hooks/incompatible-library': 'off',
      // A scrollable region must be focusable so keyboard users can scroll it.
      'jsx-a11y/no-noninteractive-tabindex': ['error', { tags: [], roles: ['region'] }],
      'jsx-a11y/label-has-associated-control': ['error', { depth: 4 }],
      // TanStack Router throws redirects and not-found objects by design.
      '@typescript-eslint/only-throw-error': 'off',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { boundaries },
    settings: {
      'import/resolver': { typescript: { project: './tsconfig.json' } },
      'boundaries/ignore': [
        '**/*.test.ts',
        '**/*.test.tsx',
        'src/test-setup.ts',
        'src/routeTree.gen.ts',
      ],
      'boundaries/elements': [
        { type: 'app', pattern: 'src/app' },
        { type: 'routes', pattern: 'src/routes' },
        { type: 'feature', pattern: 'src/features/*', capture: ['name'] },
        { type: 'entity', pattern: 'src/entities/*', capture: ['name'] },
        { type: 'shared', pattern: 'src/shared' },
        { type: 'mocks', pattern: 'src/mocks' },
      ],
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            allow('app', ['app', 'routes', 'feature', 'entity', 'shared', 'mocks']),
            allow('routes', ['routes', 'app', 'feature', 'entity', 'shared']),
            allow('feature', ['entity', 'shared']),
            {
              from: { element: { type: 'feature' } },
              allow: {
                to: {
                  element: {
                    type: 'feature',
                    captured: { name: '{{ from.element.captured.name }}' },
                  },
                },
              },
            },
            allow('entity', ['entity', 'shared']),
            allow('shared', ['shared']),
            allow('mocks', ['mocks', 'shared']),
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'Use the generated client through the feature api.ts.' },
      ],
    },
  },
  {
    files: ['src/shared/api/http.ts', 'src/shared/i18n/**', 'src/mocks/**', '**/*.test.{ts,tsx}'],
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    // shadcn primitives receive their label and content from the caller.
    files: ['src/shared/ui/*.tsx'],
    rules: { 'jsx-a11y/label-has-associated-control': 'off' },
  },
  {
    files: ['**/*.{js,mjs}'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },
  prettier,
)
