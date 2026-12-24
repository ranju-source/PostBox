import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  isSameRequest,
  type FileRef,
  type RequestDefinition,
  type ResolvedRequest,
  type VariableSource,
} from '@postbox/core';
import { HttpEngine, PersistentCookieJar, ResponseBody, type EngineResult } from '@postbox/http-engine';
import { run } from '@postbox/runner';
import {
  CollectionStore,
  CookieStore,
  EnvironmentStore,
  FileGrantStore,
  HistoryStore,
  MAX_STORED_BODY_BYTES,
  MissingSecretError,
  openDatabase,
  resolveRequest,
  SecretStore,
  SettingsStore,
  TabStore,
  VariableStore,
  Vault,
  type Db,
  type KeyProvider,
  type NewHistoryEntry,
  type TabRecord,
} from '@postbox/storage';
import type { ConsoleEntry, ResponseView, SavedTab } from '../shared/ipc.ts';
import { logError } from './log.ts';
import { maskError, maskExecution, presentConsole, presentHistory, presentResponse } from './present.ts';
import { contentTypeOf, ResponseRegistry } from './responses.ts';

export interface ServicesOptions {
  dataFolder: string;
  keyProvider: KeyProvider;
}

export interface SendOptions {
  sendId: string;
  request: RequestDefinition;
  itemId: string | null;
  environmentId: string | null;
}

/** Everything behind the IPC handlers. It knows nothing about Electron, so tests can run it in Node. */
export class Services {
  readonly db: Db;
  readonly vault: Vault;
  readonly secrets: SecretStore;
  readonly variables: VariableStore;
  readonly environments: EnvironmentStore;
  readonly collections: CollectionStore;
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
    this.variables = new VariableStore(this.db, this.secrets);
    this.environments = new EnvironmentStore(this.db, this.variables);
    this.collections = new CollectionStore(this.db, this.secrets, this.variables);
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
    if (!this.vault.canPersist) return;
    // What was entered or received while nothing could be saved is kept from now on.
    this.secrets.persistSession();
    for (const cookie of before) this.cookies.put(cookie);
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

  listTabs(): SavedTab[] {
    return this.tabs.list().map((tab) => this.#withChanged(tab));
  }

  saveTab({ id, itemId, request }: { id: string; itemId: string | null; request: RequestDefinition }): {
    changed: boolean;
  } {
    this.tabs.save(id, request, itemId);
    return { changed: this.#isChanged(itemId, request) };
  }

  openItem(itemId: string): SavedTab {
    const saved = this.collections.getRequest(itemId);
    if (!saved) throw new Error('This request no longer exists.');
    const tab = this.#newTab(saved.request, itemId);
    return { ...tab, incomplete: tab.incomplete || saved.incomplete };
  }

  async send({ sendId, request: definition, itemId, environmentId }: SendOptions): Promise<{
    response: ResponseView;
    console: ConsoleEntry;
  }> {
    const controller = new AbortController();
    this.#sending.set(sendId, controller);
    const sentAt = Date.now();
    const sources = this.#variableSources(itemId, environmentId);
    let typed: ResolvedRequest;
    let request: ResolvedRequest;
    let result: EngineResult;
    try {
      try {
        typed = resolveRequest(definition, this.secrets);
        this.#checkFiles(typed);
        ({ request, result } = await run(typed, { engine: this.#engine, sources, signal: controller.signal }));
      } catch (error) {
        if (!(error instanceof MissingSecretError) && !(error instanceof FileNotAllowedError)) throw error;
        typed = withoutReferences(definition);
        request = typed;
        result = failedBeforeSending(error);
      }
    } finally {
      this.#sending.delete(sendId);
    }

    const id = randomUUID();
    const masked = maskExecution(request, result, secretValues(sources));
    if (result.error) result.error = maskError(result.error, masked.masker);
    this.responses.add(id, {
      body: result.response?.body,
      contentType: contentTypeOf(result.response?.headers ?? []),
      url: result.hops.at(-1)?.url,
      headers: result.response?.headers ?? [],
      cookies: result.cookies.map((entry) => entry.cookie),
    });
    try {
      await this.#remember(typed, itemId, sentAt, result, masked);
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
    const tab = this.#newTab(detail.request, detail.itemId);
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

  /** Saving first gives the tab its own copy of the secrets. */
  #newTab(request: RequestDefinition, itemId: string | null): SavedTab {
    const id = randomUUID();
    this.tabs.save(id, request, itemId);
    return this.#withChanged(this.tabs.list().find((tab) => tab.id === id)!);
  }

  #withChanged(tab: TabRecord): SavedTab {
    return { ...tab, changed: this.#isChanged(tab.itemId, tab.request) };
  }

  /** Compared here, because the UI cannot tell whether two saved secrets are equal. */
  #isChanged(itemId: string | null, request: RequestDefinition): boolean {
    const saved = itemId === null ? undefined : this.collections.getRequest(itemId);
    if (!saved) return false;
    try {
      return !isSameRequest(resolveRequest(saved.request, this.secrets), resolveRequest(request, this.secrets));
    } catch (error) {
      if (error instanceof MissingSecretError) return true;
      throw error;
    }
  }

  #variableSources(itemId: string | null, environmentId: string | null): VariableSource[] {
    const sources = [this.variables.source({ scope: 'global' }, 'Globals')];
    const item = itemId === null ? undefined : this.collections.getRequest(itemId);
    if (item) {
      sources.push(this.variables.source({ scope: 'collection', id: item.collectionId }, item.collectionName));
    }
    const environment = this.environments.list().find(({ id }) => id === environmentId);
    if (environment) {
      sources.push(this.variables.source({ scope: 'environment', id: environment.id }, environment.name));
    }
    return sources;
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
    itemId: string | null,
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
        itemId,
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

/** Every value of a secret variable, whether this request used it or not. */
function secretValues(sources: readonly VariableSource[]): string[] {
  return sources
    .flatMap(({ variables }) => variables.filter((variable) => variable.isSecret))
    .flatMap(({ initial, current }) => [initial, current])
    .filter((value) => typeof value === 'string');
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
