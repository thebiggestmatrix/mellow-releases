import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, open, openPrivate, pressInPage, showPart, tabs, test, waitForPage } from './app.ts';

const page = (title: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>`;
const panel = (ui: Page) => ui.locator('#settings');
const group = (ui: Page, name: string) => panel(ui).getByRole('group', { name, exact: true });
const openSettings = async (ui: Page, part = 'look') => {
  await ui.locator('#menu-button').click();
  await ui.locator('#open-settings').click();
  await expect(panel(ui)).toBeVisible();
  await showPart(ui, part);
};
const stored = async (userData: string) => JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'));
const store = (userData: string, settings: object) => writeFile(path.join(userData, 'settings.json'), JSON.stringify(settings));
const pageBounds = (app: ElectronApplication, part: string) => app.evaluate(({ BaseWindow, WebContentsView }, part) => {
  for (const window of BaseWindow.getAllWindows()) {
    const view = window.contentView.children.find((child) => child instanceof WebContentsView && child.webContents.getURL().includes(part));
    if (view) return { ...view.getBounds(), all: window.getContentSize() };
  }
  return null;
}, part);
const headerHeight = (ui: Page) => ui.locator('header').evaluate((header) => header.getBoundingClientRect().height);
const violations = async (ui: Page) => (await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html]);
const shortNaps = (app: ElectronApplication, minutes: number) => app.evaluate((_electron, minutes) => {
  const original = globalThis.setTimeout;
  globalThis.setTimeout = ((run: () => void, time: number, ...rest: []) => original(run, time === minutes * 60_000 ? 300 : time, ...rest)) as typeof setTimeout;
}, minutes);
const asleep = (ui: Page) => ui.locator('#tabs img[src="logo/sleeping-tab.svg"]:visible');
const keyButton = (ui: Page, name: string) => panel(ui).locator('#keys').getByRole('button', { name });

test('corners and bar height change at once on the bar, the page and after a restart', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page'));
  const first = await launch({ args: [site.url] });
  await expect(activeTab(first.ui)).toHaveText('Page');
  expect(await pageBounds(first.app, site.url)).toMatchObject({ x: 6, y: 44 });
  await openSettings(first.ui);
  await group(first.ui, 'Rounded corners').getByRole('radio', { name: 'None' }).check({ force: true });
  await showPart(first.ui, 'tabs');
  await group(first.ui, 'Bar height').getByRole('radio', { name: 'Small' }).check({ force: true });
  await expect.poll(() => headerHeight(first.ui)).toBe(36);
  await expect.poll(async () => (await pageBounds(first.app, site.url))!.y).toBe(36);
  for (const selector of ['#address', '#tabs li', '#settings', '#menu-button']) expect(await first.ui.locator(selector).first().evaluate((element) => getComputedStyle(element).borderTopLeftRadius), selector).toBe('0px');
  for (const selector of ['#address', '#menu-button', '#tabs li']) {
    const box = (await first.ui.locator(selector).first().boundingBox())!;
    expect(box.y, selector).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, selector).toBeLessThanOrEqual(36);
  }
  await first.app.close();
  expect(await stored(userData)).toMatchObject({ corners: 'square', density: 'compact' });

  const second = await launch({ args: [`${site.url}/?b`] });
  site.pages.set('/?b', page('Page'));
  await expect.poll(async () => (await pageBounds(second.app, '?b'))?.y).toBe(36);
  await expect.poll(() => headerHeight(second.ui)).toBe(36);
});

test('a larger interface moves the page, keeps the bar clear of the window buttons and leaves the page itself alone', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page'));
  await store(userData, { bar: 'always', layout: 'side' });
  const { app, ui } = await launch({ args: [site.url] });
  await expect(activeTab(ui)).toHaveText('Page');
  const inside = await waitForPage(app, (url) => url.startsWith(site.url));
  const ratio = await inside.evaluate(() => devicePixelRatio);
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(640, 460));
  await openSettings(ui);
  await group(ui, 'Text and button size').getByRole('radio', { name: '130%' }).check({ force: true });
  await expect.poll(async () => (await pageBounds(app, site.url))!).toMatchObject({ x: Math.round(206 * 1.3), y: Math.round(80 * 1.3) });
  expect(await inside.evaluate(() => devicePixelRatio)).toBe(ratio);
  await expect.poll(() => ui.evaluate(() => devicePixelRatio)).toBeCloseTo(ratio * 1.3, 2);
  expect(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.getSize()[0])).toBeGreaterThanOrEqual(832);
  const [right, width] = await ui.evaluate(() => [document.querySelector('#menu-button')!.getBoundingClientRect().right * 1.3, innerWidth * 1.3]);
  expect(right).toBeLessThanOrEqual(width! - 137);
  await ui.keyboard.press('Escape');
  expect(await violations(ui)).toEqual([]);
});

test('interface size is one for all profiles, corners belong to a profile', async ({ launch, userData }) => {
  const id = '11111111-2222-4333-8444-555555555555';
  await mkdir(path.join(userData, 'profiles', id), { recursive: true });
  await writeFile(path.join(userData, 'profiles.json'), JSON.stringify({ profiles: [{ id: 'main', name: '', color: 'rose' }, { id, name: 'Work', color: 'sky' }], removed: [], last: id }));
  const { ui } = await launch();
  await openSettings(ui);
  await group(ui, 'Text and button size').getByRole('radio', { name: '115%' }).check({ force: true });
  await group(ui, 'Rounded corners').getByRole('radio', { name: 'Slight' }).check({ force: true });
  await expect.poll(async () => (await stored(userData)).size).toBe(115);
  expect((await stored(userData)).corners).toBe('round');
  await expect.poll(async () => JSON.parse(await readFile(path.join(userData, 'profiles', id, 'settings.json'), 'utf8')).corners).toBe('soft');
});

test('page zoom covers open pages, new hosts and private windows', async ({ launch, site }) => {
  site.pages.set('/', page('Page'));
  const { app, ui } = await launch({ args: [site.url] });
  await expect(activeTab(ui)).toHaveText('Page');
  const inside = await waitForPage(app, (url) => url.startsWith(site.url));
  const [ratio, bar] = [await inside.evaluate(() => devicePixelRatio), await ui.evaluate(() => devicePixelRatio)];
  await openSettings(ui, 'pages');
  await panel(ui).getByLabel('Page zoom').selectOption('150');
  await expect.poll(() => inside.evaluate(() => devicePixelRatio)).toBeCloseTo(ratio * 1.5, 2);
  expect(await ui.evaluate(() => devicePixelRatio)).toBe(bar);
  await ui.keyboard.press('Escape');
  await ui.locator('#new-tab').click();
  await open(ui, site.url.replace('127.0.0.1', 'localhost'));
  const other = await waitForPage(app, (url) => url.includes('localhost'));
  await expect.poll(() => other.evaluate(() => devicePixelRatio)).toBeCloseTo(ratio * 1.5, 2);
  const hidden = await openPrivate(app, ui);
  site.pages.set('/confidential', page('Confidential'));
  await open(hidden, `${site.url}/confidential`);
  const secret = await waitForPage(app, (url) => url.endsWith('/confidential'));
  await expect.poll(() => secret.evaluate(() => devicePixelRatio)).toBeCloseTo(ratio * 1.5, 2);
});

test('tabs fall asleep after the chosen time, chosen sites and "never" keep them awake', async ({ launch, site, userData }) => {
  site.pages.set('/a', page('Alpha'));
  site.pages.set('/b', page('Beta'));
  const local = site.url.replace('127.0.0.1', 'localhost');
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('Alpha');
  await ui.locator('#new-tab').click();
  await open(ui, `${local}/b`);
  await expect(activeTab(ui)).toHaveText('Beta');
  await ui.locator('#new-tab').click();
  await openSettings(ui, 'tabs');
  const sites = group(ui, 'Sleeping tabs');
  await sites.getByLabel('Site that should stay awake').fill('not an address');
  await sites.getByRole('button', { name: 'Add' }).click();
  expect(await ui.locator('#awake-site').evaluate((input: HTMLInputElement) => input.validationMessage)).not.toBe('');
  await sites.getByLabel('Site that should stay awake').fill('127.0.0.1');
  await sites.getByRole('button', { name: 'Add' }).click();
  await expect(sites.getByRole('listitem')).toHaveText(['127.0.0.1']);
  await expect(ui.locator('#awake-site')).toHaveValue('');
  await sites.getByLabel('Site that should stay awake').fill('https://m.youtube.com/watch?v=1');
  await sites.getByRole('button', { name: 'Add' }).click();
  await expect(sites.getByRole('listitem')).toHaveText(['127.0.0.1', 'youtube.com']);
  await shortNaps(app, 5);
  await sites.getByLabel('Put an unused tab to sleep').selectOption('0');
  await ui.waitForTimeout(700);
  await expect(asleep(ui)).toHaveCount(0);
  await sites.getByLabel('Put an unused tab to sleep').selectOption('5');
  await expect(tabs(ui).filter({ has: ui.locator('img[src="logo/sleeping-tab.svg"]:visible') })).toHaveText(['Beta']);
  await ui.waitForTimeout(700);
  await expect(asleep(ui)).toHaveCount(1);
  await sites.getByRole('button', { name: 'Remove from the list: 127.0.0.1' }).click();
  await expect(asleep(ui)).toHaveCount(2);
  await expect(sites.getByRole('listitem')).toHaveText(['youtube.com']);
  await expect.poll(async () => stored(userData)).toMatchObject({ sleepAfter: 5, awake: ['youtube.com'] });
});

test('a shortcut is changed by pressing it, works in a page and shows in the menu', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page'));
  const first = await launch({ args: [site.url] });
  const { app, ui } = first;
  await expect(activeTab(ui)).toHaveText('Page');
  await openSettings(ui, 'keys');
  await keyButton(ui, 'New tab').click();
  await expect(keyButton(ui, 'New tab')).toContainText('Press the keys');
  await pressInPage(app, 'mellow://app', 'W', ['control']);
  await expect(panel(ui).locator('#keys-note')).toHaveText('Already used for: Close tab.');
  await expect(tabs(ui)).toHaveCount(1);
  await pressInPage(app, 'mellow://app', 'C', ['control']);
  await expect(panel(ui).locator('#keys-note')).toHaveText('This shortcut can’t be used. Try another, for example Ctrl+K.');
  await pressInPage(app, 'mellow://app', 'K', ['control']);
  await expect(keyButton(ui, 'New tab')).toContainText('Ctrl+K');
  await expect(panel(ui).locator('#keys-note')).toHaveText('');
  await expect(tabs(ui)).toHaveCount(1);
  await keyButton(ui, 'History').click();
  await ui.keyboard.press('Backspace');
  await expect(keyButton(ui, 'History')).toContainText('None');
  await keyButton(ui, 'Bookmark').click();
  await ui.keyboard.press('Escape');
  await expect(panel(ui)).toBeVisible();
  await expect(keyButton(ui, 'Bookmark')).toContainText('Ctrl+D');
  await ui.keyboard.press('Escape');
  await expect(panel(ui)).toBeHidden();
  expect(await ui.locator('#new-tab').getAttribute('title')).toBe('New tab (Ctrl+K)');
  await expect(ui.locator('#open-history kbd')).toHaveText('');

  await pressInPage(app, site.url, 'T', ['control']);
  await pressInPage(app, site.url, 'H', ['control']);
  await pressInPage(app, site.url, 'K', ['control']);
  await expect(tabs(ui)).toHaveCount(2);
  await expect(ui.locator('#history')).toBeHidden();
  await first.app.close();
  expect((await stored(userData)).keys).toMatchObject({ newTab: 'Ctrl+K', history: '', closeTab: 'Ctrl+W' });

  const second = await launch();
  await openSettings(second.ui, 'keys');
  await expect(keyButton(second.ui, 'New tab')).toContainText('Ctrl+K');
  await panel(second.ui).getByRole('button', { name: 'Restore default shortcuts' }).click();
  await expect(keyButton(second.ui, 'New tab')).toContainText('Ctrl+T');
  await expect(keyButton(second.ui, 'History')).toContainText('Ctrl+H');
});

test('leaving the shortcut button ends recording, so shortcuts work again', async ({ launch, site }) => {
  site.pages.set('/', page('Page'));
  const { app, ui } = await launch({ args: [site.url] });
  await expect(activeTab(ui)).toHaveText('Page');
  await openSettings(ui, 'keys');
  await keyButton(ui, 'New tab').click();
  await ui.keyboard.press('Tab');
  await expect(keyButton(ui, 'New tab')).toContainText('Ctrl+T');
  await pressInPage(app, 'mellow://app', 'T', ['control']);
  await expect(tabs(ui)).toHaveCount(2);
});

test('hostile commands change neither sizes nor shortcuts', async ({ launch, userData }) => {
  await store(userData, { language: 'pl' });
  const { ui } = await launch();
  await ui.evaluate(() => {
    const send = mellow.send as (value: unknown) => void;
    for (const value of [
      { type: 'tune', name: 'size', value: 9999 }, { type: 'tune', name: 'zoom', value: NaN }, { type: 'tune', name: '__proto__', value: 'round' },
      { type: 'set-key', name: 'newTab', keys: 'Ctrl+W' }, { type: 'set-key', name: 'newTab', keys: 'Ctrl+V' }, { type: 'add-awake', text: 'javascript:alert(1)' }, { type: 'add-awake', text: '' },
    ]) send(value);
    send({ type: 'tune', name: 'corners', value: 'soft' });
  });
  await expect.poll(async () => (await stored(userData)).corners).toBe('soft');
  const saved = await stored(userData);
  expect(saved).toMatchObject({ size: 100, zoom: 100, awake: [] });
  expect(saved.keys).toMatchObject({ newTab: 'Ctrl+T', closeTab: 'Ctrl+W' });
});

for (const [theme, locale] of [['light', 'pl'], ['dark', 'en-US']] as const) {
  test(`the largest and the smallest interface stay whole and accessible: ${theme}, ${locale}`, async ({ launch, userData }) => {
    for (const look of [{ size: 130, density: 'roomy', corners: 'soft' }, { size: 90, density: 'compact', corners: 'square' }]) {
      await store(userData, { theme, ...look, bar: 'always', layout: 'side', awake: ['a-very-long-name-of-a-page-that-does-not-fit.example.com'], buttons: ['back', 'forward', 'reload', 'bookmark', 'newTab', 'extensions', 'history', 'downloads', 'settings'] });
      const { app, ui } = await launch({ locale });
      await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(640, 460));
      await openSettings(ui);
      await expect.poll(() => panel(ui).evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0);
      expect(await violations(ui)).toEqual([]);
      const cut = await panel(ui).evaluate((element) => {
        const box = element.getBoundingClientRect();
        return [box.left >= 0, box.right <= innerWidth, box.bottom <= innerHeight, element.querySelector('.scroll')!.scrollWidth <= element.querySelector('.scroll')!.clientWidth];
      });
      expect(cut).toEqual([true, true, true, true]);
      await app.close();
    }
  });
}

test('saved size and page zoom work from the first moment, also in pages opened by pages and after a crash', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page') + '<a href="/new" target="_blank">new</a>');
  site.pages.set('/new', page('New'));
  await store(userData, { size: 130, zoom: 150, density: 'roomy' });
  const { app, ui } = await launch({ args: [site.url] });
  await expect(activeTab(ui)).toHaveText('Page');
  const screenRatio = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor);
  const ratio = (target: Page) => target.evaluate(() => devicePixelRatio);
  await expect.poll(() => ratio(ui)).toBeCloseTo(screenRatio * 1.3, 2);
  expect((await pageBounds(app, site.url))!.y).toBe(Math.round(52 * 1.3));
  expect(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.getMinimumSize())).toEqual([832, 598]);
  const first = await waitForPage(app, (url) => url === `${site.url}/`);
  await expect.poll(() => ratio(first)).toBeCloseTo(screenRatio * 1.5, 2);
  await first.click('a');
  const second = await waitForPage(app, (url) => url.endsWith('/new'));
  await expect.poll(() => ratio(second)).toBeCloseTo(screenRatio * 1.5, 2);
  await second.evaluate((url) => { location.href = url.replace('127.0.0.1', 'localhost'); }, `${site.url}/`);
  const third = await waitForPage(app, (url) => url.includes('localhost'));
  await expect.poll(() => ratio(third)).toBeCloseTo(screenRatio * 1.5, 2);
  await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((contents) => contents.getURL().includes('localhost'))!.forcefullyCrashRenderer());
  await ui.locator('#retry').click();
  await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().find((contents) => contents.getURL().includes('localhost'))!.executeJavaScript('document.title + devicePixelRatio').catch(String))).toBe(`Page${screenRatio * 1.5}`);
  const hidden = await openPrivate(app, ui);
  await expect.poll(() => ratio(hidden)).toBeCloseTo(screenRatio * 1.3, 2);
});

test('a private window never writes down which sites stay awake', async ({ launch, userData }) => {
  await store(userData, { language: 'pl', awake: ['a.test'] });
  const { app, ui } = await launch();
  const hidden = await openPrivate(app, ui);
  await openSettings(hidden, 'tabs');
  await expect(hidden.locator('#awake-form')).toBeHidden();
  await expect(hidden.locator('#awake')).toBeHidden();
  await hidden.evaluate(() => { mellow.send({ type: 'add-awake', text: 'confidential.example.com' }); mellow.send({ type: 'tune', name: 'corners', value: 'soft' }); });
  await expect.poll(async () => (await stored(userData)).corners).toBe('soft');
  expect((await stored(userData)).awake).toEqual(['a.test']);
});
