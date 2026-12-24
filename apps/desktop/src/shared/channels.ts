/** Every function the UI can call. `ipc.ts` holds the matching schemas. */
export const CHANNELS = {
  app: ['start', 'flushed', 'updateSettings'],
  vault: ['retry', 'setPassphrase', 'unlock', 'useSessionOnly', 'reset'],
  tabs: ['list', 'save', 'arrange', 'remove'],
  requests: ['send', 'cancel'],
  responses: ['text', 'hex', 'save', 'revealHeader', 'revealCookie', 'openInBrowser', 'release'],
  history: ['list', 'open', 'remove', 'clear'],
  cookies: ['list', 'reveal', 'put', 'remove', 'clear'],
  secrets: ['reveal'],
  files: ['pick', 'accept'],
} as const;

/** Messages from the main process to the UI. */
export const EVENTS = ['menu', 'flush'] as const;
export type EventName = (typeof EVENTS)[number];

export const MENU_COMMANDS = ['new-request', 'close-request', 'settings', 'cookies'] as const;
export type MenuCommand = (typeof MENU_COMMANDS)[number];

export const PREVIEW_SCHEME = 'postbox-preview';

export function previewUrl(responseId: string, remote: boolean): string {
  return `${PREVIEW_SCHEME}://response/${responseId}${remote ? '?remote=1' : ''}`;
}
