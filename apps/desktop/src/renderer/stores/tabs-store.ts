import {
  createRequest,
  newId,
  syncPathVariables,
  syncQueryFromUrl,
  syncUrlFromQuery,
  type BodyMode,
  type KeyValue,
  type RequestBody,
  type RequestDefinition,
} from '@postbox/core';
import { create } from 'zustand';
import type { ResponseView, SavedTab } from '../../shared/ipc.ts';
import { notifyError, run } from '@/lib/notify';
import { useConsole } from './console-store.ts';
import { useHistory } from './history-store.ts';

export type RequestSection = 'params' | 'headers' | 'body' | 'settings';

export interface Tab {
  id: string;
  request: RequestDefinition;
  incomplete: boolean;
  section: RequestSection;
  /** What was typed for other body types, so that switching back does not lose it. */
  otherBodies: Partial<Record<BodyMode, RequestBody>>;
  sending: { id: string; startedAt: number } | undefined;
  response: ResponseView | undefined;
}

interface TabsState {
  tabs: Tab[];
  activeId: string | null;
  load(): Promise<void>;
  open(request?: RequestDefinition): void;
  openFromHistory(historyId: string): Promise<void>;
  close(id: string): void;
  activate(id: string): void;
  move(id: string, toIndex: number): void;
  showSection(id: string, section: RequestSection): void;
  edit(id: string, changes: Partial<RequestDefinition>): void;
  setUrl(id: string, url: string): void;
  setQuery(id: string, query: KeyValue[]): void;
  setBodyMode(id: string, mode: BodyMode): void;
  send(id: string): Promise<void>;
  cancel(id: string): void;
}

const SAVE_DELAY_MS = 250;
const unsaved = new Set<string>();
let saveTimer: number | undefined;

function toTab(saved: SavedTab, response?: ResponseView): Tab {
  return {
    id: saved.id,
    request: saved.request,
    incomplete: saved.incomplete,
    section: saved.request.body.mode === 'none' ? 'params' : 'body',
    otherBodies: {},
    sending: undefined,
    response,
  };
}

export const useTabs = create<TabsState>()((set, get) => {
  const patch = (id: string, change: (tab: Tab) => Partial<Tab>) =>
    set((state) => ({
      tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, ...change(tab) } : tab)),
    }));
  const patchRequest = (id: string, change: (request: RequestDefinition) => Partial<RequestDefinition>) => {
    patch(id, (tab) => ({ request: { ...tab.request, ...change(tab.request) }, incomplete: false }));
    scheduleSave(id);
  };
  const arrange = () => {
    const { tabs, activeId } = get();
    run(window.postbox.tabs.arrange({ ids: tabs.map((tab) => tab.id), activeId }));
  };
  const add = (tab: Tab) => {
    set((state) => ({ tabs: [...state.tabs, tab], activeId: tab.id }));
  };

  return {
    tabs: [],
    activeId: null,

    load: async () => {
      const saved = await window.postbox.tabs.list();
      const tabs = saved.map((tab) => toTab(tab));
      set({ tabs, activeId: saved.find((tab) => tab.isActive)?.id ?? tabs[0]?.id ?? null });
      if (tabs.length === 0) get().open();
    },

    open: (request = createRequest()) => {
      const tab = toTab({ id: newId(), request, isActive: true, incomplete: false });
      add(tab);
      run(window.postbox.tabs.save({ id: tab.id, request }).then(arrange));
    },

    openFromHistory: async (historyId) => {
      const { tab, response } = await window.postbox.history.open(historyId);
      add(toTab(tab, response));
      arrange();
    },

    close: (id) => {
      const { tabs, activeId } = get();
      const index = tabs.findIndex((tab) => tab.id === id);
      const tab = tabs[index];
      if (!tab) return;
      if (tab.sending) run(window.postbox.requests.cancel(tab.sending.id));
      if (tab.response) run(window.postbox.responses.release(tab.response.id));
      unsaved.delete(id);
      const rest = tabs.filter((other) => other.id !== id);
      const next = activeId === id ? (rest[Math.min(index, rest.length - 1)]?.id ?? null) : activeId;
      set({ tabs: rest, activeId: next });
      run(window.postbox.tabs.remove(id));
      if (rest.length === 0) get().open();
      else arrange();
    },

    activate: (id) => {
      if (get().activeId === id) return;
      set({ activeId: id });
      arrange();
    },

    move: (id, toIndex) => {
      const { tabs } = get();
      const from = tabs.findIndex((tab) => tab.id === id);
      if (from === -1 || from === toIndex) return;
      const next = [...tabs];
      next.splice(toIndex, 0, ...next.splice(from, 1));
      set({ tabs: next });
      arrange();
    },

    showSection: (id, section) => patch(id, () => ({ section })),
    edit: (id, changes) => patchRequest(id, () => changes),

    setUrl: (id, url) =>
      patchRequest(id, (request) => ({
        url,
        query: syncQueryFromUrl(url, request.query),
        pathVariables: syncPathVariables(url, request.pathVariables),
      })),

    setQuery: (id, query) =>
      patchRequest(id, (request) => ({ query, url: syncUrlFromQuery(request.url, query) })),

    setBodyMode: (id, mode) => {
      const tab = get().tabs.find((candidate) => candidate.id === id);
      if (!tab || tab.request.body.mode === mode) return;
      const { body } = tab.request;
      patch(id, () => ({ otherBodies: { ...tab.otherBodies, [body.mode]: body } }));
      patchRequest(id, () => ({ body: tab.otherBodies[mode] ?? emptyBody(mode) }));
    },

    send: async (id) => {
      const tab = get().tabs.find((candidate) => candidate.id === id);
      if (!tab || tab.sending) return;
      const sendId = newId();
      patch(id, () => ({ sending: { id: sendId, startedAt: Date.now() } }));
      try {
        const { response, console } = await window.postbox.requests.send({
          sendId,
          request: tab.request,
        });
        useConsole.getState().add(console);
        run(useHistory.getState().refresh());
        const current = get().tabs.find((candidate) => candidate.id === id);
        if (!current) {
          await window.postbox.responses.release(response.id);
          return;
        }
        if (current.response) run(window.postbox.responses.release(current.response.id));
        patch(id, () => ({ response }));
      } catch (error) {
        notifyError(error);
      } finally {
        patch(id, () => ({ sending: undefined }));
      }
    },

    cancel: (id) => {
      const sending = get().tabs.find((tab) => tab.id === id)?.sending;
      if (sending) run(window.postbox.requests.cancel(sending.id));
    },
  };
});

function emptyBody(mode: BodyMode): RequestBody {
  switch (mode) {
    case 'none':
      return { mode };
    case 'form-data':
      return { mode, parts: [] };
    case 'urlencoded':
      return { mode, fields: [] };
    case 'raw':
      return { mode, language: 'json', text: '' };
    case 'binary':
      return { mode, file: null };
    case 'graphql':
      return { mode, query: '', variables: '' };
  }
}

function scheduleSave(id: string): void {
  unsaved.add(id);
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => run(saveDrafts()), SAVE_DELAY_MS);
}

/** Writes pending edits now. Called before the app closes. */
export async function saveDrafts(): Promise<void> {
  window.clearTimeout(saveTimer);
  const ids = [...unsaved];
  unsaved.clear();
  const { tabs } = useTabs.getState();
  await Promise.all(
    ids.map((id) => {
      const tab = tabs.find((candidate) => candidate.id === id);
      return tab && window.postbox.tabs.save({ id, request: tab.request });
    }),
  );
}

/** After a passphrase was set, everything typed earlier can be saved in full. */
export async function saveAllDrafts(): Promise<void> {
  for (const tab of useTabs.getState().tabs) unsaved.add(tab.id);
  await saveDrafts();
}

export function useActiveTab(): Tab | undefined {
  return useTabs((state) => state.tabs.find((tab) => tab.id === state.activeId));
}
