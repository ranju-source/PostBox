import { subtreeOf, type ItemSummary, type Place } from '@postbox/core';
import { Plus } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { ConfirmNow } from '@/components/confirm';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { run } from '@/lib/notify';
import { requestTitle } from '@/lib/request-title';
import { childrenOf, contentsOf, findNode, useCollections, type TreeNode } from '@/stores/collections-store';
import { useTabs, type Tab } from '@/stores/tabs-store';
import { PlaceOption, PlacePicker } from './place-picker.tsx';

export function CollectionDialogs() {
  const state = useCollections();
  const { dialog, openDialog } = state;
  const tabs = useTabs((tabsState) => tabsState.tabs);
  const close = () => openDialog(null);
  if (!dialog) return null;

  if (dialog.kind === 'save' || dialog.kind === 'close') {
    const tab = tabs.find(({ id }) => id === dialog.tabId);
    if (!tab) return null;
    return dialog.kind === 'save' ? (
      <SaveDialog tab={tab} onClose={close} />
    ) : (
      <CloseDialog tab={tab} onClose={close} />
    );
  }
  const node = findNode(state, dialog.id);
  if (!node) return null;
  if (dialog.kind === 'delete') {
    return (
      <ConfirmNow
        title={`Delete “${node.name}”?`}
        description={describeDeletion(node, contentsOf(state.items, node))}
        action="Delete"
        onConfirm={() => run(state.remove(node))}
        onClose={close}
      />
    );
  }
  return node.kind === 'collection' ? null : <MoveDialog item={node} onClose={close} />;
}

function describeDeletion(node: TreeNode, contents: readonly ItemSummary[]): string {
  const folders = contents.filter((item) => item.kind === 'folder').length;
  const requests = contents.length - folders;
  const parts = [
    ...(folders > 0 ? [folders === 1 ? '1 folder' : `${folders} folders`] : []),
    ...(requests > 0 ? [requests === 1 ? '1 request' : `${requests} requests`] : []),
    ...(node.kind === 'collection' ? ['its variables'] : []),
  ];
  const taken = parts.length > 0 ? `This also deletes ${new Intl.ListFormat('en').format(parts)}. ` : '';
  return `${taken}It cannot be undone. Open tabs and the history keep their copies.`;
}

function MoveDialog({ item, onClose }: { item: ItemSummary; onClose: () => void }) {
  const { items, moveItem } = useCollections();
  const [place, setPlace] = useState<Place>({ collectionId: item.collectionId, parentId: item.parentId });
  const exclude = useMemo(() => subtreeOf(items, item.id), [items, item.id]);
  const isHere = place.collectionId === item.collectionId && place.parentId === item.parentId;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const siblings = childrenOf(items, place).filter(({ id }) => id !== item.id);
    run(moveItem(item.id, place, siblings.length));
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Move “{item.name}”</DialogTitle>
            <DialogDescription>
              {item.kind === 'folder' ? 'Everything in the folder moves with it.' : 'Choose a collection or a folder.'}
            </DialogDescription>
          </DialogHeader>
          <PlacePicker value={place} onChange={setPlace} exclude={exclude} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isHere}>
              Move here
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SaveDialog({ tab, onClose }: { tab: Tab; onClose: () => void }) {
  const { collections, refresh } = useCollections();
  const saveAs = useTabs((state) => state.saveAs);
  const [name, setName] = useState(() => requestTitle(tab.request).slice(0, 200));
  const [collectionName, setCollectionName] = useState('New collection');
  /** Null stands for a new collection. */
  const [place, setPlace] = useState<Place | null>(() =>
    collections[0] ? { collectionId: collections[0].id, parentId: null } : null,
  );
  const [isSaving, setIsSaving] = useState(false);
  const isReady = name.trim() !== '' && (place !== null || collectionName.trim() !== '') && !isSaving;

  const save = async () => {
    let target = place;
    if (!target) {
      target = { collectionId: await window.postbox.collections.create(collectionName.trim()), parentId: null };
      // A second try after a failure should not create it again.
      setPlace(target);
      await refresh();
    }
    await saveAs(tab.id, target, name.trim());
    onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!isReady) return;
    setIsSaving(true);
    run(save().finally(() => setIsSaving(false)));
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Save the request</DialogTitle>
            <DialogDescription>Give it a name, and choose where to keep it.</DialogDescription>
          </DialogHeader>
          <Input
            aria-label="Request name"
            value={name}
            maxLength={200}
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setName(event.target.value)}
          />
          <PlacePicker value={place} onChange={setPlace}>
            <PlaceOption label="A new collection" depth={0} isChosen={place === null} onChoose={() => setPlace(null)}>
              <Plus className="size-3.5 shrink-0" />
              {place === null ? (
                <Input
                  aria-label="Name of the new collection"
                  value={collectionName}
                  maxLength={200}
                  onChange={(event) => setCollectionName(event.target.value)}
                  className="h-6.5 px-2 text-xs font-normal md:text-xs"
                />
              ) : (
                'A new collection'
              )}
            </PlaceOption>
          </PlacePicker>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!isReady}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CloseDialog({ tab, onClose }: { tab: Tab; onClose: () => void }) {
  const { save, discard } = useTabs();
  const name = useCollections((state) => state.items.find(({ id }) => id === tab.itemId)?.name);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Save the changes to “{name}”?</DialogTitle>
          <DialogDescription>They are lost if you close the tab without saving.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              onClose();
              discard(tab.id);
            }}
          >
            Do not save
          </Button>
          <Button
            autoFocus
            onClick={() => {
              onClose();
              run(save(tab.id).then(() => discard(tab.id)));
            }}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
