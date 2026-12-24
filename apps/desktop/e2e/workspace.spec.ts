import { expect, test } from './fixtures.ts';

test('keeps cookies, sends them back and lets the user change them', async ({ postbox, server }) => {
  const { page } = postbox;
  await postbox.get(`${server.url}/cookies/set?sid=abc`);
  await expect(postbox.summary).toContainText('200');
  await postbox.get(`${server.url}/cookies`);
  await expect.poll(() => server.requests.at(-1)?.headers['cookie']).toBe('sid=abc');

  await page.getByRole('button', { name: 'Cookies', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Cookies' });
  await expect(dialog).not.toContainText('abc');
  await dialog.getByRole('button', { name: 'Edit sid' }).click();
  await dialog.getByLabel('Value').fill('changed');
  await dialog.getByRole('button', { name: 'Save cookie' }).click();
  await dialog.getByRole('button', { name: 'Add cookie' }).click();
  await dialog.getByLabel('Domain', { exact: true }).fill('127.0.0.1');
  await dialog.getByLabel('Name').fill('extra');
  await dialog.getByLabel('Value').fill('1');
  await dialog.getByRole('button', { name: 'Save cookie' }).click();
  await expect(dialog.getByText('extra')).toBeVisible();
  await page.keyboard.press('Escape');
  await postbox.send();
  await expect
    .poll(() => server.requests.at(-1)?.headers['cookie']?.split('; ').sort())
    .toEqual(['extra=1', 'sid=changed']);

  await page.getByRole('button', { name: 'Cookies', exact: true }).click();
  await dialog.getByRole('button', { name: 'Delete sid' }).click();
  await dialog.getByRole('button', { name: 'Delete all' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete all' }).click();
  await expect(dialog.getByText('No cookies yet.')).toBeVisible();
});

test('remembers the theme, layout and history settings', async ({ launch }) => {
  const first = await launch();
  await first.pastGate('passphrase');
  await first.page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = first.page.getByRole('dialog', { name: 'Settings' });
  for (const [label, option] of [
    ['Theme', 'Dark'],
    ['Response position', 'Beside the request'],
  ] as const) {
    await dialog.getByLabel(label).click();
    await first.page.getByRole('option', { name: option }).click();
  }
  await dialog.getByRole('switch', { name: 'Save response bodies' }).click();
  await expect(first.page.locator('html')).toHaveClass(/dark/);
  await first.quit();

  const second = await launch();
  await second.pastGate('unlock');
  await expect(second.page.locator('html')).toHaveClass(/dark/);
  await expect(second.page.getByRole('button', { name: 'Put the response below the request' })).toBeVisible();
});

test('follows the application menu', async ({ postbox }) => {
  const choose = (label: string) =>
    postbox.app.evaluate(({ Menu }, wanted) => {
      const items = Menu.getApplicationMenu()!.items.flatMap((item) => item.submenu?.items ?? []);
      (items.find((item) => item.label === wanted)!.click as () => void)();
    }, label);
  const tabs = postbox.page.getByRole('tablist', { name: 'Open requests' }).getByRole('tab');
  await choose('New Request');
  await expect(tabs).toHaveCount(2);
  await choose('Close Request');
  await expect(tabs).toHaveCount(1);
  await choose('New Collection');
  await postbox.enterName('From the menu');
  await expect(postbox.row('From the menu')).toBeVisible();
  await choose('Save Request');
  await expect(postbox.page.getByRole('dialog', { name: 'Save the request' })).toBeVisible();
  await postbox.page.keyboard.press('Escape');
  await choose('Variables…');
  await expect(postbox.page.getByRole('dialog', { name: 'Variables' })).toBeVisible();
  await postbox.page.keyboard.press('Escape');
  await choose('Settings…');
  await expect(postbox.page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
});
