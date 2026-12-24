import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { startTestServer } from '@postbox/test-server';
import { expect, test } from './fixtures.ts';

test('switching the environment changes where the same request goes', async ({ postbox, server }) => {
  const staging = await startTestServer();
  try {
    await postbox.addEnvironment('Local', { host: server.url });
    await postbox.addEnvironment('Staging', { host: staging.url });
    await postbox.addCollection('Shop');
    await postbox.addRequest('Shop', 'Read', '{{host}}/json');

    await postbox.useEnvironment('Local');
    await postbox.send();
    await expect(postbox.summary).toContainText('200');
    expect([server.requests.length, staging.requests.length]).toEqual([1, 0]);

    await postbox.useEnvironment('Staging');
    await postbox.send();
    await expect.poll(() => staging.requests.length).toBe(1);
    expect(server.requests).toHaveLength(1);

    await postbox.useEnvironment('No environment');
    await expect(postbox.page.getByRole('status', { name: 'Unresolved variables' })).toContainText(
      '{{host}} is not defined. It is sent as typed.',
    );
    await postbox.send();
    await expect(postbox.response.getByRole('alert')).toContainText('{{host}}');
    expect([server.requests.length, staging.requests.length]).toEqual([1, 1]);
  } finally {
    await staging.close();
  }
});

test('the environment wins over the collection and the globals, and the preview says so', async ({
  postbox,
  server,
}) => {
  const { page } = postbox;
  await postbox.addCollection('Shop');
  await postbox.openVariables('Globals');
  await postbox.setVariables({ host: 'http://global.test', region: 'eu' });
  await postbox.openVariables('Shop');
  await postbox.setVariables({ host: 'http://collection.test' });
  await postbox.addEnvironment('Local', { host: server.url });
  await postbox.addRequest('Shop', 'Read', '{{host}}/json?r={{region}}&x={{regoin}}');

  const card = page.getByRole('tooltip');
  const hoverHost = async () => {
    const box = (await postbox.url.boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + box.height * 5);
    await page.mouse.move(box.x + 30, box.y + box.height / 2);
    await page.mouse.move(box.x + 32, box.y + box.height / 2);
  };
  await hoverHost();
  await expect(card).toContainText(server.url);
  await expect(card).toContainText('Environment “Local”');
  await expect(card).toContainText('Used instead of Collection “Shop”, Globals');

  await expect(page.getByRole('status', { name: 'Unresolved variables' })).toContainText('{{regoin}} is not defined');
  await postbox.send();
  await expect(postbox.summary).toContainText('200');
  const sent = new URL(server.requests.at(-1)!.url, server.url).searchParams;
  expect([sent.get('r'), sent.get('x')]).toEqual(['eu', '{{regoin}}']);

  const window = await postbox.openVariables('Local');
  await window.getByLabel('Use Variable 1').click();
  await page.keyboard.press('Escape');
  await expect(window).toBeHidden();
  await hoverHost();
  await expect(card).toContainText('http://collection.test');
});

test('suggests names while typing, also in the body', async ({ postbox, server }) => {
  const { page } = postbox;
  await postbox.addEnvironment('Local', { host: server.url, parcel: 'A-17' });
  await postbox.url.click();
  await page.keyboard.type('{{ho');
  await expect(page.getByRole('option', { name: /^host/ })).toContainText('Environment “Local”');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/echo');
  await expect(postbox.url).toHaveValue('{{host}}/echo');

  await postbox.chooseMethod('POST');
  await postbox.openSection('Body');
  await page.getByRole('radio', { name: 'Raw' }).click();
  await postbox.typeIn('Request body', '{"parcel": ');
  await page.keyboard.type('{{par');
  await expect(page.locator('.suggest-widget').getByText('parcel')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(postbox.text('Request body')).toContainText(/\{\{parcel\}\}/);
  await postbox.typeIn('Request body', '{"parcel":"{{parcel}}","id":"{{$guid}}","n":{{$randomInt}}}');
  await postbox.send();
  await expect(postbox.summary).toContainText('200');
  await postbox.response.getByRole('radio', { name: 'Raw' }).click();
  await expect(postbox.text('Response body')).toContainText('A-17');
  await expect(postbox.text('Response body')).toContainText(/[0-9a-f]{8}-[0-9a-f]{4}-4/);
});

test('hides a secret variable in the app, the console, the history and on the disk', async ({
  launch,
  server,
  folder,
}) => {
  const secret = 'sv-93c1-secret-variable';
  const first = await launch();
  await first.pastGate('passphrase');
  const { page } = first;
  const window = await first.openVariables('Globals');
  await first.setVariables({ token: '' });
  await window.getByRole('button', { name: 'Treat Variable 1 as secret' }).click();
  const value = window.getByLabel('Variable 1 current value', { exact: true });
  await value.fill(secret);
  await expect(value).toHaveAttribute('type', 'password');
  await page.keyboard.press('Escape');

  await first.openSection('Headers');
  await page.getByLabel('Header 1 name').fill('X-Parcel');
  await page.getByLabel('Header 1 value').fill('{{token}}');
  await first.get(`${server.url}/json?t={{token}}`);
  await expect(first.summary).toContainText('200');
  expect(server.requests.at(-1)?.headers['x-parcel']).toBe(secret);
  expect(server.requests.at(-1)?.url).toBe(`/json?t=${secret}`);

  await page.getByRole('button', { name: 'Show console' }).click();
  const consoleDrawer = page.getByRole('region', { name: 'Console' });
  await consoleDrawer.getByRole('button', { name: /GET/ }).click();
  await expect(consoleDrawer).toContainText(/x-parcel: ••••••/i);
  await first.showHistory();
  await expect(page.getByRole('navigation', { name: 'History' })).toContainText('/json');
  await expect(page.locator('body')).not.toContainText(secret);
  expect(first.log).not.toContain(secret);
  await first.quit();

  const data = path.join(folder, 'data');
  for (const file of readdirSync(data, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())) {
    expect(readFileSync(path.join(file.parentPath, file.name), 'latin1'), file.name).not.toContain(secret);
  }

  const second = await launch();
  await second.pastGate('unlock');
  await second.send();
  await expect(second.summary).toContainText('200');
  expect(server.requests.at(-1)?.headers['x-parcel']).toBe(secret);
  const again = await second.openVariables('Globals');
  await expect(again.getByLabel('Variable 1 current value', { exact: true })).toHaveValue('');
  await again.getByRole('button', { name: 'Show Variable 1 current value' }).click();
  await expect(again.getByLabel('Variable 1 current value', { exact: true })).toHaveValue(secret);
});

test('uses the current value until it is reset, and marks names that are not used', async ({ postbox, server }) => {
  const { page } = postbox;
  const window = await postbox.openVariables('Globals');
  await postbox.setVariables({ path: 'json' });
  await window.getByLabel('Variable 1 current value', { exact: true }).fill('echo');
  await page.keyboard.press('Escape');
  await postbox.get(`${server.url}/{{path}}`);
  await expect(postbox.summary).toContainText('200');
  await postbox.openVariables('Globals');
  await window.getByRole('button', { name: 'Reset to the initial value of Variable 1' }).click();
  await page.keyboard.press('Escape');
  await postbox.send();
  await expect.poll(() => server.requests.map(({ url }) => url)).toEqual(['/echo', '/json']);

  await postbox.openVariables('Globals');
  await window.getByLabel('Variable 2 name').fill('path');
  await expect(window.getByRole('alert')).toContainText('a later variable has the same name');
  await window.getByLabel('Variable 2 name').fill('not a name');
  await expect(window.getByRole('alert')).toContainText('Use only letters');
});

test('renames, duplicates and deletes an environment', async ({ postbox }) => {
  const { page } = postbox;
  await postbox.addEnvironment('Local', { host: 'http://one.test' });
  const picker = page.getByRole('button', { name: /^Environment:/ });
  await expect(picker).toHaveText('Local');
  const window = await postbox.openVariables('Globals');
  const act = async (name: string, action: string) => {
    await window.getByRole('button', { name: `More actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: action }).click();
  };
  await act('Local', 'Rename');
  await postbox.enterName('Laptop');
  await act('Laptop', 'Duplicate');
  await postbox.enterName('Staging');
  await expect(window.getByLabel('Variable 1 initial value', { exact: true })).toHaveValue('http://one.test');
  await act('Laptop', 'Delete…');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(window.getByRole('button', { name: /Laptop/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(picker).toHaveText('No environment');
});
