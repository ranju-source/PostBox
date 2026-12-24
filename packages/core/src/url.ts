import { createKeyValue, isSecretFieldRow, type KeyValue, type ResolvedRequest } from './request.ts';
import { holdsOnlyVariables, isSensitiveField } from './secret-names.ts';

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

export interface SplitUrl {
  base: string;
  /** Without the leading `?`. Undefined when the address has no query string. */
  query: string | undefined;
  /** With the leading `#`, or empty. */
  hash: string;
}

export function splitUrl(url: string): SplitUrl {
  const hashAt = url.indexOf('#');
  const hash = hashAt === -1 ? '' : url.slice(hashAt);
  const rest = hashAt === -1 ? url : url.slice(0, hashAt);
  const queryAt = rest.indexOf('?');
  if (queryAt === -1) return { base: rest, query: undefined, hash };
  return { base: rest.slice(0, queryAt), query: rest.slice(queryAt + 1), hash };
}

function decodePart(text: string): string {
  const spaced = text.replaceAll('+', ' ');
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
}

/**
 * Escapes only what would change the meaning of the query string, so that the
 * address stays readable. Other characters are percent-encoded when sending.
 */
function encodePart(text: string, isKey: boolean): string {
  // The first alternative keeps `{{variables}}` as they are.
  // eslint-disable-next-line no-control-regex
  const pattern = isKey ? /\{\{[^{}&#+%=]+\}\}|[\s&#+%=\x00-\x1f]/g : /\{\{[^{}&#+%=]+\}\}|[\s&#+%\x00-\x1f]/g;
  return text.replace(pattern, (part) => (part.startsWith('{{') ? part : encodeURIComponent(part)));
}

export function encodeQueryValue(text: string): string {
  return encodePart(text, false);
}

interface QuerySegment {
  raw: string;
  key: string;
  value: string;
}

function parseSegments(query: string | undefined): QuerySegment[] {
  if (!query) return [];
  return query
    .split('&')
    .filter((raw) => raw !== '')
    .map((raw) => {
      const equals = raw.indexOf('=');
      return equals === -1
        ? { raw, key: decodePart(raw), value: '' }
        : { raw, key: decodePart(raw.slice(0, equals)), value: decodePart(raw.slice(equals + 1)) };
    });
}

/** Updates the parameter rows after the address was edited. Disabled rows keep their place. */
export function syncQueryFromUrl(url: string, previous: readonly KeyValue[]): KeyValue[] {
  const segments = parseSegments(splitUrl(url).query);
  const result: KeyValue[] = [];
  let next = 0;
  const take = (existing?: KeyValue) => {
    const segment = segments[next++];
    if (!segment) return;
    const base = existing ?? createKeyValue();
    result.push({ ...base, key: segment.key, value: segment.value, enabled: true });
  };
  for (const row of previous) {
    if (row.enabled && isInUrl(row)) take(row);
    else if (!row.enabled) result.push(row);
  }
  while (next < segments.length) take();
  return result;
}

function isInUrl(row: KeyValue): boolean {
  return row.key !== '' || row.value !== '';
}

/** Updates the address after the parameter rows were edited. Untouched parameters keep their exact text. */
export function syncUrlFromQuery(url: string, rows: readonly KeyValue[]): string {
  const { base, query, hash } = splitUrl(url);
  const unchanged = parseSegments(query);
  const parts = rows
    .filter((row) => row.enabled && isInUrl(row))
    .map((row) => {
      const value = typeof row.value === 'string' ? row.value : '';
      const index = unchanged.findIndex((s) => s.key === row.key && s.value === value);
      if (index !== -1) return unchanged.splice(index, 1)[0]!.raw;
      return `${encodePart(row.key, true)}=${encodePart(value, false)}`;
    });
  return base + (parts.length > 0 ? `?${parts.join('&')}` : '') + hash;
}

const PATH_VARIABLE = /(?<=\/):([A-Za-z_][\w-]*)(?=\/|$)/g;

function splitPath(base: string): { origin: string; path: string } {
  const scheme = SCHEME.exec(base)?.[0] ?? '';
  const slash = base.indexOf('/', scheme.length);
  return slash === -1 ? { origin: base, path: '' } : { origin: base.slice(0, slash), path: base.slice(slash) };
}

export function pathVariableNames(url: string): string[] {
  const { path } = splitPath(splitUrl(url).base);
  return [...new Set([...path.matchAll(PATH_VARIABLE)].map((match) => match[1]!))];
}

/** Keeps one row for each `:name` in the path, with the values that were already entered. */
export function syncPathVariables(url: string, previous: readonly KeyValue[]): KeyValue[] {
  const names = pathVariableNames(url);
  const known = new Map(previous.map((row) => [row.key, row]));
  // While a name is being retyped, the row at the same position carries its value over.
  const renamed = names.length === previous.length;
  return names.map((name, index) => {
    const existing = known.get(name) ?? (renamed ? previous[index] : undefined);
    return existing ? { ...existing, key: name } : createKeyValue(name);
  });
}

export class InvalidRequestError extends Error {
  override name = 'InvalidRequestError';
}

/** The absolute URL to send, with path variables filled in. */
export function buildUrl(request: Pick<ResolvedRequest, 'url' | 'pathVariables'>): URL {
  const typed = request.url.trim();
  if (typed === '') throw new InvalidRequestError('Enter a URL to send the request to.');
  const absolute = SCHEME.test(typed) ? typed : `http://${typed}`;
  const { base, query, hash } = splitUrl(absolute);
  const { origin, path } = splitPath(base);
  const values = new Map(request.pathVariables.map((row) => [row.key, row.value]));
  const filled = path.replace(PATH_VARIABLE, (match, name: string) => {
    const value = values.get(name);
    return value ? encodeURIComponent(value) : match;
  });
  let url: URL;
  try {
    url = new URL(origin + filled + (query === undefined ? '' : `?${query}`) + hash);
  } catch {
    throw new InvalidRequestError(`"${maskUrl(typed)}" is not a valid URL.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new InvalidRequestError(`Postbox can send http and https requests, not "${url.protocol.slice(0, -1)}".`);
  }
  return url;
}

export const MASK = '••••••';

function rewriteSecrets(url: string, rows: readonly KeyValue[], replacement: string): { text: string; found: boolean } {
  const secretKeys = new Set(rows.filter(isSecretFieldRow).map((row) => row.key));
  const { base, query, hash } = splitUrl(url);
  let found = false;
  const cleanBase = base.replace(
    /^([a-z][a-z0-9+.-]*:\/\/|)([^/@:]*):([^/@]*)@/i,
    (match, scheme: string, user: string, password: string) => {
      if (holdsOnlyVariables(password)) return match;
      found = true;
      return `${scheme}${user}:${replacement}@`;
    },
  );
  if (query === undefined) return { text: cleanBase + hash, found };
  const cleanQuery = query
    .split('&')
    .map((raw) => {
      const equals = raw.indexOf('=');
      if (equals === -1 || equals === raw.length - 1) return raw;
      const key = decodePart(raw.slice(0, equals));
      const isSecret = secretKeys.has(key) || (isSensitiveField(key) && !holdsOnlyVariables(raw.slice(equals + 1)));
      if (!isSecret) return raw;
      found = true;
      return `${raw.slice(0, equals)}=${replacement}`;
    })
    .join('&');
  return { text: `${cleanBase}?${cleanQuery}${hash}`, found };
}

/** Hides passwords and credential-like parameters. `rows` adds the ones the user marked as secret. */
export function maskUrl(url: string, rows: readonly KeyValue[] = []): string {
  return rewriteSecrets(url, rows, MASK).text;
}

export function blankUrlSecrets(url: string, rows: readonly KeyValue[]): { url: string; hasSecrets: boolean } {
  const { text, found } = rewriteSecrets(url, rows, '');
  return { url: text, hasSecrets: found };
}

export function urlSecretValues(url: string, rows: readonly KeyValue[]): string[] {
  const secretKeys = new Set(rows.filter(isSecretFieldRow).map((row) => row.key));
  const values = parseSegments(splitUrl(url).query)
    .filter((segment) => isSensitiveField(segment.key) || secretKeys.has(segment.key))
    .map((segment) => segment.value);
  const password = /^(?:[a-z][a-z0-9+.-]*:\/\/|)[^/@:]*:([^/@]*)@/i.exec(url)?.[1];
  if (password) values.push(decodePart(password), password);
  return values.filter((value) => value !== '' && !holdsOnlyVariables(value));
}
