import type { ExecutionError } from '@postbox/core';

const CERTIFICATE_ERRORS: Record<string, string> = {
  DEPTH_ZERO_SELF_SIGNED_CERT: 'The server uses a self-signed certificate.',
  SELF_SIGNED_CERT_IN_CHAIN: 'The certificate chain contains a self-signed certificate.',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'The certificate could not be traced to a trusted authority.',
  UNABLE_TO_GET_ISSUER_CERT: 'The certificate could not be traced to a trusted authority.',
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: 'The certificate could not be traced to a trusted authority.',
  CERT_HAS_EXPIRED: "The server's certificate has expired.",
  CERT_NOT_YET_VALID: "The server's certificate is not valid yet.",
  CERT_REVOKED: "The server's certificate was revoked.",
  ERR_TLS_CERT_ALTNAME_INVALID: "The server's certificate is for a different host name.",
};

const SSL_HINT =
  'If you trust this server, turn off "Verify SSL certificate" in the request settings.';

interface CodedError extends Error {
  code?: string;
  errors?: CodedError[];
}

/** Turns a low-level network error into something a person can act on. */
export function describeNetworkError(error: unknown, url: URL): ExecutionError {
  const coded = error as CodedError;
  const cause = coded.cause instanceof Error ? (coded.cause as CodedError) : undefined;
  const code = coded.code ?? coded.errors?.[0]?.code ?? cause?.code ?? '';
  const host = url.hostname;

  if (CERTIFICATE_ERRORS[code]) {
    return { kind: 'tls', code, message: CERTIFICATE_ERRORS[code], hint: SSL_HINT };
  }
  if (code === 'EPROTO' || code.startsWith('ERR_SSL') || code.startsWith('ERR_TLS')) {
    return {
      kind: 'tls',
      code,
      message: `A secure connection to ${host} could not be set up.`,
      hint: 'Check that this port serves HTTPS. If it serves plain HTTP, use http:// instead.',
    };
  }
  switch (code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return {
        kind: 'dns',
        code,
        message: `The host "${host}" could not be found.`,
        hint: 'Check the spelling, and that you are connected to the right network.',
      };
    case 'ECONNREFUSED':
      return {
        kind: 'connection',
        code,
        message: `${url.host} refused the connection.`,
        hint: 'Check that the server is running and that the port is right.',
      };
    case 'ECONNRESET':
    case 'EPIPE':
    case 'UND_ERR_SOCKET':
      return {
        kind: 'connection',
        code,
        message: `${url.host} closed the connection before the response was complete.`,
      };
    case 'ETIMEDOUT':
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return { kind: 'connection', code, message: `${url.host} could not be reached.` };
  }
  if (code.startsWith('HPE_')) {
    return {
      kind: 'protocol',
      code,
      message: `${url.host} sent something that is not valid HTTP.`,
    };
  }
  return {
    kind: 'connection',
    message: coded.message || 'The request failed.',
    ...(code ? { code } : {}),
  };
}

export class ExecutionFailure extends Error {
  readonly detail: ExecutionError;
  constructor(detail: ExecutionError) {
    super(detail.message);
    this.detail = detail;
  }
}
