import { formatDuration } from '@postbox/core';
import { ChevronRight, Copy, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { run } from '@/lib/notify';
import { methodTone, statusTone } from '@/lib/tones';
import { cn } from '@/lib/utils';
import { useApp } from '@/stores/app-store';
import { useConsole } from '@/stores/console-store';
import type { ConsoleEntry } from '../../../shared/ipc.ts';

export function ConsoleDrawer() {
  const { entries, clear } = useConsole();
  const updateSettings = useApp((state) => state.updateSettings);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [entries.length]);

  return (
    <section
      aria-label="Console"
      className="bg-card flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border"
    >
      <div className="flex h-8 shrink-0 items-center gap-1 border-b pr-1 pl-3">
        <h2 className="text-xs font-medium">Console</h2>
        <span className="text-muted-foreground px-2 text-[11px]">Secrets are hidden here</span>
        <span className="flex-1" />
        {entries.length > 0 && (
          <Button variant="ghost" size="xs" onClick={clear}>
            <Trash2 /> Clear
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Close console"
          onClick={() => updateSettings({ consoleOpen: false })}
        >
          <X />
        </Button>
      </div>
      <div className="scroll-area min-h-0 flex-1 overflow-y-auto">
        {entries.length === 0 ? (
          <p className="text-muted-foreground p-6 text-center text-xs">
            Each request you send is listed here with exactly what was sent and received.
          </p>
        ) : (
          entries.map((entry) => <EntryRow key={entry.id} entry={entry} />)
        )}
        <div ref={end} />
      </div>
    </section>
  );
}

function EntryRow({ entry }: { entry: ConsoleEntry }) {
  const [isOpen, setIsOpen] = useState(false);
  const text = entry.exchanges
    .map(({ request, response }) => [request, response].filter(Boolean).join('\n\n'))
    .join('\n\n');
  return (
    <div className="border-b font-mono text-xs">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className="hover:bg-accent/60 focus-visible:ring-ring/60 flex w-full items-center gap-2.5 px-2.5 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset"
      >
        <ChevronRight
          className={cn('text-muted-foreground size-3.5 shrink-0 transition-transform', isOpen && 'rotate-90')}
        />
        <span className="text-muted-foreground tabular-nums">
          {new Date(entry.sentAt).toLocaleTimeString(undefined, { hour12: false })}
        </span>
        <span className={cn('font-semibold', methodTone(entry.method))}>{entry.method}</span>
        <span className="min-w-0 flex-1 truncate">{entry.url}</span>
        {entry.error && <span className="text-destructive truncate font-sans">{entry.error.message}</span>}
        {entry.status !== undefined && (
          <span className={cn('font-semibold', statusTone(entry.status))}>{entry.status}</span>
        )}
        <span className="text-muted-foreground tabular-nums">{formatDuration(entry.durationMs)}</span>
      </button>
      {isOpen && (
        <div className="bg-muted/40 relative space-y-3 px-9 py-2.5">
          {entry.exchanges.length === 0 ? (
            <p className="text-muted-foreground font-sans">Nothing was sent.</p>
          ) : (
            <Button
              variant="outline"
              size="xs"
              className="absolute top-2 right-2 font-sans"
              onClick={() => run(navigator.clipboard.writeText(text).then(() => toast.success('Copied')))}
            >
              <Copy /> Copy
            </Button>
          )}
          {entry.exchanges.map(({ request, response }, index) => (
            <div key={index} className="space-y-3">
              <RawBlock title={index === 0 ? 'Request' : 'Request after redirect'} text={request} />
              {response !== undefined && <RawBlock title="Response" text={response} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RawBlock({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <h3 className="text-muted-foreground pb-1 font-sans text-[11px]">{title}</h3>
      <pre className="font-mono text-[11.5px] leading-relaxed break-all whitespace-pre-wrap">{text}</pre>
    </div>
  );
}
