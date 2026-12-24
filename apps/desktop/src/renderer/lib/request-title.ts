import type { RequestDefinition } from '@postbox/core';

/** What a request is called until it gets a name of its own. */
export function requestTitle(request: RequestDefinition): string {
  const address = request.url
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .split(/[?#]/)[0]!;
  if (address === '') return 'New request';
  const segments = address
    .slice(address.lastIndexOf('@') + 1)
    .split('/')
    .filter(Boolean);
  return segments.length > 1 ? segments.slice(1).join('/') : (segments[0] ?? 'New request');
}
