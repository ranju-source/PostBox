import { Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { maskUrl } from '@postbox/core';
import { Hint } from '@/components/hint';
import { Button } from '@/components/ui/button';
import { methodTone } from '@/lib/tones';
import { cn } from '@/lib/utils';
import { useTabs, type Tab } from '@/stores/tabs-store';

export function TabStrip() {
  const { tabs, activeId, open } = useTabs();
  const [dragged, setDragged] = useState<string | null>(null);
  return (
    <div className="bg-sidebar flex h-12 shrink-0 items-end gap-1 border-b px-2">
      <div role="tablist" aria-label="Open requests" className="flex min-w-0 items-end gap-0.5 overflow-hidden">
        {tabs.map((tab, index) => (
          <TabItem
            key={tab.id}
            tab={tab}
            index={index}
            isActive={tab.id === activeId}
            dragged={dragged}
            onDrag={setDragged}
          />
        ))}
      </div>
      <Hint text="New request">
        <Button variant="ghost" size="icon-sm" aria-label="New tab" className="mb-1" onClick={() => open()}>
          <Plus />
        </Button>
      </Hint>
    </div>
  );
}

interface TabItemProps {
  tab: Tab;
  index: number;
  isActive: boolean;
  dragged: string | null;
  onDrag: (id: string | null) => void;
}

function TabItem({ tab, index, isActive, dragged, onDrag }: TabItemProps) {
  const { activate, close, move } = useTabs();
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isActive) element.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [isActive]);
  const title = tabTitle(tab);

  return (
    <div
      ref={element}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        onDrag(tab.id);
      }}
      onDragEnd={() => onDrag(null)}
      onDragOver={(event) => {
        if (dragged) event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        if (dragged) move(dragged, index);
        onDrag(null);
      }}
      onAuxClick={(event) => {
        if (event.button === 1) close(tab.id);
      }}
      className={cn(
        'group relative flex h-9.5 max-w-52 min-w-24 flex-1 basis-44 items-center rounded-t-md border border-b-0 border-transparent',
        isActive ? 'bg-background border-border' : 'hover:bg-accent/60',
        dragged === tab.id && 'opacity-50',
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={isActive}
        title={maskUrl(tab.request.url, tab.request.query)}
        onClick={() => activate(tab.id)}
        className="focus-visible:ring-ring/60 flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pl-3 text-left outline-none focus-visible:ring-2"
      >
        <span
          className={cn(
            'max-w-14 shrink-0 truncate font-mono text-[10.5px] font-semibold',
            methodTone(tab.request.method),
          )}
        >
          {tab.request.method}
        </span>
        <span className={cn('truncate text-xs', !isActive && 'text-muted-foreground')}>{title}</span>
        {tab.sending && <span className="bg-primary size-1.5 shrink-0 animate-pulse rounded-full" />}
      </button>
      <button
        type="button"
        aria-label={`Close ${title}`}
        onClick={() => close(tab.id)}
        className={cn(
          'text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring/60 mx-1.5 rounded-sm p-0.5 outline-none focus-visible:opacity-100 focus-visible:ring-2',
          isActive ? 'opacity-70' : 'opacity-0 group-hover:opacity-100',
        )}
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

function tabTitle({ request }: Tab): string {
  const address = request.url
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .split(/[?#]/)[0]!;
  if (address === '') return 'New request';
  const segments = address
    .slice(address.lastIndexOf('@') + 1)
    .split('/')
    .filter(Boolean);
  return segments.length > 1 ? segments.slice(1).join('/') : (segments[0] ?? 'New request');
}
