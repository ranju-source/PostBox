import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const root = path.join(import.meta.dirname, '../..');
const eslint = new ESLint({ cwd: root });
const RULES = new Set(['no-restricted-imports', 'no-restricted-syntax']);

async function isAllowed(file: string, code: string): Promise<boolean> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  expect(result!.messages.filter((message) => message.fatal)).toEqual([]);
  return !result!.messages.some((message) => RULES.has(message.ruleId ?? ''));
}

const CORE = 'packages/core/src/ids.ts';
const ENGINE = 'packages/http-engine/src/engine.ts';
const RUNNER = 'packages/runner/src/run.ts';
const STORAGE = 'packages/storage/src/tabs.ts';
const CONTRACT = 'apps/desktop/src/shared/ipc.ts';
const UI = 'apps/desktop/src/renderer/App.tsx';
const MAIN = 'apps/desktop/src/main/services.ts';

describe('import boundaries', { timeout: 60_000 }, () => {
  it.each([
    [CORE, 'node:fs'],
    [CORE, 'path'],
    [CORE, 'electron'],
    [CORE, 'react'],
    [CORE, '@postbox/storage'],
    [CORE, '../../storage/src/index.ts'],
    [ENGINE, 'electron'],
    [ENGINE, 'react'],
    [ENGINE, '@postbox/storage'],
    [ENGINE, './../../storage/src/index.ts'],
    [ENGINE, '@postbox/runner'],
    [RUNNER, 'electron'],
    [RUNNER, 'react'],
    [RUNNER, '@postbox/storage'],
    [STORAGE, 'electron'],
    [STORAGE, 'electron/main'],
    [STORAGE, 'react-dom/client'],
    [STORAGE, '@postbox/http-engine'],
    [STORAGE, '../../../apps/desktop/src/main/log.ts'],
    [CONTRACT, 'electron'],
    [CONTRACT, '@postbox/storage'],
    [UI, 'electron'],
    [UI, 'node:fs'],
    [UI, 'fs/promises'],
    [UI, '@postbox/storage'],
    [UI, '@postbox/http-engine'],
    [UI, '@postbox/runner'],
    [UI, '../main/services.ts'],
    [MAIN, '../renderer/App.tsx'],
    [MAIN, 'react'],
  ])('refuses that %s imports %s', async (file, name) => {
    expect(await isAllowed(file, `import '${name}';\n`)).toBe(false);
    expect(await isAllowed(file, `export * from '${name}';\n`)).toBe(false);
    expect(await isAllowed(file, `await import('${name}');\n`)).toBe(false);
  });

  it.each([
    [CORE, './url.ts'],
    [CORE, 'zod'],
    [ENGINE, '@postbox/core'],
    [ENGINE, 'node:tls'],
    [ENGINE, 'undici'],
    [RUNNER, '@postbox/core'],
    [RUNNER, '@postbox/http-engine'],
    [STORAGE, '@postbox/core'],
    [STORAGE, 'better-sqlite3'],
    [UI, '@postbox/core'],
    [UI, '../shared/ipc.ts'],
    [UI, 'react'],
    [MAIN, 'electron'],
    [MAIN, '@postbox/storage'],
  ])('allows that %s imports %s', async (file, name) => {
    expect(await isAllowed(file, `import '${name}';\n`)).toBe(true);
  });
});
