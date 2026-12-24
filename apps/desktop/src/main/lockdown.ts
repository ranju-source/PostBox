import type { Session, WebContents } from 'electron';
import { PREVIEW_SCHEME } from '../shared/channels.ts';
import { APP_SCHEME } from './protocols.ts';

const LOCAL_SCHEMES = new Set([
  `${APP_SCHEME}:`,
  `${PREVIEW_SCHEME}:`,
  'devtools:',
  'data:',
  'blob:',
]);

export interface NetworkRequest {
  url: string;
  resourceType: string;
  frameUrl: string | undefined;
}

/**
 * The window never needs the network: requests go out from the main process. The one
 * exception is a preview for which the user chose to load remote images and styles.
 */
export function mayReachNetwork(request: NetworkRequest, devServer: string | undefined): boolean {
  const { protocol, origin } = new URL(request.url);
  if (LOCAL_SCHEMES.has(protocol)) return true;
  if (devServer && origin.replace(/^ws/, 'http') === devServer) return true;
  if (request.resourceType !== 'image' && request.resourceType !== 'stylesheet') return false;
  if (!request.frameUrl?.startsWith(`${PREVIEW_SCHEME}://`)) return false;
  return new URL(request.frameUrl).searchParams.get('remote') === '1';
}

export function lockDownSession(session: Session, devServer: string | undefined): void {
  session.webRequest.onBeforeRequest((details, callback) => {
    callback({
      cancel: !mayReachNetwork(
        { url: details.url, resourceType: details.resourceType, frameUrl: details.frame?.url },
        devServer,
      ),
    });
  });
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.on('will-download', (event) => event.preventDefault());
}

/** The page stays where it is, and nothing can open another window. */
export function lockDownContents(contents: WebContents, isAppUrl: (url: string) => boolean): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.on('will-frame-navigate', (event) => {
    const allowed = event.isMainFrame
      ? isAppUrl(event.url)
      : event.url.startsWith(`${PREVIEW_SCHEME}://`);
    if (!allowed) event.preventDefault();
  });
}
