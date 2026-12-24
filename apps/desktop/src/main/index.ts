import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, nativeTheme, session, type WebFrameMain } from 'electron';
import { NewerDatabaseError } from '@postbox/storage';
import type { EventName, MenuCommand } from '../shared/channels.ts';
import { registerIpc, reportUnexpected } from './ipc.ts';
import { safeStorageKeyProvider } from './key-provider.ts';
import { lockDownContents, lockDownSession } from './lockdown.ts';
import { logError } from './log.ts';
import { installMenu } from './menu.ts';
import { APP_ORIGIN, declareSchemes, serveApp, servePreviews } from './protocols.ts';
import { Services } from './services.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const FLUSH_TIMEOUT_MS = 2000;

/** Only `npm run dev` sets this, and packaged builds ignore it. */
const devServer = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']?.replace(/\/$/, '');
const startUrl = `${devServer ?? APP_ORIGIN}/`;

if (process.env['POSTBOX_DATA_DIR']) app.setPath('userData', path.resolve(process.env['POSTBOX_DATA_DIR']));

let services: Services | undefined;
let window: BrowserWindow | undefined;
let quitting = false;
let onFlushed: (() => void) | undefined;

function isAppUrl(url: string): boolean {
  return url === startUrl;
}

function isTrusted(frame: WebFrameMain | null): boolean {
  return frame !== null && frame === window?.webContents.mainFrame && isAppUrl(frame.url);
}

function sendToWindow(event: EventName, value?: MenuCommand): void {
  if (window && !window.isDestroyed()) window.webContents.send(event, value);
}

function createWindow(): void {
  const created = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 860,
    minHeight: 560,
    show: false,
    title: 'Postbox',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#12181a' : '#f6f8f7',
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon: path.join(here, '../../build/icon.png') } : {}),
    webPreferences: {
      preload: path.join(here, '../preload/index.cjs'),
      partition: 'postbox',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      // The spell checker would download dictionaries.
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  window = created;
  lockDownContents(created.webContents, isAppUrl);
  created.once('ready-to-show', () => created.show());
  created.webContents.on('render-process-gone', (_event, details) => {
    logError('The window stopped working', details.reason);
    if (details.reason !== 'clean-exit' && !created.isDestroyed()) created.webContents.reload();
  });

  let flushed = false;
  created.on('close', (event) => {
    if (flushed) return;
    event.preventDefault();
    if (onFlushed) return;
    const finish = () => {
      clearTimeout(timer);
      onFlushed = undefined;
      flushed = true;
      if (quitting) app.quit();
      else created.close();
    };
    const timer = setTimeout(finish, FLUSH_TIMEOUT_MS);
    onFlushed = finish;
    sendToWindow('flush');
  });
  created.on('closed', () => {
    if (window === created) window = undefined;
    services?.cancelAll();
  });
  void created.loadURL(startUrl);
}

async function start(): Promise<void> {
  await app.whenReady();
  try {
    services = new Services({
      dataFolder: app.getPath('userData'),
      keyProvider: safeStorageKeyProvider,
    });
    await services.unlockVault(() => services!.vault.open());
  } catch (error) {
    logError('Startup failed', error);
    const message = error instanceof Error ? error.message : String(error);
    dialog.showErrorBox(
      error instanceof NewerDatabaseError ? 'A newer version of Postbox is needed' : 'Postbox could not open its data',
      message,
    );
    app.exit(1);
    return;
  }
  const windowSession = session.fromPartition('postbox');
  lockDownSession(windowSession, devServer);
  serveApp(windowSession, path.join(here, '../renderer'));
  servePreviews(windowSession, services.responses);
  registerIpc({ services, window: () => window, isTrusted, onFlushed: () => onFlushed?.() });
  installMenu((command) => sendToWindow('menu', command), !app.isPackaged);
  createWindow();
  app.on('activate', () => {
    if (!window) createWindow();
  });
}

reportUnexpected();
declareSchemes();

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.on('before-quit', () => (quitting = true));
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || quitting) app.quit();
  });
  app.on('will-quit', () => {
    services?.close();
    services = undefined;
  });
  void start();
} else {
  app.quit();
}
