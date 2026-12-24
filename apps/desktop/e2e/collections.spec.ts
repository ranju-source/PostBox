import { expect, test } from './fixtures.ts';

test('creates collections and folders with the buttons and with the right-click menu', async ({ postbox }) => {
  const { page } = postbox;
  await expect(page.getByText('Create one, then save requests into it')).toBeVisible();
  await postbox.addCollection('Shop');
  await page.getByRole('button', { name: 'Add a folder to Shop' }).click();
  await postbox.enterName('Orders');
  await postbox.addFolder('Orders', 'Returns');
  await postbox.row('Returns').hover();
  await page.getByRole('button', { name: 'Add a request to Returns' }).click();
  await postbox.enterName('Send it back');
  await expect(page.getByRole('navigation', { name: 'Location' })).toHaveText('ShopOrdersReturnsSend it back');
  expect(await postbox.tree()).toEqual(['1 Shop', '2 Orders', '3 Returns', '4 Send it back']);

  await page
    .getByRole('tree')
    .locator('..')
    .click({ button: 'right', position: { x: 100, y: 350 } });
  await page.getByRole('menuitem', { name: 'New collection' }).click();
  await postbox.enterName('Second');
  expect(await postbox.tree()).toContain('1 Second');
});

test('renames a request, a folder and a collection wherever their names are', async ({ postbox }) => {
  const { page } = postbox;
  await postbox.addCollection('Shop');
  await postbox.addFolder('Shop', 'Orders');
  await postbox.addRequest('Orders', 'List');

  await postbox.fromMenu('List', 'Rename');
  await postbox.enterName('List orders');
  await postbox.row('Orders').hover();
  await page.getByRole('button', { name: 'Rename Orders' }).click();
  await postbox.enterName('All orders');
  await postbox.row('Shop').focus();
  await page.keyboard.press('F2');
  await postbox.enterName('My shop');
  expect(await postbox.tree()).toEqual(['1 My shop', '2 All orders', '3 List orders']);

  const tab = page.getByRole('tab', { name: /^GET List orders/ });
  await tab.dblclick();
  await postbox.enterName('Every order');
  await expect(postbox.row('Every order')).toBeVisible();
  await page.getByRole('tab', { name: /^GET Every order/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await postbox.enterName('Orders 1');
  const location = page.getByRole('navigation', { name: 'Location' });
  await location.getByRole('button', { name: 'Rename the request Orders 1' }).click();
  await postbox.enterName('Orders 2');
  await location.getByRole('button', { name: 'Rename the folder All orders' }).click();
  await postbox.enterName('Orders folder');
  await location.getByRole('button', { name: 'Rename the collection My shop' }).click();
  await postbox.enterName('Shop again');
  expect(await postbox.tree()).toEqual(['1 Shop again', '2 Orders folder', '3 Orders 2']);

  await postbox.fromMenu('Orders 2', 'Rename');
  await page.keyboard.type('dropped');
  await page.keyboard.press('Escape');
  await postbox.fromMenu('Orders 2', 'Rename');
  await page.locator('input[data-inline-name]').fill('  ');
  await page.keyboard.press('Enter');
  await expect(postbox.row('Orders 2')).toBeVisible();
});

test('moves things by dragging and with the menu, and keeps the order after a restart', async ({ launch }) => {
  const first = await launch();
  await first.pastGate('passphrase');
  const { page } = first;
  await first.addCollection('A');
  for (const name of ['One', 'Two', 'Three']) await first.addFolder('A', name);
  await first.addRequest('One', 'Inside');
  await first.addCollection('B');

  // Onto the middle of a folder, onto the upper edge of a folder, and onto a collection.
  await first.row('One').dragTo(first.row('Three'));
  await expect.poll(() => first.tree()).toEqual(['1 A', '2 Two', '2 Three', '3 One', '4 Inside', '1 B']);
  await first.row('Three').dragTo(first.row('Two'), { targetPosition: { x: 60, y: 2 } });
  await expect.poll(() => first.tree()).toEqual(['1 A', '2 Three', '3 One', '4 Inside', '2 Two', '1 B']);
  await first.row('Two').dragTo(first.row('B'));
  await expect.poll(() => first.tree()).toEqual(['1 A', '2 Three', '3 One', '4 Inside', '1 B', '2 Two']);
  await first.row('B').dragTo(first.row('A'), { targetPosition: { x: 60, y: 2 } });
  await expect.poll(() => first.tree()).toEqual(['1 B', '2 Two', '1 A', '2 Three', '3 One', '4 Inside']);

  // A folder does not go into a folder inside it.
  await first.row('Three').dragTo(first.row('One'));
  await first.fromMenu('Three', 'Move to…');
  const dialog = page.getByRole('dialog', { name: /Move/ });
  await expect(dialog.getByRole('radio', { name: 'Two' })).toBeVisible();
  await expect(dialog.getByRole('radio', { name: /One|Three/ })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Move here' })).toBeDisabled();
  await dialog.getByRole('radio', { name: 'Two' }).click();
  await dialog.getByRole('button', { name: 'Move here' }).click();
  const moved = ['1 B', '2 Two', '3 Three', '4 One', '5 Inside', '1 A'];
  await expect.poll(() => first.tree()).toEqual(moved);
  await first.quit();

  const second = await launch();
  await second.pastGate('unlock');
  await expect.poll(() => second.tree()).toEqual(moved);
});

test('duplicates with everything inside, and deletes after a question', async ({ postbox, server }) => {
  const { page } = postbox;
  await postbox.addCollection('Shop');
  await postbox.addFolder('Shop', 'Orders');
  await postbox.addRequest('Orders', 'List', `${server.url}/json?copy=1`);
  await postbox.send();
  await expect(postbox.summary).toContainText('200');
  await postbox.fromMenu('Orders', 'Duplicate');
  await expect.poll(() => postbox.tree()).toEqual(['1 Shop', '2 Orders', '3 List', '2 Orders copy', '3 List']);

  await postbox.fromMenu('Shop', 'Delete…');
  const question = page.getByRole('alertdialog', { name: 'Delete “Shop”?' });
  await expect(question).toContainText('2 folders, 2 requests, and its variables');
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(postbox.row('Shop')).toBeVisible();
  await postbox.row('Shop').press('Delete');
  await question.getByRole('button', { name: 'Delete' }).click();
  await expect(postbox.row('Shop')).toBeHidden();

  await expect(postbox.url).toHaveValue(`${server.url}/json?copy=1`);
  await expect(page.getByText('Not in a collection')).toBeVisible();
  await postbox.showHistory();
  await expect(page.getByRole('navigation', { name: 'History' })).toContainText('/json');
});

test('saves a request, marks unsaved changes and asks before they are lost', async ({ postbox, server }) => {
  const { page } = postbox;
  await postbox.url.fill(`${server.url}/json`);
  await page.keyboard.press('ControlOrMeta+S');
  // Playwright's keys do not reach the application menu, so the button is used as well.
  await postbox.save();
  const dialog = page.getByRole('dialog', { name: 'Save the request' });
  await expect(dialog.getByLabel('Request name')).toHaveValue('json');
  await dialog.getByLabel('Request name').fill('Read JSON');
  await dialog.getByLabel('Name of the new collection').fill('Examples');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(postbox.row('Read JSON')).toHaveAttribute('aria-selected', 'true');
  expect(await postbox.tree()).toEqual(['1 Examples', '2 Read JSON']);

  const saved = page.getByRole('tab', { name: 'GET Read JSON', exact: true });
  const changed = page.getByRole('tab', { name: 'GET Read JSON, unsaved changes' });
  await expect(saved).toBeVisible();
  await postbox.url.fill(`${server.url}/json?v=2`);
  await expect(changed).toBeVisible();
  await postbox.url.fill(`${server.url}/json`);
  await expect(saved).toBeVisible();
  await postbox.url.fill(`${server.url}/json?v=2`);
  await postbox.save();
  await expect(saved).toBeVisible();

  const question = page.getByRole('dialog', { name: 'Save the changes to “Read JSON”?' });
  const close = page.getByRole('button', { name: 'Close Read JSON' });
  await postbox.url.fill(`${server.url}/json?v=3`);
  await close.click();
  await question.getByRole('button', { name: 'Cancel' }).click();
  await close.click();
  await question.getByRole('button', { name: 'Do not save' }).click();
  await postbox.row('Read JSON').click();
  await expect(postbox.url).toHaveValue(`${server.url}/json?v=2`);
  await postbox.url.fill(`${server.url}/json?v=4`);
  await close.click();
  await question.getByRole('button', { name: 'Save', exact: true }).click();
  await postbox.row('Read JSON').click();
  await expect(postbox.url).toHaveValue(`${server.url}/json?v=4`);
  await expect(saved).toBeVisible();
});
