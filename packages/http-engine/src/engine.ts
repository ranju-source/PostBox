import { PassThrough, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  automaticHeaders,
  buildUrl,
  headerProblem,
  InvalidRequestError,
  isSecretHeaderRow,
  methodProblem,
  type ExecutionError,
  type HeaderPair,
  type Hop,
  type ResolvedRequest,
  type Sizes,
  type Timings,
} from '@postbox/core';
import { Agent, type Dispatcher } from 'undici';
import { prepareBody, type PreparedBody } from './body.ts';
import { createConnector, type ConnectionTimings } from './connector.ts';
import type { PersistentCookieJar, ReceivedCookie } from './cookies.ts';
import { createDecompressors } from './decompress.ts';
import { describeNetworkError, ExecutionFailure } from './errors.ts';
import { headersAfterRedirect, isRedirect, nextStep } from './redirect.ts';
import { BodyCollector, BodyTooLargeError, type ResponseBody } from './response-body.ts';

const DEFAULT_MAX_BODY_BYTES = 2 * 1024 ** 3;

export interface HttpEngineOptions {
  /** Large response bodies are written here. The host decides when to empty it. */
  tempDir: string;
  cookies: PersistentCookieJar;
  maxBodyBytes?: number;
}

export interface EngineResponse {
  status: number;
  statusText: string;
  headers: HeaderPair[];
  body: ResponseBody | undefined;
}

export interface EngineResult {
  /** Every request that went out, in order. The last one produced `response`. */
  hops: Hop[];
  requestBodyPreview: string;
  response?: EngineResponse;
  cookies: ReceivedCookie[];
  timings: Timings;
  sizes: Sizes;
  error?: ExecutionError;
}

interface OutgoingHeader {
  name: string;
  value: string;
  secret: boolean;
}

interface HopResponse {
  status: number;
  statusText: string;
  headers: HeaderPair[];
  stream: Readable;
}

export class HttpEngine {
  readonly #options: HttpEngineOptions;

  constructor(options: HttpEngineOptions) {
    this.#options = options;
  }

  /** Never rejects: every failure is described in `error`, with whatever was received before it. */
  async execute(
    request: ResolvedRequest,
    options: { signal?: AbortSignal } = {},
  ): Promise<EngineResult> {
    const startedAt = performance.now();
    const result: EngineResult = {
      hops: [],
      requestBodyPreview: '',
      cookies: [],
      timings: { total: 0 },
      sizes: { requestBody: 0, responseHeaders: 0, transferred: 0, body: 0 },
    };
    const stop = new AbortController();
    const cancel = () => stop.abort(new ExecutionFailure({ kind: 'cancelled', message: 'You cancelled the request.' }));
    options.signal?.addEventListener('abort', cancel, { once: true });
    if (options.signal?.aborted) cancel();
    const { timeoutMs } = request.settings;
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            stop.abort(
              new ExecutionFailure({
                kind: 'timeout',
                message: `No complete response within ${timeoutMs} ms.`,
                hint: 'You can raise the time limit in the request settings.',
              }),
            );
          }, timeoutMs)
        : undefined;

    try {
      await untilAborted(this.#run(request, result, stop.signal), stop.signal);
    } catch (error) {
      result.error = describe(stop.signal.aborted ? stop.signal.reason : error);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', cancel);
      result.timings = { ...sumTimings(result.hops), total: performance.now() - startedAt };
    }
    return result;
  }

  async #run(request: ResolvedRequest, result: EngineResult, signal: AbortSignal): Promise<void> {
    const problem = methodProblem(request.method);
    if (problem) throw new InvalidRequestError(problem);
    let url = buildUrl(request);
    let method = request.method;
    let body = await prepareBody(request.body);
    signal.throwIfAborted();
    let headers = collectHeaders(request, url, body);
    result.requestBodyPreview = body?.preview ?? '';
    result.sizes.requestBody = body?.length ?? 0;

    // One set of connections per send keeps SSL settings apart and makes cancelling final.
    let connection: ConnectionTimings = {};
    const agent = new Agent({
      allowH2: false,
      connect: createConnector({
        verifySsl: request.settings.verifySsl,
        signal,
        onConnected: (timings) => (connection = timings),
      }),
    });
    const destroy = () => void agent.destroy().catch(() => {});
    signal.addEventListener('abort', destroy, { once: true });

    try {
      for (let redirects = 0; ; redirects++) {
        const startedAt = performance.now();
        connection = {};
        const outgoing = this.#withCookies(headers, url);
        const hop: Hop = {
          method,
          url: stripCredentials(url).href,
          requestHeaders: wireHeaders(outgoing, url, method, body),
          responseHeaders: [],
          timings: { total: 0 },
        };
        result.hops.push(hop);
        try {
          const { response, sentAt } = await dispatch(agent, url, method, outgoing, body, signal);
          const respondedAt = performance.now();
          Object.assign(hop, { status: response.status, statusText: response.statusText });
          hop.responseHeaders = response.headers;
          hop.timings = { ...connection, firstByte: respondedAt - sentAt, total: 0 };
          result.cookies.push(...this.#options.cookies.receive(url, valuesOf(response.headers, 'set-cookie')));

          const location = valuesOf(response.headers, 'location')[0];
          const follow =
            request.settings.followRedirects && isRedirect(response.status) && location !== undefined;
          if (!follow) {
            await this.#receive(result, response, method);
            hop.timings.download = performance.now() - respondedAt;
            return;
          }
          response.stream.resume();
          if (redirects >= request.settings.maxRedirects) {
            throw new ExecutionFailure({
              kind: 'redirect',
              message: `Stopped after ${redirects} redirects.`,
              hint: 'You can raise the limit in the request settings.',
            });
          }
          const step = redirectStep(url, method, response.status, location);
          headers = headersAfterRedirect(headers, step);
          url = step.url;
          method = step.method;
          if (!step.keepBody) body = undefined;
        } catch (error) {
          throw error instanceof ExecutionFailure ? error : new ExecutionFailure(describeNetworkError(error, url));
        } finally {
          hop.timings.total = performance.now() - startedAt;
        }
      }
    } finally {
      signal.removeEventListener('abort', destroy);
      destroy();
    }
  }

  async #receive(result: EngineResult, response: HopResponse, method: string): Promise<void> {
    const received: EngineResponse = {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
      body: undefined,
    };
    result.response = received;
    result.sizes.responseHeaders = headerSize(response);
    const collector = new BodyCollector(
      this.#options.tempDir,
      this.#options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES,
    );
    response.stream.on('data', (chunk: Buffer) => (result.sizes.transferred += chunk.length));
    const encoding = valuesOf(response.headers, 'content-encoding').join(',');
    const hasBody = method.toUpperCase() !== 'HEAD' && ![204, 304].includes(response.status);
    const decompressors = hasBody ? createDecompressors(encoding) : [];
    try {
      await pipeline([response.stream, ...decompressors, collector]);
    } catch (error) {
      if (error instanceof BodyTooLargeError) {
        throw new ExecutionFailure({
          kind: 'protocol',
          message: 'The response is larger than Postbox can keep, so it was stopped.',
        });
      }
      const code = (error as { code?: string }).code ?? '';
      if (/^(Z_|ERR__?ZLIB|ERR_BROTLI|ERR__ERROR_FORMAT|ERR_PADDING|ZSTD_)/.test(code)) {
        throw new ExecutionFailure({
          kind: 'protocol',
          code,
          message: `The server said the body is compressed with "${encoding}", but it could not be decompressed.`,
        });
      }
      throw error;
    }
    received.body = collector.result();
    result.sizes.body = collector.size;
  }

  /** Adds saved cookies. A cookie typed into the headers wins over a saved one with the same name. */
  #withCookies(headers: OutgoingHeader[], url: URL): OutgoingHeader[] {
    const saved = this.#options.cookies.forUrl(url);
    if (saved.length === 0) return headers;
    const typed = headers.filter((header) => header.name.toLowerCase() === 'cookie');
    const typedNames = new Set(
      typed.flatMap((h) => h.value.split(';').map((pair) => pair.split('=', 1)[0]!.trim())),
    );
    const value = [
      ...typed.map((header) => header.value),
      ...saved.filter(([name]) => !typedNames.has(name)).map(([name, v]) => `${name}=${v}`),
    ].join('; ');
    return [
      ...headers.filter((header) => !typed.includes(header)),
      { name: typed[0]?.name ?? 'Cookie', value, secret: true },
    ];
  }
}

function collectHeaders(
  request: ResolvedRequest,
  url: URL,
  body: PreparedBody | undefined,
): OutgoingHeader[] {
  const headers: OutgoingHeader[] = [];
  for (const row of request.headers) {
    if (!row.enabled) continue;
    const problem = headerProblem(row.key, row.value);
    if (problem) throw new InvalidRequestError(problem);
    const name = row.key.trim();
    if (name === '') continue;
    if (name.toLowerCase() === 'host' && headers.some((h) => h.name.toLowerCase() === 'host')) {
      throw new InvalidRequestError('Only one Host header can be sent.');
    }
    headers.push({ name, value: row.value.trim(), secret: isSecretHeaderRow(row) });
  }
  for (const [name, value] of automaticHeaders(request)) {
    const actual = name === 'Content-Type' ? (body?.contentType ?? value) : value;
    headers.push({ name, value: actual, secret: false });
  }
  // A multipart type without a boundary cannot be read by any server.
  const boundary = /boundary=\S+/.exec(body?.contentType ?? '')?.[0];
  for (const header of headers) {
    if (boundary && /^content-type$/i.test(header.name) && /^multipart\//i.test(header.value) && !/boundary=/i.test(header.value)) {
      header.value += `; ${boundary}`;
    }
  }
  if (url.username !== '' && !headers.some((h) => h.name.toLowerCase() === 'authorization')) {
    const credentials = `${decodeOrKeep(url.username)}:${decodeOrKeep(url.password)}`;
    headers.push({
      name: 'Authorization',
      value: `Basic ${Buffer.from(credentials).toString('base64')}`,
      secret: true,
    });
  }
  return headers;
}

function decodeOrKeep(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function dispatch(
  agent: Agent,
  url: URL,
  method: string,
  headers: readonly OutgoingHeader[],
  body: PreparedBody | undefined,
  signal: AbortSignal,
): Promise<{ response: HopResponse; sentAt: number }> {
  return new Promise((resolve, reject) => {
    const stream = new PassThrough();
    // Errors before the response reject this promise; later ones reach the pipeline that reads the stream.
    stream.on('error', () => {});
    let sentAt = performance.now();
    const onAbort = () => stream.destroy(signal.reason as Error);
    signal.addEventListener('abort', onAbort, { once: true });
    stream.once('close', () => signal.removeEventListener('abort', onAbort));

    const flat = headers.flatMap((header) => [header.name, header.value]);
    if (body && body.length > 0) flat.push('Content-Length', String(body.length));
    const handler: Dispatcher.DispatchHandler = {
      onRequestStart: () => {
        sentAt = performance.now();
      },
      onResponseStart: (controller, status, _headers, statusText = '') => {
        // 1xx answers come before the real one.
        if (status < 200) return;
        stream.on('drain', () => controller.resume());
        resolve({
          sentAt,
          response: { status, statusText, headers: readRawHeaders(controller.rawHeaders), stream },
        });
      },
      onResponseData: (controller, chunk) => {
        if (!stream.write(chunk)) controller.pause();
      },
      onResponseEnd: () => void stream.end(),
      onResponseError: (_controller, error) => {
        reject(error);
        stream.destroy(error);
      },
    };
    agent.dispatch(
      {
        origin: url.origin,
        path: url.pathname + url.search,
        method: method as Dispatcher.HttpMethod,
        headers: flat,
        body: body && body.length > 0 ? body.open() : null,
        headersTimeout: 0,
        bodyTimeout: 0,
      },
      handler,
    );
  });
}

function readRawHeaders(raw: unknown): HeaderPair[] {
  if (!Array.isArray(raw)) return [];
  const pairs: HeaderPair[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    pairs.push([decodeHeader(raw[i]), decodeHeader(raw[i + 1])]);
  }
  return pairs;
}

function decodeHeader(value: unknown): string {
  return Buffer.isBuffer(value) ? value.toString('latin1') : String(value);
}

/** The headers as they appear on the wire, including the ones undici writes. */
function wireHeaders(
  headers: readonly OutgoingHeader[],
  url: URL,
  method: string,
  body: PreparedBody | undefined,
): HeaderPair[] {
  const special = (name: string) => headers.find((header) => header.name.toLowerCase() === name);
  const closes = special('connection')?.value.toLowerCase() === 'close';
  const wire: HeaderPair[] = [
    ['host', special('host')?.value ?? url.host],
    ['connection', closes ? 'close' : 'keep-alive'],
  ];
  for (const { name, value } of headers) {
    if (!['host', 'connection'].includes(name.toLowerCase())) wire.push([name, value]);
  }
  if (body && body.length > 0) wire.push(['content-length', String(body.length)]);
  else if (['POST', 'PUT', 'PATCH'].includes(method)) wire.push(['content-length', '0']);
  return wire;
}

function valuesOf(headers: readonly HeaderPair[], name: string): string[] {
  return headers.filter(([key]) => key.toLowerCase() === name).map(([, value]) => value);
}

function headerSize(response: HopResponse): number {
  const statusLine = `HTTP/1.1 ${response.status} ${response.statusText}\r\n`.length;
  return response.headers.reduce((n, [k, v]) => n + k.length + v.length + 4, statusLine + 2);
}

function redirectStep(url: URL, method: string, status: number, location: string) {
  try {
    const step = nextStep(url, method, status, location);
    if (step.url.protocol === 'http:' || step.url.protocol === 'https:') return step;
  } catch {
    // Reported below.
  }
  throw new ExecutionFailure({
    kind: 'redirect',
    message: 'The server redirected to an address that Postbox cannot open.',
  });
}

function stripCredentials(url: URL): URL {
  const copy = new URL(url);
  copy.username = '';
  copy.password = '';
  copy.hash = '';
  return copy;
}

function sumTimings(hops: readonly Hop[]): Omit<Timings, 'total'> {
  const sum: Omit<Timings, 'total'> = {};
  for (const { timings } of hops) {
    for (const key of ['dns', 'connect', 'tls', 'firstByte', 'download'] as const) {
      const value = timings[key];
      if (value !== undefined) sum[key] = (sum[key] ?? 0) + value;
    }
  }
  return sum;
}

function describe(error: unknown): ExecutionError {
  if (error instanceof ExecutionFailure) return error.detail;
  if (error instanceof InvalidRequestError) return { kind: 'invalid-request', message: error.message };
  return { kind: 'connection', message: error instanceof Error ? error.message : String(error) };
}

/** Settles at once when aborted, even if a socket or file is slow to notice. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason as Error);
    if (signal.aborted) onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}
