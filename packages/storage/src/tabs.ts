import type { RequestDefinition } from '@postbox/core';
import type { Db } from './database.ts';
import type { SecretStore } from './secrets.ts';
import { loadRequest, storedRequestSchema, storeRequest, type StoredRequest } from './stored-request.ts';

export interface TabRecord {
  id: string;
  request: RequestDefinition;
  isActive: boolean;
  /** Some values were not saved, or can no longer be read. */
  incomplete: boolean;
}

export class TabStore {
  readonly #db: Db;
  readonly #secrets: SecretStore;

  constructor(db: Db, secrets: SecretStore) {
    this.#db = db;
    this.#secrets = secrets;
  }

  list(): TabRecord[] {
    const rows = this.#db
      .prepare<[], { id: string; is_active: number; draft_json: string }>(
        'SELECT id, is_active, draft_json FROM tabs ORDER BY position, id',
      )
      .all();
    return rows.map((row) => ({
      id: row.id,
      isActive: row.is_active === 1,
      ...loadRequest(storedRequestSchema.parse(JSON.parse(row.draft_json)), this.#secrets),
    }));
  }

  /** New tabs go to the end until `arrange` places them. */
  save(id: string, request: RequestDefinition): void {
    this.#db.transaction(() => {
      const stored = storeRequest(request, this.#secrets, this.#stored(id));
      this.#db
        .prepare(
          `INSERT INTO tabs (id, position, is_active, draft_json)
           VALUES (?, (SELECT COALESCE(MAX(position), -1) + 1 FROM tabs), 0, ?)
           ON CONFLICT (id) DO UPDATE SET draft_json = excluded.draft_json`,
        )
        .run(id, JSON.stringify(stored));
    })();
  }

  arrange(ids: readonly string[], activeId: string | null): void {
    const statement = this.#db.prepare('UPDATE tabs SET position = ?, is_active = ? WHERE id = ?');
    this.#db.transaction(() => {
      ids.forEach((id, position) => statement.run(position, id === activeId ? 1 : 0, id));
    })();
  }

  remove(id: string): void {
    this.#db.transaction(() => {
      this.#secrets.remove(this.#stored(id)?.secretIds ?? []);
      this.#db.prepare('DELETE FROM tabs WHERE id = ?').run(id);
    })();
  }

  #stored(id: string): StoredRequest | undefined {
    const row = this.#db
      .prepare<[string], { draft_json: string }>('SELECT draft_json FROM tabs WHERE id = ?')
      .get(id);
    return row && storedRequestSchema.parse(JSON.parse(row.draft_json));
  }
}
