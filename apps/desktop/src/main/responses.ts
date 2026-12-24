import {
  looksLikeText,
  parseContentType,
  type ContentType,
  type CookieRecord,
  type HeaderPair,
} from '@postbox/core';
import type { ResponseBody } from '@postbox/http-engine';

export interface OpenResponse {
  body: ResponseBody | undefined;
  contentType: ContentType;
  /** The address the body came from, for relative links in the preview. */
  url: string | undefined;
  /** Unmasked. Only single values leave the main process, when the user asks for one. */
  headers: HeaderPair[];
  cookies: CookieRecord[];
}

const HEX_LIMIT = 64 * 1024;

/** The responses shown in open tabs. The UI refers to them by id and loads only what it shows. */
export class ResponseRegistry {
  readonly #open = new Map<string, OpenResponse>();

  add(id: string, response: OpenResponse): void {
    this.#open.set(id, response);
  }

  get(id: string): OpenResponse {
    const response = this.#open.get(id);
    if (!response) throw new Error('This response is no longer open. Send the request again.');
    return response;
  }

  body(id: string): ResponseBody {
    const { body } = this.get(id);
    if (!body) throw new Error('This response has no body.');
    return body;
  }

  async release(id: string): Promise<void> {
    const response = this.#open.get(id);
    this.#open.delete(id);
    await response?.body?.dispose();
  }

  async releaseAll(): Promise<void> {
    await Promise.all([...this.#open.keys()].map((id) => this.release(id)));
  }

  async text(id: string, maxBytes: number) {
    const body = this.body(id);
    const bytes = await body.read(0, Math.min(maxBytes, body.size));
    const { kind, charset } = this.get(id).contentType;
    const isText =
      kind === 'binary' || kind === 'image'
        ? looksLikeText(bytes.subarray(0, 4096)) && kind !== 'image'
        : true;
    return {
      text: isText ? decode(bytes, charset) : '',
      complete: bytes.length === body.size,
      isText,
    };
  }

  async hex(id: string) {
    const body = this.body(id);
    const bytes = await body.read(0, Math.min(HEX_LIMIT, body.size));
    return { text: hexDump(bytes), complete: bytes.length === body.size };
  }
}

export function contentTypeOf(headers: readonly HeaderPair[]): ContentType {
  return parseContentType(headers.find(([name]) => name.toLowerCase() === 'content-type')?.[1]);
}

function decode(bytes: Buffer, charset: string | undefined): string {
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

export function hexDump(bytes: Buffer): string {
  const lines: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const row = bytes.subarray(offset, offset + 16);
    const hex = [...row].map((byte) => byte.toString(16).padStart(2, '0'));
    const left = hex.slice(0, 8).join(' ').padEnd(23);
    const right = hex.slice(8).join(' ').padEnd(23);
    const ascii = [...row]
      .map((byte) => (byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : '.'))
      .join('');
    lines.push(`${offset.toString(16).padStart(8, '0')}  ${left}  ${right}  ${ascii}`);
  }
  return lines.join('\n');
}
