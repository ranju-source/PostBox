import { createRequest } from '@postbox/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { handleCall } from '../src/main/ipc-call.ts';
import { contract } from '../src/shared/ipc.ts';

let logged: string[];

beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((line: string) => void logged.push(line));
});
afterEach(() => vi.restoreAllMocks());

const send = contract.requests.send;
const valid = { sendId: 'a', itemId: null, environmentId: null, request: createRequest() };

describe('IPC validation', () => {
  it('runs a valid call from the app window', async () => {
    const handler = vi.fn(() => ({ changed: false }));
    const input = { id: 'tab-1', itemId: null, request: createRequest() };
    expect(await handleCall('tabs:save', contract.tabs.save, handler, input, true)).toEqual({
      ok: true,
      value: { changed: false },
    });
    expect(handler).toHaveBeenCalledWith(input);
  });

  it('refuses every sender but the app window', async () => {
    const handler = vi.fn();
    const reply = await handleCall('history:clear', contract.history.clear, handler, undefined, false);
    expect(reply).toEqual({ ok: false, message: 'Not allowed.' });
    expect(handler).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing field', { ...valid, itemId: undefined }],
    ['an unknown field', { ...valid, admin: true }],
    ['a wrong type', { ...valid, sendId: 7 }],
    ['an unknown body mode', { ...valid, request: { ...createRequest(), body: { mode: 'script' } } }],
    ['no message at all', undefined],
  ])('refuses %s', async (_case, input) => {
    const handler = vi.fn();
    expect(await handleCall('requests:send', send, handler, input, true)).toMatchObject({ ok: false });
    expect(handler).not.toHaveBeenCalled();
  });

  it('does not log what a refused message contained', async () => {
    await handleCall('requests:send', send, vi.fn(), { sendId: 'a', request: { url: 'tok-hidden-1' } }, true);
    expect(logged.join()).toContain('requests:send');
    expect(logged.join()).not.toContain('tok-hidden-1');
  });

  it('refuses an answer that does not match the contract', async () => {
    const reply = await handleCall('responses:hex', contract.responses.hex, () => ({ text: 5 }), 'id', true);
    expect(reply.ok).toBe(false);
  });

  it('masks addresses and credentials in what it logs about a failure', async () => {
    const fail = () => {
      throw new Error('GET https://me:pw12345@host/x?token=abc123 failed\nAuthorization: Bearer xyz987');
    };
    await handleCall('responses:release', contract.responses.release, fail, 'id', true);
    expect(logged.join()).toContain('responses:release failed');
    for (const secret of ['pw12345', 'abc123', 'xyz987']) expect(logged.join()).not.toContain(secret);
  });

  it('gives every channel a schema that refuses junk', () => {
    for (const [group, methods] of Object.entries(contract)) {
      for (const [method, { input }] of Object.entries<{ input: z.ZodType }>(methods)) {
        const junk = { junk: Symbol('junk') };
        expect(input.safeParse(junk).success, `${group}:${method}`).toBe(false);
      }
    }
  });
});
