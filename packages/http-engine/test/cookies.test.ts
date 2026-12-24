import type { CookieRecord } from '@postbox/core';
import { describe, expect, it } from 'vitest';
import { PersistentCookieJar } from '../src/index.ts';
import { memoryCookies } from './helpers.ts';

const record = (overrides: Partial<CookieRecord>): CookieRecord => ({
  domain: 'example.com',
  path: '/',
  name: 'a',
  value: '1',
  expiresAt: null,
  secure: false,
  httpOnly: false,
  sameSite: null,
  hostOnly: true,
  ...overrides,
});
const names = (jar: PersistentCookieJar, url: string) => jar.forUrl(new URL(url)).map(([name]) => name);

describe('matching', () => {
  const jar = new PersistentCookieJar(
    memoryCookies([
      record({ name: 'host' }),
      record({ name: 'sub', hostOnly: false }),
      record({ name: 'path', path: '/admin' }),
      record({ name: 'secure', secure: true }),
      record({ name: 'old', expiresAt: Date.now() - 1000 }),
      record({ name: 'other', domain: 'example.org' }),
    ]),
  );

  it.each([
    ['http://example.com/', ['host', 'sub']],
    ['http://api.example.com/', ['sub']],
    ['http://badexample.com/', []],
    ['http://example.com/admin/users', ['path', 'host', 'sub']],
    ['http://example.com/administrator', ['host', 'sub']],
    ['https://example.com/', ['host', 'sub', 'secure']],
  ])('sends the right cookies to %s', (url, expected) => {
    expect(names(jar, url).sort()).toEqual([...expected].sort());
  });
});

describe('receiving', () => {
  it('saves, replaces and deletes', () => {
    const persistence = memoryCookies();
    const jar = new PersistentCookieJar(persistence);
    const url = new URL('http://localhost:3000/login');
    jar.receive(url, ['sid=1; HttpOnly; SameSite=Lax; Max-Age=60']);
    expect(persistence.rows).toHaveLength(1);
    expect(persistence.rows[0]).toMatchObject({ name: 'sid', httpOnly: true, sameSite: 'lax', hostOnly: true });
    expect(persistence.rows[0]!.expiresAt).toBeGreaterThan(Date.now());
    jar.receive(url, ['sid=2']);
    expect(persistence.rows.map((row) => row.value)).toEqual(['2']);
    jar.receive(url, ['sid=; Max-Age=0']);
    expect(persistence.rows).toEqual([]);
    expect(names(jar, url.href)).toEqual([]);
  });

  it('refuses cookies for other domains and public suffixes, and says why', () => {
    const persistence = memoryCookies();
    const jar = new PersistentCookieJar(persistence);
    const received = jar.receive(new URL('https://shop.example.com/'), [
      'a=1; Domain=evil.test',
      'b=1; Domain=com',
      'c=1; Domain=example.com',
    ]);
    expect(received.map((entry) => Boolean(entry.rejected))).toEqual([true, true, false]);
    expect(persistence.rows.map((row) => row.name)).toEqual(['c']);
  });

  it('survives a restart', () => {
    const persistence = memoryCookies();
    new PersistentCookieJar(persistence).receive(new URL('https://x.test/'), ['a=1', 'b=2; Domain=x.test']);
    const reopened = new PersistentCookieJar(persistence);
    expect(names(reopened, 'https://x.test/')).toEqual(['a', 'b']);
    expect(names(reopened, 'https://sub.x.test/')).toEqual(['b']);
    expect(reopened.list()).toHaveLength(2);
  });
});
