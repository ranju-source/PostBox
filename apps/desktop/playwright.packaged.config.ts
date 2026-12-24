import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e/packaged',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: process.env['CI'] ? [['github'], ['list']] : 'list',
});
