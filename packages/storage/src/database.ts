import { chmodSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import foundation from './migrations/001_foundation.sql?raw';
import collections from './migrations/002_collections.sql?raw';

export type Db = Database.Database;

/** Applied in order. The position in this list is the version, so never reorder or remove one. */
export const MIGRATIONS: readonly string[] = [foundation, collections];

export class NewerDatabaseError extends Error {
  override name = 'NewerDatabaseError';
  constructor() {
    super(
      'This data was last opened by a newer version of Postbox. Install that version or a later one to open it. Nothing was changed.',
    );
  }
}

export function openDatabase(file: string, migrations: readonly string[] = MIGRATIONS): Db {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new Database(file);
  try {
    if (process.platform !== 'win32') chmodSync(file, 0o600);
    const version = db.pragma('user_version', { simple: true }) as number;
    if (version > migrations.length) throw new NewerDatabaseError();
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    // Overwrites deleted rows, so removed secrets do not linger in the file.
    db.pragma('secure_delete = ON');
    migrate(db, file, version, migrations);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function migrate(db: Db, file: string, version: number, migrations: readonly string[]): void {
  if (version === migrations.length) return;
  if (version > 0) backUp(db, `${file}.v${version}.bak`);
  db.transaction(() => {
    for (const sql of migrations.slice(version)) db.exec(sql);
    db.pragma(`user_version = ${migrations.length}`);
  })();
}

function backUp(db: Db, target: string): void {
  if (existsSync(target)) rmSync(target);
  db.prepare('VACUUM INTO ?').run(target);
  if (process.platform !== 'win32') chmodSync(target, 0o600);
}
