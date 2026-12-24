import { z } from 'zod';

export const timingsSchema = z.object({
  dns: z.number().optional(),
  connect: z.number().optional(),
  tls: z.number().optional(),
  firstByte: z.number().optional(),
  download: z.number().optional(),
  total: z.number(),
});
export type Timings = z.infer<typeof timingsSchema>;

export const executionErrorSchema = z.object({
  kind: z.enum([
    'cancelled',
    'timeout',
    'invalid-request',
    'dns',
    'connection',
    'tls',
    'redirect',
    'file',
    'protocol',
  ]),
  message: z.string(),
  hint: z.string().optional(),
  code: z.string().optional(),
});
export type ExecutionError = z.infer<typeof executionErrorSchema>;

export const headerPairSchema = z.tuple([z.string(), z.string()]);

/** One request and its answer. A send with redirects has several. */
export const hopSchema = z.object({
  method: z.string(),
  url: z.string(),
  requestHeaders: z.array(headerPairSchema),
  status: z.number().optional(),
  statusText: z.string().optional(),
  responseHeaders: z.array(headerPairSchema),
  timings: timingsSchema,
});
export type Hop = z.infer<typeof hopSchema>;

export const sizesSchema = z.object({
  requestBody: z.number(),
  responseHeaders: z.number(),
  /** Body bytes as received, before decompression. */
  transferred: z.number(),
  /** Body bytes after decompression. */
  body: z.number(),
});
export type Sizes = z.infer<typeof sizesSchema>;

export const cookieSchema = z.object({
  domain: z.string().min(1),
  path: z.string().min(1),
  name: z.string(),
  value: z.string(),
  /** Milliseconds since 1970, or null for a session cookie. */
  expiresAt: z.number().nullable(),
  secure: z.boolean(),
  httpOnly: z.boolean(),
  sameSite: z.enum(['strict', 'lax', 'none']).nullable(),
  /** True when the cookie is not sent to subdomains. */
  hostOnly: z.boolean(),
});
export type CookieRecord = z.infer<typeof cookieSchema>;
export type CookieKey = Pick<CookieRecord, 'domain' | 'path' | 'name'>;

/** Implemented by the host. The engine keeps cookies in memory and writes changes through this. */
export interface CookiePersistence {
  loadAll(): CookieRecord[];
  put(cookie: CookieRecord): void;
  remove(key: CookieKey): void;
  clear(): void;
}
