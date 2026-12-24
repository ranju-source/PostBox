import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron, expect, test as base, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { startTestServer, type TestServer } from '@postbox/test-server';

const root = path.join(import.meta.dirname, '..');

export const PASSPHRASE = 'correct horse battery';

/** One running copy of the app and the things a user does in it. */
export class Postbox {
  readonly app: ElectronApplication;
  readonly page: Page;
  readonly response: Locator;
  readonly summary: Locator;
  readonly url: Locator;
  log = '';

  constructor(app: ElectronApplication, page: Page) {
    this.app = app;
    this.page = page;
    this.response = page.getByRole('region', { name: 'Response' });
    this.summary = this.response.getByRole('group', { name: 'Response summary' });
    this.url = page.getByRole('textbox', { name: 'Request URL' });
    for (const stream of [app.process().stdout, app.process().stderr]) {
      stream?.on('data', (chunk: Buffer) => (this.log += chunk.toString()));
    }
    page.on('console', (message) => (this.log += `${message.text()}\n`));
  }

  /** Answers the question that appears on computers without a key store, such as CI. */
  async pastGate(choice: 'passphrase' | 'session' | 'unlock'): Promise<void> {
    const { page } = this;
    const gate = page.getByRole('heading', { name: /Choose how to protect|Unlock Postbox/ });
    await expect(gate.or(this.url)).toBeVisible({ timeout: 20_000 });
    if (await this.url.isVisible()) return;
    if (choice === 'session') {
      await page.getByRole('button', { name: 'Continue without saving secrets' }).click();
    } else if (choice === 'unlock') {
      await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
      await page.getByRole('button', { name: 'Unlock' }).click();
    } else {
      await page.getByLabel('New passphrase').fill(PASSPHRASE);
      await page.getByLabel('Repeat passphrase').fill(PASSPHRASE);
      await page.getByRole('button', { name: 'Protect secrets with this passphrase' }).click();
    }
    await expect(this.url).toBeVisible();
  }

  async chooseMethod(method: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Method' }).click();
    await this.page.getByRole('menuitem', { name: method, exact: true }).click();
  }

  async openSection(name: 'Params' | 'Headers' | 'Body' | 'Settings'): Promise<void> {
    await this.page
      .getByRole('region', { name: 'Request' })
      .getByRole('tab', { name: new RegExp(`^${name}`) })
      .click();
  }

  async typeIn(editor: string, text: string): Promise<void> {
    const group = this.page.getByRole('group', { name: editor });
    await group.locator('.view-lines').click();
    await this.page.keyboard.press('ControlOrMeta+A');
    await this.page.keyboard.insertText(text);
  }

  async send(): Promise<void> {
    await this.page.getByRole('button', { name: 'Send', exact: true }).click();
  }

  async get(url: string): Promise<void> {
    await this.url.fill(url);
    await this.send();
  }

  /** The text of an editor, joined across the lines it shows. */
  text(editor: string): Locator {
    return this.page.getByRole('group', { name: editor }).locator('.view-lines');
  }

  /** Makes the next file dialog return these paths without showing it. */
  async answerFileDialog(...paths: string[]): Promise<void> {
    await this.app.evaluate(({ dialog }, filePaths) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths });
      dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: filePaths[0]! });
    }, paths);
  }

  row(name: string): Locator {
    return this.page.getByRole('treeitem', { name, exact: true });
  }

  /** The names in the sidebar from top to bottom, each with its level in front. */
  async tree(): Promise<string[]> {
    const rows = await this.page.getByRole('treeitem').all();
    return Promise.all(
      rows.map(async (row) => `${await row.getAttribute('aria-level')} ${await row.getAttribute('aria-label')}`),
    );
  }

  /** Types into the name field that has just opened. */
  async enterName(name: string): Promise<void> {
    const field = this.page.locator('input[data-inline-name]');
    await expect(field).toBeFocused();
    await field.fill(name);
    await field.press('Enter');
    await expect(field).toBeHidden();
  }

  async addCollection(name: string): Promise<void> {
    await this.page.getByRole('button', { name: 'New collection' }).click();
    await this.enterName(name);
  }

  async addFolder(parent: string, name: string): Promise<void> {
    await this.fromMenu(parent, 'Add folder');
    await this.enterName(name);
  }

  async addRequest(parent: string, name: string, url?: string): Promise<void> {
    await this.fromMenu(parent, 'Add request');
    await this.enterName(name);
    if (url === undefined) return;
    await this.url.fill(url);
    await this.save();
  }

  async fromMenu(row: string, action: string): Promise<void> {
    await this.row(row).click({ button: 'right' });
    await this.page.getByRole('menuitem', { name: action }).click();
  }

  async save(): Promise<void> {
    await this.page.getByRole('button', { name: 'Save', exact: true }).click();
  }

  /** Opens the variables window at the globals, an environment or a collection. */
  async openVariables(place: string): Promise<Locator> {
    const window = this.page.getByRole('dialog', { name: 'Variables' });
    if (!(await window.isVisible())) await this.page.getByRole('button', { name: 'Variables', exact: true }).click();
    await window.getByRole('button', { name: new RegExp(`^${place}( In use)?$`) }).click();
    await expect(window.getByRole('region', { name: `Variables of ${place}` })).toBeVisible();
    return window;
  }

  async addEnvironment(name: string, variables: Record<string, string>): Promise<void> {
    const window = this.page.getByRole('dialog', { name: 'Variables' });
    if (!(await window.isVisible())) await this.page.getByRole('button', { name: 'Variables', exact: true }).click();
    await window.getByRole('button', { name: 'New environment' }).click();
    await this.enterName(name);
    await this.setVariables(variables);
    await this.page.keyboard.press('Escape');
    await expect(window).toBeHidden();
  }

  /** Fills the empty table of the open variables window. */
  async setVariables(variables: Record<string, string>): Promise<void> {
    for (const [index, [name, value]] of Object.entries(variables).entries()) {
      await this.page.getByLabel(`Variable ${index + 1} name`).fill(name);
      await this.page.getByLabel(`Variable ${index + 1} initial value`, { exact: true }).fill(value);
    }
  }

  async useEnvironment(name: string): Promise<void> {
    await this.page.getByRole('button', { name: /^Environment:/ }).click();
    await this.page.getByRole('menuitem', { name, exact: true }).click();
  }

  async showHistory(): Promise<void> {
    await this.page.getByRole('radio', { name: 'History' }).click();
  }

  async quit(): Promise<void> {
    const closed = this.app.waitForEvent('close');
    await this.app.evaluate(({ app }) => app.quit()).catch(() => undefined);
    await closed;
  }
}

interface Fixtures {
  server: TestServer;
  folder: string;
  launch: () => Promise<Postbox>;
  postbox: Postbox;
}

export const test = base.extend<Fixtures>({
  server: async ({}, use) => {
    const server = await startTestServer();
    await use(server);
    await server.close();
  },
  folder: async ({}, use) => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'postbox-e2e-'));
    await use(folder);
    rmSync(folder, { recursive: true, force: true });
  },
  launch: async ({ folder }, use) => {
    const running: Postbox[] = [];
    await use(async () => {
      const app = await _electron.launch({
        cwd: root,
        args: ['.'],
        env: { ...(process.env as Record<string, string>), POSTBOX_DATA_DIR: path.join(folder, 'data') },
      });
      const postbox = new Postbox(app, await app.firstWindow());
      running.push(postbox);
      return postbox;
    });
    for (const { app } of running) await app.close().catch(() => undefined);
  },
  postbox: async ({ launch }, use) => {
    const postbox = await launch();
    await postbox.pastGate('passphrase');
    await use(postbox);
  },
});

export { expect };
