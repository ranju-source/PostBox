import net from 'node:net';
import tls from 'node:tls';
import type { buildConnector } from 'undici';

export interface ConnectionTimings {
  dns?: number;
  connect?: number;
  tls?: number;
}

export interface ConnectorOptions {
  verifySsl: boolean;
  signal: AbortSignal;
  onConnected: (timings: ConnectionTimings) => void;
}

/**
 * undici does not report DNS, connect and TLS times, so sockets are opened here.
 * Aborting also destroys a socket that is still connecting.
 */
export function createConnector(options: ConnectorOptions): buildConnector.connector {
  return (target, callback) => {
    const secure = target.protocol === 'https:';
    const host = target.hostname.replace(/^\[|\]$/g, '');
    const port = Number(target.port) || (secure ? 443 : 80);
    const startedAt = performance.now();
    const timings: ConnectionTimings = {};
    let resolvedAt = startedAt;
    let connectedAt = startedAt;

    const socket = secure
      ? tls.connect({
          host,
          port,
          ALPNProtocols: ['http/1.1'],
          rejectUnauthorized: options.verifySsl,
          ...(net.isIP(host) ? {} : { servername: host }),
        })
      : net.connect({ host, port });
    socket.setNoDelay(true);

    socket.once('lookup', () => {
      resolvedAt = performance.now();
      if (!net.isIP(host)) timings.dns = resolvedAt - startedAt;
    });
    socket.once('connect', () => {
      connectedAt = performance.now();
      timings.connect = connectedAt - resolvedAt;
    });

    const abort = () => socket.destroy(new Error('aborted'));
    options.signal.addEventListener('abort', abort, { once: true });

    let settled = false;
    const finish = (error: Error | null) => {
      if (settled) return;
      settled = true;
      if (error) {
        options.signal.removeEventListener('abort', abort);
        callback(error, null);
        return;
      }
      if (secure) timings.tls = performance.now() - connectedAt;
      options.onConnected(timings);
      callback(null, socket);
    };
    socket.once(secure ? 'secureConnect' : 'connect', () => finish(null));
    socket.once('error', finish);
    socket.once('close', () => {
      options.signal.removeEventListener('abort', abort);
      finish(new Error('The connection closed before it was ready.'));
    });
    if (options.signal.aborted) abort();
  };
}
