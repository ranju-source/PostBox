import {
  blankUrlSecrets,
  isSecretFieldRow,
  isSecretHeaderRow,
  isSecretRef,
  requestBodySchema,
  requestDefinitionSchema,
  secretRefSchema,
  keyValueSchema,
  type KeyValue,
  type RequestBody,
  type RequestDefinition,
  type ResolvedRequest,
  type SecretValue,
} from '@postbox/core';
import { z } from 'zod';
import type { SecretStore } from './secrets.ts';

/**
 * How a request is written to the database. `request` holds no secret: secret rows are
 * references, and the body and any address with credentials in it live in `sealed`.
 */
export const storedRequestSchema = z.object({
  version: z.literal(1),
  request: requestDefinitionSchema,
  sealed: secretRefSchema.optional(),
  /** Every secret this record owns, so that they can be deleted with it. */
  secretIds: z.array(z.string()),
  /** True when something was left out because it could no longer be read. */
  incomplete: z.boolean(),
});
export type StoredRequest = z.infer<typeof storedRequestSchema>;

const sealedSchema = z.object({
  url: z.string(),
  query: z.array(keyValueSchema),
  body: requestBodySchema,
});

export function storeRequest(
  request: RequestDefinition,
  secrets: SecretStore,
  previous?: StoredRequest,
): StoredRequest {
  const owned = new Set(previous?.secretIds);
  const secretIds: string[] = [];
  let incomplete = false;

  const protect = (value: SecretValue): SecretValue => {
    if (value === '') return value;
    if (isSecretRef(value) && owned.has(value.$secret)) {
      secretIds.push(value.$secret);
      return value;
    }
    const plain = isSecretRef(value) ? secrets.get(value.$secret) : value;
    if (!plain) {
      incomplete = true;
      return '';
    }
    const id = secrets.put(plain);
    secretIds.push(id);
    return { $secret: id };
  };
  const protectRow = <T extends KeyValue>(row: T, isSecret: (row: T) => boolean): T =>
    isSecret(row) ? { ...row, value: protect(row.value) } : row;

  const body = protectBodyRows(request.body, (row) => protectRow(row, isSecretFieldRow));
  const blank = blankUrlSecrets(request.url, request.query);
  const blankedBody = blankBody(body);
  let sealed: StoredRequest['sealed'];
  if (blank.hasSecrets || blankedBody !== body) {
    const id = secrets.put(JSON.stringify({ url: request.url, query: request.query, body }));
    secretIds.push(id);
    sealed = { $secret: id };
  }

  const stored: StoredRequest = {
    version: 1,
    request: {
      method: request.method,
      url: blank.url,
      query: request.query.map((row) => (isSecretFieldRow(row) ? { ...row, value: '' } : row)),
      pathVariables: request.pathVariables.map((row) => protectRow(row, isSecretFieldRow)),
      headers: request.headers.map((row) => protectRow(row, isSecretHeaderRow)),
      body: blankedBody,
      settings: request.settings,
    },
    ...(sealed ? { sealed } : {}),
    secretIds,
    incomplete,
  };
  const kept = new Set(secretIds);
  secrets.remove([...owned].filter((id) => !kept.has(id)));
  return stored;
}

/** Secret rows come back as references, so that showing one takes a separate request. */
export function loadRequest(
  stored: StoredRequest,
  secrets: SecretStore,
): { request: RequestDefinition; incomplete: boolean } {
  let { request, incomplete } = stored;
  if (stored.sealed) {
    const text = secrets.get(stored.sealed.$secret);
    if (text === undefined) incomplete = true;
    else request = { ...request, ...sealedSchema.parse(JSON.parse(text)) };
  }
  const dropLost = <T extends KeyValue>(row: T): T => {
    if (!isSecretRef(row.value) || secrets.get(row.value.$secret) !== undefined) return row;
    incomplete = true;
    return { ...row, value: '' };
  };
  request = {
    ...request,
    pathVariables: request.pathVariables.map(dropLost),
    headers: request.headers.map(dropLost),
    body: protectBodyRows(request.body, dropLost),
  };
  return { request, incomplete };
}

export class MissingSecretError extends Error {
  constructor(name: string) {
    super(`The saved value of "${name}" is no longer available. Enter it again.`);
  }
}

/** Replaces references with their values, just before sending. */
export function resolveRequest(request: RequestDefinition, secrets: SecretStore): ResolvedRequest {
  const resolveRow = <T extends KeyValue>(row: T): T & { value: string } => {
    if (!isSecretRef(row.value)) return row as T & { value: string };
    const value = secrets.get(row.value.$secret);
    if (value === undefined && row.enabled) throw new MissingSecretError(row.key);
    return { ...row, value: value ?? '' };
  };
  return {
    ...request,
    query: request.query.map(resolveRow),
    pathVariables: request.pathVariables.map(resolveRow),
    headers: request.headers.map(resolveRow),
    body: protectBodyRows(request.body, resolveRow) as ResolvedRequest['body'],
  };
}

function protectBodyRows(body: RequestBody, change: <T extends KeyValue>(row: T) => T): RequestBody {
  if (body.mode === 'urlencoded') return { ...body, fields: body.fields.map(change) };
  if (body.mode === 'form-data') {
    return { ...body, parts: body.parts.map((part) => (part.type === 'text' ? change(part) : part)) };
  }
  return body;
}

/** The body without its content. Returns the same object when there is no content to hide. */
function blankBody(body: RequestBody): RequestBody {
  switch (body.mode) {
    case 'raw':
      return body.text === '' ? body : { ...body, text: '' };
    case 'graphql':
      return body.query === '' && body.variables === '' ? body : { ...body, query: '', variables: '' };
    case 'urlencoded':
      return body.fields.some((row) => row.value !== '')
        ? { ...body, fields: body.fields.map((row) => ({ ...row, value: '' })) }
        : body;
    case 'form-data':
      return body.parts.some((part) => part.type === 'text' && part.value !== '')
        ? {
            ...body,
            parts: body.parts.map((part) => (part.type === 'text' ? { ...part, value: '' } : part)),
          }
        : body;
    default:
      return body;
  }
}
