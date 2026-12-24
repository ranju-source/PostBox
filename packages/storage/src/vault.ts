import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scrypt as scryptCallback,
  type ScryptOptions,
} from 'node:crypto';
import { z } from 'zod';
import type { Db } from './database.ts';

/** Protects the data key with something outside the database. The desktop app uses safeStorage. */
export interface KeyProvider {
  /** False when the system would only pretend to protect the key. */
  isSecure(): Promise<boolean>;
  wrap(key: Buffer): Promise<Buffer>;
  unwrap(wrapped: Buffer): Promise<Buffer>;
}

export type VaultStatus =
  /** Unlocked with the system's key store. */
  | 'system'
  /** Unlocked with a passphrase. */
  | 'passphrase'
  /** Secrets are kept in memory only, by the user's choice. */
  | 'session'
  /** No secure system store: the user has to choose a passphrase or session only. */
  | 'needs-setup'
  /** A passphrase was set earlier and has to be entered. */
  | 'locked'
  /** The system can no longer unwrap the key. */
  | 'key-unavailable';

const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const PASSPHRASE_CONTEXT = 'vault-key:passphrase';
const SESSION_ONLY_SETTING = 'vault.sessionOnly';

const kdfSchema = z.object({
  name: z.literal('scrypt'),
  salt: z.base64(),
  N: z.number().int(),
  r: z.number().int(),
  p: z.number().int(),
});

export interface Sealed {
  nonce: Buffer;
  tag: Buffer;
  ciphertext: Buffer;
}

export class VaultLockedError extends Error {
  constructor() {
    super('Saved secrets are locked.');
  }
}

export class Vault {
  readonly #db: Db;
  readonly #provider: KeyProvider;
  #key: Buffer | undefined;
  #status: VaultStatus = 'locked';

  constructor(db: Db, provider: KeyProvider) {
    this.#db = db;
    this.#provider = provider;
  }

  get status(): VaultStatus {
    return this.#status;
  }

  /** True when encrypted values can be written to the database. */
  get canPersist(): boolean {
    return this.#key !== undefined;
  }

  async open(): Promise<VaultStatus> {
    this.#key = undefined;
    if (this.#row('passphrase')) return (this.#status = 'locked');
    const stored = this.#row('os');
    const secure = await this.#provider.isSecure();
    if (stored) {
      try {
        if (!secure) throw new Error('The system key store is not available.');
        this.#key = checkKey(await this.#provider.unwrap(stored.wrapped_key));
        return (this.#status = 'system');
      } catch {
        return (this.#status = 'key-unavailable');
      }
    }
    if (secure) {
      const key = randomBytes(32);
      this.#save('os', await this.#provider.wrap(key));
      this.#key = key;
      return (this.#status = 'system');
    }
    const sessionOnly = this.#db
      .prepare('SELECT 1 FROM settings WHERE key = ?')
      .get(SESSION_ONLY_SETTING);
    return (this.#status = sessionOnly ? 'session' : 'needs-setup');
  }

  /** Starts saving secrets with a passphrase, where the system offers no secure store. */
  async setPassphrase(passphrase: string): Promise<void> {
    if (this.#status !== 'needs-setup' && this.#status !== 'session') {
      throw new Error('A passphrase cannot be set now.');
    }
    const key = randomBytes(32);
    const kdf = { name: 'scrypt' as const, salt: randomBytes(16).toString('base64'), N: 65_536, r: 8, p: 1 };
    const sealed = seal(await deriveKey(passphrase, kdf), key, PASSPHRASE_CONTEXT);
    this.#save('passphrase', pack(sealed), JSON.stringify(kdf));
    this.#db.prepare('DELETE FROM settings WHERE key = ?').run(SESSION_ONLY_SETTING);
    this.#key = key;
    this.#status = 'passphrase';
  }

  async unlock(passphrase: string): Promise<boolean> {
    const stored = this.#row('passphrase');
    if (!stored?.kdf_json) return false;
    const kdf = kdfSchema.parse(JSON.parse(stored.kdf_json));
    try {
      const sealed = unpack(stored.wrapped_key);
      this.#key = checkKey(unseal(await deriveKey(passphrase, kdf), sealed, PASSPHRASE_CONTEXT));
    } catch {
      return false;
    }
    this.#status = 'passphrase';
    return true;
  }

  useSessionOnly(): void {
    if (this.#status !== 'needs-setup') throw new Error('Session-only mode cannot start now.');
    this.#db
      .prepare('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)')
      .run(SESSION_ONLY_SETTING, 'true');
    this.#status = 'session';
  }

  /** Deletes every encrypted value, for when the key is gone. Everything else stays. */
  async reset(): Promise<VaultStatus> {
    this.#db.transaction(() => {
      this.#db.exec(`
        DELETE FROM vault_keys;
        DELETE FROM secrets;
        DELETE FROM cookies;
        UPDATE history SET response_body_enc = NULL, body_state = 'lost'
          WHERE response_body_enc IS NOT NULL;
      `);
    })();
    return this.open();
  }

  /** `context` ties the result to its place, so encrypted values cannot be swapped around. */
  encrypt(plain: Buffer, context: string): Sealed {
    if (!this.#key) throw new VaultLockedError();
    return seal(this.#key, plain, context);
  }

  decrypt(sealed: Sealed, context: string): Buffer {
    if (!this.#key) throw new VaultLockedError();
    return unseal(this.#key, sealed, context);
  }

  encryptPacked(plain: Buffer, context: string): Buffer {
    return pack(this.encrypt(plain, context));
  }

  decryptPacked(packed: Buffer, context: string): Buffer {
    return this.decrypt(unpack(packed), context);
  }

  #row(kind: 'os' | 'passphrase') {
    return this.#db
      .prepare<[string], { wrapped_key: Buffer; kdf_json: string | null }>(
        'SELECT wrapped_key, kdf_json FROM vault_keys WHERE kind = ?',
      )
      .get(kind);
  }

  #save(kind: 'os' | 'passphrase', wrapped: Buffer, kdf: string | null = null): void {
    this.#db
      .prepare('INSERT OR REPLACE INTO vault_keys (kind, wrapped_key, kdf_json) VALUES (?, ?, ?)')
      .run(kind, wrapped, kdf);
  }
}

function seal(key: Buffer, plain: Buffer, context: string): Sealed {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { nonce, tag: cipher.getAuthTag(), ciphertext };
}

function unseal(key: Buffer, sealed: Sealed, context: string): Buffer {
  const decipher = createDecipheriv('aes-256-gcm', key, sealed.nonce, { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(sealed.tag);
  return Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]);
}

function pack({ nonce, tag, ciphertext }: Sealed): Buffer {
  return Buffer.concat([nonce, tag, ciphertext]);
}

function unpack(packed: Buffer): Sealed {
  return {
    nonce: packed.subarray(0, NONCE_BYTES),
    tag: packed.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES),
    ciphertext: packed.subarray(NONCE_BYTES + TAG_BYTES),
  };
}

function checkKey(key: Buffer): Buffer {
  if (key.length !== 32) throw new Error('The stored key is damaged.');
  return key;
}

function deriveKey(passphrase: string, kdf: z.infer<typeof kdfSchema>): Promise<Buffer> {
  const { N, r, p } = kdf;
  const options: ScryptOptions = { N, r, p, maxmem: 256 * N * r };
  return new Promise((resolve, reject) => {
    scryptCallback(passphrase.normalize('NFKC'), Buffer.from(kdf.salt, 'base64'), 32, options, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}
