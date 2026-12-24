import { describe, expect, it } from 'vitest';
import {
  createExpander,
  createKeyValue,
  createRequest,
  DYNAMIC_VARIABLES,
  fillRequest,
  findVariables,
  isSameRequest,
  MASK,
  mergeVariables,
  VARIABLE_SCOPES,
  variableNameProblem,
  type VariableScope,
  type VariableSource,
} from '../src/index.ts';

type Row = VariableSource['variables'][number];

const row = (key: string, initial: string | null, more: Partial<Row> = {}): Row => ({
  key,
  initial,
  current: null,
  enabled: true,
  isSecret: false,
  ...more,
});
const source = (scope: VariableScope, ...variables: Row[]): VariableSource => ({
  scope,
  name: `my ${scope}`,
  variables,
});
const lookup = (...variables: Row[]) => mergeVariables([source('global', ...variables)]);
const expand = (text: string, ...variables: Row[]) => createExpander(lookup(...variables))(text);

describe('scopes', () => {
  const pairs = VARIABLE_SCOPES.flatMap((weak, index) =>
    VARIABLE_SCOPES.slice(index + 1).map((strong) => [weak, strong] as const),
  );

  it.each(pairs)('%s gives way to %s', (weak, strong) => {
    const sources = [source(weak, row('host', 'weak')), source(strong, row('host', 'strong'))];
    for (const order of [sources, sources.toReversed()]) {
      expect(mergeVariables(order).get('host')).toMatchObject({
        value: 'strong',
        scope: strong,
        source: `my ${strong}`,
        overrides: [{ scope: weak, source: `my ${weak}` }],
      });
    }
  });

  it('lists everything that was overridden, nearest first', () => {
    const merged = mergeVariables(VARIABLE_SCOPES.map((scope) => source(scope, row('host', scope))));
    expect(merged.get('host')).toMatchObject({ value: 'local' });
    expect(merged.get('host')!.overrides.map((entry) => entry.scope)).toEqual([
      'data',
      'environment',
      'collection',
      'global',
    ]);
  });

  it('looks past a disabled variable to the next scope', () => {
    const merged = mergeVariables([
      source('global', row('host', 'global')),
      source('environment', row('host', 'environment', { enabled: false })),
    ]);
    expect(merged.get('host')).toMatchObject({ value: 'global', overrides: [] });
  });

  it('uses the last enabled variable of a repeated name', () => {
    const variables = [row('a', '1'), row('a', '2'), row('a', '3', { enabled: false })];
    expect(lookup(...variables).get('a')).toMatchObject({ value: '2', overrides: [] });
  });

  it('does not look in a weaker scope when a name has no value', () => {
    const merged = mergeVariables([source('global', row('a', 'x')), source('environment', row('a', null))]);
    expect(createExpander(merged)('{{a}}').problems).toEqual([{ name: 'a', kind: 'no-value' }]);
  });
});

describe('values', () => {
  it('prefers the current value, and tells an empty one from one that is not set', () => {
    expect(expand('[{{a}}]', row('a', 'initial', { current: 'current' })).text).toBe('[current]');
    expect(expand('[{{a}}]', row('a', 'initial', { current: '' }))).toMatchObject({ text: '[]', problems: [] });
    expect(expand('[{{a}}]', row('a', 'initial')).text).toBe('[initial]');
  });

  it('leaves an unknown name as it was typed, and reports it once', () => {
    expect(expand('{{ nope }}/{{nope}}/{{a}}', row('a', '1'))).toEqual({
      text: '{{ nope }}/{{nope}}/1',
      problems: [{ name: 'nope', kind: 'missing' }],
      usesSecret: false,
    });
  });

  it('fills in variables inside variables', () => {
    const variables = [row('url', 'https://{{host}}:{{port}}'), row('host', '{{sub}}.test'), row('sub', 'api')];
    expect(expand('{{url}}/x', ...variables)).toEqual({
      text: 'https://api.test:{{port}}/x',
      problems: [{ name: 'port', kind: 'missing' }],
      usesSecret: false,
    });
  });

  it.each([
    ['itself', [row('a', 'x{{a}}')]],
    ['a longer circle', [row('a', '{{b}}'), row('b', '{{c}}'), row('c', '{{a}}')]],
  ])('stops at a variable that uses %s', (_name, variables) => {
    expect(expand('<{{a}}>', ...variables)).toMatchObject({ text: '<{{a}}>', problems: [{ kind: 'circular' }] });
  });

  it('allows the same variable twice next to each other', () => {
    expect(expand('{{a}}', row('a', '{{b}}{{b}}'), row('b', '1'))).toMatchObject({ text: '11', problems: [] });
  });

  it('stops values that multiply each other', () => {
    const variables = Array.from({ length: 40 }, (_, i) => row(`v${i}`, `{{v${i + 1}}}`.repeat(10)));
    const result = expand('{{v0}}', ...variables, row('v40', '0123456789'));
    expect(result.problems.map((problem) => problem.kind)).toContain('too-long');
    expect(result.text.length).toBeLessThan(2_000_000);
  });

  it('says when a secret was used, also through another variable, and can mask it', () => {
    const variables = [row('token', 'hunter22', { isSecret: true }), row('auth', 'Bearer {{token}}')];
    expect(expand('{{auth}}', ...variables)).toMatchObject({ text: 'Bearer hunter22', usesSecret: true });
    const masked = createExpander(lookup(...variables), { maskSecrets: true });
    expect(masked('{{auth}}')).toMatchObject({ text: `Bearer ${MASK}`, usesSecret: true });
    const saved = row('token', null, { isSecret: true, initial: { $secret: 'id' } });
    expect(expand('{{token}}', saved)).toMatchObject({ text: MASK, usesSecret: true });
  });
});

describe('names', () => {
  it('finds names and ignores braces that are not a variable', () => {
    expect(findVariables('a{{ b }}{{}}{{c}')).toEqual([{ name: 'b', start: 1, end: 8 }]);
    expect(findVariables('{"a":{"b":{{n}}}}').map((token) => token.name)).toEqual(['n']);
    expect(findVariables('{{a\nb}}')).toEqual([]);
  });

  it('accepts usual names and explains the others', () => {
    for (const name of ['host', 'api.key', 'X-Token_2', 'naïve']) expect(variableNameProblem(name)).toBeUndefined();
    for (const name of ['', 'two words', 'a}b', '$guid']) expect(variableNameProblem(name), name).toBeTruthy();
  });
});

describe('dynamic variables', () => {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const patterns: Record<string, RegExp> = {
    $guid: uuid,
    $randomUUID: uuid,
    $timestamp: /^\d{10}$/,
    $isoTimestamp: /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/,
    $randomInt: /^(\d{1,3}|1000)$/,
    $randomBoolean: /^(true|false)$/,
    $randomAlphaNumeric: /^[A-Za-z0-9]$/,
  };

  it('generates every listed value in its format', () => {
    expect(DYNAMIC_VARIABLES.map((variable) => variable.name).sort()).toEqual(Object.keys(patterns).sort());
    for (const { name } of DYNAMIC_VARIABLES) expect(expand(`{{${name}}}`).text, name).toMatch(patterns[name]!);
  });

  it('generates a new value at every place, also through another variable', () => {
    const [a, b, c, d] = expand('{{$guid}} {{$guid}} {{id}} {{id}}', row('id', '{{$guid}}')).text.split(' ');
    expect(new Set([a, b, c, d]).size).toBe(4);
  });

  it('cannot be replaced by a variable with the same name', () => {
    expect(expand('{{$randomInt}}', row('$randomInt', 'mine')).text).not.toBe('mine');
  });
});

describe('filling in a request', () => {
  const variables = [
    row('host', 'https://x.test'),
    row('odd', 'a&b=100% #é'),
    row('name', 'X-Name'),
    row('n', '5'),
    row('token', 'hunter22', { isSecret: true }),
  ];
  const fill = (request: Parameters<typeof fillRequest>[0]) =>
    fillRequest(request, createExpander(lookup(...variables)));

  it('reaches every field', () => {
    const { request, problems } = fill(
      createRequest({
        url: '{{host}}/:id/{{n}}?q={{odd}}&{{n}}#{{n}}',
        pathVariables: [createKeyValue('id', '{{n}}')],
        headers: [createKeyValue('{{name}}', '{{n}}{{missing}}'), { ...createKeyValue('{{off}}', ''), enabled: false }],
        body: {
          mode: 'form-data',
          parts: [
            { ...createKeyValue('{{name}}', '{{n}}'), type: 'text', contentType: 'text/{{n}}' },
            { id: 'f', type: 'file', key: '{{name}}', files: [], enabled: true },
          ],
        },
      }),
    );
    expect(request.url).toBe('https://x.test/:id/5?q=a%26b=100%25%20%23é&5#5');
    expect(request.pathVariables[0]).toMatchObject({ key: 'id', value: '5' });
    expect(request.headers).toMatchObject([{ key: 'X-Name', value: '5{{missing}}' }, { key: '{{off}}' }]);
    expect(request.body).toMatchObject({
      parts: [{ key: 'X-Name', value: '5', contentType: 'text/5' }, { key: 'X-Name' }],
    });
    expect(problems).toEqual([{ name: 'missing', kind: 'missing' }]);
  });

  it.each([
    [{ mode: 'raw', language: 'json', text: '{"n":{{n}}}' } as const, { text: '{"n":5}' }],
    [
      { mode: 'graphql', query: '{ a({{n}}) }', variables: '[{{n}}]' } as const,
      { query: '{ a(5) }', variables: '[5]' },
    ],
    [{ mode: 'urlencoded', fields: [createKeyValue('a', '{{odd}}')] } as const, { fields: [{ value: 'a&b=100% #é' }] }],
  ])('fills in a body of each kind', (body, expected) => {
    expect(fill(createRequest({ body: body as never })).request.body).toMatchObject(expected);
  });

  it('marks rows that used a secret variable', () => {
    const { request } = fill(
      createRequest({ headers: [createKeyValue('X-A', '{{token}}'), createKeyValue('X-B', '{{n}}')] }),
    );
    expect(request.headers.map((header) => header.secret)).toEqual([true, undefined]);
  });
});

it('compares requests by what would be saved', () => {
  const request = createRequest({ url: 'a', headers: [createKeyValue('a', '1')] });
  const copy = { ...request, headers: [{ ...request.headers[0]!, id: 'other', description: '' }] };
  expect(isSameRequest(request, copy)).toBe(true);
  expect(isSameRequest(request, { ...copy, headers: [createKeyValue('a', '2')] })).toBe(false);
  expect(isSameRequest(request, { ...request, headers: [] })).toBe(false);
  expect(isSameRequest(request, { ...request, body: { mode: 'raw', language: 'text', text: '' } })).toBe(false);
});
