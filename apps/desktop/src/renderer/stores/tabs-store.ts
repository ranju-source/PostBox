import {
  createRequest,
  newId,
  syncPathVariables,
  syncQueryFromUrl,
  syncUrlFromQuery,
  type BodyMode,
  type KeyValue,
  type Place,
  type RequestBody,
  type RequestDefinition,
} from '@postbox/core';
import { create } from 'zustand';
import type { ResponseView, SavedTab } from '../../shared/ipc.ts';
import { notifyError, run } from '@/lib/notify';
import { useApp } from './app-store.ts';
import { reveal, useCollections } from './collections-store.ts';
import { useConsole } from './console-store.ts';
import { useHistory } from './history-store.ts';
import { flushVariables } from './variables-store.ts';

export type RequestSection = 'params' | 'headers' | 'body' | 'settings';

export interface Tab {
  id: string;
  /** The saved request that this tab edits, if any. */
  itemId: string | null;
  request: RequestDefinition;
  incomplete: boolean;
  /** Whether it differs from its saved request. */
  changed: boolean;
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
  /** Shows the tab of a saved request, or opens one. */
  openItem(itemId: string): Promise<void>;
  /** Asks first when a saved request has changes that would be lost. */
  close(id: string): void;
  discard(id: string): void;
  /** Saves to the request in the collection, or asks where to put a new one. */
  save(id: string): Promise<void>;
  saveAs(id: string, place: Place, name: string): Promise<void>;
  /** Their tabs stay open, as requests that are not in a collection. */
  forgetDeletedItems(known: ReadonlySet<string>): void;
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
    itemId: saved.itemId,
    changed: saved.changed,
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
    patch(id, (tab) => ({
      request: { ...tab.request, ...change(tab.request) },
      incomplete: false,
      changed: tab.itemId !== null,
    }));
    scheduleSave(id);
  };
  const arrange = () => {
    const { tabs, activeId } = get();
    run(window.postbox.tabs.arrange({ ids: tabs.map((tab) => tab.id), activeId }));
  };
  const add = (tab: Tab) => {
    set((state) => ({ tabs: [...state.tabs, tab], activeId: tab.id }));
  };

  const opening = new Set<string>();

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
      const tab = toTab({
        id: newId(),
        itemId: null,
        request,
        isActive: true,
        incomplete: false,
        changed: false,
      });
      add(tab);
      run(window.postbox.tabs.save({ id: tab.id, itemId: null, request }).then(arrange));
    },

    openFromHistory: async (historyId) => {
      const { tab, response } = await window.postbox.history.open(historyId);
      add(toTab(tab, response));
      arrange();
    },

    openItem: async (itemId) => {
      const open = get().tabs.find((tab) => tab.itemId === itemId);
      if (open) return get().activate(open.id);
      // A double click should not open two tabs.
      if (opening.has(itemId)) return;
      opening.add(itemId);
      try {
        add(toTab(await window.postbox.items.open(itemId)));
        arrange();
      } finally {
        opening.delete(itemId);
      }
    },

    close: (id) => {
      const tab = get().tabs.find((candidate) => candidate.id === id);
      if (tab?.changed) useCollections.getState().openDialog({ kind: 'close', tabId: id });
      else get().discard(id);
    },

    save: async (id) => {
      const tab = get().tabs.find((candidate) => candidate.id === id);
      if (!tab) return;
      const { itemId, request } = tab;
      if (itemId === null) {
        useCollections.getState().openDialog({ kind: 'save', tabId: id });
        return;
      }
      await window.postbox.items.save({ id: itemId, request });
      patch(id, (current) => ({ changed: current.request !== request }));
      // Other tabs of the same request are compared with what is saved now.
      for (const other of get().tabs) if (other.itemId === itemId) unsaved.add(other.id);
      await saveDrafts();
      await useCollections.getState().refresh();
    },

    saveAs: async (id, place, name) => {
      const tab = get().tabs.find((candidate) => candidate.id === id);
      if (!tab) return;
      const itemId = await window.postbox.items.createRequest({ place, name, request: tab.request });
      reveal(place);
      await useCollections.getState().refresh();
      patch(id, () => ({ itemId, changed: false }));
      unsaved.add(id);
      await saveDrafts();
    },

    forgetDeletedItems: (known) =>
      set((state) => ({
        tabs: state.tabs.map((tab) =>
          tab.itemId === null || known.has(tab.itemId) ? tab : { ...tab, itemId: null, changed: false },
        ),
      })),

    discard: (id) => {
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

    setQuery: (id, query) => patchRequest(id, (request) => ({ query, url: syncUrlFromQuery(request.url, query) })),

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
        await flushVariables();
        const { response, console } = await window.postbox.requests.send({
          sendId,
          request: tab.request,
          itemId: tab.itemId,
          environmentId: useApp.getState().settings.activeEnvironmentId,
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
    tabs
      .filter(({ id }) => ids.includes(id))
      .map(async ({ id, itemId, request }) => {
        const { changed } = await window.postbox.tabs.save({ id, itemId, request });
        // An answer about an older version of the tab says nothing about this one.
        useTabs.setState((state) => ({
          tabs: state.tabs.map((tab) =>
            tab.id === id && tab.request === request && tab.itemId === itemId ? { ...tab, changed } : tab,
          ),
        }));
      }),
  );
}

export function useActiveTab(): Tab | undefined {
  return useTabs((state) => state.tabs.find((tab) => tab.id === state.activeId));
}
