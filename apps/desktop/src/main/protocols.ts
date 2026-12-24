import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { protocol, type Session } from 'electron';
import { PREVIEW_SCHEME } from '../shared/channels.ts';
import type { ResponseRegistry } from './responses.ts';

export const APP_SCHEME = 'postbox-app';
export const APP_ORIGIN = `${APP_SCHEME}://app`;

const PREVIEW_LIMIT = 20 * 1024 * 1024;

const APP_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  // Monaco and Radix position elements with inline styles.
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  `img-src 'self' data: ${PREVIEW_SCHEME}:`,
  "connect-src 'self'",
  "worker-src 'self'",
  `frame-src ${PREVIEW_SCHEME}:`,
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const CONTENT_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

/** Has to run before the app is ready. */
export function declareSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
    { scheme: PREVIEW_SCHEME, privileges: { standard: true } },
  ]);
}

export function serveApp(session: Session, folder: string): void {
  const root = path.resolve(folder);
  session.protocol.handle(APP_SCHEME, async (request) => {
    const { host, pathname } = new URL(request.url);
    const file = path.resolve(root, `.${decodeURIComponent(pathname === '/' ? '/index.html' : pathname)}`);
    if (`${APP_SCHEME}://${host}` !== APP_ORIGIN || !file.startsWith(root + path.sep)) {
      return new Response('Not found', { status: 404 });
    }
    try {
      return new Response(new Uint8Array(await readFile(file)), {
        headers: {
          'Content-Type': CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream',
          'Content-Security-Policy': APP_POLICY,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

/** Scripts, forms and frames stay blocked either way. `remote` allows images and styles only. */
export function previewPolicy(remote: boolean): string {
  const from = remote ? 'http: https: data:' : 'data:';
  return [
    'sandbox',
    "default-src 'none'",
    `img-src ${from}`,
    `style-src 'unsafe-inline' ${remote ? 'http: https:' : ''}`.trim(),
    'font-src data:',
    `base-uri ${remote ? 'http: https:' : "'none'"}`,
    "form-action 'none'",
  ].join('; ');
}

export function servePreviews(session: Session, responses: ResponseRegistry): void {
  session.protocol.handle(PREVIEW_SCHEME, async (request) => {
    const url = new URL(request.url);
    const remote = url.searchParams.get('remote') === '1';
    try {
      const response = responses.get(url.pathname.slice(1));
      if (!response.body || response.body.size > PREVIEW_LIMIT) throw new Error('Nothing to preview');
      const { mime, charset, kind } = response.contentType;
      if (kind !== 'html' && kind !== 'image') throw new Error('Nothing to preview');
      const parts: Uint8Array<ArrayBuffer>[] = [new Uint8Array(await response.body.read())];
      if (kind === 'html') {
        // New windows are blocked, so links do nothing instead of leaving an empty preview.
        const href = remote && response.url ? ` href="${escapeAttribute(response.url)}"` : '';
        parts.unshift(new TextEncoder().encode(`<!doctype html><base target="_blank"${href}>`));
      }
      return new Response(new Blob(parts), {
        headers: {
          'Content-Type': charset ? `${mime}; charset=${charset}` : mime,
          'Content-Security-Policy': previewPolicy(remote),
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return new Response('This response is no longer available.', { status: 404 });
    }
  });
}

function escapeAttribute(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}
