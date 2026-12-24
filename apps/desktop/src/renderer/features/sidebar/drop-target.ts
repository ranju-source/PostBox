import { subtreeOf, type ItemSummary, type Place } from '@postbox/core';
import { childrenOf, placeIn, type TreeNode } from '@/stores/collections-store';

export type DropPosition = 'before' | 'inside' | 'after';

export type Drop =
  | { rowId: string; position: DropPosition; place: Place; index: number }
  | { rowId: string; position: DropPosition; collectionIndex: number };

interface Tree {
  collections: readonly { id: string }[];
  items: readonly ItemSummary[];
}

/**
 * Where a dragged row would land on `target`. `at` is the height of the pointer in the row, from
 * 0 at the top to 1 at the bottom. Undefined when it cannot go there.
 */
export function findDrop(
  dragged: TreeNode,
  target: TreeNode,
  at: number,
  isOpen: boolean,
  { collections, items }: Tree,
): Drop | undefined {
  if (dragged.id === target.id) return undefined;
  if (dragged.kind === 'collection') {
    if (target.kind !== 'collection') return undefined;
    const position = at < 0.5 ? 'before' : 'after';
    const others = collections.filter(({ id }) => id !== dragged.id);
    const index = others.findIndex(({ id }) => id === target.id);
    return { rowId: target.id, position, collectionIndex: position === 'before' ? index : index + 1 };
  }
  if (subtreeOf(items, dragged.id).has(target.id)) return undefined;
  const others = items.filter(({ id }) => id !== dragged.id);
  const inside = (index: number): Drop => ({ rowId: target.id, position: 'inside', place: placeIn(target), index });
  if (target.kind === 'collection') return inside(childrenOf(others, placeIn(target)).length);

  const isFolder = target.kind === 'folder';
  const position: DropPosition = isFolder
    ? at < 0.25
      ? 'before'
      : at > 0.75
        ? 'after'
        : 'inside'
    : at < 0.5
      ? 'before'
      : 'after';
  if (position === 'inside') return inside(childrenOf(others, placeIn(target)).length);
  // Below the name of an open folder is above its first child.
  if (position === 'after' && isOpen) return inside(0);
  const place = { collectionId: target.collectionId, parentId: target.parentId };
  const index = childrenOf(others, place).findIndex(({ id }) => id === target.id);
  return { rowId: target.id, position, place, index: position === 'before' ? index : index + 1 };
}
