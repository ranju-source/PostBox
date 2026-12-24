import {
  executionErrorSchema,
  headerPairSchema,
  newId,
  timingsSchema,
  type ExecutionError,
  type HeaderPair,
  type RequestDefinition,
  type Timings,
} from '@postbox/core';
import { z } from 'zod';
import type { Db } from './database.ts';
import type { SecretStore } from './secrets.ts';
import { loadRequest, storedRequestSchema, storeRequest } from './stored-request.ts';
import type { Vault } from './vault.ts';

export const MAX_STORED_BODY_BYTES = 1_000_000;

export const bodyStateSchema = z.enum([
  'stored',
  'empty',
  /** Over the size limit. */
  'too-large',
  /** Saving bodies was turned off. */
  'off',
  /** There was no safe place to save it. */
  'not-protected',
  /** The encryption key was lost and reset. */
  'lost',
]);
export type BodyState = z.infer<typeof bodyStateSchema>;

export interface HistorySummary {
  id: string;
  sentAt: number;
  method: string;
  /** With credentials masked. */
  url: string;
  status: number | null;
  durationMs: number;
  /** Why there is no complete response, if there is none. */
  problem: 'cancelled' | 'failed' | null;
}

export interface HistoryDetail extends HistorySummary {
  /** The saved request it was sent from, while that exists. */
  itemId: string | null;
  request: RequestDefinition;
  incomplete: boolean;
  timings: Timings;
  sizeBytes: number;
  responseHeaders: HeaderPair[];
  body: Buffer | undefined;
  bodyState: BodyState;
  error: ExecutionError | undefined;
}

export interface NewHistoryEntry {
  /** As it was typed, with its `{{variables}}`. */
  request: RequestDefinition;
  itemId: string | null;
  sentAt: number;
  /** The caller masks this and the headers before they get here. */
  maskedUrl: string;
  status: number | undefined;
  timings: Timings;
  sizeBytes: number;
  maskedResponseHeaders: HeaderPair[];
  body: { state: Exclude<BodyState, 'stored'> } | { state: 'stored'; bytes: Buffer };
  error: ExecutionError | undefined;
}

interface Row {
  id: string;
  item_id: string | null;
  sent_at: number;
  method: string;
  url: string;
  request_json: string;
  status: number | null;
  duration_ms: number;
  timings_json: string;
  size_bytes: number;
  response_headers_json: string;
  response_body_enc: Buffer | null;
  body_state: string;
  error_json: string | null;
}

const SUMMARY = 'id, sent_at, method, url, status, duration_ms, error_json';

const PROBLEM = `CASE json_extract(error_json, '$.kind') WHEN 'cancelled' THEN 'cancelled' ELSE 'failed' END`;

export class HistoryStore {
  readonly #db: Db;
  readonly #vault: Vault;
  readonly #secrets: SecretStore;

  constructor(db: Db, vault: Vault, secrets: SecretStore) {
    this.#db = db;
    this.#vault = vault;
    this.#secrets = secrets;
  }

  add(entry: NewHistoryEntry, limit: number): string {
    const id = newId();
    let state: BodyState = entry.body.state;
    let encrypted: Buffer | null = null;
    if (entry.body.state === 'stored') {
      if (this.#vault.canPersist) encrypted = this.#vault.encryptPacked(entry.body.bytes, contextOf(id));
      else state = 'not-protected';
    }
    this.#db.transaction(() => {
      this.#db
        .prepare(
          `INSERT INTO history (id, item_id, sent_at, method, url, request_json, status, duration_ms, timings_json,
             size_bytes, response_headers_json, response_body_enc, body_state, error_json)
           VALUES (?, (SELECT id FROM items WHERE id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          entry.itemId,
          entry.sentAt,
          entry.request.method,
          entry.maskedUrl,
          JSON.stringify(storeRequest(entry.request, this.#secrets)),
          entry.status ?? null,
          entry.timings.total,
          JSON.stringify(entry.timings),
          entry.sizeBytes,
          JSON.stringify(entry.maskedResponseHeaders),
          encrypted,
          state,
          entry.error ? JSON.stringify(entry.error) : null,
        );
      this.prune(limit);
    })();
    return id;
  }

  /** Newest first. `before` is the last entry of the previous page. */
  list(options: { search?: string; before?: string; limit: number }): HistorySummary[] {
    const where: string[] = [];
    const values: (string | number)[] = [];
    for (const word of (options.search ?? '').split(/\s+/).filter(Boolean)) {
      where.push(`(method || ' ' || url || ' ' || COALESCE(status, ${PROBLEM})) LIKE ? ESCAPE '\\'`);
      values.push(`%${word.replace(/[\\%_]/g, '\\$&')}%`);
    }
    if (options.before) {
      where.push('(sent_at, id) < (SELECT sent_at, id FROM history WHERE id = ?)');
      values.push(options.before);
    }
    const condition = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    return this.#db
      .prepare<unknown[], Row>(`SELECT ${SUMMARY} FROM history ${condition} ORDER BY sent_at DESC, id DESC LIMIT ?`)
      .all(...values, options.limit)
      .map(toSummary);
  }

  get(id: string): HistoryDetail | undefined {
    const row = this.#db.prepare<[string], Row>('SELECT * FROM history WHERE id = ?').get(id);
    if (!row) return undefined;
    let bodyState = bodyStateSchema.parse(row.body_state);
    let body: Buffer | undefined;
    if (row.response_body_enc) {
      try {
        body = this.#vault.decryptPacked(row.response_body_enc, contextOf(id));
      } catch {
        bodyState = 'lost';
      }
    }
    return {
      ...toSummary(row),
      itemId: row.item_id,
      ...loadRequest(storedRequestSchema.parse(JSON.parse(row.request_json)), this.#secrets),
      timings: timingsSchema.parse(JSON.parse(row.timings_json)),
      sizeBytes: row.size_bytes,
      responseHeaders: z.array(headerPairSchema).parse(JSON.parse(row.response_headers_json)),
      body,
      bodyState,
      error: row.error_json ? executionErrorSchema.parse(JSON.parse(row.error_json)) : undefined,
    };
  }

  remove(id: string): void {
    this.#removeWhere('id = ?', id);
  }

  clear(): void {
    this.#removeWhere('1 = 1');
  }

  prune(limit: number): void {
    this.#removeWhere('id IN (SELECT id FROM history ORDER BY sent_at DESC, id DESC LIMIT -1 OFFSET ?)', limit);
  }

  #removeWhere(condition: string, ...values: (string | number)[]): void {
    this.#db.transaction(() => {
      const rows = this.#db
        .prepare<unknown[], { request_json: string }>(`SELECT request_json FROM history WHERE ${condition}`)
        .all(...values);
      for (const row of rows) {
        this.#secrets.remove(storedRequestSchema.parse(JSON.parse(row.request_json)).secretIds);
      }
      this.#db.prepare(`DELETE FROM history WHERE ${condition}`).run(...values);
    })();
  }
}

function toSummary(row: Row): HistorySummary {
  return {
    id: row.id,
    sentAt: row.sent_at,
    method: row.method,
    url: row.url,
    status: row.status,
    durationMs: row.duration_ms,
    problem: row.error_json ? problemOf(row.error_json) : null,
  };
}

function problemOf(errorJson: string): 'cancelled' | 'failed' {
  return executionErrorSchema.parse(JSON.parse(errorJson)).kind === 'cancelled' ? 'cancelled' : 'failed';
}

function contextOf(id: string): string {
  return `history:${id}`;
}
