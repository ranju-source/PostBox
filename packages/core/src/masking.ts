import type { HeaderPair } from './headers.ts';
import {
  isSecretFieldRow,
  isSecretHeaderRow,
  type ResolvedRequest,
} from './request.ts';
import { isSensitiveHeader } from './secret-names.ts';
import { MASK, urlSecretValues } from './url.ts';

/** Shorter values would blank out unrelated text, so they are hidden only where they are declared. */
const MIN_SECRET_LENGTH = 4;
const MIN_BASE64_LENGTH = 6;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** The parts of a Base64 text that depend only on the secret, for each way it can line up. */
function base64Forms(secret: string): string[] {
  const bytes = new TextEncoder().encode(secret);
  const forms: string[] = [];
  for (let offset = 0; offset < 3; offset++) {
    const padded = new Uint8Array(offset + bytes.length);
    padded.set(bytes, offset);
    const encoded = toBase64(padded).replace(/=+$/, '');
    const start = Math.ceil((offset * 8) / 6);
    const end = Math.floor(((offset + bytes.length) * 8) / 6);
    const stable = encoded.slice(start, end);
    if (stable.length < MIN_BASE64_LENGTH) continue;
    forms.push(stable, stable.replaceAll('+', '-').replaceAll('/', '_'));
  }
  return forms;
}

export type Masker = (text: string) => string;

/**
 * Every log line, console entry and history record passes through a masker. It
 * cannot recognise a secret that was hashed or split up.
 */
export function createMasker(secrets: Iterable<string>): Masker {
  const forms = new Set<string>();
  for (const secret of secrets) {
    if (secret.length < MIN_SECRET_LENGTH) continue;
    forms.add(secret);
    try {
      const encoded = encodeURIComponent(secret);
      forms.add(encoded);
      forms.add(encoded.replaceAll('%20', '+'));
    } catch {
      // A lone surrogate has no URL-encoded form.
    }
    forms.add(JSON.stringify(secret).slice(1, -1));
    for (const form of base64Forms(secret)) forms.add(form);
  }
  const ordered = [...forms].sort((a, b) => b.length - a.length);
  return (text) => ordered.reduce((current, form) => current.replaceAll(form, MASK), text);
}

/** Hides a header value but keeps what helps with debugging: the scheme and cookie names. */
export function maskHeaderValue(name: string, value: string): string {
  const lower = name.toLowerCase();
  if (value === '') return value;
  if (lower === 'authorization' || lower === 'proxy-authorization') {
    const scheme = /^([A-Za-z][\w-]*)\s+\S/.exec(value)?.[1];
    return scheme ? `${scheme} ${MASK}` : MASK;
  }
  if (lower === 'cookie') {
    return value
      .split(';')
      .map((pair) => {
        const equals = pair.indexOf('=');
        return equals === -1 ? MASK : `${pair.slice(0, equals).trim()}=${MASK}`;
      })
      .join('; ');
  }
  if (lower === 'set-cookie') {
    const [pair = '', ...attributes] = value.split(';');
    const equals = pair.indexOf('=');
    const masked = equals === -1 ? MASK : `${pair.slice(0, equals)}=${MASK}`;
    return [masked, ...attributes].join(';');
  }
  return MASK;
}

export function maskHeaders(
  headers: readonly HeaderPair[],
  masker: Masker,
  secretNames: ReadonlySet<string> = new Set(),
): HeaderPair[] {
  return headers.map(([name, value]) => [
    name,
    isSensitiveHeader(name) || secretNames.has(name.toLowerCase())
      ? maskHeaderValue(name, value)
      : masker(value),
  ]);
}

/** The secret pieces inside a header value, so that they are recognised elsewhere too. */
export function headerSecretValues(name: string, value: string): string[] {
  const lower = name.toLowerCase();
  if (lower === 'cookie' || lower === 'set-cookie') {
    const pairs = lower === 'cookie' ? value.split(';') : value.split(';', 1);
    return pairs.map((pair) => pair.slice(pair.indexOf('=') + 1).trim()).filter(Boolean);
  }
  const credentials = /^[A-Za-z][\w-]*\s+(\S.*)$/.exec(value)?.[1];
  const values = [value];
  if (credentials) values.push(credentials);
  if (credentials && /^basic\s/i.test(value)) {
    try {
      const decoded = atob(credentials.trim());
      const colon = decoded.indexOf(':');
      if (colon !== -1) values.push(decoded.slice(colon + 1));
    } catch {
      // Not valid Base64, so there is no password to find.
    }
  }
  return values.filter(Boolean);
}

export function requestSecretValues(request: ResolvedRequest): string[] {
  const secrets = urlSecretValues(request.url, request.query);
  for (const row of request.headers) {
    if (isSecretHeaderRow(row)) secrets.push(...headerSecretValues(row.key, row.value));
  }
  const fields = [...request.pathVariables];
  if (request.body.mode === 'urlencoded') fields.push(...request.body.fields);
  if (request.body.mode === 'form-data') {
    for (const part of request.body.parts) if (part.type === 'text') fields.push(part);
  }
  for (const row of fields) if (isSecretFieldRow(row)) secrets.push(row.value);
  return secrets.filter(Boolean);
}
