import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, address, catchMenu, type Mellow, open, openPrivate, pressInPage, shownPages, tabs, test, waitForPage } from './app.ts';

const page = (title: string, body = '') => `<!doctype html><title>${title}</title><h1>${title}</h1>${body}`;
const panel = (ui: Page) => ui.locator('#spaces');
const button = (ui: Page) => ui.locator('#space-button');
const row = (ui: Page, name: string) => panel(ui).locator('li').filter({ hasText: name });
const paths = async (app: ElectronApplication) => Object.keys(await shownPages(app)).sort();
const serve = (pages: Map<string, unknown>, names: string) => [...names].forEach((name) => pages.set(`/${name}`, page(name.toUpperCase())));
const session = async (userData: string) => JSON.parse(await readFile(path.join(userData, 'session.json'), 'utf8'));

async function fill({ ui }: Pick<Mellow, 'ui'>, url: string, names: string): Promise<void> {
  for (const name of names) {
    if (await address(ui).inputValue()) await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
    await open(ui, `${url}/${name}`);
    await expect(activeTab(ui)).toHaveText(name.toUpperCase());
  }
}

async function openPanel(ui: Page): Promise<void> {
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.getByRole('button', { name: 'Spaces', exact: true }).click();
  await expect(panel(ui)).toBeVisible();
}

async function add(ui: Page, name: string, color = 'Sage'): Promise<void> {
  await openPanel(ui);
  await panel(ui).getByRole('button', { name: 'Add a space' }).click();
  await panel(ui).getByRole('textbox', { name: 'Name' }).fill(name);
  await panel(ui).getByRole('radio', { name: color }).check();
  await panel(ui).getByRole('button', { name: 'Save' }).click();
  await expect(panel(ui)).toBeHidden();
  await expect(button(ui)).toHaveAccessibleName(`Space: ${name}`);
}

async function enter(ui: Page, name: string): Promise<void> {
  await button(ui).click();
  await row(ui, name).locator('.open').click();
  await expect(button(ui)).toHaveAccessibleName(`Space: ${name}`);
}

const answer = (app: ElectronApplication, response: number) => app.evaluate(({ dialog }, choice) => {
  const state = globalThis as unknown as { asked: string[] };
  state.asked ??= [];
  dialog.showMessageBox = (async (_window: unknown, { message, detail }: Electron.MessageBoxOptions) => { state.asked.push(`${message} ${detail}`); return { response: choice, checkboxChecked: false }; }) as typeof dialog.showMessageBox;
  dialog.showMessageBoxSync = ((_window: unknown, { message }: Electron.MessageBoxSyncOptions) => { state.asked.push(message); return choice; }) as typeof dialog.showMessageBoxSync;
}, response);
const asked = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);

test('each space has its own tabs, and switching brings back the page left there', async ({ launch, site }) => {
  serve(site.pages, 'abcd');
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, 'ab');
  await expect(button(ui)).toBeHidden();
  await tabs(ui).first().click();
  await add(ui, 'School');
  await expect(tabs(ui)).toHaveText(['New tab']);
  await expect(address(ui)).toBeFocused();
  await expect(button(ui)).toHaveText(/School/);
  expect(await paths(app)).toEqual([]);
  await fill(launched, site.url, 'cd');

  await enter(ui, 'Main');
  await expect(tabs(ui)).toHaveText(['A', 'B']);
  await expect(activeTab(ui)).toHaveText('A');
  await expect(address(ui)).toHaveValue(`${site.url}/a`);
  await expect.poll(() => paths(app)).toEqual(['/a']);
  await enter(ui, 'School');
  await expect(tabs(ui)).toHaveText(['C', 'D']);
  await expect(activeTab(ui)).toHaveText('D');
  await expect.poll(() => paths(app)).toEqual(['/d']);

  await button(ui).click();
  await expect(row(ui, 'School').locator('.open')).toHaveAttribute('aria-current', 'true');
  await expect(row(ui, 'Main').locator('.detail')).toHaveText('Tabs: 2');
  await ui.keyboard.press('Escape');
  await pressInPage(app, '/d', 'E', ['control', 'shift']);
  await expect(tabs(ui)).toHaveText(['A', 'B']);
  await pressInPage(app, '/a', 'E', ['control', 'shift']);
  await expect(tabs(ui)).toHaveText(['C', 'D']);
});

test('logins and bookmarks are shared between spaces', async ({ launch, site }) => {
  serve(site.pages, 'ab');
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, 'a');
  await (await waitForPage(app, (url) => url.endsWith('/a'))).evaluate(() => { document.cookie = 'who=ann; max-age=9999'; });
  await ui.locator('#bookmark').click();
  await add(ui, 'Home');
  await expect(ui.locator('#bookmarks li')).toHaveCount(1);
  await fill(launched, site.url, 'b');
  expect(await (await waitForPage(app, (url) => url.endsWith('/b'))).evaluate(() => document.cookie)).toBe('who=ann');
});

test('cookies of a page open in another space are not cleared', async ({ launch, site }) => {
  serve(site.pages, 'ab');
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, 'a');
  await (await waitForPage(app, (url) => url.endsWith('/a'))).evaluate(() => { document.cookie = 'who=ann; max-age=9999'; });
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as typeof dialog.showMessageBox; });
  await ui.evaluate(() => mellow.siteData({ type: 'set-forgetting', on: true }));
  await add(ui, 'Home');
  await fill(launched, site.url, 'b');
  const cookies = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().find((each) => each.getURL().startsWith('http'))?.session.cookies.get({ name: 'who' }).then(({ length }) => length));
  await ui.getByRole('button', { name: 'Close tab B', exact: true }).click();
  await ui.waitForTimeout(1_000);
  expect(await cookies()).toBe(1);
  await enter(ui, 'Main');
  await ui.evaluate(() => mellow.send({ type: 'new-tab' }));
  await expect(tabs(ui)).toHaveCount(2);
  await ui.getByRole('button', { name: 'Close tab A', exact: true }).click();
  await expect.poll(() => app.evaluate(({ session }, partition) => session.fromPartition(partition).cookies.get({ name: 'who' }).then(({ length }) => length), 'persist:web')).toBe(0);
});

test('spaces come back after a restart with their colours, groups, pinned tabs and splits', async ({ launch, site, userData }) => {
  serve(site.pages, 'abcde');
  const first = await launch();
  await fill(first, site.url, 'ab');
  await add(first.ui, 'School', 'Sky blue');
  await fill(first, site.url, 'cde');
  const menu = await catchMenu(first.app);
  await menu.choose(first.ui, 'C', 'Pin tab');
  await menu.choose(first.ui, 'D', 'Open in Split View');
  await expect.poll(() => paths(first.app)).toEqual(['/d', '/e']);
  await enter(first.ui, 'Main');
  await first.app.close();
  const saved = await session(userData);
  expect(saved.tabs.map(({ title }: { title: string }) => title)).toEqual(['A', 'B']);
  expect(saved.spaces.map(({ name, color, tabs: list }: { name: string; color: string; tabs?: unknown[] }) => [name, color, list?.length ?? null])).toEqual([['', 'rose', null], ['School', 'sky', 3]]);

  const second = await launch();
  await expect(tabs(second.ui)).toHaveText(['A', 'B']);
  await expect(activeTab(second.ui)).toHaveText('B');
  expect(await second.app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((each) => /\/[cde]$/.test(each.getURL())).length)).toBe(0);
  await enter(second.ui, 'School');
  await expect(tabs(second.ui)).toHaveCount(3);
  await expect(second.ui.locator('#tabs > li.pinned')).toHaveCount(1);
  await expect.poll(() => paths(second.app)).toEqual(['/d', '/e']);
  await expect(button(second.ui)).toHaveAttribute('data-color', 'sky');
  await second.app.close();
  const third = await launch();
  await expect(button(third.ui)).toHaveAccessibleName('Space: School');
  await expect.poll(() => paths(third.app)).toEqual(['/d', '/e']);
});

test('a tab moves to another space, and an emptied space stays open', async ({ launch, site }) => {
  serve(site.pages, 'abc');
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, 'abc');
  await add(ui, 'Home');
  await enter(ui, 'Main');
  const menu = await catchMenu(app);
  await menu.choose(ui, 'A', 'Home');
  await expect(tabs(ui)).toHaveText(['B', 'C']);
  await expect(activeTab(ui)).toHaveText('C');
  await menu.choose(ui, 'B', 'Open in Split View');
  await expect.poll(() => paths(app)).toEqual(['/b', '/c']);
  await menu.choose(ui, 'B (in Split View with: C)', 'Home');
  await expect.poll(() => paths(app)).toEqual(['/c']);
  await menu.choose(ui, 'C', 'Home');
  await expect(tabs(ui)).toHaveText(['New tab']);
  await expect.poll(() => paths(app)).toEqual([]);
  await enter(ui, 'Home');
  await expect(tabs(ui)).toHaveText(['New tab', 'A', 'B', 'C']);
  await expect(activeTab(ui)).toHaveText('C');
  await expect.poll(() => paths(app)).toEqual(['/c']);
});

test('the list of open tabs finds pages in every space and goes there', async ({ launch, site }) => {
  serve(site.pages, 'ab');
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, 'a');
  await add(ui, 'School');
  await fill(launched, site.url, 'b');
  await pressInPage(app, '/b', 'A', ['control', 'shift']);
  const options = ui.locator('#switcher-tabs li');
  await expect(options).toHaveCount(2);
  await ui.locator('#switcher-search').fill('main');
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText('Main');
  await ui.keyboard.press('Enter');
  await expect(button(ui)).toHaveAccessibleName('Space: Main');
  await expect(activeTab(ui)).toHaveText('A');
  await expect.poll(() => paths(app)).toEqual(['/a']);
});

test('closing the last tab keeps other spaces, and closing the window counts all tabs', async ({ launch, site }) => {
  serve(site.pages, 'abc');
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, 'ab');
  await add(ui, 'Home');
  await fill(launched, site.url, 'c');
  await ui.getByRole('button', { name: 'Close tab C', exact: true }).click();
  await expect(tabs(ui)).toHaveText(['New tab']);
  await enter(ui, 'Main');
  await ui.evaluate(() => mellow.send({ type: 'reopen-tab' }));
  await expect(button(ui)).toHaveAccessibleName('Space: Home');
  await expect(activeTab(ui)).toHaveText('C');
  await ui.evaluate(() => mellow.send({ type: 'tune', name: 'closing', value: 'on' }));
  await answer(app, 1);
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.close());
  await expect.poll(() => asked(app)).toEqual(['Close the window with tabs: 4?']);
  await answer(app, 0);
});

test('removing a space asks once, and its tabs are closed, moved or left alone', async ({ launch, site }) => {
  serve(site.pages, 'abcd');
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, 'a');
  await add(ui, 'Home');
  await fill(launched, site.url, 'bc');
  const remove = async (name: string) => {
    await button(ui).click();
    await row(ui, name).getByRole('button', { name: `Remove space ${name}` }).click();
  };
  await answer(app, 2);
  await remove('Home');
  await expect.poll(() => asked(app)).toEqual(['Remove space “Home”? Tabs open in it: 2.']);
  await expect(row(ui, 'Home')).toHaveCount(1);
  await ui.keyboard.press('Escape');
  await answer(app, 1);
  await remove('Home');
  await expect(button(ui)).toBeHidden();
  await expect(tabs(ui)).toHaveText(['A', 'B', 'C']);
  await expect(activeTab(ui)).toHaveText('A');

  await add(ui, 'Work');
  await fill(launched, site.url, 'd');
  await answer(app, 0);
  await remove('Work');
  await expect(tabs(ui)).toHaveText(['A', 'B', 'C']);
  await expect(button(ui)).toBeHidden();
  await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((each) => each.getURL().endsWith('/d')).length)).toBe(0);
  await add(ui, 'Empty');
  const before = (await asked(app)).length;
  await remove('Empty');
  await expect(button(ui)).toBeHidden();
  expect(await asked(app)).toHaveLength(before);
  await ui.evaluate(() => mellow.send({ type: 'reopen-tab' }));
  await expect(activeTab(ui)).toHaveText('D');
});

test('a page that refuses to close keeps its space', async ({ launch, site }) => {
  serve(site.pages, 'a');
  site.pages.set('/stubborn', page('STUBBORN', '<input><script>addEventListener("beforeunload", (event) => event.preventDefault())</script>'));
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, 'a');
  await add(ui, 'Home');
  await open(ui, `${site.url}/stubborn`);
  const stubborn = await waitForPage(app, (url) => url.endsWith('/stubborn'));
  await stubborn.locator('input').click();
  await stubborn.keyboard.type('x');
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as typeof dialog.showMessageBox;
    dialog.showMessageBoxSync = (() => 1) as typeof dialog.showMessageBoxSync;
  });
  await button(ui).click();
  await row(ui, 'Home').getByRole('button', { name: 'Remove space Home' }).click();
  await expect(button(ui)).toHaveAccessibleName('Space: Home');
  await expect(activeTab(ui)).toHaveText('STUBBORN');
  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = (() => 0) as typeof dialog.showMessageBoxSync; });
  await expect(panel(ui)).toBeVisible();
  await row(ui, 'Home').getByRole('button', { name: 'Remove space Home' }).click();
  await expect(tabs(ui)).toHaveText(['A']);
  await expect(button(ui)).toBeHidden();
  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = (() => 0) as typeof dialog.showMessageBoxSync; });
});

test('a space gets a new name and colour, and a name is required', async ({ launch }) => {
  const { ui } = await launch();
  await openPanel(ui);
  await expect(row(ui, 'Main').getByRole('button', { name: 'Remove space Main' })).toBeHidden();
  await row(ui, 'Main').getByRole('button', { name: 'Change space Main' }).click();
  await panel(ui).getByRole('textbox', { name: 'Name' }).fill('  ');
  await panel(ui).getByRole('button', { name: 'Save' }).click();
  expect(await panel(ui).getByRole('textbox', { name: 'Name' }).evaluate((input: HTMLInputElement) => input.validationMessage)).toBe('Enter a space name.');
  await panel(ui).getByRole('textbox', { name: 'Name' }).fill('<b>Work</b>');
  await panel(ui).getByRole('radio', { name: 'Lilac' }).check();
  await panel(ui).getByRole('button', { name: 'Save' }).click();
  await expect(row(ui, '<b>Work</b>').locator('.mark')).toHaveAttribute('data-color', 'lilac');
  await ui.keyboard.press('Escape');
  await add(ui, 'Home');
  await enter(ui, '<b>Work</b>');
  await expect(button(ui)).toHaveAttribute('data-color', 'lilac');
});

test('a page in a hidden space falls asleep and cannot show itself', async ({ launch, site }) => {
  site.pages.set('/a', page('A', '<input autofocus><script>setInterval(() => { window.focus(); document.querySelector("input").focus(); window.open("/b"); }, 100)</script>'));
  serve(site.pages, 'b');
  const launched = await launch();
  const { app, ui } = launched;
  await app.evaluate(() => {
    const original = globalThis.setTimeout;
    globalThis.setTimeout = ((run: () => void, time: number, ...rest: []) => original(run, time === 30 * 60_000 ? 2_000 : time, ...rest)) as typeof setTimeout;
  });
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('A');
  await add(ui, 'Home');
  await ui.waitForTimeout(1_000);
  await expect(tabs(ui)).toHaveText(['New tab']);
  await expect(address(ui)).toBeFocused();
  expect(await paths(app)).toEqual([]);
  await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((each) => each.getURL().endsWith('/a')).length), { timeout: 10_000 }).toBe(0);
  await enter(ui, 'Main');
  await expect.poll(() => paths(app)).toEqual(['/a']);
});

test('starting with an empty page keeps the spaces and only their pinned tabs', async ({ launch, site, userData }) => {
  serve(site.pages, 'abcd');
  const first = await launch();
  await fill(first, site.url, 'ab');
  const menu = await catchMenu(first.app);
  await menu.choose(first.ui, 'A', 'Pin tab');
  await add(first.ui, 'Home');
  await fill(first, site.url, 'cd');
  await menu.choose(first.ui, 'D', 'Pin tab');
  await first.ui.evaluate(() => mellow.send({ type: 'set-startup', startup: 'blank' }));
  await first.app.close();
  expect((await session(userData)).spaces).toHaveLength(2);
  const second = await launch();
  await expect(tabs(second.ui)).toHaveText(['D', 'New tab']);
  await enter(second.ui, 'Main');
  await expect(tabs(second.ui)).toHaveText(['A']);
});

test('private windows have spaces too and write nothing', async ({ launch, site, userData }) => {
  serve(site.pages, 'a');
  const { app, ui } = await launch();
  const secret = await openPrivate(app, ui);
  await add(secret, 'Secret');
  await fill({ ui: secret }, site.url, 'a');
  await expect(button(ui)).toBeHidden();
  await app.close();
  expect(await readFile(path.join(userData, 'session.json'), 'utf8').catch(() => '')).not.toContain('Secret');
});

for (const theme of ['light', 'dark'] as const) {
  test(`spaces are accessible in the ${theme} theme and fit both layouts`, async ({ launch }) => {
    const { app, ui } = await launch();
    await ui.evaluate((name) => mellow.send({ type: 'set-theme', theme: name }), theme);
    await add(ui, 'A very long name of a space for studies', 'Lilac');
    const audit = async () => (await new AxeBuilder({ page: ui }).setLegacyMode().analyze()).violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)]);
    const fits = () => button(ui).evaluate((element) => {
      const { left, right } = element.getBoundingClientRect();
      const tab = document.querySelector('#tabs')!.getBoundingClientRect();
      const isSide = document.body.dataset.layout === 'side';
      return left >= 0 && right <= innerWidth && right - left >= 24 && (isSide || right <= tab.left);
    });
    expect(await audit()).toEqual([]);
    await button(ui).click();
    await expect(panel(ui)).toBeVisible();
    expect(await audit()).toEqual([]);
    await ui.keyboard.press('Escape');
    await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(300, 300));
    await expect.poll(fits).toBe(true);
    await ui.evaluate(() => mellow.send({ type: 'set-layout', layout: 'side' }));
    await expect(ui.locator('body')).toHaveAttribute('data-layout', 'side');
    await expect.poll(fits).toBe(true);
    await ui.evaluate(() => mellow.send({ type: 'fold-side', on: true }));
    await expect(ui.locator('body')).toHaveClass(/folded/);
    await expect.poll(fits).toBe(true);
    await button(ui).click();
    await expect(panel(ui)).toBeVisible();
    const box = (await panel(ui).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(await ui.evaluate(() => innerWidth));
  });
}
