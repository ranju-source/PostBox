import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach } from 'vitest';
import {
  CollectionStore,
  CookieStore,
  EnvironmentStore,
  HistoryStore,
  openDatabase,
  SecretStore,
  TabStore,
  VariableStore,
  Vault,
  type Db,
  type KeyProvider,
} from '../src/index.ts';

export let dir: string;
export let file: string;
export const opened: Db[] = [];

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'postbox-storage-'));
  file = path.join(dir, 'postbox.sqlite');
});
afterEach(() => {
  for (const db of opened.splice(0)) db.close();
  rmSync(dir, { recursive: true, force: true });
});

export function open(migrations?: readonly string[]): Db {
  const db = openDatabase(file, migrations);
  opened.push(db);
  return db;
}

/** Stands in for the system key store. */
export function provider(secure = true): KeyProvider & { broken: boolean } {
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

export interface Stores {
  db: Db;
  vault: Vault;
  secrets: SecretStore;
  variables: VariableStore;
  environments: EnvironmentStore;
  collections: CollectionStore;
  tabs: TabStore;
  history: HistoryStore;
  cookies: CookieStore;
}

export async function stores(keyProvider: KeyProvider = provider()): Promise<Stores> {
  const db = open();
  const vault = new Vault(db, keyProvider);
  await vault.open();
  const secrets = new SecretStore(db, vault);
  const variables = new VariableStore(db, secrets);
  return {
    db,
    vault,
    secrets,
    variables,
    environments: new EnvironmentStore(db, variables),
    collections: new CollectionStore(db, secrets, variables),
    tabs: new TabStore(db, secrets),
    history: new HistoryStore(db, vault, secrets),
    cookies: new CookieStore(db, vault),
  };
}

export const countSecrets = (db: Db) => (db.prepare('SELECT COUNT(*) AS n FROM secrets').get() as { n: number }).n;

/** Everything SQLite has written, including the write-ahead log. */
export function filesOnDisk(): string {
  return readdirSync(dir)
    .map((name) => readFileSync(path.join(dir, name)).toString('latin1'))
    .join('');
}
