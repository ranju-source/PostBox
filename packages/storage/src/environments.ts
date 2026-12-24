import { newId } from '@postbox/core';
import type { Db } from './database.ts';
import type { VariableStore } from './variables.ts';

export interface EnvironmentSummary {
  id: string;
  name: string;
}

export class EnvironmentStore {
  readonly #db: Db;
  readonly #variables: VariableStore;

  constructor(db: Db, variables: VariableStore) {
    this.#db = db;
    this.#variables = variables;
  }

  list(): EnvironmentSummary[] {
    return this.#db.prepare<[], EnvironmentSummary>('SELECT id, name FROM environments ORDER BY position, id').all();
  }

  create(name: string): string {
    const id = newId();
    const now = Date.now();
    this.#db
      .prepare(
        `INSERT INTO environments (id, name, position, created_at, updated_at)
         VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM environments), ?, ?)`,
      )
      .run(id, name, now, now);
    return id;
  }

  rename(id: string, name: string): void {
    this.#db.prepare('UPDATE environments SET name = ?, updated_at = ? WHERE id = ?').run(name, Date.now(), id);
  }

  duplicate(id: string): string {
    return this.#db.transaction(() => {
      const original = this.list().find((environment) => environment.id === id);
      if (!original) throw new Error('This environment no longer exists.');
      const copy = this.create(`${original.name} copy`);
      this.#variables.copy({ scope: 'environment', id }, { scope: 'environment', id: copy });
      return copy;
    })();
  }

  remove(id: string): void {
    this.#db.transaction(() => {
      this.#variables.removeAll({ scope: 'environment', id });
      this.#db.prepare('DELETE FROM environments WHERE id = ?').run(id);
    })();
  }
}
