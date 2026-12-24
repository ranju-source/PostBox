import { createMasker, maskUrl } from '@postbox/core';

const URL_PATTERN = /https?:\/\/[^\s"'<>]+/g;
const HEADER_PATTERN = /\b((?:proxy-)?authorization|cookie|set-cookie)(["']?\s*[:=]\s*)[^\r\n]+/gi;

/** The only place that writes to the process output. Addresses and credentials are masked first. */
export function logError(what: string, error: unknown, secrets: Iterable<string> = []): void {
  const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(`[postbox] ${what}: ${maskLogText(text, secrets)}`);
}

export function maskLogText(text: string, secrets: Iterable<string> = []): string {
  return createMasker(secrets)(text)
    .replace(URL_PATTERN, (url) => maskUrl(url))
    .replace(HEADER_PATTERN, '$1$2••••••');
}
