import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import type { RequestListener } from 'node:http';
import path from 'node:path';
import { activeTab, address, catchMenu, open, openPrivate, pressInPage, showPart, tabs, test, waitForPage } from './app.ts';

const page = (title: string, body = '') => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${body}`;
const store = (userData: string, settings: object) => writeFile(path.join(userData, 'settings.json'), JSON.stringify(settings));
const stored = async (userData: string) => JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'));
const windows = (app: ElectronApplication) => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length);
const openSettings = async (ui: Page, part: string) => {
  await ui.locator('#menu-button').click();
  await ui.locator('#open-settings').click();
  await showPart(ui, part);
};
const group = (ui: Page, name: string) => ui.locator('#settings').getByRole('group', { name, exact: true });
const choose = (ui: Page, name: string, option: string) => group(ui, name).getByRole('radio', { name: option, exact: true }).check({ force: true });
const mockClipboard = (app: ElectronApplication, text = '') => app.evaluate(({ clipboard }, value) => {
  let held = value;
  clipboard.readText = async () => held;
  clipboard.writeText = async (next) => { held = next; };
}, text);
const clipboardText = (app: ElectronApplication) => app.evaluate(({ clipboard }) => clipboard.readText());

test.describe('the address', () => {
  test('a copied address opens straight from the menu of the address bar', async ({ launch, site }) => {
    site.pages.set('/', page('First'));
    site.pages.set('/cat', page('Cat'));
    const { app, ui } = await launch();
    const menu = await catchMenu(app);
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('First');
    await mockClipboard(app, `  ${site.url}/cat \n`);
    await menu.openOn(address(ui));
    await menu.pick('Paste and open');
    await expect(activeTab(ui)).toHaveText('Cat');
    await expect(tabs(ui)).toHaveCount(1);
  });

  test('nothing dangerous or empty can be opened from the clipboard, and other fields do not offer it', async ({ launch }) => {
    const { app, ui } = await launch();
    const menu = await catchMenu(app);
    for (const text of ['', '   \n', 'javascript:alert(1)', 'file:///C:/Windows/win.ini', 'x'.repeat(200_000)]) {
      await mockClipboard(app, text);
      await menu.openOn(address(ui));
      expect(await menu.labels(), text.slice(0, 30)).toContain('(Paste and open)');
    }
    await mockClipboard(app, 'https://example.com');
    await openSettings(ui, 'look');
    await menu.openOn(ui.locator('#settings-search'));
    const labels = await menu.labels();
    expect(labels!.join()).toContain('Paste');
    expect(labels!.join()).not.toContain('Paste and open');
  });

  test('a shortcut copies the address of the page and says so', async ({ launch, site }) => {
    site.pages.set('/cat', page('Cat'));
    const { app, ui } = await launch();
    await mockClipboard(app, 'old');
    await pressInPage(app, 'mellow://app', 'C', ['control', 'shift']);
    await expect(ui.locator('#copied')).toBeEmpty();
    expect(await clipboardText(app)).toBe('old');
    await open(ui, `${site.url}/cat?a=1#b`);
    await expect(activeTab(ui)).toHaveText('Cat');
    await pressInPage(app, '/cat', 'C', ['control', 'shift']);
    await expect(ui.locator('#copied')).toHaveText('Address copied');
    await expect(ui.locator('#announcement')).toHaveText('Address copied');
    expect(await clipboardText(app)).toBe(`${site.url}/cat?a=1#b`);
    await expect(ui.locator('#copied')).toBeEmpty({ timeout: 4_000 });
  });
});

test.describe('tabs', () => {
  test('a new tab opens at the end or next to the current one', async ({ launch, site, userData }) => {
    for (const name of ['a', 'b', 'c']) site.pages.set(`/${name}`, page(name.toUpperCase()));
    const { app, ui } = await launch();
    const add = () => pressInPage(app, 'mellow://app', 'T', ['control']);
    for (const name of ['a', 'b', 'c']) {
      if (name !== 'a') await add();
      if (name !== 'a') await expect(activeTab(ui)).toHaveText('New tab');
      await open(ui, `${site.url}/${name}`);
      await expect(activeTab(ui)).toHaveText(name.toUpperCase());
    }
    await expect(tabs(ui)).toHaveText(['A', 'B', 'C']);
    await openSettings(ui, 'tabs');
    await expect(group(ui, 'Place of a new tab').getByRole('radio', { name: 'At the end' })).toBeChecked();
    await choose(ui, 'Place of a new tab', 'Next to the current one');
    await expect.poll(async () => (await stored(userData)).newTabs).toBe('beside');
    await ui.keyboard.press('Escape');
    await tabs(ui).first().locator('.tab').click();
    await expect(activeTab(ui)).toHaveText('A');
    await add();
    await expect(tabs(ui)).toHaveText(['A', 'New tab', 'B', 'C']);
    await expect(activeTab(ui)).toHaveText('New tab');
  });

  test('a new tab next to a pinned one stays behind the pinned, and next to a grouped one joins the group', async ({ launch, site, userData }) => {
    await store(userData, { newTabs: 'beside' });
    await writeFile(path.join(userData, 'session.json'), JSON.stringify({ tabs: [{ url: `${site.url}/a`, title: 'A', pinned: true }, { url: `${site.url}/b`, title: 'B', pinned: true }, { url: `${site.url}/c`, title: 'C' }], active: 0 }));
    const { app, ui } = await launch();
    await expect(tabs(ui)).toHaveCount(3);
    await pressInPage(app, 'mellow://app', 'T', ['control']);
    await expect(tabs(ui)).toHaveCount(4);
    await expect(tabs(ui).nth(2)).toHaveText('New tab');
    const menu = await catchMenu(app);
    await menu.choose(ui, 'C', 'New group with this tab');
    await ui.keyboard.press('Escape');
    await ui.locator('#tabs > li:not(.group)').filter({ hasText: 'C' }).locator('.tab').click();
    await pressInPage(app, 'mellow://app', 'T', ['control']);
    await expect(ui.locator('#tabs > li:not(.group)')).toHaveCount(5);
    const saved = async () => JSON.parse(await readFile(path.join(userData, 'session.json'), 'utf8')).tabs;
    await open(ui, `${site.url}/a?new`);
    await expect.poll(async () => (await saved()).filter((tab: { group?: unknown }) => tab.group).map(({ url }: { url: string }) => new URL(url).pathname + new URL(url).search)).toEqual(['/c', '/a?new']);
  });

  test('closing the last tab closes the window or leaves an empty tab', async ({ launch, site, userData }) => {
    site.pages.set('/', page('Last'));
    const { app, ui } = await launch();
    const secret = await openPrivate(app, ui);
    await expect.poll(() => windows(app)).toBe(2);
    await openSettings(ui, 'tabs');
    await expect(group(ui, 'After closing the last tab').getByRole('radio', { name: 'Close the window' })).toBeChecked();
    await choose(ui, 'After closing the last tab', 'Keep an empty tab');
    await expect.poll(async () => (await stored(userData)).lastTab).toBe('blank');
    await ui.keyboard.press('Escape');
    for (const each of [ui, secret]) {
      await open(each, site.url);
      await expect(activeTab(each)).toHaveText('Last');
      await tabs(each).first().locator('.close').click({ force: true });
      await expect(activeTab(each)).toHaveText('New tab');
      await expect(tabs(each)).toHaveCount(1);
      await expect(address(each)).toBeFocused();
    }
    expect(await windows(app)).toBe(2);
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Last');
  });

  test('a page that closes itself as the last tab leaves an empty one, and the window can still be closed', async ({ launch, site, userData }) => {
    await store(userData, { lastTab: 'blank', newTabs: 'beside' });
    site.pages.set('/alone', page('Alone', '<script>setTimeout(() => close(), 300)</script>'));
    const { app, ui } = await launch();
    await pressInPage(app, 'mellow://app', 'W', ['control']);
    await expect(tabs(ui)).toHaveCount(1);
    await open(ui, `${site.url}/alone`);
    await expect.poll(() => site.requests).toContain('/alone');
    await expect(activeTab(ui)).toHaveText('New tab');
    await expect(tabs(ui)).toHaveCount(1);
    expect(await windows(app)).toBe(1);
    const closed = app.waitForEvent('close');
    await app.evaluate(({ BaseWindow }) => setImmediate(() => BaseWindow.getAllWindows()[0]!.close()));
    await closed;
  });
});

test.describe('saving power and motion', () => {
  const gif = Buffer.from('R0lGODlhFAAUAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQABgAAACwAAAAAFAAUAAAIIgABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatxoMSAAIfkEAQYAAQAsAAAAABQAFACBAAD/AAAAAAAAAAAACCIAAQgcSLCgwYMIEypcyLChw4cQI0qcSLGixYsYM2rcaDEgADs=', 'base64');
  const animated: RequestListener = (_request, response) => { response.writeHead(200, { 'content-type': 'image/gif' }).end(gif); };
  const frames = async (target: Page) => {
    const seen = new Set<string>();
    for (let turn = 0; turn < 12; turn++) seen.add((await target.locator('img').screenshot({ animations: 'allow' })).toString('base64'));
    return seen.size;
  };
  const power = (app: ElectronApplication, onBattery: boolean) => app.evaluate(({ powerMonitor }, value) => {
    powerMonitor.isOnBatteryPower = () => value;
    powerMonitor.emit(value ? 'on-battery' : 'on-ac');
  }, onBattery);
  const shortNaps = (app: ElectronApplication) => app.evaluate(() => {
    const original = globalThis.setTimeout;
    globalThis.setTimeout = ((run: () => void, time: number, ...rest: []) => original(run, time === 5 * 60_000 ? 300 : time, ...rest)) as typeof setTimeout;
  });
  const asleep = (ui: Page) => ui.locator('#tabs img[src="logo/sleeping-tab.svg"]:visible');

  test('on battery the pictures stop and unused tabs fall asleep, on mains they do not', async ({ launch, site, userData }) => {
    await store(userData, { sleepAfter: 0 });
    site.pages.set('/', page('Picture', '<img src="/a.gif" width="60" height="60">'));
    site.pages.set('/other', page('Other'));
    site.pages.set('/a.gif', animated);
    const { app, ui } = await launch();
    await shortNaps(app);
    await power(app, false);
    await openSettings(ui, 'pages');
    await expect(group(ui, 'Battery saving').getByRole('radio', { name: 'Off' })).toBeChecked();
    await choose(ui, 'Battery saving', 'On battery');
    await expect.poll(async () => (await stored(userData)).saving).toBe('battery');
    await ui.keyboard.press('Escape');
    await open(ui, site.url);
    const target = await waitForPage(app, (url) => url.startsWith(site.url));
    await target.locator('img').waitFor();
    await expect.poll(() => frames(target)).toBe(2);
    await pressInPage(app, 'mellow://app', 'T', ['control']);
    await open(ui, `${site.url}/other`);
    await expect(activeTab(ui)).toHaveText('Other');
    await ui.waitForTimeout(700);
    await expect(asleep(ui)).toHaveCount(0);

    await tabs(ui).first().locator('.tab').click();
    await power(app, true);
    await expect(asleep(ui)).toHaveCount(1);
    await target.reload();
    await target.locator('img').waitFor();
    expect(await frames(target)).toBe(1);

    await power(app, false);
    await target.reload();
    await target.locator('img').waitFor();
    await expect.poll(() => frames(target)).toBe(2);
  });

  test('saving switched on for good works without a battery', async ({ launch, site, userData }) => {
    await store(userData, { saving: 'on', scrolling: 'strong' });
    site.pages.set('/', page('Picture', '<img src="/a.gif" width="60" height="60"><div style="height:5000px">'));
    site.pages.set('/a.gif', animated);
    const { app, ui } = await launch();
    await power(app, false);
    await open(ui, site.url);
    const target = await waitForPage(app, (url) => url.startsWith(site.url));
    await target.locator('img').waitFor();
    expect(await frames(target)).toBe(1);
    await target.evaluate(() => addEventListener('wheel', (event) => setTimeout(() => { document.title = String(event.defaultPrevented); }), { passive: true }));
    await target.mouse.move(100, 100);
    await target.mouse.wheel(0, 120);
    await expect.poll(() => target.title()).toBe('false');
  });

  test('fewer animations reach both Mellow and the pages after a restart', async ({ launch, site, userData }) => {
    await store(userData, { tweaks: ['lessMotion'] });
    site.pages.set('/', page('Page'));
    const { app, ui } = await launch();
    await open(ui, site.url);
    const target = await waitForPage(app, (url) => url.startsWith(site.url));
    const isCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const each of [target, ui]) await each.emulateMedia({ reducedMotion: null });
    expect(await target.evaluate(isCalm)).toBe(true);
    expect(await ui.evaluate(isCalm)).toBe(true);
    await openSettings(ui, 'engine');
    await expect(ui.locator('#settings').getByRole('checkbox', { name: 'Fewer animations' })).toBeChecked();
    expect(await ui.evaluate(() => document.getAnimations().length)).toBe(0);
  });
});

test.describe('downloads', () => {
  const content = Buffer.alloc(300_000, 'mellow ');
  const file = (name: string, send: RequestListener = (_request, response) => { response.end(content); }): RequestListener => (request, response) => {
    response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': content.length, 'content-disposition': `attachment; filename="${name}"` });
    send(request, response);
  };
  const slow: RequestListener = (_request, response) => {
    const timer = setInterval(() => { response.write(content.subarray(0, 10_000)); }, 100);
    response.on('close', () => clearInterval(timer));
  };
  const rows = (ui: Page) => ui.locator('#downloads li');
  const answer = (app: ElectronApplication, response: number) => app.evaluate(({ dialog }, button) => {
    const state = globalThis as unknown as { asked: string[] };
    state.asked = [];
    dialog.showMessageBox = (async (_window: unknown, { message, detail }: Electron.MessageBoxOptions) => { state.asked.push(`${message} ${detail}`); return { response: button, checkboxChecked: false }; }) as typeof dialog.showMessageBox;
    dialog.showMessageBoxSync = (() => 0) as typeof dialog.showMessageBoxSync;
  }, response);
  const asked = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);
  const pickPlace = (app: ElectronApplication, place: string | null) => app.evaluate(({ session }, target) => {
    const state = globalThis as unknown as { offered: string[] };
    state.offered = [];
    session.fromPartition('persist:web').on('will-download', (_event, item) => {
      const { title, defaultPath, filters } = item.getSaveDialogOptions();
      state.offered.push([item.getSavePath(), defaultPath, title, filters?.map(({ extensions }) => extensions.join()).join(' ')].join('|'));
      if (target) item.setSavePath(target);
      else item.cancel();
    });
  }, place);
  const offered = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { offered: string[] }).offered);
  const start = async (ui: Page, app: ElectronApplication, url: string) => {
    await open(ui, url);
    const target = await waitForPage(app, (each) => each.startsWith(url));
    return target;
  };

  test('the speed is shown while a file is coming and disappears when it is done', async ({ launch, site }) => {
    let finish = () => {};
    site.pages.set('/', page('Files', '<a href="/film" id="a">download</a>'));
    site.pages.set('/film', file('film.bin', (_request, response) => {
      let sent = 0;
      const timer = setInterval(() => { response.write(content.subarray(sent, (sent += 5_000))); }, 100);
      finish = () => {
        clearInterval(timer);
        response.end(content.subarray(sent));
      };
    }));
    const { app, ui } = await launch();
    const target = await start(ui, app, site.url);
    await target.click('#a');
    await ui.locator('#downloads-button').click();
    await expect(rows(ui).locator('.detail')).toHaveText(/ \/ 293 kB, [\d.,]+ (kB|b)\/s$/);
    finish();
    await expect(rows(ui)).toHaveAttribute('data-status', 'done');
    await expect(rows(ui).locator('.detail')).toHaveText('293 kB');
  });

  test('downloading the same file again asks first, and a refusal leaves no second copy', async ({ launch, site, userData }) => {
    const folder = path.join(userData, 'Downloads');
    site.pages.set('/', page('Files', '<form method="post" action="/report"><button id="a">download</button></form><a id="b" href="/newer">b</a>'));
    const methods: string[] = [];
    site.pages.set('/report', file('report.pdf', (request, response) => { methods.push(request.method!); response.end(content); }));
    site.pages.set('/newer', (_request, response) => { response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': 4, 'content-disposition': 'attachment; filename="report.pdf"' }).end('new'); });
    const { app, ui } = await launch();
    await answer(app, 1);
    const target = await start(ui, app, site.url);
    await target.click('#a');
    await expect(rows(ui)).toHaveCount(1);
    await expect(ui.locator('#announcement')).toHaveText('Downloaded report.pdf');
    expect(await asked(app)).toEqual([]);
    await target.click('#a');
    await expect.poll(() => asked(app)).toHaveLength(1);
    expect((await asked(app))[0]).toContain('report.pdf');
    await expect(rows(ui)).toHaveCount(1);
    await expect.poll(() => readdir(folder)).toEqual(['report.pdf']);

    await answer(app, 0);
    await target.click('#a');
    await expect.poll(async () => (await readdir(folder)).sort()).toEqual(['report (1).pdf', 'report.pdf']);
    await expect(rows(ui)).toHaveCount(2);
    await expect.poll(async () => (await readFile(path.join(folder, 'report (1).pdf'))).length).toBe(content.length);
    expect(methods).toEqual(['POST', 'POST', 'POST']);

    await answer(app, 1);
    await target.click('#b');
    await expect(rows(ui)).toHaveCount(3);
    expect(await asked(app)).toEqual([]);
  });

  test('a big repeated file waits for the answer', async ({ launch, site, userData }) => {
    const big = Buffer.alloc(30_000_000, 'x');
    await writeFile(path.join(userData, 'Downloads', 'film.bin'), big);
    site.pages.set('/', page('Files', '<a href="/film" id="a">download</a>'));
    site.pages.set('/film', (_request, response) => { response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': big.length, 'content-disposition': 'attachment; filename="film.bin"' }).end(big); });
    const { app, ui } = await launch();
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = (() => new Promise((resolve) => { (globalThis as unknown as { reply: (value: number) => void }).reply = (response) => resolve({ response, checkboxChecked: false }); })) as unknown as typeof dialog.showMessageBox;
    });
    const target = await start(ui, app, site.url);
    await target.click('#a');
    await expect(rows(ui)).toHaveAttribute('data-status', 'active');
    await ui.waitForTimeout(700);
    await expect(rows(ui)).toHaveAttribute('data-status', 'active');
    await app.evaluate(() => (globalThis as unknown as { reply: (value: number) => void }).reply(0));
    await expect(rows(ui)).toHaveAttribute('data-status', 'done');
    expect((await readFile(path.join(userData, 'Downloads', 'film (1).bin'))).equals(big)).toBe(true);
  });

  test('Mellow asks where to save, offers a free name and remembers the chosen one', async ({ launch, site, userData }) => {
    const folder = path.join(userData, 'Downloads');
    await writeFile(path.join(folder, 'report.pdf'), content);
    site.pages.set('/', page('Files', '<a href="/report" id="a">download</a>'));
    site.pages.set('/report', file('report.pdf'));
    const { app, ui } = await launch();
    await answer(app, 1);
    await openSettings(ui, 'start');
    await expect(group(ui, 'Ask where to save').getByRole('radio', { name: 'Off' })).toBeChecked();
    await choose(ui, 'Ask where to save', 'On');
    await expect.poll(async () => (await stored(userData)).saveAs).toBe('on');
    await ui.keyboard.press('Escape');
    const chosen = path.join(userData, 'my name.exe');
    await pickPlace(app, chosen);
    const target = await start(ui, app, site.url);
    await target.click('#a');
    await expect(ui.locator('#announcement')).toHaveText('Downloaded my name.exe');
    expect(await offered(app)).toEqual([`|${path.join(folder, 'report (1).pdf')}|Save as|pdf *`]);
    expect((await readFile(chosen)).equals(content)).toBe(true);
    expect(await readdir(folder)).toEqual(['report.pdf']);
    expect(await asked(app)).toEqual([]);
    await ui.locator('#downloads-button').click();
    await rows(ui).locator('[data-action=open]').click();
    await expect.poll(async () => (await asked(app)).join()).toContain('my name.exe');
  });

  test('a dismissed question about the place downloads nothing', async ({ launch, site, userData }) => {
    await store(userData, { saveAs: 'on' });
    site.pages.set('/', page('Files', '<a href="/report" id="a">download</a>'));
    site.pages.set('/report', file('report.pdf'));
    const { app, ui } = await launch();
    await pickPlace(app, null);
    const target = await start(ui, app, site.url);
    await target.click('#a');
    await expect.poll(() => offered(app)).toEqual([`|${path.join(userData, 'Downloads', 'report.pdf')}|Save as|pdf *`]);
    await expect(rows(ui)).toHaveCount(0);
    await expect.poll(() => readdir(path.join(userData, 'Downloads'))).toEqual([]);
  });

  test('quitting in the middle never removes the older file chosen to be replaced', async ({ launch, site, userData }) => {
    await store(userData, { saveAs: 'on' });
    const old = path.join(userData, 'Downloads', 'work.docx');
    await writeFile(old, 'my old work');
    site.pages.set('/', page('Files', '<a href="/report" id="a">download</a>'));
    site.pages.set('/report', file('work.docx', slow));
    const { app, ui } = await launch();
    await answer(app, 0);
    await pickPlace(app, old);
    const target = await start(ui, app, site.url);
    await target.click('#a');
    await expect(rows(ui).locator('.title')).toHaveText('work.docx');
    await expect(rows(ui).locator('.detail')).toContainText('/s');
    const closed = app.waitForEvent('close');
    await app.evaluate(({ BaseWindow }) => setImmediate(() => BaseWindow.getAllWindows()[0]!.close()));
    await closed;
    expect(await readFile(old, 'utf8')).toBe('my old work');
    expect(await readdir(path.join(userData, 'Downloads'))).toEqual(['work.docx']);
  });
});

test('the new settings are readable for assistive tools in both languages', async ({ launch }) => {
  for (const locale of ['pl', 'en-US']) {
    const { app, ui } = await launch({ locale });
    for (const part of ['tabs', 'pages', 'start', 'engine']) {
      if (part === 'tabs') await openSettings(ui, part);
      else await showPart(ui, part);
      const { violations } = await new AxeBuilder({ page: ui }).setLegacyMode().include('#settings').analyze();
      expect(violations.map(({ id, nodes }) => [id, nodes[0]!.html])).toEqual([]);
    }
    await app.close();
  }
});
