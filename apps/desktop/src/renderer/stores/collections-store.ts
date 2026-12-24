import {
  createRequest,
  foldersAround,
  subtreeOf,
  type CollectionSummary,
  type ItemSummary,
  type Place,
} from '@postbox/core';
import { create } from 'zustand';
import { useApp } from './app-store.ts';
import { useTabs } from './tabs-store.ts';
import { flushVariables, useVariables } from './variables-store.ts';

/** What the sidebar shows as one row. */
export type TreeNode = { kind: 'collection'; id: string; name: string } | ItemSummary;

export type CollectionsDialog =
  | { kind: 'delete' | 'move'; id: string }
  /** For a tab that is not in a collection yet. */
  | { kind: 'save'; tabId: string }
  | { kind: 'close'; tabId: string }
  | null;

interface CollectionsState {
  collections: CollectionSummary[];
  items: ItemSummary[];
  /** The row whose name is being edited in the sidebar. */
  renaming: string | null;
  dialog: CollectionsDialog;
  refresh(): Promise<void>;
  createCollection(): Promise<void>;
  createFolder(place: Place): Promise<void>;
  createRequest(place: Place): Promise<void>;
  rename(node: TreeNode, name: string): Promise<void>;
  duplicate(node: TreeNode): Promise<void>;
  remove(node: TreeNode): Promise<void>;
  moveItem(id: string, place: Place, index: number): Promise<void>;
  moveCollection(id: string, index: number): Promise<void>;
  startRenaming(id: string | null): void;
  openDialog(dialog: CollectionsDialog): void;
}

export const useCollections = create<CollectionsState>()((set, get) => ({
  collections: [],
  items: [],
  renaming: null,
  dialog: null,

  refresh: async () => {
    set(await window.postbox.collections.list());
    useTabs.getState().forgetDeletedItems(new Set(get().items.map((item) => item.id)));
  },

  createCollection: async () => {
    useApp.getState().updateSettings({ sidebarOpen: true, sidebarView: 'collections' });
    const id = await window.postbox.collections.create('New collection');
    setExpanded([id], true);
    await get().refresh();
    set({ renaming: id });
  },

  createFolder: async (place) => {
    const id = await window.postbox.items.createFolder({ place, name: 'New folder' });
    reveal(place);
    await get().refresh();
    set({ renaming: id });
  },

  createRequest: async (place) => {
    const id = await window.postbox.items.createRequest({ place, name: 'New request', request: createRequest() });
    reveal(place);
    await get().refresh();
    set({ renaming: id });
    await useTabs.getState().openItem(id);
  },

  rename: async ({ kind, id }, name) => {
    await (kind === 'collection' ? window.postbox.collections : window.postbox.items).rename({ id, name });
    await get().refresh();
  },

  duplicate: async ({ kind, id }) => {
    // The copy is made from what is saved.
    await flushVariables();
    const copy = await (kind === 'collection' ? window.postbox.collections : window.postbox.items).duplicate(id);
    if (kind === 'collection') await useVariables.getState().load();
    if (kind !== 'request' && isExpanded(id)) setExpanded([copy], true);
    await get().refresh();
  },

  remove: async ({ kind, id }) => {
    await flushVariables();
    await (kind === 'collection' ? window.postbox.collections : window.postbox.items).remove(id);
    if (kind === 'collection') await useVariables.getState().load();
    await get().refresh();
    // Forgets which of the deleted folders were open.
    const { collections, items } = get();
    const known = new Set([...collections, ...items].map((node) => node.id));
    const { settings, updateSettings } = useApp.getState();
    updateSettings({ expandedIds: settings.expandedIds.filter((expanded) => known.has(expanded)) });
  },

  moveItem: async (id, place, index) => {
    await window.postbox.items.move({ id, place, index });
    reveal(place);
    await get().refresh();
  },

  moveCollection: async (id, index) => {
    await window.postbox.collections.move({ id, index });
    await get().refresh();
  },

  startRenaming: (renaming) => set({ renaming }),
  openDialog: (dialog) => set({ dialog }),
}));

export function findNode(state: Pick<CollectionsState, 'collections' | 'items'>, id: string): TreeNode | undefined {
  const collection = state.collections.find((candidate) => candidate.id === id);
  return collection ? { kind: 'collection', ...collection } : state.items.find((item) => item.id === id);
}

export function childrenOf(items: readonly ItemSummary[], { collectionId, parentId }: Place): ItemSummary[] {
  return items.filter((item) => item.collectionId === collectionId && item.parentId === parentId);
}

/** The place for something new inside a collection or folder. */
export function placeIn(node: TreeNode): Place {
  return node.kind === 'collection'
    ? { collectionId: node.id, parentId: null }
    : { collectionId: node.collectionId, parentId: node.id };
}

/** What a deletion takes with it. */
export function contentsOf(items: readonly ItemSummary[], node: TreeNode): ItemSummary[] {
  if (node.kind === 'collection') return items.filter((item) => item.collectionId === node.id);
  const inside = subtreeOf(items, node.id);
  return items.filter((item) => item.id !== node.id && inside.has(item.id));
}

export function isExpanded(id: string): boolean {
  return useApp.getState().settings.expandedIds.includes(id);
}

export function setExpanded(ids: readonly string[], expanded: boolean): void {
  const { settings, updateSettings } = useApp.getState();
  const others = settings.expandedIds.filter((id) => !ids.includes(id));
  if (expanded && others.length + ids.length === settings.expandedIds.length) return;
  updateSettings({ expandedIds: expanded ? [...others, ...ids] : others });
}

/** Opens everything around a place, so that what was put there can be seen. */
export function reveal({ collectionId, parentId }: Place): void {
  const { items } = useCollections.getState();
  const folders = parentId === null ? [] : [...foldersAround(items, parentId).map((folder) => folder.id), parentId];
  setExpanded([collectionId, ...folders], true);
}
