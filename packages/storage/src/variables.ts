import {
  isSecretRef,
  newId,
  type SecretValue,
  type Variable,
  type VariableOwner,
  type VariableSource,
} from '@postbox/core';
import type { Db } from './database.ts';
import type { SecretStore } from './secrets.ts';

interface Row {
  id: string;
  scope: VariableOwner['scope'];
  collection_id: string | null;
  environment_id: string | null;
  key: string;
  is_secret: number;
  enabled: number;
  initial_value: string | null;
  current_value: string | null;
  initial_secret_id: string | null;
  current_secret_id: string | null;
}

/** `IS` also matches NULL, so one condition fits every kind of owner. */
const OWNED = 'scope = ? AND collection_id IS ? AND environment_id IS ?';

function ownerValues(owner: VariableOwner): [string, string | null, string | null] {
  return [owner.scope, owner.scope === 'collection' ? owner.id : null, owner.scope === 'environment' ? owner.id : null];
}

export class VariableStore {
  readonly #db: Db;
  readonly #secrets: SecretStore;

  constructor(db: Db, secrets: SecretStore) {
    this.#db = db;
    this.#secrets = secrets;
  }

  /** Secret values come as references. One that can no longer be read counts as not set. */
  list(owner: VariableOwner): Variable[] {
    const readable = (id: string | null): SecretValue | null =>
      id !== null && this.#secrets.get(id) !== undefined ? { $secret: id } : null;
    return this.#rows(owner).map((row) => ({
      id: row.id,
      key: row.key,
      enabled: row.enabled === 1,
      isSecret: row.is_secret === 1,
      initial: row.is_secret === 1 ? readable(row.initial_secret_id) : row.initial_value,
      current: row.is_secret === 1 ? readable(row.current_secret_id) : row.current_value,
    }));
  }

  /** The variables of every place that has any. */
  all(): { owner: VariableOwner; variables: Variable[] }[] {
    const owners = this.#db
      .prepare<[], Pick<Row, 'scope' | 'collection_id' | 'environment_id'>>(
        'SELECT DISTINCT scope, collection_id, environment_id FROM variables',
      )
      .all()
      .map(({ scope, collection_id, environment_id }): VariableOwner =>
        scope === 'global' ? { scope } : { scope, id: (collection_id ?? environment_id)! },
      );
    return owners.map((owner) => ({ owner, variables: this.list(owner) }));
  }

  /** Replaces all variables of one owner, in the given order. */
  save(owner: VariableOwner, variables: readonly Variable[]): void {
    this.#db.transaction(() => {
      const owned = this.#secretIds(owner);
      const kept = new Set<string>();
      const protect = (value: SecretValue | null): string | null => {
        if (value === null) return null;
        if (isSecretRef(value) && owned.has(value.$secret) && !kept.has(value.$secret)) {
          kept.add(value.$secret);
          return value.$secret;
        }
        const plain = this.#plain(value);
        return plain === null ? null : this.#secrets.put(plain);
      };
      this.#db.prepare(`DELETE FROM variables WHERE ${OWNED}`).run(...ownerValues(owner));
      const insert = this.#db.prepare(
        `INSERT INTO variables (id, scope, collection_id, environment_id, key, is_secret, enabled, position,
           initial_value, current_value, initial_secret_id, current_secret_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      variables.forEach(({ id, key, enabled, isSecret, initial, current }, position) => {
        const values = isSecret
          ? [null, null, protect(initial), protect(current)]
          : [this.#plain(initial), this.#plain(current), null, null];
        insert.run(id, ...ownerValues(owner), key, isSecret ? 1 : 0, enabled ? 1 : 0, position, ...values);
      });
      this.#secrets.remove([...owned].filter((id) => !kept.has(id)));
    })();
  }

  copy(from: VariableOwner, to: VariableOwner): void {
    this.save(
      to,
      this.list(from).map((variable) => ({ ...variable, id: newId() })),
    );
  }

  removeAll(owner: VariableOwner): void {
    this.save(owner, []);
  }

  /** With readable secrets, for filling in a request just before it is sent. */
  source(owner: VariableOwner, name: string): VariableSource {
    return {
      scope: owner.scope,
      name,
      variables: this.list(owner).map((variable) => ({
        ...variable,
        initial: this.#plain(variable.initial),
        current: this.#plain(variable.current),
      })),
    };
  }

  #plain(value: SecretValue | null): string | null {
    return isSecretRef(value) ? (this.#secrets.get(value.$secret) ?? null) : value;
  }

  #rows(owner: VariableOwner): Row[] {
    return this.#db
      .prepare<unknown[], Row>(`SELECT * FROM variables WHERE ${OWNED} ORDER BY position`)
      .all(...ownerValues(owner));
  }

  #secretIds(owner: VariableOwner): Set<string> {
    const ids = this.#rows(owner).flatMap((row) => [row.initial_secret_id, row.current_secret_id]);
    return new Set(ids.filter((id) => id !== null));
  }
}
