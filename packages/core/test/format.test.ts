import { describe, expect, it } from 'vitest';
import {
  automaticHeaders,
  createKeyValue,
  createRequest,
  formatBytes,
  formatDuration,
  formatJson,
  formatJsonTemplate,
  formatXml,
  headerProblem,
  looksLikeText,
  methodProblem,
  parseContentType,
  requestDefinitionSchema,
} from '../src/index.ts';

describe('formatJson', () => {
  it('matches JSON.stringify for ordinary documents', () => {
    const value = { a: [1, { b: null }, []], 'c "q" {': 'x, y: [z]', d: {}, e: true };
    expect(formatJson(JSON.stringify(value))).toBe(JSON.stringify(value, null, 2));
    expect(formatJson(JSON.stringify(value, null, 7))).toBe(JSON.stringify(value, null, 2));
  });

  it('keeps large numbers, trailing zeros, escapes and duplicate keys', () => {
    expect(formatJson('{"id":12345678901234567890,"p":1.10,"p":"\\u00e9"}')).toBe(
      '{\n  "id": 12345678901234567890,\n  "p": 1.10,\n  "p": "\\u00e9"\n}',
    );
  });

  it('returns undefined for invalid JSON', () => {
    expect(formatJson('{oops}')).toBeUndefined();
  });
});

describe('formatXml', () => {
  it('indents elements and keeps text on one line', () => {
    expect(formatXml('<?xml version="1.0"?><a x="1>2"><b>text</b><c/><d></d><e><![CDATA[<raw>]]></e></a>')).toBe(
      [
        '<?xml version="1.0"?>',
        '<a x="1>2">',
        '  <b>text</b>',
        '  <c/>',
        '  <d></d>',
        '  <e><![CDATA[<raw>]]></e>',
        '</a>',
      ].join('\n'),
    );
  });
});

it('formats sizes and durations', () => {
  expect([0, 999, 1000, 15_300, 2_500_000].map(formatBytes)).toEqual(['0 B', '999 B', '1.00 KB', '15.3 KB', '2.50 MB']);
  expect([0.2, 45.4, 1234, 61_000].map(formatDuration)).toEqual(['<1 ms', '45 ms', '1.23 s', '1 min 1 s']);
});

it('reads content types', () => {
  expect(parseContentType('application/problem+json; charset="UTF-8"')).toEqual({
    mime: 'application/problem+json',
    charset: 'utf-8',
    kind: 'json',
  });
  expect(parseContentType('image/svg+xml').kind).toBe('image');
  expect(parseContentType(undefined).kind).toBe('binary');
  expect(looksLikeText(new TextEncoder().encode('héllo\n'))).toBe(true);
  expect(looksLikeText(new Uint8Array([80, 75, 0, 4]))).toBe(false);
});

describe('request checks', () => {
  it('explains headers that cannot be sent', () => {
    expect(headerProblem('Expect', '100-continue')).toMatch(/cannot send/);
    expect(headerProblem('Transfer-Encoding', 'chunked')).toMatch(/sets/);
    expect(headerProblem('Bad Name', 'x')).toMatch(/not a valid header name/);
    expect(headerProblem('X', 'a\r\nInjected: 1')).toMatch(/line break/);
    expect(headerProblem('Connection', 'close')).toBeUndefined();
    expect(headerProblem('X-Fine', 'yes')).toBeUndefined();
    expect(headerProblem('', '')).toBeUndefined();
  });

  it('accepts custom methods and refuses broken ones', () => {
    expect(methodProblem('PURGE')).toBeUndefined();
    expect(methodProblem('GET IT')).toBeDefined();
    expect(methodProblem('connect')).toBeDefined();
  });

  it('lets a typed header replace an automatic one', () => {
    const request = createRequest({
      headers: [createKeyValue('user-agent', 'mine')],
      body: { mode: 'raw', language: 'json', text: '{}' },
    });
    const names = automaticHeaders(request).map(([name]) => name);
    expect(names).toEqual(['Accept', 'Accept-Encoding', 'Content-Type']);
  });

  it('validates request definitions strictly', () => {
    expect(requestDefinitionSchema.safeParse(createRequest()).success).toBe(true);
    expect(requestDefinitionSchema.safeParse({ ...createRequest(), extra: 1 }).success).toBe(false);
  });
});

it('formats JSON around variables that are not filled in yet', () => {
  expect(formatJsonTemplate('{"id":{{id}},"list":[{{a}},1],"text":"{{b}} {\\"x\\""}')).toBe(
    '{\n  "id": {{id}},\n  "list": [\n    {{a}},\n    1\n  ],\n  "text": "{{b}} {\\"x\\""\n}',
  );
  expect(formatJsonTemplate('{"id":{{id}}')).toBeUndefined();
});
