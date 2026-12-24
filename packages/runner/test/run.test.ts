import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createKeyValue, createRequest, type VariableScope, type VariableSource } from '@postbox/core';
import { HttpEngine, PersistentCookieJar } from '@postbox/http-engine';
import { startTestServer, type TestServer } from '@postbox/test-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from '../src/index.ts';

let server: TestServer;
let tempDir: string;
let engine: HttpEngine;

beforeAll(async () => {
  server = await startTestServer();
  tempDir = mkdtempSync(path.join(tmpdir(), 'postbox-runner-'));
  const cookies = new PersistentCookieJar({ loadAll: () => [], put() {}, remove() {}, clear() {} });
  engine = new HttpEngine({ tempDir, cookies });
});
afterAll(async () => {
  await server.close();
  rmSync(tempDir, { recursive: true, force: true });
});

function source(scope: VariableScope, values: Record<string, string>, isSecret = false): VariableSource {
  const variables = Object.entries(values).map(([key, initial]) => ({
    key,
    initial,
    current: null,
    enabled: true,
    isSecret,
  }));
  return { scope, name: scope, variables };
}

async function echo(outcome: Awaited<ReturnType<typeof run>>) {
  const bytes = await outcome.result.response!.body!.read();
  return JSON.parse(bytes.toString()) as {
    path: string;
    query: [string, string][];
    headers: [string, string][];
    body: string;
  };
}

describe('run', () => {
  it('fills in the address, parameters, headers and body from every scope', async () => {
    const definition = createRequest({
      method: 'POST',
      url: '{{host}}/{{path}}?q={{text}}',
      headers: [createKeyValue('X-{{name}}', '{{who}}')],
      body: { mode: 'raw', language: 'json', text: '{"id":{{id}}}' },
    });
    const outcome = await run(definition, {
      engine,
      sources: [
        source('local', { who: 'local' }),
        source('data', { id: '7', who: 'data' }),
        source('environment', { host: server.url, who: 'environment' }),
        source('collection', { path: 'echo', name: 'Who' }),
        source('global', { host: 'http://wrong.invalid', text: 'a&b=ü 100%' }),
      ],
    });
    expect(outcome.problems).toEqual([]);
    const received = await echo(outcome);
    expect(received).toMatchObject({ query: [['q', 'a&b=ü 100%']], body: '{"id":7}' });
    expect(received.headers).toContainEqual(['X-Who', 'local']);
  });

  it('sends generated values', async () => {
    const definition = createRequest({ url: `${server.url}/echo?a={{$guid}}&b={{$guid}}&n={{$randomInt}}` });
    const { query } = await echo(await run(definition, { engine, sources: [] }));
    const [a, b, n] = query.map(([, value]) => value);
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(b).not.toBe(a);
    expect(Number(n)).toBeLessThanOrEqual(1000);
  });

  it('sends an unknown name as it was typed', async () => {
    const definition = createRequest({ url: `${server.url}/echo`, headers: [createKeyValue('X-A', '{{nope}}')] });
    const outcome = await run(definition, { engine, sources: [] });
    expect(outcome.problems).toEqual([{ name: 'nope', kind: 'missing' }]);
    expect((await echo(outcome)).headers).toContainEqual(['X-A', '{{nope}}']);
  });

  it('names the variable when the address could not be used because of it', async () => {
    const { result } = await run(createRequest({ url: '{{hst}}/echo' }), { engine, sources: [] });
    expect(result.error).toMatchObject({ hint: expect.stringContaining('{{hst}}') });
  });

  it('marks what came from a secret variable', async () => {
    const definition = createRequest({ url: `${server.url}/echo`, headers: [createKeyValue('X-A', '{{token}}')] });
    const { request } = await run(definition, { engine, sources: [source('global', { token: 'secret99' }, true)] });
    expect(request.headers[0]).toMatchObject({ value: 'secret99', secret: true });
  });
});
