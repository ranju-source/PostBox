import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from './fixtures.ts';

test('sends JSON and shows the formatted answer with its status, time and size', async ({ postbox, server }) => {
  await postbox.chooseMethod('POST');
  await postbox.url.fill(`${server.url}/echo`);
  await postbox.openSection('Body');
  await postbox.page.getByRole('radio', { name: 'Raw' }).click();
  await postbox.typeIn('Request body', '{"parcel":"A-1","weight":2.50}');
  await postbox.send();

  await expect(postbox.summary).toContainText('200 OK');
  await expect(postbox.summary).toContainText(/\d+(\.\d+)? ms/);
  await expect(postbox.summary).toContainText(/\d+(\.\d+)? (B|KB)/);
  await expect(postbox.text('Response body')).toContainText(/"method":\s"POST"/);
  expect(server.requests.at(-1)?.headers['content-type']).toBe('application/json');

  await postbox.response.getByRole('radio', { name: 'Raw' }).click();
  await expect(postbox.text('Response body')).toContainText('{"method":"POST"');
});

test('keeps the address and the parameter table in step', async ({ postbox, server }) => {
  const { page, url } = postbox;
  await url.fill(`${server.url}/echo?a=1`);
  await expect(page.getByLabel('Query parameter 1 name')).toHaveValue('a');
  await page.getByLabel('Query parameter 2 name').fill('b');
  await page.getByLabel('Query parameter 2 value').fill('two words');
  await expect(url).toHaveValue(/\?a=1&b=two( |%20|\+)words$/);
  await page.getByLabel('Send Query parameter 1').click();
  await postbox.send();
  await expect(postbox.summary).toContainText('200');
  expect(server.requests.at(-1)?.url).toMatch(/^\/echo\?b=two(%20|\+)words$/);
});

test('fills path variables', async ({ postbox, server }) => {
  await postbox.url.fill(`${server.url}/status/:code`);
  await postbox.page.getByLabel('Path variable 1 value').fill('418');
  await postbox.send();
  await expect(postbox.summary).toContainText('418');
});

test('sends a custom method', async ({ postbox, server }) => {
  await postbox.page.getByRole('button', { name: 'Method' }).click();
  await postbox.page.getByLabel('Custom method').fill('PURGE');
  await postbox.page.getByLabel('Custom method').press('Enter');
  await postbox.get(`${server.url}/echo`);
  await expect(postbox.summary).toContainText('200');
  expect(server.requests.at(-1)?.method).toBe('PURGE');
});

test('explains a connection failure', async ({ postbox }) => {
  await postbox.get('http://127.0.0.1:9/');
  await expect(postbox.response.getByRole('alert')).toContainText(/ECONNREFUSED/);
});

test('sends form data with a file unchanged', async ({ postbox, server, folder }) => {
  const file = path.join(import.meta.dirname, '../build/icon.png');
  const { page } = postbox;
  await postbox.chooseMethod('POST');
  await postbox.url.fill(`${server.url}/upload`);
  await postbox.openSection('Body');
  await page.getByRole('radio', { name: 'Form data' }).click();
  await page.getByLabel('Form field 1 name').fill('note');
  await page.getByLabel('Form field 1 value').fill('hello');
  await postbox.answerFileDialog(file);
  await page.getByRole('button', { name: 'Attach files to a new field' }).click();
  await expect(page.getByText('icon.png')).toBeVisible();
  await postbox.send();
  await expect(postbox.summary).toContainText('200');

  const saved = path.join(folder, 'upload.json');
  await postbox.answerFileDialog(saved);
  await postbox.response.getByRole('button', { name: 'Save to a file' }).click();
  await expect(page.getByText(`Saved to ${saved}`)).toBeVisible();
  const answer = JSON.parse(readFileSync(saved, 'utf8')) as {
    parts: { type: string; value?: string; sha256?: string }[];
  };
  expect(answer.parts[0]).toMatchObject({ type: 'field', value: 'hello' });
  expect(answer.parts[1]).toMatchObject({
    type: 'file',
    sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
  });
});

test('refuses a self-signed server until the check is turned off', async ({ postbox, server }) => {
  await postbox.get(`${server.httpsUrl}/json`);
  await expect(postbox.response.getByRole('alert')).toContainText(/certificate/i);
  await postbox.openSection('Settings');
  await postbox.page.getByRole('switch', { name: 'Verify SSL certificate' }).click();
  await postbox.send();
  await expect(postbox.summary).toContainText('200 OK');
});

test('stops a slow request at once', async ({ postbox, server }) => {
  await postbox.get(`${server.url}/slow?ms=30000`);
  await expect(postbox.response.getByRole('status')).toContainText('Waiting for the response');
  await expect.poll(() => server.requests.length).toBe(1);
  const before = Date.now();
  await postbox.page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(postbox.response.getByRole('alert')).toContainText(/cancel/i);
  expect(Date.now() - before).toBeLessThan(2000);
  await expect.poll(() => server.aborted.length).toBe(1);
  await postbox.showHistory();
  await expect(postbox.page.getByRole('button', { name: /slow.*cancelled/ })).toBeVisible();
});

test('stops at the time limit', async ({ postbox, server }) => {
  await postbox.openSection('Settings');
  const limit = postbox.page.getByLabel('Time limit in milliseconds');
  await limit.fill('300');
  await limit.press('Tab');
  await postbox.get(`${server.url}/slow?ms=30000`);
  await expect(postbox.response.getByRole('alert')).toContainText(/time|limit/i);
});

test('shows binary answers as bytes and images as a picture', async ({ postbox, server }) => {
  await postbox.get(`${server.url}/binary`);
  await expect(postbox.text('Response bytes')).toContainText('00000000');
  await postbox.get(`${server.url}/image`);
  const image = postbox.response.getByRole('img', { name: 'Response' });
  await expect(image).toBeVisible();
  expect(await image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
});

test('shows a large answer in parts', async ({ postbox, server }) => {
  await postbox.get(`${server.url}/large?bytes=5000000`);
  await expect(postbox.response.getByText(/Showing the first/)).toBeVisible();
  await postbox.response.getByRole('button', { name: 'Show everything' }).click();
  await expect(postbox.response.getByText(/Showing the first/)).toBeHidden();
});
