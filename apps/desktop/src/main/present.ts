import { STATUS_CODES } from 'node:http';
import {
  createMasker,
  formatBytes,
  headerSecretValues,
  isSecretFieldRow,
  isSecretHeaderRow,
  isSensitiveHeader,
  looksLikeText,
  MASK,
  maskHeaders,
  maskUrl,
  requestSecretValues,
  type ExecutionError,
  type HeaderPair,
  type Masker,
  type ResolvedRequest,
} from '@postbox/core';
import type { EngineResult } from '@postbox/http-engine';
import type { HistoryDetail } from '@postbox/storage';
import type { ConsoleEntry, ResponseView } from '../shared/ipc.ts';
import { contentTypeOf } from './responses.ts';

const CONSOLE_BODY_LIMIT = 64 * 1024;

export interface MaskedExecution {
  masker: Masker;
  url: string;
  responseHeaders: HeaderPair[];
}

/** Collects every secret that took part in a send, and masks what will be stored or shown. */
export function maskExecution(
  request: ResolvedRequest,
  result: EngineResult,
  secretVariables: readonly string[],
): MaskedExecution {
  const secrets = [...secretVariables, ...requestSecretValues(request)];
  for (const hop of result.hops) {
    for (const [name, value] of [...hop.requestHeaders, ...hop.responseHeaders]) {
      if (isSensitiveHeader(name)) secrets.push(...headerSecretValues(name, value));
    }
  }
  const masker = createMasker(secrets);
  return {
    masker,
    url: masker(describeUrl(request)),
    responseHeaders: maskHeaders(result.response?.headers ?? [], masker),
  };
}

/** A message can quote the address, which can hold a secret. */
export function maskError(error: ExecutionError, masker: Masker): ExecutionError {
  return { ...error, message: masker(error.message), ...(error.hint ? { hint: masker(error.hint) } : {}) };
}

/** The address with path variables filled in and every secret hidden. */
function describeUrl(request: ResolvedRequest): string {
  const masked = maskUrl(request.url.trim(), request.query);
  return request.pathVariables.reduce((url, row) => {
    if (row.value === '') return url;
    const shown = isSecretFieldRow(row) ? MASK : row.value;
    return url.replace(new RegExp(`/:${row.key}(?=[/?#]|$)`), () => `/${shown}`);
  }, masked);
}

export function presentResponse(
  id: string,
  sentAt: number,
  request: ResolvedRequest,
  result: EngineResult,
  masked: MaskedExecution,
): ResponseView {
  const { response } = result;
  const { mime, kind } = contentTypeOf(response?.headers ?? []);
  const size = response?.body?.size ?? 0;
  return {
    id,
    fromHistory: false,
    sentAt,
    method: request.method,
    url: masked.url,
    status: response?.status,
    statusText: response?.statusText ?? '',
    headers: masked.responseHeaders.map(([name, value], index) => ({
      name,
      value,
      revealable: value !== response!.headers[index]![1],
    })),
    cookies: result.cookies.map(({ cookie: { value, ...cookie }, rejected }) => ({
      ...cookie,
      hasValue: value !== '',
      ...(rejected ? { rejected } : {}),
    })),
    timings: result.timings,
    sizes: result.sizes,
    redirects: result.hops.slice(0, response ? -1 : undefined).flatMap((hop) =>
      hop.status === undefined
        ? []
        : [
            {
              method: hop.method,
              url: masked.masker(maskUrl(hop.url, request.query)),
              status: hop.status,
              durationMs: hop.timings.total,
            },
          ],
    ),
    body: { state: !response?.body ? 'none' : size === 0 ? 'empty' : 'available', size, mime, kind },
    error: result.error,
  };
}

/** What was saved in history. Its headers were masked before they were written. */
export function presentHistory(id: string, detail: HistoryDetail): ResponseView {
  const { mime, kind } = contentTypeOf(detail.responseHeaders);
  const state = detail.bodyState === 'stored' ? 'available' : detail.bodyState;
  return {
    id,
    fromHistory: true,
    sentAt: detail.sentAt,
    method: detail.method,
    url: detail.url,
    status: detail.status ?? undefined,
    statusText: STATUS_CODES[detail.status ?? 0] ?? '',
    headers: detail.responseHeaders.map(([name, value]) => ({ name, value, revealable: false })),
    cookies: [],
    timings: detail.timings,
    sizes: { body: detail.sizeBytes },
    redirects: [],
    body: { state: detail.status === null ? 'none' : state, size: detail.sizeBytes, mime, kind },
    error: detail.error,
  };
}

export async function presentConsole(
  id: string,
  sentAt: number,
  request: ResolvedRequest,
  result: EngineResult,
  masked: MaskedExecution,
): Promise<ConsoleEntry> {
  const { masker } = masked;
  const secretHeaders = new Set(request.headers.filter(isSecretHeaderRow).map((row) => row.key.trim().toLowerCase()));
  const last = result.hops.length - 1;
  const exchanges = await Promise.all(
    result.hops.map(async (hop, index) => {
      const url = new URL(hop.url);
      const target = maskUrl(url.pathname + url.search, request.query);
      const sendsBody = hop.requestHeaders.some(([name]) => /^content-(type|length)$/i.test(name));
      const requestBody = sendsBody ? limit(maskBodyFields(request, result.requestBodyPreview)) : '';
      const requestText = [
        `${hop.method} ${masker(target)} HTTP/1.1`,
        ...headerLines(maskHeaders(hop.requestHeaders, masker, secretHeaders)),
        '',
        masker(requestBody),
      ].join('\n');
      if (hop.status === undefined) return { request: requestText.trimEnd() };
      const responseBody = index === last ? await consoleBody(result) : '';
      const responseText = [
        `HTTP/1.1 ${hop.status} ${hop.statusText ?? ''}`.trimEnd(),
        ...headerLines(maskHeaders(hop.responseHeaders, masker)),
        '',
        masker(responseBody),
      ].join('\n');
      return { request: requestText.trimEnd(), response: responseText.trimEnd() };
    }),
  );
  return {
    id,
    sentAt,
    method: request.method,
    url: masked.url,
    status: result.response?.status,
    durationMs: result.timings.total,
    error: result.error,
    exchanges,
  };
}

function headerLines(headers: readonly HeaderPair[]): string[] {
  return headers.map(([name, value]) => `${name}: ${value}`);
}

/** Short secrets are not searched for in free text, so form fields are masked by name. */
function maskBodyFields(request: ResolvedRequest, preview: string): string {
  if (request.body.mode !== 'urlencoded') return preview;
  return maskUrl(`?${preview}`, request.body.fields).slice(1);
}

function limit(text: string): string {
  return text.length <= CONSOLE_BODY_LIMIT
    ? text
    : `${text.slice(0, CONSOLE_BODY_LIMIT)}\n… ${formatBytes(text.length)} in total`;
}

async function consoleBody({ response }: EngineResult): Promise<string> {
  const body = response?.body;
  if (!body || body.size === 0) return '';
  const bytes = await body.read(0, CONSOLE_BODY_LIMIT);
  if (!looksLikeText(bytes.subarray(0, 4096))) return `<binary, ${formatBytes(body.size)}>`;
  const text = bytes.toString('utf8');
  return body.size > bytes.length ? `${text}\n… ${formatBytes(body.size)} in total` : text;
}
