import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, open, pressInPage, test } from './app.ts';

type Mark = [title: string, ...folder: string[]];
const fill = (userData: string, marks: Mark[]) =>
  writeFile(path.join(userData, 'bookmarks.json'), JSON.stringify(marks.map(([title, ...folder]) => ({ url: `https://${title.toLowerCase().replaceAll(' ', '-')}.test/`, title, favicon: '', folder }))));
const stored = async (userData: string) => (JSON.parse(await readFile(path.join(userData, 'bookmarks.json'), 'utf8')) as { title: string; folder?: string[] }[]).map(({ title, folder = [] }) => [title, ...folder].join('|'));
const loose = (ui: Page) => ui.locator('#bookmarks > li .title');
const folders = (ui: Page) => ui.locator('.folder summary');
const inside = (ui: Page, name: string) => ui.getByRole('list', { name, exact: true }).locator('.title');
const editor = (ui: Page) => ui.getByRole('dialog', { name: 'Edit bookmarks' });
const edit = async (ui: Page, name: string) => { await ui.getByRole('button', { name: `Edit ${name}`, exact: true }).click(); await expect(editor(ui)).toBeVisible(); };
const field = (ui: Page, name: string) => editor(ui).getByLabel(name, { exact: true });
const save = (ui: Page) => editor(ui).getByRole('button', { name: 'Save' }).click();
const violations = async (ui: Page) => (await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html]);
const settle = (ui: Page, selector: string) => ui.locator(selector).evaluate((panel) => Promise.all(panel.getAnimations().map(({ finished }) => finished)));

test('a bookmark gets a new name and folder, and both survive a restart', async ({ launch, userData }) => {
  await fill(userData, [['Cheesecake'], ['Map'], ['Train', 'Travel']]);
  const { app, ui } = await launch();
  await edit(ui, 'bookmark Cheesecake');
  await expect(field(ui, 'Name')).toBeFocused();
  await expect(ui.locator('#folder-names option')).toHaveCount(1);
  await field(ui, 'Name').fill('Cheesecake recipe');
  await field(ui, 'Folder').fill('Recipes / Cakes');
  await field(ui, 'Folder').press('Enter');
  await expect(editor(ui)).toBeHidden();
  await expect(folders(ui)).toHaveText(['Travel', 'Recipes / Cakes']);
  await expect(loose(ui)).toHaveText(['Map']);
  await folders(ui).last().click();
  await expect(inside(ui, 'Recipes / Cakes')).toHaveText(['Cheesecake recipe']);
  await edit(ui, 'bookmark Map');
  await field(ui, 'Name').fill('Abandoned change');
  await field(ui, 'Name').press('Escape');
  await expect(editor(ui)).toBeHidden();
  await expect(ui.getByRole('button', { name: 'Edit bookmark Map' })).toBeFocused();
  await app.close();
  expect(await stored(userData)).toEqual(['Map', 'Train|Travel', 'Cheesecake recipe|Recipes|Cakes']);
  const again = await launch();
  await expect(folders(again.ui)).toHaveText(['Travel', 'Recipes / Cakes']);
});

test('order changes from the keyboard and stops at the ends', async ({ launch, userData }) => {
  await fill(userData, [['One'], ['Two'], ['Three'], ['A1', 'A'], ['B1', 'B']]);
  const { ui } = await launch();
  const press = (name: string) => editor(ui).getByRole('button', { name }).press('Enter');
  await edit(ui, 'bookmark One');
  await expect(editor(ui).getByRole('button', { name: 'Move earlier' })).toHaveAttribute('aria-disabled', 'true');
  await press('Move later');
  await expect(loose(ui)).toHaveText(['Two', 'One', 'Three']);
  await expect(editor(ui).getByRole('button', { name: 'Move later' })).toBeFocused();
  await press('Move later');
  await expect(loose(ui)).toHaveText(['Two', 'Three', 'One']);
  await press('Move later');
  await press('Move earlier');
  await expect(loose(ui)).toHaveText(['Two', 'One', 'Three']);
  await ui.keyboard.press('Escape');
  await expect(ui.getByRole('button', { name: 'Edit bookmark One' })).toBeFocused();
  await edit(ui, 'folder B');
  await press('Move earlier');
  await expect(folders(ui)).toHaveText(['B', 'A']);
  expect(await stored(userData)).toEqual(['Two', 'One', 'Three', 'B1|B', 'A1|A']);
});

test('a folder is renamed with its subfolders, refuses an empty name and is removed without its bookmarks', async ({ launch, userData }) => {
  await fill(userData, [['A1', 'Work'], ['A2', 'Work', 'Urgent'], ['B1', 'Home']]);
  const { ui } = await launch();
  await edit(ui, 'folder Work');
  await expect(field(ui, 'Name')).toBeHidden();
  await field(ui, 'Folder').fill('  ');
  await save(ui);
  await expect(editor(ui)).toBeVisible();
  expect(await field(ui, 'Folder').evaluate((input: HTMLInputElement) => input.validationMessage)).toBe('Enter a folder name.');
  await field(ui, 'Folder').fill('Office');
  await save(ui);
  await expect(folders(ui)).toHaveText(['Office', 'Office / Urgent', 'Home']);
  await expect(ui.getByRole('button', { name: 'Edit folder Office', exact: true })).toBeFocused();
  await edit(ui, 'folder Home');
  await editor(ui).getByRole('button', { name: 'Remove folder, keep bookmarks' }).click();
  await expect(folders(ui)).toHaveText(['Office', 'Office / Urgent']);
  await expect(loose(ui)).toHaveText(['B1']);
  expect((await stored(userData)).toSorted()).toEqual(['A1|Office', 'A2|Office|Urgent', 'B1']);
});

test('bookmarks and folders are dragged with the mouse', async ({ launch, userData }) => {
  await fill(userData, [['One'], ['Two'], ['Three'], ['A1', 'A'], ['B1', 'B']]);
  const { ui } = await launch();
  const item = (name: string) => ui.locator('.bookmarks > li', { hasText: name });
  const folder = (name: string) => ui.locator('.folder', { hasText: name });
  await item('Three').dragTo(item('One'), { targetPosition: { x: 5, y: 10 } });
  await expect(loose(ui)).toHaveText(['Three', 'One', 'Two']);
  await expect(ui.locator('[data-drop]')).toHaveCount(0);
  await item('Three').dragTo(folder('B').locator('summary'));
  await expect(loose(ui)).toHaveText(['One', 'Two']);
  await folders(ui).last().click();
  await expect(inside(ui, 'B')).toHaveText(['B1', 'Three']);
  await item('B1').dragTo(item('Two'), { targetPosition: { x: 5, y: 10 } });
  await expect(loose(ui)).toHaveText(['One', 'B1', 'Two']);
  await folder('B').locator('summary').dragTo(folder('A').locator('summary'), { targetPosition: { x: 40, y: 3 } });
  await expect(folders(ui)).toHaveText(['B', 'A']);
  await item('One').dragTo(item('One'), { sourcePosition: { x: 10, y: 10 }, targetPosition: { x: 60, y: 10 } });
  expect(await stored(userData)).toEqual(['One', 'B1', 'Two', 'Three|B', 'A1|A']);
  await expect(activeTab(ui)).toHaveText('New tab');
});

const page = (title: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>`;
const rows = (ui: Page) => ui.locator('#history-pages li .title');
const history = (ui: Page) => ui.getByRole('dialog', { name: 'History' });
const openHistory = async (ui: Page) => { await ui.getByRole('button', { name: 'Menu' }).click(); await ui.locator('#open-history').click(); await expect(history(ui)).toBeVisible(); };
const topmost = (app: ElectronApplication) => app.evaluate(({ BaseWindow }) => (BaseWindow.getAllWindows()[0]!.contentView.children.at(-1) as Electron.WebContentsView).webContents.getURL().split(':')[0]);

test('history opens over a page with Ctrl+H, searches, opens and forgets pages', async ({ launch, site, userData }) => {
  for (const name of ['Cheesecake', 'Map', 'Bicycle']) site.pages.set(`/${name}`, page(name));
  const { app, ui } = await launch();
  for (const name of ['Cheesecake', 'Map', 'Bicycle']) { await open(ui, `${site.url}/${name}`); await expect(activeTab(ui)).toHaveText(name); }
  await pressInPage(app, '/Bicycle', 'H', ['control']);
  await expect(history(ui)).toBeVisible();
  await expect.poll(() => topmost(app)).toBe('mellow');
  const search = history(ui).getByLabel('Search history');
  await expect(search).toBeFocused();
  await expect(history(ui).getByRole('heading', { level: 3 })).toHaveText(['Today']);
  await expect(rows(ui)).toHaveText(['Bicycle', 'Map', 'Cheesecake']);
  await search.fill('cheese');
  await expect(rows(ui)).toHaveText(['Cheesecake']);
  await search.fill('nothing like that');
  await expect(history(ui).getByRole('status')).toHaveText('No page like this in your history.');
  await search.fill('');
  await expect(rows(ui)).toHaveCount(3);
  await history(ui).getByRole('button', { name: 'Remove from history: Map' }).click();
  await expect(rows(ui)).toHaveText(['Bicycle', 'Cheesecake']);
  await expect(history(ui).getByRole('button', { name: 'Remove from history: Cheesecake' })).toBeFocused();
  expect(await readFile(path.join(userData, 'history.json'), 'utf8')).not.toContain('Map');
  expect(await ui.evaluate(() => mellow.suggest('map'))).toEqual([]);
  await rows(ui).last().click();
  await expect(history(ui)).toBeHidden();
  await expect(activeTab(ui)).toHaveText('Cheesecake');
  await expect.poll(() => topmost(app)).toBe('http');
});

test('long history is grouped by day, loads in portions and an empty one explains itself', async ({ launch, userData }) => {
  const now = Date.now();
  const at = (i: number) => (i < 5 ? 1e300 : i < 150 ? now - 40 * 86_400_000 : i < 200 ? new Date(now).setHours(0, 0, 0, 0) - 3_600_000 : now);
  await writeFile(path.join(userData, 'history.json'), JSON.stringify(Array.from({ length: 250 }, (_, i) => ({ url: `https://s${i}.pl/`, title: i % 9 ? `Page ${i}` : '<img src=x onerror=mellow.send({type:"new-tab"})>', visits: 1, last: at(i) }))));
  const { ui } = await launch();
  await openHistory(ui);
  await expect(rows(ui)).toHaveCount(100);
  await expect(history(ui).getByRole('heading', { level: 3 })).toHaveText(['Today', 'Yesterday']);
  await history(ui).getByRole('button', { name: 'Show older' }).click();
  await expect(rows(ui)).toHaveCount(200);
  await expect(ui.locator('#history-pages li').nth(100).locator('.menu-item')).toBeFocused();
  await history(ui).getByRole('button', { name: 'Show older' }).click();
  await expect(rows(ui)).toHaveCount(250);
  await expect(history(ui).getByRole('button', { name: 'Show older' })).toBeHidden();
  await expect(history(ui).getByRole('heading', { level: 3 }).last()).toHaveText('No date');
  await expect(ui.locator('#tabs > li')).toHaveCount(1);
  await ui.evaluate(async () => { for (let i = 0; i < 250; i++) await mellow.history({ text: '', most: 1, forget: `https://s${i}.pl/` }); });
  await ui.keyboard.press('Escape');
  await openHistory(ui);
  await expect(history(ui).getByRole('status')).toHaveText('Your history is empty. Pages you visit will appear here.');
});

for (const theme of ['light', 'dark']) {
  for (const locale of ['pl', 'en-US']) {
    test(`the editor and history fit the smallest window and stay accessible: ${theme}, ${locale}`, async ({ launch, userData }) => {
      const long = 'A very long name that does not fit in a single line, not even a little';
      await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ theme }));
      await fill(userData, [[long], ['Two'], ['Three'], ['Four'], ['Five'], ['A1', long, long], ['B1', 'B']]);
      await writeFile(path.join(userData, 'history.json'), JSON.stringify(Array.from({ length: 30 }, (_, i) => ({ url: `https://s${i}.pl/${'x'.repeat(200)}`, title: `${long} ${long}`, visits: 1, last: Date.now() }))));
      const { app, ui } = await launch({ locale });
      await app.evaluate(({ BaseWindow }) => { const window = BaseWindow.getAllWindows()[0]!; const [width, height] = window.getMinimumSize(); window.setSize(width!, height!); });
      const fits = (selector: string) => ui.locator(selector).evaluate((panel) => { const box = panel.getBoundingClientRect(); return [box.left >= 0, box.top >= 0, box.right <= innerWidth, box.bottom <= innerHeight, panel.scrollWidth <= panel.clientWidth]; });
      const everything = [true, true, true, true, true];
      for (const pencil of await ui.locator('.edit:visible').all()) {
        await pencil.click();
        await settle(ui, '#bookmark-editor');
        expect(await fits('#bookmark-editor')).toEqual(everything);
        await ui.keyboard.press('Escape');
        await expect(ui.locator('#bookmark-editor')).toBeHidden();
      }
      await ui.locator('.edit').first().click();
      await settle(ui, '#bookmark-editor');
      expect(await violations(ui)).toEqual([]);
      await ui.screenshot({ path: `test-results/shots/editor-${theme}-${locale}.png` });
      await ui.keyboard.press('Escape');
      await ui.locator('#menu-button').click();
      await ui.locator('#open-history').click();
      await settle(ui, '#history');
      expect(await fits('#history')).toEqual(everything);
      expect(await violations(ui)).toEqual([]);
      await ui.screenshot({ path: `test-results/shots/history-${theme}-${locale}.png` });
    });
  }
}
