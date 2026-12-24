import { describe, expect, it } from 'vitest';
import {
  blankUrlSecrets,
  buildUrl,
  createKeyValue,
  MASK,
  maskUrl,
  syncPathVariables,
  syncQueryFromUrl,
  syncUrlFromQuery,
  type KeyValue,
} from '../src/index.ts';

const pairs = (rows: readonly KeyValue[]) => rows.map((row) => [row.key, row.value]);

describe('address to parameters', () => {
  it('reads, decodes and keeps order and duplicates', () => {
    const rows = syncQueryFromUrl('http://x/p?a=1&b=two%20words&a=3&flag&q=x+y#frag?no=1', []);
    expect(pairs(rows)).toEqual([
      ['a', '1'],
      ['b', 'two words'],
      ['a', '3'],
      ['flag', ''],
      ['q', 'x y'],
    ]);
  });

  it('survives malformed percent signs', () => {
    expect(pairs(syncQueryFromUrl('x?a=100%&b=%zz', []))).toEqual([
      ['a', '100%'],
      ['b', '%zz'],
    ]);
  });

  it('keeps row identity, descriptions and disabled rows while typing', () => {
    const first = { ...createKeyValue('a', '1'), description: 'first' };
    const off = { ...createKeyValue('off', 'x'), enabled: false };
    const last = createKeyValue('b', '2');
    const rows = syncQueryFromUrl('x?a=12&b=2&c=3', [first, off, last]);
    expect(rows.map((row) => row.id).slice(0, 3)).toEqual([first.id, off.id, last.id]);
    expect(rows[0]).toMatchObject({ value: '12', description: 'first' });
    expect(rows[1]).toMatchObject({ key: 'off', enabled: false });
    expect(rows[3]).toMatchObject({ key: 'c', value: '3' });
  });

  it('drops the row when its parameter is deleted from the address', () => {
    expect(syncQueryFromUrl('x', [createKeyValue('a', '1')])).toEqual([]);
  });
});

describe('parameters to address', () => {
  it('escapes only characters that would change the meaning', () => {
    const url = syncUrlFromQuery('http://x/p#top', [
      createKeyValue('a&b', 'c=d&e'),
      createKeyValue('name', 'José #1 100% a+b'),
    ]);
    expect(url).toBe('http://x/p?a%26b=c=d%26e&name=José%20%231%20100%25%20a%2Bb#top');
    expect(pairs(syncQueryFromUrl(url, []))).toEqual([
      ['a&b', 'c=d&e'],
      ['name', 'José #1 100% a+b'],
    ]);
  });

  it('leaves the text of untouched parameters exactly as typed', () => {
    const typed = 'x?flag&t=a+b%2Fc&n=1';
    const rows = syncQueryFromUrl(typed, []);
    rows[2] = { ...rows[2]!, value: '2' };
    expect(syncUrlFromQuery(typed, rows)).toBe('x?flag&t=a+b%2Fc&n=2');
  });

  it('leaves out disabled and empty rows, and the question mark with them', () => {
    const rows = [{ ...createKeyValue('a', '1'), enabled: false }, createKeyValue()];
    expect(syncUrlFromQuery('x?a=1', rows)).toBe('x');
  });
});

describe('path variables', () => {
  it('finds names in the path but not in the port, query or scheme', () => {
    const rows = syncPathVariables('http://localhost:3000/users/:id/posts/:post_id?x=/:no', []);
    expect(rows.map((row) => row.key)).toEqual(['id', 'post_id']);
  });

  it('keeps values while a name is edited', () => {
    const [row] = syncPathVariables('/users/:id', []);
    expect(syncPathVariables('/users/:idx', [{ ...row!, value: '7' }])[0]).toMatchObject({
      key: 'idx',
      value: '7',
    });
  });

  it('fills in and escapes values, and leaves empty ones as typed', () => {
    const url = 'localhost:3000/users/:id/files/:file';
    const pathVariables = [createKeyValue('id', 'a/b c'), createKeyValue('file')];
    expect(buildUrl({ url, pathVariables }).href).toBe('http://localhost:3000/users/a%2Fb%20c/files/:file');
  });
});

describe('buildUrl', () => {
  const build = (url: string) => buildUrl({ url, pathVariables: [] });

  it('adds http:// when the scheme is missing', () => {
    expect(build(' localhost:3000/a ').href).toBe('http://localhost:3000/a');
    expect(build('https://example.test').href).toBe('https://example.test/');
  });

  it.each(['', 'http://', 'ftp://files.test', 'http://a b/', 'file:///etc/passwd'])('refuses %j', (url) => {
    expect(() => build(url)).toThrow();
  });
});

describe('hiding secrets in addresses', () => {
  it('masks passwords and credential-like parameters', () => {
    expect(maskUrl('https://me:hunter22@x.test/p?api_key=abc&page=2&access_token=t')).toBe(
      'https://me:••••••@x.test/p?api_key=••••••&page=2&access_token=••••••',
    );
  });

  it('masks parameters that the user marked', () => {
    const row = { ...createKeyValue('customer', '42'), secret: true };
    expect(maskUrl('x?customer=42', [row])).toBe('x?customer=••••••');
  });

  it('does not mistake a port for a password', () => {
    expect(blankUrlSecrets('http://localhost:3000/a?b=1', [])).toEqual({
      url: 'http://localhost:3000/a?b=1',
      hasSecrets: false,
    });
  });
});

describe('variables in the address', () => {
  it('keeps names readable in both directions', () => {
    const url = 'https://{{host}}/a?q={{ my.name }}&x=1';
    const rows = syncQueryFromUrl(url, []);
    expect(rows.map((row) => row.value)).toEqual(['{{ my.name }}', '1']);
    const edited = [{ ...rows[0]!, value: '{{other}} &' }, rows[1]!];
    expect(syncUrlFromQuery(url, edited)).toBe('https://{{host}}/a?q={{other}}%20%26&x=1');
  });

  it('does not treat the name of a variable as a secret', () => {
    const url = 'https://me:{{password}}@x.test/?token={{token}}';
    expect(maskUrl(url)).toBe(url);
    expect(blankUrlSecrets(url, [])).toEqual({ url, hasSecrets: false });
    expect(maskUrl('https://x.test/?token=a{{b}}')).toBe(`https://x.test/?token=${MASK}`);
  });
});
