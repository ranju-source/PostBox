import { expect, it } from 'vitest';
import { foldersAround, nameSchema, subtreeOf, type ItemSummary } from '../src/index.ts';

const item = (id: string, parentId: string | null): ItemSummary => ({
  id,
  parentId,
  collectionId: 'c',
  kind: 'folder',
  name: id,
  method: null,
});
const items = [item('c', 'b'), item('a', null), item('b', 'a'), item('d', 'a'), item('e', null)];

it('finds everything in and around a folder', () => {
  expect([...subtreeOf(items, 'a')].sort()).toEqual(['a', 'b', 'c', 'd']);
  expect([...subtreeOf(items, 'e')]).toEqual(['e']);
  expect(foldersAround(items, 'c').map((folder) => folder.id)).toEqual(['a', 'b']);
  expect(foldersAround(items, 'a')).toEqual([]);
});

it('trims names and refuses empty ones', () => {
  expect(nameSchema.parse('  Orders ')).toBe('Orders');
  expect(nameSchema.safeParse('   ').success).toBe(false);
});
