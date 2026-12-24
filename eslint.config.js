import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';
import { boundaries } from './tools/lint/boundaries.js';

export default defineConfig(
  globalIgnores(['**/node_modules', '**/out', '**/release', '**/.tsbuild', '**/test-results', '**/playwright-report']),
  js.configs.recommended,
  { files: ['**/*.js'], languageOptions: { globals: { console: 'readonly', process: 'readonly' } } },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['vitest.config.ts'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/switch-exhaustiveness-check': ['error', { considerDefaultExhaustiveForUnions: true }],
      // Zustand stores declare their actions as methods, and none of them uses `this`.
      '@typescript-eslint/unbound-method': 'off',
      eqeqeq: ['error', 'always'],
      'no-console': 'error',
    },
  },
  {
    files: ['apps/desktop/src/renderer/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
  },
  // Everything the app logs goes through the masking in log.ts.
  { files: ['apps/desktop/src/main/log.ts', 'tools/**', '**/e2e/packaged/**'], rules: { 'no-console': 'off' } },
  // Playwright needs `{}` for fixtures without dependencies, and matchers such as expect.any() return any.
  {
    files: ['**/{test,e2e}/**/*.ts'],
    rules: { 'no-empty-pattern': 'off', '@typescript-eslint/no-unsafe-assignment': 'off' },
  },
  ...boundaries,
);
