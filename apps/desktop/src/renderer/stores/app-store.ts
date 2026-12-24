import { DEFAULT_APP_SETTINGS, type AppSettings } from '@postbox/core';
import { create } from 'zustand';
import type { AppInfo, VaultStatus } from '../../shared/ipc.ts';
import { run } from '@/lib/notify';

export type OpenDialog = 'settings' | 'cookies' | 'variables' | null;

interface AppState {
  info: AppInfo | undefined;
  settings: AppSettings;
  vault: VaultStatus | undefined;
  dialog: OpenDialog;
  systemDark: boolean;
  start(): Promise<void>;
  setVault(status: VaultStatus): void;
  updateSettings(changes: Partial<AppSettings>): void;
  openDialog(dialog: OpenDialog): void;
}

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

export const useApp = create<AppState>()((set) => ({
  info: undefined,
  settings: DEFAULT_APP_SETTINGS,
  vault: undefined,
  dialog: null,
  systemDark: darkQuery.matches,
  start: async () => set(await window.postbox.app.start()),
  setVault: (vault) => set({ vault }),
  updateSettings: (changes) => {
    set((state) => ({ settings: { ...state.settings, ...changes } }));
    run(window.postbox.app.updateSettings(changes));
  },
  openDialog: (dialog) => set({ dialog }),
}));

darkQuery.addEventListener('change', (event) => useApp.setState({ systemDark: event.matches }));

export function useIsDark(): boolean {
  return useApp(({ settings, systemDark }) => (settings.theme === 'system' ? systemDark : settings.theme === 'dark'));
}
