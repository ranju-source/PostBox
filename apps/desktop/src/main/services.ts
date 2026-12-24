import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FileRef, RequestDefinition, ResolvedRequest } from '@postbox/core';
import { HttpEngine, PersistentCookieJar, ResponseBody, type EngineResult } from '@postbox/http-engine';
import {
  CookieStore,
  FileGrantStore,
  HistoryStore,
  MAX_STORED_BODY_BYTES,
  MissingSecretError,
  openDatabase,
  resolveRequest,
  SecretStore,
  SettingsStore,
  TabStore,
  Vault,
  type Db,
  type KeyProvider,
  type NewHistoryEntry,
} from '@postbox/storage';
import type { ConsoleEntry, ResponseView, SavedTab } from '../shared/ipc.ts';
import { logError } from './log.ts';
import { maskExecution, presentConsole, presentHistory, presentResponse } from './present.ts';
import { contentTypeOf, ResponseRegistry } from './responses.ts';

export interface ServicesOptions {
  dataFolder: string;
  keyProvider: KeyProvider;
}

/** Everything behind the IPC handlers. It knows nothing about Electron, so tests can run it in Node. */
export class Services {
  readonly db: Db;
  readonly vault: Vault;
  readonly secrets: SecretStore;
  readonly tabs: TabStore;
  readonly history: HistoryStore;
  readonly settings: SettingsStore;
  readonly files: FileGrantStore;
  readonly cookies: PersistentCookieJar;
  readonly responses = new ResponseRegistry();
  readonly tempFolder: string;
  readonly #engine: HttpEngine;
  readonly #sending = new Map<string, AbortController>();

  constructor({ dataFolder, keyProvider }: ServicesOptions) {
    this.db = openDatabase(path.join(dataFolder, 'postbox.sqlite'));
    this.tempFolder = path.join(dataFolder, 'temp');
    this.#emptyTempFolder();
    this.vault = new Vault(this.db, keyProvider);
    this.secrets = new SecretStore(this.db, this.vault);
    this.tabs = new TabStore(this.db, this.secrets);
    this.history = new HistoryStore(this.db, this.vault, this.secrets);
    this.settings = new SettingsStore(this.db);
    this.files = new FileGrantStore(this.db);
    this.cookies = new PersistentCookieJar(new CookieStore(this.db, this.vault));
    this.#engine = new HttpEngine({ tempDir: this.tempFolder, cookies: this.cookies });
  }

  get sqliteVersion(): string {
    return (this.db.prepare('SELECT sqlite_version() AS v').get() as { v: string }).v;
  }

  async unlockVault(open: () => Promise<unknown>): Promise<void> {
    const before = this.cookies.list();
    await open();
    this.cookies.reload();
    // Cookies received while nothing could be saved are kept from now on.
    if (this.vault.canPersist) for (const cookie of before) this.cookies.put(cookie);
  }

  async acceptFiles(paths: readonly string[]): Promise<FileRef[]> {
    const accepted: FileRef[] = [];
    for (const file of paths) {
      const info = await stat(file);
      if (!info.isFile()) throw new Error(`"${path.basename(file)}" is not a file.`);
      this.files.grant(file);
      accepted.push({ path: path.resolve(file), name: path.basename(file), size: info.size });
    }
    return accepted;
  }

  async send(
    sendId: string,
    definition: RequestDefinition,
  ): Promise<{ response: ResponseView; console: ConsoleEntry }> {
    const controller = new AbortController();
    this.#sending.set(sendId, controller);
    const sentAt = Date.now();
    let request: ResolvedRequest;
    let result: EngineResult;
    try {
      try {
        request = resolveRequest(definition, this.secrets);
        this.#checkFiles(request);
        result = await this.#engine.execute(request, { signal: controller.signal });
      } catch (error) {
        if (!(error instanceof MissingSecretError) && !(error instanceof FileNotAllowedError)) throw error;
        request = withoutReferences(definition);
        result = failedBeforeSending(error);
      }
    } finally {
      this.#sending.delete(sendId);
    }

    const id = randomUUID();
    const masked = maskExecution(request, result);
    this.responses.add(id, {
      body: result.response?.body,
      contentType: contentTypeOf(result.response?.headers ?? []),
      url: result.hops.at(-1)?.url,
      headers: result.response?.headers ?? [],
      cookies: result.cookies.map((entry) => entry.cookie),
    });
    try {
      await this.#remember(request, sentAt, result, masked);
    } catch (error) {
      logError('History could not be saved', error);
    }
    return {
      response: presentResponse(id, sentAt, request, result, masked),
      console: await presentConsole(id, sentAt, request, result, masked),
    };
  }

  cancel(sendId: string): void {
    this.#sending.get(sendId)?.abort();
  }

  cancelAll(): void {
    for (const controller of this.#sending.values()) controller.abort();
  }

  openHistory(id: string): { tab: SavedTab; response: ResponseView } {
    const detail = this.history.get(id);
    if (!detail) throw new Error('This entry is no longer in the history.');
    const tabId = randomUUID();
    // Saving first gives the tab its own copy of the secrets.
    this.tabs.save(tabId, detail.request);
    const tab = this.tabs.list().find((candidate) => candidate.id === tabId)!;
    const responseId = randomUUID();
    this.responses.add(responseId, {
      body: detail.body && ResponseBody.fromBuffer(detail.body),
      contentType: contentTypeOf(detail.responseHeaders),
      url: detail.url,
      headers: detail.responseHeaders,
      cookies: [],
    });
    return {
      tab: { ...tab, incomplete: tab.incomplete || detail.incomplete },
      response: presentHistory(responseId, detail),
    };
  }

  /** A copy for the system browser, which needs a file with the right ending. */
  async writeForBrowser(responseId: string): Promise<string> {
    const file = path.join(this.tempFolder, `page-${randomUUID()}.html`);
    mkdirSync(this.tempFolder, { recursive: true, mode: 0o700 });
    await writeFile(file, await this.responses.body(responseId).read(), { mode: 0o600 });
    return file;
  }

  close(): void {
    this.cancelAll();
    this.db.close();
    this.#emptyTempFolder();
  }

  #emptyTempFolder(): void {
    rmSync(this.tempFolder, { recursive: true, force: true });
  }

  #checkFiles({ body }: ResolvedRequest): void {
    const files =
      body.mode === 'binary' && body.file
        ? [body.file]
        : body.mode === 'form-data'
          ? body.parts.flatMap((part) => (part.type === 'file' && part.enabled ? part.files : []))
          : [];
    for (const file of files) if (!this.files.has(file.path)) throw new FileNotAllowedError(file.name);
  }

  async #remember(
    request: ResolvedRequest,
    sentAt: number,
    result: EngineResult,
    masked: ReturnType<typeof maskExecution>,
  ): Promise<void> {
    const { historyLimit, saveResponseBodies } = this.settings.get();
    const body = result.response?.body;
    let saved: NewHistoryEntry['body'];
    if (!body || body.size === 0) saved = { state: 'empty' };
    else if (!saveResponseBodies) saved = { state: 'off' };
    else if (body.size > MAX_STORED_BODY_BYTES) saved = { state: 'too-large' };
    else saved = { state: 'stored', bytes: await body.read() };
    this.history.add(
      {
        request,
        sentAt,
        maskedUrl: masked.url,
        status: result.response?.status,
        timings: result.timings,
        sizeBytes: result.sizes.body,
        maskedResponseHeaders: masked.responseHeaders,
        body: saved,
        error: result.error,
      },
      historyLimit,
    );
  }
}

class FileNotAllowedError extends Error {
  constructor(name: string) {
    super(`Choose "${name}" again. Postbox only sends files that you picked yourself.`);
  }
}

function failedBeforeSending(error: Error): EngineResult {
  return {
    hops: [],
    requestBodyPreview: '',
    cookies: [],
    timings: { total: 0 },
    sizes: { requestBody: 0, responseHeaders: 0, transferred: 0, body: 0 },
    error: { kind: error instanceof FileNotAllowedError ? 'file' : 'invalid-request', message: error.message },
  };
}

/** For history, when a saved secret is gone: the rest of the request is still worth keeping. */
function withoutReferences(definition: RequestDefinition): ResolvedRequest {
  return JSON.parse(
    JSON.stringify(definition, (_key, value: unknown) =>
      typeof value === 'object' && value !== null && '$secret' in value ? '' : value,
    ),
  ) as ResolvedRequest;
}
