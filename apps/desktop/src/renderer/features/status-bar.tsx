import {
  Columns2,
  KeyRound,
  Moon,
  PanelLeft,
  Rows2,
  ShieldCheck,
  Sun,
  TerminalSquare,
  TriangleAlert,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Hint } from '@/components/hint';
import { cn } from '@/lib/utils';
import { useApp, useIsDark } from '@/stores/app-store';
import { useConsole } from '@/stores/console-store';

export function StatusBar() {
  const { settings, vault, updateSettings, openDialog } = useApp();
  const isDark = useIsDark();
  const count = useConsole((state) => state.entries.length);
  const below = settings.layout === 'below';

  return (
    <footer className="bg-sidebar flex h-8 shrink-0 items-center gap-0.5 border-t px-2">
      <BarButton
        label={settings.sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
        pressed={settings.sidebarOpen}
        onClick={() => updateSettings({ sidebarOpen: !settings.sidebarOpen })}
      >
        <PanelLeft />
      </BarButton>
      <BarButton
        label={settings.consoleOpen ? 'Hide console' : 'Show console'}
        pressed={settings.consoleOpen}
        onClick={() => updateSettings({ consoleOpen: !settings.consoleOpen })}
      >
        <TerminalSquare />
        <span>Console</span>
        {count > 0 && <span className="text-muted-foreground tabular-nums">{count}</span>}
      </BarButton>
      <span className="flex-1" />
      <BarButton label="How saved secrets are protected" onClick={() => openDialog('settings')}>
        {vault === 'session' ? (
          <TriangleAlert className="text-tone-amber" />
        ) : vault === 'passphrase' ? (
          <KeyRound />
        ) : (
          <ShieldCheck />
        )}
        <span>{vault === 'session' ? 'Secrets are not saved' : 'Secrets encrypted'}</span>
      </BarButton>
      <BarButton
        label={below ? 'Put the response beside the request' : 'Put the response below the request'}
        onClick={() => updateSettings({ layout: below ? 'beside' : 'below' })}
      >
        {below ? <Columns2 /> : <Rows2 />}
      </BarButton>
      <BarButton
        label={isDark ? 'Use the light theme' : 'Use the dark theme'}
        onClick={() => updateSettings({ theme: isDark ? 'light' : 'dark' })}
      >
        {isDark ? <Sun /> : <Moon />}
      </BarButton>
    </footer>
  );
}

function BarButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Hint text={label} side="top">
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        onClick={onClick}
        className={cn(
          'text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-ring/60 flex h-6 items-center gap-1.5 rounded-sm px-1.5 text-xs outline-none focus-visible:ring-2 [&_svg]:size-3.5',
          pressed && 'text-foreground',
        )}
      >
        {children}
      </button>
    </Hint>
  );
}
