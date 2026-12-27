import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { defaultWords } from '../../src/shared/address.ts';
import { crx, id as extension, zip } from '../crx-file.ts';
import { activeTab, open, openPrivate, tabs, test, waitForPage } from './app.ts';

const page = (title: string) => `<title>${title}</title><h1>${title}</h1>`;
const panel = (ui: Page) => ui.locator('#profiles');
const rows = (ui: Page) => panel(ui).locator('li');
const row = (ui: Page, name: string) => rows(ui).filter({ hasText: name });
const badge = (ui: Page) => ui.locator('#profile-button');
const answer = (app: ElectronApplication, button: number) => app.evaluate(({ dialog }, response) => {
  dialog.showMessageBox = (async () => ({ response, checkboxChecked: false })) as typeof dialog.showMessageBox;
}, button);
const openPanel = async (ui: Page) => {
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.getByRole('button', { name: 'Profiles', exact: true }).click();
  await expect(panel(ui)).toBeVisible();
};
const nextWindow = async (app: ElectronApplication, act: () => Promise<unknown>) => {
  const before = new Set(app.windows());
  await act();
  let opened: Page | undefined;
  await expect.poll(() => (opened = app.windows().find((each) => !before.has(each) && each.url().startsWith('mellow:'))) !== undefined).toBe(true);
  await opened!.locator('body[data-ready]').waitFor();
  return opened!;
};
const add = async (app: ElectronApplication, ui: Page, name: string, color = 'Sky blue') => {
  await openPanel(ui);
  await panel(ui).getByRole('button', { name: 'Add a profile' }).click();
  await panel(ui).getByRole('textbox', { name: 'Name' }).fill(name);
  await panel(ui).getByRole('radio', { name: color }).check();
  return nextWindow(app, () => panel(ui).getByRole('button', { name: 'Save' }).click());
};
const windows = (app: ElectronApplication) => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length);
const listed = async (userData: string) => JSON.parse(await readFile(path.join(userData, 'profiles.json'), 'utf8')) as { profiles: { id: string; name: string; color: string }[]; removed: string[]; last: string };

test('each profile has its own tabs, bookmarks, history, cookies and exceptions', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Home'));
  site.pages.set('/work', page('Office'));
  const { app, ui } = await launch();
  await expect(badge(ui)).toBeHidden();
  await open(ui, site.url);
  await expect(activeTab(ui)).toHaveText('Home');
  const home = await waitForPage(app, (url) => url === `${site.url}/`);
  await home.evaluate(() => { document.cookie = 'who=home; max-age=9999'; localStorage.setItem('who', 'home'); });
  await ui.locator('#bookmark').click();
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.locator('#protection').click();
  await expect(ui.locator('#protection')).toHaveAttribute('aria-checked', 'false');
  await ui.keyboard.press('Escape');

  const work = await add(app, ui, 'Work');
  await expect(tabs(work)).toHaveCount(1);
  await expect(work.locator('#bookmarks li')).toHaveCount(0);
  await expect(badge(work)).toHaveAccessibleName('Profile: Work');
  await expect(badge(ui)).toHaveAccessibleName('Profile: Main');
  expect(await work.evaluate(() => mellow.suggest('127'))).toEqual([]);
  await open(work, `${site.url}/work`);
  const office = await waitForPage(app, (url) => url.endsWith('/work'));
  await office.waitForLoadState();
  expect(await office.evaluate(() => [document.cookie, localStorage.getItem('who')])).toEqual(['', null]);
  await office.evaluate(() => { document.cookie = 'who=work; max-age=9999'; });
  expect(await home.evaluate(() => document.cookie)).toBe('who=home');
  await work.getByRole('button', { name: 'Menu' }).click();
  await expect(work.locator('#protection')).toHaveAttribute('aria-checked', 'true');
  await work.keyboard.press('Escape');
  await expect(tabs(ui)).toHaveText(['Home']);
  expect(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().map((each) => each.getTitle()).sort())).toEqual(['Home - Mellow: Main', 'Office - Mellow: Work']);

  const { profiles: [, saved] } = await listed(userData);
  await expect.poll(() => readFile(path.join(userData, 'profiles', saved!.id, 'session.json'), 'utf8').catch(() => '')).toContain('/work');
  expect(await readFile(path.join(userData, 'history.json'), 'utf8').catch(() => '')).not.toContain('/work');
});

test('the last used profile comes back after a restart, the other one keeps its tabs', async ({ launch, site }) => {
  site.pages.set('/', page('Home'));
  site.pages.set('/work', page('Office'));
  const first = await launch();
  await open(first.ui, site.url);
  await expect(activeTab(first.ui)).toHaveText('Home');
  const work = await add(first.app, first.ui, 'Work');
  await open(work, `${site.url}/work`);
  await expect(activeTab(work)).toHaveText('Office');
  await first.app.close();

  const { app, ui } = await launch();
  await expect(tabs(ui)).toHaveText(['Office']);
  await expect(badge(ui)).toHaveAccessibleName('Profile: Work');
  expect(await windows(app)).toBe(1);
  await badge(ui).click();
  await expect(row(ui, 'Work').locator('.open')).toHaveAttribute('aria-current', 'true');
  const home = await nextWindow(app, () => row(ui, 'Main').locator('.open').click());
  await expect(tabs(home)).toHaveText(['Home']);
});

test('switching to a profile that is open does not open it again', async ({ launch }) => {
  const { app, ui } = await launch();
  const work = await add(app, ui, 'Work');
  await badge(work).click();
  await row(work, 'Main').locator('.open').dblclick();
  await badge(ui).click();
  await row(ui, 'Work').locator('.open').click();
  await expect(panel(ui)).toBeHidden();
  expect(await windows(app)).toBe(2);
});

test('a profile can be renamed and recoloured, also the main one', async ({ launch, userData }) => {
  const { app, ui } = await launch();
  const work = await add(app, ui, 'Work');
  await badge(ui).click();
  await row(ui, 'Main').getByRole('button', { name: 'Change profile Main' }).click();
  const name = panel(ui).getByRole('textbox', { name: 'Name' });
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('Main');
  await name.fill('   ');
  await name.press('Enter');
  await expect(name).toBeVisible();
  await expect(rows(ui)).toContainText(['Main', 'Work']);
  await name.fill('Anna');
  await panel(ui).getByRole('radio', { name: 'Lilac' }).check();
  await name.press('Enter');
  await expect(name).toBeHidden();
  await expect(badge(ui)).toHaveAccessibleName('Profile: Anna');
  await expect(badge(ui).locator('.mark')).toHaveAttribute('data-letter', 'A');
  expect(await badge(ui).locator('.mark').evaluate((mark) => getComputedStyle(mark, '::before').content)).toBe('"A"');
  await badge(work).click();
  await expect(rows(work)).toContainText(['Anna', 'Work']);
  expect((await listed(userData)).profiles[0]).toEqual({ id: 'main', name: 'Anna', color: 'lilac' });
});

test('removing a profile needs consent and deletes its data, others stay', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page'));
  const { app, ui } = await launch();
  await open(ui, site.url);
  await (await waitForPage(app, (url) => url.startsWith(site.url))).evaluate(() => { document.cookie = 'who=home; max-age=9999'; });
  const work = await add(app, ui, 'Work');
  await open(work, `${site.url}/?work`);
  const office = await waitForPage(app, (url) => url.endsWith('?work'));
  await office.evaluate(() => { document.cookie = 'who=work; max-age=9999'; localStorage.setItem('a', 'b'); });
  const { id } = (await listed(userData)).profiles[1]!;
  await expect.poll(() => existsSync(path.join(userData, 'profiles', id, 'session.json'))).toBe(true);

  await answer(app, 1);
  await badge(ui).click();
  await expect(row(ui, 'Main').getByRole('button', { name: /^Remove/ })).toHaveCount(0);
  await row(ui, 'Work').getByRole('button', { name: 'Remove profile Work' }).click();
  await expect(rows(ui)).toHaveCount(2);
  expect(await windows(app)).toBe(2);
  await answer(app, 0);
  await row(ui, 'Work').getByRole('button', { name: 'Remove profile Work' }).click();
  await expect.poll(() => windows(app)).toBe(1);
  await expect(badge(ui)).toBeHidden();
  await expect.poll(() => existsSync(path.join(userData, 'profiles', id))).toBe(false);
  await expect.poll(() => app.evaluate(async ({ session }, name) => (await session.fromPartition(`persist:profile-${name}`).cookies.get({})).length, id)).toBe(0);
  expect(await app.evaluate(async ({ session }) => (await session.fromPartition('persist:web').cookies.get({})).length)).toBe(1);
  expect((await listed(userData)).removed).toEqual([id]);
  await app.close();

  await launch();
  await expect.poll(() => readdir(path.join(userData, 'Partitions'))).toEqual(['web']);
  await expect.poll(async () => (await listed(userData)).removed).toEqual([]);
});

test('removing the only open profile leaves the main one open', async ({ launch }) => {
  const { app, ui } = await launch();
  const work = await add(app, ui, 'Work');
  await ui.getByRole('button', { name: /^Close/ }).click();
  await expect.poll(() => windows(app)).toBe(1);
  await answer(app, 0);
  await badge(work).click();
  const main = await nextWindow(app, () => row(work, 'Work').getByRole('button', { name: /^Remove/ }).click());
  await expect.poll(() => windows(app)).toBe(1);
  await expect(badge(main)).toBeHidden();
  await openPanel(main);
  await expect(rows(main)).toHaveCount(1);
});

test('an extension works only in the profile that has it', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page'));
  const manifest = { manifest_version: 3, name: 'Locker', version: '1.0', action: {}, background: { service_worker: 'sw.js' }, content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['c.js'] }], host_permissions: ['http://127.0.0.1/*'], permissions: ['storage', 'tabs', 'cookies'] };
  const worker = `chrome.runtime.onMessage.addListener((_message, _sender, reply) => {
    Promise.all([chrome.tabs.query({}), chrome.windows.getAll({}), chrome.cookies.getAll({})]).then(([tabs, windows, cookies]) => reply([tabs.map(({ url }) => url), windows.length, cookies.map(({ value }) => value)]));
    return true;
  });`;
  const files = { 'manifest.json': JSON.stringify(manifest), 'sw.js': worker, 'c.js': 'chrome.runtime.sendMessage("co").then((seen) => { document.documentElement.dataset.seen = JSON.stringify(seen); });' };
  const body = crx(zip(Object.entries(files).map(([name, data]) => ({ name, data })))).toString('base64');
  const { app, ui } = await launch();
  await app.evaluate(({ session }, given) => session.fromPartition('mellow-service').protocol.handle('https', () => new Response(Buffer.from(given, 'base64'))), body);
  await answer(app, 0);
  const install = async (target: Page) => {
    await target.evaluate(() => mellow.send({ type: 'tune', name: 'webStore', value: 'on' }));
    await target.evaluate((id) => mellow.extensions({ type: 'install', id }), extension);
  };
  const seen = async (part: string) => (await waitForPage(app, (url) => url.endsWith(part))).evaluate(() => document.documentElement.dataset.seen);

  const work = await add(app, ui, 'Work');
  await install(work);
  await expect(work.locator('#extension-buttons button')).toHaveCount(1);
  await expect(ui.locator('#extension-buttons button')).toHaveCount(0);
  await open(ui, `${site.url}/?home`);
  await (await waitForPage(app, (url) => url.endsWith('?home'))).evaluate(() => { document.cookie = 'who=home'; });
  await open(work, `${site.url}/?work`);
  await expect.poll(() => seen('?work')).toBe(JSON.stringify([[`${site.url}/?work`], 1, []]));
  expect(await seen('?home')).toBeUndefined();

  await install(ui);
  await expect(ui.locator('#extension-buttons button')).toHaveCount(1);
  await open(ui, `${site.url}/?home2`);
  await expect.poll(() => seen('?home2')).toBe(JSON.stringify([[`${site.url}/?home2`], 1, ['home']]));
  await open(work, `${site.url}/?work2`);
  await expect.poll(() => seen('?work2')).toBe(JSON.stringify([[`${site.url}/?work2`], 1, []]));
  const { id } = (await listed(userData)).profiles[1]!;
  expect(existsSync(path.join(userData, 'profiles', id, 'extensions', extension))).toBe(true);
});

test('language and theme are shared by all profiles', async ({ launch }) => {
  const { app, ui } = await launch();
  const work = await add(app, ui, 'Work');
  await work.getByRole('button', { name: 'Menu' }).click();
  await work.getByRole('button', { name: 'Settings' }).click();
  await work.getByRole('radio', { name: 'English' }).check();
  await expect(badge(ui)).toHaveAccessibleName('Profile: Main');
  await app.close();
  const again = await launch();
  await expect(badge(again.ui)).toHaveAccessibleName('Profile: Work');
});

test('a new profile searches Wikipedia in the language of Mellow, not of Windows', async ({ launch, userData }) => {
  await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ language: 'en' }));
  const { app, ui } = await launch({ locale: 'pl' });
  const work = await nextWindow(app, () => ui.evaluate(() => mellow.send({ type: 'add-profile', name: 'Work', color: 'sky' })));
  await work.evaluate(() => mellow.send({ type: 'set-layout', layout: 'side' }));
  const { id } = (await listed(userData)).profiles[1]!;
  await expect.poll(async () => JSON.parse(await readFile(path.join(userData, 'profiles', id, 'settings.json'), 'utf8').catch(() => '{}')).words).toEqual(defaultWords('en'));
});

test('a private window belongs to no profile', async ({ launch }) => {
  const { app, ui } = await launch();
  await add(app, ui, 'Work');
  const hidden = await openPrivate(app, ui);
  await expect(badge(hidden)).toBeHidden();
  await hidden.getByRole('button', { name: 'Menu' }).click();
  await expect(hidden.getByRole('button', { name: 'Profiles', exact: true })).toBeHidden();
  await hidden.evaluate(() => { mellow.send({ type: 'add-profile', name: 'Foreign', color: 'sky' }); mellow.send({ type: 'open-profile', id: 'main' }); });
  await openPanel(ui);
  await expect(rows(ui)).toHaveCount(2);
});

test('a link from another program opens in the profile used last', async ({ launch, site }) => {
  site.pages.set('/', page('From mail'));
  const { app, ui } = await launch();
  const work = await add(app, ui, 'Work');
  await app.evaluate(({ app }, url) => { app.emit('second-instance', {}, ['mellow', url]); }, site.url);
  await expect(activeTab(work)).toHaveText('From mail');
  await expect(tabs(ui)).toHaveCount(1);
  await expect(activeTab(ui)).not.toHaveText('From mail');
});

test('a name with markup is only text and a damaged list keeps the main data', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Home'));
  const first = await launch();
  await open(first.ui, site.url);
  await expect(activeTab(first.ui)).toHaveText('Home');
  const work = await add(first.app, first.ui, '<img src=x onerror=1>');
  await expect(badge(work)).toHaveAccessibleName('Profile: <img src=x onerror=1>');
  await badge(work).click();
  await expect(rows(work).locator('img')).toHaveCount(0);
  await first.app.close();
  await writeFile(path.join(userData, 'profiles.json'), '{"profiles":');
  const { ui } = await launch();
  await expect(tabs(ui)).toHaveText(['Home']);
});

test('the menu and the panel fit in the smallest window', async ({ launch, site }) => {
  site.pages.set('/', page('Home'));
  const { app, ui } = await launch();
  await add(app, ui, 'Work');
  await add(app, ui, 'W'.repeat(40));
  await open(ui, site.url);
  await expect(activeTab(ui)).toHaveText('Home');
  await app.evaluate(({ BaseWindow }) => { for (const window of BaseWindow.getAllWindows()) window.setSize(640, 460); });
  await expect.poll(() => ui.evaluate(() => innerWidth)).toBeLessThan(645);
  const fits = (selector: string) => ui.locator(selector).evaluate((element) => {
    const { top, bottom, left, right } = element.getBoundingClientRect();
    return top >= 0 && left >= 0 && bottom <= innerHeight && right <= innerWidth && element.scrollWidth <= element.clientWidth;
  });
  await ui.getByRole('button', { name: 'Menu' }).click();
  await expect(ui.locator('#menu')).toHaveCSS('opacity', '1');
  expect(await fits('#menu')).toBe(true);
  await ui.locator('#check-updates').scrollIntoViewIfNeeded();
  await expect(ui.locator('#check-updates')).toBeInViewport({ ratio: 1 });
  await ui.locator('#open-profiles').click();
  await row(ui, 'Work').getByRole('button', { name: /^Change/ }).click();
  expect(await fits('#profiles')).toBe(true);
  await expect(panel(ui).getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 });
  expect(await ui.evaluate(() => document.querySelector('header')!.scrollWidth <= innerWidth)).toBe(true);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`the panel is accessible and works with the keyboard: ${scheme}`, async ({ launch }) => {
    const { app, ui } = await launch();
    await add(app, ui, 'Work');
    await ui.evaluate((theme) => mellow.send({ type: 'set-theme', theme }), scheme);
    await badge(ui).focus();
    await ui.keyboard.press('Enter');
    await expect(panel(ui)).toBeVisible();
    await panel(ui).getByRole('button', { name: 'Add a profile' }).press('Enter');
    await expect(panel(ui).getByRole('textbox', { name: 'Name' })).toBeFocused();
    await expect(panel(ui)).toHaveCSS('opacity', '1');
    const { violations } = await new AxeBuilder({ page: ui }).setLegacyMode().include('#profiles').include('#profile-button').analyze();
    expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
    await panel(ui).getByRole('button', { name: 'Cancel' }).press('Enter');
    await expect(panel(ui).getByRole('button', { name: 'Add a profile' })).toBeFocused();
    await ui.keyboard.press('Escape');
    await expect(panel(ui)).toBeHidden();
  });
}
