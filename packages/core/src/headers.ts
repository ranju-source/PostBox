import type { ResolvedRequest, RawLanguage } from './request.ts';

export type HeaderPair = [name: string, value: string];

export const USER_AGENT = 'Postbox/0.1';

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
// eslint-disable-next-line no-control-regex
const INVALID_VALUE = /[^\t\x20-\x7e\x80-\xff]/;

/** Explains a problem in plain words, or returns undefined when the header can be sent. */
export function headerProblem(name: string, value: string | undefined): string | undefined {
  const lower = name.trim().toLowerCase();
  if (lower === '') return value ? 'This header needs a name.' : undefined;
  if (!TOKEN.test(name.trim())) {
    return `"${name}" is not a valid header name. Use letters, digits and hyphens.`;
  }
  switch (lower) {
    case 'expect':
      return 'Postbox cannot send an Expect header. Turn this row off to send the request.';
    case 'transfer-encoding':
      return 'Postbox sets Transfer-Encoding itself, based on the body. Turn this row off.';
    case 'content-length':
      return 'Postbox calculates Content-Length from the body. Turn this row off.';
    case 'keep-alive':
    case 'upgrade':
      return `Postbox manages the connection itself, so "${name}" cannot be set. Turn this row off.`;
    case 'connection':
      if (value !== undefined && !/^(close|keep-alive)$/i.test(value.trim())) {
        return 'Connection can only be "close" or "keep-alive".';
      }
  }
  if (value !== undefined && INVALID_VALUE.test(value)) {
    return `The value of "${name}" contains a line break or a character that headers cannot carry.`;
  }
  return undefined;
}

export function methodProblem(method: string): string | undefined {
  if (method.trim() === '') return 'Choose a method.';
  if (!TOKEN.test(method)) return `"${method}" is not a valid method name.`;
  if (method.toUpperCase() === 'CONNECT') {
    return 'CONNECT opens a proxy tunnel and cannot be sent as a request.';
  }
  return undefined;
}

export const RAW_CONTENT_TYPES: Record<RawLanguage, string> = {
  json: 'application/json',
  xml: 'application/xml',
  text: 'text/plain',
  html: 'text/html',
  javascript: 'application/javascript',
};

export function bodyContentType(body: { mode: string; language?: RawLanguage }): string | undefined {
  switch (body.mode) {
    case 'raw':
      return RAW_CONTENT_TYPES[body.language ?? 'text'];
    case 'graphql':
      return 'application/json';
    case 'urlencoded':
      return 'application/x-www-form-urlencoded';
    case 'form-data':
      return 'multipart/form-data';
    case 'binary':
      return 'application/octet-stream';
    default:
      return undefined;
  }
}

/** Headers added to every request unless a row with the same name replaces them. */
export function automaticHeaders(
  request: { headers: readonly { key: string; enabled: boolean }[]; body: ResolvedRequest['body'] | { mode: string; language?: RawLanguage } },
): HeaderPair[] {
  const own = new Set(
    request.headers.filter((row) => row.enabled).map((row) => row.key.trim().toLowerCase()),
  );
  const automatic: HeaderPair[] = [
    ['User-Agent', USER_AGENT],
    ['Accept', '*/*'],
    ['Accept-Encoding', 'gzip, deflate, br, zstd'],
  ];
  const contentType = bodyContentType(request.body);
  if (contentType) automatic.push(['Content-Type', contentType]);
  return automatic.filter(([name]) => !own.has(name.toLowerCase()));
}
