import { Transform, type TransformCallback } from 'node:stream';
import zlib from 'node:zlib';

const LENIENT = { finishFlush: zlib.constants.Z_SYNC_FLUSH };

/** "deflate" is meant to have a zlib wrapper, but some servers leave it out. */
class InflateEither extends Transform {
  #inner: zlib.Inflate | zlib.InflateRaw | undefined;

  override _transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback): void {
    if (!this.#inner) {
      const wrapped = ((chunk[0] ?? 0) & 0x0f) === 8;
      this.#inner = wrapped ? zlib.createInflate(LENIENT) : zlib.createInflateRaw(LENIENT);
      this.#inner.on('data', (data: Buffer) => this.push(data));
      this.#inner.on('error', (error) => this.destroy(error));
    }
    this.#inner.write(chunk, () => done());
  }

  override _flush(done: TransformCallback): void {
    if (!this.#inner) return done();
    this.#inner.once('end', () => done());
    this.#inner.end();
  }
}

/** The transforms that undo a Content-Encoding header. Unknown encodings are left as they are. */
export function createDecompressors(contentEncoding: string | undefined): Transform[] {
  const encodings = (contentEncoding ?? '')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name !== '' && name !== 'identity');
  const transforms: Transform[] = [];
  for (const encoding of encodings.reverse()) {
    switch (encoding) {
      case 'gzip':
      case 'x-gzip':
        transforms.push(zlib.createGunzip(LENIENT));
        break;
      case 'deflate':
        transforms.push(new InflateEither());
        break;
      case 'br':
        transforms.push(zlib.createBrotliDecompress());
        break;
      case 'zstd':
        transforms.push(zlib.createZstdDecompress());
        break;
      default:
        return transforms;
    }
  }
  return transforms;
}
