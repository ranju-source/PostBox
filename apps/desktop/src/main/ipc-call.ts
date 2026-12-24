import type { z } from 'zod';
import type { IpcReply } from '../shared/ipc.ts';
import { logError } from './log.ts';

/** Checks the sender, then the message, then the answer. Nothing runs unless the first two pass. */
export async function handleCall(
  channel: string,
  schemas: { input: z.ZodType; output: z.ZodType },
  handler: (input: unknown) => unknown,
  input: unknown,
  trusted: boolean,
): Promise<IpcReply> {
  if (!trusted) {
    logError(`Refused a call to ${channel}`, 'the sender is not the app window');
    return { ok: false, message: 'Not allowed.' };
  }
  const parsed = schemas.input.safeParse(input);
  if (!parsed.success) {
    // Only the position of the problem is logged, because the input can contain secrets.
    const where = parsed.error.issues.map((issue) => `${issue.path.join('.')} ${issue.code}`);
    logError(`Refused an invalid message to ${channel}`, where.join(', '));
    return { ok: false, message: 'Postbox could not read this request. Restart the app and try again.' };
  }
  try {
    return { ok: true, value: schemas.output.parse(await handler(parsed.data)) };
  } catch (error) {
    logError(`${channel} failed`, error);
    return { ok: false, message: error instanceof Error ? error.message : 'Something went wrong.' };
  }
}
