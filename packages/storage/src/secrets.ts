import { newId } from '@postbox/core';
import type { Db } from './database.ts';
import type { Vault } from './vault.ts';

interface SecretRow {
  ciphertext: Buffer;
  nonce: Buffer;
  tag: Buffer;
}

const NOTHING = Buffer.alloc(0);

/**
 * When the user chose not to save secrets, values live in memory. Their rows stay empty, so that
 * everything that refers to a secret works the same way until the app quits.
 */
export class SecretStore {
  readonly #db: Db;
  readonly #vault: Vault;
  readonly #session = new Map<string, string>();

  constructor(db: Db, vault: Vault) {
    this.#db = db;
    this.#vault = vault;
  }

  put(value: string): string {
    const id = newId();
    const isSessionOnly = this.#vault.status === 'session';
    const { ciphertext, nonce, tag } = isSessionOnly
      ? { ciphertext: NOTHING, nonce: NOTHING, tag: NOTHING }
      : this.#vault.encrypt(Buffer.from(value, 'utf8'), contextOf(id));
    if (isSessionOnly) this.#session.set(id, value);
    const now = Date.now();
    this.#db
      .prepare('INSERT INTO secrets (id, ciphertext, nonce, tag, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, ciphertext, nonce, tag, now, now);
    return id;
  }

  /** Undefined when the secret is gone or cannot be decrypted. */
  get(id: string): string | undefined {
    const inMemory = this.#session.get(id);
    if (inMemory !== undefined) return inMemory;
    const row = this.#db
      .prepare<[string], SecretRow>('SELECT ciphertext, nonce, tag FROM secrets WHERE id = ?')
      .get(id);
    if (!row || row.tag.length === 0 || !this.#vault.canPersist) return undefined;
    try {
      return this.#vault.decrypt(row, contextOf(id)).toString('utf8');
    } catch {
      return undefined;
    }
  }

  remove(ids: Iterable<string>): void {
    const statement = this.#db.prepare('DELETE FROM secrets WHERE id = ?');
    for (const id of ids) {
      statement.run(id);
      this.#session.delete(id);
    }
  }

  /** Saves what was kept in memory, after the user set a passphrase. */
  persistSession(): void {
    const statement = this.#db.prepare('UPDATE secrets SET ciphertext = ?, nonce = ?, tag = ? WHERE id = ?');
    this.#db.transaction(() => {
      for (const [id, value] of this.#session) {
        const { ciphertext, nonce, tag } = this.#vault.encrypt(Buffer.from(value, 'utf8'), contextOf(id));
        statement.run(ciphertext, nonce, tag, id);
      }
    })();
    this.#session.clear();
  }
}

function contextOf(id: string): string {
  return `secret:${id}`;
}
