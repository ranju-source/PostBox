import { z } from 'zod';
import { newId } from './ids.ts';
import {
  isSecretRef,
  secretValueSchema,
  type RequestBody,
  type RequestDefinition,
  type SecretValue,
} from './request.ts';
import { encodeQueryValue, MASK, splitUrl } from './url.ts';

/** From weakest to strongest. When a name exists in several scopes, the last of them wins. */
export const VARIABLE_SCOPES = ['global', 'collection', 'environment', 'data', 'local'] as const;
export type VariableScope = (typeof VARIABLE_SCOPES)[number];

export const variableSchema = z.strictObject({
  id: z.string().min(1).max(100),
  key: z.string().max(1000),
  enabled: z.boolean(),
  isSecret: z.boolean(),
  /** Null means that no value was entered, which is different from an empty text. */
  initial: secretValueSchema.nullable(),
  /** Used instead of `initial` when it is set. */
  current: secretValueSchema.nullable(),
});
export type Variable = z.infer<typeof variableSchema>;

const ownerId = z.string().min(1).max(100);
export const variableOwnerSchema = z.discriminatedUnion('scope', [
  z.strictObject({ scope: z.literal('global') }),
  z.strictObject({ scope: z.literal('collection'), id: ownerId }),
  z.strictObject({ scope: z.literal('environment'), id: ownerId }),
]);
export type VariableOwner = z.infer<typeof variableOwnerSchema>;

export function createVariable(key = ''): Variable {
  return { id: newId(), key, enabled: true, isSecret: false, initial: null, current: null };
}

const NAME = /^[\p{L}\p{N}_.-]+$/u;

export function variableNameProblem(name: string): string | undefined {
  if (name === '') return 'This variable needs a name.';
  if (name.startsWith('$')) return 'Names that start with $ are reserved for generated values, such as {{$guid}}.';
  return NAME.test(name) ? undefined : 'Use only letters, digits, dots, hyphens and underscores in a name.';
}

/** The variables of one place, such as one environment. */
export interface VariableSource {
  scope: VariableScope;
  /** What the user calls this place, for example the name of the environment. */
  name: string;
  variables: readonly Pick<Variable, 'key' | 'enabled' | 'isSecret' | 'initial' | 'current'>[];
}

export interface VariableEntry {
  key: string;
  /** A reference stands for a saved secret that this side may not read. */
  value: SecretValue | null;
  isSecret: boolean;
  scope: VariableScope;
  source: string;
  /** Weaker places that also define this name, nearest first. */
  overrides: { scope: VariableScope; source: string }[];
}

export type VariableLookup = ReadonlyMap<string, VariableEntry>;

/** Picks one value for each name. In one place, the last enabled variable with the name counts. */
export function mergeVariables(sources: readonly VariableSource[]): VariableLookup {
  const rank = (source: VariableSource) => VARIABLE_SCOPES.indexOf(source.scope);
  const merged = new Map<string, VariableEntry>();
  for (const source of [...sources].sort((a, b) => rank(a) - rank(b))) {
    const weaker = new Map(merged);
    for (const { key, enabled, isSecret, initial, current } of source.variables) {
      if (!enabled || key === '') continue;
      const beaten = weaker.get(key);
      merged.set(key, {
        key,
        value: current ?? initial,
        isSecret,
        scope: source.scope,
        source: source.name,
        overrides: beaten ? [{ scope: beaten.scope, source: beaten.source }, ...beaten.overrides] : [],
      });
    }
  }
  return merged;
}

export interface DynamicVariable {
  name: string;
  description: string;
  generate: () => string;
}

const LETTERS_AND_DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const randomBelow = (limit: number) => globalThis.crypto.getRandomValues(new Uint32Array(1))[0]! % limit;

/** A new value for every place where one of these names is used. */
export const DYNAMIC_VARIABLES: readonly DynamicVariable[] = [
  { name: '$guid', description: 'A random UUID', generate: newId },
  { name: '$randomUUID', description: 'A random UUID', generate: newId },
  {
    name: '$timestamp',
    description: 'The current time in seconds since 1970',
    generate: () => String(Math.floor(Date.now() / 1000)),
  },
  {
    name: '$isoTimestamp',
    description: 'The current time as ISO 8601 text, in UTC',
    generate: () => new Date().toISOString(),
  },
  { name: '$randomInt', description: 'A whole number from 0 to 1000', generate: () => String(randomBelow(1001)) },
  { name: '$randomBoolean', description: 'true or false', generate: () => String(randomBelow(2) === 1) },
  {
    name: '$randomAlphaNumeric',
    description: 'One random letter or digit',
    generate: () => LETTERS_AND_DIGITS[randomBelow(LETTERS_AND_DIGITS.length)]!,
  },
];

const dynamicByName = new Map(DYNAMIC_VARIABLES.map((variable) => [variable.name, variable]));

export function dynamicVariable(name: string): DynamicVariable | undefined {
  return dynamicByName.get(name);
}

export interface VariableToken {
  name: string;
  start: number;
  end: number;
}

const TOKEN = /\{\{([^{}\r\n]+)\}\}/g;

/** Every `{{name}}` in a text, with its position. */
export function findVariables(text: string): VariableToken[] {
  if (!text.includes('{{')) return [];
  return [...text.matchAll(TOKEN)].flatMap((match) => {
    const name = match[1]!.trim();
    return name === '' ? [] : [{ name, start: match.index, end: match.index + match[0].length }];
  });
}

export interface VariableProblem {
  name: string;
  kind: 'missing' | 'no-value' | 'circular' | 'too-long';
}

export interface Expansion {
  text: string;
  problems: VariableProblem[];
  usesSecret: boolean;
}

export type Expander = (text: string, encode?: (value: string) => string) => Expansion;

/** Variables that repeat each other could otherwise grow without end. */
const MAX_VALUE_LENGTH = 2_000_000;

type Value = Expansion & { isDynamic: boolean };

/**
 * Fills in `{{names}}`, also inside the values of other variables. A name that has no
 * value stays in the text as it was typed, and is reported.
 */
export function createExpander(lookup: VariableLookup, options: { maskSecrets?: boolean } = {}): Expander {
  const known = new Map<string, Value | VariableProblem>();

  const valueOf = (name: string, path: readonly string[]): Value | VariableProblem => {
    const dynamic = dynamicVariable(name);
    if (dynamic) return { text: dynamic.generate(), problems: [], usesSecret: false, isDynamic: true };
    if (path.includes(name)) return { name, kind: 'circular' };
    const cached = known.get(name);
    if (cached) return cached;
    const entry = lookup.get(name);
    let value: Value | VariableProblem;
    if (!entry) value = { name, kind: 'missing' };
    else if (entry.value === null) value = { name, kind: 'no-value' };
    else if (isSecretRef(entry.value) || (entry.isSecret && options.maskSecrets)) {
      value = { text: MASK, problems: [], usesSecret: true, isDynamic: false };
    } else {
      const inner = expand(entry.value, [...path, name]);
      // Half of a circle is no use, so the name stays as it was typed.
      if (inner.problems.some((problem) => problem.kind === 'circular')) value = { name, kind: 'circular' };
      else if (inner.text.length > MAX_VALUE_LENGTH) value = { name, kind: 'too-long' };
      else value = { ...inner, usesSecret: inner.usesSecret || entry.isSecret };
    }
    if ('kind' in value || !value.isDynamic) known.set(name, value);
    return value;
  };

  const expand = (text: string, path: readonly string[], encode?: (value: string) => string): Value => {
    const result: Value = { text, problems: [], usesSecret: false, isDynamic: false };
    const tokens = findVariables(text);
    if (tokens.length === 0) return result;
    const report = (problem: VariableProblem) => {
      if (!result.problems.some((other) => other.name === problem.name)) result.problems.push(problem);
    };
    const parts: string[] = [];
    let length = 0;
    let at = 0;
    for (const { name, start, end } of tokens) {
      const value = valueOf(name, path);
      parts.push(text.slice(at, start));
      at = end;
      if ('kind' in value) {
        report(value);
        parts.push(text.slice(start, end));
        continue;
      }
      value.problems.forEach(report);
      result.usesSecret ||= value.usesSecret;
      result.isDynamic ||= value.isDynamic;
      parts.push(encode ? encode(value.text) : value.text);
      length += value.text.length;
      // The part that is too long is reported by the caller. More of it would only cost memory.
      if (path.length > 0 && length > MAX_VALUE_LENGTH) break;
    }
    parts.push(text.slice(at));
    result.text = parts.join('');
    return result;
  };

  return (text, encode) => {
    const { isDynamic: _isDynamic, ...expansion } = expand(text, [], encode);
    return expansion;
  };
}

export interface FilledRequest<Request> {
  request: Request;
  problems: VariableProblem[];
}

/**
 * Fills in the variables of everything that will be sent. A row whose value came from a
 * secret variable is marked as secret, so that it is masked like one that was typed.
 */
export function fillRequest<Request extends RequestDefinition>(
  request: Request,
  expander: Expander,
): FilledRequest<Request> {
  const problems: VariableProblem[] = [];
  const expand: Expander = (text, encode) => {
    const expansion = expander(text, encode);
    for (const problem of expansion.problems) {
      if (!problems.some((other) => other.name === problem.name)) problems.push(problem);
    }
    return expansion;
  };
  const fill = (text: string) => expand(text).text;
  type Row = { key: string; value: SecretValue; enabled: boolean; secret?: boolean | undefined };
  const fillRow = <T extends Row>(row: T): T => {
    if (!row.enabled) return row;
    const key = fill(row.key);
    if (isSecretRef(row.value)) return { ...row, key };
    const { text, usesSecret } = expand(row.value);
    return { ...row, key, value: text, ...(usesSecret ? { secret: true } : {}) };
  };
  const fillBody = (body: RequestBody): RequestBody => {
    switch (body.mode) {
      case 'raw':
        return { ...body, text: fill(body.text) };
      case 'graphql':
        return { ...body, query: fill(body.query), variables: fill(body.variables) };
      case 'urlencoded':
        return { ...body, fields: body.fields.map(fillRow) };
      case 'form-data':
        return {
          ...body,
          parts: body.parts.map((part) => {
            if (!part.enabled) return part;
            const type = part.contentType === undefined ? {} : { contentType: fill(part.contentType) };
            return part.type === 'text' ? { ...fillRow(part), ...type } : { ...part, key: fill(part.key), ...type };
          }),
        };
      case 'none':
      case 'binary':
        return body;
    }
  };
  const filled = {
    ...request,
    url: fillUrl(request.url, expand),
    query: request.query.map(fillRow),
    pathVariables: request.pathVariables.map(fillRow),
    headers: request.headers.map(fillRow),
    body: fillBody(request.body),
  };
  return { request: filled, problems };
}

/**
 * Inside a parameter's value, a variable arrives at the server exactly as it is, also when it
 * contains `&` or `%`. Anywhere else it may bring its own structure, such as a path or `a=1&b=2`.
 */
function fillUrl(url: string, expand: Expander): string {
  const { base, query, hash } = splitUrl(url);
  const plain = (text: string) => expand(text).text;
  if (query === undefined) return plain(url);
  const filled = query.split('&').map((segment) => {
    const equals = segment.indexOf('=');
    if (equals === -1) return plain(segment);
    return `${plain(segment.slice(0, equals))}=${expand(segment.slice(equals + 1), encodeQueryValue).text}`;
  });
  return `${plain(base)}?${filled.join('&')}${plain(hash)}`;
}
