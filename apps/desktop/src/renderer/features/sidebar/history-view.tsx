import { Search, Trash2 } from 'lucide-react';
import { useRef, type UIEvent } from 'react';
import { Confirm } from '@/components/confirm';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { run } from '@/lib/notify';
import { methodTone, statusTone } from '@/lib/tones';
import { cn } from '@/lib/utils';
import { useHistory } from '@/stores/history-store';
import { useTabs } from '@/stores/tabs-store';
import type { HistorySummary } from '../../../shared/ipc.ts';

export function HistoryView() {
  const { entries, search, setSearch, clear, loadMore } = useHistory();
  const onScroll = (event: UIEvent<HTMLElement>) => {
    const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
    if (scrollHeight - scrollTop - clientHeight < 300) run(loadMore());
  };
  return (
    <>
      <div className="flex items-center gap-1 px-3 pb-2">
        <div className="relative flex-1">
          <Search className="text-muted-foreground pointer-events-none absolute top-2 left-2.5 size-3.5" />
          <Input
            aria-label="Search history"
            placeholder="URL, method or status"
            value={search}
            onChange={(event) => run(setSearch(event.target.value))}
            className="bg-card h-7.5 pl-7.5 text-xs md:text-xs"
          />
        </div>
        {(entries.length > 0 || search !== '') && (
          <Confirm
            title="Clear the whole history?"
            description="This deletes every request and response in the history. Collections and open tabs stay as they are. It cannot be undone."
            action="Clear history"
            onConfirm={() => run(clear())}
            trigger={
              <Button variant="ghost" size="xs" className="text-muted-foreground">
                Clear
              </Button>
            }
          />
        )}
      </div>
      <nav aria-label="History" className="scroll-area min-h-0 flex-1 overflow-y-auto px-1.5 pb-3" onScroll={onScroll}>
        {entries.length === 0 ? (
          <p className="text-muted-foreground px-3 py-6 text-center text-xs text-balance">
            {search ? 'Nothing in the history matches.' : 'Requests you send appear here.'}
          </p>
        ) : (
          groupByDay(entries).map(([day, group]) => (
            <section key={day}>
              <h3 className="text-muted-foreground px-2 pt-2.5 pb-1 text-[11px]">{day}</h3>
              <ul>
                {group.map((entry) => (
                  <HistoryRow key={entry.id} entry={entry} />
                ))}
              </ul>
            </section>
          ))
        )}
      </nav>
    </>
  );
}

function HistoryRow({ entry }: { entry: HistorySummary }) {
  const openFromHistory = useTabs((state) => state.openFromHistory);
  const remove = useHistory((state) => state.remove);
  const { host, path } = splitAddress(entry.url);
  const opening = useRef(false);
  const open = () => {
    // A double click should not open two tabs.
    if (opening.current) return;
    opening.current = true;
    run(openFromHistory(entry.id).finally(() => (opening.current = false)));
  };
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={open}
        className="hover:bg-accent focus-visible:ring-ring/60 flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2"
      >
        <span
          className={cn('w-11 shrink-0 truncate pt-px font-mono text-[10.5px] font-semibold', methodTone(entry.method))}
        >
          {entry.method}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs">{path}</span>
          <span className="text-muted-foreground block truncate text-[11px]">
            {host || 'No address'} · {timeFormat.format(entry.sentAt)}
          </span>
        </span>
        <span
          className={cn(
            'pt-px font-mono text-[11px] tabular-nums group-hover:opacity-0',
            !entry.status && entry.problem === 'cancelled' ? 'text-muted-foreground' : statusTone(entry.status),
          )}
        >
          {entry.status ?? entry.problem}
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`Delete ${entry.method} ${entry.url} from history`}
        onClick={() => run(remove(entry.id))}
        className="hover:text-destructive absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      >
        <Trash2 />
      </Button>
    </li>
  );
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

function groupByDay(entries: HistorySummary[]): [string, HistorySummary[]][] {
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86_400_000).toDateString();
  const groups = new Map<string, HistorySummary[]>();
  for (const entry of entries) {
    const date = new Date(entry.sentAt);
    const key = date.toDateString();
    const label = key === today ? 'Today' : key === yesterday ? 'Yesterday' : dayFormat.format(date);
    const group = groups.get(label);
    if (group) group.push(entry);
    else groups.set(label, [entry]);
  }
  return [...groups];
}

function splitAddress(url: string): { host: string; path: string } {
  const [, host = '', path = ''] = /^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/?#]*)(.*)$/i.exec(url) ?? [];
  return { host: host.slice(host.lastIndexOf('@') + 1), path: path || '/' };
}
