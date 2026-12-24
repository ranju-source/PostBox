import { z } from 'zod';

export const nameSchema = z.string().trim().min(1, 'Enter a name.').max(200, 'Use at most 200 characters.');

export const collectionSummarySchema = z.object({ id: z.string(), name: z.string() });
export type CollectionSummary = z.infer<typeof collectionSummarySchema>;

/** A folder or a request, without its content. */
export const itemSummarySchema = z.object({
  id: z.string(),
  collectionId: z.string(),
  /** Null at the top level of the collection. */
  parentId: z.string().nullable(),
  kind: z.enum(['folder', 'request']),
  name: z.string(),
  method: z.string().nullable(),
});
export type ItemSummary = z.infer<typeof itemSummarySchema>;

/** Where an item goes. */
export const placeSchema = z.strictObject({
  collectionId: z.string().min(1).max(100),
  parentId: z.string().min(1).max(100).nullable(),
});
export type Place = z.infer<typeof placeSchema>;

export const FOLDER_INTO_ITSELF = 'A folder cannot be moved into itself or into a folder inside it.';

/** Everything below `id`, with `id` itself first. */
export function subtreeOf(items: readonly ItemSummary[], id: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const item of items) {
    if (item.parentId === null) continue;
    const siblings = children.get(item.parentId);
    if (siblings) siblings.push(item.id);
    else children.set(item.parentId, [item.id]);
  }
  const found = new Set([id]);
  for (const current of found) for (const child of children.get(current) ?? []) found.add(child);
  return found;
}

/** The folders around an item, outermost first, without the item itself. */
export function foldersAround(items: readonly ItemSummary[], id: string): ItemSummary[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const path: ItemSummary[] = [];
  let parentId = byId.get(id)?.parentId ?? null;
  while (parentId !== null) {
    const folder = byId.get(parentId);
    if (!folder || path.includes(folder)) break;
    path.unshift(folder);
    parentId = folder.parentId;
  }
  return path;
}
