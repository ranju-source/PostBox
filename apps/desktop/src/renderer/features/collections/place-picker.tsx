import type { Place } from '@postbox/core';
import { Folder, Library } from 'lucide-react';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { childrenOf, placeIn, useCollections, type TreeNode } from '@/stores/collections-store';

interface PlacePickerProps {
  value: Place | null;
  onChange: (place: Place) => void;
  /** These cannot hold what is being placed. */
  exclude?: ReadonlySet<string>;
  /** One more choice below the others. */
  children?: ReactNode;
}

/** Every collection and folder, as a list to choose one from. */
export function PlacePicker({ value, onChange, exclude, children }: PlacePickerProps) {
  const { collections, items } = useCollections();
  const list = useRef<HTMLDivElement>(null);
  const places = useMemo(() => {
    const found: { node: TreeNode; depth: number }[] = [];
    const add = (node: TreeNode, depth: number) => {
      if (exclude?.has(node.id)) return;
      found.push({ node, depth });
      for (const child of childrenOf(items, placeIn(node))) if (child.kind === 'folder') add(child, depth + 1);
    };
    for (const collection of collections) add({ kind: 'collection', ...collection }, 0);
    return found;
  }, [collections, items, exclude]);
  useEffect(() => {
    list.current?.querySelector('input:checked')?.scrollIntoView({ block: 'nearest' });
  }, []);

  return (
    <div
      ref={list}
      role="radiogroup"
      aria-label="Location"
      className="scroll-area bg-card max-h-64 min-h-0 overflow-y-auto rounded-md border p-1"
    >
      {places.map(({ node, depth }) => {
        const place = placeIn(node);
        const Icon = node.kind === 'collection' ? Library : Folder;
        return (
          <PlaceOption
            key={node.id}
            label={node.name}
            depth={depth}
            isChosen={value?.collectionId === place.collectionId && value.parentId === place.parentId}
            onChoose={() => onChange(place)}
          >
            <Icon className={cn('size-3.5 shrink-0', node.kind === 'collection' && 'text-primary')} />
            <span className="truncate">{node.name}</span>
          </PlaceOption>
        );
      })}
      {children}
    </div>
  );
}

interface PlaceOptionProps {
  label: string;
  depth: number;
  isChosen: boolean;
  onChoose: () => void;
  children: ReactNode;
}

export function PlaceOption({ label, depth, isChosen, onChoose, children }: PlaceOptionProps) {
  return (
    <label
      style={{ paddingLeft: `${8 + Math.min(depth, 12) * 16}px` }}
      className={cn(
        'has-focus-visible:ring-ring/60 flex h-8 items-center gap-2 rounded-sm pr-2 text-xs has-focus-visible:ring-2 has-focus-visible:ring-inset',
        isChosen ? 'bg-accent font-medium' : 'hover:bg-accent/60',
      )}
    >
      <input
        type="radio"
        name="place"
        aria-label={label}
        checked={isChosen}
        onChange={onChoose}
        className="accent-primary size-3.5 shrink-0 outline-none"
      />
      {children}
    </label>
  );
}
