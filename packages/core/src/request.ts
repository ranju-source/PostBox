import { z } from 'zod';
import { newId } from './ids.ts';
import { holdsOnlyVariables, isSensitiveField, isSensitiveHeader } from './secret-names.ts';

/** Points at a row in the encrypted secrets table. The value itself never travels with it. */
export const secretRefSchema = z.strictObject({ $secret: z.string().min(1).max(100) });
export type SecretRef = z.infer<typeof secretRefSchema>;

export const secretValueSchema = z.union([z.string(), secretRefSchema]);
export type SecretValue = z.infer<typeof secretValueSchema>;

export function isSecretRef(value: unknown): value is SecretRef {
  return typeof value === 'object' && value !== null && '$secret' in value;
}

export const fileRefSchema = z.strictObject({
  path: z.string().min(1).max(32_768),
  name: z.string().max(4096),
  size: z.number().int().nonnegative(),
});
export type FileRef = z.infer<typeof fileRefSchema>;

export const requestSettingsSchema = z.strictObject({
  /** 0 means no limit. */
  timeoutMs: z.number().int().min(0).max(86_400_000),
  followRedirects: z.boolean(),
  maxRedirects: z.number().int().min(0).max(100),
  verifySsl: z.boolean(),
});
export type RequestSettings = z.infer<typeof requestSettingsSchema>;

export const RAW_LANGUAGES = ['json', 'xml', 'text', 'html', 'javascript'] as const;
export type RawLanguage = (typeof RAW_LANGUAGES)[number];

function buildSchemas<V extends z.ZodType>(value: V) {
  const keyValue = z.strictObject({
    id: z.string().min(1).max(100),
    key: z.string(),
    value,
    enabled: z.boolean(),
    description: z.string().optional(),
    /** Set by the user. Names that look like credentials are treated as secret either way. */
    secret: z.boolean().optional(),
  });
  const formPart = z.discriminatedUnion('type', [
    keyValue.extend({ type: z.literal('text'), contentType: z.string().optional() }),
    z.strictObject({
      type: z.literal('file'),
      id: z.string().min(1).max(100),
      key: z.string(),
      files: z.array(fileRefSchema),
      enabled: z.boolean(),
      description: z.string().optional(),
      contentType: z.string().optional(),
    }),
  ]);
  const body = z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('none') }),
    z.strictObject({ mode: z.literal('form-data'), parts: z.array(formPart) }),
    z.strictObject({ mode: z.literal('urlencoded'), fields: z.array(keyValue) }),
    z.strictObject({ mode: z.literal('raw'), language: z.enum(RAW_LANGUAGES), text: z.string() }),
    z.strictObject({ mode: z.literal('binary'), file: fileRefSchema.nullable() }),
    z.strictObject({ mode: z.literal('graphql'), query: z.string(), variables: z.string() }),
  ]);
  const definition = z.strictObject({
    method: z.string().max(100),
    /** The address as typed, including its query string. This is what gets sent. */
    url: z.string(),
    /** The query string as rows, plus disabled rows that are not in `url`. */
    query: z.array(keyValue),
    pathVariables: z.array(keyValue),
    headers: z.array(keyValue),
    body,
    settings: requestSettingsSchema,
  });
  return { keyValue, formPart, body, definition };
}

const withRefs = buildSchemas(secretValueSchema);
const resolved = buildSchemas(z.string());

export const keyValueSchema = withRefs.keyValue;
export const requestBodySchema = withRefs.body;
export const requestDefinitionSchema = withRefs.definition;
export const resolvedRequestSchema = resolved.definition;

export type KeyValue = z.infer<typeof withRefs.keyValue>;
export type FormPart = z.infer<typeof withRefs.formPart>;
export type RequestBody = z.infer<typeof withRefs.body>;
export type RequestDefinition = z.infer<typeof withRefs.definition>;
export type BodyMode = RequestBody['mode'];

/** A request whose secret references have been replaced by their values. */
export type ResolvedRequest = z.infer<typeof resolved.definition>;
export type ResolvedKeyValue = z.infer<typeof resolved.keyValue>;
export type ResolvedBody = z.infer<typeof resolved.body>;

export const DEFAULT_REQUEST_SETTINGS: RequestSettings = {
  timeoutMs: 0,
  followRedirects: true,
  maxRedirects: 10,
  verifySsl: true,
};

export function createKeyValue(key = '', value = ''): ResolvedKeyValue {
  return { id: newId(), key, value, enabled: true };
}

export function createRequest(overrides: Partial<ResolvedRequest> = {}): ResolvedRequest {
  return {
    method: 'GET',
    url: '',
    query: [],
    pathVariables: [],
    headers: [],
    body: { mode: 'none' },
    settings: { ...DEFAULT_REQUEST_SETTINGS },
    ...overrides,
  };
}

type RowLike = { key: string; value?: SecretValue; secret?: boolean | undefined };

export function isSecretHeaderRow(row: RowLike): boolean {
  return row.secret === true || (isSensitiveHeader(row.key) && !holdsOnlyVariables(row.value));
}

export function isSecretFieldRow(row: RowLike): boolean {
  return row.secret === true || (isSensitiveField(row.key) && !holdsOnlyVariables(row.value));
}

/**
 * Whether two requests would be saved the same way. Row ids are ignored, because every copy of
 * a request has its own.
 */
export function isSameRequest(a: RequestDefinition, b: RequestDefinition): boolean {
  return isSame(a, b);
}

function isSame(a: unknown, b: unknown): boolean {
  if (a === b || (isBlank(a) && isBlank(b))) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, index) => isSame(value, b[index]))
    );
  }
  const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every(
    (key) => key === 'id' || isSame(left[key], right[key]),
  );
}

/** Optional fields that were cleared again count as never set. */
function isBlank(value: unknown): boolean {
  return value === undefined || value === '' || value === false;
}
