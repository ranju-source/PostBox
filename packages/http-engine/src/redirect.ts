const CREDENTIAL_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie', 'host']);
const BODY_HEADERS = /^content-/;

export interface RedirectStep {
  url: URL;
  method: string;
  keepBody: boolean;
  /** True when scheme, host or port changed. Credentials stay behind. */
  crossOrigin: boolean;
}

export function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/** Follows the same method rules as browsers. Throws when Location is not a valid address. */
export function nextStep(from: URL, method: string, status: number, location: string): RedirectStep {
  const url = new URL(location, from);
  const upper = method.toUpperCase();
  const becomesGet =
    (status === 303 && upper !== 'GET' && upper !== 'HEAD') ||
    ((status === 301 || status === 302) && upper === 'POST');
  return {
    url,
    method: becomesGet ? 'GET' : method,
    keepBody: !becomesGet,
    crossOrigin: url.origin !== from.origin,
  };
}

export function headersAfterRedirect<T extends { name: string; secret: boolean }>(
  headers: readonly T[],
  step: RedirectStep,
): T[] {
  return headers.filter((header) => {
    const name = header.name.toLowerCase();
    if (!step.keepBody && BODY_HEADERS.test(name)) return false;
    return !(step.crossOrigin && (header.secret || CREDENTIAL_HEADERS.has(name)));
  });
}
