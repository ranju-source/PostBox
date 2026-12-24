import { create } from 'zustand';
import type { HistorySummary } from '../../shared/ipc.ts';

const PAGE_SIZE = 100;

interface HistoryState {
  entries: HistorySummary[];
  search: string;
  hasMore: boolean;
  setSearch(search: string): Promise<void>;
  refresh(): Promise<void>;
  loadMore(): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

export const useHistory = create<HistoryState>()((set, get) => {
  let latest = 0;
  const load = async (keep: HistorySummary[], limit: number) => {
    const ticket = ++latest;
    const before = keep.at(-1)?.id;
    const page = await window.postbox.history.list({
      search: get().search,
      limit,
      ...(before === undefined ? {} : { before }),
    });
    // A newer search has started in the meantime.
    if (ticket !== latest) return;
    set({ entries: [...keep, ...page], hasMore: page.length === limit });
  };
  return {
    entries: [],
    search: '',
    hasMore: false,
    setSearch: async (search) => {
      set({ search });
      await load([], PAGE_SIZE);
    },
    refresh: () => load([], Math.min(500, Math.max(PAGE_SIZE, get().entries.length))),
    loadMore: async () => {
      if (get().hasMore) await load(get().entries, PAGE_SIZE);
    },
    remove: async (id) => {
      await window.postbox.history.remove(id);
      set((state) => ({ entries: state.entries.filter((entry) => entry.id !== id) }));
    },
    clear: async () => {
      await window.postbox.history.clear();
      set({ entries: [], hasMore: false });
    },
  };
});
