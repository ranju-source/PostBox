import { randomUUID } from 'node:crypto';
import { createWriteStream, type WriteStream } from 'node:fs';
import { copyFile, mkdir, open, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Writable } from 'node:stream';

const MEMORY_LIMIT = 2 * 1024 * 1024;

/** A response body, in memory when small and in a temporary file when large. */
export class ResponseBody {
  readonly size: number;
  readonly #buffer: Buffer | undefined;
  readonly #file: string | undefined;

  private constructor(size: number, buffer: Buffer | undefined, file: string | undefined) {
    this.size = size;
    this.#buffer = buffer;
    this.#file = file;
  }

  static fromBuffer(buffer: Buffer): ResponseBody {
    return new ResponseBody(buffer.length, buffer, undefined);
  }

  static fromFile(file: string, size: number): ResponseBody {
    return new ResponseBody(size, undefined, file);
  }

  get isInMemory(): boolean {
    return this.#buffer !== undefined;
  }

  async read(offset = 0, length = this.size): Promise<Buffer> {
    if (this.#buffer) return this.#buffer.subarray(offset, offset + length);
    const wanted = Math.max(0, Math.min(length, this.size - offset));
    const handle = await open(this.#file!, 'r');
    try {
      const target = Buffer.alloc(wanted);
      let filled = 0;
      while (filled < wanted) {
        const { bytesRead } = await handle.read(target, filled, wanted - filled, offset + filled);
        if (bytesRead === 0) break;
        filled += bytesRead;
      }
      return target.subarray(0, filled);
    } finally {
      await handle.close();
    }
  }

  async saveTo(destination: string): Promise<void> {
    if (this.#buffer) await writeFile(destination, this.#buffer);
    else await copyFile(this.#file!, destination);
  }

  async dispose(): Promise<void> {
    if (this.#file) await rm(this.#file, { force: true });
  }
}

/** Moves to a temporary file once the body outgrows the memory limit. */
export class BodyCollector extends Writable {
  readonly #tempDir: string;
  readonly #maxBytes: number;
  #chunks: Buffer[] = [];
  #file: { path: string; stream: WriteStream } | undefined;
  size = 0;

  constructor(tempDir: string, maxBytes: number) {
    super();
    this.#tempDir = tempDir;
    this.#maxBytes = maxBytes;
  }

  override _write(chunk: Buffer, _encoding: string, done: (error?: Error | null) => void): void {
    this.size += chunk.length;
    if (this.size > this.#maxBytes) {
      done(new BodyTooLargeError(this.#maxBytes));
      return;
    }
    if (this.#file) {
      this.#file.stream.write(chunk, done);
      return;
    }
    this.#chunks.push(chunk);
    if (this.size <= MEMORY_LIMIT) {
      done();
      return;
    }
    this.#spill().then(() => done(), done);
  }

  async #spill(): Promise<void> {
    await mkdir(this.#tempDir, { recursive: true, mode: 0o700 });
    const file = path.join(this.#tempDir, `response-${randomUUID()}`);
    const stream = createWriteStream(file, { mode: 0o600 });
    // Failures reach the pipeline through the write callbacks.
    stream.on('error', () => {});
    this.#file = { path: file, stream };
    const collected = Buffer.concat(this.#chunks);
    this.#chunks = [];
    await new Promise<void>((resolve, reject) => {
      stream.write(collected, (error) => (error ? reject(error) : resolve()));
    });
  }

  override _final(done: (error?: Error | null) => void): void {
    if (this.#file) this.#file.stream.end(() => done());
    else done();
  }

  override _destroy(error: Error | null, done: (error?: Error | null) => void): void {
    if (error && this.#file) {
      const { stream, path: file } = this.#file;
      stream.destroy();
      void rm(file, { force: true });
    }
    done(error);
  }

  result(): ResponseBody {
    return this.#file
      ? ResponseBody.fromFile(this.#file.path, this.size)
      : ResponseBody.fromBuffer(Buffer.concat(this.#chunks));
  }
}

export class BodyTooLargeError extends Error {
  readonly limit: number;
  constructor(limit: number) {
    super('The response is too large.');
    this.limit = limit;
  }
}
