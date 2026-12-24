import { readFileSync } from 'node:fs';
import { createRequest } from '@postbox/core';
import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { MIGRATIONS, resolveRequest, SettingsStore } from '../src/index.ts';
import { file, stores } from './helpers.ts';

/** One database per earlier phase, as that version really wrote it. The number is its version. */
const fixtures = [{ name: 'phase-1', version: 1 }];

it('has a saved database for every earlier version', () => {
  expect(fixtures.map((fixture) => fixture.version)).toEqual(MIGRATIONS.slice(1).map((_, index) => index + 1));
});

it.each(fixtures)('upgrades a database from $name and keeps everything in it', async ({ name }) => {
  const old = new Database(file);
  old.exec(readFileSync(new URL(`./fixtures/${name}.sql`, import.meta.url), 'utf8'));
  old.close();

  const { db, vault, secrets, tabs, history, cookies, collections, environments } = await stores();
  expect(db.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
  expect(db.pragma('foreign_key_check')).toEqual([]);
  expect(vault.status).toBe('system');
  expect(new SettingsStore(db).get()).toMatchObject({ theme: 'dark', layout: 'beside', activeEnvironmentId: null });
  // Read as stored: the store itself would turn this path into one with a drive letter on Windows.
  expect(db.prepare('SELECT path FROM file_grants').all()).toEqual([{ path: '/example/file.txt' }]);
  expect(cookies.loadAll()).toMatchObject([{ name: 'a', value: 'example-cookie' }]);

  const sent = {
    url: 'https://x.test/orders?api_key=example-key&page=2',
    headers: [{ key: 'Authorization', value: 'Bearer example-token' }],
    body: { text: '{"example":true}' },
  };
  const [second, first] = tabs.list();
  expect(second).toMatchObject({ id: 'tab-2', itemId: null, isActive: false });
  expect(first).toMatchObject({ id: 'tab-1', itemId: null, isActive: true, incomplete: false });
  expect(resolveRequest(first!.request, secrets)).toMatchObject(sent);

  const [entry] = history.list({ limit: 10 });
  const detail = history.get(entry!.id)!;
  expect(detail).toMatchObject({ itemId: null, status: 201, bodyState: 'stored' });
  expect(detail.body?.toString()).toBe('ok');
  expect(resolveRequest(detail.request, secrets)).toMatchObject(sent);

  const collectionId = collections.create('New');
  const itemId = collections.createRequest({ collectionId, parentId: null }, 'Saved', createRequest());
  tabs.save('tab-1', first!.request, itemId);
  expect(tabs.list()[1]).toMatchObject({ itemId });
  environments.create('Staging');
});
