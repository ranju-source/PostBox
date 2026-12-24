import path from 'node:path';
import type { Db } from './database.ts';

/** Only files that the user picked or dropped can be sent. */
export class FileGrantStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  grant(file: string): void {
    this.#db
      .prepare('INSERT OR REPLACE INTO file_grants (path, granted_at) VALUES (?, ?)')
      .run(path.resolve(file), Date.now());
  }

  has(file: string): boolean {
    return (
      this.#db.prepare('SELECT 1 FROM file_grants WHERE path = ?').get(path.resolve(file)) !== undefined
    );
  }
}
