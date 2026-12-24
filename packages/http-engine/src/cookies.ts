import type { CookieKey, CookiePersistence, CookieRecord } from '@postbox/core';
import { Cookie, CookieJar, MemoryCookieStore } from 'tough-cookie';

export interface ReceivedCookie {
  cookie: CookieRecord;
  /** Why the cookie was not kept, for example because it is for another domain. */
  rejected?: string;
}

/** Cookie rules come from tough-cookie; saving is left to the host. */
export class PersistentCookieJar {
  readonly #persistence: CookiePersistence;
  #store = new MemoryCookieStore();
  #jar = this.#createJar();

  constructor(persistence: CookiePersistence) {
    this.#persistence = persistence;
    this.reload();
  }

  #createJar(): CookieJar {
    return new CookieJar(this.#store, { allowSpecialUseDomain: true, rejectPublicSuffixes: true });
  }

  reload(): void {
    this.#store = new MemoryCookieStore();
    this.#jar = this.#createJar();
    for (const record of this.#persistence.loadAll()) this.#keep(toCookie(record));
  }

  list(): CookieRecord[] {
    const now = Date.now();
    return this.#jar
      .serializeSync()!
      .cookies.map((serialized) => fromCookie(Cookie.fromJSON(serialized)!))
      .filter((cookie) => cookie.expiresAt === null || cookie.expiresAt > now)
      .sort(
        (a, b) =>
          a.domain.localeCompare(b.domain) ||
          a.name.localeCompare(b.name) ||
          a.path.localeCompare(b.path),
      );
  }

  put(record: CookieRecord): void {
    this.#keep(toCookie(record));
    this.#persistence.put(record);
  }

  remove(key: CookieKey): void {
    void this.#store.removeCookie(key.domain, key.path, key.name);
    this.#persistence.remove(key);
  }

  clear(): void {
    void this.#store.removeAllCookies();
    this.#persistence.clear();
  }

  forUrl(url: URL): [name: string, value: string][] {
    return this.#jar.getCookiesSync(url.href).map((cookie) => [cookie.key, cookie.value]);
  }

  receive(url: URL, setCookieHeaders: readonly string[]): ReceivedCookie[] {
    const received: ReceivedCookie[] = [];
    for (const header of setCookieHeaders) {
      const parsed = Cookie.parse(header, { loose: true });
      if (!parsed) continue;
      try {
        const stored = this.#jar.setCookieSync(parsed, url.href, { loose: true });
        if (!stored) continue;
        const record = fromCookie(stored);
        received.push({ cookie: record });
        if (record.expiresAt !== null && record.expiresAt <= Date.now()) this.remove(record);
        else this.#persistence.put(record);
      } catch (error) {
        parsed.domain ??= url.hostname;
        parsed.path ??= '/';
        received.push({ cookie: fromCookie(parsed), rejected: (error as Error).message });
      }
    }
    return received;
  }

  #keep(cookie: Cookie): void {
    void this.#store.putCookie(cookie);
  }
}

function toCookie(record: CookieRecord): Cookie {
  return new Cookie({
    key: record.name,
    value: record.value,
    domain: record.domain,
    path: record.path,
    expires: record.expiresAt === null ? 'Infinity' : new Date(record.expiresAt),
    secure: record.secure,
    httpOnly: record.httpOnly,
    sameSite: record.sameSite ?? undefined,
    hostOnly: record.hostOnly,
    creation: new Date(),
    lastAccessed: new Date(),
  });
}

function fromCookie(cookie: Cookie): CookieRecord {
  const expiry = cookie.expiryTime();
  const sameSite = cookie.sameSite?.toLowerCase();
  return {
    domain: cookie.domain ?? '',
    path: cookie.path ?? '/',
    name: cookie.key,
    value: cookie.value,
    expiresAt: expiry === undefined || expiry === Infinity ? null : Math.max(0, expiry),
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite:
      sameSite === 'strict' || sameSite === 'lax' || sameSite === 'none' ? sameSite : null,
    hostOnly: cookie.hostOnly ?? true,
  };
}
