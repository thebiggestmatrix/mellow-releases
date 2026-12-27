import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { defaultWords } from '../../src/shared/address.ts';
import { languages } from '../../src/shared/commands.ts';
import { messages } from '../../src/shared/i18n.ts';
import { bookmark, browserPlaces, chromeFolder, makeChromium } from '../browser-data.ts';
import { activeTab, openPrivate, pressInPage, showPart, tabs, test as base, waitForPage } from './app.ts';

const quiet = ['--mute-audio'];
const page = (title: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>`;
const tour = (ui: Page) => ui.locator('#tour');
const button = (ui: Page, name: string) => tour(ui).getByRole('button', { name, exact: true });
const title = (ui: Page) => tour(ui).getByRole('heading');
const titles = (['welcomeTitle', 'lookTitle', 'addressTitle', 'tabs', 'adsTitle', 'privateMode', 'moveTitle', 'endTitle'] as const).map((key) => messages.en[key]);
const song = (ui: Page) => ui.locator('#song').evaluate((element) => {
  const { paused, currentTime, muted, volume, error } = element as HTMLAudioElement;
  return { paused, currentTime, muted, volume, error: error?.message ?? null };
});
const stored = async (userData: string) => JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'));
const goTo = async (ui: Page, name: string) => {
  while ((await title(ui).textContent()) !== name) await tour(ui).locator('#tour-next').click();
};
const openSettings = async (ui: Page) => {
  await ui.locator('#menu-button').click();
  await ui.locator('#open-settings').click();
  await expect(ui.locator('#settings')).toBeVisible();
};

const test = base.extend<{ fresh: void }>({
  launch: async ({ launch, userData }, use) => {
    const env = browserPlaces(userData);
    await use((options = {}) => launch({ ...options, env }));
  },
  fresh: [async ({ userData }, use) => {
    await rm(path.join(userData, 'settings.json'));
    await use();
  }, { auto: true }],
});

test('the first start plays the song and leads through every step, the next start does not', async ({ launch }) => {
  const first = await launch({ args: quiet });
  await expect(tour(first.ui)).toBeVisible();
  await expect.poll(async () => (await song(first.ui)).currentTime).toBeGreaterThan(0.3);
  expect(await song(first.ui)).toMatchObject({ paused: false, muted: false, volume: 1, error: null });
  const near = [null, null, 'address-form', 'tabs', 'menu-button', 'menu-button', null, 'menu-button'];
  for (const [index, name] of titles.entries()) {
    await expect(title(first.ui)).toHaveText(name);
    await expect(tour(first.ui).getByText(`${index + 1} / ${titles.length}`)).toBeVisible();
    expect(await first.ui.locator('.toured').evaluateAll((all) => all.map(({ id }) => id))).toEqual(near[index] ? [near[index]] : []);
    if (near[index]) await expect(first.ui.locator('.toured')).toBeVisible();
    await expect(button(first.ui, 'Skip')).toBeVisible({ visible: index < titles.length - 1 });
    await expect(button(first.ui, 'Back')).toBeVisible({ visible: index > 0 });
    await tour(first.ui).locator('#tour-next').click();
  }
  await expect(tour(first.ui)).toBeHidden();
  await expect(first.ui.locator('.toured')).toHaveCount(0);
  await expect.poll(async () => (await song(first.ui)).paused).toBe(true);
  await first.ui.locator('#menu-button').click();
  await expect(first.ui.locator('#menu')).toBeVisible();
  await first.app.close();
  const second = await launch({ args: quiet });
  await second.ui.waitForTimeout(300);
  await expect(tour(second.ui)).toBeHidden();
  expect(await song(second.ui)).toMatchObject({ paused: true, currentTime: 0 });
});

for (const [way, leave] of [['the button', (ui: Page) => button(ui, 'Skip').click()], ['Escape', (ui: Page) => ui.keyboard.press('Escape')]] as const) {
  test(`the tour can be left at once with ${way} and never comes back by itself`, async ({ launch }) => {
    const first = await launch({ args: quiet });
    await expect(title(first.ui)).toHaveText(titles[0]!);
    await leave(first.ui);
    await expect(tour(first.ui)).toBeHidden();
    await expect.poll(async () => (await song(first.ui)).paused).toBe(true);
    await first.app.close();
    const second = await launch({ args: quiet });
    await second.ui.waitForTimeout(300);
    await expect(tour(second.ui)).toBeHidden();
  });
}

test('the song starts again without a gap for as long as the tour is open', async ({ launch }) => {
  const { ui } = await launch({ args: quiet });
  await expect.poll(async () => (await song(ui)).currentTime).toBeGreaterThan(0.1);
  const start = await ui.locator('#song').evaluate((element) => {
    const audio = element as HTMLAudioElement;
    audio.currentTime = audio.duration - 0.3;
    return { loop: audio.loop, isTrimmed: audio.duration < 34 };
  });
  expect(start).toEqual({ loop: true, isTrimmed: true });
  await expect.poll(async () => (await song(ui)).currentTime).toBeLessThan(3);
  expect(await song(ui)).toMatchObject({ paused: false, error: null });
  await button(ui, 'Skip').click();
  await expect.poll(async () => (await song(ui)).paused).toBe(true);
});

test('going back works and the song can be silenced from the first step', async ({ launch }) => {
  const { ui } = await launch({ args: quiet });
  const mute = button(ui, 'Mute music');
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  expect((await song(ui)).muted).toBe(true);
  await mute.click();
  expect((await song(ui)).muted).toBe(false);
  await goTo(ui, titles[2]!);
  await button(ui, 'Back').click();
  await expect(title(ui)).toHaveText(titles[1]!);
  await expect(ui.locator('.toured')).toHaveCount(0);
});

for (const file of ['settings', 'session', 'history', 'bookmarks']) {
  test(`somebody who already has ${file}.json does not see the tour after an update`, async ({ launch, userData }) => {
    await writeFile(path.join(userData, `${file}.json`), file === 'settings' ? '{}' : '[]');
    const { ui } = await launch({ args: quiet });
    await ui.waitForTimeout(300);
    await expect(tour(ui)).toBeHidden();
  });
}

test('a new person starts in English whatever language Windows has, and keeps it', async ({ launch, userData }) => {
  const first = await launch({ args: quiet, locale: 'pl' });
  await expect(first.ui.locator('html')).toHaveAttribute('lang', 'en');
  await expect(title(first.ui)).toHaveText('Hi, this is Mellow');
  await expect(tour(first.ui).getByRole('radio', { name: 'English' })).toBeChecked();
  expect(await tour(first.ui).locator('[name=tour-language], [name=language]').evaluateAll((all) => all.map((each) => (each as HTMLInputElement).value))).toEqual([...languages]);
  await button(first.ui, 'Skip').click();
  await expect.poll(() => stored(userData)).toMatchObject({ language: 'en', words: defaultWords('en') });
  await first.app.close();
  const second = await launch({ args: quiet, locale: 'pl' });
  await expect(second.ui.locator('html')).toHaveAttribute('lang', 'en');
});

test('choices made during the tour are applied at once and kept', async ({ launch, userData }) => {
  const { de } = messages;
  const { app, ui } = await launch({ args: quiet });
  await expect(title(ui)).toHaveText('Hi, this is Mellow');
  await tour(ui).getByRole('radio', { name: 'Deutsch' }).check({ force: true });
  await goTo(ui, de.lookTitle);
  await tour(ui).getByRole('radio', { name: de.themeDark }).check({ force: true });
  await expect(ui.locator('header')).toHaveCSS('background-color', 'rgb(44, 35, 38)');
  await tour(ui).getByRole('radio', { name: de.colorSage }).check({ force: true });
  await goTo(ui, de.addressTitle);
  await expect(tour(ui).getByRole('combobox', { name: de.searchEngine })).toHaveValue('https://duckduckgo.com/?q=%s');
  await tour(ui).getByRole('combobox', { name: de.searchEngine }).selectOption({ label: 'Startpage' });
  await goTo(ui, de.tabs);
  await tour(ui).getByRole('radio', { name: de.sideTabs }).check({ force: true });
  await expect.poll(() => stored(userData)).toMatchObject({ language: 'de', words: defaultWords('de'), theme: 'dark', color: '#A9C79A', layout: 'side', engine: expect.stringContaining('startpage.com') });
  await button(ui, de.tourSkip).click();
  await openSettings(ui);
  await expect(ui.locator('#settings').getByRole('radio', { name: de.themeDark })).toBeChecked();
  await showPart(ui, 'search');
  await expect(ui.locator('#settings').getByRole('radio', { name: 'Startpage' })).toBeChecked();
  await app.close();
});

test('the tour opened again from settings starts from the beginning, with music', async ({ launch, userData }) => {
  await writeFile(path.join(userData, 'settings.json'), '{"language":"en"}');
  const { app, ui } = await launch({ args: quiet });
  for (let round = 0; round < 2; round++) {
    await openSettings(ui);
    await showPart(ui, 'start');
    await ui.locator('#settings').getByRole('button', { name: messages.en.openTour }).click();
    await expect(ui.locator('#settings')).toBeHidden();
    await expect(title(ui)).toHaveText(titles[0]!);
    await expect.poll(async () => (await song(ui)).currentTime).toBeGreaterThan(0.2);
    expect(await song(ui)).toMatchObject({ paused: false, muted: false, volume: 1 });
    expect((await song(ui)).currentTime).toBeLessThan(5);
    await button(ui, 'Mute music').click();
    await goTo(ui, titles[3]!);
    await ui.keyboard.press('Escape');
    await expect(tour(ui)).toBeHidden();
  }
  const privateUi = await openPrivate(app, ui);
  await privateUi.waitForTimeout(200);
  await expect(tour(privateUi)).toBeHidden();
  await openSettings(privateUi);
  await showPart(privateUi, 'start');
  await expect(privateUi.locator('#open-tour')).toBeHidden();
});

test('leaving and opening the tour again quickly does not lose the music', async ({ launch }) => {
  const { ui } = await launch({ args: quiet });
  await ui.evaluate(() => {
    for (const id of ['tour-skip', 'open-tour']) document.querySelector<HTMLElement>(`#${id}`)!.click();
  });
  await expect(title(ui)).toHaveText(titles[0]!);
  await ui.waitForTimeout(1_200);
  expect(await song(ui)).toMatchObject({ paused: false, volume: 1 });
});

test('started with an address, the tour stays above the page, shortcuts wait and then everything works', async ({ launch, site }) => {
  site.pages.set('/', page('Page'));
  const { app, ui } = await launch({ args: [...quiet, site.url] });
  await expect(activeTab(ui)).toHaveText('Page');
  await expect(tour(ui)).toBeVisible();
  const onTop = () => app.evaluate(({ BaseWindow, WebContentsView }) => (BaseWindow.getAllWindows()[0]!.contentView.children.at(-1) as InstanceType<typeof WebContentsView>).webContents.getURL());
  await expect.poll(onTop).toMatch(/^mellow:/);
  await pressInPage(app, 'mellow://app', 'T', ['control']);
  await ui.waitForTimeout(200);
  await expect(tabs(ui)).toHaveCount(1);
  await button(ui, 'Skip').click();
  await expect.poll(onTop).toContain(site.url);
  await waitForPage(app, (url) => url.startsWith(site.url));
  await ui.waitForTimeout(200);
  await pressInPage(app, 'mellow://app', 'T', ['control']);
  await expect(tabs(ui)).toHaveCount(2);
});

for (const [language, size] of [...languages.map((language) => [language, 130] as const), ['en', 90]] as const) {
  test(`every step fits the smallest window and is accessible: ${language}, ${size}%`, async ({ launch, userData }) => {
    await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ language, size, theme: size === 90 ? 'dark' : 'light' }));
    const { app, ui } = await launch({ args: quiet });
    await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(...(BaseWindow.getAllWindows()[0]!.getMinimumSize() as [number, number])));
    await ui.evaluate(() => document.querySelector<HTMLElement>('#open-tour')!.click());
    await ui.waitForTimeout(250);
    for (let step = 0; step < titles.length; step++) {
      const box = (await tour(ui).boundingBox())!;
      const view = await ui.evaluate(() => ({ width: innerWidth, height: innerHeight }));
      expect(box.x, `${step}`).toBeGreaterThanOrEqual(0);
      expect(box.y, `${step}`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${step}`).toBeLessThanOrEqual(view.width + 1);
      expect(box.y + box.height, `${step}`).toBeLessThanOrEqual(view.height + 1);
      const spills = await tour(ui).evaluate((element) => [element, ...element.querySelectorAll('#tour-steps, .choice label, .colors label')].filter((each) => each.scrollWidth > each.clientWidth || each.scrollHeight > each.clientHeight).map((each) => `${each.id || each.textContent} ${each.scrollWidth}/${each.clientWidth} ${each.scrollHeight}/${each.clientHeight}`));
      expect(spills, `${step}`).toEqual([]);
      await expect(tour(ui).locator('#tour-next')).toBeInViewport({ ratio: 1 });
      expect((await new AxeBuilder({ page: ui }).setLegacyMode().include('#tour').analyze()).violations.map(({ id, nodes }) => [step, id, nodes[0]!.html])).toEqual([]);
      if (size === 130) await ui.screenshot({ path: `test-results/shots/tour-${language}-${step}.png` });
      if (step < titles.length - 1) await tour(ui).locator('#tour-next').click();
    }
  });
}

test('the keyboard alone is enough and stays inside the tour', async ({ launch }) => {
  const { ui } = await launch({ args: quiet });
  await expect(tour(ui).locator('#tour-next')).toBeFocused();
  await ui.keyboard.press('Enter');
  await expect(title(ui)).toHaveText(titles[1]!);
  for (let press = 0; press < 12; press++) {
    await ui.keyboard.press('Tab');
    expect(await ui.evaluate(() => document.activeElement === document.body || document.querySelector('#tour')!.contains(document.activeElement))).toBe(true);
  }
});

test('bookmarks and history come over during the tour', async ({ launch, userData }) => {
  makeChromium(path.join(chromeFolder(userData), 'Default'), {
    bar: [bookmark('https://a.pl/', 'First')],
    history: [{ url: 'https://former-page.pl/', title: 'Former', visits: 5, last: Date.now() - 1000 }],
  });
  const { ui } = await launch({ args: quiet });
  await goTo(ui, messages.en.moveTitle);
  await expect(tour(ui).getByRole('combobox', { name: 'From' }).locator('option')).toHaveText(['Chrome']);
  await button(ui, messages.en.importNow).click();
  await expect(tour(ui).getByRole('status')).toHaveText('New bookmarks: 1. New pages in history: 1.');
  await button(ui, 'Skip').click();
  await expect(ui.locator('#bookmarks .title')).toHaveText(['First']);
});

test('without other browsers the tour says so', async ({ launch }) => {
  const { ui } = await launch({ args: quiet });
  await goTo(ui, messages.en.moveTitle);
  await expect(tour(ui).getByText('There are no other browsers')).toBeVisible();
  await expect(button(ui, messages.en.importNow)).toBeHidden();
});

test('a link opened by another program during the tour does not cover it', async ({ launch, site }) => {
  site.pages.set('/', page('From mail'));
  const { app, ui } = await launch({ args: quiet });
  await expect(tour(ui)).toBeVisible();
  await app.evaluate(({ app }, url) => void app.emit('second-instance', {}, ['mellow', url]), site.url);
  await expect(activeTab(ui)).toHaveText('From mail');
  await waitForPage(app, (url) => url.startsWith(site.url));
  const order = () => app.evaluate(({ BaseWindow, WebContentsView }) => BaseWindow.getAllWindows()[0]!.contentView.children.map((view) => (view as InstanceType<typeof WebContentsView>).webContents.getURL().split(':')[0]));
  await expect.poll(order).toEqual(['http', 'mellow']);
  await button(ui, 'Skip').click();
  await expect.poll(order).toEqual(['mellow', 'http']);
});

test('the song is served only to the interface and nothing else can be loaded as media', async ({ launch }) => {
  const { app, ui } = await launch({ args: quiet });
  const answer = await ui.evaluate(() => new Promise<string>((resolve) => {
    document.addEventListener('securitypolicyviolation', ({ effectiveDirective }) => resolve(effectiveDirective));
    new Audio('https://example.com/a.mp3').play().catch(() => undefined);
  }));
  expect(answer).toBe('media-src');
  const outside = await app.evaluate(({ session }) => session.fromPartition('persist:web').fetch('mellow://app/mellow.mp3').then(({ status }) => status, () => 'refused'));
  expect(outside).toBe('refused');
});
