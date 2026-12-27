import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, address, catchMenu, open, openPrivate, pressInPage, pressMouse, shownPages, tabs, test, waitForPage } from './app.ts';

const page = (title: string, body = '') => `<!doctype html><title>${title}</title><style>body{margin:0}a{display:block;height:60px}</style>${body}`;
const frame = (ui: Page) => ui.getByRole('region', { name: 'Link preview' });
const altClick = (app: Parameters<typeof pressMouse>[0], part: string, y = 20) => pressMouse(app, part, 20, y, ['alt']);

test.beforeEach(({ site }) => {
  site.pages.set('/a', page('A', '<a href="/target">target</a><a href="/second"><b>second</b></a><a href="javascript:document.title=1">js</a><a href="/file" id="file">file</a>'));
  site.pages.set('/target', page('Target', '<a href="/second">second</a>'));
  site.pages.set('/second', page('Second'));
  site.pages.set('/file', (_request, response) => response.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="a.zip"' }).end('zip'));
});

test('Alt and a click show the link over the page, with its true address, and Escape puts it away', async ({ launch, site }) => {
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('A');
  const whole = (await shownPages(app))['/a']!;
  await altClick(app, '/a');
  await expect(frame(ui)).toBeVisible();
  await expect(frame(ui)).toContainText(new URL(site.url).host);
  await expect(address(ui)).toHaveValue(`${site.url}/target`);
  await expect(tabs(ui)).toHaveCount(1);
  await expect(activeTab(ui)).toHaveText('A');
  await expect.poll(async () => Object.keys(await shownPages(app)).sort()).toEqual(['/a', '/target']);
  const { '/a': below, '/target': over } = await shownPages(app);
  expect(below).toEqual(whole);
  expect(over!.x).toBeGreaterThan(whole.x);
  expect(over!.x + over!.width).toBeLessThan(whole.x + whole.width);
  expect(over!.y + over!.height).toBeLessThan(whole.y + whole.height);
  const card = (await frame(ui).boundingBox())!;
  expect(over!.x).toBeGreaterThanOrEqual(card.x);
  expect(over!.x + over!.width).toBeLessThanOrEqual(card.x + card.width);
  expect(over!.y + over!.height).toBeLessThanOrEqual(card.y + card.height);
  const order = await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.contentView.children.map((child) => new URL((child as Electron.WebContentsView).webContents.getURL()).pathname));
  expect(order).toEqual(['/a', '/index.html', '/target']);

  await pressInPage(app, '/target', 'Escape');
  await expect(frame(ui)).toBeHidden();
  await expect(address(ui)).toHaveValue(`${site.url}/a`);
  await expect.poll(async () => Object.keys(await shownPages(app))).toEqual(['/a']);
  await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((contents) => contents.getURL().endsWith('/target')).length)).toBe(0);
  expect(await app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL())).toBe(`${site.url}/a`);
});

test('the menu offers it, and the page becomes a tab or a half of the split view', async ({ launch, site }) => {
  const { app, ui } = await launch();
  const menu = await catchMenu(app);
  await open(ui, `${site.url}/a`);
  const web = await waitForPage(app, (url) => url.endsWith('/a'));
  await web.click('a', { button: 'right' });
  await menu.pick('Preview link');
  await expect(frame(ui)).toBeVisible();
  await ui.getByRole('button', { name: 'Open as tab' }).click();
  await expect(frame(ui)).toBeHidden();
  await expect(tabs(ui)).toHaveText(['A', 'Target']);
  await expect(activeTab(ui)).toHaveText('Target');
  await tabs(ui).first().click();
  await altClick(app, '/a', 80);
  await expect(address(ui)).toHaveValue(`${site.url}/second`);
  await frame(ui).getByRole('button', { name: 'Open in Split View' }).click();
  await expect(tabs(ui)).toHaveText(['A', 'Second', 'Target']);
  await expect.poll(async () => Object.keys(await shownPages(app)).sort()).toEqual(['/a', '/second']);
  expect(site.requests.filter((url) => url === '/second')).toHaveLength(1);
});

test('it stays with its tab, takes its own commands and closes with Ctrl+W or a click beside it', async ({ launch, site }) => {
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('A');
  await altClick(app, '/a');
  await expect(address(ui)).toHaveValue(`${site.url}/target`);
  await altClick(app, '/target');
  await expect(address(ui)).toHaveValue(`${site.url}/second`);
  await expect(tabs(ui)).toHaveCount(1);
  await ui.getByRole('button', { name: 'Back' }).click();
  await expect(address(ui)).toHaveValue(`${site.url}/target`);
  await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
  await expect(frame(ui)).toBeHidden();
  await expect(tabs(ui)).toHaveCount(2);
  expect(await shownPages(app)).toEqual({});
  await tabs(ui).first().click();
  await expect(frame(ui)).toBeVisible();
  await expect(address(ui)).toHaveValue(`${site.url}/target`);
  await pressInPage(app, '/target', 'W', ['control']);
  await expect(frame(ui)).toBeHidden();
  await expect(tabs(ui)).toHaveCount(2);
  await altClick(app, '/a');
  await expect(frame(ui)).toBeVisible();
  const stage = (await ui.locator('#stage').boundingBox())!;
  await ui.mouse.click(stage.x + 8, stage.y + 200);
  await expect(frame(ui)).toBeHidden();
  await altClick(app, '/a');
  await frame(ui).getByRole('button', { name: 'Close preview' }).click();
  await expect(frame(ui)).toBeHidden();
});

test('a page in it cannot show the address of a site that has not answered', async ({ launch, site }) => {
  site.pages.set('/target', page('Target', '<a href="/bank">bank</a>'));
  site.pages.set('/bank', () => undefined);
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('A');
  await altClick(app, '/a');
  await expect(address(ui)).toHaveValue(`${site.url}/target`);
  await waitForPage(app, (url) => url.endsWith('/target'));
  await altClick(app, '/target');
  await expect.poll(() => site.requests.includes('/bank')).toBe(true);
  await ui.waitForTimeout(600);
  await expect(address(ui)).toHaveValue(`${site.url}/target`);
  await expect(frame(ui)).toContainText('127.0.0.1');
});

test('unsaved text in it is asked about, also when its tab closes', async ({ launch, site }) => {
  site.pages.set('/target', page('Target', '<textarea style="width:300px;height:200px"></textarea><script>addEventListener("beforeunload", (event) => document.querySelector("textarea").value && event.preventDefault())</script>'));
  const { app, ui } = await launch();
  await app.evaluate(({ dialog }) => {
    const state = globalThis as unknown as { asked: string[]; answer: number };
    state.asked = [];
    state.answer = 1;
    dialog.showMessageBoxSync = ((_window: unknown, { message }: { message: string }) => (state.asked.push(message), state.answer)) as unknown as typeof dialog.showMessageBoxSync;
  });
  const asked = () => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked.length);
  await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('A');
  await altClick(app, '/a');
  const over = await waitForPage(app, (url) => url.endsWith('/target'));
  await over.locator('textarea').pressSequentially('note');
  await pressInPage(app, '/target', 'Escape');
  await expect.poll(asked).toBe(1);
  await expect(frame(ui)).toBeVisible();
  await ui.getByRole('button', { name: 'Close tab A', exact: true }).click();
  await expect.poll(asked).toBe(2);
  await expect(activeTab(ui)).toHaveText('Target');
  await expect(tabs(ui)).toHaveCount(2);
  expect(await over.locator('textarea').inputValue()).toBe('note');
  await app.evaluate(() => { (globalThis as unknown as { answer: number }).answer = 0; });
  await ui.getByRole('button', { name: 'Close tab Target', exact: true }).click();
  await expect(tabs(ui)).toHaveCount(1);
});

test('a page cannot open it by itself, and only web links get in', async ({ launch, site }) => {
  site.pages.set('/evil', page('Evil', `<a href="/target">target</a><a href="file:///C:/Windows/win.ini">file</a><a href="javascript:document.title='js'">js</a><a href="mellow://app/index.html">m</a><script>
    setInterval(() => document.querySelector('a').dispatchEvent(new MouseEvent('click', { altKey: true, bubbles: true, cancelable: true })), 100);
    document.querySelector('a').addEventListener('click', (event) => { if (!event.isTrusted) event.preventDefault(); });
  </script>`));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/evil`);
  await expect(activeTab(ui)).toHaveText('Evil');
  await ui.waitForTimeout(600);
  for (const y of [80, 140, 200]) await altClick(app, '/evil', y);
  await ui.waitForTimeout(400);
  await expect(frame(ui)).toBeHidden();
  await expect(tabs(ui)).toHaveCount(1);
  expect(site.requests).not.toContain('/target');
  const glances = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().length);
  const before = await glances();
  await app.evaluate(({ webContents }) => {
    const target = webContents.getAllWebContents().find((contents) => contents.getURL().endsWith('/evil'))!;
    for (const value of ['file:///C:/x', 'mellow://app/', 5, null, `https://a.pl/${'x'.repeat(33_000)}`]) target.ipc.emit('glance', { sender: target }, value);
  });
  await ui.waitForTimeout(200);
  expect(await glances()).toBe(before);
  await altClick(app, '/evil');
  await expect(address(ui)).toHaveValue(`${site.url}/target`);
});

test('a download, an error and a dangerous page behave in it as in a tab', async ({ launch, site, userData }) => {
  site.pages.set('/a', page('A', '<a href="/file">file</a><a href="http://127.0.0.1:1/">nothing</a>'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('A');
  await altClick(app, '/a');
  await expect.poll(() => readFile(path.join(userData, 'Downloads', 'a.zip'), 'utf8').catch(() => '')).toBe('zip');
  await expect(frame(ui)).toBeHidden();
  await expect(tabs(ui)).toHaveCount(1);
  await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().length)).toBe(2);
  await address(ui).focus();
  await altClick(app, '/a', 80);
  await expect(ui.locator('#error')).toBeVisible();
  const main = (await ui.locator('main').boundingBox())!;
  const card = (await frame(ui).boundingBox())!;
  expect(main.x).toBeGreaterThan(card.x);
  expect(main.y).toBeGreaterThan(card.y + 30);
  expect(Object.keys(await shownPages(app))).toEqual(['/a']);
  await ui.keyboard.press('Escape');
  await expect(frame(ui)).toBeHidden();
});

test('it isolates the page like a tab, works privately and is not restored', async ({ launch, site, userData }) => {
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('A');
  await altClick(app, '/a');
  const over = await waitForPage(app, (url) => url.endsWith('/target'));
  expect(await over.evaluate(() => [typeof (globalThis as { require?: unknown }).require, typeof (globalThis as { mellow?: unknown }).mellow, window.opener])).toEqual(['undefined', 'undefined', null]);
  const secret = await openPrivate(app, ui);
  await open(secret, `${site.url}/a`);
  await expect(activeTab(secret)).toHaveText('A');
  await app.close();
  expect(JSON.parse(await readFile(path.join(userData, 'session.json'), 'utf8')).tabs.map(({ url }: { url: string }) => url)).toEqual([`${site.url}/a`]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`the preview frame is accessible in the ${theme} theme`, async ({ launch, site }) => {
    const { app, ui } = await launch();
    await ui.evaluate((name) => mellow.send({ type: 'set-theme', theme: name }), theme);
    await open(ui, `${site.url}/a`);
    await expect(activeTab(ui)).toHaveText('A');
    await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(300, 300));
    await altClick(app, '/a');
    await expect(frame(ui)).toBeVisible();
    expect((await new AxeBuilder({ page: ui }).setLegacyMode().analyze()).violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
    const card = (await frame(ui).boundingBox())!;
    for (const button of await frame(ui).getByRole('button').all()) {
      const box = (await button.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width);
    }
  });
}
