import { describe, expect, it } from 'vitest';
import { headersAfterRedirect, nextStep } from '../src/redirect.ts';

const from = new URL('https://a.test/path/page?x=1');

describe('nextStep', () => {
  it.each([
    [301, 'POST', 'GET'],
    [302, 'POST', 'GET'],
    [303, 'POST', 'GET'],
    [303, 'PUT', 'GET'],
    [303, 'HEAD', 'HEAD'],
    [301, 'PUT', 'PUT'],
    [307, 'POST', 'POST'],
    [308, 'DELETE', 'DELETE'],
  ])('%i after %s continues with %s', (status, method, expected) => {
    expect(nextStep(from, method, status, '/next').method).toBe(expected);
  });

  it.each([
    ['other', 'https://a.test/path/other', false],
    ['//b.test/x', 'https://b.test/x', true],
    ['http://a.test/', 'http://a.test/', true],
    ['https://a.test:8443/', 'https://a.test:8443/', true],
  ])('resolves %s', (location, href, crossOrigin) => {
    expect(nextStep(from, 'GET', 302, location)).toMatchObject({ crossOrigin });
    expect(nextStep(from, 'GET', 302, location).url.href).toBe(href);
  });
});

it('drops Host, credentials and body headers when they no longer apply', () => {
  const headers = ['Host', 'Authorization', 'Content-Type', 'Accept'].map((name) => ({
    name,
    value: 'x',
    secret: false,
  }));
  const step = nextStep(from, 'POST', 302, 'https://b.test/');
  expect(headersAfterRedirect(headers, step).map((header) => header.name)).toEqual(['Accept']);
});
