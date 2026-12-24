import { useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import { Split } from '@/components/split';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ConsoleDrawer } from '@/features/console/console-drawer';
import { CookieManager } from '@/features/cookies/cookie-manager';
import { AddressBar } from '@/features/request/address-bar';
import { RequestPane } from '@/features/request/request-pane';
import { ResponsePane } from '@/features/response/response-pane';
import { SettingsDialog } from '@/features/settings/settings-dialog';
import { Sidebar } from '@/features/sidebar/sidebar';
import { StatusBar } from '@/features/status-bar';
import { TabStrip } from '@/features/tabs/tab-strip';
import { VaultGate } from '@/features/vault/vault-gate';
import { run } from '@/lib/notify';
import { useApp, useIsDark } from '@/stores/app-store';
import { useHistory } from '@/stores/history-store';
import { saveDrafts, useActiveTab, useTabs } from '@/stores/tabs-store';

export function App() {
  const vault = useApp((state) => state.vault);
  const isDark = useIsDark();

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  useEffect(() => {
    run(useApp.getState().start());
    // A file dropped outside a drop zone would otherwise open in the window.
    const ignoreDrop = (event: DragEvent) => event.preventDefault();
    window.addEventListener('dragover', ignoreDrop);
    window.addEventListener('drop', ignoreDrop);
    const stopFlush = window.postbox.onFlush(() => {
      run(saveDrafts().finally(() => window.postbox.app.flushed()));
    });
    return () => {
      window.removeEventListener('dragover', ignoreDrop);
      window.removeEventListener('drop', ignoreDrop);
      stopFlush();
    };
  }, []);

  const isOpen = vault === 'system' || vault === 'passphrase' || vault === 'session';
  return (
    <TooltipProvider delayDuration={350}>
      {isOpen ? <Workspace /> : vault && <VaultGate status={vault} />}
      <Toaster theme={isDark ? 'dark' : 'light'} position="bottom-right" offset={44} closeButton richColors />
    </TooltipProvider>
  );
}

function Workspace() {
  const settings = useApp((state) => state.settings);
  const [loaded, setLoaded] = useState(false);
  const tab = useActiveTab();

  useEffect(() => {
    run(
      useTabs
        .getState()
        .load()
        .then(() => setLoaded(true)),
    );
    run(useHistory.getState().refresh());
    return window.postbox.onMenu((command) => {
      const { open, close, activeId } = useTabs.getState();
      if (command === 'new-request') open();
      else if (command === 'close-request') {
        if (activeId) close(activeId);
      } else useApp.getState().openDialog(command);
    });
  }, []);

  if (!loaded) return null;
  const panes = tab && (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <AddressBar key={tab.id} tab={tab} />
      <Split
        key={settings.layout}
        direction={settings.layout === 'below' ? 'column' : 'row'}
        label="Resize request and response"
        initial={0.45}
        minFirst={settings.layout === 'below' ? 110 : 340}
        minSecond={settings.layout === 'below' ? 120 : 340}
        first={<RequestPane key={tab.id} tab={tab} />}
        second={<ResponsePane key={tab.id} tab={tab} />}
      />
    </div>
  );
  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-0 flex-1">
        {settings.sidebarOpen && <Sidebar />}
        <main className="flex min-w-0 flex-1 flex-col">
          <TabStrip />
          <div className="flex min-h-0 flex-1 flex-col px-3 pt-3 pb-2">
            {settings.consoleOpen ? (
              <Split
                direction="column"
                label="Resize console"
                initial={0.68}
                minFirst={300}
                minSecond={110}
                first={panes}
                second={<ConsoleDrawer />}
              />
            ) : (
              panes
            )}
          </div>
        </main>
      </div>
      <StatusBar />
      <CookieManager />
      <SettingsDialog />
    </div>
  );
}
