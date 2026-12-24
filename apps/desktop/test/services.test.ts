import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createKeyValue, createRequest, MASK, type RequestDefinition } from '@postbox/core';
import type { KeyProvider } from '@postbox/storage';
import { startTestServer, type TestServer } from '@postbox/test-server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Services } from '../src/main/services.ts';

const keyProvider: KeyProvider = {
  isSecure: () => Promise.resolve(true),
  wrap: (key) => Promise.resolve(Buffer.from(key.map((byte) => byte ^ 0x5a))),
  unwrap: (wrapped) => Promise.resolve(Buffer.from(wrapped.map((byte) => byte ^ 0x5a))),
};

let server: TestServer;
let folder: string;
let services: Services;

beforeAll(async () => {
  server = await startTestServer();
});
afterAll(() => server.close());

beforeEach(async () => {
  folder = mkdtempSync(path.join(os.tmpdir(), 'postbox-services-'));
  services = await open();
});
afterEach(() => {
  services.close();
  rmSync(folder, { recursive: true, force: true });
});

async function open(): Promise<Services> {
  const opened = new Services({ dataFolder: folder, keyProvider });
  await opened.unlockVault(() => opened.vault.open());
  return opened;
}

function request(url: string, changes: Partial<RequestDefinition> = {}): RequestDefinition {
  return { ...createRequest(), url: `${server.url}${url}`, ...changes };
}

function onDisk(): string {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), 'latin1'))
    .join('\n');
}

describe('sending', () => {
  it('masks secrets in the console, the history and the database', async () => {
    const definition = request('/cookies/set?sid=cookie-9f31', {
      method: 'POST',
      headers: [
        createKeyValue('Authorization', 'Bearer header-41aa'),
        { ...createKeyValue('X-Partner', 'marked-77bc'), secret: true },
      ],
      body: { mode: 'raw', language: 'text', text: 'repeats header-41aa and marked-77bc' },
    });
    const { response, console: entry } = await services.send('s1', definition);
    expect(response.status).toBe(200);

    const shown = JSON.stringify([entry, services.history.list({ search: '', limit: 10 })]);
    for (const secret of ['header-41aa', 'marked-77bc']) expect(shown).not.toContain(secret);
    expect(shown).toContain(MASK);
    expect(JSON.stringify(response.headers)).not.toContain('cookie-9f31');
    expect(JSON.stringify(response.cookies)).not.toContain('cookie-9f31');

    const stored = onDisk();
    for (const secret of ['header-41aa', 'marked-77bc']) expect(stored).not.toContain(secret);
  });

  it('reopens a history entry with its secrets and body after a restart', async () => {
    const headers = [createKeyValue('Authorization', 'Bearer again-52cd')];
    await services.send('s1', request('/echo', { headers }));
    const [entry] = services.history.list({ search: 'echo', limit: 10 });
    services.close();
    services = await open();

    const { tab, response } = services.openHistory(entry!.id);
    expect(response).toMatchObject({ fromHistory: true, status: 200, statusText: 'OK', body: { state: 'available' } });
    expect((await services.responses.body(response.id).read()).toString()).toContain('again-52cd');
    services.history.clear();
    await services.send('s2', tab.request);
    expect(server.requests.at(-1)?.headers['authorization']).toBe('Bearer again-52cd');
  });

  it('sends only files that the user picked', async () => {
    const file = path.join(folder, 'private.txt');
    writeFileSync(file, 'content');
    const body = { mode: 'binary', file: { path: file, name: 'private.txt', size: 7 } } as const;
    const before = server.requests.length;
    const refused = await services.send('s1', request('/echo', { method: 'POST', body }));
    expect(refused.response.error?.kind).toBe('file');
    expect(server.requests.length).toBe(before);

    await services.acceptFiles([file]);
    const accepted = await services.send('s2', request('/echo', { method: 'POST', body }));
    expect(accepted.response.status).toBe(200);
  });

  it('cancels one request and leaves the others alone', async () => {
    const slow = services.send('slow', request('/slow?ms=20000'));
    const other = services.send('other', request('/slow?ms=300'));
    setTimeout(() => services.cancel('slow'), 100);
    expect((await slow).response.error?.kind).toBe('cancelled');
    expect((await other).response.status).toBe(200);
  });

  it('keeps large bodies out of the history', async () => {
    await services.send('s1', request('/large?bytes=1500000'));
    const [entry] = services.history.list({ search: '', limit: 1 });
    expect(services.openHistory(entry!.id).response.body).toMatchObject({ state: 'too-large', size: 1_500_000 });
  });

  it('removes temporary files when it closes', async () => {
    await services.send('s1', request('/large?bytes=3000000'));
    expect(readdirSync(services.tempFolder)).toHaveLength(1);
    services.close();
    expect(readdirSync(folder)).not.toContain('temp');
    services = await open();
  });
});
