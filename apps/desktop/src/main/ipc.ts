import path from 'node:path';
import { app, dialog, ipcMain, shell, type BrowserWindow, type WebFrameMain } from 'electron';
import type { z } from 'zod';
import { contract, type Contract, type IpcReply } from '../shared/ipc.ts';
import { handleCall } from './ipc-call.ts';
import { logError } from './log.ts';
import type { Services } from './services.ts';

type Handler<Entry> = Entry extends { input: infer I extends z.ZodType; output: infer O extends z.ZodType }
  ? (input: z.output<I>) => z.input<O> | Promise<z.input<O>>
  : never;
type Handlers = {
  [Group in keyof Contract]: { [Method in keyof Contract[Group]]: Handler<Contract[Group][Method]> };
};

export interface IpcHost {
  services: Services;
  window: () => BrowserWindow | undefined;
  /** True only for the app's own page, not for a preview or anything else. */
  isTrusted: (frame: WebFrameMain | null) => boolean;
  onFlushed: () => void;
}

export function registerIpc(host: IpcHost): void {
  const handlers = createHandlers(host) as Record<string, Record<string, (input: unknown) => unknown>>;
  for (const [group, methods] of Object.entries<Record<string, { input: z.ZodType; output: z.ZodType }>>(contract)) {
    for (const [method, schemas] of Object.entries(methods)) {
      const channel = `${group}:${method}`;
      ipcMain.handle(channel, (event, input: unknown): Promise<IpcReply> =>
        handleCall(channel, schemas, handlers[group]![method]!, input, host.isTrusted(event.senderFrame)),
      );
    }
  }
}

function createHandlers({ services, window, onFlushed }: IpcHost): Handlers {
  const { vault, tabs, history, cookies, responses, collections, environments, variables } = services;
  return {
    app: {
      start: async () => {
        // A reload of the page starts with no open responses.
        services.cancelAll();
        await responses.releaseAll();
        return {
          info: {
            version: app.getVersion(),
            platform: process.platform,
            electron: process.versions.electron,
            sqlite: services.sqliteVersion,
            dataFolder: app.getPath('userData'),
          },
          settings: services.settings.get(),
          vault: vault.status,
        };
      },
      flushed: onFlushed,
      updateSettings: (changes) => {
        const settings = services.settings.update(changes);
        if (changes.historyLimit !== undefined) history.prune(settings.historyLimit);
        return settings;
      },
    },
    vault: {
      retry: async () => {
        await services.unlockVault(() => vault.open());
        return vault.status;
      },
      setPassphrase: async (passphrase) => {
        await services.unlockVault(() => vault.setPassphrase(passphrase));
        return vault.status;
      },
      unlock: async (passphrase) => {
        await services.unlockVault(() => vault.unlock(passphrase));
        return vault.status;
      },
      useSessionOnly: () => {
        vault.useSessionOnly();
        return vault.status;
      },
      reset: async () => {
        await services.unlockVault(() => vault.reset());
        return vault.status;
      },
    },
    tabs: {
      list: () => services.listTabs(),
      save: (tab) => services.saveTab(tab),
      arrange: ({ ids, activeId }) => tabs.arrange(ids, activeId),
      remove: (id) => tabs.remove(id),
    },
    collections: {
      list: () => collections.list(),
      create: (name) => collections.create(name),
      rename: ({ id, name }) => collections.rename(id, name),
      duplicate: (id) => collections.duplicate(id),
      move: ({ id, index }) => collections.move(id, index),
      remove: (id) => collections.remove(id),
    },
    items: {
      createFolder: ({ place, name }) => collections.createFolder(place, name),
      createRequest: ({ place, name, request }) => collections.createRequest(place, name, request),
      rename: ({ id, name }) => collections.renameItem(id, name),
      duplicate: (id) => collections.duplicateItem(id),
      move: ({ id, place, index }) => collections.moveItem(id, place, index),
      remove: (id) => collections.removeItem(id),
      open: (id) => services.openItem(id),
      save: ({ id, request }) => collections.saveRequest(id, request),
    },
    environments: {
      list: () => environments.list(),
      create: (name) => environments.create(name),
      rename: ({ id, name }) => environments.rename(id, name),
      duplicate: (id) => environments.duplicate(id),
      remove: (id) => environments.remove(id),
    },
    variables: {
      list: () => variables.all(),
      save: ({ owner, variables: list }) => variables.save(owner, list),
    },
    requests: {
      send: (input) => services.send(input),
      cancel: (sendId) => services.cancel(sendId),
    },
    responses: {
      text: ({ id, maxBytes }) => responses.text(id, maxBytes),
      hex: (id) => responses.hex(id),
      save: async (id) => {
        const { url, contentType } = responses.get(id);
        const options = { defaultPath: suggestFileName(url, contentType.mime) };
        const parent = window();
        const { filePath } = await (parent ? dialog.showSaveDialog(parent, options) : dialog.showSaveDialog(options));
        if (!filePath) return null;
        await responses.body(id).saveTo(filePath);
        return filePath;
      },
      revealHeader: ({ id, index }) => responses.get(id).headers[index]?.[1] ?? '',
      revealCookie: ({ id, index }) => responses.get(id).cookies[index]?.value ?? '',
      openInBrowser: async (id) => {
        const problem = await shell.openPath(await services.writeForBrowser(id));
        if (problem) throw new Error(problem);
      },
      release: (id) => responses.release(id),
    },
    history: {
      list: ({ search, before, limit }) => history.list({ search, limit, ...(before === undefined ? {} : { before }) }),
      open: (id) => services.openHistory(id),
      remove: (id) => history.remove(id),
      clear: () => history.clear(),
    },
    cookies: {
      list: () => cookies.list().map(({ value, ...cookie }) => ({ ...cookie, hasValue: value !== '' })),
      reveal: (key) => {
        const match = cookies.list().find((c) => c.domain === key.domain && c.path === key.path && c.name === key.name);
        if (!match) throw new Error('This cookie no longer exists.');
        return match.value;
      },
      put: ({ cookie, replaces }) => {
        if (replaces) cookies.remove(replaces);
        cookies.put(cookie);
      },
      remove: (key) => cookies.remove(key),
      clear: () => cookies.clear(),
    },
    secrets: {
      reveal: (id) => {
        const value = services.secrets.get(id);
        if (value === undefined) throw new Error('This saved value is no longer available.');
        return value;
      },
    },
    files: {
      pick: async ({ multiple }) => {
        const options: Electron.OpenDialogOptions = {
          properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
        };
        const parent = window();
        const { filePaths } = await (parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options));
        return services.acceptFiles(filePaths);
      },
      accept: (paths) => services.acceptFiles(paths),
    },
  };
}

const EXTENSIONS: Record<string, string> = {
  'application/json': '.json',
  'application/pdf': '.pdf',
  'application/xml': '.xml',
  'application/zip': '.zip',
  'image/gif': '.gif',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/svg+xml': '.svg',
  'image/webp': '.webp',
  'text/css': '.css',
  'text/csv': '.csv',
  'text/html': '.html',
  'text/plain': '.txt',
  'text/xml': '.xml',
};

export function suggestFileName(url: string | undefined, mime: string): string {
  let name = 'response';
  if (url) {
    const last = new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? '';
    name = last.replace(/%[0-9a-f]{2}|[^\w.-]/gi, '_').slice(0, 100) || name;
  }
  return path.extname(name) ? name : name + (EXTENSIONS[mime] ?? (mime.endsWith('+json') ? '.json' : ''));
}

export function reportUnexpected(): void {
  process.on('uncaughtException', (error) => logError('Unexpected error', error));
  process.on('unhandledRejection', (error) => logError('Unexpected error', error));
}
