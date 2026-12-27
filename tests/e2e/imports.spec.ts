import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bookmark, bookmarkFolder, browserPlaces as places, chromeFolder, firefoxFolder, makeChromium, makeFirefox } from '../browser-data.ts';
import { address, open, openPrivate, test, waitForPage } from './app.ts';

const chrome = (userData: string, profile = 'Default') => path.join(chromeFolder(userData), profile);
const panel = (ui: Page) => ui.locator('#imports');
const result = (ui: Page) => ui.locator('#import-result');
const openPanel = async (ui: Page) => {
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.getByRole('button', { name: 'Import and export' }).click();
  await expect(panel(ui)).toBeVisible();
};
const bring = (ui: Page) => ui.getByRole('button', { name: 'Bring to Mellow' }).click();
const chooseFile = (app: ElectronApplication, file: string | null) => app.evaluate(({ dialog }, chosen) => {
  dialog.showOpenDialog = (async () => ({ canceled: !chosen, filePaths: chosen ? [chosen] : [] })) as unknown as typeof dialog.showOpenDialog;
  dialog.showSaveDialog = (async () => ({ canceled: !chosen, filePath: chosen ?? '' })) as unknown as typeof dialog.showSaveDialog;
}, file);

test('bookmarks and history come from another browser, with folders, and stay after a restart', async ({ launch, userData, site }) => {
  site.pages.set('/soup', '<title>Soup</title>');
  makeChromium(chrome(userData), {
    bar: [bookmark('https://a.pl/', 'First'), bookmarkFolder('Recipes', [bookmark(`${site.url}/soup`, 'Soup'), bookmarkFolder('Cakes', [bookmark('https://b.pl/', '<img src=x onerror=alert(1)>')])]), bookmark('javascript:alert(1)', 'Evil')],
    history: [{ url: 'https://former-page.pl/', title: 'Former', visits: 5, last: Date.now() - 1000 }],
  });
  makeFirefox(path.join(firefoxFolder(userData), 'x.default-release'), []).close();
  const env = places(userData);
  const { app, ui } = await launch({ env });
  await openPanel(ui);
  await expect(panel(ui).getByRole('radio')).toHaveCount(2);
  await expect(panel(ui).getByRole('radio', { name: 'Chrome' })).toBeChecked();
  await expect(panel(ui).getByRole('radio', { name: 'Chrome' })).toBeFocused();
  await bring(ui);
  await expect(result(ui)).toHaveText('New bookmarks: 3. New pages in history: 1.');
  await bring(ui);
  await expect(result(ui)).toHaveText('New bookmarks: 0. New pages in history: 0.');
  await panel(ui).getByRole('radio', { name: 'Firefox' }).check();
  await panel(ui).getByRole('checkbox', { name: 'History' }).uncheck();
  await bring(ui);
  await expect(result(ui)).toHaveText('New bookmarks: 3.');
  await ui.keyboard.press('Escape');
  expect(existsSync(path.join(userData, 'import.tmp'))).toBe(false);
  await address(ui).fill('former');
  await expect(ui.getByRole('option')).toHaveCount(1);
  await app.close();

  const again = await launch({ env });
  const loose = again.ui.locator('#bookmarks .title');
  await expect(loose).toHaveText(['First', 'Bar']);
  const folders = again.ui.locator('#bookmark-folders summary');
  await expect(folders).toHaveText(['Recipes', 'Recipes / Cakes', 'Other bookmarks']);
  await expect(again.ui.getByRole('button', { name: 'Soup', exact: true })).toBeHidden();
  await folders.first().focus();
  await again.ui.keyboard.press('Enter');
  await again.ui.getByRole('button', { name: 'Remove bookmark Cheesecake' }).click();
  await expect(again.ui.getByRole('button', { name: 'Soup', exact: true })).toBeVisible();
  await folders.nth(1).click();
  await expect(again.ui.getByRole('button', { name: '<img src=x onerror=alert(1)>', exact: true })).toBeVisible();
  await again.ui.getByRole('button', { name: 'Soup', exact: true }).click();
  await waitForPage(again.app, (url) => url.endsWith('/soup'));
});

test('bookmarks can be saved to a file and read back, wrong files are explained', async ({ launch, userData }) => {
  makeChromium(chrome(userData), { bar: [bookmarkFolder('Work', [bookmark('https://a.pl/?x=1&y=2', 'A & B')])] });
  const { app, ui } = await launch({ env: places(userData) });
  const file = path.join(userData, 'bookmarks.html');
  await openPanel(ui);
  await bring(ui);
  await expect(result(ui)).toContainText('New bookmarks: 1.');
  await chooseFile(app, null);
  await ui.getByRole('button', { name: 'Save bookmarks to an HTML file' }).click();
  await expect(result(ui)).toHaveText('');
  await chooseFile(app, file);
  await ui.getByRole('button', { name: 'Save bookmarks to an HTML file' }).click();
  await expect(result(ui)).toHaveText('Bookmarks saved: 1.');
  expect(await readFile(file, 'utf8')).toContain('<A HREF="https://a.pl/?x=1&amp;y=2">A &amp; B</A>');
  await writeFile(file, (await readFile(file, 'utf8')).replace('a.pl', 'new.pl'));
  await ui.getByRole('button', { name: 'Load bookmarks from an HTML file' }).click();
  await expect(result(ui)).toHaveText('New bookmarks: 1.');
  await writeFile(file, 'these are not bookmarks');
  await ui.getByRole('button', { name: 'Load bookmarks from an HTML file' }).click();
  await expect(result(ui)).toHaveText('There are no bookmarks in this file.');
  await chooseFile(app, path.join(userData, 'none.html'));
  await ui.getByRole('button', { name: 'Load bookmarks from an HTML file' }).click();
  await expect(result(ui)).toHaveText('This file could not be used.');
});

test('a damaged browser is explained, and pages and private windows cannot ask for data', async ({ launch, userData, site }) => {
  makeChromium(chrome(userData), { history: [{ url: 'https://secret.pl/', title: 'S' }] });
  await writeFile(path.join(chrome(userData), 'History'), 'broken');
  site.pages.set('/', '<title>Page</title>');
  const { app, ui } = await launch({ env: places(userData) });
  await openPanel(ui);
  await bring(ui);
  await expect(result(ui)).toHaveText('The data could not be read: Chrome.');
  expect(existsSync(path.join(userData, 'import.tmp'))).toBe(false);
  expect(await ui.evaluate(async () => (await mellow.imports({ type: 'from-browser', id: 'C:\\Windows', bookmarks: true, history: true }))!.message)).toBe('');
  await ui.keyboard.press('Escape');
  await open(ui, site.url);
  const web = await waitForPage(app, (url) => url.startsWith(site.url));
  expect(await web.evaluate(() => 'mellow' in globalThis)).toBe(false);
  const hidden = await openPrivate(app, ui);
  expect(await hidden.evaluate(() => mellow.imports())).toBeNull();
  await hidden.getByRole('button', { name: 'Menu' }).click();
  await expect(hidden.getByText('Import and export').first()).toBeHidden();
});

for (const [locale, theme] of [['pl', 'light'], ['en', 'dark']] as const) {
  test(`the import panel and folders are accessible and fit: ${locale}, ${theme}`, async ({ launch, userData }) => {
    for (const profile of ['Default', 'Profile 1', 'Profile 2', 'Profile 3', 'Profile 4']) makeChromium(chrome(userData, profile), { bar: [bookmarkFolder('A very long name of a folder with recipes for every day of the week', [bookmark('https://a.pl/', 'A')])] });
    const { app, ui } = await launch({ env: places(userData), locale });
    await ui.evaluate((value) => mellow.send({ type: 'set-theme', theme: value }), theme);
    await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(...(BaseWindow.getAllWindows()[0]!.getMinimumSize() as [number, number])));
    await ui.locator('#menu-button').click();
    await ui.locator('#open-imports').click();
    await ui.locator('#import-form .button').click();
    await expect(result(ui)).toContainText('1');
    const check = async () => expect((await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations).toEqual([]);
    const box = (await panel(ui).boundingBox())!;
    const size = await ui.evaluate(() => [innerWidth, innerHeight]);
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= size[0]! && box.y + box.height <= size[1]!).toBe(true);
    await check();
    await ui.keyboard.press('Escape');
    await ui.locator('#bookmark-folders summary').click();
    await check();
    expect(await ui.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('without other browsers only the file remains', async ({ launch, userData }) => {
  const { ui } = await launch({ env: places(userData) });
  await openPanel(ui);
  await expect(panel(ui)).toContainText('There are no other browsers');
  await expect(ui.getByRole('button', { name: 'Bring to Mellow' })).toBeHidden();
  await expect(ui.getByRole('button', { name: 'Load bookmarks from an HTML file' })).toBeFocused();
});
