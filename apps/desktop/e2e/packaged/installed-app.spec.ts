import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';
import { startTestServer } from '@postbox/test-server';

const PASSPHRASE = 'packaged app passphrase';

/** `POSTBOX_APP` points at an installed copy. Without it, the unpacked build in `release` is used. */
function findApp(): string {
  const given = process.env['POSTBOX_APP'];
  if (given) return given;
  const release = path.join(import.meta.dirname, '../../release');
  const names = {
    linux: ['linux-unpacked/postbox', 'linux-arm64-unpacked/postbox'],
    win32: ['win-unpacked/Postbox.exe', 'win-arm64-unpacked/Postbox.exe'],
    darwin: ['mac-arm64', 'mac'].map((folder) => `${folder}/Postbox.app/Contents/MacOS/Postbox`),
  }[process.platform as 'linux' | 'win32' | 'darwin'];
  const found = names.map((name) => path.join(release, name)).find((file) => existsSync(file));
  if (!found) throw new Error('No packaged app. Run "npm run package" first.');
  return found;
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  return port;
}

interface Running {
  page: Page;
  quit: () => Promise<void>;
}

const started: ChildProcess[] = [];

/** The packaged app accepts no Node debugger, so this drives its window like a browser. */
async function launch(dataFolder: string): Promise<Running> {
  const port = await freePort();
  const child = spawn(findApp(), [`--remote-debugging-port=${port}`], {
    env: { ...process.env, POSTBOX_DATA_DIR: dataFolder },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  started.push(child);
  const exited = once(child, 'exit');
  let failure = '';
  await expect
    .poll(
      () =>
        fetch(`http://127.0.0.1:${port}/json/version`).then(
          (answer) => answer.ok,
          (error: unknown) => {
            failure = String(error);
            return false;
          },
        ),
      { timeout: 60_000, message: `the app did not start: ${failure}` },
    )
    .toBe(true);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0]!;
  await expect.poll(() => context.pages().length, { timeout: 30_000 }).toBeGreaterThan(0);
  const page = context.pages()[0]!;
  return {
    page,
    quit: async () => {
      await page.evaluate(() => window.close());
      // On a Mac, closing the window leaves the app running.
      if (process.platform === 'darwin') setTimeout(() => child.kill('SIGTERM'), 3000);
      await exited;
    },
  };
}

async function openWorkspace(page: Page): Promise<string> {
  const url = page.getByRole('textbox', { name: 'Request URL' });
  const setup = page.getByLabel('New passphrase');
  const unlock = page.getByLabel('Passphrase', { exact: true });
  await expect(url.or(setup).or(unlock)).toBeVisible({ timeout: 60_000 });
  let protection = "the system's key store";
  if (await setup.isVisible()) {
    protection = 'a passphrase';
    await setup.fill(PASSPHRASE);
    await page.getByLabel('Repeat passphrase').fill(PASSPHRASE);
    await page.getByRole('button', { name: 'Protect secrets with this passphrase' }).click();
  } else if (await unlock.isVisible()) {
    protection = 'a passphrase';
    await unlock.fill(PASSPHRASE);
    await page.getByRole('button', { name: 'Unlock' }).click();
  }
  await expect(url).toBeVisible();
  return protection;
}

test.afterEach(() => {
  for (const child of started) if (child.exitCode === null) child.kill('SIGKILL');
});

test('the packaged app loads SQLite, sends a request and keeps it after a restart', async () => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'postbox-packaged-'));
  const server = await startTestServer();
  try {
    const first = await launch(folder);
    const protection = await openWorkspace(first.page);
    const { page } = first;
    await page.getByRole('tab', { name: 'Headers' }).click();
    await page.getByLabel('Header 1 name').fill('Authorization');
    await page.getByLabel('Header 1 value').fill('Bearer packaged-token');
    await page.getByRole('textbox', { name: 'Request URL' }).fill(`${server.url}/json`);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('group', { name: 'Response summary' })).toContainText('200 OK');
    await expect(page.getByRole('group', { name: 'Response body' })).toContainText('postbox-test-server');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByLabel('Request name').fill('Packaged request');
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('treeitem', { name: 'Packaged request' })).toBeVisible();

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const about = page.getByRole('dialog', { name: 'Settings' }).locator('dl');
    await expect(about).toContainText(/SQLite\s*3\.\d+\.\d+/);
    const sqlite = /SQLite\s*(3\.\d+\.\d+)/.exec(await about.innerText())![1];
    expect(readdirSync(folder)).toContain('postbox.sqlite');
    await page.keyboard.press('Escape');
    await first.quit();

    const second = await launch(folder);
    await openWorkspace(second.page);
    await expect(second.page.getByRole('treeitem', { name: 'Packaged request' })).toBeVisible();
    await second.page.getByRole('radio', { name: 'History' }).click();
    await expect(second.page.getByRole('navigation', { name: 'History' })).toContainText('/json');
    await expect(second.page.getByRole('textbox', { name: 'Request URL' })).toHaveValue(`${server.url}/json`);
    await second.page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect
      .poll(() => server.requests.map(({ method, url }) => `${method} ${url}`))
      .toEqual(['GET /json', 'GET /json']);
    expect(server.requests[1]?.headers['authorization']).toBe('Bearer packaged-token');
    await second.quit();

    console.log(
      `Packaged app on ${process.platform} ${process.arch}: SQLite ${sqlite} loaded, ` +
        `history, tab, saved request and secret kept after a restart, secrets protected by ${protection}.`,
    );
  } finally {
    await server.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
