import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, open, openPrivate, pressInPage, showPart, tabs, test, waitForPage } from './app.ts';

const panel = (ui: Page) => ui.getByRole('dialog', { name: 'Settings' });
const openSettings = async (ui: Page, part = 'look') => {
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(panel(ui)).toBeVisible();
  await showPart(ui, part);
};
const stored = async (userData: string) => JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'));
const store = (userData: string, settings: object) => writeFile(path.join(userData, 'settings.json'), JSON.stringify(settings));
const page = (title: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>`;
const answer = (app: ElectronApplication, response: number) => app.evaluate(({ dialog }, response) => {
  const asked = ((globalThis as unknown as { asked: Electron.MessageBoxOptions[] }).asked ??= []);
  dialog.showMessageBox = (async (_window: unknown, options: Electron.MessageBoxOptions) => (asked.push(options), { response, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
}, response);
const asked = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { asked: Electron.MessageBoxOptions[] }).asked);
const pick = (app: ElectronApplication, filePaths: string[]) => app.evaluate(({ dialog }, filePaths) => {
  dialog.showOpenDialog = (async () => ({ canceled: !filePaths.length, filePaths })) as unknown as typeof dialog.showOpenDialog;
}, filePaths);
const settle = (ui: Page, selector: string) => ui.locator(selector).evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map(({ finished }) => finished)));
const violations = async (ui: Page) => (await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html]);

for (const id of ['settings', 'history']) {
  test(`${id} keeps its layout while it fades away`, async ({ launch }) => {
    const { ui } = await launch();
    const closing = await ui.locator(`#${id}`).evaluate((panel: HTMLElement) => {
      panel.showPopover();
      const rows = () => [...panel.children].map((child) => (child as HTMLElement).offsetTop);
      const open = rows();
      panel.getAnimations().forEach((animation) => animation.finish());
      panel.hidePopover();
      return { open, now: rows(), display: getComputedStyle(panel).display };
    });
    expect(closing.display).toBe('flex');
    expect(closing.now).toEqual(closing.open);
  });
}

test('the menu leads straight to history, bookmarks, downloads, clearing and settings', async ({ launch, site }) => {
  site.pages.set('/', page('Page'));
  const { app, ui } = await launch({ args: [site.url] });
  await waitForPage(app, (url) => url.startsWith(site.url));
  await expect(activeTab(ui)).toHaveText('Page');
  const choose = async (name: string) => { await ui.getByRole('button', { name: 'Menu' }).click(); await ui.locator('#menu').getByRole('button', { name, exact: true }).click(); };
  await choose('History Ctrl+H');
  await expect(ui.getByRole('dialog', { name: 'History' })).toBeVisible();
  await ui.keyboard.press('Escape');
  await choose('Downloads Ctrl+J');
  await expect(ui.getByRole('dialog', { name: 'Downloads' })).toContainText('No downloaded files here yet.');
  expect(await ui.evaluate(() => document.activeElement?.textContent)).toBe('Open folder');
  await ui.keyboard.press('Escape');
  await answer(app, 1);
  await choose('Clear history and site data');
  await expect.poll(() => asked(app)).toHaveLength(1);
  await expect(tabs(ui)).toHaveCount(1);
  await choose('Bookmarks');
  await expect(tabs(ui)).toHaveCount(2);
  await expect(ui.locator('#start')).toBeVisible();
  await expect(ui.getByText('Click the star next to a page address')).toBeVisible();
  await choose('Bookmarks');
  await expect(ui.locator('#menu')).toBeHidden();
  await expect(tabs(ui)).toHaveCount(2);
});

test('Ctrl+J opens downloads from a page, also in a private window', async ({ launch, site }) => {
  site.pages.set('/', page('Page'));
  const { app, ui } = await launch({ args: [site.url] });
  await waitForPage(app, (url) => url.startsWith(site.url));
  await expect(activeTab(ui)).toHaveText('Page');
  await pressInPage(app, site.url, 'J', ['control']);
  await expect(ui.getByRole('dialog', { name: 'Downloads' })).toBeVisible();
  await ui.keyboard.press('Escape');
  const hidden = await openPrivate(app, ui);
  site.pages.set('/confidential', page('Confidential'));
  await open(hidden, `${site.url}/confidential`);
  await waitForPage(app, (url) => url.endsWith('/confidential'));
  await expect(activeTab(hidden)).toHaveText('Confidential');
  await pressInPage(app, '/confidential', 'J', ['control']);
  await expect(hidden.getByRole('dialog', { name: 'Downloads' })).toBeVisible();
  await hidden.keyboard.press('Escape');
  await hidden.getByRole('button', { name: 'Menu' }).click();
  for (const name of ['Bookmarks', 'History Ctrl+H', 'Clear history and site data']) await expect(hidden.locator('#menu').getByRole('button', { name, exact: true })).toBeHidden();
  await expect(hidden.locator('#menu').getByRole('button', { name: 'Settings', exact: true })).toBeVisible();
});

test('a folder is removed at once after one question, with or without its bookmarks', async ({ launch, userData }) => {
  const marks = [['A1', 'Work'], ['A2', 'Work', 'Urgent'], ['B1', 'Home'], ['C1', 'Homework']];
  await writeFile(path.join(userData, 'bookmarks.json'), JSON.stringify(marks.map(([title, ...folder]) => ({ url: `https://${title}.test/`, title, favicon: '', folder }))));
  const { app, ui } = await launch();
  const folders = ui.locator('.folder summary');
  const remove = (name: string) => ui.getByRole('button', { name: `Remove folder ${name}`, exact: true });
  await expect(remove('Work')).toHaveCSS('opacity', '1');
  await answer(app, 2);
  await remove('Work').click();
  await expect.poll(() => asked(app)).toHaveLength(1);
  expect((await asked(app))[0]).toMatchObject({ message: 'Remove folder “Work”?', defaultId: 2, cancelId: 2, buttons: ['Remove folder and bookmarks', 'Remove folder, keep bookmarks', 'Cancel'] });
  expect((await asked(app))[0]!.detail).toContain('2');
  await expect(folders).toHaveCount(4);
  await answer(app, 0);
  await remove('Work').click();
  await expect(folders).toHaveText(['Home', 'Homework']);
  await expect(remove('Home')).toBeFocused();
  await answer(app, 1);
  await remove('Home').press('Enter');
  await expect(folders).toHaveText(['Homework']);
  await expect(ui.locator('#bookmarks > li .title')).toHaveText(['B1']);
  await app.close();
  expect((JSON.parse(await readFile(path.join(userData, 'bookmarks.json'), 'utf8')) as { title: string }[]).map(({ title }) => title).toSorted()).toEqual(['B1', 'C1']);
});

test('a chosen color changes the whole interface, survives a restart and reaches private windows', async ({ launch, userData }) => {
  await store(userData, { theme: 'light' });
  const { app, ui } = await launch();
  await openSettings(ui);
  const color = panel(ui).getByRole('group', { name: 'Color' });
  await expect(color.getByRole('radio', { name: 'Rose' })).toBeChecked();
  await color.getByRole('radio', { name: 'Sky blue' }).check();
  await expect(ui.locator('header')).not.toHaveCSS('background-color', 'rgb(251, 231, 235)');
  const bar = await ui.locator('header').evaluate((header) => getComputedStyle(header).backgroundColor);
  await expect(ui.locator('html')).toHaveCSS('--accent', '#93BFDD');
  await color.getByLabel('Your own').evaluate((input: HTMLInputElement) => {
    input.value = '#12ab34';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(ui.locator('html')).toHaveCSS('--accent', '#12AB34');
  await expect(color.getByRole('radio', { checked: true })).toHaveCount(0);
  expect(await ui.locator('header').evaluate((header) => getComputedStyle(header).backgroundColor)).not.toBe(bar);
  await ui.keyboard.press('Escape');
  const hidden = await openPrivate(app, ui);
  await expect(hidden.locator('html')).toHaveCSS('--accent', '#12AB34');
  await app.close();
  expect((await stored(userData)).color).toBe('#12AB34');
  const again = await launch();
  await expect(again.ui.locator('html')).toHaveCSS('--accent', '#12AB34');
});

test('searches go to the chosen engine, own engines can be added and removed', async ({ launch, site, userData }) => {
  site.pages.set('/search', page('Results'));
  const { app, ui } = await launch();
  const own = `${site.url}/search?q=%s&x=1`;
  await openSettings(ui, 'search');
  const engine = panel(ui).getByRole('group', { name: 'Search engine', exact: true });
  await expect(engine.getByRole('radio', { name: 'DuckDuckGo' })).toBeChecked();
  await engine.getByRole('button', { name: 'Add search engine' }).click();
  await expect(engine.getByLabel('Name')).toBeFocused();
  await engine.getByLabel('Name').fill('Mine <b>1</b>');
  await engine.getByLabel('Address').fill('javascript:alert(%s)');
  await engine.getByRole('button', { name: 'Save' }).click();
  expect(await engine.getByLabel('Address').evaluate((input: HTMLInputElement) => input.validationMessage)).toContain('%s');
  await expect(engine.getByRole('radio')).toHaveCount(7);
  await engine.getByLabel('Address').fill(own);
  await engine.getByLabel('Address').press('Enter');
  await expect(engine.getByRole('radio', { name: 'Mine <b>1</b>' })).toBeChecked();
  await ui.keyboard.press('Escape');
  await open(ui, 'café & cat');
  await expect.poll(() => site.requests).toContain(`/search?q=${encodeURIComponent('café & cat')}&x=1`);
  await expect(activeTab(ui)).toHaveText('Results');
  expect((await stored(userData)).engine).toBe(own);
  await openSettings(ui, 'search');
  await engine.getByRole('button', { name: 'Remove search engine Mine <b>1</b>' }).click();
  await expect(engine.getByRole('radio', { name: 'DuckDuckGo' })).toBeChecked();
  await expect(engine.getByRole('radio')).toHaveCount(7);
  await expect(engine.getByRole('button', { name: /^Remove/ })).toHaveCount(0);
  await engine.getByRole('radio', { name: 'Qwant' }).check();
  await expect.poll(async () => (await stored(userData)).engine).toBe('https://www.qwant.com/?q=%s');
  await app.close();
  expect((await stored(userData)).engines).toEqual([]);
});

test('Mellow starts with the previous tabs, an empty tab or the chosen page', async ({ launch, site, userData }) => {
  for (const name of ['a', 'b', 'start']) site.pages.set(`/${name}`, page(name));
  const session = { tabs: [{ url: `${site.url}/a`, title: 'a' }, { url: `${site.url}/b`, title: 'b' }], active: 1 };
  const save = () => writeFile(path.join(userData, 'session.json'), JSON.stringify(session));
  await save();
  const first = await launch();
  await expect(tabs(first.ui)).toHaveText(['a', 'b']);
  await openSettings(first.ui, 'start');
  const startup = panel(first.ui).getByRole('group', { name: 'On startup' });
  await expect(startup.getByRole('radio', { name: 'Tabs from last time' })).toBeChecked();
  await expect(startup.getByLabel('Page address')).toBeHidden();
  await startup.getByRole('radio', { name: 'Chosen page' }).check();
  await startup.getByLabel('Page address').fill('two words');
  await startup.getByRole('button', { name: 'Save' }).click();
  expect(await startup.getByLabel('Page address').evaluate((input: HTMLInputElement) => input.validationMessage)).not.toBe('');
  await startup.getByLabel('Page address').fill(`${site.url}/start`);
  await startup.getByLabel('Page address').press('Enter');
  await expect.poll(async () => (await stored(userData)).startPage).toBe(`${site.url}/start`);
  await first.app.close();
  await save();
  const second = await launch();
  await expect(tabs(second.ui)).toHaveText(['start']);
  await openSettings(second.ui, 'start');
  await panel(second.ui).getByRole('radio', { name: 'Empty tab' }).check();
  await expect.poll(async () => (await stored(userData)).startup).toBe('blank');
  await second.app.close();
  await save();
  const third = await launch();
  await expect(tabs(third.ui)).toHaveText(['New tab']);
  await third.app.close();
  await save();
  const fourth = await launch({ args: [`${site.url}/a`] });
  await expect(tabs(fourth.ui)).toHaveText(['a']);
});

test('files go to the chosen folder, a missing one falls back to the system folder', async ({ launch, site, userData }) => {
  site.pages.set('/file.bin', (_request, response) => response.writeHead(200, { 'content-disposition': 'attachment' }).end('content'));
  const chosen = path.join(userData, 'My files');
  await mkdir(chosen);
  const { app, ui } = await launch();
  await app.evaluate(({ shell }) => {
    shell.openPath = async (place) => ((globalThis as unknown as { opened: string }).opened = place);
  });
  await openSettings(ui, 'start');
  const files = panel(ui).getByRole('group', { name: 'Downloading' });
  await expect(files.getByRole('button', { name: 'Restore default' })).toBeHidden();
  await pick(app, []);
  await files.getByRole('button', { name: 'Change folder' }).click();
  await answer(app, 0);
  await pick(app, [path.join(userData, 'not there')]);
  await files.getByRole('button', { name: 'Change folder' }).click();
  await expect.poll(async () => (await asked(app))[0]?.message).toBe('Mellow cannot save files in this folder.');
  await expect(files).toContainText('The Downloads folder of this computer');
  await pick(app, [chosen]);
  await files.getByRole('button', { name: 'Change folder' }).click();
  await expect(files).toContainText(chosen);
  expect(await readdir(chosen)).toEqual([]);
  await files.getByRole('button', { name: 'Open folder' }).click();
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as { opened: string }).opened)).toBe(chosen);
  await ui.keyboard.press('Escape');
  await open(ui, `${site.url}/file.bin`);
  await expect.poll(() => readdir(chosen)).toEqual(['file.bin']);
  await expect(ui.locator('#downloads-button.done')).toBeVisible();
  await rm(chosen, { recursive: true });
  await open(ui, `${site.url}/file.bin`);
  await expect.poll(() => readdir(path.join(userData, 'Downloads'))).toEqual(['file.bin']);
  await openSettings(ui, 'start');
  await files.getByRole('button', { name: 'Restore default' }).click();
  await expect(files).toContainText('The Downloads folder of this computer');
  await expect(files.getByRole('button', { name: 'Change folder' })).toBeFocused();
  await expect.poll(async () => (await stored(userData)).downloadFolder).toBe('');
});

test('settings are divided into parts, one at a time, and every setting has its place', async ({ launch }) => {
  const { app, ui } = await launch();
  await ui.locator('#menu-button').click();
  await ui.locator('#open-settings').click();
  const parts = panel(ui).getByRole('tab');
  const groups = panel(ui).getByRole('group');
  await expect(parts).toHaveText(['Look and language', 'Tabs and bar', 'Search', 'Pages', 'Start and files', 'Shortcuts', 'Chromium']);
  await expect(panel(ui).getByRole('tab', { selected: true })).toHaveText('Look and language');
  await expect(groups.first()).toHaveAccessibleName('Theme');
  let seen = 0;
  for (const part of await parts.all()) {
    await part.click();
    const name = (await part.textContent())!;
    await expect(panel(ui).getByRole('tab', { selected: true })).toHaveText(name);
    await expect(panel(ui).getByRole('tabpanel')).toHaveCount(1);
    await expect(panel(ui).getByRole('tabpanel', { name })).toBeVisible();
    await expect(panel(ui).getByRole('heading', { level: 3 })).toHaveText(name);
    expect(await panel(ui).locator('.scroll').evaluate((element) => element.scrollTop)).toBe(0);
    await panel(ui).locator('.scroll').evaluate((element) => { element.scrollTop = 9999; });
    seen += await groups.count();
  }
  expect(seen).toBe(await ui.locator(`#settings .scroll fieldset:not(.off)${process.platform === 'win32' ? '' : ':not(#glass-choice)'}`).count());
  await parts.first().click();
  await ui.keyboard.press('ArrowDown');
  await expect(parts.nth(1)).toBeFocused();
  await expect(parts.nth(1)).toHaveAttribute('aria-selected', 'true');
  await ui.keyboard.press('Home');
  await ui.keyboard.press('ArrowUp');
  await expect(parts.last()).toBeFocused();
  await ui.keyboard.press('ArrowDown');
  await expect(parts.first()).toBeFocused();
  await ui.keyboard.press('End');
  await expect(parts.last()).toHaveAttribute('aria-selected', 'true');
  await ui.keyboard.press('Tab');
  expect(await ui.evaluate(() => document.activeElement!.closest('#panel-engine') !== null)).toBe(true);
  await ui.keyboard.press('Escape');
  await ui.locator('#menu-button').click();
  await ui.locator('#open-settings').click();
  await expect(panel(ui).getByRole('tab', { selected: true })).toHaveText('Chromium');
  await ui.keyboard.press('Escape');

  const hidden = await openPrivate(app, ui);
  await hidden.locator('#menu-button').click();
  await hidden.locator('#open-settings').click();
  for (const part of await panel(hidden).getByRole('tab').all()) {
    await part.click();
    expect(await panel(hidden).getByRole('group').count()).toBeGreaterThan(0);
  }
});

test('settings are found in every part by words without accents', async ({ launch }) => {
  const { ui } = await launch();
  await openSettings(ui, 'keys');
  const search = panel(ui).getByLabel('Search settings');
  const groups = panel(ui).getByRole('group');
  const headings = panel(ui).getByRole('heading', { level: 3 });
  await search.fill('language espanol');
  await expect(groups).toHaveCount(1);
  await expect(headings).toHaveText(['Look and language']);
  await expect(panel(ui).getByRole('tab', { selected: true })).toHaveCount(0);
  await expect(panel(ui).getByRole('group', { name: 'Language' })).toBeVisible();
  await search.fill('GOOGLE');
  await expect(groups).toHaveCount(3);
  await expect(panel(ui).getByRole('group', { name: 'Sync through a folder' })).toBeVisible();
  await expect(panel(ui).getByRole('group', { name: 'Search engine', exact: true })).toBeVisible();
  await expect(panel(ui).getByRole('group', { name: 'Chrome Web Store' })).toBeVisible();
  await search.fill('tabs on the side');
  await expect(headings).toHaveText(['Tabs and bar', 'Start and files']);
  await search.fill('pages');
  expect(await headings.count()).toBeGreaterThan(1);
  await search.fill('xyzzy');
  await expect(groups).toHaveCount(0);
  await expect(headings).toHaveCount(0);
  await expect(panel(ui)).toContainText('No setting like this');
  await search.fill('');
  await expect(headings).toHaveText(['Shortcuts']);
  await expect(ui.locator('#settings-empty')).toBeHidden();
  await search.fill('google');
  await showPart(ui, 'pages');
  await expect(search).toHaveValue('');
  await expect(headings).toHaveText(['Pages']);
  await search.fill('xyzzy');
  await ui.keyboard.press('Escape');
  if (await panel(ui).isVisible()) await ui.keyboard.press('Escape');
  await ui.locator('#menu-button').click();
  await ui.locator('#open-settings').click();
  await expect(search).toHaveValue('');
  await expect(headings).toHaveText(['Pages']);
});

const closeWindow = (app: ElectronApplication) => app.evaluate(({ BaseWindow }) => setImmediate(() => BaseWindow.getAllWindows()[0]!.close()));
const answerNow = (app: ElectronApplication, response: number) => app.evaluate(({ dialog }, response) => {
  const questions = ((globalThis as unknown as { questions: string[] }).questions ??= []);
  dialog.showMessageBoxSync = ((_window: unknown, { message }: Electron.MessageBoxSyncOptions) => (questions.push(message), response)) as unknown as typeof dialog.showMessageBoxSync;
}, response);
const questions = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { questions: string[] }).questions);

test('closing a window with several tabs asks only when chosen', async ({ launch, userData }) => {
  const { app, ui } = await launch();
  await openSettings(ui, 'start');
  const choice = panel(ui).getByRole('group', { name: 'Ask before closing' });
  await expect(choice.getByRole('radio', { name: 'Off' })).toBeChecked();
  await choice.getByRole('radio', { name: 'On' }).check({ force: true });
  await expect.poll(async () => (await stored(userData)).closing).toBe('on');
  await ui.keyboard.press('Escape');
  await ui.locator('#new-tab').click();
  await ui.locator('#new-tab').click();
  await expect(tabs(ui)).toHaveCount(3);
  await answerNow(app, 1);
  await closeWindow(app);
  await expect.poll(() => questions(app)).toEqual(['Close the window with tabs: 3?']);
  await ui.waitForTimeout(200);
  await expect(tabs(ui)).toHaveCount(3);
  await answerNow(app, 0);
  const closed = app.waitForEvent('close');
  await closeWindow(app);
  await closed;

  await store(userData, { ...(await stored(userData)), startup: 'blank' });
  const single = await launch();
  await expect(tabs(single.ui)).toHaveCount(1);
  await answerNow(single.app, 1);
  const ended = single.app.waitForEvent('close');
  await closeWindow(single.app);
  await ended;
});

test('without the choice, and when Mellow restarts itself, nothing is asked', async ({ launch, userData }) => {
  const first = await launch();
  await first.ui.locator('#new-tab').click();
  await expect(tabs(first.ui)).toHaveCount(2);
  await answerNow(first.app, 1);
  const closed = first.app.waitForEvent('close');
  await closeWindow(first.app);
  await closed;

  await store(userData, { closing: 'on' });
  const second = await launch();
  await second.ui.locator('#new-tab').click();
  await expect(tabs(second.ui)).toHaveCount(2);
  await answerNow(second.app, 1);
  await second.app.evaluate(({ app }) => { app.relaunch = () => undefined; });
  const ended = second.app.waitForEvent('close');
  await second.ui.evaluate(() => mellow.send({ type: 'restart' })).catch(() => undefined);
  await ended;
});

test('settings move to another profile through a file, with a question about new sites', async ({ launch, userData }) => {
  const file = path.join(userData, 'exported.json');
  const own = { name: 'Mine', url: 'https://search.test/?q=%s' };
  await store(userData, { theme: 'dark', color: '#93BFDD', layout: 'side', corners: 'soft', engines: [own], engine: own.url, tweaks: ['noQuic'], awake: ['confidential.test'], zooms: [['confidential.test', 150]] });
  const first = await launch();
  const saveTo = (app: ElectronApplication, filePath: string) => app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = (async () => ({ canceled: !filePath, filePath })) as unknown as typeof dialog.showSaveDialog; }, filePath);
  await answer(first.app, 0);
  await openSettings(first.ui, 'start');
  const own1 = panel(first.ui).getByRole('group', { name: 'Settings in a file' });
  await saveTo(first.app, '');
  await own1.getByRole('button', { name: 'Save to a file' }).click();
  await first.ui.waitForTimeout(200);
  expect(await asked(first.app)).toEqual([]);
  await saveTo(first.app, file);
  await own1.getByRole('button', { name: 'Save to a file' }).click();
  await expect.poll(async () => (await asked(first.app))?.map(({ message }) => message)).toEqual(['Settings saved to the file.']);
  expect(await readFile(file, 'utf8')).not.toContain('confidential');
  await saveTo(first.app, path.join(userData, 'none', 'x.json'));
  await own1.getByRole('button', { name: 'Save to a file' }).click();
  await expect.poll(async () => (await asked(first.app)).at(-1)!.message).toBe('This file could not be used.');
  await first.app.close();

  const before = { theme: 'light', awake: ['mine.test'], downloadFolder: path.join(userData, 'Downloads') };
  await store(userData, before);
  const { app, ui } = await launch();
  await openSettings(ui, 'start');
  const load = panel(ui).getByRole('button', { name: 'Load from a file' });
  await pick(app, []);
  await answer(app, 1);
  await load.click();
  await ui.waitForTimeout(200);
  expect(await asked(app)).toEqual([]);
  for (const [name, content] of [['evil.json', '{"theme":"dark"}'], ['photo.json', Buffer.alloc(2_000_000, '{')]] as const) {
    await writeFile(path.join(userData, name), content);
    await pick(app, [path.join(userData, name)]);
    const count = (await asked(app)).length;
    await load.click();
    await expect.poll(async () => (await asked(app))?.length).toBe(count + 1);
    expect((await asked(app)).at(-1)!.message).toBe('This is not a Mellow settings file.');
  }
  await pick(app, [file]);
  await load.click();
  await expect.poll(async () => (await asked(app)).length).toBe(3);
  expect((await asked(app))[2]).toMatchObject({ message: 'Replace the current settings?', cancelId: 1, defaultId: 1, detail: expect.stringContaining('search.test') });
  await ui.waitForTimeout(200);
  expect(await stored(userData)).toEqual(before);
  await answer(app, 0);
  await load.click();
  await expect.poll(() => stored(userData)).toMatchObject({ theme: 'dark', color: '#93BFDD', layout: 'side', corners: 'soft', engine: own.url, tweaks: ['noQuic'], awake: ['mine.test'], zooms: [], downloadFolder: before.downloadFolder });
  await expect(ui.locator('body')).toHaveAttribute('data-layout', 'side');
  await showPart(ui, 'engine');
  await expect(panel(ui)).toContainText('Restart Mellow');

  const hidden = await openPrivate(app, ui);
  const count = (await asked(app)).length;
  await openSettings(hidden, 'start');
  await expect(panel(hidden).getByRole('button', { name: 'Load from a file' })).toBeHidden();
  await hidden.evaluate(() => { mellow.send({ type: 'load-settings' }); mellow.send({ type: 'save-settings' }); });
  await hidden.waitForTimeout(300);
  expect((await asked(app)).length).toBe(count);
});

test('hostile settings commands change nothing', async ({ launch, userData }) => {
  await store(userData, { theme: 'dark' });
  const { app, ui } = await launch();
  await openSettings(ui);
  await panel(ui).getByRole('radio', { name: 'Light', exact: true }).check();
  await expect.poll(async () => (await stored(userData)).theme).toBe('light');
  const before = await stored(userData);
  await ui.evaluate(() => {
    const { send } = (globalThis as unknown as { mellow: { send(value: unknown): void } }).mellow;
    for (const value of [
      { type: 'set-color', color: 'red;}*{display:none' },
      { type: 'set-engine', engine: 'https://foreign.test/?q=%s' },
      { type: 'add-engine', name: 'X', url: 'file:///C:/%s' },
      { type: 'set-startup', startup: 'constructor' },
      { type: 'set-start-page', text: 'file:///C:/Windows' },
      { type: 'remove-folder', folder: [] },
      { type: 'set-download-folder', folder: 'C:/Windows' },
    ]) send(value);
  });
  await ui.waitForTimeout(300);
  expect(await stored(userData)).toEqual(before);
  await app.close();
});

for (const theme of ['light', 'dark'] as const) {
  for (const locale of ['pl', 'en-US']) {
    test(`settings and the menu fit the smallest window and are accessible: ${theme}, ${locale}`, async ({ launch, userData }) => {
      await store(userData, { theme, color: '#12AB34', startup: 'page', downloadFolder: path.join(userData, 'Downloads'), engines: [{ name: 'A very long name of an own search engine', url: 'https://a.test/?q=%s' }] });
      const { app, ui } = await launch({ locale });
      await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(640, 460));
      await expect.poll(() => ui.evaluate(() => innerWidth)).toBeLessThanOrEqual(640);
      await ui.locator('#menu-button').click();
      await settle(ui, '#menu');
      expect(await violations(ui)).toEqual([]);
      await ui.locator('#open-settings').click();
      await settle(ui, '#settings');
      await showPart(ui, 'search');
      await ui.locator('#add-engine').click();
      expect(await violations(ui)).toEqual([]);
      const outside = await ui.evaluate(() => [...document.querySelectorAll('#settings *')].filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && (box.right > innerWidth - 12 || box.left < 12);
      }).map((element) => element.outerHTML.slice(0, 80)));
      expect(outside).toEqual([]);
    });
  }
}
