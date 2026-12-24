import type { CookieKey, CookiePersistence, CookieRecord } from '@postbox/core';
import type { Db } from './database.ts';
import type { Vault } from './vault.ts';

interface CookieRow {
  domain: string;
  path: string;
  name: string;
  value_enc: Buffer;
  expires_at: number | null;
  secure: number;
  http_only: number;
  same_site: CookieRecord['sameSite'];
  host_only: number;
}

/** Cookie values are often session tokens, so they are encrypted and never saved without a key. */
export class CookieStore implements CookiePersistence {
  readonly #db: Db;
  readonly #vault: Vault;

  constructor(db: Db, vault: Vault) {
    this.#db = db;
    this.#vault = vault;
  }

  loadAll(): CookieRecord[] {
    if (!this.#vault.canPersist) return [];
    const cookies: CookieRecord[] = [];
    for (const row of this.#db.prepare<[], CookieRow>('SELECT * FROM cookies').all()) {
      try {
        cookies.push({
          domain: row.domain,
          path: row.path,
          name: row.name,
          value: this.#vault.decryptPacked(row.value_enc, contextOf(row)).toString('utf8'),
          expiresAt: row.expires_at,
          secure: row.secure === 1,
          httpOnly: row.http_only === 1,
          sameSite: row.same_site,
          hostOnly: row.host_only === 1,
        });
      } catch {
        // A damaged row is skipped; the server will set the cookie again.
      }
    }
    return cookies;
  }

  put(cookie: CookieRecord): void {
    if (!this.#vault.canPersist) return;
    this.#db
      .prepare(
        `INSERT OR REPLACE INTO cookies
           (domain, path, name, value_enc, expires_at, secure, http_only, same_site, host_only)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        cookie.domain,
        cookie.path,
        cookie.name,
        this.#vault.encryptPacked(Buffer.from(cookie.value, 'utf8'), contextOf(cookie)),
        cookie.expiresAt === null ? null : Math.round(cookie.expiresAt),
        Number(cookie.secure),
        Number(cookie.httpOnly),
        cookie.sameSite,
        Number(cookie.hostOnly),
      );
  }

  remove(key: CookieKey): void {
    this.#db
      .prepare('DELETE FROM cookies WHERE domain = ? AND path = ? AND name = ?')
      .run(key.domain, key.path, key.name);
  }

  clear(): void {
    this.#db.prepare('DELETE FROM cookies').run();
  }
}

function contextOf(key: CookieKey): string {
  return `cookie:${JSON.stringify([key.domain, key.path, key.name])}`;
}
