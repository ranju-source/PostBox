import { create } from 'zustand';
import type { ConsoleEntry } from '../../shared/ipc.ts';

const MAX_ENTRIES = 200;

interface ConsoleState {
  entries: ConsoleEntry[];
  add(entry: ConsoleEntry): void;
  clear(): void;
}

export const useConsole = create<ConsoleState>()((set) => ({
  entries: [],
  add: (entry) => set((state) => ({ entries: [...state.entries, entry].slice(-MAX_ENTRIES) })),
  clear: () => set({ entries: [] }),
}));
