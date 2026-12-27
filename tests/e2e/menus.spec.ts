import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, address, catchMenu, open, openPrivate, tabs, test } from './app.ts';

const page = (title: string) => `<!doctype html><title>${title}</title>${title}`;
const newTab = (ui: Page) => ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
const clipboardText = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { copied?: string }).copied);
const answers = (app: ElectronApplication, response: number) => app.evaluate(({ dialog }, answer) => {
  const state = globalThis as unknown as { asked: string[] };
  state.asked = [];
  dialog.showMessageBox = (async (_window: unknown, { message }: { message: string }) => (state.asked.push(message), { response: answer, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
}, response);
const asked = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);

test.beforeEach(async ({ site, userData }) => {
  for (const name of ['a', 'b', 'c', 'd']) site.pages.set(`/${name}`, page(name.toUpperCase()));
  const mark = (name: string, folder?: string[]) => ({ url: `${site.url}/${name}`, title: `Page ${name}`, favicon: '', ...(folder && { folder }) });
  await writeFile(path.join(userData, 'bookmarks.json'), JSON.stringify([mark('a'), mark('b', ['Work']), mark('c', ['Work', 'Old']), mark('d', ['Home'])]));
});

test('a tab is duplicated with its history, and the others close at once', async ({ launch, site }) => {
  const { app, ui } = await launch();
  const menu = await catchMenu(app);
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('A');
  await open(ui, `${site.url}/b`);
  await expect(activeTab(ui)).toHaveText('B');
  await menu.choose(ui, 'B', 'Duplicate tab');
  await expect(tabs(ui)).toHaveText(['B', 'B']);
  await expect(tabs(ui).last().locator('[aria-current]')).toBeVisible();
  await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((contents) => contents.getURL().endsWith('/b') && !contents.isLoading()).length)).toBe(2);
  await ui.getByRole('button', { name: 'Back' }).click();
  await expect(tabs(ui)).toHaveText(['B', 'A']);
  await newTab(ui);
  await open(ui, `${site.url}/c`);
  await expect(activeTab(ui)).toHaveText('C');
  await menu.choose(ui, 'C', 'Pin tab');
  await menu.choose(ui, 'A', 'Close other tabs');
  await expect(tabs(ui)).toHaveText(['C', 'A']);
  await expect(activeTab(ui)).toHaveText('A');
  await menu.openOn(tabs(ui).last());
  expect(await menu.labels()).toContain('(Close other tabs)');
});

test('a site is kept awake from the tab menu, but not in a private window', async ({ launch, site }) => {
  const { app, ui } = await launch();
  const menu = await catchMenu(app);
  await menu.openOn(tabs(ui).first());
  expect(await menu.labels()).toEqual(expect.arrayContaining(['(Duplicate tab)', '(Never put this site to sleep)']));
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('A');
  await menu.choose(ui, 'A', 'Never put this site to sleep');
  await menu.openOn(tabs(ui).first());
  await expect.poll(menu.labels).toContain('+Never put this site to sleep');
  await menu.pick('Never put this site to sleep');
  await expect.poll(async () => { await menu.openOn(tabs(ui).first()); return menu.labels(); }).toContain('Never put this site to sleep');
  const secret = await openPrivate(app, ui);
  await open(secret, `${site.url}/a`);
  await expect(activeTab(secret)).toHaveText('A');
  await menu.openOn(tabs(secret).first());
  expect((await menu.labels())!.join()).not.toContain('Never put this site to sleep');
});

test('a bookmark opens, is copied, edited and removed from its menu', async ({ launch, site }) => {
  const { app, ui } = await launch();
  const menu = await catchMenu(app);
  await app.evaluate(({ clipboard }) => { clipboard.writeText = async (text) => { (globalThis as unknown as { copied: string }).copied = text; }; });
  const onStart = ui.locator('#bookmarks').getByText('Page a', { exact: true });
  await menu.openOn(onStart);
  expect(await menu.labels()).toEqual(['Open in new tab', 'Open in Split View', 'Open in private window', 'Rename or move', 'Copy address', 'Remove bookmark']);
  await menu.pick('Copy address');
  expect(await clipboardText(app)).toBe(`${site.url}/a`);
  await menu.openOn(onStart);
  await menu.pick('Open in new tab');
  await expect(tabs(ui)).toHaveText(['New tab', 'A']);

  await tabs(ui).last().click();
  const onBar = ui.locator('#bookmarks-bar').getByText('Page a', { exact: true });
  await ui.evaluate(() => mellow.send({ type: 'set-bar', bar: 'always' }));
  await menu.openOn(onBar);
  await menu.pick('Rename or move');
  const editor = ui.getByRole('dialog', { name: 'Edit bookmarks' });
  await expect(editor).toBeVisible();
  const [box, view] = [(await editor.boundingBox())!, await ui.evaluate(() => [innerWidth, innerHeight])];
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view[0]!);
  expect(box.y + box.height).toBeLessThanOrEqual(view[1]!);
  await editor.getByLabel('Name', { exact: true }).fill('New name');
  await editor.getByLabel('Folder', { exact: true }).fill('Home');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();
  await ui.locator('#bookmarks-bar').getByText('Home', { exact: true }).click();
  const inFolder = ui.locator('#bar-folder').getByText('New name');
  await menu.openOn(inFolder);
  await menu.pick('Open in Split View');
  await expect(tabs(ui)).toHaveText(['New tab', 'A', 'A']);
  await ui.locator('#bookmarks-bar').getByText('Home', { exact: true }).click();
  await menu.openOn(inFolder);
  await menu.pick('Remove bookmark');
  await ui.locator('#bookmarks-bar').getByText('Home', { exact: true }).click();
  await expect(ui.locator('#bar-folder').getByText('Page d')).toBeVisible();
  await expect(inFolder).toBeHidden();
});

test('a folder opens whole, here or privately, and asks first when it is large', async ({ launch, site, userData }) => {
  const many = Array.from({ length: 16 }, (_item, index) => ({ url: `${site.url}/a?${index}`, title: `S${index}`, favicon: '', folder: ['Many'] }));
  await writeFile(path.join(userData, 'bookmarks.json'), JSON.stringify([{ url: `${site.url}/b`, title: 'B', favicon: '', folder: ['Work'] }, { url: `${site.url}/c`, title: 'C', favicon: '', folder: ['Work', 'Old'] }, ...many]));
  const { app, ui } = await launch();
  const menu = await catchMenu(app);
  await answers(app, 1);
  const folder = (name: string) => ui.locator('#bookmark-folders summary').getByText(name, { exact: true });
  await menu.openOn(folder('Many'));
  expect(await menu.labels()).toEqual(['Open all in tabs', 'Open all in private window', 'Rename or move', 'Remove folder']);
  await menu.pick('Open all in tabs');
  await expect.poll(() => asked(app)).toEqual(['Open this many bookmarks at once: 16?']);
  await expect(tabs(ui)).toHaveCount(1);
  await menu.openOn(folder('Work'));
  await menu.pick('Open all in private window');
  await expect.poll(() => app.windows().filter((each) => each !== ui && each.url().startsWith('mellow://app/')).length).toBe(1);
  const secret = app.windows().find((each) => each !== ui && each.url().startsWith('mellow://app/'))!;
  await expect(tabs(secret)).toHaveText(['B', 'C']);
  await expect(secret.locator('body[data-private]')).toBeVisible();
  expect((await asked(app)).length).toBe(1);
  await menu.openOn(folder('Work'));
  await menu.pick('Open all in tabs');
  await expect(tabs(ui)).toHaveText(['B', 'C']);
  await expect(address(ui)).toHaveValue(`${site.url}/b`);
  await newTab(ui);
  await menu.openOn(folder('Work'));
  await menu.pick('Remove folder');
  await expect.poll(async () => (await asked(app)).at(-1)).toBe('Remove folder “Work”?');
  await expect(folder('Work')).toBeHidden();
  await expect(folder('Work / Old')).toBeHidden();
});

test('menus ignore what is not a bookmark', async ({ launch }) => {
  const { app, ui } = await launch();
  const menu = await catchMenu(app);
  await ui.evaluate(() => {
    mellow.send({ type: 'bookmark-menu', url: 'https://foreign.pl/', x: 1, y: 1 });
    mellow.send({ type: 'folder-menu', folder: ['Not there'], x: 1, y: 1 });
    mellow.send({ type: 'folder-menu', folder: [], x: 1, y: 1 });
    mellow.send({ type: 'split-tab', id: 999, place: 0 });
    mellow.send({ type: 'resize-split', share: 30, level: 50 });
    for (const type of ['close-glance', 'keep-glance', 'split-glance'] as const) mellow.send({ type });
  });
  await ui.waitForTimeout(300);
  expect(await menu.labels()).toBeUndefined();
  await expect(tabs(ui)).toHaveCount(1);
});
