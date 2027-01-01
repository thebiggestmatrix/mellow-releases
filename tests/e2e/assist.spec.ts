import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { defaultWords } from '../../src/shared/address.ts';
import { activeTab, address, catchMenu, open, openPrivate, pressInPage, showPart, tabs, test } from './app.ts';

const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const switcher = (ui: Page) => ui.getByRole('dialog', { name: 'Open tabs' });
const options = (ui: Page) => switcher(ui).getByRole('option');
const reports = (ui: Page) => ui.getByRole('dialog', { name: 'Report a bug' });

const watch = (app: ElectronApplication, mailWorks = true) => app.evaluate(({ shell, clipboard, dialog }, works) => {
  const seen = { opened: [] as string[], copied: [] as string[], told: [] as string[] };
  Object.assign(globalThis, { seen });
  shell.openExternal = async (url) => { seen.opened.push(url); if (!works) throw new Error('no program'); };
  clipboard.writeText = (async (text: string) => { seen.copied.push(text); }) as never;
  dialog.showMessageBox = (async (_window: unknown, { message }: { message: string }) => { seen.told.push(message); return { response: 0 }; }) as never;
}, mailWorks);
const seen = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { seen: { opened: string[]; copied: string[]; told: string[] } }).seen);

test('open tabs are found by title and address and switched from the keyboard', async ({ launch, site }) => {
  const { app, ui } = await launch();
  for (const [index, name] of ['Café Łódź', 'Cat', 'Dog'].entries()) {
    site.pages.set(`/${index}`, `<title>${name}</title>`);
    if (index) await ui.getByRole('button', { name: 'New tab' }).click();
    await open(ui, `${site.url}/${index}`);
    await expect(tabs(ui).nth(index)).toContainText(name);
  }
  await pressInPage(app, '/2', 'a', ['control', 'shift']);
  await expect(switcher(ui)).toBeVisible();
  await expect(switcher(ui).getByLabel('Search tabs')).toBeFocused();
  await expect(options(ui).locator('.title')).toHaveText(['Cat', 'Café Łódź', 'Dog']);
  await expect(options(ui).first()).toHaveAttribute('aria-selected', 'true');
  await ui.keyboard.press('Enter');
  await expect(switcher(ui)).toBeHidden();
  await expect(activeTab(ui)).toContainText('Cat');

  await pressInPage(app, '/1', 'a', ['control', 'shift']);
  await switcher(ui).getByLabel('Search tabs').fill('cafe lodz');
  await expect(options(ui).locator('.title')).toHaveText(['Café Łódź']);
  await switcher(ui).getByLabel('Search tabs').fill('127.0.0.1');
  await expect(options(ui)).toHaveCount(3);
  await ui.keyboard.press('ArrowUp');
  await expect(options(ui).last()).toHaveAttribute('aria-selected', 'true');
  await ui.keyboard.press('ArrowDown');
  await ui.keyboard.press('ArrowDown');
  await expect(options(ui).nth(1)).toHaveAttribute('aria-selected', 'true');
  await switcher(ui).getByLabel('Search tabs').fill('hippopotamus');
  await expect(switcher(ui).getByText('There is no such tab.')).toBeVisible();
  await ui.keyboard.press('Enter');
  await expect(switcher(ui)).toBeVisible();
  await ui.keyboard.press('Escape');
  await expect(switcher(ui)).toBeHidden();
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.locator('#menu').getByRole('button', { name: 'Open tabs' }).click();
  await options(ui).filter({ hasText: 'Dog' }).click();
  await expect(activeTab(ui)).toContainText('Dog');
});

test('a word before the text searches on its site, and words are changed in settings', async ({ launch, site, userData }) => {
  await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ engine: `${site.url}/search?q=%s`, engines: [{ name: 'Test', url: `${site.url}/search?q=%s` }], words: [{ name: 'yt', url: `${site.url}/films?q=%s` }] }));
  site.pages.set('/search', '<title>Search</title>');
  site.pages.set('/films', '<title>Films</title>');
  site.pages.set('/shop', '<title>Shop</title>');
  const { app, ui } = await launch();
  await open(ui, 'yt café cat');
  await expect(tabs(ui)).toContainText('Films');
  expect(site.requests).toContain('/films?q=caf%C3%A9%20cat');
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.locator('#menu').getByRole('button', { name: 'Settings' }).click();
  await showPart(ui, 'search');
  const group = ui.getByRole('group', { name: 'Searching on sites' });
  await expect(group.getByRole('listitem')).toHaveText([/yt.*127\.0\.0\.1/]);
  await group.getByRole('button', { name: 'Add word' }).click();
  await group.getByLabel('Word', { exact: true }).fill('two words');
  await group.getByLabel('Address').fill(`${site.url}/shop?q=%s`);
  await group.getByRole('button', { name: 'Save' }).click();
  await expect(group.getByRole('listitem')).toHaveCount(1);
  await group.getByLabel('Word', { exact: true }).fill('Shop');
  await group.getByRole('button', { name: 'Save' }).click();
  await expect(group.getByRole('listitem')).toHaveCount(2);
  await group.getByRole('button', { name: 'Remove word yt' }).click();
  await expect(group.getByRole('listitem')).toHaveCount(1);
  await ui.keyboard.press('Escape');
  await open(ui, 'shop shoes');
  await expect(tabs(ui)).toContainText('Shop');
  await open(ui, 'yt cat');
  await expect(tabs(ui)).toContainText('Search');
  await app.close();
  expect(JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8')).words).toEqual([{ name: 'shop', url: `${site.url}/shop?q=%s` }]);
});

test('a bug report goes only where the person chooses, with the versions and nothing about pages', async ({ launch, site }) => {
  site.pages.set('/confidential-page', '<title>Confidential</title>');
  const { app, ui } = await launch();
  await watch(app);
  await open(ui, `${site.url}/confidential-page`);
  await expect(tabs(ui)).toContainText('Confidential');
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.locator('#menu').getByRole('button', { name: 'Report a bug' }).click();
  const version = await app.evaluate(({ app }) => app.getVersion());
  await expect(reports(ui)).toContainText(`Mellow ${version}, ${process.platform === 'win32' ? 'Windows 10.0.' : 'Linux '}`);
  await expect(reports(ui).getByRole('radio', { name: 'E-mail' })).toBeChecked();
  await reports(ui).getByRole('button', { name: 'Prepare report' }).click();
  await expect(reports(ui).getByRole('alert')).toHaveText('Describe what happened.');
  expect((await seen(app)).opened).toEqual([]);
  await reports(ui).getByLabel('What happened?').fill('Sound & picture\ndoes not work');
  await reports(ui).getByRole('button', { name: 'Copy text and address' }).click();
  await expect(reports(ui).getByRole('status')).toHaveText('Copied the text and the e-mail address.');
  expect((await seen(app)).copied[0]).toMatch(/^mellowcontactinc@gmail\.com\n\nSound & picture\ndoes not work\n\nMellow /);
  await reports(ui).getByRole('button', { name: 'Prepare report' }).click();
  await expect(reports(ui)).toBeHidden();
  const [mail] = (await seen(app)).opened;
  expect(decodeURIComponent(mail!)).toContain('mailto:mellowcontactinc@gmail.com?subject=Mellow: Sound & picture&body=Sound & picture\r\ndoes not work\r\n\r\nMellow');
  expect(JSON.stringify(await seen(app))).not.toContain('confidential');
  expect(site.requests.filter((url) => !url.startsWith('/favicon'))).toEqual(['/confidential-page']);
});

test('a public report opens as a tab, and a missing mail program is not a dead end', async ({ launch }) => {
  const { app, ui } = await launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'] });
  await watch(app, false);
  const report = async (way: string, text: string) => {
    await ui.getByRole('button', { name: 'Menu' }).click();
    await ui.locator('#menu').getByRole('button', { name: 'Report a bug' }).click();
    await expect(reports(ui).getByLabel('What happened?')).toHaveValue('');
    await reports(ui).getByLabel('What happened?').fill(text);
    await reports(ui).getByRole('radio', { name: way }).check();
    await reports(ui).getByRole('button', { name: 'Prepare report' }).click();
    await expect(reports(ui)).toBeHidden();
  };
  await report('E-mail', 'Does not work');
  await expect.poll(async () => (await seen(app)).told).toEqual(['The e-mail program did not open']);
  expect((await seen(app)).copied[0]).toContain('mellowcontactinc@gmail.com\n\nDoes not work');
  await report('E-mail', 'é'.repeat(3_000));
  await expect.poll(async () => (await seen(app)).told.length).toBe(3);
  expect((await seen(app)).told[1]).toBe('The description is long, so Mellow copied it');
  expect((await seen(app)).opened[1]!.length).toBeLessThan(2_000);
  await report('GitHub', 'Public description');
  await expect(address(ui)).toHaveValue(/^github\.com\/thebiggestmatrix\/Mellow\/issues\/new\?title=Public%20description&body=Public%20description%0A%0AMellow%20/);
  expect((await seen(app)).opened).toHaveLength(2);
});

test('support pages open only after a click, each in a new tab', async ({ launch }) => {
  const { app, ui } = await launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'] });
  await watch(app);
  const loaded = (url: string) => app.evaluate(({ webContents }, wanted) => webContents.getAllWebContents().filter((contents) => contents.getURL() === wanted).length, url);
  const windows = [ui, await openPrivate(app, ui)];
  for (const window of windows) {
    const own = window.getByRole('dialog', { name: 'Support Mellow' });
    await expect(own).toBeHidden();
    for (const [index, [name, page]] of [['GitHub Sponsors', 'github.com/sponsors/thebiggestmatrix'], ['Ko-fi', 'ko-fi.com/thebiggestmatrix']].entries()) {
      await window.locator('#menu-button').click();
      await window.locator('#menu').getByRole('button', { name: 'Support Mellow' }).click();
      await expect(window.locator('#menu')).toBeHidden();
      await expect(own.getByRole('button', { name: 'GitHub Sponsors' })).toBeFocused();
      await expect(tabs(window)).toHaveCount(index + 1);
      if (index) await window.keyboard.press('Tab');
      await expect(own.getByRole('button', { name: name! })).toBeFocused();
      await window.keyboard.press('Enter');
      await expect(own).toBeHidden();
      await expect(tabs(window)).toHaveCount(index + 2);
      await expect.poll(() => loaded(`https://${page}`)).toBe(windows.indexOf(window) + 1);
    }
  }
  expect(await seen(app)).toEqual({ opened: [], copied: [], told: [] });
});

test('history shows site icons, and clearing it removes them from the disk', async ({ launch, site, userData }) => {
  site.pages.set('/icon.png', (_request, response) => { response.writeHead(200, { 'content-type': 'image/png' }); response.end(Buffer.from(pixel, 'base64')); });
  site.pages.set('/film', '<title>Film</title><link rel="icon" href="/icon.png">');
  const { app, ui } = await launch();
  await open(ui, `${site.url}/film`);
  await expect(tabs(ui).locator('img')).toHaveAttribute('src', /^data:image\/png/);
  await pressInPage(app, '/film', 'h', ['control']);
  const item = ui.locator('#history-pages li');
  await expect(item.locator('img')).toHaveAttribute('src', `data:image/png;base64,${pixel}`);
  await expect(item.locator('.page-icon')).toBeHidden();
  await expect.poll(() => readFile(path.join(userData, 'icons.json'), 'utf8').catch(() => '')).toContain(new URL(site.url).host);
  await item.getByRole('button', { name: 'Remove from history: Film' }).click();
  await expect(item).toHaveCount(0);
  await expect.poll(() => readFile(path.join(userData, 'icons.json'), 'utf8')).toBe('{}');
});

test('pages without an icon get a plain one, and private windows store none', async ({ launch, site, userData }) => {
  site.pages.set('/icon.png', (_request, response) => { response.writeHead(200, { 'content-type': 'image/png' }); response.end(Buffer.from(pixel, 'base64')); });
  site.pages.set('/film', '<title>Film</title><link rel="icon" href="/icon.png">');
  await writeFile(path.join(userData, 'history.json'), JSON.stringify([{ url: 'https://old.test/', title: 'Old', visits: 1, last: Date.now() }]));
  const { app, ui } = await launch();
  const hidden = await openPrivate(app, ui);
  await open(hidden, `${site.url}/film`);
  await expect(tabs(hidden).locator('img')).toHaveAttribute('src', /^data:image\/png/);
  await address(ui).focus();
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.locator('#open-history').click();
  await expect(ui.locator('#history-pages li')).toHaveCount(1);
  await expect(ui.locator('#history-pages li .page-icon')).toBeVisible();
  await expect(ui.locator('#history-pages li img')).toBeHidden();
  await app.close();
  expect(await readFile(path.join(userData, 'icons.json'), 'utf8').catch(() => 'none')).toBe('none');
});

for (const [theme, layout] of [['light', 'top'], ['dark', 'side']] as const) {
  test(`new panels are readable and fit the smallest window with large text: ${theme}, ${layout}`, async ({ launch, site, userData }) => {
    await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ theme, layout, size: 130 }));
    site.pages.set('/a', '<title>A page with a very long title that does not fit</title>');
    const { app, ui } = await launch();
    await app.evaluate(({ BaseWindow }) => {
      const window = BaseWindow.getAllWindows()[0]!;
      const [width, height] = window.getMinimumSize();
      window.setSize(width!, height!);
    });
    await open(ui, `${site.url}/a`);
    await expect(tabs(ui)).toContainText('A page');
    const check = async (panel: string) => {
      await ui.locator(panel).evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
      expect((await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html])).toEqual([]);
      expect(await ui.locator(panel).evaluate((element) => {
        const box = element.getBoundingClientRect();
        return [box.left >= 0, box.top >= 0, box.right <= innerWidth, box.bottom <= innerHeight, element.scrollWidth <= element.clientWidth];
      })).toEqual([true, true, true, true, true]);
    };
    const pick = async (item: string) => {
      await ui.locator('#menu-button').click();
      await ui.locator(item).click();
    };
    await pick('#open-switcher');
    await check('#switcher');
    await ui.keyboard.press('Escape');
    await pick('#open-report');
    await ui.locator('#report form > .button').first().click();
    await check('#report');
    await ui.keyboard.press('Escape');
    await pick('#open-history');
    await check('#history');
    await ui.keyboard.press('Escape');
    await pick('#open-settings');
    await showPart(ui, 'search');
    await ui.locator('#add-word').click();
    await check('#settings');
    await ui.keyboard.press('Escape');
    const menu = await catchMenu(app);
    await menu.openOn(tabs(ui).first());
    await menu.pick('New group with this tab');
    await expect(ui.locator('#group-editor')).toBeVisible();
    await check('#group-editor');
  });
}

test('the Wikipedia word follows the language until the words are changed', async ({ launch, userData }) => {
  const stored = async () => JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'));
  const { ui } = await launch();
  const setLanguage = (language: string) => ui.evaluate((language) => mellow.send({ type: 'set-language', language } as never), language);
  await setLanguage('en');
  await expect.poll(async () => (await stored()).words).toEqual(defaultWords('en'));
  await setLanguage('pl');
  await expect.poll(async () => (await stored()).words).toEqual(defaultWords('pl'));
  await ui.evaluate(() => mellow.send({ type: 'remove-word', name: 'osm' }));
  await expect.poll(async () => (await stored()).words).toHaveLength(3);
  const own = (await stored()).words;
  await setLanguage('en');
  await expect.poll(async () => (await stored()).language).toBe('en');
  expect((await stored()).words).toEqual(own);
});
