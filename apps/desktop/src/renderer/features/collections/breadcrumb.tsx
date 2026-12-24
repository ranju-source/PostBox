import { foldersAround } from '@postbox/core';
import { ChevronRight, Pencil } from 'lucide-react';
import { useState } from 'react';
import { InlineName } from '@/components/inline-name';
import { Button } from '@/components/ui/button';
import { run } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { findNode, useCollections, type TreeNode } from '@/stores/collections-store';
import { useTabs, type Tab } from '@/stores/tabs-store';

/** Where the open request is saved. Every part can be renamed. */
export function Breadcrumb({ tab }: { tab: Tab }) {
  const state = useCollections();
  const save = useTabs((tabs) => tabs.save);
  const [renaming, setRenaming] = useState<string | null>(null);
  const item = state.items.find(({ id }) => id === tab.itemId);
  if (!item) {
    return (
      <p className="text-muted-foreground flex h-6 items-center gap-1 px-1 text-xs">
        Not in a collection
        <Button variant="link" size="xs" className="h-6 px-1.5" onClick={() => run(save(tab.id))}>
          Name and save
        </Button>
      </p>
    );
  }
  const collection = findNode(state, item.collectionId);
  const path: TreeNode[] = [...(collection ? [collection] : []), ...foldersAround(state.items, item.id), item];
  return (
    <nav aria-label="Location" className="text-muted-foreground flex h-6 min-w-0 items-center gap-0.5 text-xs">
      {path.map((node) => {
        const isRequest = node.id === item.id;
        return (
          <span key={node.id} className={cn('flex min-w-6 items-center gap-0.5', isRequest && 'shrink-0')}>
            {node.id === renaming ? (
              <InlineName
                label={`Name of the ${node.kind}`}
                name={node.name}
                onRename={(name) => run(state.rename(node, name))}
                onDone={() => setRenaming(null)}
                className="w-56"
              />
            ) : (
              <button
                type="button"
                aria-label={`Rename the ${node.kind} ${node.name}`}
                title="Click to rename"
                onClick={() => setRenaming(node.id)}
                className={cn(
                  'group/part hover:bg-accent hover:text-foreground focus-visible:ring-ring/60 flex min-w-0 items-center gap-1 rounded-sm px-1 py-0.5 outline-none focus-visible:ring-2',
                  isRequest && 'text-foreground max-w-96 font-medium',
                )}
              >
                <span className="truncate">{node.name}</span>
                {isRequest && <Pencil className="size-3 shrink-0 opacity-50 group-hover/part:opacity-100" />}
              </button>
            )}
            {!isRequest && <ChevronRight className="size-3 shrink-0" />}
          </span>
        );
      })}
    </nav>
  );
}
