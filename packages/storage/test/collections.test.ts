import { createKeyValue, createRequest, FOLDER_INTO_ITSELF, type Place } from '@postbox/core';
import { describe, expect, it } from 'vitest';
import { resolveRequest } from '../src/index.ts';
import { countSecrets, filesOnDisk, stores, type Stores } from './helpers.ts';

const withToken = (value = 'headertoken99') =>
  createRequest({ url: 'https://x.test/a', headers: [createKeyValue('Authorization', value)] });

/** The tree as text, such as `A(a b(c))`, in the order it is shown. */
function outline({ collections }: Stores): string {
  const list = collections.list();
  const below = (collectionId: string, parentId: string | null): string =>
    list.items
      .filter((item) => item.collectionId === collectionId && item.parentId === parentId)
      .map((item) => {
        const inner = below(collectionId, item.id);
        return inner === '' ? item.name : `${item.name}(${inner})`;
      })
      .join(' ');
  return list.collections.map(({ id, name }) => `${name}(${below(id, null)})`).join(' ');
}

/** A(f(g(r) s) t) B() */
async function sample() {
  const all = await stores();
  const { collections } = all;
  const a = collections.create('A');
  const b = collections.create('B');
  const top: Place = { collectionId: a, parentId: null };
  const f = collections.createFolder(top, 'f');
  const g = collections.createFolder({ collectionId: a, parentId: f }, 'g');
  const r = collections.createRequest({ collectionId: a, parentId: g }, 'r', withToken());
  const s = collections.createRequest({ collectionId: a, parentId: f }, 's', withToken());
  const t = collections.createRequest(top, 't', withToken());
  return { all, collections, a, b, f, g, r, s, t };
}

describe('the tree', () => {
  it('keeps collections, folders and requests in order after a restart', async () => {
    const { all } = await sample();
    expect(outline(all)).toBe('A(f(g(r) s) t) B()');
    all.db.close();
    expect(outline(await stores())).toBe('A(f(g(r) s) t) B()');
  });

  it('renames each kind', async () => {
    const { all, collections, a, f, r } = await sample();
    collections.rename(a, 'Shop');
    collections.renameItem(f, 'folder');
    collections.renameItem(r, 'request');
    expect(outline(all)).toBe('Shop(folder(g(request) s) t) B()');
  });

  it('refuses a parent that is a request or belongs to another collection', async () => {
    const { collections, a, b, f, r } = await sample();
    expect(() => collections.createFolder({ collectionId: a, parentId: r }, 'x')).toThrow();
    expect(() => collections.createFolder({ collectionId: b, parentId: f }, 'x')).toThrow();
    expect(() => collections.moveItem(r, { collectionId: b, parentId: f }, 0)).toThrow();
  });

  it('handles folders far deeper than anyone needs', async () => {
    const { all, collections, b } = await sample();
    let parentId: string | null = null;
    let first: string | undefined;
    for (let depth = 0; depth < 1500; depth++) {
      parentId = collections.createFolder({ collectionId: b, parentId }, 'd');
      first ??= parentId;
    }
    collections.moveItem(first!, { collectionId: b, parentId: null }, 0);
    collections.removeItem(first!);
    expect(outline(all)).toBe('A(f(g(r) s) t) B()');
  });
});

describe('moving', () => {
  it.each([
    ['to the end', 0, 2, 'b c a'],
    ['to the middle', 0, 1, 'b a c'],
    ['to the start', 2, 0, 'c a b'],
    ['nowhere', 1, 1, 'a b c'],
    ['past the end', 0, 99, 'b c a'],
  ])('reorders siblings: %s', async (_name, from, index, expected) => {
    const all = await stores();
    const place = { collectionId: all.collections.create('A'), parentId: null };
    const ids = ['a', 'b', 'c'].map((name) => all.collections.createFolder(place, name));
    all.collections.moveItem(ids[from]!, place, index);
    expect(outline(all)).toBe(`A(${expected})`);
    const positions = all.db.prepare('SELECT position FROM items ORDER BY position').pluck().all();
    expect(positions).toEqual([0, 1, 2]);
  });

  it('moves a folder with everything in it to another folder and another collection', async () => {
    const { all, collections, a, b, f, g, t } = await sample();
    collections.moveItem(g, { collectionId: a, parentId: null }, 1);
    expect(outline(all)).toBe('A(f(s) g(r) t) B()');
    collections.moveItem(f, { collectionId: b, parentId: null }, 0);
    collections.moveItem(t, { collectionId: b, parentId: f }, 0);
    expect(outline(all)).toBe('A(g(r)) B(f(t s))');
    all.db.close();
    const again = await stores();
    expect(outline(again)).toBe('A(g(r)) B(f(t s))');
    expect(again.db.pragma('foreign_key_check')).toEqual([]);
  });

  it('refuses to move a folder into itself or below itself, and changes nothing', async () => {
    const { all, collections, a, f, g } = await sample();
    for (const parentId of [f, g]) {
      expect(() => collections.moveItem(f, { collectionId: a, parentId }, 0)).toThrow(FOLDER_INTO_ITSELF);
    }
    expect(outline(all)).toBe('A(f(g(r) s) t) B()');
  });

  it('reorders collections', async () => {
    const { all, collections, b } = await sample();
    collections.move(b, 0);
    expect(outline(all)).toBe('B() A(f(g(r) s) t)');
  });
});

describe('copies', () => {
  it('places a copy after the original, with its own secrets', async () => {
    const { all, collections, a, f, r } = await sample();
    const each = countSecrets(all.db) / 3;
    collections.duplicateItem(f);
    expect(outline(all)).toBe('A(f(g(r) s) f copy(g(r) s) t) B()');
    expect(countSecrets(all.db)).toBe(each * 5);
    collections.removeItem(r);
    all.variables.save({ scope: 'collection', id: a }, [variable('token', 'collectionsecret99')]);
    const copy = collections.duplicate(a);
    expect(outline(all)).toBe('A(f(g s) f copy(g(r) s) t) A copy(f(g s) f copy(g(r) s) t) B()');
    collections.remove(a);
    expect(all.variables.source({ scope: 'collection', id: copy }, '').variables).toMatchObject([
      { key: 'token', initial: 'collectionsecret99' },
    ]);
    const kept = collections.list().items.find((item) => item.collectionId === copy && item.name === 'r')!;
    expect(resolveRequest(collections.getRequest(kept.id)!.request, all.secrets).headers[0]!.value).toBe(
      'headertoken99',
    );
  });
});

describe('deleting', () => {
  it('removes everything below, with its secrets, and keeps history and open tabs', async () => {
    const { all, collections, a, r } = await sample();
    const { tabs, history } = all;
    tabs.save('tab', withToken(), r);
    const id = history.add(
      {
        request: withToken(),
        itemId: r,
        sentAt: 1,
        maskedUrl: 'https://x.test/a',
        status: 200,
        timings: { total: 1 },
        sizeBytes: 0,
        maskedResponseHeaders: [],
        body: { state: 'empty' },
        error: undefined,
      },
      10,
    );
    expect(tabs.list()[0]!.itemId).toBe(r);
    expect(history.get(id)!.itemId).toBe(r);
    all.variables.save({ scope: 'collection', id: a }, [variable('token', 'collectionsecret99')]);
    collections.remove(a);
    expect(outline(all)).toBe('B()');
    expect(tabs.list()[0]).toMatchObject({ itemId: null, incomplete: false });
    expect(history.get(id)).toMatchObject({ itemId: null, url: 'https://x.test/a', incomplete: false });
    tabs.remove('tab');
    history.clear();
    expect(countSecrets(all.db)).toBe(0);
  });
});

describe('saved requests', () => {
  it('replaces the content, forgets old secrets and writes none as readable text', async () => {
    const { all, collections, r } = await sample();
    const count = countSecrets(all.db);
    collections.saveRequest(r, { ...withToken('changedtoken99'), method: 'PUT' });
    expect(countSecrets(all.db)).toBe(count);
    const saved = collections.getRequest(r)!;
    expect(saved).toMatchObject({ collectionName: 'A', incomplete: false });
    expect(resolveRequest(saved.request, all.secrets)).toMatchObject({
      method: 'PUT',
      headers: [{ value: 'changedtoken99' }],
    });
    expect(collections.list().items.find((item) => item.id === r)).toMatchObject({ method: 'PUT' });
    expect(filesOnDisk()).not.toMatch(/headertoken99|changedtoken99/);
  });

  it('does not save into a folder or a deleted request', async () => {
    const { collections, f, r } = await sample();
    expect(() => collections.saveRequest(f, withToken())).toThrow();
    collections.removeItem(r);
    expect(() => collections.saveRequest(r, withToken())).toThrow('no longer exists');
    expect(collections.getRequest(r)).toBeUndefined();
  });
});

function variable(key: string, initial: string) {
  return { id: key, key, enabled: true, isSecret: true, initial, current: null };
}
