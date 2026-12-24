import {
  mergeVariables,
  type Variable,
  type VariableLookup,
  type VariableOwner,
  type VariableSource,
} from '@postbox/core';
import { useMemo } from 'react';
import { create } from 'zustand';
import type { Environment } from '../../shared/ipc.ts';
import { run } from '@/lib/notify';
import { useApp } from './app-store.ts';
import { useCollections } from './collections-store.ts';

export const GLOBALS: VariableOwner = { scope: 'global' };

interface VariablesState {
  environments: Environment[];
  byOwner: Readonly<Record<string, Variable[]>>;
  /** What the variables window shows. */
  selected: VariableOwner;
  load(): Promise<void>;
  edit(owner: VariableOwner, variables: Variable[]): void;
  select(owner: VariableOwner): void;
  /** Opens the window at one place. */
  manage(owner?: VariableOwner): void;
  createEnvironment(name: string): Promise<string>;
  renameEnvironment(id: string, name: string): Promise<void>;
  duplicateEnvironment(id: string): Promise<string>;
  removeEnvironment(id: string): Promise<void>;
}

const SAVE_DELAY_MS = 250;
const unsaved = new Map<string, VariableOwner>();
let saveTimer: number | undefined;

export function ownerKey(owner: VariableOwner): string {
  return owner.scope === 'global' ? owner.scope : `${owner.scope}:${owner.id}`;
}

export const useVariables = create<VariablesState>()((set, get) => {
  const loadEnvironments = async () => set({ environments: await window.postbox.environments.list() });
  return {
    environments: [],
    byOwner: {},
    selected: GLOBALS,

    load: async () => {
      await flushVariables();
      const lists = await window.postbox.variables.list();
      set({ byOwner: Object.fromEntries(lists.map(({ owner, variables }) => [ownerKey(owner), variables])) });
      await loadEnvironments();
    },

    edit: (owner, variables) => {
      const key = ownerKey(owner);
      set((state) => ({ byOwner: { ...state.byOwner, [key]: variables } }));
      unsaved.set(key, owner);
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => run(flushVariables()), SAVE_DELAY_MS);
    },

    select: (selected) => set({ selected }),
    manage: (owner) => {
      if (owner) set({ selected: owner });
      useApp.getState().openDialog('variables');
    },

    createEnvironment: async (name) => {
      const id = await window.postbox.environments.create(name);
      await loadEnvironments();
      return id;
    },

    renameEnvironment: async (id, name) => {
      await window.postbox.environments.rename({ id, name });
      await loadEnvironments();
    },

    duplicateEnvironment: async (id) => {
      await flushVariables();
      const copy = await window.postbox.environments.duplicate(id);
      await get().load();
      return copy;
    },

    removeEnvironment: async (id) => {
      await flushVariables();
      await window.postbox.environments.remove(id);
      const { settings, updateSettings } = useApp.getState();
      if (settings.activeEnvironmentId === id) updateSettings({ activeEnvironmentId: null });
      set({ selected: GLOBALS });
      await get().load();
    },
  };
});

/** Writes pending edits now, so that the next request uses them. */
export async function flushVariables(): Promise<void> {
  window.clearTimeout(saveTimer);
  const owners = [...unsaved.values()];
  unsaved.clear();
  const { byOwner } = useVariables.getState();
  await Promise.all(
    owners.map((owner) => window.postbox.variables.save({ owner, variables: byOwner[ownerKey(owner)] ?? [] })),
  );
}

/** The selected environment, or null when none is selected or it was deleted. */
export function useActiveEnvironment(): Environment | null {
  const id = useApp((state) => state.settings.activeEnvironmentId);
  return useVariables((state) => state.environments.find((environment) => environment.id === id)) ?? null;
}

/** The variables that apply to a request in this collection, or to one that is in no collection. */
export function useVariableLookup(collectionId: string | undefined, environment: Environment | null): VariableLookup {
  const byOwner = useVariables((state) => state.byOwner);
  const collectionName = useCollections((state) => state.collections.find(({ id }) => id === collectionId)?.name);
  return useMemo(() => {
    const sources: VariableSource[] = [];
    const add = (owner: VariableOwner, name: string) =>
      sources.push({ scope: owner.scope, name, variables: byOwner[ownerKey(owner)] ?? [] });
    add(GLOBALS, 'Globals');
    if (collectionId !== undefined && collectionName !== undefined) {
      add({ scope: 'collection', id: collectionId }, collectionName);
    }
    if (environment) add({ scope: 'environment', id: environment.id }, environment.name);
    return mergeVariables(sources);
  }, [byOwner, collectionId, collectionName, environment]);
}
