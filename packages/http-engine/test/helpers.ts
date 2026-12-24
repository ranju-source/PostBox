import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  createRequest,
  DEFAULT_REQUEST_SETTINGS,
  type CookieKey,
  type CookiePersistence,
  type CookieRecord,
  type RequestSettings,
  type ResolvedRequest,
} from '@postbox/core';
import { startTestServer, type TestServer } from '@postbox/test-server';
import { afterAll, beforeAll } from 'vitest';
import { HttpEngine, PersistentCookieJar, type EngineResult } from '../src/index.ts';

export function memoryCookies(initial: CookieRecord[] = []): CookiePersistence & { rows: CookieRecord[] } {
  const same = (a: CookieKey) => (b: CookieKey) =>
    a.domain === b.domain && a.path === b.path && a.name === b.name;
  const store = {
    rows: [...initial],
    loadAll: () => [...store.rows],
    put(cookie: CookieRecord) {
      store.remove(cookie);
      store.rows.push(cookie);
    },
    remove(key: CookieKey) {
      store.rows = store.rows.filter((row) => !same(key)(row));
    },
    clear() {
      store.rows = [];
    },
  };
  return store;
}

export function setup() {
  const context = {} as {
    server: TestServer;
    tempDir: string;
    engine: HttpEngine;
    jar: PersistentCookieJar;
    persistence: ReturnType<typeof memoryCookies>;
  };
  beforeAll(async () => {
    context.server = await startTestServer();
    context.tempDir = mkdtempSync(path.join(tmpdir(), 'postbox-engine-'));
    context.persistence = memoryCookies();
    context.jar = new PersistentCookieJar(context.persistence);
    context.engine = new HttpEngine({ tempDir: context.tempDir, cookies: context.jar });
  });
  afterAll(async () => {
    await context.server.close();
    rmSync(context.tempDir, { recursive: true, force: true });
  });
  return context;
}

export function request(
  url: string,
  overrides: Partial<Omit<ResolvedRequest, 'settings'>> & { settings?: Partial<RequestSettings> } = {},
): ResolvedRequest {
  return createRequest({
    url,
    ...overrides,
    settings: { ...DEFAULT_REQUEST_SETTINGS, ...overrides.settings },
  });
}

export async function bodyText(result: EngineResult): Promise<string> {
  if (!result.response?.body) throw new Error(`No body: ${JSON.stringify(result.error)}`);
  return (await result.response.body.read()).toString('utf8');
}

export async function bodyJson<T = Record<string, unknown>>(result: EngineResult): Promise<T> {
  return JSON.parse(await bodyText(result)) as T;
}

export interface Echo {
  method: string;
  path: string;
  query: [string, string][];
  headers: [string, string][];
  body: string;
  bodyBytes: number;
  bodySha256: string;
}
