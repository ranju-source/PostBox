import {
  FOLDER_INTO_ITSELF,
  newId,
  type CollectionSummary,
  type ItemSummary,
  type Place,
  type RequestDefinition,
} from '@postbox/core';
import type { Db } from './database.ts';
import type { SecretStore } from './secrets.ts';
import { loadRequest, storedRequestSchema, storeRequest, type StoredRequest } from './stored-request.ts';
import type { VariableStore } from './variables.ts';

interface ItemRow {
  id: string;
  collection_id: string;
  parent_id: string | null;
  kind: 'folder' | 'request';
  name: string;
  position: number;
  method: string | null;
  request_json: string | null;
}

/** Parents come before their children, and siblings are in order. */
const SUBTREE = `
  WITH RECURSIVE tree (id, depth) AS (
    SELECT ?, 0
    UNION
    SELECT items.id, tree.depth + 1 FROM items JOIN tree ON items.parent_id = tree.id
  )`;

export class CollectionStore {
  readonly #db: Db;
  readonly #secrets: SecretStore;
  readonly #variables: VariableStore;

  constructor(db: Db, secrets: SecretStore, variables: VariableStore) {
    this.#db = db;
    this.#secrets = secrets;
    this.#variables = variables;
  }

  /** Both lists are in the order in which they are shown. */
  list(): { collections: CollectionSummary[]; items: ItemSummary[] } {
    return {
      collections: this.#db
        .prepare<[], CollectionSummary>('SELECT id, name FROM collections ORDER BY position, id')
        .all(),
      items: this.#db
        .prepare<[], ItemSummary>(
          `SELECT id, collection_id AS collectionId, parent_id AS parentId, kind, name, method
           FROM items ORDER BY position, id`,
        )
        .all(),
    };
  }

  create(name: string): string {
    const id = newId();
    const now = Date.now();
    this.#db
      .prepare(
        `INSERT INTO collections (id, name, position, created_at, updated_at)
         VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM collections), ?, ?)`,
      )
      .run(id, name, now, now);
    return id;
  }

  rename(id: string, name: string): void {
    this.#db.prepare('UPDATE collections SET name = ?, updated_at = ? WHERE id = ?').run(name, Date.now(), id);
  }

  move(id: string, index: number): void {
    this.#db.transaction(() => {
      this.#arrange('collections', insertAt(this.#collectionIds(), id, index));
    })();
  }

  duplicate(id: string): string {
    return this.#db.transaction(() => {
      const original = this.#collection(id);
      const copy = this.create(`${original.name} copy`);
      const ids = this.#collectionIds();
      this.#arrange('collections', insertAt(ids, copy, ids.indexOf(id) + 1));
      this.#variables.copy({ scope: 'collection', id }, { scope: 'collection', id: copy });
      const top = this.#db
        .prepare<[string], { id: string }>(
          'SELECT id FROM items WHERE collection_id = ? AND parent_id IS NULL ORDER BY position, id',
        )
        .all(id);
      for (const item of top) this.#copySubtree(item.id, { collectionId: copy, parentId: null });
      return copy;
    })();
  }

  remove(id: string): void {
    this.#db.transaction(() => {
      const rows = this.#db.prepare<[string], ItemRow>('SELECT * FROM items WHERE collection_id = ?').all(id);
      this.#forgetSecrets(rows);
      this.#variables.removeAll({ scope: 'collection', id });
      this.#db.prepare('DELETE FROM items WHERE collection_id = ?').run(id);
      this.#db.prepare('DELETE FROM collections WHERE id = ?').run(id);
    })();
  }

  createFolder(place: Place, name: string): string {
    return this.#db.transaction(() => this.#insert(place, 'folder', name, undefined))();
  }

  createRequest(place: Place, name: string, request: RequestDefinition): string {
    return this.#db.transaction(() =>
      this.#insert(place, 'request', name, { request, stored: storeRequest(request, this.#secrets) }),
    )();
  }

  renameItem(id: string, name: string): void {
    this.#db.prepare('UPDATE items SET name = ?, updated_at = ? WHERE id = ?').run(name, Date.now(), id);
  }

  duplicateItem(id: string): string {
    return this.#db.transaction(() => {
      const original = this.#item(id);
      const place = { collectionId: original.collection_id, parentId: original.parent_id };
      const copy = this.#copySubtree(id, place, `${original.name} copy`);
      const siblings = this.#siblingIds(place);
      this.#arrange('items', insertAt(siblings, copy, siblings.indexOf(id) + 1));
      return copy;
    })();
  }

  removeItem(id: string): void {
    this.#db.transaction(() => {
      this.#forgetSecrets(this.#subtree(id));
      // One statement, so that children and parents go together.
      this.#db.prepare(`${SUBTREE} DELETE FROM items WHERE id IN (SELECT id FROM tree)`).run(id);
    })();
  }

  /** `index` counts the other items at the new place. */
  moveItem(id: string, place: Place, index: number): void {
    this.#db.transaction(() => {
      const item = this.#item(id);
      this.#checkPlace(place);
      const subtree = this.#subtree(id).map((row) => row.id);
      if (place.parentId !== null && subtree.includes(place.parentId)) throw new Error(FOLDER_INTO_ITSELF);
      this.#db
        .prepare(
          `${SUBTREE}
           UPDATE items SET collection_id = ?, parent_id = CASE WHEN id = ? THEN ? ELSE parent_id END
           WHERE id IN (SELECT id FROM tree)`,
        )
        .run(id, place.collectionId, id, place.parentId);
      this.#arrange('items', insertAt(this.#siblingIds(place), id, index));
      this.#arrange('items', this.#siblingIds({ collectionId: item.collection_id, parentId: item.parent_id }));
    })();
  }

  /** Undefined when the request was deleted. */
  getRequest(
    id: string,
  ): { request: RequestDefinition; incomplete: boolean; collectionId: string; collectionName: string } | undefined {
    const row = this.#db.prepare<[string], ItemRow>('SELECT * FROM items WHERE id = ?').get(id);
    if (!row?.request_json) return undefined;
    return {
      ...loadRequest(parseStored(row.request_json), this.#secrets),
      collectionId: row.collection_id,
      collectionName: this.#collection(row.collection_id).name,
    };
  }

  saveRequest(id: string, request: RequestDefinition): void {
    this.#db.transaction(() => {
      const { request_json } = this.#item(id);
      if (request_json === null) throw new Error('A folder cannot hold a request itself.');
      const stored = storeRequest(request, this.#secrets, parseStored(request_json));
      this.#db
        .prepare('UPDATE items SET method = ?, request_json = ?, updated_at = ? WHERE id = ?')
        .run(request.method, JSON.stringify(stored), Date.now(), id);
    })();
  }

  #collection(id: string): CollectionSummary {
    const row = this.#db.prepare<[string], CollectionSummary>('SELECT id, name FROM collections WHERE id = ?').get(id);
    if (!row) throw new Error('This collection no longer exists.');
    return row;
  }

  #item(id: string): ItemRow {
    const row = this.#db.prepare<[string], ItemRow>('SELECT * FROM items WHERE id = ?').get(id);
    if (!row) throw new Error('This item no longer exists.');
    return row;
  }

  #checkPlace({ collectionId, parentId }: Place): void {
    this.#collection(collectionId);
    if (parentId === null) return;
    const parent = this.#item(parentId);
    if (parent.kind !== 'folder' || parent.collection_id !== collectionId) {
      throw new Error('Choose a folder in this collection.');
    }
  }

  #insert(
    place: Place,
    kind: ItemRow['kind'],
    name: string,
    content: { request: { method: string }; stored: StoredRequest } | undefined,
  ): string {
    this.#checkPlace(place);
    const id = newId();
    const now = Date.now();
    this.#db
      .prepare(
        `INSERT INTO items (id, collection_id, parent_id, kind, name, position, method, request_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        place.collectionId,
        place.parentId,
        kind,
        name,
        this.#siblingIds(place).length,
        content?.request.method ?? null,
        content ? JSON.stringify(content.stored) : null,
        now,
        now,
      );
    return id;
  }

  #subtree(id: string): ItemRow[] {
    return this.#db
      .prepare<[string], ItemRow>(
        `${SUBTREE} SELECT items.* FROM items JOIN tree USING (id) ORDER BY tree.depth, items.position, items.id`,
      )
      .all(id);
  }

  /** Every copy gets its own secrets, so that it can be changed or deleted alone. */
  #copySubtree(id: string, place: Place, name?: string): string {
    const copies = new Map<string, string>();
    for (const row of this.#subtree(id)) {
      const isRoot = row.id === id;
      const target = isRoot ? place : { ...place, parentId: copies.get(row.parent_id!)! };
      const label = isRoot ? (name ?? row.name) : row.name;
      const copy =
        row.request_json === null
          ? this.#insert(target, 'folder', label, undefined)
          : this.createRequest(target, label, loadRequest(parseStored(row.request_json), this.#secrets).request);
      copies.set(row.id, copy);
    }
    return copies.get(id)!;
  }

  #forgetSecrets(rows: readonly ItemRow[]): void {
    for (const { request_json } of rows) {
      if (request_json !== null) this.#secrets.remove(parseStored(request_json).secretIds);
    }
  }

  #collectionIds(): string[] {
    return this.#db
      .prepare<[], { id: string }>('SELECT id FROM collections ORDER BY position, id')
      .all()
      .map((row) => row.id);
  }

  #siblingIds({ collectionId, parentId }: Place): string[] {
    return this.#db
      .prepare<[string, string | null], { id: string }>(
        'SELECT id FROM items WHERE collection_id = ? AND parent_id IS ? ORDER BY position, id',
      )
      .all(collectionId, parentId)
      .map((row) => row.id);
  }

  #arrange(table: 'collections' | 'items', ids: readonly string[]): void {
    const statement = this.#db.prepare(`UPDATE ${table} SET position = ? WHERE id = ?`);
    ids.forEach((id, position) => statement.run(position, id));
  }
}

function insertAt(ids: readonly string[], id: string, index: number): string[] {
  const others = ids.filter((other) => other !== id);
  others.splice(index, 0, id);
  return others;
}

function parseStored(json: string): StoredRequest {
  return storedRequestSchema.parse(JSON.parse(json));
}
