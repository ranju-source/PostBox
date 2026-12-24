import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/desktop/test/**/*.test.ts', 'tools/lint/**/*.test.ts'],
    testTimeout: 20_000,
  },
});
