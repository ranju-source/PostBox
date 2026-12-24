import { createHash } from 'node:crypto';
import http, { type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import busboy from 'busboy';
import { generate } from 'selfsigned';

const compressors: Record<string, (input: Buffer) => Promise<Buffer>> = {
  gzip: promisify(zlib.gzip),
  deflate: promisify(zlib.deflate),
  br: promisify(zlib.brotliCompress),
  zstd: promisify(zlib.zstdCompress),
};

/** 1x1 PNG. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==',
  'base64',
);

export interface RecordedRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  rawHeaders: string[];
}

export interface TestServer {
  /** `http://127.0.0.1:<port>` */
  url: string;
  /** `https://127.0.0.1:<port>`, with a certificate made for this run. */
  httpsUrl: string;
  /** Every request that arrived, oldest first. */
  requests: RecordedRequest[];
  /** Paths of requests whose client went away before the answer was complete. */
  aborted: string[];
  close(): Promise<void>;
}

export interface TestServerOptions {
  port?: number;
  httpsPort?: number;
  onRequest?: (line: string) => void;
}

interface UploadedPart {
  type: 'field' | 'file';
  name: string;
  value?: string;
  filename?: string;
  contentType: string;
  bytes?: number;
  sha256?: string;
}

export async function startTestServer(options: TestServerOptions = {}): Promise<TestServer> {
  const requests: RecordedRequest[] = [];
  const aborted: string[] = [];
  const log = options.onRequest ?? (() => {});

  const handler = (req: IncomingMessage, res: ServerResponse) => {
    const target = req.url ?? '/';
    // Editors and cloud machines probe new local ports this way. No test sends it.
    if (req.method === 'HEAD' && target === '/') {
      res.writeHead(204).end();
      return;
    }
    requests.push({ method: req.method ?? '', url: target, headers: req.headers, rawHeaders: req.rawHeaders });
    log(`${req.method} ${target}`);
    res.on('close', () => {
      if (!res.writableFinished) {
        aborted.push(target);
        log(`${req.method} ${target} -> client disconnected before the response was complete`);
      }
    });
    route(req, res, log).catch((error: unknown) => {
      if (res.headersSent) res.destroy();
      else sendJson(res, 500, { error: String(error) });
    });
  };

  const certificate = await generate([{ name: 'commonName', value: 'localhost' }], {
    keySize: 2048,
    algorithm: 'sha256',
    extensions: [
      {
        name: 'subjectAltName',
        altNames: [
          { type: 2, value: 'localhost' },
          { type: 7, ip: '127.0.0.1' },
        ],
      },
    ],
  });
  const plain = http.createServer(handler);
  const secure = https.createServer({ key: certificate.private, cert: certificate.cert }, handler);
  await listen(plain, options.port ?? 0);
  await listen(secure, options.httpsPort ?? 0);

  return {
    url: `http://127.0.0.1:${(plain.address() as AddressInfo).port}`,
    httpsUrl: `https://127.0.0.1:${(secure.address() as AddressInfo).port}`,
    requests,
    aborted,
    close: async () => {
      plain.closeAllConnections();
      secure.closeAllConnections();
      await Promise.all([plain, secure].map((s) => new Promise((done) => s.close(done))));
    },
  };
}

function listen(server: http.Server | https.Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

function headerPairs(req: IncomingMessage): [string, string][] {
  const pairs: [string, string][] = [];
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    pairs.push([req.rawHeaders[i]!, req.rawHeaders[i + 1]!]);
  }
  return pairs;
}

function parseUpload(req: IncomingMessage): Promise<UploadedPart[]> {
  return new Promise((resolve, reject) => {
    const parts: UploadedPart[] = [];
    const parser = busboy({ headers: req.headers, defParamCharset: 'utf8' });
    parser.on('field', (name, value, info) => {
      parts.push({ type: 'field', name, value, contentType: info.mimeType });
    });
    parser.on('file', (name, stream, info) => {
      const hash = createHash('sha256');
      const part: UploadedPart = {
        type: 'file',
        name,
        filename: info.filename,
        contentType: info.mimeType,
      };
      parts.push(part);
      let bytes = 0;
      stream.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        hash.update(chunk);
      });
      stream.on('end', () => {
        part.bytes = bytes;
        part.sha256 = hash.digest('hex');
      });
    });
    parser.on('error', reject);
    parser.on('close', () => resolve(parts));
    req.pipe(parser);
  });
}

const wait = (ms: number, res: ServerResponse) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      res.off('close', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    res.on('close', done);
  });

async function route(req: IncomingMessage, res: ServerResponse, log: (line: string) => void): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const [, name = '', argument = ''] = url.pathname.split('/');
  const query = url.searchParams;

  switch (name) {
    case 'echo': {
      const body = await readBody(req);
      return sendJson(res, 200, {
        method: req.method,
        path: req.url,
        query: [...query],
        headers: headerPairs(req),
        body: body.toString('utf8'),
        bodyBytes: body.length,
        bodySha256: createHash('sha256').update(body).digest('hex'),
      });
    }
    case 'upload': {
      const parts = await parseUpload(req);
      for (const part of parts) {
        if (part.type === 'file') {
          log(`  received file "${part.filename}" ${part.bytes} bytes sha256 ${part.sha256}`);
        }
      }
      return sendJson(res, 200, { parts });
    }
    case 'json':
      return sendJson(res, 200, {
        service: 'postbox-test-server',
        ok: true,
        items: [
          { id: 1, name: 'First' },
          { id: 2, name: 'Second' },
        ],
      });
    case 'precise-json':
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"id":12345678901234567890,"price":1.10,"empty":{},"list":[]}');
      return;
    case 'xml':
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      res.end('<?xml version="1.0"?><note><to>Asha</to><empty/><body>Hello</body></note>');
      return;
    case 'slow': {
      const ms = Number(query.get('ms') ?? 10_000);
      await wait(ms, res);
      if (res.destroyed) return;
      return sendJson(res, 200, { waitedMs: ms });
    }
    case 'drip': {
      const count = Number(query.get('count') ?? 100);
      const ms = Number(query.get('ms') ?? 100);
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      for (let i = 0; i < count && !res.destroyed; i++) {
        res.write(`line ${i}\n`);
        await wait(ms, res);
      }
      res.end();
      return;
    }
    case 'compressed': {
      const compress = compressors[argument];
      if (!compress) return sendJson(res, 404, { error: 'unknown encoding' });
      const text = JSON.stringify({ encoding: argument, filler: 'postbox '.repeat(500) });
      const body = await compress(Buffer.from(text));
      res.writeHead(Number(query.get('status') ?? 200), {
        'Content-Type': 'application/json',
        'Content-Encoding': argument,
        'Content-Length': body.length,
      });
      res.end(body);
      return;
    }
    case 'bad-gzip':
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Encoding': 'gzip' });
      res.end('this is not gzip');
      return;
    case 'redirect': {
      const left = Number(argument);
      res.writeHead(302, { Location: left > 1 ? `/redirect/${left - 1}` : '/echo' });
      res.end();
      return;
    }
    case 'redirect-to': {
      await readBody(req);
      res.writeHead(Number(query.get('status') ?? 302), { Location: query.get('url') ?? '/echo' });
      res.end();
      return;
    }
    case 'status': {
      const status = Number(argument);
      if (status === 204 || status === 304) {
        res.writeHead(status);
        res.end();
        return;
      }
      return sendJson(res, status, { status });
    }
    case 'large': {
      const total = Number(query.get('bytes') ?? 10_000_000);
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': total });
      const line = Buffer.from('0123456789abcdef'.repeat(4096));
      for (let sent = 0; sent < total && !res.destroyed; sent += line.length) {
        const more = res.write(line.subarray(0, Math.min(line.length, total - sent)));
        if (!more) {
          await new Promise<void>((resolve) => {
            const resume = () => {
              res.off('drain', resume);
              res.off('close', resume);
              resolve();
            };
            res.on('drain', resume);
            res.on('close', resume);
          });
        }
      }
      res.end();
      return;
    }
    case 'cookies': {
      if (argument === 'set') {
        const attributes = query.get('attributes');
        const cookies = [...query]
          .filter(([key]) => key !== 'attributes')
          .map(([key, value]) => `${key}=${value}; Path=/${attributes ? `; ${attributes}` : ''}`);
        res.setHeader('Set-Cookie', cookies);
        return sendJson(res, 200, { set: cookies.length });
      }
      if (argument === 'set-and-redirect') {
        res.writeHead(302, { 'Set-Cookie': 'hop=first; Path=/', Location: '/cookies' });
        res.end();
        return;
      }
      return sendJson(res, 200, { cookie: req.headers.cookie ?? null });
    }
    case 'html':
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(hostilePage(`http://${req.headers.host}`));
      return;
    case 'image':
    case 'beacon':
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(PIXEL);
      return;
    case 'style.css':
      res.writeHead(200, { 'Content-Type': 'text/css' });
      res.end('h1 { color: rgb(1, 2, 3); }');
      return;
    case 'latin1':
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=iso-8859-1' });
      res.end(Buffer.from('caf\xe9', 'latin1'));
      return;
    case 'binary':
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(Buffer.from(Array.from({ length: 256 }, (_, i) => i)));
      return;
    case 'reset':
      req.socket.destroy();
      return;
    default:
      return sendJson(res, 404, { error: 'not found', path: url.pathname });
  }
}

/** Tries every way out of the preview that a response could use. */
function hostilePage(origin: string): string {
  return `<!doctype html>
<html><head><title>Preview test</title>
<link rel="stylesheet" href="/style.css">
<meta http-equiv="refresh" content="1; url=${origin}/beacon/meta-refresh">
</head><body style="font-family: sans-serif">
<h1 id="title">Preview test page</h1>
<p id="script-status">Scripts did not run.</p>
<img id="remote" src="${origin}/beacon/image" alt="remote" width="20" height="20" onerror="this.title='error-handler-ran'">
<iframe src="${origin}/beacon/frame"></iframe>
<form id="form" action="${origin}/beacon/form" method="post"><button id="submit">Submit</button></form>
<a id="link" href="${origin}/beacon/link">Link</a>
<a id="popup" href="${origin}/beacon/popup" target="_blank">New window</a>
<script>
document.getElementById('script-status').textContent = 'SCRIPT RAN';
fetch('${origin}/beacon/fetch');
</script>
</body></html>`;
}
