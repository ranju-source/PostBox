import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { bodyContentType, formatBytes, type FileRef, type ResolvedBody } from '@postbox/core';
import { ExecutionFailure } from './errors.ts';

export interface PreparedBody {
  contentType: string | undefined;
  length: number;
  /** Called once per attempt, because a redirect can send the body again. */
  open(): Buffer | Readable;
  /** What the console shows. Files appear as a short note instead of their content. */
  preview: string;
}

const FILE_TYPES: Record<string, string> = {
  '.csv': 'text/csv',
  '.gif': 'image/gif',
  '.html': 'text/html',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain',
  '.webp': 'image/webp',
  '.xml': 'application/xml',
  '.zip': 'application/zip',
};

export async function prepareBody(body: ResolvedBody): Promise<PreparedBody | undefined> {
  switch (body.mode) {
    case 'none':
      return undefined;
    case 'raw':
      return textBody(body.text, bodyContentType(body));
    case 'graphql':
      return textBody(graphqlPayload(body.query, body.variables), bodyContentType(body));
    case 'urlencoded': {
      const fields = body.fields.filter((row) => row.enabled && (row.key || row.value));
      const encoded = new URLSearchParams(
        fields.map((row): [string, string] => [row.key, row.value]),
      ).toString();
      return textBody(encoded, bodyContentType(body));
    }
    case 'binary': {
      if (!body.file) throw fileFailure('Choose a file to send as the body.');
      const size = await fileSize(body.file);
      const file = body.file;
      return {
        contentType: bodyContentType(body),
        length: size,
        open: () => Readable.from(readFile(file, size)),
        preview: fileNote(file, size),
      };
    }
    case 'form-data':
      return multipartBody(body.parts);
  }
}

function textBody(text: string, contentType: string | undefined): PreparedBody {
  const bytes = Buffer.from(text, 'utf8');
  return { contentType, length: bytes.length, open: () => bytes, preview: text };
}

function graphqlPayload(query: string, variables: string): string {
  if (variables.trim() === '') return JSON.stringify({ query });
  try {
    JSON.parse(variables);
  } catch (error) {
    throw new ExecutionFailure({
      kind: 'invalid-request',
      message: `The GraphQL variables are not valid JSON: ${(error as Error).message}`,
    });
  }
  // Inserted as text so that large numbers keep every digit.
  return `{"query":${JSON.stringify(query)},"variables":${variables.trim()}}`;
}

type FormParts = Extract<ResolvedBody, { mode: 'form-data' }>['parts'];
type Segment = Buffer | { file: FileRef; size: number };

async function multipartBody(parts: FormParts): Promise<PreparedBody> {
  const boundary = `----PostboxFormBoundary${randomBytes(12).toString('hex')}`;
  const segments: Segment[] = [];
  const preview: string[] = [];
  const add = (text: string) => {
    segments.push(Buffer.from(text, 'utf8'));
    preview.push(text);
  };

  for (const part of parts) {
    if (!part.enabled || (part.key === '' && part.type === 'text' && part.value === '')) continue;
    if (part.type === 'text') {
      const type = part.contentType ? `Content-Type: ${headerSafe(part.contentType)}\r\n` : '';
      add(
        `--${boundary}\r\nContent-Disposition: form-data; name="${escapeName(part.key)}"\r\n${type}\r\n${part.value}\r\n`,
      );
      continue;
    }
    if (part.files.length === 0) {
      throw fileFailure(`Choose a file for the form field "${part.key}", or turn the row off.`);
    }
    for (const file of part.files) {
      const size = await fileSize(file);
      const type =
        headerSafe(part.contentType ?? '') ||
        FILE_TYPES[path.extname(file.name).toLowerCase()] ||
        'application/octet-stream';
      add(
        `--${boundary}\r\nContent-Disposition: form-data; name="${escapeName(part.key)}"; filename="${escapeName(file.name)}"\r\nContent-Type: ${type}\r\n\r\n`,
      );
      segments.push({ file, size });
      preview.push(fileNote(file, size));
      add('\r\n');
    }
  }
  add(`--${boundary}--\r\n`);

  const length = segments.reduce(
    (total, segment) => total + (Buffer.isBuffer(segment) ? segment.length : segment.size),
    0,
  );
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    length,
    open: () => Readable.from(readSegments(segments)),
    preview: preview.join(''),
  };
}

async function* readSegments(segments: Segment[]): AsyncGenerator<Buffer> {
  for (const segment of segments) {
    if (Buffer.isBuffer(segment)) yield segment;
    else yield* readFile(segment.file, segment.size);
  }
}

/** Sends exactly `size` bytes, because Content-Length was already promised. */
async function* readFile(file: FileRef, size: number): AsyncGenerator<Buffer> {
  if (size === 0) return;
  let read = 0;
  try {
    for await (const chunk of createReadStream(file.path, { end: size - 1 })) {
      read += (chunk as Buffer).length;
      yield chunk as Buffer;
    }
  } catch (error) {
    throw fileFailure(`"${file.name}" could not be read: ${(error as Error).message}`);
  }
  if (read < size) throw fileFailure(`"${file.name}" became shorter while it was being sent.`);
}

async function fileSize(file: FileRef): Promise<number> {
  try {
    const info = await stat(file.path);
    if (info.isFile()) return info.size;
  } catch {
    // Reported below.
  }
  throw fileFailure(`"${file.name}" can no longer be read. Choose the file again.`);
}

function fileFailure(message: string): ExecutionFailure {
  return new ExecutionFailure({ kind: 'file', message });
}

function fileNote(file: FileRef, size: number): string {
  return `<${file.name}, ${formatBytes(size)}>`;
}

/** The escaping that browsers use for names in multipart headers. */
function escapeName(name: string): string {
  return name.replaceAll('\r', '%0D').replaceAll('\n', '%0A').replaceAll('"', '%22');
}

function headerSafe(value: string): string {
  return value.replace(/[\r\n]/g, ' ').trim();
}
