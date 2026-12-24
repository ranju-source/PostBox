import type { VariableOwner } from '@postbox/core';
import { Braces, Check, CircleDot, Copy, Ellipsis, Globe, Library, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ButtonMenu, RightClickMenu, type MenuAction } from '@/components/action-menu';
import { ConfirmNow } from '@/components/confirm';
import { InlineName, keepOpenWhileNaming } from '@/components/inline-name';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { run } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { VariableContext } from '@/lib/variables';
import { useApp } from '@/stores/app-store';
import { useCollections } from '@/stores/collections-store';
import { useActiveTab } from '@/stores/tabs-store';
import { GLOBALS, ownerKey, useActiveEnvironment, useVariableLookup, useVariables } from '@/stores/variables-store';
import { VariableTable } from './variable-table.tsx';

export function VariablesWindow() {
  const { dialog, openDialog } = useApp();
  return (
    <Dialog open={dialog === 'variables'} onOpenChange={(open) => openDialog(open ? 'variables' : null)}>
      <DialogContent
        onEscapeKeyDown={keepOpenWhileNaming}
        className="flex h-[min(44rem,85vh)] gap-0 overflow-hidden p-0 sm:max-w-5xl"
      >
        <Places />
        <Variables />
      </DialogContent>
    </Dialog>
  );
}

/** What is selected, or the globals when it was deleted. */
function useSelected(): { owner: VariableOwner; name: string } {
  const { selected, environments } = useVariables();
  const collections = useCollections((state) => state.collections);
  if (selected.scope !== 'global') {
    const places = selected.scope === 'environment' ? environments : collections;
    const place = places.find(({ id }) => id === selected.id);
    if (place) return { owner: selected, name: place.name };
  }
  return { owner: GLOBALS, name: 'Globals' };
}

function Places() {
  const { environments, select, ...actions } = useVariables();
  const { collections, rename } = useCollections();
  const active = useActiveEnvironment();
  const updateSettings = useApp((state) => state.updateSettings);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const selected = ownerKey(useSelected().owner);

  const show = (id: string, isNew: boolean) => {
    select({ scope: 'environment', id });
    if (isNew) setRenaming(id);
  };
  const add = async () => {
    const id = await actions.createEnvironment('New environment');
    // The first one is most likely wanted right away.
    if (environments.length === 0) updateSettings({ activeEnvironmentId: id });
    show(id, true);
  };

  return (
    <nav aria-label="Variable scopes" className="bg-sidebar flex w-60 shrink-0 flex-col gap-3 border-r p-2.5">
      <DialogTitle className="px-2 pt-2 text-sm">Variables</DialogTitle>
      <PlaceRow
        icon={<Globe />}
        name="Globals"
        isSelected={selected === ownerKey(GLOBALS)}
        onSelect={() => select(GLOBALS)}
      />
      <section aria-label="Environments" className="flex min-h-0 flex-col">
        <div className="text-muted-foreground flex items-center justify-between pb-1 pl-2 text-[11px]">
          Environments
          <Button variant="ghost" size="xs" aria-label="New environment" onClick={() => run(add())}>
            <Plus /> New
          </Button>
        </div>
        <div className="scroll-area min-h-8 overflow-y-auto">
          {environments.length === 0 && (
            <p className="text-muted-foreground px-2 pb-1 text-xs">
              One set of values for each server, such as local and staging.
            </p>
          )}
          {environments.map((environment) => {
            const { id, name } = environment;
            const isActive = id === active?.id;
            return (
              <PlaceRow
                key={id}
                icon={isActive ? <CircleDot className="text-primary" /> : <Braces />}
                name={name}
                note={isActive ? 'In use' : undefined}
                isSelected={selected === ownerKey({ scope: 'environment', id })}
                onSelect={() => select({ scope: 'environment', id })}
                isRenaming={renaming === id}
                onRename={(next) => run(actions.renameEnvironment(id, next))}
                onRenamed={() => setRenaming(null)}
                actions={[
                  isActive
                    ? {
                        label: 'Stop using it',
                        icon: Check,
                        run: () => updateSettings({ activeEnvironmentId: null }),
                      }
                    : {
                        label: 'Use for requests',
                        icon: Check,
                        run: () => updateSettings({ activeEnvironmentId: id }),
                      },
                  { label: 'Rename', icon: Pencil, run: () => setRenaming(id), startsGroup: true },
                  {
                    label: 'Duplicate',
                    icon: Copy,
                    run: () => run(actions.duplicateEnvironment(id).then((copy) => show(copy, true))),
                  },
                  {
                    label: 'Delete…',
                    icon: Trash2,
                    run: () => setDeleting(environment),
                    destructive: true,
                    startsGroup: true,
                  },
                ]}
              />
            );
          })}
        </div>
      </section>
      {collections.length > 0 && (
        <section aria-label="Collections" className="flex min-h-0 flex-col">
          <h3 className="text-muted-foreground pb-1 pl-2 text-[11px]">Collections</h3>
          <div className="scroll-area min-h-8 overflow-y-auto">
            {collections.map(({ id, name }) => (
              <PlaceRow
                key={id}
                icon={<Library />}
                name={name}
                isSelected={selected === ownerKey({ scope: 'collection', id })}
                onSelect={() => select({ scope: 'collection', id })}
                isRenaming={renaming === id}
                onRename={(next) => run(rename({ kind: 'collection', id, name }, next))}
                onRenamed={() => setRenaming(null)}
                actions={[{ label: 'Rename', icon: Pencil, run: () => setRenaming(id) }]}
              />
            ))}
          </div>
        </section>
      )}
      {deleting && (
        <ConfirmNow
          title={`Delete “${deleting.name}”?`}
          description="This deletes the environment and its variables. It cannot be undone."
          action="Delete"
          onConfirm={() => run(actions.removeEnvironment(deleting.id))}
          onClose={() => setDeleting(null)}
        />
      )}
    </nav>
  );
}

interface PlaceRowProps {
  icon: ReactNode;
  name: string;
  note?: string | undefined;
  isSelected: boolean;
  onSelect: () => void;
  isRenaming?: boolean;
  onRename?: (name: string) => void;
  onRenamed?: () => void;
  actions?: MenuAction[];
}

function PlaceRow({ icon, name, note, isSelected, onSelect, isRenaming, onRename, onRenamed, actions }: PlaceRowProps) {
  const row = (
    <div
      className={cn(
        'group/place flex h-8 items-center gap-1 rounded-md pr-1',
        isSelected ? 'bg-accent' : 'hover:bg-accent/60',
      )}
    >
      {isRenaming && onRename && onRenamed ? (
        <InlineName label={`Name of ${name}`} name={name} onRename={onRename} onDone={onRenamed} className="ml-1" />
      ) : (
        <>
          <button
            type="button"
            aria-current={isSelected}
            onClick={onSelect}
            onDoubleClick={() => actions?.find(({ label }) => label === 'Rename')?.run()}
            className="focus-visible:ring-ring/60 [&_svg]:text-muted-foreground flex h-full min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-xs outline-none focus-visible:ring-2 [&_svg]:size-3.5 [&_svg]:shrink-0"
          >
            {icon}
            <span className="truncate">{name}</span>
            {note && <span className="text-primary ml-auto shrink-0 text-[11px]">{note}</span>}
          </button>
          {actions && (
            <ButtonMenu actions={actions}>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`More actions for ${name}`}
                className="text-muted-foreground"
              >
                <Ellipsis />
              </Button>
            </ButtonMenu>
          )}
        </>
      )}
    </div>
  );
  return actions ? <RightClickMenu actions={actions}>{row}</RightClickMenu> : row;
}

const EXPLANATIONS: Record<VariableOwner['scope'], string> = {
  global: 'For every request. Collections and environments can replace these values.',
  collection: 'For the requests in this collection. They replace globals, and the environment in use replaces them.',
  environment: 'For every request while this environment is in use. They replace globals and collection variables.',
};

function Variables() {
  const { owner, name } = useSelected();
  const { byOwner, edit, environments } = useVariables();
  const openItemId = useActiveTab()?.itemId;
  const openCollectionId = useCollections((state) => state.items.find(({ id }) => id === openItemId)?.collectionId);
  const active = useActiveEnvironment();
  const lookup = useVariableLookup(
    owner.scope === 'collection' ? owner.id : openCollectionId,
    owner.scope === 'environment' ? (environments.find(({ id }) => id === owner.id) ?? null) : active,
  );
  const key = ownerKey(owner);
  return (
    <section aria-label={`Variables of ${name}`} className="flex min-w-0 flex-1 flex-col">
      <header className="space-y-1 px-5 pt-4 pr-12 pb-3">
        <h3 className="truncate text-sm font-semibold">{name}</h3>
        <DialogDescription className="text-xs">
          {EXPLANATIONS[owner.scope]} Write <code className="font-mono">{'{{name}}'}</code> in any field to use one.
        </DialogDescription>
      </header>
      <VariableContext value={lookup}>
        <VariableTable key={key} variables={byOwner[key] ?? []} onChange={(variables) => edit(owner, variables)} />
      </VariableContext>
      <footer className="text-muted-foreground border-t px-5 py-2.5 text-[11px]">
        The current value is used when there is one, and the initial value otherwise.
      </footer>
    </section>
  );
}
