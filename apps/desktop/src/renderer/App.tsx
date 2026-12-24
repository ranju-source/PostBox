import { useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import { Split } from '@/components/split';
import { TooltipProvider } from '@/components/ui/tooltip';
import { CollectionDialogs } from '@/features/collections/collection-dialogs';
import { ConsoleDrawer } from '@/features/console/console-drawer';
import { CookieManager } from '@/features/cookies/cookie-manager';
import { Breadcrumb } from '@/features/collections/breadcrumb';
import { AddressBar } from '@/features/request/address-bar';
import { RequestPane } from '@/features/request/request-pane';
import { ResponsePane } from '@/features/response/response-pane';
import { SettingsDialog } from '@/features/settings/settings-dialog';
import { Sidebar } from '@/features/sidebar/sidebar';
import { StatusBar } from '@/features/status-bar';
import { TabStrip } from '@/features/tabs/tab-strip';
import { VariablesWindow } from '@/features/variables/variables-window';
import { VaultGate } from '@/features/vault/vault-gate';
import { run } from '@/lib/notify';
import { VariableContext } from '@/lib/variables';
import { useApp, useIsDark } from '@/stores/app-store';
import { useCollections } from '@/stores/collections-store';
import { useHistory } from '@/stores/history-store';
import { saveDrafts, useActiveTab, useTabs } from '@/stores/tabs-store';
import { flushVariables, useActiveEnvironment, useVariableLookup, useVariables } from '@/stores/variables-store';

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
      run(Promise.all([saveDrafts(), flushVariables()]).finally(() => window.postbox.app.flushed()));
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
  const collectionId = useCollections((state) => state.items.find(({ id }) => id === tab?.itemId)?.collectionId);
  const variables = useVariableLookup(collectionId, useActiveEnvironment());

  useEffect(() => {
    run(
      useTabs
        .getState()
        .load()
        .then(() => Promise.all([useCollections.getState().refresh(), useVariables.getState().load()]))
        .then(() => setLoaded(true)),
    );
    run(useHistory.getState().refresh());
    return window.postbox.onMenu((command) => {
      const { open, close, save, activeId } = useTabs.getState();
      if (command === 'new-request') open();
      else if (command === 'new-collection') run(useCollections.getState().createCollection());
      else if (command === 'variables') useVariables.getState().manage();
      else if (command === 'close-request') {
        if (activeId) close(activeId);
      } else if (command === 'save-request') {
        if (activeId) run(save(activeId));
      } else useApp.getState().openDialog(command);
    });
  }, []);

  if (!loaded) return null;
  const panes = tab && (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <Breadcrumb tab={tab} />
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
          <VariableContext value={variables}>
            <div className="flex min-h-0 flex-1 flex-col px-3 pt-2 pb-2">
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
          </VariableContext>
        </main>
      </div>
      <StatusBar />
      <CollectionDialogs />
      <VariablesWindow />
      <CookieManager />
      <SettingsDialog />
    </div>
  );
}
