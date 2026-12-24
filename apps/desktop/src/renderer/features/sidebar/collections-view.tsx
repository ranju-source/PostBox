import { ChevronRight, Ellipsis, FilePlus2, Folder, FolderOpen, FolderPlus, Library, Pencil, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ButtonMenu, RightClickMenu } from '@/components/action-menu';
import { Hint } from '@/components/hint';
import { InlineName } from '@/components/inline-name';
import { Button } from '@/components/ui/button';
import { run } from '@/lib/notify';
import { methodTone } from '@/lib/tones';
import { cn } from '@/lib/utils';
import { useApp } from '@/stores/app-store';
import { childrenOf, placeIn, setExpanded, useCollections, type TreeNode } from '@/stores/collections-store';
import { useActiveTab, useTabs } from '@/stores/tabs-store';
import { findDrop, type Drop } from './drop-target.ts';
import { actionsFor } from './node-actions.ts';

interface Row {
  node: TreeNode;
  depth: number;
  isOpen: boolean;
}

/** A closed folder opens when something is held over it this long. */
const OPEN_DELAY_MS = 600;

export function CollectionsView() {
  const { collections, items, renaming, createCollection, startRenaming, openDialog, moveItem, moveCollection } =
    useCollections();
  const expandedIds = useApp((state) => state.settings.expandedIds);
  const openItem = useTabs((state) => state.openItem);
  const openItemId = useActiveTab()?.itemId ?? null;
  const [focused, setFocused] = useState<string | null>(null);
  const [dragged, setDragged] = useState<TreeNode | null>(null);
  const [drop, setDrop] = useState<Drop | undefined>();
  const tree = useRef<HTMLDivElement>(null);
  const opening = useRef<{ id: string; timer: number } | undefined>(undefined);

  const rows = useMemo(() => {
    const expanded = new Set(expandedIds);
    const visible: Row[] = [];
    const add = (node: TreeNode, depth: number) => {
      const isOpen = node.kind !== 'request' && expanded.has(node.id);
      visible.push({ node, depth, isOpen });
      if (isOpen) for (const child of childrenOf(items, placeIn(node))) add(child, depth + 1);
    };
    for (const collection of collections) add({ kind: 'collection', ...collection }, 0);
    return visible;
  }, [collections, items, expandedIds]);

  // One row can be reached with Tab. The arrow keys move between the others.
  const tabStop = [focused, openItemId].find((id) => rows.some((row) => row.node.id === id)) ?? rows[0]?.node.id;
  const focusRow = (id: string | undefined) => {
    if (id !== undefined) tree.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)?.focus();
  };

  const activate = ({ node, isOpen }: Row) => {
    if (node.kind === 'request') run(openItem(node.id));
    else setExpanded([node.id], !isOpen);
  };

  const onKeyDown = (event: KeyboardEvent, row: Row, index: number) => {
    // Keys pressed in a button or in the name field are not meant for the row.
    if (event.target !== event.currentTarget) return;
    const { node, depth, isOpen } = row;
    const next = rows[index + 1];
    switch (event.key) {
      case 'ArrowDown':
        focusRow(next?.node.id);
        break;
      case 'ArrowUp':
        focusRow(rows[index - 1]?.node.id);
        break;
      case 'Home':
        focusRow(rows[0]?.node.id);
        break;
      case 'End':
        focusRow(rows.at(-1)?.node.id);
        break;
      case 'ArrowRight':
        if (node.kind === 'request') return;
        if (!isOpen) setExpanded([node.id], true);
        else if (next && next.depth > depth) focusRow(next.node.id);
        break;
      case 'ArrowLeft':
        if (isOpen) setExpanded([node.id], false);
        else focusRow(rows.slice(0, index).findLast((other) => other.depth < depth)?.node.id);
        break;
      case 'Enter':
      case ' ':
        activate(row);
        break;
      case 'F2':
        startRenaming(node.id);
        break;
      case 'Delete':
      case 'Backspace':
        openDialog({ kind: 'delete', id: node.id });
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const stopOpening = () => {
    window.clearTimeout(opening.current?.timer);
    opening.current = undefined;
  };
  const endDrag = () => {
    stopOpening();
    setDragged(null);
    setDrop(undefined);
  };
  const onDragOver = (event: DragEvent, { node, isOpen }: Row) => {
    if (!dragged) return;
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const next = findDrop(dragged, node, (event.clientY - top) / height, isOpen, { collections, items });
    if (next) event.preventDefault();
    if (next?.rowId !== drop?.rowId || next?.position !== drop?.position) setDrop(next);
    if (next?.position === 'inside' && !isOpen) {
      if (opening.current?.id === node.id) return;
      stopOpening();
      const timer = window.setTimeout(() => setExpanded([node.id], true), OPEN_DELAY_MS);
      opening.current = { id: node.id, timer };
    } else stopOpening();
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    if (dragged && drop) {
      if ('collectionIndex' in drop) run(moveCollection(dragged.id, drop.collectionIndex));
      else run(moveItem(dragged.id, drop.place, drop.index));
    }
    endDrag();
  };

  return (
    <>
      <div className="flex items-center justify-between px-3 pb-1.5">
        <Button variant="outline" size="xs" className="bg-card h-7 w-full" onClick={() => run(createCollection())}>
          <Plus /> New collection
        </Button>
      </div>
      <RightClickMenu actions={[{ label: 'New collection', icon: Library, run: () => run(createCollection()) }]}>
        <div className="scroll-area flex min-h-0 flex-1 flex-col overflow-y-auto px-1.5 pb-6">
          {rows.length === 0 && (
            <p className="text-muted-foreground px-4 py-6 text-center text-xs text-balance">
              A collection keeps requests together, in folders if you like. Create one, then save requests into it.
            </p>
          )}
          <div
            ref={tree}
            role="tree"
            aria-label="Collections"
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                stopOpening();
                setDrop(undefined);
              }
            }}
          >
            {rows.map((row, index) => (
              <TreeRow
                key={row.node.id}
                row={row}
                isSelected={row.node.id === openItemId}
                isTabStop={row.node.id === tabStop}
                isRenaming={row.node.id === renaming}
                isDragged={row.node.id === dragged?.id}
                drop={drop?.rowId === row.node.id ? drop.position : undefined}
                onActivate={() => activate(row)}
                onFocus={() => setFocused(row.node.id)}
                onKeyDown={(event) => onKeyDown(event, row, index)}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', row.node.name);
                  setDragged(row.node);
                }}
                onDragOver={(event) => onDragOver(event, row)}
                onDrop={onDrop}
                onDragEnd={endDrag}
                onRenamed={() => {
                  startRenaming(null);
                  // The field is gone after this render.
                  requestAnimationFrame(() => {
                    if (document.activeElement === document.body) focusRow(row.node.id);
                  });
                }}
              />
            ))}
          </div>
        </div>
      </RightClickMenu>
    </>
  );
}

interface TreeRowProps {
  row: Row;
  isSelected: boolean;
  isTabStop: boolean;
  isRenaming: boolean;
  isDragged: boolean;
  drop: Drop['position'] | undefined;
  onActivate: () => void;
  onFocus: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
  onDragStart: (event: DragEvent) => void;
  onDragOver: (event: DragEvent) => void;
  onDrop: (event: DragEvent) => void;
  onDragEnd: () => void;
  onRenamed: () => void;
}

function TreeRow({ row, isSelected, isTabStop, isRenaming, isDragged, drop, ...on }: TreeRowProps) {
  const { node, depth, isOpen } = row;
  const { rename, startRenaming, createFolder, createRequest } = useCollections();
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isSelected || isRenaming) element.current?.scrollIntoView({ block: 'nearest' });
  }, [isSelected, isRenaming]);
  const isContainer = node.kind !== 'request';
  const isCollection = node.kind === 'collection';
  const indent = { paddingLeft: `${4 + Math.min(depth, 12) * 14}px` };

  return (
    <RightClickMenu actions={actionsFor(node)}>
      <div
        ref={element}
        role="treeitem"
        data-row={node.id}
        aria-label={node.name}
        aria-level={depth + 1}
        aria-expanded={isContainer ? isOpen : undefined}
        aria-selected={isSelected}
        tabIndex={isTabStop ? 0 : -1}
        draggable={!isRenaming}
        onClick={on.onActivate}
        // Otherwise the empty area behind it would open its own menu.
        onContextMenu={(event) => event.stopPropagation()}
        onFocus={on.onFocus}
        onKeyDown={on.onKeyDown}
        onDragStart={on.onDragStart}
        onDragOver={on.onDragOver}
        onDrop={on.onDrop}
        onDragEnd={on.onDragEnd}
        style={indent}
        className={cn(
          'group/row focus-visible:ring-ring/60 relative flex h-7.5 cursor-pointer items-center gap-1.5 rounded-md pr-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset data-[state=open]:bg-accent/70',
          isSelected ? 'bg-accent' : 'hover:bg-accent/60',
          isDragged && 'opacity-50',
          drop === 'inside' && 'bg-accent ring-primary ring-2 ring-inset',
        )}
      >
        {drop && drop !== 'inside' && (
          <span
            className={cn(
              'bg-primary absolute right-1 h-0.5 rounded-full',
              drop === 'before' ? '-top-px' : '-bottom-px',
            )}
            style={{ left: indent.paddingLeft }}
          />
        )}
        {isContainer ? (
          <>
            <ChevronRight
              className={cn('text-muted-foreground size-3.5 shrink-0 transition-transform', isOpen && 'rotate-90')}
            />
            <NodeIcon kind={node.kind} isOpen={isOpen} />
          </>
        ) : (
          <span
            className={cn(
              'w-10 shrink-0 truncate pl-1 text-left font-mono text-[10px] font-semibold',
              methodTone(node.method ?? ''),
            )}
          >
            {node.method}
          </span>
        )}
        {isRenaming ? (
          <InlineName
            label={`Name of ${node.name}`}
            name={node.name}
            onRename={(name) => run(rename(node, name))}
            onDone={on.onRenamed}
          />
        ) : (
          <>
            <span className={cn('min-w-0 flex-1 truncate', isCollection && 'font-medium')} title={node.name}>
              {node.name}
            </span>
            <span className="flex shrink-0 items-center" onClick={(event) => event.stopPropagation()}>
              <RowButton label={`Rename ${node.name}`} hint="Rename" onClick={() => startRenaming(node.id)}>
                <Pencil />
              </RowButton>
              {isContainer && (
                <>
                  <RowButton
                    label={`Add a folder to ${node.name}`}
                    hint="Add folder"
                    always={isCollection}
                    onClick={() => run(createFolder(placeIn(node)))}
                  >
                    <FolderPlus />
                  </RowButton>
                  <RowButton
                    label={`Add a request to ${node.name}`}
                    hint="Add request"
                    always={isCollection}
                    onClick={() => run(createRequest(placeIn(node)))}
                  >
                    <FilePlus2 />
                  </RowButton>
                </>
              )}
              <ButtonMenu actions={actionsFor(node)}>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`More actions for ${node.name}`}
                  tabIndex={isTabStop ? 0 : -1}
                  className={rowButtonClass(isCollection)}
                >
                  <Ellipsis />
                </Button>
              </ButtonMenu>
            </span>
          </>
        )}
      </div>
    </RightClickMenu>
  );
}

function NodeIcon({ kind, isOpen }: { kind: TreeNode['kind']; isOpen: boolean }) {
  const Icon = kind === 'collection' ? Library : isOpen ? FolderOpen : Folder;
  return <Icon className={cn('size-3.5 shrink-0', kind === 'collection' ? 'text-primary' : 'text-muted-foreground')} />;
}

/** Buttons take no room until the row is used, so that long names stay readable. */
function rowButtonClass(always: boolean): string {
  return cn(
    'text-muted-foreground hover:text-foreground',
    !always && 'hidden group-hover/row:inline-flex group-focus-within/row:inline-flex data-[state=open]:inline-flex',
  );
}

function RowButton({
  label,
  hint,
  always = false,
  onClick,
  children,
}: {
  label: string;
  hint: string;
  always?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Hint text={hint}>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={label}
        tabIndex={-1}
        onClick={onClick}
        className={rowButtonClass(always)}
      >
        {children}
      </Button>
    </Hint>
  );
}
