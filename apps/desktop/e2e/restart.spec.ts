import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from './fixtures.ts';

const TOKEN = 'tok-5f0c1d-e2e';

function everythingOnDisk(folder: string): string {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), 'latin1'))
    .join('\n');
}

test('restores unsaved tabs and their secrets after a restart', async ({ launch, server, folder }) => {
  const first = await launch();
  await first.pastGate('passphrase');
  await first.chooseMethod('PUT');
  await first.url.fill(`${server.url}/echo?draft=1`);
  await first.openSection('Headers');
  await first.page.getByLabel('Header 1 name').fill('Authorization');
  await first.page.getByLabel('Header 1 value').fill(`Bearer ${TOKEN}`);
  await first.openSection('Body');
  await first.page.getByRole('radio', { name: 'Raw' }).click();
  await first.typeIn('Request body', '{"private":"body-marker-91"}');
  await first.page.getByRole('button', { name: 'New tab' }).click();
  await first.url.fill(`${server.url}/json`);
  await first.quit();

  const stored = everythingOnDisk(path.join(folder, 'data'));
  expect(stored).toContain('draft=1');
  expect(stored).not.toContain(TOKEN);
  expect(stored).not.toContain('body-marker-91');
  expect(first.log).not.toContain(TOKEN);

  const second = await launch();
  await second.pastGate('unlock');
  const tabs = second.page.getByRole('tablist', { name: 'Open requests' }).getByRole('tab');
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(second.url).toHaveValue(`${server.url}/json`);
  await tabs.nth(0).click();
  await expect(second.page.getByRole('button', { name: 'Method' })).toHaveText('PUT');
  await second.send();
  await expect(second.summary).toContainText('200');
  expect(server.requests.at(-1)?.headers['authorization']).toBe(`Bearer ${TOKEN}`);
  await second.response.getByRole('radio', { name: 'Raw' }).click();
  await expect(second.text('Response body')).toContainText('body-marker-91');
});

test('reopens a request and its answer from the history', async ({ launch, server }) => {
  const first = await launch();
  await first.pastGate('passphrase');
  await first.get(`${server.url}/json?from=history`);
  await expect(first.summary).toContainText('200 OK');
  await first.page.getByRole('button', { name: 'Close json' }).click();
  await first.quit();

  const second = await launch();
  await second.pastGate('unlock');
  const { page } = second;
  await second.showHistory();
  await page.getByLabel('Search history').fill('from=hist');
  await page.getByRole('navigation', { name: 'History' }).getByRole('button', { name: /json/ }).first().click();
  await expect(second.url).toHaveValue(`${server.url}/json?from=history`);
  await expect(second.summary).toContainText('From history');
  await expect(second.summary).toContainText('200 OK');
  await expect(second.text('Response body')).toContainText('postbox-test-server');
  await page.getByLabel('Search history').fill('no such request');
  await expect(
    page.getByRole('navigation', { name: 'History' }).getByText('Nothing in the history matches.'),
  ).toBeVisible();
});

test('writes no secret to disk when the user chose not to save them', async ({ launch, server, folder }) => {
  const first = await launch();
  await first.pastGate('session');
  test.skip(await first.page.getByText('Secrets are not saved').isHidden(), 'This computer has a key store');
  await first.openSection('Headers');
  await first.page.getByLabel('Header 1 name').fill('X-Api-Key');
  await first.page.getByLabel('Header 1 value').fill(TOKEN);
  await first.get(`${server.url}/json`);
  await expect(first.summary).toContainText('200');
  expect(server.requests.at(-1)?.headers['x-api-key']).toBe(TOKEN);
  await first.quit();
  expect(everythingOnDisk(path.join(folder, 'data'))).not.toContain(TOKEN);
});

test('refuses a wrong passphrase', async ({ launch }) => {
  const first = await launch();
  await first.pastGate('passphrase');
  test.skip(await first.page.getByText('Secrets encrypted').isHidden(), 'This computer has a key store');
  await first.quit();
  const { page } = await launch();
  await page.getByLabel('Passphrase', { exact: true }).fill('not the passphrase');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('alert')).toContainText('not the right passphrase');
});
