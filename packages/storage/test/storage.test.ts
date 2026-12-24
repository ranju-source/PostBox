import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  createKeyValue,
  createRequest,
  DEFAULT_APP_SETTINGS,
  isSecretRef,
  type CookieRecord,
  type ResolvedRequest,
} from '@postbox/core';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CookieStore,
  FileGrantStore,
  HistoryStore,
  MIGRATIONS,
  NewerDatabaseError,
  openDatabase,
  resolveRequest,
  SecretStore,
  SettingsStore,
  TabStore,
  Vault,
  type Db,
  type KeyProvider,
  type NewHistoryEntry,
} from '../src/index.ts';

let dir: string;
let file: string;
const opened: Db[] = [];

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'postbox-storage-'));
  file = path.join(dir, 'postbox.sqlite');
});
afterEach(() => {
  for (const db of opened.splice(0)) db.close();
  rmSync(dir, { recursive: true, force: true });
});

function open(migrations?: readonly string[]): Db {
  const db = openDatabase(file, migrations);
  opened.push(db);
  return db;
}

/** Stands in for the system key store. */
function provider(secure = true): KeyProvider & { broken: boolean } {
  return {
    broken: false,
    isSecure: () => Promise.resolve(secure),
    wrap: (key) => Promise.resolve(Buffer.concat([Buffer.from('wrapped:'), key.toReversed()])),
    unwrap(wrapped) {
      if (this.broken) return Promise.reject(new Error('denied'));
      return Promise.resolve(Buffer.from(wrapped.subarray(8)).toReversed() as Buffer);
    },
  };
}

async function stores(keyProvider: KeyProvider = provider()) {
  const db = open();
  const vault = new Vault(db, keyProvider);
  await vault.open();
  const secrets = new SecretStore(db, vault);
  return {
    db,
    vault,
    secrets,
    tabs: new TabStore(db, secrets),
    history: new HistoryStore(db, vault, secrets),
    cookies: new CookieStore(db, vault),
  };
}

const countSecrets = (db: Db) => (db.prepare('SELECT COUNT(*) AS n FROM secrets').get() as { n: number }).n;

/** Everything SQLite has written, including the write-ahead log. */
function filesOnDisk(): string {
  return readdirSync(dir)
    .map((name) => readFileSync(path.join(dir, name)).toString('latin1'))
    .join('');
}

const secretRequest = (): ResolvedRequest =>
  createRequest({
    method: 'POST',
    url: 'https://user:urlpass99@x.test/orders?api_key=querykey99&page=2',
    query: [createKeyValue('api_key', 'querykey99'), createKeyValue('page', '2')],
    headers: [createKeyValue('Authorization', 'Bearer headertoken99'), createKeyValue('Accept', 'text/plain')],
    body: {
      mode: 'urlencoded',
      fields: [createKeyValue('password', 'formpass99'), createKeyValue('note', 'bodynote99')],
    },
  });
const SECRET_TEXTS = ['urlpass99', 'querykey99', 'headertoken99', 'formpass99', 'bodynote99'];

describe('migrations', () => {
  it('creates a private database at the current version', () => {
    const db = open();
    expect(db.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir).filter((name) => name.endsWith('.bak'))).toEqual([]);
  });

  it('backs up and upgrades an older database', () => {
    const old = open();
    old.prepare("INSERT INTO settings VALUES ('theme', '\"dark\"')").run();
    old.close();
    const upgraded = open([...MIGRATIONS, 'ALTER TABLE tabs ADD COLUMN extra TEXT']);
    expect(upgraded.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length + 1);
    expect(new SettingsStore(upgraded).get().theme).toBe('dark');
    const backup = new Database(`${file}.v${MIGRATIONS.length}.bak`, { readonly: true });
    opened.push(backup);
    expect(backup.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
    expect(backup.prepare('SELECT COUNT(*) AS n FROM settings').get()).toEqual({ n: 1 });
  });

  it('leaves the database as it was when an upgrade fails', () => {
    open().close();
    const broken = [...MIGRATIONS, 'CREATE TABLE half (id TEXT)', 'NOT SQL'];
    expect(() => openDatabase(file, broken)).toThrow();
    const db = open();
    expect(db.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'half'").get()).toBeUndefined();
  });

  it('refuses a database from a newer version without changing it', () => {
    open([...MIGRATIONS, 'CREATE TABLE future (id TEXT)']).close();
    const before = readFileSync(file);
    expect(() => openDatabase(file)).toThrow(NewerDatabaseError);
    expect(readFileSync(file).equals(before)).toBe(true);
  });
});

describe('vault', () => {
  it('round-trips values and gives each one its own ciphertext', async () => {
    const { vault, secrets, db } = await stores();
    const a = secrets.put('same text é');
    const b = secrets.put('same text é');
    expect(secrets.get(a)).toBe('same text é');
    const rows = db.prepare('SELECT ciphertext FROM secrets').all() as { ciphertext: Buffer }[];
    expect(rows[0]!.ciphertext.equals(rows[1]!.ciphertext)).toBe(false);
    expect(secrets.get(b)).toBe('same text é');
    const bytes = randomBytes(5000);
    expect(vault.decryptPacked(vault.encryptPacked(bytes, 'x'), 'x').equals(bytes)).toBe(true);
  });

  it('detects changed and swapped values', async () => {
    const { vault, secrets, db } = await stores();
    const packed = vault.encryptPacked(Buffer.from('value'), 'one');
    expect(() => vault.decryptPacked(packed, 'two')).toThrow();
    packed[packed.length - 1]! ^= 1;
    expect(() => vault.decryptPacked(packed, 'one')).toThrow();
    const [a, b] = [secrets.put('for a'), secrets.put('for b')];
    db.prepare(
      `UPDATE secrets SET (ciphertext, nonce, tag) =
         (SELECT ciphertext, nonce, tag FROM secrets WHERE id = ?) WHERE id = ?`,
    ).run(a, b);
    expect(secrets.get(b)).toBeUndefined();
  });

  it('opens again with the same system key', async () => {
    const first = await stores();
    const id = first.secrets.put('kept');
    first.db.close();
    const second = await stores();
    expect(second.vault.status).toBe('system');
    expect(second.secrets.get(id)).toBe('kept');
  });

  it('never trusts an insecure system store: it asks for a passphrase', async () => {
    const { vault, secrets, db } = await stores(provider(false));
    expect(vault.status).toBe('needs-setup');
    expect(() => secrets.put('x')).toThrow();
    await vault.setPassphrase('correct horse');
    const id = secrets.put('kept');
    db.close();

    const again = await stores(provider(false));
    expect(again.vault.status).toBe('locked');
    expect(again.secrets.get(id)).toBeUndefined();
    expect(await again.vault.unlock('wrong horse')).toBe(false);
    expect(again.vault.status).toBe('locked');
    expect(await again.vault.unlock('correct horse')).toBe(true);
    expect(again.secrets.get(id)).toBe('kept');
  });

  it('reports a lost system key, and a reset keeps everything that is not secret', async () => {
    const first = await stores();
    first.tabs.save('t1', secretRequest());
    first.history.add(historyEntry(), 10);
    first.db.close();

    const lost = provider();
    lost.broken = true;
    const second = await stores(lost);
    expect(second.vault.status).toBe('key-unavailable');
    expect(second.tabs.list()[0]).toMatchObject({ incomplete: true, request: { method: 'POST' } });
    lost.broken = false;
    expect(await second.vault.reset()).toBe('system');
    expect(countSecrets(second.db)).toBe(0);
    const [entry] = second.history.list({ limit: 10 });
    expect(second.history.get(entry!.id)).toMatchObject({ status: 200, bodyState: 'lost' });
    second.tabs.save('t1', secretRequest());
    expect(second.tabs.list()[0]).toMatchObject({ incomplete: false });
  });
});

describe('requests at rest', () => {
  it('writes no secret and no body as readable text', async () => {
    const { tabs, history, cookies } = await stores();
    tabs.save('t1', secretRequest());
    history.add(historyEntry(), 10);
    cookies.put(cookie({ value: 'cookievalue99' }));
    const disk = filesOnDisk();
    expect(disk).toContain('x.test/orders');
    for (const text of [...SECRET_TEXTS, 'responsebody99', 'cookievalue99']) {
      expect(disk, text).not.toContain(text);
    }
  });

  it('gives secret rows back as references and resolves them for sending', async () => {
    const { tabs, secrets } = await stores();
    const original = secretRequest();
    tabs.save('t1', original);
    const { request, incomplete } = tabs.list()[0]!;
    expect(incomplete).toBe(false);
    expect(isSecretRef(request.headers[0]!.value)).toBe(true);
    expect(request.headers[1]!.value).toBe('text/plain');
    expect(request.url).toBe(original.url);
    expect(resolveRequest(request, secrets)).toEqual(original);
  });

  it('keeps references across saves and deletes secrets that are no longer used', async () => {
    const { tabs, secrets, db } = await stores();
    tabs.save('t1', secretRequest());
    const count = countSecrets(db);
    const { request } = tabs.list()[0]!;
    tabs.save('t1', { ...request, method: 'PUT' });
    expect(countSecrets(db)).toBe(count);
    expect(resolveRequest(tabs.list()[0]!.request, secrets).headers[0]!.value).toBe('Bearer headertoken99');
    tabs.save('t1', createRequest());
    expect(countSecrets(db)).toBe(0);
  });

  it('copies secrets when a request is reused, so each record stands alone', async () => {
    const { tabs, history, secrets } = await stores();
    const id = history.add(historyEntry(), 10);
    tabs.save('t1', history.get(id)!.request);
    history.clear();
    expect(resolveRequest(tabs.list()[0]!.request, secrets)).toEqual({
      ...secretRequest(),
      query: expect.any(Array),
      headers: [
        expect.objectContaining({ value: 'Bearer headertoken99' }),
        expect.objectContaining({ value: 'text/plain' }),
      ],
      body: expect.objectContaining({
        fields: [expect.objectContaining({ value: 'formpass99' }), expect.objectContaining({ value: 'bodynote99' })],
      }),
    });
  });

  it('leaves secrets and bodies out in session-only mode, and says so', async () => {
    const { vault, tabs, history, cookies, db } = await stores(provider(false));
    vault.useSessionOnly();
    tabs.save('t1', secretRequest());
    const id = history.add(historyEntry(), 10);
    cookies.put(cookie({ value: 'cookievalue99' }));
    expect(tabs.list()[0]).toMatchObject({
      incomplete: true,
      request: { url: 'https://user:@x.test/orders?api_key=&page=2' },
    });
    expect(history.get(id)).toMatchObject({ bodyState: 'not-protected', body: undefined });
    const disk = filesOnDisk();
    for (const text of [...SECRET_TEXTS, 'responsebody99', 'cookievalue99']) {
      expect(disk, text).not.toContain(text);
    }
    db.close();
    expect((await stores(provider(false))).vault.status).toBe('session');
  });
});

describe('tabs', () => {
  it('keeps order and the active tab', async () => {
    const { tabs } = await stores();
    for (const id of ['a', 'b', 'c']) tabs.save(id, createRequest({ url: id }));
    tabs.arrange(['c', 'a', 'b'], 'a');
    tabs.remove('b');
    expect(tabs.list().map((tab) => [tab.id, tab.isActive])).toEqual([
      ['c', false],
      ['a', true],
    ]);
  });
});

describe('history', () => {
  it('searches by address, method and status, and pages through results', async () => {
    const { history } = await stores();
    for (let i = 0; i < 5; i++) {
      history.add(historyEntry({ sentAt: i, maskedUrl: `https://x.test/item_${i}`, status: i === 3 ? 404 : 200 }), 100);
    }
    history.add(historyEntry({ sentAt: 9, status: undefined, error: { kind: 'dns', message: 'no' } }), 100);
    const urls = (search: string) => history.list({ search, limit: 10 }).map((entry) => entry.url);
    expect(urls('404')).toEqual(['https://x.test/item_3']);
    expect(urls('post ITEM_2')).toEqual(['https://x.test/item_2']);
    expect(urls('item%')).toEqual([]);
    expect(urls('failed')).toHaveLength(1);
    const cancelled = {
      status: undefined,
      error: { kind: 'cancelled', message: 'You cancelled the request.' },
    } as const;
    const id = history.add(historyEntry({ sentAt: 10, ...cancelled }), 100);
    expect(history.list({ search: 'cancelled', limit: 10 })).toMatchObject([{ id, problem: 'cancelled' }]);
    expect(urls('failed')).toHaveLength(1);
    history.remove(id);
    const first = history.list({ limit: 4 });
    const rest = history.list({ limit: 4, before: first.at(-1)!.id });
    expect([...first, ...rest].map((entry) => entry.sentAt)).toEqual([9, 4, 3, 2, 1, 0]);
  });

  it('keeps only the newest entries and removes their secrets too', async () => {
    const { history, db } = await stores();
    history.add(historyEntry({ sentAt: 1 }), 2);
    const each = countSecrets(db);
    for (let sentAt = 2; sentAt < 6; sentAt++) history.add(historyEntry({ sentAt }), 2);
    expect(history.list({ limit: 10 }).map((entry) => entry.sentAt)).toEqual([5, 4]);
    expect(countSecrets(db)).toBe(each * 2);
    history.remove(history.list({ limit: 1 })[0]!.id);
    history.clear();
    expect(countSecrets(db)).toBe(0);
  });

  it('returns the response as it was', async () => {
    const { history } = await stores();
    const detail = history.get(history.add(historyEntry(), 10))!;
    expect(detail.body?.toString()).toBe('responsebody99');
    expect(detail).toMatchObject({ bodyState: 'stored', timings: { total: 12.5 }, sizeBytes: 14 });
  });
});

it('saves cookies and restores them', async () => {
  const { cookies } = await stores();
  const session = cookie({});
  const dated = cookie({ name: 'b', expiresAt: 2_000_000_000_000, sameSite: 'lax', secure: true });
  cookies.put(session);
  cookies.put({ ...dated, value: 'old' });
  cookies.put(dated);
  expect(cookies.loadAll()).toEqual([session, dated]);
  cookies.remove(session);
  expect(cookies.loadAll()).toEqual([dated]);
});

it('falls back to defaults for settings it does not understand', () => {
  const db = open();
  const settings = new SettingsStore(db);
  expect(settings.get()).toEqual(DEFAULT_APP_SETTINGS);
  expect(settings.update({ theme: 'dark' }).theme).toBe('dark');
  db.prepare("UPDATE settings SET value_json = '\"purple\"' WHERE key = 'theme'").run();
  expect(settings.get().theme).toBe('system');
});

it('remembers which files the user picked', () => {
  const grants = new FileGrantStore(open());
  const picked = path.join(dir, 'a.txt');
  grants.grant(picked);
  expect(grants.has(path.join(dir, 'x', '..', 'a.txt'))).toBe(true);
  expect(grants.has(path.join(dir, 'b.txt'))).toBe(false);
  expect(existsSync(picked)).toBe(false);
});

function historyEntry(overrides: Partial<NewHistoryEntry> = {}): NewHistoryEntry {
  return {
    request: secretRequest(),
    sentAt: 1000,
    maskedUrl: 'https://x.test/orders',
    status: 200,
    timings: { total: 12.5 },
    sizeBytes: 14,
    maskedResponseHeaders: [['Content-Type', 'text/plain']],
    body: { state: 'stored', bytes: Buffer.from('responsebody99') },
    error: undefined,
    ...overrides,
  };
}

function cookie(overrides: Partial<CookieRecord>): CookieRecord {
  return {
    domain: 'x.test',
    path: '/',
    name: 'a',
    value: '1',
    expiresAt: null,
    secure: false,
    httpOnly: true,
    sameSite: null,
    hostOnly: true,
    ...overrides,
  };
}
