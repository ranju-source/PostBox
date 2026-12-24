import { toast } from 'sonner';

export function notifyError(error: unknown): void {
  toast.error(error instanceof Error ? error.message : 'Something went wrong.');
}

/** For actions started by a click: a failure becomes a message instead of being lost. */
export function run(action: Promise<unknown>): void {
  action.catch(notifyError);
}
