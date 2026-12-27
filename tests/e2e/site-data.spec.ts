import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { open, openPrivate, tabs, test, waitForPage } from './app.ts';

const page = (title: string) => `<title>${title}</title><h1>${title}</h1>`;
const answer = (app: ElectronApplication, button: number) => app.evaluate(({ dialog }, response) => {
  dialog.showMessageBox = (async () => ({ response, checkboxChecked: false })) as typeof dialog.showMessageBox;
}, button);
const openPanel = async (ui: Page) => {
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.getByRole('button', { name: 'Cookies and site data' }).click();
  await expect(ui.locator('#site-data')).toBeVisible();
};
const sites = (ui: Page) => ui.locator('#site-data li .title');
const forgetting = (ui: Page) => ui.getByRole('switch', { name: 'Delete when a site is closed' });
const cookies = (app: ElectronApplication) => app.evaluate(async ({ session }) => (await session.fromPartition('persist:web').cookies.get({})).map(({ domain, name }) => `${domain} ${name}`).sort());
const sign = (target: Page) => target.evaluate(async () => {
  document.cookie = 'session=yes; max-age=99999';
  localStorage.setItem('data', 'yes');
  await new Promise((resolve) => { indexedDB.open('database').onsuccess = resolve; });
});
const traces = (target: Page) => target.evaluate(async () => [document.cookie, localStorage.getItem('data'), (await indexedDB.databases()).length]);
const newTab = async (app: ElectronApplication, ui: Page, url: string) => {
  await ui.locator('#new-tab').click();
  await open(ui, url);
  const target = await waitForPage(app, (current) => current.startsWith(url));
  await target.waitForLoadState();
  return target;
};

test('cookies can be seen and deleted for one site or for all, history stays', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page'));
  const other = site.url.replace('127.0.0.1', 'localhost');
  const { app, ui } = await launch();
  await openPanel(ui);
  await expect(ui.getByText('No site has saved cookies.')).toBeVisible();
  await expect(ui.getByRole('button', { name: 'Delete cookies of all sites' })).toBeHidden();
  await ui.keyboard.press('Escape');
  const first = await newTab(app, ui, site.url);
  const second = await newTab(app, ui, other);
  for (const target of [first, second]) await sign(target);

  await openPanel(ui);
  await expect(sites(ui)).toHaveText(['127.0.0.1', 'localhost']);
  await expect(ui.locator('#site-data li .detail').first()).toHaveText('Cookies: 1');
  expect((await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html])).toEqual([]);
  await ui.getByRole('button', { name: 'Delete cookies and data of 127.0.0.1' }).press('Enter');
  await expect(sites(ui)).toHaveText(['localhost']);
  await expect(ui.getByRole('button', { name: 'Delete cookies and data of localhost' })).toBeFocused();
  expect(await traces(first)).toEqual(['', null, 0]);
  expect(await traces(second)).toEqual(['session=yes', 'yes', 1]);

  await answer(app, 1);
  await ui.getByRole('button', { name: 'Delete cookies of all sites' }).click();
  await expect(sites(ui)).toHaveText(['localhost']);
  await answer(app, 0);
  await ui.getByRole('button', { name: 'Delete cookies of all sites' }).click();
  await expect(sites(ui)).toHaveCount(0);
  await expect(forgetting(ui)).toBeFocused();
  expect(await traces(second)).toEqual(['', null, 0]);
  await app.close();
  expect(await readFile(path.join(userData, 'history.json'), 'utf8')).toContain('localhost');
});

test('with the option on, data goes away with the last tab of a site, pinned sites stay', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page'));
  const urls = [site.url, site.url.replace('127.0.0.1', 'localhost'), site.url.replace('127.0.0.1', 'third.localhost')] as const;
  const { app, ui } = await launch();
  const all: Page[] = [];
  for (const url of urls) all.push(await newTab(app, ui, url));
  const twin = await newTab(app, ui, `${urls[1]}/?second`);
  for (const target of all) await sign(target);
  const close = (index: number) => tabs(ui).nth(index).locator('.close').dispatchEvent('click');

  await close(4);
  await expect(tabs(ui)).toHaveCount(4);
  await close(3);
  await expect(tabs(ui)).toHaveCount(3);
  await expect.poll(() => cookies(app)).toHaveLength(3);
  expect(twin.isClosed()).toBe(true);

  await openPanel(ui);
  await answer(app, 1);
  await forgetting(ui).click();
  await expect(forgetting(ui)).toHaveAttribute('aria-checked', 'false');
  await expect.poll(() => cookies(app)).toHaveLength(3);
  await answer(app, 0);
  await forgetting(ui).click();
  await expect(forgetting(ui)).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => cookies(app)).toEqual(['127.0.0.1 session', 'localhost session']);
  await ui.getByRole('button', { name: 'Stay signed in to localhost' }).click();
  await expect(ui.getByRole('button', { name: 'Stay signed in to localhost' })).toHaveAttribute('aria-pressed', 'true');
  await expect(ui.getByRole('button', { name: 'Stay signed in to localhost' })).toBeFocused();
  await ui.keyboard.press('Escape');

  await newTab(app, ui, `${urls[0]}/?second`);
  await expect(tabs(ui)).toHaveCount(4);
  await close(1);
  await expect(tabs(ui)).toHaveCount(3);
  await ui.waitForTimeout(500);
  expect(await cookies(app)).toEqual(['127.0.0.1 session', 'localhost session']);
  await close(2);
  await expect.poll(() => cookies(app)).toEqual(['localhost session']);
  await close(1);
  await expect(tabs(ui)).toHaveCount(1);
  const back = await newTab(app, ui, urls[1]);
  expect(await traces(back)).toEqual(['session=yes', 'yes', 1]);
  const clean = await newTab(app, ui, urls[0]);
  expect(await traces(clean)).toEqual(['', null, 0]);
  await app.close();
  expect(JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'))).toMatchObject({ forgetting: true, kept: ['localhost'] });
});

test('closing the last tab clears its site before the program ends, open tabs survive a restart', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page'));
  const first = await launch();
  const target = await newTab(first.app, first.ui, site.url);
  await sign(target);
  await answer(first.app, 0);
  await openPanel(first.ui);
  await forgetting(first.ui).click();
  await expect(forgetting(first.ui)).toHaveAttribute('aria-checked', 'true');
  await first.app.close();

  const second = await launch();
  const restored = await waitForPage(second.app, (url) => url.startsWith(site.url));
  await restored.waitForLoadState();
  expect(await traces(restored)).toEqual(['session=yes', 'yes', 1]);
  const closed = second.app.waitForEvent('close');
  await expect(tabs(second.ui)).toHaveCount(1);
  await tabs(second.ui).first().locator('.close').dispatchEvent('click');
  await closed;

  const saved = JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'));
  expect(saved.forgetting).toBe(true);
  const third = await launch();
  expect(await cookies(third.app)).toEqual([]);
  expect(await traces(await newTab(third.app, third.ui, site.url))).toEqual(['', null, 0]);
});

test('private windows cannot see or change the data of ordinary sites', async ({ launch, site }) => {
  site.pages.set('/', page('Page'));
  const { app, ui } = await launch();
  await sign(await newTab(app, ui, site.url));
  const hidden = await openPrivate(app, ui);
  expect(await hidden.evaluate(() => mellow.siteData({ type: 'forget', site: '127.0.0.1' }))).toBeNull();
  await hidden.getByRole('button', { name: 'Menu' }).click();
  await expect(hidden.getByRole('button', { name: 'Cookies and site data' })).toBeHidden();
  expect(await cookies(app)).toHaveLength(1);
});
