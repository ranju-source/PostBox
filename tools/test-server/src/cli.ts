import { startTestServer } from './server.ts';

const server = await startTestServer({
  port: Number(process.env['PORT'] ?? 4010),
  httpsPort: Number(process.env['HTTPS_PORT'] ?? 4011),
  onRequest: (line) => console.log(`${new Date().toISOString().slice(11, 23)}  ${line}`),
});

console.log(`Postbox test server

  HTTP   ${server.url}
  HTTPS  ${server.httpsUrl}  (self-signed certificate)

  POST /echo              repeats what it received
  POST /upload            reads multipart files and returns their SHA-256
  GET  /json              small JSON document
  GET  /slow?ms=10000     answers late
  GET  /redirect/3        redirects three times
  GET  /cookies/set?a=1   sets a cookie; /cookies shows what came back
  GET  /compressed/gzip   also deflate, br and zstd
  GET  /large?bytes=50000000
  GET  /html              page that tries to run scripts and call out
  GET  /status/404        any status code

Press Ctrl+C to stop.
`);
