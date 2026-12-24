import { useRef } from 'react';
import { cn } from '@/lib/utils';

interface InlineNameProps {
  label: string;
  name: string;
  /** Not called when the name stays the same or was left empty. */
  onRename: (name: string) => void;
  onDone: () => void;
  className?: string;
}

/** For the dialog around it, which would otherwise close as well when Escape leaves the field. */
export function keepOpenWhileNaming(event: globalThis.KeyboardEvent): void {
  if (event.target instanceof HTMLElement && 'inlineName' in event.target.dataset) event.preventDefault();
}

/** Edits a name where it stands. Enter and leaving the field keep the change, Escape drops it. */
export function InlineName({ label, name, onRename, onDone, className }: InlineNameProps) {
  const isFinished = useRef(false);
  const finish = (next?: string) => {
    if (isFinished.current) return;
    isFinished.current = true;
    const trimmed = next?.trim();
    if (trimmed && trimmed !== name) onRename(trimmed);
    onDone();
  };
  return (
    <input
      data-inline-name
      aria-label={label}
      defaultValue={name}
      maxLength={200}
      spellCheck={false}
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onBlur={(event) => finish(event.currentTarget.value)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') finish(event.currentTarget.value);
        else if (event.key === 'Escape') finish();
      }}
      className={cn(
        'border-ring bg-card ring-ring/40 h-6 w-full min-w-0 flex-1 rounded-sm border px-1.5 text-xs ring-2 outline-none',
        className,
      )}
    />
  );
}
