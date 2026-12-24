import { Cookie, Plus, Settings } from 'lucide-react';
import { Hint } from '@/components/hint';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useApp } from '@/stores/app-store';
import { useTabs } from '@/stores/tabs-store';
import { CollectionsView } from './collections-view.tsx';
import { HistoryView } from './history-view.tsx';

const VIEWS = [
  ['collections', 'Collections'],
  ['history', 'History'],
] as const;

export function Sidebar() {
  const { openDialog, updateSettings } = useApp();
  const view = useApp((state) => state.settings.sidebarView);
  const openTab = useTabs((state) => state.open);
  return (
    <aside className="bg-sidebar flex w-74 shrink-0 flex-col border-r">
      <div className="flex h-12 items-center gap-2 px-3">
        <Logo className="size-6" />
        <span className="text-[15px] font-semibold tracking-tight">Postbox</span>
        <span className="flex-1" />
        <Hint text="Cookies">
          <Button variant="ghost" size="icon-sm" aria-label="Cookies" onClick={() => openDialog('cookies')}>
            <Cookie />
          </Button>
        </Hint>
        <Hint text="Settings">
          <Button variant="ghost" size="icon-sm" aria-label="Settings" onClick={() => openDialog('settings')}>
            <Settings />
          </Button>
        </Hint>
      </div>
      <div className="px-3 pb-3">
        <Button className="w-full" size="sm" onClick={() => openTab()}>
          <Plus /> New request
        </Button>
      </div>
      <div role="radiogroup" aria-label="Sidebar" className="bg-muted mx-3 mb-2 flex rounded-md p-0.5">
        {VIEWS.map(([key, name]) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={view === key}
            onClick={() => updateSettings({ sidebarView: key })}
            className={cn(
              'focus-visible:ring-ring/60 flex-1 rounded-sm px-2.5 py-1 text-xs outline-none focus-visible:ring-2',
              view === key ? 'bg-card shadow-xs' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {name}
          </button>
        ))}
      </div>
      {view === 'collections' ? <CollectionsView /> : <HistoryView />}
    </aside>
  );
}
