import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createKeyValue } from '@postbox/core';
import { describe, expect, it } from 'vitest';
import { describeNetworkError } from '../src/errors.ts';
import { bodyJson, bodyText, request, setup, type Echo } from './helpers.ts';

const context = setup();
const send = (...args: Parameters<typeof request>) => context.engine.execute(request(...args));

describe('requests', () => {
  it('sends query, headers and a custom method, and records exactly what was on the wire', async () => {
    const result = await send(`${context.server.url}/echo?a=1&b=x%20y`, {
      method: 'PURGE',
      headers: [
        createKeyValue('X-One', '1'),
        createKeyValue('X-One', '2'),
        { ...createKeyValue('X-Off', 'no'), enabled: false },
      ],
      body: { mode: 'raw', language: 'json', text: '{"a":"é"}' },
    });
    const echo = await bodyJson<Echo>(result);
    expect(echo).toMatchObject({ method: 'PURGE', body: '{"a":"é"}', bodyBytes: 10 });
    expect(echo.query).toEqual([
      ['a', '1'],
      ['b', 'x y'],
    ]);
    expect(echo.headers.filter(([name]) => name === 'X-One').map(([, v]) => v)).toEqual(['1', '2']);
    expect(echo.headers).toContainEqual(['Content-Type', 'application/json']);
    expect(result.hops[0]!.requestHeaders).toEqual(echo.headers);
  });

  it.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('sends %s without a body', async (method) => {
    const result = await send(`${context.server.url}/echo`, { method });
    const echo = await bodyJson<Echo>(result);
    expect(echo.method).toBe(method);
    expect(result.hops[0]!.requestHeaders).toEqual(echo.headers);
  });

  it('handles HEAD, 204 and error statuses', async () => {
    const head = await send(`${context.server.url}/compressed/gzip`, { method: 'HEAD' });
    expect(head.response).toMatchObject({ status: 200 });
    expect(head.sizes.body).toBe(0);
    expect((await send(`${context.server.url}/status/204`)).response?.status).toBe(204);
    expect((await send(`${context.server.url}/status/503`)).response?.status).toBe(503);
  });

  it('turns user:password in the address into Basic credentials', async () => {
    const url = context.server.url.replace('://', '://us%20er:p%40ss@');
    const result = await send(`${url}/echo`);
    const expected = `Basic ${Buffer.from('us er:p@ss').toString('base64')}`;
    expect((await bodyJson<Echo>(result)).headers).toContainEqual(['Authorization', expected]);
    expect(result.hops[0]!.url).not.toContain('p%40ss');
  });

  it('reports a time for each step', async () => {
    const { timings } = await send(`${context.server.httpsUrl.replace('127.0.0.1', 'localhost')}/slow?ms=60`, {
      settings: { verifySsl: false },
    });
    expect(timings.dns).toBeGreaterThanOrEqual(0);
    expect(timings.connect).toBeGreaterThan(0);
    expect(timings.tls).toBeGreaterThan(0);
    expect(timings.firstByte).toBeGreaterThan(50);
    expect(timings.download).toBeGreaterThanOrEqual(0);
    expect(timings.total).toBeGreaterThan(timings.firstByte!);
  });
});

describe('bodies', () => {
  it('sends form fields, escaping what needs it', async () => {
    const result = await send(`${context.server.url}/echo`, {
      method: 'POST',
      body: {
        mode: 'urlencoded',
        fields: [
          createKeyValue('a b', '1&2'),
          createKeyValue('é', '='),
          { ...createKeyValue('off', 'x'), enabled: false },
        ],
      },
    });
    const echo = await bodyJson<Echo>(result);
    expect(echo.body).toBe('a+b=1%262&%C3%A9=%3D');
    expect(echo.headers).toContainEqual(['Content-Type', 'application/x-www-form-urlencoded']);
  });

  it.each([
    ['json', 'application/json'],
    ['xml', 'application/xml'],
    ['text', 'text/plain'],
    ['html', 'text/html'],
    ['javascript', 'application/javascript'],
  ] as const)('labels raw %s as %s', async (language, type) => {
    const result = await send(`${context.server.url}/echo`, {
      method: 'POST',
      body: { mode: 'raw', language, text: 'body' },
    });
    expect((await bodyJson<Echo>(result)).headers).toContainEqual(['Content-Type', type]);
  });

  it('sends GraphQL without changing large numbers, and checks the variables', async () => {
    const graphql = (variables: string) =>
      send(`${context.server.url}/echo`, {
        method: 'POST',
        body: { mode: 'graphql', query: 'query($id: ID) { a(id: $id) }', variables },
      });
    const echo = await bodyJson<Echo>(await graphql('{"id": 12345678901234567890}'));
    expect(echo.body).toBe(
      '{"query":"query($id: ID) { a(id: $id) }","variables":{"id": 12345678901234567890}}',
    );
    expect((await graphql('{oops')).error?.kind).toBe('invalid-request');
    expect(JSON.parse((await bodyJson<Echo>(await graphql(''))).body)).not.toHaveProperty('variables');
  });

  it('sends a file as the body, byte for byte', async () => {
    const bytes = randomBytes(300_000);
    const file = path.join(context.tempDir, 'body.bin');
    writeFileSync(file, bytes);
    const result = await send(`${context.server.url}/echo`, {
      method: 'PUT',
      body: { mode: 'binary', file: { path: file, name: 'body.bin', size: bytes.length } },
    });
    expect(await bodyJson(result)).toMatchObject({
      bodyBytes: 300_000,
      bodySha256: createHash('sha256').update(bytes).digest('hex'),
    });
  });

  it('uploads several files and text fields in one multipart body', async () => {
    const bytes = randomBytes(3_000_000);
    const file = path.join(context.tempDir, 'photo.png');
    const empty = path.join(context.tempDir, 'empty.txt');
    writeFileSync(file, bytes);
    writeFileSync(empty, '');
    const result = await send(`${context.server.url}/upload`, {
      method: 'POST',
      headers: [createKeyValue('Content-Type', 'multipart/form-data')],
      body: {
        mode: 'form-data',
        parts: [
          { type: 'text', ...createKeyValue('note', 'line 1\r\nline 2 é') },
          { type: 'text', ...createKeyValue('data', '{"a":1}'), contentType: 'application/json' },
          {
            type: 'file',
            id: '1',
            key: 'files',
            enabled: true,
            files: [
              { path: file, name: 'phöto "1".png', size: bytes.length },
              { path: empty, name: 'empty.txt', size: 0 },
            ],
          },
        ],
      },
    });
    expect(await bodyJson(result)).toEqual({
      parts: [
        { type: 'field', name: 'note', value: 'line 1\r\nline 2 é', contentType: 'text/plain' },
        { type: 'field', name: 'data', value: '{"a":1}', contentType: 'application/json' },
        {
          type: 'file',
          name: 'files',
          filename: 'phöto %221%22.png',
          contentType: 'image/png',
          bytes: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        },
        expect.objectContaining({ filename: 'empty.txt', bytes: 0 }),
      ],
    });
  });

  it('names the file that is missing', async () => {
    const result = await send(`${context.server.url}/upload`, {
      method: 'POST',
      body: { mode: 'binary', file: { path: '/nowhere/x.bin', name: 'x.bin', size: 1 } },
    });
    expect(result.error).toMatchObject({ kind: 'file' });
    expect(result.error?.message).toContain('x.bin');
  });
});

describe('responses', () => {
  it.each(['gzip', 'deflate', 'br', 'zstd'])('decompresses %s, also for errors', async (encoding) => {
    const result = await send(`${context.server.url}/compressed/${encoding}?status=500`);
    expect(await bodyJson(result)).toMatchObject({ encoding });
    expect(result.sizes.transferred).toBeLessThan(result.sizes.body);
  });

  it('keeps status and headers when decompression fails', async () => {
    const result = await send(`${context.server.url}/bad-gzip`);
    expect(result.error).toMatchObject({ kind: 'protocol' });
    expect(result.error?.message).toContain('gzip');
    expect(result.response?.status).toBe(200);
  });

  it('writes a large body to a private temporary file and reads parts of it', async () => {
    const result = await send(`${context.server.url}/large?bytes=5000000`);
    const body = result.response!.body!;
    expect(body.isInMemory).toBe(false);
    expect(body.size).toBe(5_000_000);
    expect((await body.read(4_999_990, 100)).toString()).toBe('0123456789abcdef'.repeat(2).slice(6, 16));
    const copy = path.join(context.tempDir, 'saved.txt');
    await body.saveTo(copy);
    expect(readFileSync(copy).length).toBe(5_000_000);
    await body.dispose();
    expect(readdirSync(context.tempDir).filter((name) => name.startsWith('response-'))).toEqual([]);
  });
});

describe('stopping', () => {
  it('cancels a slow request at once and closes the connection', async () => {
    const controller = new AbortController();
    const sent = context.engine.execute(request(`${context.server.url}/slow?ms=30000&id=cancel`), {
      signal: controller.signal,
    });
    await expect.poll(() => context.server.requests.at(-1)?.url).toContain('id=cancel');
    const cancelledAt = performance.now();
    controller.abort();
    expect((await sent).error?.kind).toBe('cancelled');
    expect(performance.now() - cancelledAt).toBeLessThan(100);
    await expect.poll(() => context.server.aborted.join()).toContain('id=cancel');
  });

  it('cancels in the middle of a download and removes the temporary file', async () => {
    const controller = new AbortController();
    const sent = context.engine.execute(request(`${context.server.url}/large?bytes=2000000000`), {
      signal: controller.signal,
    });
    const files = () => readdirSync(context.tempDir).filter((name) => name.startsWith('response-'));
    await expect.poll(files).toHaveLength(1);
    controller.abort();
    expect((await sent).error?.kind).toBe('cancelled');
    await expect.poll(files).toHaveLength(0);
  });

  it('sends nothing when it was cancelled before it started', async () => {
    const before = context.server.requests.length;
    const result = await context.engine.execute(request(`${context.server.url}/echo`), {
      signal: AbortSignal.abort(),
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(result.error?.kind).toBe('cancelled');
    expect(context.server.requests.length).toBe(before);
  });

  it('times out before the answer and during a trickling one', async () => {
    for (const target of ['/slow?ms=5000', '/drip?count=100&ms=50']) {
      const result = await send(context.server.url + target, { settings: { timeoutMs: 150 } });
      expect(result.error?.kind).toBe('timeout');
      expect(result.timings.total).toBeLessThan(1000);
    }
  });
});

describe('TLS', () => {
  it('refuses a self-signed certificate with verification on and accepts it with it off', async () => {
    const url = `${context.server.httpsUrl}/json`;
    const strict = await send(url);
    expect(strict.error).toMatchObject({ kind: 'tls', code: 'DEPTH_ZERO_SELF_SIGNED_CERT' });
    expect(strict.response).toBeUndefined();
    const relaxed = await send(url, { settings: { verifySsl: false } });
    expect(relaxed.response?.status).toBe(200);
    expect((await send(url)).error?.kind).toBe('tls');
  });

  it('explains HTTPS sent to a plain HTTP port', async () => {
    const result = await send(context.server.url.replace('http:', 'https:'));
    expect(result.error?.kind).toBe('tls');
  });
});

describe('failures', () => {
  // Checked without a lookup, because some networks answer for every name.
  it('explains an unknown host', () => {
    const error = Object.assign(new Error('getaddrinfo ENOTFOUND api.test'), { code: 'ENOTFOUND' });
    expect(describeNetworkError(error, new URL('http://api.test'))).toMatchObject({
      kind: 'dns',
      message: 'The host "api.test" could not be found.',
    });
  });

  it('explains a refused and a dropped connection', async () => {
    const probe = net.createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const { port } = probe.address() as net.AddressInfo;
    await new Promise((resolve) => probe.close(resolve));
    expect((await send(`http://127.0.0.1:${port}`)).error?.code).toBe('ECONNREFUSED');
    expect((await send(`${context.server.url}/reset`)).error?.kind).toBe('connection');
  });

  it('refuses a header it cannot send, without contacting the server', async () => {
    const before = context.server.requests.length;
    const result = await send(`${context.server.url}/echo`, {
      headers: [createKeyValue('Expect', '100-continue')],
    });
    expect(result.error?.kind).toBe('invalid-request');
    expect(context.server.requests.length).toBe(before);
  });
});

describe('redirects', () => {
  it('follows them, records every hop and stops at the limit', async () => {
    const followed = await send(`${context.server.url}/redirect/3`);
    expect(followed.hops.map((hop) => hop.status)).toEqual([302, 302, 302, 200]);
    const limited = await send(`${context.server.url}/redirect/3`, { settings: { maxRedirects: 2 } });
    expect(limited.error?.kind).toBe('redirect');
    expect(limited.hops).toHaveLength(3);
    const off = await send(`${context.server.url}/redirect/3`, { settings: { followRedirects: false } });
    expect(off.response?.status).toBe(302);
    expect(off.hops).toHaveLength(1);
  });

  it('sends the body again for 307 and drops it for 303', async () => {
    const post = (status: number) =>
      send(`${context.server.url}/redirect-to?status=${status}&url=/echo`, {
        method: 'POST',
        body: { mode: 'raw', language: 'text', text: 'again' },
      });
    expect(await bodyJson(await post(307))).toMatchObject({ method: 'POST', body: 'again' });
    const seeOther = await bodyJson<Echo>(await post(303));
    expect(seeOther).toMatchObject({ method: 'GET', body: '' });
    expect(seeOther.headers.map(([name]) => name.toLowerCase())).not.toContain('content-type');
  });

  it('keeps credentials on the same server and drops them on another one', async () => {
    const headers = [
      createKeyValue('Authorization', 'Bearer t'),
      createKeyValue('X-Api-Key', 'k'),
      { ...createKeyValue('X-Marked', 'm'), secret: true },
      createKeyValue('X-Plain', 'p'),
    ];
    const names = async (target: string) => {
      const result = await send(`${context.server.url}/redirect-to?url=${encodeURIComponent(target)}`, {
        headers,
        settings: { verifySsl: false },
      });
      const echo = await bodyJson<Echo>(result);
      return echo.headers.map(([name]) => name).filter((name) => /^(Auth|X-)/.test(name));
    };
    expect(await names('/echo')).toEqual(['Authorization', 'X-Api-Key', 'X-Marked', 'X-Plain']);
    expect(await names(`${context.server.httpsUrl}/echo`)).toEqual(['X-Plain']);
  });

  it('refuses to be redirected to a file', async () => {
    const result = await send(`${context.server.url}/redirect-to?url=file:///etc/passwd`);
    expect(result.error?.kind).toBe('redirect');
  });
});

describe('cookies on requests', () => {
  it('keeps cookies set during a redirect and lets a typed cookie win', async () => {
    const result = await send(`${context.server.url}/cookies/set-and-redirect`);
    expect(await bodyText(result)).toBe('{"cookie":"hop=first"}');
    const typed = await send(`${context.server.url}/cookies`, {
      headers: [createKeyValue('Cookie', 'hop=mine; extra=1')],
    });
    expect(await bodyText(typed)).toBe('{"cookie":"hop=mine; extra=1"}');
  });
});
