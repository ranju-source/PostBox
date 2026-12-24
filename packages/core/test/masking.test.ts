import { describe, expect, it } from 'vitest';
import {
  createKeyValue,
  createMasker,
  createRequest,
  headerSecretValues,
  isSensitiveHeader,
  maskHeaders,
  maskHeaderValue,
  requestSecretValues,
} from '../src/index.ts';

const secret = 's3cr&t/väl+ue';

describe('createMasker', () => {
  const mask = createMasker([secret]);

  it('hides plain, URL-encoded and JSON-escaped forms', () => {
    const quoted = createMasker(['pa"ss\\word']);
    expect(mask(`x ${secret} y`)).toBe('x •••••• y');
    expect(mask(`q=${encodeURIComponent(secret)}`)).toBe('q=••••••');
    expect(quoted(JSON.stringify({ p: 'pa"ss\\word' }))).toBe('{"p":"••••••"}');
  });

  it.each(['', 'u', 'us', 'user:'])('hides Base64 with %j in front of the secret', (prefix) => {
    const encoded = Buffer.from(`${prefix}${secret}!tail`).toString('base64');
    const masked = mask(encoded);
    expect(masked).toContain('••••••');
    const readable = Buffer.from(masked.replaceAll('••••••', ''), 'base64').toString();
    expect(readable).not.toContain('s3cr');
  });

  it('hides the longer of two overlapping secrets completely', () => {
    expect(createMasker(['token', 'token-123'])('a token-123 b')).toBe('a •••••• b');
  });

  it('ignores very short values that would blank out unrelated text', () => {
    expect(createMasker(['a', ''])('a banana')).toBe('a banana');
  });
});

describe('headers', () => {
  it.each(['Authorization', 'proxy-authorization', 'Cookie', 'X-Api-Key', 'X-Auth-Token', 'apikey'])(
    'treats %s as secret',
    (name) => expect(isSensitiveHeader(name)).toBe(true),
  );
  it.each(['Accept', 'Content-Type', 'X-Request-Id', 'Keep-Alive', 'Author'])(
    'does not treat %s as secret',
    (name) => expect(isSensitiveHeader(name)).toBe(false),
  );

  it('keeps what helps with debugging', () => {
    expect(maskHeaderValue('Authorization', 'Bearer abc')).toBe('Bearer ••••••');
    expect(maskHeaderValue('Authorization', 'abc')).toBe('••••••');
    expect(maskHeaderValue('Cookie', 'a=1; b=2')).toBe('a=••••••; b=••••••');
    expect(maskHeaderValue('Set-Cookie', 'a=1=2; Path=/; Secure')).toBe('a=••••••; Path=/; Secure');
  });

  it('masks a secret that is repeated in an ordinary header', () => {
    const headers = maskHeaders([['X-Echo', 'got tok-12345']], createMasker(['tok-12345']));
    expect(headers).toEqual([['X-Echo', 'got ••••••']]);
  });

  it('finds the password inside Basic credentials', () => {
    const value = `Basic ${Buffer.from('user:pa:ss').toString('base64')}`;
    expect(headerSecretValues('Authorization', value)).toContain('pa:ss');
  });
});

it('collects secrets from every part of a request', () => {
  const marked = (key: string, value: string) => ({ ...createKeyValue(key, value), secret: true });
  const found = requestSecretValues(
    createRequest({
      url: 'https://u:urlpass@x.test/:account?token=querytoken',
      headers: [createKeyValue('Authorization', 'Bearer headertoken'), createKeyValue('A', 'plain')],
      pathVariables: [marked('account', 'pathsecret')],
      body: {
        mode: 'urlencoded',
        fields: [createKeyValue('password', 'formpass'), createKeyValue('name', 'Asha')],
      },
    }),
  );
  expect(new Set(found)).toEqual(
    new Set(['urlpass', 'querytoken', 'Bearer headertoken', 'headertoken', 'pathsecret', 'formpass']),
  );
});
