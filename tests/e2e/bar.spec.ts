import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, open, openPrivate, pressInPage, showPart, tabs, test, waitForPage } from './app.ts';

const page = (title: string, body = '') => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${body}`;
const store = (userData: string, settings: object) => writeFile(path.join(userData, 'settings.json'), JSON.stringify(settings));
const stored = async (userData: string) => JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'));
const address = (ui: Page) => ui.locator('#address');
const options = (ui: Page) => ui.getByRole('listbox').getByRole('option');
const type = async (ui: Page, text: string) => {
  await address(ui).click();
  await address(ui).fill(text);
};
const settings = async (ui: Page, part: Parameters<typeof showPart>[1]) => {
  await ui.locator('#menu-button').click();
  await ui.locator('#open-settings').click();
  await showPart(ui, part);
  return ui.locator('#settings');
};

test.describe('unread count', () => {
  const badge = (ui: Page, index: number) => tabs(ui).nth(index).locator('.unread');

  test('is shown on awake pinned tabs only and follows the title', async ({ launch, site, userData }) => {
    for (const name of ['mail', 'chat', 'ordinary']) site.pages.set(`/${name}`, page(`(3) ${name}`));
    const tab = (name: string, pinned: boolean) => ({ url: `${site.url}/${name}`, title: `(3) ${name}`, pinned });
    await writeFile(path.join(userData, 'session.json'), JSON.stringify({ tabs: [tab('mail', true), tab('chat', true), tab('ordinary', false)], active: 0 }));
    const { app, ui } = await launch();
    await expect(badge(ui, 0)).toHaveText('3');
    await expect(badge(ui, 1)).toBeHidden();
    await expect(badge(ui, 2)).toBeHidden();
    const mail = await waitForPage(app, (url) => url.endsWith('/mail'));
    await tabs(ui).nth(2).click();
    await expect(activeTab(ui)).toHaveText('(3) ordinary');
    await expect(badge(ui, 2)).toBeHidden();
    await mail.evaluate(() => { document.title = 'Inbox (128) - mail'; });
    await expect(badge(ui, 0)).toHaveText('99+');
    const [mark, whole] = [(await badge(ui, 0).boundingBox())!, (await tabs(ui).first().boundingBox())!];
    expect(mark.x + mark.width).toBeLessThanOrEqual(whole.x + whole.width + 0.5);
    expect(mark.y).toBeGreaterThanOrEqual(whole.y - 0.5);
    expect(await ui.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('.tab') !== null, [mark.x + mark.width / 2, mark.y + mark.height / 2])).toBe(true);
    await mail.evaluate(() => { document.title = 'Inbox - mail'; });
    await expect(badge(ui, 0)).toBeHidden();
  });
});

for (const sideFolded of [true, false]) {
  test(`a pinned tab at the ${sideFolded ? 'folded' : 'wide'} side can be clicked anywhere`, async ({ launch, site, userData }) => {
    const title = '(3) Mail with a very long name that does not fit';
    site.pages.set('/', page(title));
    await store(userData, { layout: 'side', sideFolded });
    await writeFile(path.join(userData, 'session.json'), JSON.stringify({ tabs: [{ url: `${site.url}/`, title, pinned: true }], active: 0 }));
    const { ui } = await launch();
    await expect(tabs(ui).first().locator('.unread')).toHaveText('3');
    const missed = await tabs(ui).first().evaluate((item) => {
      const { left, top, width, height } = item.getBoundingClientRect();
      return Array.from({ length: Math.floor(width) - 4 }, (_each, x) => x + 2).filter((x) => !document.elementFromPoint(left + x, top + height / 2)?.closest('.tab'));
    });
    expect(missed).toEqual([]);
    await expect(tabs(ui).first().locator('.pin')).toBeVisible({ visible: !sideFolded });
    if (sideFolded) return;
    const [name, mark] = [(await tabs(ui).first().locator('.title').boundingBox())!, (await tabs(ui).first().locator('.unread').boundingBox())!];
    expect(name.x + name.width).toBeLessThanOrEqual(mark.x);
  });
}

test.describe('commands in the address bar', () => {
  test('are offered by name, without diacritics, and run from the keyboard', async ({ launch, site }) => {
    site.pages.set('/', page('Page'));
    const { ui } = await launch();
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Page');
    await type(ui, 'hist');
    await expect(options(ui).first()).toContainText('History');
    await expect(options(ui).first()).toContainText('Command');
    await ui.keyboard.press('ArrowDown');
    await expect(address(ui)).toHaveValue('hist');
    await expect(address(ui)).toHaveAttribute('aria-activedescendant', 'suggestion-0');
    await ui.keyboard.press('Enter');
    await expect(ui.locator('#history')).toBeVisible();
    await expect(options(ui)).toHaveCount(0);
    await ui.keyboard.press('Escape');
    await expect(activeTab(ui)).toHaveText('Page');
    await type(ui, 'BOOKMARKS');
    await expect(options(ui).first()).toContainText('Bookmarks');
    await type(ui, 'pdf');
    await expect(options(ui).first()).toContainText('Save as PDF');
    await type(ui, 'save as');
    await expect(options(ui).filter({ hasText: 'Command' })).toHaveCount(2);
  });

  test('run after a click, and Enter alone still searches', async ({ launch, site, userData }) => {
    await store(userData, { engine: `${site.url}/search?q=%s`, engines: [{ name: 'Mine', url: `${site.url}/search?q=%s` }] });
    site.pages.set('/search', page('Results'));
    const { app, ui } = await launch();
    await type(ui, 'settings');
    await options(ui).filter({ hasText: 'Command' }).first().click();
    await expect(ui.locator('#settings')).toBeVisible();
    await ui.keyboard.press('Escape');
    await type(ui, 'history');
    await expect(options(ui).first()).toContainText('History');
    await ui.keyboard.press('Enter');
    await expect(activeTab(ui)).toHaveText('Results');
    expect(site.requests).toContain('/search?q=history');
    await type(ui, 'new tab');
    await expect(options(ui).first()).toContainText('New tab');
    await ui.keyboard.press('ArrowDown');
    await ui.keyboard.press('Enter');
    await expect(tabs(ui)).toHaveCount(2);
    expect(app.windows().filter((each) => each.url().includes('new'))).toHaveLength(0);
  });

  test('only what can be done now is offered', async ({ launch }) => {
    const { app, ui } = await launch();
    const commands = (target: Page) => options(target).filter({ hasText: 'Command' });
    for (const text of ['print', 'pdf', 'hi', 'zz', '   ', 'block']) {
      await type(ui, text);
      await ui.waitForTimeout(150);
      await expect(commands(ui), text).toHaveCount(0);
    }
    const hidden = await openPrivate(app, ui);
    await type(hidden, 'history');
    await hidden.waitForTimeout(150);
    await expect(commands(hidden)).toHaveCount(0);
    await type(hidden, 'downloads');
    await expect(commands(hidden)).toHaveCount(1);
    await ui.evaluate(() => mellow.send({ type: 'set-language', language: 'en' }));
    await type(ui, 'hist');
    await expect(options(ui).first()).toContainText('History');
    await expect(options(ui).first()).toContainText('Command');
  });
});

test.describe('address bar look', () => {
  const boxOf = async (ui: Page, selector: string) => (await ui.locator(selector).boundingBox())!;

  test('width, place and short address are chosen in settings and kept', async ({ launch, site, userData }) => {
    site.pages.set('/long/path', page('Page'));
    const first = await launch();
    const { ui } = first;
    await open(ui, `${site.url}/long/path?a=1`);
    await expect(activeTab(ui)).toHaveText('Page');
    const host = new URL(site.url).host;
    await expect(address(ui)).toHaveValue(`http://${host}/long/path?a=1`);
    const usual = await boxOf(ui, '#address-form');
    const panel = await settings(ui, 'tabs');
    await panel.getByRole('group', { name: 'Address bar width' }).getByRole('radio', { name: 'Wide' }).check({ force: true });
    await expect.poll(async () => (await boxOf(ui, '#address-form')).width).toBeGreaterThan(usual.width + 100);
    await panel.getByRole('group', { name: 'Address bar width' }).getByRole('radio', { name: 'Narrow' }).check({ force: true });
    await expect.poll(async () => (await boxOf(ui, '#address-form')).width).toBeLessThan(usual.width - 50);
    await panel.getByRole('group', { name: 'Address bar position' }).getByRole('radio', { name: 'Right' }).check({ force: true });
    await panel.getByRole('group', { name: 'Page address' }).getByRole('radio', { name: 'Site name only' }).check({ force: true });
    await expect(address(ui)).toHaveValue(`http://${host}`);
    await ui.keyboard.press('Escape');
    expect((await boxOf(ui, '#address-form')).x).toBeGreaterThan((await boxOf(ui, '#new-tab')).x);
    await address(ui).click();
    await expect(address(ui)).toHaveValue(`${site.url}/long/path?a=1`);
    await type(ui, 'history');
    const list = await boxOf(ui, '#suggestions');
    expect(list.width).toBeGreaterThan(280);
    expect(list.x).toBeGreaterThanOrEqual(0);
    expect(list.x + list.width).toBeLessThanOrEqual(await ui.evaluate(() => innerWidth));
    await ui.keyboard.press('Escape');
    await ui.keyboard.press('Escape');
    await expect(address(ui)).toHaveValue(new RegExp(`${host}`));
    expect(await stored(userData)).toMatchObject({ addressWidth: 'narrow', addressPlace: 'end', addressText: 'host' });
    await first.app.close();
    const second = await launch();
    await expect(address(second.ui)).toHaveValue(`http://${host}`);
    expect((await boxOf(second.ui, '#address-form')).x).toBeGreaterThan((await boxOf(second.ui, '#new-tab')).x);
    const order = await second.ui.evaluate(() => [...document.querySelectorAll('header #address, header #new-tab, header #menu-button')].map(({ id }) => id));
    expect(order).toEqual(['new-tab', 'address', 'menu-button']);
  });

  for (const [place, layout] of [['start', 'side'], ['center', 'side'], ['end', 'side'], ['center', 'top'], ['end', 'top']] as const) {
    test(`${place} with tabs at the ${layout} stays usable in the smallest window with the largest text`, async ({ launch, site, userData }) => {
      await store(userData, { layout, addressPlace: place, addressWidth: 'wide', size: 130, theme: 'dark' });
      site.pages.set('/', page('Page'));
      const { app, ui } = await launch();
      await open(ui, site.url);
      await expect(activeTab(ui)).toHaveText('Page');
      if (layout === 'side') {
        await store(userData, {});
        await ui.evaluate(() => mellow.send({ type: 'tune', name: 'addressWidth', value: 'narrow' }));
        await ui.evaluate(() => mellow.send({ type: 'tune', name: 'size', value: 100 }));
        await expect.poll(async () => (await boxOf(ui, '#address-form')).width).toBeLessThan(500);
        const [form, free] = [await boxOf(ui, '#address-form'), await ui.evaluate(() => [document.querySelector('#reload')!.getBoundingClientRect().right, document.querySelector('#menu-button')!.getBoundingClientRect().left])];
        const [left, right] = [form.x - free[0]!, free[1]! - form.x - form.width];
        if (place === 'start') expect(left).toBeLessThan(12);
        if (place === 'center') expect(Math.abs(left - right)).toBeLessThan(40);
        if (place === 'end') expect(right).toBeLessThan(80);
        await ui.evaluate(() => mellow.send({ type: 'tune', name: 'size', value: 130 }));
      }
      await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(640, 460));
      await expect.poll(() => ui.evaluate(() => innerWidth)).toBeLessThan(700);
      const [form, menu] = [await boxOf(ui, '#address-form'), await boxOf(ui, '#menu-button')];
      expect(form.width).toBeGreaterThan(100);
      expect(form.x).toBeGreaterThanOrEqual(0);
      expect(form.x + form.width).toBeLessThanOrEqual(menu.x);
      const { violations } = await new AxeBuilder({ page: ui }).setLegacyMode().include('header').analyze();
      expect(violations.map(({ id }) => id)).toEqual([]);
    });
  }
});

test('searching in settings scrolls only the results', async ({ launch }) => {
  const { app, ui } = await launch();
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(1000, 640));
  const panel = await settings(ui, 'look');
  for (const text of ['', 'address', 'tabs', 'pages']) {
    await panel.getByRole('searchbox').fill(text);
    expect(await panel.evaluate((element) => element.scrollHeight - element.clientHeight), text).toBeLessThanOrEqual(1);
  }
});

test.describe('glass window', () => {
  const spy = (app: ElectronApplication) => app.evaluate(({ BaseWindow }) => {
    const calls: string[] = [];
    Object.assign(globalThis, { calls });
    const { setBackgroundMaterial, setBackgroundColor, setTitleBarOverlay } = BaseWindow.prototype;
    BaseWindow.prototype.setBackgroundMaterial = function (material) { calls.push(material); setBackgroundMaterial.call(this, material); };
    BaseWindow.prototype.setBackgroundColor = function (color) { calls.push(color); setBackgroundColor.call(this, color); };
    BaseWindow.prototype.setTitleBarOverlay = function (overlay) { calls.push(`bar ${overlay.color}`); setTitleBarOverlay.call(this, overlay); };
  });
  const calls = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { calls: string[] }).calls.splice(0));
  const fill = (ui: Page, selector = 'header') => ui.locator(selector).evaluate((element) => getComputedStyle(element).backgroundColor);

  test.skip(process.platform !== 'win32', 'the glass comes from Windows');
  test('is switched on and off, follows the theme and is solid in full screen', async ({ launch, site, userData }) => {
    site.pages.set('/', page('Page'));
    await store(userData, { theme: 'light' });
    const { app, ui } = await launch();
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Page');
    await spy(app);
    const solid = await fill(ui);
    const panel = await settings(ui, 'look');
    const choice = panel.getByRole('group', { name: 'Glass window' });
    await choice.getByRole('radio', { name: 'On' }).check({ force: true });
    await expect.poll(() => fill(ui)).toBe('rgba(0, 0, 0, 0)');
    expect(await calls(app)).toEqual(['acrylic', '#40FBE7EB', 'bar #00000000']);
    await ui.evaluate(() => mellow.send({ type: 'set-theme', theme: 'dark' }));
    await expect.poll(() => calls(app)).toEqual(['#662C2326', 'bar #00000000']);
    await ui.keyboard.press('Escape');
    await pressInPage(app, '/', 'F11', []);
    await expect.poll(() => calls(app)).toEqual(['none', '#2C2326', 'bar #2C2326']);
    await expect.poll(() => fill(ui)).not.toBe('rgba(0, 0, 0, 0)');
    await pressInPage(app, '/', 'F11', []);
    await expect.poll(() => calls(app)).toEqual(['acrylic', '#662C2326', 'bar #00000000']);
    await ui.evaluate(() => mellow.send({ type: 'set-theme', theme: 'light' }));
    await ui.evaluate(() => mellow.send({ type: 'tune', name: 'glass', value: 'off' }));
    await expect.poll(() => fill(ui)).toBe(solid);
    expect((await stored(userData)).glass).toBe('off');
  });

  test('starts as glass, also at the side, but tabs that slide over the page stay solid', async ({ launch, site, userData }) => {
    await store(userData, { glass: 'on', layout: 'side', bar: 'always' });
    site.pages.set('/', page('Page'));
    const { app, ui } = await launch();
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Page');
    for (const selector of ['header', '#tab-strip', '#bookmarks-bar']) expect(await fill(ui, selector), selector).toBe('rgba(0, 0, 0, 0)');
    expect(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.getBackgroundColor())).toMatch(/^#/);
    await ui.evaluate(() => mellow.send({ type: 'tune', name: 'sideTabs', value: 'hidden' }));
    await expect.poll(() => fill(ui, '#tab-strip')).not.toBe('rgba(0, 0, 0, 0)');
    const { violations } = await new AxeBuilder({ page: ui }).setLegacyMode().include('header').analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
  });

  test('is not offered where Windows cannot show it', async ({ launch, userData }) => {
    await store(userData, { glass: 'on' });
    await writeFile(path.join(userData, 'hook.cjs'), "require('node:os').release = () => '10.0.19045';");
    const { app, ui } = await launch({ hook: path.join(userData, 'hook.cjs') });
    expect(await fill(ui)).not.toBe('rgba(0, 0, 0, 0)');
    const panel = await settings(ui, 'look');
    await expect(panel.getByRole('group', { name: 'Rounded corners' })).toBeVisible();
    await expect(panel.getByRole('group', { name: 'Glass window' })).toBeHidden();
    await panel.getByRole('searchbox').fill('glass');
    await expect(panel.getByRole('group', { name: 'Glass window' })).toBeHidden();
    expect(app.windows().length).toBeGreaterThan(0);
  });
});
