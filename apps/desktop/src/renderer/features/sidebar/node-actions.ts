import { Braces, Copy, FilePlus2, FolderInput, FolderPlus, Pencil, Trash2 } from 'lucide-react';
import type { MenuAction } from '@/components/action-menu';
import { run } from '@/lib/notify';
import { placeIn, useCollections, type TreeNode } from '@/stores/collections-store';
import { useVariables } from '@/stores/variables-store';

/** The same list for the button and for the right-click menu of a row. */
export function actionsFor(node: TreeNode): MenuAction[] {
  const { createFolder, createRequest, startRenaming, duplicate, openDialog } = useCollections.getState();
  const isContainer = node.kind !== 'request';
  return [
    ...(isContainer
      ? [
          { label: 'Add request', icon: FilePlus2, run: () => run(createRequest(placeIn(node))) },
          { label: 'Add folder', icon: FolderPlus, run: () => run(createFolder(placeIn(node))) },
        ]
      : []),
    { label: 'Rename', icon: Pencil, run: () => startRenaming(node.id), startsGroup: isContainer },
    { label: 'Duplicate', icon: Copy, run: () => run(duplicate(node)) },
    node.kind === 'collection'
      ? {
          label: 'Variables…',
          icon: Braces,
          run: () => useVariables.getState().manage({ scope: 'collection', id: node.id }),
        }
      : { label: 'Move to…', icon: FolderInput, run: () => openDialog({ kind: 'move', id: node.id }) },
    {
      label: 'Delete…',
      icon: Trash2,
      run: () => openDialog({ kind: 'delete', id: node.id }),
      destructive: true,
      startsGroup: true,
    },
  ];
}
