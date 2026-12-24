export type ContentKind =
  | 'json'
  | 'xml'
  | 'html'
  | 'javascript'
  | 'css'
  | 'text'
  | 'image'
  | 'binary';

export interface ContentType {
  mime: string;
  charset: string | undefined;
  kind: ContentKind;
}

export function parseContentType(header: string | undefined): ContentType {
  const [first = '', ...parameters] = (header ?? '').split(';');
  const mime = first.trim().toLowerCase();
  let charset: string | undefined;
  for (const parameter of parameters) {
    const match = /^\s*charset\s*=\s*"?([^"\s]+)"?\s*$/i.exec(parameter);
    if (match) charset = match[1]!.toLowerCase();
  }
  return { mime, charset, kind: kindOf(mime) };
}

function kindOf(mime: string): ContentKind {
  if (/[/+]json$/.test(mime) || mime === 'application/x-ndjson') return 'json';
  if (mime === 'text/html' || mime === 'application/xhtml+xml') return 'html';
  if (mime.startsWith('image/')) return 'image';
  if (/[/+]xml$/.test(mime)) return 'xml';
  if (/(java|ecma)script$/.test(mime)) return 'javascript';
  if (mime === 'text/css') return 'css';
  if (mime.startsWith('text/') || mime === 'application/x-www-form-urlencoded') return 'text';
  if (/^application\/(yaml|x-yaml|toml|graphql|sql)$/.test(mime)) return 'text';
  return 'binary';
}

/** For responses without a usable Content-Type: does the start of the body read as text? */
export function looksLikeText(sample: Uint8Array): boolean {
  if (sample.length === 0) return true;
  let suspicious = 0;
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d && byte !== 0x1b) suspicious++;
  }
  return suspicious / sample.length < 0.02;
}
