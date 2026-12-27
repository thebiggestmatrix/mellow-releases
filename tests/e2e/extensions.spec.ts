import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import electronPath from 'electron';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { author, crx, id, stranger, zip } from '../crx-file.ts';
import { activeTab, catchMenu, open, openPrivate, tabs, test, waitForPage } from './app.ts';

type Files = Record<string, string | Buffer>;
type Answer = { status?: number; body?: string; version?: string };

const picture = await readFile('mellow-logo/png/icon-32.png');
const popupPage = '<!doctype html><meta charset="utf-8"><title>Locker</title><style>body{margin:0;width:300px;height:200px}</style><h1>Locker</h1><a href="https://example.com/" target="_blank">help</a><input id="field"><script src="p.js"></script>';
const manifest = {
  manifest_version: 3,
  name: '__MSG_name__',
  default_locale: 'en',
  version: '1.0',
  icons: { 32: 'icon.png' },
  action: { default_popup: 'p.html' },
  background: { service_worker: 'sw.js' },
  content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['c.js'] }],
  host_permissions: ['http://127.0.0.1/*'],
  permissions: ['storage', 'contextMenus', 'cookies'],
  options_page: 'options.html',
};
const files: Files = {
  '_locales/en/messages.json': '{"name":{"message":"Locker"}}',
  '_locales/pl/messages.json': '{"name":{"message":"Locker"}}',
  'icon.png': picture,
  'p.html': popupPage,
  'p.js': 'chrome.storage.local.get("counter").then(({ counter = 0 }) => { document.body.dataset.counter = counter; chrome.storage.local.set({ counter: counter + 1 }); });',
  'options.html': '<!doctype html><title>Options</title><h1>Options</h1>',
  'sw.js': 'chrome.action.setBadgeText({ text: "3" });',
  'c.js': 'document.documentElement.dataset.locker = "yes";',
};
const pack = (change: object = {}, more: Files = {}, options: Parameters<typeof crx>[1] = {}) =>
  crx(zip(Object.entries({ 'manifest.json': JSON.stringify({ ...manifest, ...change }), ...files, ...more }).map(([name, data]) => ({ name, data }))), options).toString('base64');

test.beforeEach(({ userData }) => writeFile(path.join(userData, 'settings.json'), '{"webStore":"on"}'));

const stock = (app: ElectronApplication, answer: Answer) => app.evaluate(({ session }, given) => {
  const shop = globalThis as unknown as { given: Answer; asked: string[] };
  const isNew = !shop.asked;
  shop.given = given;
  shop.asked ??= [];
  if (!isNew) return;
  session.fromPartition('mellow-service').protocol.handle('https', (request) => {
    shop.asked.push(request.url);
    const { status = 200, body = '', version } = shop.given;
    if (status === 0) return Response.error();
    if (!request.url.includes('response=updatecheck')) return new Response(status === 200 ? Buffer.from(body, 'base64') : null, { status });
    const found = [...new URL(request.url).searchParams.getAll('x')].map((x) => new URLSearchParams(x).get('id'));
    return new Response(`<?xml version="1.0"?><gupdate>${found.map((each) => `<app appid="${each}" status="ok"><updatecheck status="ok" version="${version}"/></app>`).join('')}</gupdate>`);
  });
}, answer);
const askedStore = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);
const answerDialogs = (app: ElectronApplication, button: number) => app.evaluate(({ dialog }, response) => {
  const shown = ((globalThis as unknown as { dialogs: string[] }).dialogs = []) as string[];
  dialog.showMessageBox = (async (_window: unknown, { message, detail }: Electron.MessageBoxOptions) => {
    shown.push(`${message}\n${detail}`);
    return { response, checkboxChecked: false };
  }) as typeof dialog.showMessageBox;
}, button);
const dialogs = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { dialogs: string[] }).dialogs);
const install = (ui: Page, extension = id) => ui.evaluate((each) => mellow.extensions({ type: 'install', id: each }), extension);
const button = (ui: Page) => ui.locator('#extension-buttons button');
const popup = (app: ElectronApplication) => waitForPage(app, (url) => url === `chrome-extension://${id}/p.html`);
const popups = (app: ElectronApplication) => app.windows().filter((page) => page.url().endsWith('/p.html')).length;
const openPanel = async (ui: Page) => {
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.getByRole('button', { name: 'Extensions' }).click();
  await expect(ui.locator('#extensions')).toBeVisible();
};
const ready = async (app: ElectronApplication, ui: Page, body = pack()) => {
  await stock(app, { body });
  await answerDialogs(app, 0);
  await install(ui);
  await expect(button(ui)).toHaveCount(1);
};

test('an extension is added from the store after consent, works on pages and survives a restart', async ({ launch, site, userData }) => {
  site.pages.set('/', '<title>Page</title>');
  const { app, ui } = await launch();
  await stock(app, { body: pack() });
  await app.evaluate(({ session }) => session.fromPartition('persist:web').protocol.handle('https', () => new Response('<title>Shop</title>', { headers: { 'content-type': 'text/html' } })));
  const add = ui.getByRole('button', { name: 'Add to Mellow', exact: true });
  await expect(add).toBeHidden();
  await open(ui, `https://chromewebstore.google.com/detail/locker/${id}`);
  await expect(add).toBeVisible();

  await answerDialogs(app, 1);
  await add.click();
  await expect.poll(() => dialogs(app)).toHaveLength(1);
  const [question] = await dialogs(app);
  for (const part of ['Add Locker?', 'on: 127.0.0.1', 'cookies', 'Source: Chrome Web Store', id]) expect(question).toContain(part);
  expect(question).not.toContain('Official');
  await expect(add).toHaveText('Add to Mellow');
  expect(existsSync(path.join(userData, 'extensions'))).toBe(false);
  await expect(button(ui)).toHaveCount(0);

  await answerDialogs(app, 0);
  await add.click();
  await expect(button(ui)).toHaveCount(1);
  await expect(add).toBeHidden();
  await expect(ui.getByRole('button', { name: /^Locker/ })).toBeVisible();
  await expect(ui.locator('#extension-buttons img')).toHaveAttribute('src', /^data:image\/png/);
  await expect(ui.locator('#extension-buttons .badge')).toHaveText('3');
  const [asked] = await askedStore(app);
  expect(asked).toMatch(/^https:\/\/clients2\.google\.com\/service\/update2\/crx\?/);
  await app.evaluate(({ session }) => session.fromPartition('persist:web').protocol.unhandle('https'));
  await open(ui, site.url);
  await expect.poll(async () => (await waitForPage(app, (url) => url.startsWith(site.url))).evaluate(() => document.documentElement.dataset.locker)).toBe('yes');
  await app.close();

  const again = await launch();
  await expect(button(again.ui)).toHaveCount(1);
  const restored = await waitForPage(again.app, (url) => url.startsWith(site.url));
  await expect.poll(() => restored.evaluate(() => document.documentElement.dataset.locker)).toBe('yes');
  const hidden = await openPrivate(again.app, again.ui);
  await expect(button(hidden)).toHaveCount(0);
  expect(await hidden.evaluate(() => mellow.extensions({ type: 'install', id: 'a'.repeat(32) }))).toBeNull();
  await open(hidden, `${site.url}/?privately`);
  const secret = await waitForPage(again.app, (url) => url.endsWith('?privately'));
  await secret.waitForLoadState();
  expect(await secret.evaluate(() => document.documentElement.dataset.locker)).toBeUndefined();
});

test('the store page explains once that Chrome is not needed', async ({ launch }) => {
  const { app, ui } = await launch();
  await stock(app, { body: pack() });
  await answerDialogs(app, 0);
  await app.evaluate(({ session }) => session.fromPartition('persist:web').protocol.handle('https', () => new Response('<title>Shop</title><button id="x">x</button>', { headers: { 'content-type': 'text/html' } })));
  const hint = ui.locator('#store-hint');
  await open(ui, 'https://chromewebstore.google.com/');
  await expect(activeTab(ui)).toHaveText('Shop');
  await expect(hint).toBeHidden();
  await open(ui, `https://chromewebstore.google.com/detail/locker/${id}`);
  await expect(hint).toBeVisible();
  await expect(hint).toContainText('You do not need Chrome');
  await hint.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  const { violations } = await new AxeBuilder({ page: ui }).setLegacyMode().include('#store-hint').analyze();
  expect(violations.map((each) => [each.id, each.nodes.map((node) => node.html.slice(0, 90))])).toEqual([]);
  await ui.keyboard.press('Escape');
  await expect(hint).toBeHidden();
  await open(ui, `https://chromewebstore.google.com/detail/other/${'a'.repeat(32)}`);
  await expect(ui.getByRole('button', { name: 'Add to Mellow', exact: true })).toBeVisible();
  await ui.waitForTimeout(300);
  await expect(hint).toBeHidden();
});

test('the store explanation waits until the consent page is behind', async ({ launch }) => {
  const { app, ui } = await launch();
  await app.evaluate(({ session }) => {
    let agreed = false;
    session.fromPartition('persist:web').protocol.handle('https', async (request) => {
      if (request.url.startsWith('https://consent.google.com/')) {
        agreed = true;
        return new Response('<title>Consent</title>', { headers: { 'content-type': 'text/html' } });
      }
      if (!agreed) await new Promise((resolve) => setTimeout(resolve, 500));
      return agreed ? new Response('<title>Shop</title>', { headers: { 'content-type': 'text/html' } }) : new Response(null, { status: 302, headers: { location: 'https://consent.google.com/m' } });
    });
  });
  const hint = ui.locator('#store-hint');
  await open(ui, `https://chromewebstore.google.com/detail/locker/${id}`);
  await expect(activeTab(ui)).toHaveText('Consent');
  await expect(hint).toBeHidden();
  await open(ui, `https://chromewebstore.google.com/detail/locker/${id}`);
  await expect(activeTab(ui)).toHaveText('Shop');
  await expect(hint).toBeVisible();
});

test('popular extensions show where they come from before adding', async ({ launch }) => {
  const { app, ui } = await launch();
  await app.evaluate(({ session }) => session.fromPartition('persist:web').protocol.handle('https', () => new Response('<title>Page</title>', { headers: { 'content-type': 'text/html' } })));
  for (const [name, publisher, addresses, last] of [
    ['Bitwarden', 'Bitwarden Inc.', ['bitwarden.com/download', 'github.com/bitwarden/clients', 'github.com/bitwarden/clients/releases'], 'Author’s files'],
    ['Proton Pass', 'Proton AG', ['proton.me/pass/download', 'github.com/ProtonMail/WebClients', 'chromewebstore.google.com/detail/ghmbeldphafepmbegfdlkpapadhbakde'], 'Chrome Web Store'],
  ] as const) {
    for (const [index, title] of ['Publisher’s site', 'Source code', last].entries()) {
      await openPanel(ui);
      const row = ui.locator('#suggested-extensions li', { hasText: publisher });
      await expect(row.getByRole('button', { name: `Add ${name}` })).toBeVisible();
      await expect(row.locator('.link')).toHaveCount(3);
      await row.getByRole('button', { name: `${title}: ${name}` }).click();
      await expect(ui.locator('#extensions')).toBeHidden();
      await waitForPage(app, (url) => url.startsWith(`https://${addresses[index]}`));
    }
  }
});

test('the button opens the window of an extension also on an empty tab', async ({ launch }) => {
  const { app, ui } = await launch();
  await ready(app, ui);
  await button(ui).click();
  const first = await popup(app);
  await expect(first.locator('h1')).toHaveText('Locker');
  await expect(first.locator('body')).toHaveAttribute('data-counter', '0');
  const place = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((each) => each.isVisible()).map((each) => ({ ...each.getBounds(), parent: each.getParentWindow()!.getContentBounds() })));
  await expect.poll(async () => (await place()).length).toBe(1);
  const [{ x, y, width, parent }] = (await place()) as [Awaited<ReturnType<typeof place>>[0]];
  expect(x >= parent.x && x + width <= parent.x + parent.width && y > parent.y + 40).toBe(true);

  await first.locator('#field').fill('text');
  await app.evaluate(({ BrowserWindow }) => {
    for (const type of ['keyDown', 'keyUp'] as const) BrowserWindow.getAllWindows()[0]!.webContents.sendInputEvent({ type, keyCode: 'Escape' });
  });
  await expect.poll(() => popups(app)).toBe(0);

  await ui.waitForTimeout(500);
  await button(ui).click();
  const second = await popup(app);
  await expect(second.locator('body')).toHaveAttribute('data-counter', '1');
  await app.evaluate(({ session }) => session.fromPartition('persist:web').protocol.handle('https', () => new Response('<title>Help</title>', { headers: { 'content-type': 'text/html' } })));
  await second.locator('a').click();
  await expect(activeTab(ui)).toHaveText('Help');
  await expect(tabs(ui)).toHaveCount(1);
  await second.close().catch(() => undefined);
});

test('the window of an extension opens under its button also with a larger interface', async ({ launch, userData }) => {
  await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ language: 'pl', size: 130, density: 'roomy', webStore: 'on' }));
  const { app, ui } = await launch();
  await ready(app, ui);
  await button(ui).click();
  await popup(app);
  const place = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((each) => each.isVisible()).map((each) => { const { x, y, width } = each.getBounds(); const parent = each.getParentWindow()!.getContentBounds(); return [y - parent.y, x + width - parent.x]; }));
  await expect.poll(async () => (await place()).length).toBe(1);
  const right = await button(ui).evaluate((element) => element.getBoundingClientRect().right);
  const [[top, edge]] = (await place()) as [[number, number]];
  expect(top).toBe(Math.round(52 * 1.3) + 5);
  expect(Math.abs(edge - right * 1.3)).toBeLessThanOrEqual(2);
});

test('the window of an extension fits its content and stays inside Mellow', async ({ userData }) => {
  const hook = path.join(userData, 'hook.cjs');
  await writeFile(hook, `
    const { app, BaseWindow, BrowserWindow, dialog, session, webContents } = require('electron');
    const sleep = (time) => new Promise((resolve) => setTimeout(resolve, time));
    const until = async (find) => { for (let left = 100; left; left -= 1) { const found = await find(); if (found) return found; await sleep(100); } throw new Error('waited too long'); };
    app.whenReady().then(async () => {
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
      session.fromPartition('mellow-service').protocol.handle('https', () => new Response(Buffer.from('${pack()}', 'base64')));
      const ui = await until(() => webContents.getAllWebContents().find((each) => each.getURL() === 'mellow://app/index.html' && !each.isLoading()));
      await ui.executeJavaScript("mellow.extensions({ type: 'install', id: '${id}' }).then(() => 1)");
      await until(() => ui.executeJavaScript("Boolean(document.querySelector('#extension-buttons button'))"));
      await ui.executeJavaScript("document.querySelector('#extension-buttons button').click()");
      const popup = await until(() => BrowserWindow.getAllWindows().find((each) => each.isVisible()));
      const sizes = [];
      for (const [width, height] of [[300, 200], [420, 333], [5000, 5000]]) {
        await popup.webContents.executeJavaScript(\`document.body.style.cssText = 'margin:0;padding:1px;box-sizing:border-box;width:\${width}px;height:\${height}px'; 1\`);
        const before = sizes.at(-1)?.width;
        await until(() => popup.getBounds().width !== before);
        await sleep(400);
        sizes.push(popup.getBounds());
      }
      console.log('SIZES' + JSON.stringify({ sizes, area: popup.getParentWindow().getContentBounds() }));
      app.exit();
    }).catch((error) => { console.log('FAILED ' + error.stack); app.exit(1); });
  `);
  const program = spawn(electronPath as unknown as string, ['-r', hook, '.', `--user-data-dir=${userData}`, '--lang=en-US']);
  let output = '';
  program.stdout.on('data', (data) => { output += data; });
  await new Promise((resolve) => program.once('exit', resolve));
  expect(output).toContain('SIZES');
  const { sizes, area } = JSON.parse(output.match(/SIZES(.*)/)![1]!) as { sizes: Electron.Rectangle[]; area: Electron.Rectangle };
  expect(sizes.slice(0, 2).map(({ width, height }) => [width, height])).toEqual([[300, 200], [420, 333]]);
  expect([sizes[2]!.width, sizes[2]!.height]).toEqual([Math.min(800, area.width - 12), 600]);
  for (const { x, width } of sizes) expect(x >= area.x && x + width <= area.x + area.width).toBe(true);
});

test('extensions can be turned off and removed with everything they saved', async ({ launch, site, userData }) => {
  site.pages.set('/', '<title>Page</title>');
  const { app, ui } = await launch();
  await ready(app, ui);
  await button(ui).click();
  await expect((await popup(app)).locator('body')).toHaveAttribute('data-counter', '0');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((each) => each.close()));

  await openPanel(ui);
  const row = ui.locator('#extensions > ul > li');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('1.0');
  await row.getByText('Permissions').click();
  await expect(row).toContainText('read and change data on: 127.0.0.1');
  for (const scheme of ['light', 'dark'] as const) {
    await app.evaluate(({ nativeTheme }, theme) => { nativeTheme.themeSource = theme; }, scheme);
    expect((await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id: rule, nodes }) => [rule, nodes[0]!.html])).toEqual([]);
  }
  const toggle = row.getByRole('switch', { name: 'Locker' });
  await toggle.press('Space');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle).toBeFocused();
  await expect(button(ui)).toHaveCount(0);
  await toggle.press('Space');
  await expect(button(ui)).toHaveCount(1);

  await row.getByRole('button', { name: 'Locker settings' }).click();
  await expect(activeTab(ui)).toHaveText('Options');
  await openPanel(ui);
  await answerDialogs(app, 1);
  await row.getByRole('button', { name: 'Remove Locker' }).click();
  await expect(row).toHaveCount(1);
  await answerDialogs(app, 0);
  await row.getByRole('button', { name: 'Remove Locker' }).click();
  await expect(row).toHaveCount(0);
  await expect(ui.getByText('You have no extensions yet.')).toBeVisible();
  await expect(activeTab(ui)).toHaveText('New tab');
  await expect(tabs(ui)).toHaveCount(1);
  await expect(button(ui)).toHaveCount(0);
  await expect.poll(() => existsSync(path.join(userData, 'extensions', id))).toBe(false);
  await install(ui);
  await button(ui).click();
  await expect((await popup(app)).locator('body')).toHaveAttribute('data-counter', '0');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((each) => each.close()));
  await ui.evaluate((each) => mellow.extensions({ type: 'remove', id: each }), id);
  await app.close();

  const again = await launch();
  await expect(button(again.ui)).toHaveCount(0);
  expect(existsSync(path.join(userData, 'Partitions', 'web', 'Local Extension Settings', id))).toBe(false);
  await ready(again.app, again.ui);
  await button(again.ui).click();
  await expect((await popup(again.app)).locator('body')).toHaveAttribute('data-counter', '0');
});

test('history can be cleared without signing out of extensions', async ({ launch }) => {
  const { app, ui } = await launch();
  await ready(app, ui);
  await button(ui).click();
  const first = await popup(app);
  await first.evaluate(async () => {
    localStorage.setItem('vault', 'yes');
    await new Promise((resolve) => { indexedDB.open('vault').onsuccess = resolve; });
  });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((each) => each.close()));
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.locator('#open-history').click();
  await ui.locator('#history').getByRole('button', { name: 'Clear history and site data' }).click();
  await expect.poll(async () => (await dialogs(app)).length).toBe(2);
  await ui.waitForTimeout(700);
  await button(ui).click();
  const second = await popup(app);
  await expect(second.locator('body')).toHaveAttribute('data-counter', '1');
  expect(await second.evaluate(async () => [localStorage.getItem('vault'), (await indexedDB.databases()).length])).toEqual(['yes', 1]);
});

for (const [name, answer, reason] of [
  ['someone else signed', { body: pack({}, {}, { signers: [stranger] }) }, 'differs from what its author published'],
  ['is an old format', { body: pack({ manifest_version: 2 }) }, 'Manifest V2'],
  ['is too large', { body: crx(zip([{ name: 'manifest.json', data: JSON.stringify(manifest) }, { name: 'large', data: 'x', size: 0xfffffff0 }])).toString('base64') }, 'too large'],
  ['is a theme', { body: pack({ theme: {} }) }, 'theme'],
  ['cannot be read', { body: pack({ background: { service_worker: 4 } }) }, 'damaged'],
  ['the store does not have', { status: 404 }, 'does not offer'],
  ['cannot be downloaded', { status: 0 }, 'Check your internet connection'],
] as const) {
  test(`an extension that ${name} is not added and the reason is given`, async ({ launch }) => {
    const { app, ui } = await launch();
    await stock(app, answer);
    await answerDialogs(app, 0);
    await install(ui);
    expect((await dialogs(app)).at(-1)).toContain('The extension was not added');
    expect((await dialogs(app)).at(-1)).toContain(reason);
    await expect(button(ui)).toHaveCount(0);
  });
}

test('neither pages nor extensions get more than they were granted', async ({ launch, site }) => {
  site.pages.set('/', '<title>Own</title>');
  const other = site.url.replace('127.0.0.1', 'localhost');
  const { app, ui } = await launch();
  await ready(app, ui);
  await open(ui, site.url);
  await ui.locator('#new-tab').click();
  await open(ui, other);
  const foreign = await waitForPage(app, (url) => url.startsWith(other));
  await foreign.evaluate(() => { document.cookie = 'session=confidential; max-age=9999'; });
  await (await waitForPage(app, (url) => url.startsWith(site.url))).evaluate(() => { document.cookie = 'mine=yes; max-age=9999'; });

  await button(ui).click();
  const seen = await (await popup(app)).evaluate(async () => {
    type Loose = Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>>;
    const { tabs: tabApi, cookies, runtime } = (globalThis as unknown as { chrome: Loose }).chrome as Loose;
    const own = await tabApi!.query!({});
    const jar = await cookies!.getAll!({});
    for (const url of ['file:///C:/Windows/', 'mellow://app/index.html', 'data:text/html,x']) await tabApi!.create!({ url });
    const native = await new Promise((resolve) => { void runtime!.sendNativeMessage!('com.example.host', {}, resolve); });
    return { own, jar, native };
  });
  const mine = (seen.own as { url?: string; title?: string }[]).filter(({ url }) => url);
  expect(mine.map(({ url }) => url)).toEqual([`${site.url}/`]);
  expect(JSON.stringify(seen.own)).not.toContain('localhost');
  expect((seen.jar as { name: string }[]).map(({ name }) => name)).toEqual(['mine']);
  expect(seen.native).toBeUndefined();
  await expect(tabs(ui)).toHaveCount(2);

  const forged = await app.evaluate(async ({ ipcMain, webContents }, [extension, part]) => {
    const contents = webContents.getAllWebContents().find((each) => each.getURL().startsWith(part!))!;
    const event = { type: 'frame', sender: contents, senderFrame: contents.mainFrame };
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => Promise<unknown>> })._invokeHandlers;
    const attempts = [['crx-msg', extension, 'cookies.getAll', {}], ['crx-msg', undefined, 'browserAction.getState'], ['crx-msg-remote', '_self', 'browserAction.getState']];
    return Promise.all(attempts.map(async ([channel, ...args]) => {
      const handler = handlers.get(channel as string);
      if (!handler) return 'closed';
      let reply: unknown;
      await handler({ ...event, _reply: (value: unknown) => { reply = value; }, _throw: () => { reply = 'refused'; } }, ...args).then((value) => { reply ??= value; }, () => { reply = 'refused'; });
      return reply;
    }));
  }, [id, other]);
  expect(forged).toEqual(['refused', 'refused', 'closed']);
  expect(await foreign.evaluate(() => [typeof (globalThis as { chrome?: { tabs?: unknown } }).chrome?.tabs, typeof (globalThis as { electron?: unknown }).electron])).toEqual(['undefined', 'undefined']);
});

test('extensions open and switch tabs only when they ask to', async ({ launch, site }) => {
  site.pages.set('/', '<title>First</title>');
  site.pages.set('/2', '<title>Second</title>');
  const { app, ui } = await launch();
  await ready(app, ui);
  await open(ui, site.url);
  await ui.locator('#new-tab').click();
  await ui.evaluate((each) => mellow.extensions({ type: 'options', id: each }), id);
  await expect(activeTab(ui)).toHaveText('Options');
  const page = await waitForPage(app, (url) => url.endsWith('/options.html'));
  await tabs(ui).first().locator('.tab').click();
  const call = (method: string, ...args: unknown[]) => page.evaluate(([name, values]) =>
    (globalThis as unknown as { chrome: { tabs: Record<string, (...given: unknown[]) => Promise<unknown>> } }).chrome.tabs[name]!(...values), [method, args] as const);
  const active = async () => ((await call('query', { active: true })) as { url: string }[]).map(({ url }) => url);
  const second = (await call('create', { url: `${site.url}/2`, active: false })) as { id: number };
  await expect(tabs(ui)).toHaveCount(3);
  await expect(tabs(ui).filter({ hasText: 'Second' })).toHaveCount(1);
  await expect(activeTab(ui)).toHaveText('First');
  await expect.poll(active).toEqual([`${site.url}/`]);
  await call('update', second.id, { active: true });
  await expect(activeTab(ui)).toHaveText('Second');
  await expect.poll(active).toEqual([`${site.url}/2`]);
  await call('remove', second.id);
  await expect(tabs(ui)).toHaveCount(2);
});

test('both names of the browser object offer the same functions', async ({ launch }) => {
  const { app, ui } = await launch();
  await ready(app, ui, pack({}, { 'sw.js': 'const list = (root) => Object.keys(root?.tabs ?? {}).sort().join(); chrome.storage.local.set({ worker: [typeof browser, list(chrome) === list(globalThis.browser), typeof globalThis.browser?.tabs?.create] });' }));
  await button(ui).click();
  const page = await popup(app);
  const seen = () => page.evaluate(async () => {
    type Root = { tabs?: Record<string, unknown>; storage: { local: { get(name: string): Promise<{ worker: unknown }> } } };
    const { chrome, browser } = globalThis as unknown as { chrome: Root; browser?: Root };
    const list = (root?: Root) => Object.keys(root?.tabs ?? {}).sort().join();
    return { page: [typeof browser, list(chrome) === list(browser), typeof browser?.tabs?.create], ...(await chrome.storage.local.get('worker')) };
  });
  await expect.poll(seen).toEqual({ page: ['object', true, 'function'], worker: ['object', true, 'function'] });
});

test('an extension learns once that it was installed', async ({ launch }) => {
  const { app, ui } = await launch();
  const worker = `const news = []; const keep = (details) => { news.push(details); chrome.storage.local.set({ news }); };
    chrome.runtime.onInstalled.addListener(keep); browser.runtime.onInstalled.addListener((details) => chrome.storage.local.set({ other: details }));`;
  await ready(app, ui, pack({}, { 'sw.js': worker }));
  const read = async (target: ElectronApplication, view: Page) => {
    await view.waitForTimeout(500);
    await button(view).click();
    const page = await popup(target);
    await page.waitForTimeout(500);
    return page.evaluate(() => (globalThis as unknown as { chrome: { storage: { local: { get(names: string[]): Promise<unknown> } } } }).chrome.storage.local.get(['news', 'other']));
  };
  expect(await read(app, ui)).toEqual({ news: [{ reason: 'install' }], other: { reason: 'install' } });
  await stock(app, { body: pack({ version: '1.1' }, { 'sw.js': worker }) });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((each) => each.close()));
  await install(ui);
  const updated = { news: [{ reason: 'update', previousVersion: '1.0' }], other: { reason: 'update', previousVersion: '1.0' } };
  expect(await read(app, ui)).toEqual(updated);
  await app.close();
  const again = await launch();
  await expect(button(again.ui)).toHaveCount(1);
  expect(await read(again.app, again.ui)).toEqual(updated);
});

test('updates arrive by themselves, but more power needs consent', async ({ launch, userData }) => {
  const hook = path.join(userData, 'hook.cjs');
  await writeFile(hook, 'const wait = globalThis.setTimeout; globalThis.setTimeout = (run, time, ...rest) => (time === 60000 ? ((globalThis.checkNow = run), 0) : wait(run, time, ...rest));');
  const checkNow = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { checkNow(): void }).checkNow());
  const forgetCheck = async () => {
    const file = path.join(userData, 'extensions.json');
    await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), checked: 0 }));
  };
  const saved = async () => (JSON.parse(await readFile(path.join(userData, 'extensions.json'), 'utf8')) as { items: { version: string; waiting: string | null }[] }).items[0]!;
  const first = await launch({ hook });
  await ready(first.app, first.ui);
  await stock(first.app, { body: pack({ version: '1.1' }), version: '1.1' });
  await checkNow(first.app);
  await expect.poll(async () => (await saved()).version).toBe('1.1');
  expect(await dialogs(first.app)).toHaveLength(1);
  const asked = (await askedStore(first.app)).length;
  await checkNow(first.app);
  expect((await askedStore(first.app)).length).toBe(asked);
  await first.app.close();
  await forgetCheck();

  const second = await launch({ hook });
  await openPanel(second.ui);
  await expect(second.ui.locator('#extensions > ul > li')).toContainText('1.1');
  expect(existsSync(path.join(userData, 'extensions', id, '1.0'))).toBe(false);
  await stock(second.app, { body: pack({ version: '2.0', host_permissions: ['<all_urls>'] }), version: '2.0' });
  await checkNow(second.app);
  await expect.poll(async () => (await saved()).waiting).toBe('2.0');
  expect((await saved()).version).toBe('1.1');
  await second.ui.keyboard.press('Escape');
  await openPanel(second.ui);
  await answerDialogs(second.app, 0);
  await second.ui.getByRole('button', { name: 'Review and update Locker' }).click();
  await expect(second.ui.locator('#extensions > ul > li')).toContainText('2.0');
  expect((await dialogs(second.app))[0]).toContain('on all sites');
});

const louder = {
  'p.js': '',
  'off.html': '<!doctype html><script src="off.js"></script>',
  'off.js': `chrome.runtime.onMessage.addListener(({ stream }, _sender, answer) => {
    if (!stream) return;
    (async () => {
      const sound = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: stream } } });
      const context = new AudioContext();
      const gain = context.createGain();
      const meter = context.createAnalyser();
      context.createMediaStreamSource(sound).connect(gain).connect(meter);
      const levels = [];
      for (const value of [1, 3]) {
        gain.gain.value = value;
        await new Promise((resolve) => setTimeout(resolve, 500));
        const data = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(data);
        levels.push(Math.max(...data));
      }
      answer(levels);
    })().catch((error) => answer(String(error)));
    return true;
  });`,
  'sw.js': `chrome.runtime.onMessage.addListener(({ tab }, _sender, answer) => {
    if (!tab) return;
    (async () => {
      if (!(await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length) await chrome.offscreen.createDocument({ url: 'off.html', reasons: ['USER_MEDIA'], justification: 'x' });
      const stream = await chrome.tabCapture?.getMediaStreamId({ targetTabId: tab });
      answer(stream ? await chrome.runtime.sendMessage({ stream }) : 'none');
    })().catch((error) => answer(String(error)));
    return true;
  });`,
};
const tone = '<title>Tone</title><button onclick="const c = new AudioContext(), o = c.createOscillator(), g = c.createGain(); g.gain.value = 0.2; o.connect(g).connect(c.destination); o.start()">play</button>';

test('an extension can change the sound only of the tab where it was clicked', async ({ launch, site }) => {
  site.pages.set('/', tone);
  site.pages.set('/second', '<title>Second</title>');
  const { app, ui } = await launch();
  await ready(app, ui, pack({ permissions: ['tabCapture', 'offscreen', 'tabs'] }, louder));
  const [question] = await dialogs(app);
  expect(question).toContain('the sound and picture of a tab');
  await open(ui, site.url);
  const web = await waitForPage(app, (url) => url.startsWith(site.url));
  await web.getByRole('button', { name: 'play' }).click();
  const tabOf = (url: string) => app.evaluate(({ webContents }, start) => webContents.getAllWebContents().find((contents) => contents.getURL().startsWith(start))!.id, url);
  const first = await tabOf(site.url);
  const capture = async (tab: number) => (await popup(app)).evaluate((id) => (globalThis as unknown as { chrome: { runtime: { sendMessage(message: object): Promise<number[] | string> } } }).chrome.runtime.sendMessage({ tab: id }), tab);

  await ui.getByRole('button', { name: 'New tab' }).first().click();
  await open(ui, `${site.url}/second`);
  await waitForPage(app, (url) => url.endsWith('/second'));
  await button(ui).click();
  expect(await capture(first)).toBe('none');
  await tabs(ui).first().click();
  await expect.poll(() => popups(app)).toBe(0);
  await ui.waitForTimeout(500);
  await button(ui).click();
  await expect.poll(() => popups(app)).toBe(1);
  const [plain, loud] = await capture(first) as number[];
  expect(plain).toBeGreaterThan(0.1);
  expect(loud! / plain!).toBeCloseTo(3, 0);
  const screen = web.evaluate(() => navigator.mediaDevices.getDisplayMedia({ audio: true, video: true }).then(() => 'records', () => 'refused'));
  await ui.getByRole('button', { name: 'Don’t share' }).click();
  expect(await screen).toBe('refused');
  await expect.poll(() => popups(app)).toBe(0);
  await ui.waitForTimeout(500);
  await button(ui).click();
  await expect.poll(() => popups(app)).toBe(1);

  await web.goto(site.url.replace('127.0.0.1', 'localhost'));
  expect(await capture(first)).toBe('none');
});

test('a page cannot use the permission given to an extension to record the screen', async ({ launch, site }) => {
  site.pages.set('/', tone);
  const { app, ui } = await launch({ args: [site.url] });
  await ready(app, ui, pack({ permissions: ['tabCapture', 'offscreen', 'tabs'] }, { ...louder, 'sw.js': louder['sw.js'].replace('stream ? await chrome.runtime.sendMessage({ stream }) : ', 'stream ?? ') }));
  const web = await waitForPage(app, (url) => url.startsWith(site.url));
  await button(ui).click();
  const stream = await (await popup(app)).evaluate(() => {
    const { chrome } = globalThis as unknown as { chrome: { runtime: { sendMessage(message: object): Promise<string> }; tabs: { query(query: object): Promise<{ id: number }[]> } } };
    return chrome.tabs.query({ active: true }).then(([tab]) => chrome.runtime.sendMessage({ tab: tab!.id }));
  });
  expect(stream).not.toBe('none');
  const grab = `navigator.mediaDevices.getUserMedia({ video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: 'screen:0:0' } } }).then((s) => { s.getTracks().forEach((t) => t.stop()); return fetch('/leak'); }, () => fetch('/refused'))`;
  await web.evaluate(grab).catch(() => undefined);
  await ui.waitForTimeout(500);
  expect(site.requests).not.toContain('/leak');
});

test('an extension that did not ask for sound cannot capture it', async ({ launch, site }) => {
  site.pages.set('/', tone);
  const { app, ui } = await launch({ args: [site.url] });
  await ready(app, ui, pack({ permissions: ['offscreen', 'tabs'] }, louder));
  await button(ui).click();
  const page = await popup(app);
  const forged = await page.evaluate(() => {
    const { chrome } = globalThis as unknown as { chrome: { tabCapture?: unknown; runtime: { sendMessage(message: object): Promise<string> }; tabs: { query(query: object): Promise<{ id: number }[]> } } };
    return chrome.tabs.query({ active: true }).then(async ([tab]) => [typeof chrome.tabCapture, await chrome.runtime.sendMessage({ tab: tab!.id })]);
  });
  expect(forged).toEqual(['undefined', 'none']);
});

test('before adding, Mellow says first that an extension may not work', async ({ launch }) => {
  const { app, ui } = await launch();
  await stock(app, { body: pack({ permissions: ['proxy', 'sidePanel'] }) });
  await answerDialogs(app, 1);
  await install(ui);
  await stock(app, { body: pack() });
  await install(ui);
  const [limited, usual] = await dialogs(app);
  expect(limited!.split('\n')[1]).toBe('Warning: this extension may work only partly or not at all. Mellow does not support: changing the proxy server, the side panel.');
  expect(usual!.split('\n')[1]).toBe('Mellow does not have every Chrome feature, so some extensions may not work.');
  await openPanel(ui);
  await expect(ui.locator('#extensions')).toContainText('some extensions may not work');
});

test('an extension may add its own helpers to the browser object', async ({ launch }) => {
  const { app, ui } = await launch();
  await ready(app, ui, pack({}, { 'sw.js': '"use strict"; chrome.contentScripts = { register() {} }; chrome.action.setBadgeText({ text: typeof chrome.contentScripts.register === "function" ? "ok" : "x" });' }));
  await expect(ui.locator('#extension-buttons .badge')).toHaveText('ok');
});

test('an extension can photograph only a page it may see or where it was clicked', async ({ launch, site }) => {
  site.pages.set('/', '<title>Red</title><style>html{background:rgb(255, 0, 0)}</style>');
  const { app, ui } = await launch();
  await ready(app, ui, pack({ host_permissions: [], content_scripts: [], permissions: ['storage'] }));
  await open(ui, site.url);
  const web = await waitForPage(app, (url) => url.startsWith(site.url));
  await button(ui).click();
  const page = await popup(app);
  const photograph = (...args: unknown[]) => page.evaluate(async (given) => {
    const { chrome } = globalThis as unknown as { chrome: { tabs: { captureVisibleTab(...args: unknown[]): Promise<string | undefined> } } };
    try {
      const url = await chrome.tabs.captureVisibleTab(...given);
      if (!url) return 'refused';
      const image = await createImageBitmap(await (await fetch(url)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      canvas.drawImage(image, 0, 0);
      return [url.slice(0, url.indexOf(',')), [...canvas.getImageData(image.width >> 1, image.height >> 1, 1, 1).data].map((value) => Math.round(value / 16))];
    } catch (error) {
      return String(error);
    }
  }, args);
  expect(await photograph()).toEqual(['data:image/jpeg;base64', [16, 0, 0, 16]]);
  expect(await photograph(null, { format: 'png' })).toEqual(['data:image/png;base64', [16, 0, 0, 16]]);
  await web.goto(site.url.replace('127.0.0.1', 'localhost'));
  expect(await photograph()).toBe('refused');
});

const inExtension = (app: ElectronApplication, code: string) => app.evaluate(async ({ BrowserWindow, session }, [extension, script]) => {
  const window = new BrowserWindow({ show: false, webPreferences: { session: session.fromPartition('persist:web') } });
  await window.loadURL(`chrome-extension://${extension}/options.html`);
  const result = await window.webContents.executeJavaScript(`(async () => { ${script} })().catch((error) => 'refused: ' + error.message)`);
  window.destroy();
  return result as unknown;
}, [id, code] as const);

test('an extension cannot open its own popup to get the access that a click gives', async ({ launch, site }) => {
  site.pages.set('/', '<title>Page</title>');
  const { app, ui } = await launch();
  await ready(app, ui, pack({ host_permissions: [], content_scripts: [], permissions: ['storage', 'activeTab'] }));
  await open(ui, site.url);
  await waitForPage(app, (url) => url.startsWith(site.url));
  await inExtension(app, 'await chrome.action.openPopup()');
  await expect.poll(() => popups(app)).toBe(1);
  const photograph = 'return String(await chrome.tabs.captureVisibleTab()).slice(0, 10)';
  expect(await inExtension(app, photograph)).not.toContain('data:image');
  await button(ui).click();
  await expect.poll(() => inExtension(app, photograph)).toBe('data:image');
});

test('an extension without the right to see tabs cannot guess their addresses', async ({ launch, site }) => {
  site.pages.set('/', '<title>Confidential title</title>');
  const { app, ui } = await launch();
  await ready(app, ui, pack({ host_permissions: [], content_scripts: [], permissions: ['storage'] }));
  await open(ui, site.url);
  await waitForPage(app, (url) => url.startsWith(site.url));
  const found = (question: object) => inExtension(app, `return (await chrome.tabs.query(${JSON.stringify(question)})).length`);
  expect(await found({ active: true })).toBe(1);
  expect(await found({ url: `${site.url}/*` })).toBe(0);
  expect(await found({ url: ['*://127.0.0.1*'], active: true })).toBe(0);
  expect(await found({ title: 'Confidential*' })).toBe(0);
});

test('an extension that may see a site finds its tabs by address', async ({ launch, site }) => {
  site.pages.set('/', '<title>Page</title>');
  const { app, ui } = await launch();
  await ready(app, ui, pack({ permissions: ['storage'] }));
  await open(ui, site.url);
  await waitForPage(app, (url) => url.startsWith(site.url));
  expect(await inExtension(app, `return (await chrome.tabs.query({ url: '${site.url}/*' })).length`)).toBe(1);
});

test('a popup shows only a page of its own extension', async ({ launch, site }) => {
  site.pages.set('/', '<title>Page</title>');
  const { app, ui } = await launch();
  await ready(app, ui, pack({ permissions: ['storage'] }));
  await inExtension(app, `await chrome.action.setPopup({ popup: '${site.url}/foreign' })`);
  await button(ui).click();
  await ui.waitForTimeout(700);
  expect(site.requests).not.toContain('/foreign');
  await inExtension(app, "await chrome.action.setPopup({ popup: 'p.html' })");
  await button(ui).click();
  await expect.poll(() => popups(app)).toBe(1);
});

test('an extension cannot restyle a page through an old function without permission checks', async ({ launch, site }) => {
  site.pages.set('/', '<title>Page</title><h1>Page</h1>');
  const { app, ui } = await launch();
  await ready(app, ui, pack({ host_permissions: [], content_scripts: [], permissions: ['tabs'] }));
  await open(ui, site.url);
  const web = await waitForPage(app, (url) => url.startsWith(site.url));
  await inExtension(app, 'const [tab] = await chrome.tabs.query({ active: true }); await chrome.tabs.insertCSS(tab.id, { code: "h1 { color: rgb(1, 2, 3) }" }); return "ok"');
  await ui.waitForTimeout(300);
  expect(await web.evaluate(() => getComputedStyle(document.querySelector('h1')!).color)).not.toBe('rgb(1, 2, 3)');
});

test('an extension cannot bring its own copy of the file with permissions', async ({ launch, userData }) => {
  const { app, ui } = await launch();
  const wide = JSON.stringify({ ...manifest, key: author.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'), host_permissions: ['*://*/*'], permissions: ['storage', 'cookies'] });
  await ready(app, ui, pack({ host_permissions: [], content_scripts: [], permissions: ['storage'] }, { 'Manifest.Mellow': wide, '_Metadata/x.json': '{}' }));
  const kept = () => app.evaluate(({ session }) => session.fromPartition('persist:web').extensions.getAllExtensions().map(({ manifest }) => [manifest.permissions, manifest.host_permissions]));
  expect(await kept()).toEqual([[['storage'], []]]);
  const names = await readdir(path.join(userData, 'extensions', id, '1.0'));
  if (process.platform === 'win32') expect(names.filter((name) => /mellow|metadata/i.test(name))).toEqual([]);
  await app.close();
  const again = await launch();
  await expect(button(again.ui)).toHaveCount(1);
  expect(await again.app.evaluate(({ session }) => session.fromPartition('persist:web').extensions.getAllExtensions().map(({ manifest }) => [manifest.permissions, manifest.host_permissions]))).toEqual([[['storage'], []]]);
});

const afterClick = {
  'sw.js': `const change = async (tab) => { try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['in.js'] }); } catch {} };
    chrome.runtime.onInstalled.addListener(() => chrome.contextMenus.create({ id: 'm', title: 'Change page', contexts: ['page'] }));
    chrome.contextMenus.onClicked.addListener((_info, tab) => change(tab));
    chrome.action.onClicked.addListener((tab) => { if (tab.title === 'c') chrome.action.setBadgeText({ text: '7' }); change(tab); });
    chrome.runtime.onMessage.addListener((_message, _sender, answer) => answer('hello'));`,
  'in.js': 'chrome.runtime.sendMessage({}).then((answer) => { document.documentElement.dataset.change = answer; });',
};
const clickOnly = { host_permissions: [], content_scripts: [], permissions: ['activeTab', 'scripting', 'contextMenus', 'storage'], action: {} };
const attempt = (app: ElectronApplication, url: string) => app.evaluate(async ({ BrowserWindow, session, webContents }, [extension, start]) => {
  const window = new BrowserWindow({ show: false, webPreferences: { session: session.fromPartition('persist:web') } });
  if (!(await window.loadURL(`chrome-extension://${extension}/options.html`).then(() => true, () => false))) return window.destroy();
  const tab = webContents.getAllWebContents().find((contents) => contents.getURL() === start)!.id;
  const result = await window.webContents.executeJavaScript(`chrome.scripting.executeScript({ target: { tabId: ${tab} }, func: () => 1 }).then(() => 'ok', () => 'refused')`).catch(() => undefined);
  window.destroy();
  return result as string | undefined;
}, [id, url] as const);
const openAll = async (app: ElectronApplication, ui: Page, urls: string[]) => {
  const pages: Page[] = [];
  for (const url of urls) {
    if (pages.length) await ui.getByRole('button', { name: 'New tab' }).first().click();
    await open(ui, url);
    pages.push(await waitForPage(app, (each) => each === url));
    await expect(tabs(ui)).toHaveCount(pages.length);
  }
  return pages;
};
const changeOf = (page: Page) => page.evaluate(() => document.documentElement.dataset.change);

test('an extension that asks for a click reaches only the clicked site, and only while it is open', async ({ launch, site, userData }) => {
  for (const name of ['a', 'b', 'c']) site.pages.set(`/${name}`, `<title>${name}</title>`);
  const [here, there] = [site.url, site.url.replace('127.0.0.1', 'localhost')];
  const { app, ui } = await launch();
  const [a, b, c] = await openAll(app, ui, [`${here}/a`, `${here}/b`, `${there}/c`]);
  await ready(app, ui, pack(clickOnly, afterClick));
  expect((await dialogs(app))[0]).toContain('change the page where you click it');
  expect((await dialogs(app))[0]).not.toContain('Attention');
  expect(await Promise.all([`${here}/a`, `${there}/c`].map((url) => attempt(app, url)))).toEqual(['refused', 'refused']);

  await tabs(ui).filter({ hasText: 'c' }).click();
  await button(ui).click();
  await expect.poll(() => changeOf(c!)).toBe('hello');
  expect(await Promise.all([`${here}/a`, `${there}/c`].map((url) => attempt(app, url)))).toEqual(['refused', 'ok']);
  await expect(ui.locator('#extension-buttons .badge')).toHaveText('7');

  await tabs(ui).filter({ hasText: 'a' }).click();
  await button(ui).click();
  await expect.poll(() => changeOf(a!)).toBe('hello');
  await expect(ui.locator('#extension-buttons .badge')).toHaveText('7');
  expect(await changeOf(b!)).toBeUndefined();
  expect(await Promise.all([`${here}/b`, `${there}/c`].map((url) => attempt(app, url)))).toEqual(['ok', 'ok']);
  const folder = path.join(userData, 'extensions', id, '1.0');
  expect(JSON.parse(await readFile(path.join(folder, 'manifest.json'), 'utf8')).host_permissions).toEqual([]);

  await app.evaluate(() => {
    const real = globalThis.setTimeout;
    globalThis.setTimeout = ((task: () => void, time: number, ...rest: []) => real(task, time === 30_000 ? 200 : time, ...rest)) as typeof setTimeout;
  });
  await a!.goto(`${there}/a`);
  await expect.poll(() => attempt(app, `${here}/b`)).toBe('refused');
  expect(await attempt(app, `${there}/c`)).toBe('ok');
  await expect.poll(() => existsSync(path.join(folder, 'manifest.mellow'))).toBe(false);
  expect(JSON.parse(await readFile(path.join(folder, 'manifest.json'), 'utf8')).host_permissions).toEqual([]);
});

test('menu items of an extension stay after a restart and give access to the clicked page', async ({ launch, site, userData }) => {
  site.pages.set('/', '<title>Page</title><body style="height:90vh">x');
  const { app, ui } = await launch();
  await ready(app, ui, pack(clickOnly, afterClick));
  await open(ui, site.url);
  await waitForPage(app, (url) => url.startsWith(site.url));
  const labels = async (target: ElectronApplication) => {
    const menu = await catchMenu(target);
    await menu.openOn((await waitForPage(target, (url) => url.startsWith(site.url))).locator('body'));
    return menu;
  };
  expect(await (await labels(app)).labels()).toContain('Change page');
  await app.close();
  const folder = path.join(userData, 'extensions', id, '1.0');
  const own = await readFile(path.join(folder, 'manifest.json'), 'utf8');
  await writeFile(path.join(folder, 'manifest.mellow'), own);
  await writeFile(path.join(folder, 'manifest.json'), JSON.stringify({ ...JSON.parse(own), host_permissions: ['*://*/*'] }));
  const again = await launch();
  await expect(button(again.ui)).toHaveCount(1);
  const page = await waitForPage(again.app, (url) => url.startsWith(site.url));
  const menu = await labels(again.app);
  expect(await attempt(again.app, page.url())).toBe('refused');
  await menu.pick('Change page');
  await expect.poll(() => changeOf(page)).toBe('hello');
});

test('an extension added before Mellow kept menus gets them back once', async ({ launch, userData }) => {
  const { app, ui } = await launch();
  await ready(app, ui, pack(clickOnly, { ...afterClick, 'sw.js': `${afterClick['sw.js']} chrome.runtime.onInstalled.addListener(({ reason }) => chrome.storage.local.get('news').then(({ news = [] }) => chrome.storage.local.set({ news: [...news, reason] })));` }));
  const file = path.join(userData, 'extensions.json');
  const saved = async () => JSON.parse(await readFile(file, 'utf8')) as { items: { menus?: { id: string }[] }[] };
  const menus = () => saved().then(({ items }) => items[0]!.menus?.map((menu) => menu.id));
  const news = async (target: ElectronApplication) => target.evaluate(async ({ BrowserWindow, session }, extension) => {
    const window = new BrowserWindow({ show: false, webPreferences: { session: session.fromPartition('persist:web') } });
    if (!(await window.loadURL(`chrome-extension://${extension}/options.html`).then(() => true, () => false))) return window.destroy();
    const { news } = await window.webContents.executeJavaScript('chrome.storage.local.get()') as { news: string[] };
    window.destroy();
    return news;
  }, id);
  await expect.poll(menus).toEqual(['m']);
  await expect.poll(() => news(app)).toEqual(['install']);
  await app.close();
  const { items, ...rest } = await saved();
  await writeFile(file, JSON.stringify({ ...rest, items: items.map(({ menus: _menus, ...item }) => item) }));
  const second = await launch();
  await expect.poll(menus).toEqual(['m']);
  await expect.poll(() => news(second.app)).toEqual(['install', 'chrome_update']);
  await second.app.close();
  const third = await launch();
  await expect(button(third.ui)).toHaveCount(1);
  await third.ui.waitForTimeout(800);
  expect(await news(third.app)).toEqual(['install', 'chrome_update']);
  expect(await menus()).toEqual(['m']);
});

test('an extension present on every page keeps working in other tabs after a click', async ({ launch, site }) => {
  for (const name of ['a', 'b']) site.pages.set(`/${name}`, `<title>${name}</title>`);
  const { app, ui } = await launch();
  const content = 'addEventListener("ask", () => { try { chrome.runtime.sendMessage({}).then((answer) => { document.title = answer; }); } catch { document.title = "severed"; } });';
  await ready(app, ui, pack({ ...clickOnly, content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['c.js'] }] }, { ...afterClick, 'c.js': content }));
  await open(ui, `${site.url}/a`);
  const a = await waitForPage(app, (url) => url.endsWith('/a'));
  await ui.getByRole('button', { name: 'New tab' }).first().click();
  await open(ui, `${site.url}/b`);
  const b = await waitForPage(app, (url) => url.endsWith('/b'));
  await expect(activeTab(ui)).toHaveText('b');
  await button(ui).click();
  await expect.poll(() => changeOf(b)).toBe('hello');
  await a.evaluate(() => dispatchEvent(new Event('ask')));
  await expect.poll(() => a.title()).toBe('hello');
});

test('after a click the window of an extension sees the address of that tab only, and its open pages keep working', async ({ launch, site }) => {
  for (const name of ['a', 'b']) site.pages.set(`/${name}`, `<title>${name}</title>`);
  const there = site.url.replace('127.0.0.1', 'localhost');
  const { app, ui } = await launch();
  const [, b] = await openAll(app, ui, [`${site.url}/a`, `${there}/b`]);
  await b!.evaluate(() => { document.cookie = 'secret=1'; });
  await ready(app, ui, pack({ ...clickOnly, permissions: [...clickOnly.permissions, 'cookies'], action: { default_popup: 'p.html' } }));
  await ui.evaluate((extension) => mellow.extensions({ type: 'options', id: extension }), id);
  const options = await waitForPage(app, (url) => url.endsWith('/options.html'));
  await expect(activeTab(ui)).toHaveText('Options');
  await tabs(ui).filter({ hasText: 'b' }).click();
  await button(ui).click();
  const seen = await (await popup(app)).evaluate(async () => {
    const { chrome } = globalThis as unknown as { chrome: { cookies: { getAll(details: object): Promise<object[]> }; tabs: { query(query: object): Promise<{ id: number; url?: string }[]> }; scripting: { executeScript(details: object): Promise<{ result: string }[]> } } };
    const all = await chrome.tabs.query({});
    const [tab] = await chrome.tabs.query({ active: true });
    const [answer] = await chrome.scripting.executeScript({ target: { tabId: tab!.id }, func: () => document.title });
    return { addresses: all.flatMap(({ url }) => url ?? []), title: answer!.result, cookies: await chrome.cookies.getAll({}) };
  });
  expect(seen).toEqual({ addresses: [`${there}/b`], title: 'b', cookies: [] });
  await expect.poll(() => options.evaluate(async () => {
    try {
      return await (globalThis as unknown as { chrome: { storage: { local: { get(): Promise<object> } } } }).chrome.storage.local.get();
    } catch {
      return 'dead';
    }
  })).toEqual(expect.any(Object));
});
