import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, address, open, openPrivate, pressInPage, tabs, test, waitForPage } from './app.ts';

const page = (title: string, body = '') => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${body}`;
const star = (ui: Page) => ui.getByRole('button', { name: /^(Add|Remove) bookmark$/ });
const bookmarks = (ui: Page) => ui.getByRole('list', { name: 'Bookmarks' }).getByRole('listitem');
const options = (ui: Page) => ui.getByRole('listbox', { name: 'Suggestions' }).getByRole('option');
const topmost = (app: ElectronApplication) => app.evaluate(({ BaseWindow }) => (BaseWindow.getAllWindows()[0]!.contentView.children.at(-1) as Electron.WebContentsView).webContents.getURL().split(':')[0]);
const answer = (app: ElectronApplication, button: number) => app.evaluate(({ dialog }, response) => {
  const state = globalThis as unknown as { questions: string[] };
  state.questions ??= [];
  dialog.showMessageBox = (async (_window: unknown, options: Electron.MessageBoxOptions) => { state.questions.push(`${options.message} ${options.detail}`); return { response, checkboxChecked: false }; }) as typeof dialog.showMessageBox;
}, button);

async function visit(ui: Page, url: string, title: string): Promise<void> {
  await open(ui, url);
  await expect(activeTab(ui)).toHaveText(title);
}

test('a page can be bookmarked with the star and the keyboard, opened from the start page and removed', async ({ launch, site }) => {
  site.pages.set('/a', '<!doctype html><title>Recipes</title><link rel="icon" href="/i.svg">');
  site.pages.set('/i.svg', (_request, response) => { response.setHeader('content-type', 'image/svg+xml'); response.end('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'); });
  site.pages.set('/b', page('Map'));
  const first = await launch();
  await expect(star(first.ui)).toBeHidden();
  await expect(bookmarks(first.ui)).toHaveCount(0);
  await visit(first.ui, `${site.url}/a`, 'Recipes');
  await expect(first.ui.locator('#tabs img[src^="data:"]')).toHaveCount(1);
  await expect(star(first.ui)).toHaveAccessibleName('Add bookmark');
  await star(first.ui).click();
  await expect(star(first.ui)).toHaveAccessibleName('Remove bookmark');
  await visit(first.ui, `${site.url}/b`, 'Map');
  await expect(star(first.ui)).toHaveAccessibleName('Add bookmark');
  await pressInPage(first.app, '/b', 'D', ['control']);
  await expect(star(first.ui)).toHaveAccessibleName('Remove bookmark');
  await first.app.close();

  const { ui } = await launch();
  await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
  await expect(bookmarks(ui)).toHaveText(['Recipes', 'Map']);
  await expect(bookmarks(ui).first().locator('img')).toHaveAttribute('src', /^data:image\/svg/);
  await ui.getByRole('button', { name: 'Remove bookmark Map' }).click();
  await expect(bookmarks(ui)).toHaveText(['Recipes']);
  await bookmarks(ui).getByRole('button', { name: 'Recipes', exact: true }).click();
  await expect(activeTab(ui)).toHaveText('Recipes');
  await star(ui).click();
  await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
  await expect(bookmarks(ui)).toHaveCount(0);
});

test('ordinary tabs come back after a restart and load only when opened', async ({ launch, site }) => {
  for (const name of ['One', 'Two', 'Three']) site.pages.set(`/${name}`, page(name));
  const first = await launch();
  for (const [i, name] of ['One', 'Two', 'Three'].entries()) {
    if (i) await first.ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
    await visit(first.ui, `${site.url}/${name}`, name);
  }
  await tabs(first.ui).nth(1).locator('.tab').click();
  await expect(activeTab(first.ui)).toHaveText('Two');
  await first.app.close();

  site.requests.length = 0;
  const { app, ui } = await launch();
  await expect(tabs(ui)).toHaveText(['One', 'Two', 'Three']);
  await expect(activeTab(ui)).toHaveText('Two');
  await waitForPage(app, (url) => url.endsWith('/Two'));
  await expect(address(ui)).toHaveValue(`${site.url}/Two`);
  await ui.waitForTimeout(300);
  expect(site.requests.filter((url) => !url.includes('favicon'))).toEqual(['/Two']);
  await tabs(ui).nth(2).locator('.tab').click();
  await waitForPage(app, (url) => url.endsWith('/Three'));
  await expect(activeTab(ui)).toHaveText('Three');
  await ui.getByRole('button', { name: 'Close tab One' }).dispatchEvent('click');
  await expect(tabs(ui)).toHaveText(['Two', 'Three']);
});

test('tabs also come back when the browser is killed', async ({ launch, site }) => {
  site.pages.set('/a', page('Survives'));
  const first = await launch();
  await visit(first.ui, `${site.url}/a`, 'Survives');
  await first.ui.waitForTimeout(1500);
  const gone = once(first.app.process(), 'exit');
  process.kill(await first.app.evaluate(() => process.pid), 'SIGKILL');
  await gone;
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const { ui } = await launch();
  await expect(tabs(ui)).toHaveText(['Survives']);
});

test('closing the last tab on purpose starts fresh, and an address from outside joins restored tabs', async ({ launch, site }) => {
  site.pages.set('/a', page('First'));
  site.pages.set('/b', page('From outside'));
  const first = await launch();
  await visit(first.ui, `${site.url}/a`, 'First');
  await first.app.close();
  const second = await launch({ args: [`${site.url}/b`] });
  await expect(tabs(second.ui)).toHaveText(['First', 'From outside']);
  await expect(activeTab(second.ui)).toHaveText('From outside');
  const closed = second.app.waitForEvent('close');
  await tabs(second.ui).first().locator('.close').dispatchEvent('click');
  await expect(tabs(second.ui)).toHaveCount(1);
  await tabs(second.ui).first().locator('.close').click();
  await closed;
  const third = await launch();
  await expect(tabs(third.ui)).toHaveText(['New tab']);
});

test('an interface message that arrives after its window is gone is ignored', async ({ launch }) => {
  const { app } = await launch();
  await app.evaluate(({ BaseWindow, webContents }) => {
    const { ipc } = webContents.getAllWebContents().find((contents) => contents.getURL().startsWith('mellow://app/'))!;
    BaseWindow.getAllWindows()[0]!.destroy();
    ipc.emit('ui:command', {}, { type: 'new-tab' });
    ipc.emit('ui:ready', {});
  });
});

test('private windows never touch bookmarks, history or saved tabs', async ({ launch, site, userData }) => {
  site.pages.set('/plain', page('Plain'));
  site.pages.set('/hidden', page('Hidden'));
  const { app, ui } = await launch();
  await visit(ui, `${site.url}/plain`, 'Plain');
  await star(ui).click();
  const hidden = await openPrivate(app, ui);
  await expect(hidden.getByRole('list', { name: 'Bookmarks' })).toBeHidden();
  await visit(hidden, `${site.url}/hidden`, 'Hidden');
  await expect(star(hidden)).toBeHidden();
  await pressInPage(app, '/hidden', 'D', ['control']);
  await hidden.evaluate((url) => {
    mellow.send({ type: 'toggle-bookmark' });
    mellow.send({ type: 'remove-bookmark', url });
    mellow.send({ type: 'change-bookmark', url, title: 'Unhidden', folder: ['Unhidden'] });
    mellow.send({ type: 'clear-data' });
  }, `${site.url}/plain`);
  expect(await hidden.evaluate(() => mellow.suggest('plain'))).toEqual([]);
  await hidden.getByRole('button', { name: 'Menu' }).click();
  await expect(hidden.getByRole('button', { name: 'History' })).toBeHidden();
  await hidden.getByRole('button', { name: 'Menu' }).press('Escape');
  await pressInPage(app, '/hidden', 'H', ['control']);
  await hidden.waitForTimeout(300);
  await expect(hidden.locator('#history')).toBeHidden();
  expect(await hidden.evaluate((url) => mellow.history({ text: '', most: 10, forget: url }), `${site.url}/plain`)).toBeNull();
  await app.close();
  const saved = await Promise.all(['bookmarks', 'history', 'session'].map((name) => readFile(path.join(userData, `${name}.json`), 'utf8')));
  for (const text of saved) {
    expect(text).toContain('/plain');
    expect(text).not.toMatch(/hidden/i);
  }
  const again = await launch();
  await expect(tabs(again.ui)).toHaveText(['Plain']);
});

test('the address bar suggests visited pages and works from the keyboard', async ({ launch, site }) => {
  for (const name of ['Cats', 'Cat', 'Dog']) site.pages.set(`/${name}`, page(name));
  const { app, ui } = await launch();
  for (const name of ['Cat', 'Cats', 'Dog']) await visit(ui, `${site.url}/${name}`, name);
  await address(ui).fill('cat');
  await expect(options(ui)).toHaveCount(2);
  await expect(address(ui)).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => topmost(app)).toBe('mellow');
  await address(ui).press('ArrowDown');
  expect((await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html])).toEqual([]);
  await address(ui).press('ArrowDown');
  const selected = options(ui).and(ui.locator('[aria-selected="true"]'));
  await expect(selected).toHaveCount(1);
  await expect(address(ui)).toHaveAttribute('aria-activedescendant', await selected.getAttribute('id') ?? 'none');
  await address(ui).press('ArrowDown');
  await expect(address(ui)).toHaveValue('cat');
  await address(ui).press('ArrowUp');
  const chosen = await address(ui).inputValue();
  expect(chosen).toContain(site.url);
  await address(ui).press('Enter');
  await expect(activeTab(ui)).toHaveText(chosen.endsWith('Cats') ? 'Cats' : 'Cat');
  await expect(options(ui)).toHaveCount(0);
  await expect.poll(() => topmost(app)).toBe('http');

  await address(ui).fill('dog');
  await expect(options(ui).first()).toHaveCSS('-webkit-app-region', 'no-drag');
  expect(await ui.locator('[popover], dialog').evaluateAll((panels) => panels.filter((panel) => getComputedStyle(panel).getPropertyValue('-webkit-app-region') !== 'no-drag').map(({ id }) => id))).toEqual([]);
  await options(ui).first().click();
  await expect(activeTab(ui)).toHaveText('Dog');
  await address(ui).fill('cat');
  await expect(options(ui)).toHaveCount(2);
  await address(ui).press('ArrowDown');
  await address(ui).press('Escape');
  await expect(options(ui)).toHaveCount(0);
  await expect(address(ui)).toHaveValue('cat');
  await expect(address(ui)).toBeFocused();
  await address(ui).fill('cat');
  await expect(options(ui)).toHaveCount(2);
  await address(ui).blur();
  await expect(options(ui)).toHaveCount(0);
  await expect.poll(() => topmost(app)).toBe('http');
});

test('failed pages stay out of history and a hostile title is only text', async ({ launch, site }) => {
  site.pages.set('/evil', page('&lt;img src=x onerror=mellow.send({type:"new-tab"})&gt;'));
  const { ui } = await launch();
  site.pages.set('/not-there', (_request, response) => { response.writeHead(404, { 'content-type': 'text/html' }); response.end('<title>None</title>'); });
  await visit(ui, `${site.url}/not-there`, 'None');
  await visit(ui, `${site.url}/evil`, '<img src=x onerror=mellow.send({type:"new-tab"})>');
  await star(ui).click();
  await address(ui).fill('127.0');
  await expect(options(ui)).toHaveCount(1);
  await expect(options(ui)).toContainText('<img src=x');
  await address(ui).press('Escape');
  await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
  await expect(bookmarks(ui)).toHaveText(['<img src=x onerror=mellow.send({type:"new-tab"})>']);
  await expect(tabs(ui)).toHaveCount(2);
});

test('history and site data are cleared only after confirmation, bookmarks stay', async ({ launch, site }) => {
  site.pages.set('/a', page('Trace'));
  const { app, ui } = await launch();
  await visit(ui, `${site.url}/a`, 'Trace');
  await star(ui).click();
  const target = await waitForPage(app, (url) => url.endsWith('/a'));
  const stored = () => target.evaluate(() => `${document.cookie}|${localStorage.getItem('a')}`);
  await target.evaluate(() => { document.cookie = 'a=1; max-age=999'; localStorage.setItem('a', '1'); });
  const clear = async () => {
    await ui.getByRole('button', { name: 'Menu' }).click();
    await ui.locator('#menu').getByRole('button', { name: 'Clear history and site data' }).click();
  };
  await answer(app, 1);
  await clear();
  await ui.waitForTimeout(300);
  expect(await stored()).toBe('a=1|1');
  await answer(app, 0);
  await clear();
  await expect.poll(async () => { await target.reload(); return stored(); }).toBe('|null');
  const questions = await app.evaluate(() => (globalThis as unknown as { questions: string[] }).questions);
  expect(questions).toHaveLength(2);
  expect(questions[0]).toContain('Your bookmarks and downloaded files will stay');
  expect(await ui.evaluate(() => mellow.suggest('trace'))).toMatchObject([{ bookmarked: true }]);
});

for (const theme of ['light', 'dark']) {
  test(`many bookmarks fit the smallest window and stay accessible: ${theme}`, async ({ launch, userData }) => {
    await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ theme }));
    await writeFile(path.join(userData, 'bookmarks.json'), JSON.stringify(Array.from({ length: 60 }, (_, i) => ({ url: `https://page${i}.pl/`, title: i % 7 ? `Page ${i}` : 'A very long page name that does not fit in a single line', favicon: '' }))));
    const { app, ui } = await launch();
    await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(640, 400));
    await expect(bookmarks(ui)).toHaveCount(60);
    expect((await new AxeBuilder({ page: ui }).setLegacyMode().analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html])).toEqual([]);
    expect(await ui.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, document.documentElement.scrollHeight <= innerHeight, document.querySelector('#start')!.scrollWidth <= document.querySelector('#start')!.clientWidth])).toEqual([true, true, true]);
    await bookmarks(ui).last().scrollIntoViewIfNeeded();
    await expect(bookmarks(ui).last()).toBeInViewport();
    await bookmarks(ui).first().scrollIntoViewIfNeeded();
    await expect(ui.getByRole('heading', { name: 'Mellow' })).toBeVisible();
  });
}
