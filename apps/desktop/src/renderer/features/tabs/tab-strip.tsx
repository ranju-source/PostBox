import { Pencil, Plus, Save, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { maskUrl } from '@postbox/core';
import { RightClickMenu } from '@/components/action-menu';
import { Hint } from '@/components/hint';
import { InlineName } from '@/components/inline-name';
import { Button } from '@/components/ui/button';
import { EnvironmentPicker } from '@/features/variables/environment-picker';
import { run } from '@/lib/notify';
import { requestTitle } from '@/lib/request-title';
import { methodTone } from '@/lib/tones';
import { cn } from '@/lib/utils';
import { useCollections } from '@/stores/collections-store';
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
      <EnvironmentPicker />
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
  const { activate, close, move, save } = useTabs();
  const item = useCollections((state) => state.items.find(({ id }) => id === tab.itemId));
  const rename = useCollections((state) => state.rename);
  const [isRenaming, setIsRenaming] = useState(false);
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isActive) element.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [isActive]);
  const title = item?.name ?? requestTitle(tab.request);
  // A request gets its name when it is put in a collection.
  const startRenaming = () => (item ? setIsRenaming(true) : run(save(tab.id)));

  return (
    <RightClickMenu
      actions={[
        { label: item ? 'Rename' : 'Name and save…', icon: Pencil, run: startRenaming },
        ...(item ? [{ label: 'Save', icon: Save, run: () => run(save(tab.id)) }] : []),
        { label: 'Close', icon: X, run: () => close(tab.id), startsGroup: true },
      ]}
    >
      <div
        ref={element}
        draggable={!isRenaming}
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
          'group relative flex h-9.5 w-48 min-w-24 shrink items-center rounded-t-md border border-b-0 border-transparent',
          isActive ? 'bg-background border-border' : 'hover:bg-accent/60',
          dragged === tab.id && 'opacity-50',
        )}
      >
        <button
          type="button"
          role="tab"
          aria-selected={isActive}
          title={maskUrl(tab.request.url, tab.request.query)}
          aria-label={`${tab.request.method} ${title}${tab.changed ? ', unsaved changes' : ''}`}
          onClick={() => activate(tab.id)}
          onDoubleClick={startRenaming}
          className={cn(
            'focus-visible:ring-ring/60 flex h-full min-w-0 items-center gap-2 rounded-md pl-3 text-left outline-none focus-visible:ring-2',
            !isRenaming && 'flex-1',
          )}
        >
          <span
            className={cn(
              'max-w-14 shrink-0 truncate font-mono text-[10.5px] font-semibold',
              methodTone(tab.request.method),
            )}
          >
            {tab.request.method}
          </span>
          {!isRenaming && <span className={cn('truncate text-xs', !isActive && 'text-muted-foreground')}>{title}</span>}
          {tab.sending && <span className="bg-primary size-1.5 shrink-0 animate-pulse rounded-full" />}
        </button>
        {isRenaming && item && (
          <InlineName
            label="Request name"
            name={item.name}
            onRename={(name) => run(rename(item, name))}
            onDone={() => setIsRenaming(false)}
            className="ml-2"
          />
        )}
        {tab.changed && !isRenaming && (
          <span className="bg-tone-amber ml-2 size-2 shrink-0 rounded-full" title="Unsaved changes" />
        )}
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
    </RightClickMenu>
  );
}
