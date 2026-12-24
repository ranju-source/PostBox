import { expect, test } from './fixtures.ts';

const beacons = (server: { requests: { url: string }[] }) =>
  server.requests.map((request) => request.url).filter((url) => url.startsWith('/beacon') || url === '/style.css');

test('previews a hostile page without running it or loading anything', async ({ postbox, server }) => {
  await postbox.get(`${server.url}/html`);
  await postbox.response.getByRole('radio', { name: 'Preview' }).click();
  const page = postbox.page.frameLocator('iframe[title="Preview"]');
  await expect(page.getByRole('heading', { name: 'Preview test page' })).toBeVisible();
  await expect(page.locator('#script-status')).toHaveText('Scripts did not run.');
  await page.locator('#link').click();
  await page.locator('#popup').click();
  await page.locator('#submit').click();
  await expect(page.locator('#title')).toBeVisible();
  await postbox.page.waitForTimeout(2000); // Longer than the page's own refresh.
  expect(beacons(server)).toEqual([]);
  expect(postbox.app.windows()).toHaveLength(1);
  await expect(postbox.url).toBeVisible();
});

test('loads only images and styles when the user asks for them', async ({ postbox, server }) => {
  await postbox.get(`${server.url}/html`);
  await postbox.response.getByRole('radio', { name: 'Preview' }).click();
  await postbox.response.getByRole('button', { name: 'Load remote images and styles' }).click();
  await expect.poll(() => beacons(server).sort()).toEqual(['/beacon/image', '/style.css']);
  await postbox.page.waitForTimeout(1500);
  expect(beacons(server).sort()).toEqual(['/beacon/image', '/style.css']);
  const page = postbox.page.frameLocator('iframe[title="Preview"]');
  await expect(page.locator('#script-status')).toHaveText('Scripts did not run.');
});

test('gives the window no access to Node, Electron or the network', async ({ postbox, server }) => {
  const seen = await postbox.page.evaluate(async (url) => {
    const scope = globalThis as unknown as Record<string, unknown>;
    return {
      globals: ['require', 'process', 'module', 'Buffer', 'electron', 'ipcRenderer'].filter((name) => name in scope),
      fetch: await fetch(url).then(
        () => 'allowed',
        () => 'blocked',
      ),
      popup: window.open(url) === null ? 'blocked' : 'allowed',
      inline: (() => {
        const script = document.createElement('script');
        script.textContent = 'window.inlineRan = true';
        document.body.append(script);
        return 'inlineRan' in scope;
      })(),
    };
  }, `${server.url}/beacon/fetch`);
  expect(seen).toEqual({ globals: [], fetch: 'blocked', popup: 'blocked', inline: false });
  expect(server.requests).toHaveLength(0);

  const preferences = await postbox.app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]!.webContents as unknown as {
      getLastWebPreferences(): Record<string, unknown>;
    };
    const { contextIsolation, nodeIntegration, sandbox, webSecurity } = contents.getLastWebPreferences();
    return { contextIsolation, nodeIntegration, sandbox, webSecurity };
  });
  expect(preferences).toEqual({ contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true });
});

test('hides secrets in the headers, console and logs', async ({ postbox, server }) => {
  const token = 'tok-2b81-visible-nowhere';
  const { page } = postbox;
  await postbox.openSection('Headers');
  await page.getByLabel('Header 1 name').fill('Authorization');
  await page.getByLabel('Header 1 value').fill(token);
  await expect(page.getByLabel('Header 1 value', { exact: true })).toHaveAttribute('type', 'password');
  await postbox.get(`${server.url}/cookies/set?sid=cookie-secret-77`);
  await expect(postbox.summary).toContainText('200');

  await page.getByRole('button', { name: 'Show console' }).click();
  const consoleDrawer = page.getByRole('region', { name: 'Console' });
  await consoleDrawer.getByRole('button', { name: /GET/ }).click();
  await expect(consoleDrawer).toContainText(/authorization: ••••••/i);
  await expect(consoleDrawer).toContainText(/set-cookie: sid=••••••/i);
  await expect(consoleDrawer).not.toContainText(token);

  await postbox.response.getByRole('tab', { name: /Headers/ }).click();
  await expect(postbox.response).not.toContainText('cookie-secret-77');
  await postbox.response.getByRole('button', { name: 'Show set-cookie' }).click();
  await expect(postbox.response).toContainText('cookie-secret-77');
  expect(postbox.log).not.toContain(token);
});
