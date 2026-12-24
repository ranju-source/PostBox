import { newId } from '@postbox/core';
import type { Db } from './database.ts';
import type { Vault } from './vault.ts';

interface SecretRow {
  ciphertext: Buffer;
  nonce: Buffer;
  tag: Buffer;
}

export class SecretStore {
  readonly #db: Db;
  readonly #vault: Vault;

  constructor(db: Db, vault: Vault) {
    this.#db = db;
    this.#vault = vault;
  }

  get canPersist(): boolean {
    return this.#vault.canPersist;
  }

  put(value: string): string {
    const id = newId();
    const { ciphertext, nonce, tag } = this.#vault.encrypt(Buffer.from(value, 'utf8'), contextOf(id));
    const now = Date.now();
    this.#db
      .prepare(
        'INSERT INTO secrets (id, ciphertext, nonce, tag, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, ciphertext, nonce, tag, now, now);
    return id;
  }

  /** Undefined when the secret is gone or cannot be decrypted. */
  get(id: string): string | undefined {
    const row = this.#db
      .prepare<[string], SecretRow>('SELECT ciphertext, nonce, tag FROM secrets WHERE id = ?')
      .get(id);
    if (!row || !this.#vault.canPersist) return undefined;
    try {
      return this.#vault.decrypt(row, contextOf(id)).toString('utf8');
    } catch {
      return undefined;
    }
  }

  remove(ids: Iterable<string>): void {
    const statement = this.#db.prepare('DELETE FROM secrets WHERE id = ?');
    for (const id of ids) statement.run(id);
  }
}

function contextOf(id: string): string {
  return `secret:${id}`;
}
