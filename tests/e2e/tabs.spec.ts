import type { RequestListener } from 'node:http';
import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { activeTab, address, open, openssl, pressInPage, tabs, test, waitForPage } from './app.ts';

const titles = (ui: Page) => tabs(ui).locator('.tab').allInnerTexts();
const pageCount = (app: ElectronApplication) => app.evaluate(({ webContents }) => webContents.getAllWebContents().length - 1);
const page = (title: string, body = '') => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${body}`;

async function openTabs(ui: Page, site: { url: string }, names: string[]): Promise<void> {
  for (const [index, name] of names.entries()) {
    if (index > 0) await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
    await open(ui, `${site.url}/${name}`);
    await expect(activeTab(ui)).toHaveText(name);
  }
}

test('starts with one empty tab and the cursor in the address bar', async ({ launch }) => {
  const { app, ui } = await launch();
  await expect(tabs(ui)).toHaveCount(1);
  await expect(activeTab(ui)).toHaveText('New tab');
  await expect(address(ui)).toBeFocused();
  await expect(ui.locator('#start')).toBeVisible();
  for (const name of ['Back', 'Forward', 'Reload']) await expect(ui.getByRole('button', { name })).toBeDisabled();
  expect(await pageCount(app)).toBe(0);
});

test('typing an address opens the page and moves focus to it', async ({ launch, site }) => {
  site.pages.set('/a', page('First'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('First');
  await expect(address(ui)).toHaveValue(`${site.url}/a`);
  await expect(ui.locator('#start')).toBeHidden();
  const opened = await waitForPage(app, (url) => url.endsWith('/a'));
  await expect.poll(() => opened.evaluate(() => document.hasFocus())).toBe(true);
  expect(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.getTitle())).toBe('First - Mellow');
});

test('other text goes to DuckDuckGo', async ({ launch }) => {
  const { app, ui } = await launch();
  const asked: string[] = [];
  await app.context().route('https://duckduckgo.com/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: page('Results') });
  });
  await open(ui, 'weather & café?');
  await expect(activeTab(ui)).toHaveText('Results');
  expect(asked[0]).toBe(`https://duckduckgo.com/?q=${encodeURIComponent('weather & café?')}`);
  await expect(address(ui)).toHaveValue('duckduckgo.com/?q=weather%20%26%20caf%C3%A9%3F');
});

for (const text of ['javascript:document.title=1', 'file:///C:/Windows/win.ini', 'data:text/html,hey', 'mellow://app/index.html', 'chrome://gpu']) {
  test(`the address bar refuses ${text}`, async ({ launch, site }) => {
    site.pages.set('/a', page('Page'));
    const { app, ui } = await launch();
    await open(ui, `${site.url}/a`);
    await expect(activeTab(ui)).toHaveText('Page');
    await open(ui, text);
    expect(await address(ui).evaluate((input: HTMLInputElement) => input.validationMessage)).toBe('Mellow does not open addresses like this.');
    await ui.evaluate((value) => mellow.send({ type: 'navigate', text: value }), text);
    await ui.waitForTimeout(200);
    await expect(activeTab(ui)).toHaveText('Page');
    expect(await app.evaluate(({ webContents }) => webContents.getAllWebContents().map((c) => c.getURL()).filter((url) => !url.startsWith('mellow:')))).toEqual([`${site.url}/a`]);
    await address(ui).press('Escape');
    await expect(address(ui)).toHaveValue(`${site.url}/a`);
  });
}

test('tabs open, switch and close with the mouse', async ({ launch, site }) => {
  for (const name of ['A', 'B', 'C']) site.pages.set(`/${name}`, page(name));
  const { app, ui } = await launch();
  await openTabs(ui, site, ['A', 'B', 'C']);
  expect(await titles(ui)).toEqual(['A', 'B', 'C']);
  await ui.getByRole('button', { name: 'A', exact: true }).click();
  await expect(activeTab(ui)).toHaveText('A');
  await expect(address(ui)).toHaveValue(`${site.url}/A`);
  const visible = () => app.evaluate(({ BaseWindow }) => (BaseWindow.getAllWindows()[0]!.contentView.children as Electron.WebContentsView[]).filter((view) => view.getVisible()).map((view) => view.webContents.getURL()));
  expect((await visible()).filter((url) => !url.startsWith('mellow:'))).toEqual([`${site.url}/A`]);
  await ui.getByRole('button', { name: 'Close tab A' }).click();
  await expect(activeTab(ui)).toHaveText('B');
  await ui.getByRole('button', { name: 'C', exact: true }).click({ button: 'middle' });
  await expect.poll(() => titles(ui)).toEqual(['B']);
  await expect.poll(() => pageCount(app)).toBe(1);
});

test('closing the last tab closes the window and the browser', async ({ launch }) => {
  const { app, ui } = await launch();
  const exited = new Promise((resolve) => app.process().once('exit', resolve));
  await ui.getByRole('button', { name: 'Close tab New tab' }).click().catch(() => undefined);
  expect(await exited).toBe(0);
});

test('shortcuts work while a page has focus', async ({ launch, site }) => {
  for (const name of ['A', 'B', 'C']) site.pages.set(`/${name}`, page(name, `<script>addEventListener('keydown', (e) => { document.title = 'captured'; e.preventDefault(); })</script>`));
  const { app, ui } = await launch();
  await openTabs(ui, site, ['A', 'B', 'C']);
  await pressInPage(app, '/C', 'Tab', ['control']);
  await expect(activeTab(ui)).toHaveText('A');
  await pressInPage(app, '/A', 'Tab', ['control', 'shift']);
  await expect(activeTab(ui)).toHaveText('C');
  await pressInPage(app, '/C', '2', ['control']);
  await expect(activeTab(ui)).toHaveText('B');
  await pressInPage(app, '/B', '9', ['control']);
  await expect(activeTab(ui)).toHaveText('C');
  await pressInPage(app, '/C', 'PageUp', ['control', 'shift']);
  await expect.poll(() => titles(ui)).toEqual(['A', 'C', 'B']);
  const loads = site.requests.length;
  await pressInPage(app, '/C', 'R', ['control']);
  await expect.poll(() => site.requests.length).toBeGreaterThan(loads);
  await pressInPage(app, '/C', 'L', ['control']);
  await expect(address(ui)).toBeFocused();
  expect(await address(ui).evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd, input.value.length])).toEqual([0, `${site.url}/C`.length, `${site.url}/C`.length]);
  await pressInPage(app, '/C', 'W', ['control']);
  await expect.poll(() => titles(ui)).toEqual(['A', 'B']);
  await pressInPage(app, '/B', 'T', ['control']);
  await expect(activeTab(ui)).toHaveText('New tab');
  await expect(address(ui)).toBeFocused();
  await expect(address(ui)).toHaveValue('');
});

test('Ctrl+Alt letters reach the page, so Polish characters can be typed', async ({ launch, site }) => {
  site.pages.set('/a', page('Page'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('Page');
  for (const key of ['L', 'W', 'T', 'R']) await pressInPage(app, '/a', key, ['control', 'alt']);
  await ui.waitForTimeout(200);
  expect(await titles(ui)).toEqual(['Page']);
});

test('tabs can be dragged to a new place', async ({ launch, site }) => {
  for (const name of ['A', 'B', 'C']) site.pages.set(`/${name}`, page(name));
  const { ui } = await launch();
  await openTabs(ui, site, ['A', 'B', 'C']);
  const box = async (index: number) => (await tabs(ui).nth(index).boundingBox())!;
  const drag = async (from: number, to: number) => {
    const [start, end] = [await box(from), await box(to)];
    await ui.mouse.move(start.x + 20, start.y + 16);
    await ui.mouse.down();
    await ui.mouse.move(end.x + (to > from ? end.width : 0) + (to > from ? 10 : -10) + 10, end.y + 16, { steps: 8 });
    await ui.mouse.up();
  };
  await drag(0, 2);
  await expect.poll(() => titles(ui)).toEqual(['B', 'C', 'A']);
  await expect(activeTab(ui)).toHaveText('A');
  await drag(2, 0);
  await expect.poll(() => titles(ui)).toEqual(['A', 'B', 'C']);
  const first = await box(0);
  await ui.mouse.move(first.x + 20, first.y + 16);
  await ui.mouse.down();
  await ui.mouse.move(first.x + 400, first.y + 16, { steps: 5 });
  await ui.keyboard.press('Escape');
  await ui.mouse.up();
  await ui.waitForTimeout(300);
  expect(await titles(ui)).toEqual(['A', 'B', 'C']);
  expect(await tabs(ui).evaluateAll((items) => items.map((item) => getComputedStyle(item).translate))).toEqual(['none', 'none', 'none']);
});

test('back, forward and reload follow the page history', async ({ launch, site }) => {
  site.pages.set('/1', page('One', '<a href="/2">next</a>'));
  site.pages.set('/2', page('Two'));
  const { app, ui } = await launch();
  const button = (name: string) => ui.getByRole('button', { name, exact: true });
  await open(ui, `${site.url}/1`);
  const first = await waitForPage(app, (url) => url.endsWith('/1'));
  await expect(button('Back')).toBeDisabled();
  await first.click('a');
  await expect(activeTab(ui)).toHaveText('Two');
  await button('Back').click();
  await expect(activeTab(ui)).toHaveText('One');
  await expect(address(ui)).toHaveValue(`${site.url}/1`);
  await button('Forward').click();
  await expect(activeTab(ui)).toHaveText('Two');
  await expect(button('Forward')).toBeDisabled();
  await first.evaluate(() => { history.pushState({}, '', '/2/details'); document.title = 'Details'; });
  await expect(address(ui)).toHaveValue(`${site.url}/2/details`);
  await expect(activeTab(ui)).toHaveText('Details');
  await button('Back').click();
  await expect(address(ui)).toHaveValue(`${site.url}/2`);
  const loads = site.requests.length;
  await button('Reload').click();
  await expect.poll(() => site.requests.length).toBe(loads + 1);
  await pressInPage(app, '/2', 'Left', ['alt']);
  await expect(activeTab(ui)).toHaveText('One');
});

test('a tab keeps its name and icon after a reload and gets them back after a failed one', async ({ launch, site }) => {
  let works = true;
  site.pages.set('/', (request, response) => {
    if (!works) return void request.socket.destroy();
    response.setHeader('content-type', 'text/html');
    response.end(`<title>Home</title><link rel="icon" href="/i.svg">`);
  });
  site.pages.set('/i.svg', (_request, response) => { response.setHeader('content-type', 'image/svg+xml'); response.end('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'); });
  const { ui } = await launch();
  const reload = async (requests: number) => {
    const before = site.requests.length;
    await ui.locator('#reload').click();
    await expect.poll(() => site.requests.length).toBeGreaterThanOrEqual(before + requests);
    await expect(ui.locator('#reload')).toBeVisible();
  };
  await open(ui, site.url);
  await expect(activeTab(ui)).toHaveText('Home');
  await expect(activeTab(ui).locator('img')).toHaveAttribute('src', /^data:image/);
  await reload(1);
  await expect(activeTab(ui)).toHaveText('Home');
  await expect(activeTab(ui).locator('img')).toHaveAttribute('src', /^data:image/);
  works = false;
  await reload(1);
  await expect(ui.locator('#error')).toBeVisible();
  works = true;
  await reload(1);
  await expect(activeTab(ui)).toHaveText('Home');
  await expect(activeTab(ui).locator('img')).toHaveAttribute('src', /^data:image/);
});

test('history shortcuts pressed while a page reloads never crash the browser', async ({ launch, site }) => {
  for (const name of ['1', '2']) site.pages.set(`/${name}`, page(name));
  const { app, ui } = await launch();
  for (const name of ['1', '2']) {
    await open(ui, `${site.url}/${name}`);
    await expect(activeTab(ui)).toHaveText(name);
  }
  for (let round = 0; round < 12; round++) {
    await pressInPage(app, site.url, 'R', ['control']);
    await pressInPage(app, site.url, 'Left', ['alt']);
    await expect(activeTab(ui)).toHaveText('1');
    await pressInPage(app, site.url, 'R', ['control']);
    await pressInPage(app, site.url, 'Right', ['alt']);
    await expect(activeTab(ui)).toHaveText('2');
  }
});

test('closing the last tab twice in a row by keyboard quits cleanly', async ({ launch, site }) => {
  site.pages.set('/', page('Only'));
  const { app, ui } = await launch();
  await open(ui, site.url);
  await expect(activeTab(ui)).toHaveText('Only');
  const closed = app.waitForEvent('close');
  const browser = app.process();
  await app.evaluate(({ webContents }, url) => {
    const target = webContents.getAllWebContents().find((contents) => contents.getURL().startsWith(url))!;
    for (let press = 0; press < 2; press++) target.sendInputEvent({ type: 'keyDown', keyCode: 'W', modifiers: ['control'] });
  }, site.url).catch(() => undefined);
  await closed;
  expect(browser.exitCode).toBe(0);
});

test('a slow page can be stopped', async ({ launch, site }) => {
  site.pages.set('/slow', () => undefined);
  const { ui } = await launch();
  await open(ui, `${site.url}/slow`);
  await expect(address(ui)).toHaveValue(`${site.url}/slow`);
  await ui.getByRole('button', { name: 'Stop' }).click();
  await expect(ui.getByRole('button', { name: 'Reload' })).toBeVisible();
});

test('a tab closed while loading leaves nothing behind', async ({ launch, site }) => {
  site.pages.set('/slow', () => undefined);
  const { app, ui } = await launch();
  await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
  await open(ui, `${site.url}/slow`);
  await ui.getByRole('button', { name: /Close tab/ }).last().click();
  await expect(tabs(ui)).toHaveCount(1);
  await expect.poll(() => pageCount(app)).toBe(0);
});

test('links and windows open as tabs, keep their opener and stay isolated', async ({ launch, site }) => {
  site.pages.set('/start', page('Start', `
    <a id="blank" href="/new" target="_blank">new</a>
    <a id="opener" href="/window" target="_blank" rel="opener">window</a>
    <button id="popup" onclick="window.popup = window.open('/window', '_blank', 'width=300,height=200')">window</button>`));
  site.pages.set('/new', page('New'));
  site.pages.set('/window', page('Window'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/start`);
  await expect(activeTab(ui)).toHaveText('Start');
  await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
  await ui.getByRole('button', { name: 'Start', exact: true }).click();
  const start = await waitForPage(app, (url) => url.endsWith('/start'));
  await start.click('#blank');
  await expect(activeTab(ui)).toHaveText('New');
  expect(await titles(ui)).toEqual(['Start', 'New', 'New tab']);
  await ui.getByRole('button', { name: 'Start', exact: true }).click();
  await start.click('#blank', { modifiers: ['Control'] });
  await expect(tabs(ui)).toHaveCount(4);
  await expect(activeTab(ui)).toHaveText('Start');
  await start.click('#popup');
  await expect(activeTab(ui)).toHaveText('Window');
  const popup = await waitForPage(app, (url) => url.endsWith('/window'));
  expect(await popup.evaluate(() => window.opener !== null)).toBe(true);
  expect(await popup.evaluate(() => ['require', 'process', 'mellow'].filter((name) => name in window))).toEqual([]);
  const unsafe = await app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((contents) => {
    const preferences = (contents as unknown as { getLastWebPreferences(): Electron.WebPreferences }).getLastWebPreferences();
    return !preferences.sandbox || !preferences.contextIsolation || preferences.nodeIntegration;
  }).length);
  expect(unsafe).toBe(0);
  await popup.evaluate(() => window.close());
  await expect(tabs(ui)).toHaveCount(4);
  expect(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length)).toBe(1);
});

test('pages cannot open windows on their own or reach local addresses', async ({ launch, site }) => {
  site.pages.set('/evil', page('Evil', `<script>window.open('/advert'); setTimeout(() => window.open('/advert'), 50)</script><button>click</button>`));
  site.pages.set('/advert', page('Advert'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/evil`);
  await expect(activeTab(ui)).toHaveText('Evil');
  await ui.waitForTimeout(400);
  await expect(tabs(ui)).toHaveCount(1);
  expect(site.requests).not.toContain('/advert');
  const bad = await waitForPage(app, (url) => url.endsWith('/evil'));
  const forbidden = ['file:///C:/Windows/win.ini', 'chrome://gpu', 'devtools://devtools/bundled/inspector.html', 'mellow://app/index.html', 'view-source:http://127.0.0.1'];
  for (const url of forbidden) {
    await bad.click('button');
    await bad.evaluate((target) => { window.open(target); }, url).catch(() => undefined);
    await bad.evaluate((target) => { location.href = target; }, url).catch(() => undefined);
  }
  await ui.waitForTimeout(400);
  const urls = await app.evaluate(({ webContents }) => webContents.getAllWebContents().map((contents) => contents.getURL()));
  expect(urls.filter((url) => forbidden.some((target) => url.startsWith(target.split(':')[0] + ':')))).toEqual(['mellow://app/index.html']);
  await expect(address(ui)).toHaveValue(`${site.url}/evil`);
});

test('a failed page explains itself and can be retried', async ({ launch }) => {
  const server = http.createServer((_request, response) => response.end(page('Works')));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  const { ui } = await launch();
  await open(ui, `http://127.0.0.1:${port}/`);
  await expect(ui.getByRole('heading', { name: 'This page could not be opened' })).toBeVisible();
  await expect(ui.locator('#error')).toContainText('127.0.0.1');
  await expect(address(ui)).toHaveValue(`http://127.0.0.1:${port}`);
  expect((await new AxeBuilder({ page: ui }).setLegacyMode().analyze()).violations.map(({ id }) => id)).toEqual([]);
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  await ui.getByRole('button', { name: 'Try again' }).click();
  await expect(activeTab(ui)).toHaveText('Works');
  await expect(ui.locator('#error')).toBeHidden();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

test('a site with an untrusted certificate is not opened', async ({ launch }) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mellow-cert-'));
  const git = openssl;
  execFileSync(git, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', `${dir}/key.pem`, '-out', `${dir}/cert.pem`], { stdio: 'ignore' });
  let served = 0;
  const server = https.createServer({ key: readFileSync(`${dir}/key.pem`), cert: readFileSync(`${dir}/cert.pem`) }, (_request, response) => { served++; response.end(page('Swapped')); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { ui } = await launch();
  await open(ui, `https://localhost:${(server.address() as AddressInfo).port}/`);
  await expect(ui.locator('#error')).toContainText('certificate');
  expect(served).toBe(0);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

test('a crashed page does not take the browser with it', async ({ launch, site }) => {
  site.pages.set('/A', page('A'));
  site.pages.set('/B', page('B'));
  const { app, ui } = await launch();
  await openTabs(ui, site, ['A', 'B']);
  await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((contents) => contents.getURL().endsWith('/B'))!.forcefullyCrashRenderer());
  await expect(ui.locator('#error')).toContainText('stopped working');
  await ui.getByRole('button', { name: 'Try again' }).click();
  await expect(ui.locator('#error')).toBeHidden();
  await ui.getByRole('button', { name: 'A', exact: true }).click();
  await expect(activeTab(ui)).toHaveText('A');
});

test('pages that disappear while they load never stop the browser', async ({ launch, site }) => {
  const forever: RequestListener = (_request, response) => response.writeHead(200, { 'content-type': 'text/html' }).write(page('Endless', '<script>setInterval(() => { for (let each = 0; each < 3; each++) fetch(`/query?${Math.random()}`).catch(() => {}); }, 10)</script>'));
  site.pages.set('/', page('Calm'));
  site.pages.set('/endless', forever);
  site.pages.set('/query', 'x');
  const { app, ui } = await launch({ args: [site.url] });
  await expect(activeTab(ui)).toHaveText('Calm');
  for (let round = 0; round < 4; round++) {
    await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
    await open(ui, `${site.url}/endless`);
    await expect(activeTab(ui)).toHaveText('Endless');
    if (round % 2) await app.evaluate(({ webContents }) => {
      const contents = webContents.getAllWebContents().find((each) => each.getURL().endsWith('/endless'))!;
      contents.prependOnceListener('render-process-gone', () => contents.emit('did-stop-loading'));
      contents.forcefullyCrashRenderer();
    });
    await ui.waitForTimeout(100);
    await pressInPage(app, 'mellow://app', 'W', ['control']);
    await expect(tabs(ui)).toHaveCount(1);
  }
  await expect(activeTab(ui)).toHaveText('Calm');
});

test('hostile titles and icons stay harmless text and images', async ({ launch, site }) => {
  const title = '&lt;img src=x onerror=&quot;window.hacked=1&quot;&gt;' + 'x'.repeat(5_000);
  site.pages.set('/a', `<title>${title}</title><link rel="icon" href="/icon.svg"><h1>a</h1>`);
  site.pages.set('/icon.svg', (_request, response) => {
    response.writeHead(200, { 'content-type': 'image/svg+xml' });
    response.end('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" onload="parent.hacked=1"><script>parent.hacked=1</script><rect width="16" height="16"/></svg>');
  });
  const { ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toContainText('<img src=x');
  const icon = activeTab(ui).locator('img');
  await expect(icon).toHaveAttribute('src', /^data:image\/svg\+xml/);
  await expect.poll(() => icon.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  expect(await ui.evaluate(() => 'hacked' in window)).toBe(false);
  expect((await activeTab(ui).innerText()).length).toBeLessThanOrEqual(300);
  expect(await ui.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('an icon that is too large or not an image is ignored', async ({ launch, site }) => {
  site.pages.set('/a', '<title>A</title><link rel="icon" href="/large.png">');
  site.pages.set('/b', '<title>B</title><link rel="icon" href="/page.png">');
  site.pages.set('/large.png', (_request, response) => { response.writeHead(200, { 'content-type': 'image/png' }); response.end(Buffer.alloc(3_000_000)); });
  site.pages.set('/page.png', '<h1>not an image</h1>');
  const { ui } = await launch();
  for (const name of ['a', 'b']) {
    await open(ui, `${site.url}/${name}`);
    await expect(activeTab(ui)).toHaveText(name.toUpperCase());
    await ui.waitForTimeout(400);
    await expect(activeTab(ui).locator('img[src^="data:"]')).toHaveCount(0);
  }
});

test('an icon written into the page itself is shown, unless it is too large, damaged or not an image', async ({ launch, site }) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16"/></svg>';
  const icons: Record<string, [string, number]> = {
    encoded: [`data:image/svg+xml,${encodeURIComponent(svg)}`, 1],
    base64: [`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, 1],
    text: ['data:text/html,<h1>not an image</h1>', 0],
    damaged: ['data:image/png;base64,%%%', 0],
    large: [`data:image/png;base64,${Buffer.alloc(200_000).toString('base64')}`, 0],
  };
  for (const [name, [icon]] of Object.entries(icons)) site.pages.set(`/${name}`, `<title>${name}</title><link rel="icon" href="${icon}">`);
  const { ui } = await launch();
  for (const [name, [, count]] of Object.entries(icons)) {
    await open(ui, `${site.url}/${name}`);
    await expect(activeTab(ui)).toHaveText(name);
    await ui.waitForTimeout(400);
    await expect(activeTab(ui).locator('img[src^="data:"]:visible'), name).toHaveCount(count);
    if (count) await expect(activeTab(ui).locator('img')).toHaveAttribute('src', `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
  }
});

test('an unsaved form asks before the tab is closed', async ({ launch, site }) => {
  site.pages.set('/form', page('Form', '<input><script>addEventListener("beforeunload", (event) => event.preventDefault())</script>'));
  const { app, ui } = await launch();
  await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
  await open(ui, `${site.url}/form`);
  const form = await waitForPage(app, (url) => url.endsWith('/form'));
  await form.click('input');
  await form.keyboard.type('text');
  const answer = (button: number) => app.evaluate(({ dialog }, response) => {
    const state = globalThis as unknown as { asked: number };
    state.asked ??= 0;
    dialog.showMessageBoxSync = () => { state.asked++; return response; };
  }, button);
  await answer(1);
  await ui.getByRole('button', { name: 'Close tab Form' }).click();
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as { asked: number }).asked)).toBe(1);
  await expect(tabs(ui)).toHaveCount(2);
  await answer(0);
  await ui.getByRole('button', { name: 'Close tab Form' }).click();
  await expect(tabs(ui)).toHaveCount(1);
});

test('video fullscreen covers the whole window and returns', async ({ launch, site }) => {
  site.pages.set('/film', page('Film', '<button onclick="document.body.requestFullscreen()">full</button>'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/film`);
  const film = await waitForPage(app, (url) => url.endsWith('/film'));
  const bounds = () => app.evaluate(({ BaseWindow }) => {
    const window = BaseWindow.getAllWindows()[0]!;
    const view = (window.contentView.children as Electron.WebContentsView[]).find((child) => child.webContents.getURL().endsWith('/film'))!;
    const [width, height] = window.getContentSize();
    return { full: window.isFullScreen(), covers: JSON.stringify(view.getBounds()) === JSON.stringify({ x: 0, y: 0, width, height }) };
  });
  await film.click('button');
  await expect.poll(bounds).toEqual({ full: true, covers: true });
  await film.waitForFunction(() => document.fullscreenElement);
  await film.evaluate(() => document.exitFullscreen());
  await expect.poll(bounds).toEqual({ full: false, covers: false });
});

test('camera is offered only after consent and the answer is remembered for the site', async ({ launch, site }) => {
  site.pages.set('/', page('Call'));
  const { app, ui } = await launch({ args: ['--use-fake-device-for-media-stream'] });
  const answer = (button: number) => app.evaluate(({ dialog }, response) => {
    const state = globalThis as unknown as { questions: string[] };
    state.questions ??= [];
    dialog.showMessageBox = (async (_window: unknown, options: Electron.MessageBoxOptions) => { state.questions.push(options.message); return { response, checkboxChecked: false }; }) as typeof dialog.showMessageBox;
  }, button);
  const camera = (target: Page) => target.evaluate(() => navigator.mediaDevices.getUserMedia({ video: true }).then((stream) => { stream.getTracks().forEach((track) => track.stop()); return 'granted'; }, (error: Error) => error.name));
  await answer(1);
  await open(ui, site.url);
  const first = await waitForPage(app, (url) => url.startsWith(site.url));
  expect(await camera(first)).toBe('NotAllowedError');
  expect(await camera(first)).toBe('NotAllowedError');
  const questions = () => app.evaluate(() => (globalThis as unknown as { questions: string[] }).questions);
  expect(await questions()).toEqual([`${new URL(site.url).host} wants to use your camera or microphone.`]);
  await answer(0);
  await open(ui, site.url.replace('127.0.0.1', 'localhost'));
  await expect(address(ui)).toHaveValue(/localhost/);
  const second = await waitForPage(app, (url) => url.includes('localhost'));
  expect(await camera(second)).toBe('granted');
  expect(await questions()).toHaveLength(2);
});

test('links to other programs ask first and dangerous ones never open', async ({ launch, site }) => {
  site.pages.set('/', page('Links', '<a id="mail" href="mailto:a@example.com">m</a><a id="bad" href="ms-msdt:/id">b</a><a id="search" href="search-ms:query=x">s</a>'));
  const { app, ui } = await launch();
  await app.evaluate(({ dialog, shell }) => {
    const state = globalThis as unknown as { questions: string[]; opened: string[] };
    Object.assign(state, { questions: [], opened: [] });
    dialog.showMessageBox = (async (_window: unknown, options: Electron.MessageBoxOptions) => { state.questions.push(`${options.message} ${options.detail}`); return { response: 1, checkboxChecked: false }; }) as typeof dialog.showMessageBox;
    shell.openExternal = async (url: string) => { state.opened.push(url); };
  });
  await open(ui, site.url);
  const links = await waitForPage(app, (url) => url.startsWith(site.url));
  for (const id of ['#bad', '#search', '#mail']) { await links.click(id); await links.waitForTimeout(150); }
  const state = await app.evaluate(() => { const { questions, opened } = globalThis as unknown as { questions: string[]; opened: string[] }; return { questions, opened }; });
  expect(state.questions).toHaveLength(1);
  expect(state.questions[0]).toContain('mailto:a@example.com');
  expect(state.opened).toEqual([]);
});

test('sites see an ordinary Chrome, not Electron or Mellow', async ({ launch, site }) => {
  let sent: http.IncomingHttpHeaders = {};
  site.pages.set('/', (request, response) => { sent = request.headers; response.setHeader('content-type', 'text/html'); response.end(page('UA')); });
  const { app, ui } = await launch();
  await open(ui, site.url);
  const opened = await waitForPage(app, (url) => url.startsWith(site.url));
  const agents = [sent['user-agent'], await opened.evaluate(() => navigator.userAgent), JSON.stringify(sent)];
  for (const agent of agents) expect(agent).not.toMatch(/electron|mellow/i);
  expect(agents[0]).toMatch(/Chrome\/[\d.]+ Safari/);
});

test('forty tabs keep the bar usable and the active tab visible', async ({ launch }) => {
  const { app, ui } = await launch();
  await ui.evaluate(() => { for (let i = 0; i < 39; i++) mellow.send({ type: 'new-tab' }); });
  await expect(tabs(ui)).toHaveCount(40);
  for (const width of [1200, 640]) {
    await app.evaluate(({ BaseWindow }, size) => BaseWindow.getAllWindows()[0]!.setSize(size, 500), width);
    await expect.poll(() => ui.evaluate(() => innerWidth)).toBeLessThanOrEqual(width);
    for (const name of ['Back', 'Menu']) await expect(ui.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
    await expect(address(ui)).toBeInViewport({ ratio: 1 });
    await expect(activeTab(ui)).toBeInViewport({ ratio: 0.9 });
  }
  const { violations } = await new AxeBuilder({ page: ui }).setLegacyMode().analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes[0]!.html])).toEqual([]);
});

test('unknown tab numbers from the interface do nothing', async ({ launch }) => {
  const { ui } = await launch();
  await ui.evaluate(() => { for (const type of ['close-tab', 'select-tab'] as const) mellow.send({ type, id: 999 }); mellow.send({ type: 'move-tab', id: 999, to: 5 }); mellow.send({ type: 'back' }); mellow.send({ type: 'reload', fresh: true }); mellow.send({ type: 'stop' }); });
  await ui.waitForTimeout(200);
  await expect(tabs(ui)).toHaveCount(1);
});

test('the context menu fits what was clicked and its items work', async ({ launch, site }) => {
  site.pages.set('/', page('Menu', `<a href="/target">link</a> <a id="js" href="javascript:void 0">js</a><p>select &amp; search</p><input value="abc"><div style="height:200px">background</div>`));
  site.pages.set('/target', page('Target'));
  const { app, ui } = await launch();
  await app.context().route('https://duckduckgo.com/**', (route) => route.fulfill({ contentType: 'text/html', body: page('Results') }));
  await app.evaluate(({ Menu }) => {
    Menu.buildFromTemplate = ((template: Electron.MenuItemConstructorOptions[]) => {
      (globalThis as unknown as { template: typeof template }).template = template;
      return { popup: () => undefined };
    }) as unknown as typeof Menu.buildFromTemplate;
  });
  const labels = () => app.evaluate(() => {
    const state = globalThis as unknown as { template?: Electron.MenuItemConstructorOptions[] };
    const result = state.template?.filter((item) => item.type !== 'separator').map((item) => item.label);
    return result ?? null;
  });
  const choose = (label: string) => app.evaluate((_electron, name) => {
    const { template } = globalThis as unknown as { template: Electron.MenuItemConstructorOptions[] };
    (template.find((item) => item.label === name)!.click as () => void)();
  }, label);
  await open(ui, site.url);
  const opened = await waitForPage(app, (url) => url.startsWith(site.url));
  await opened.click('div', { button: 'right' });
  await expect.poll(labels).toEqual(['Back', 'Forward', 'Reload', 'Hide this element', 'Inspect element']);
  await opened.click('#js', { button: 'right' });
  await opened.click('input', { button: 'right' });
  await expect.poll(labels).toEqual(['Undo', 'Cut', 'Copy', 'Paste', 'Select all', 'Hide this element', 'Inspect element']);
  await opened.click('a', { button: 'right' });
  await expect.poll(labels).toEqual(['Open link in new tab', 'Preview link', 'Download linked file', 'Copy link address', 'Hide this element', 'Inspect element']);
  await choose('Open link in new tab');
  await expect(tabs(ui)).toHaveCount(2);
  await expect(activeTab(ui)).toHaveText('Menu');
  await opened.click('p', { clickCount: 3 });
  await opened.click('p', { button: 'right' });
  await expect.poll(labels).toEqual(['Copy', 'Search for: select && search', 'Hide this element', 'Inspect element']);
  await choose('Search for: select && search');
  await expect(activeTab(ui)).toHaveText('Results');
  await expect(address(ui)).toHaveValue('duckduckgo.com/?q=select%20%26%20search');
  await address(ui).click({ button: 'right' });
  await expect.poll(labels).toEqual(['Undo', 'Cut', 'Copy', 'Paste', 'Select all', 'Paste and open']);
});

test('a hung page cannot block its tab from closing', async ({ launch, site }) => {
  site.pages.set('/loop', page('Loop', '<script>addEventListener("beforeunload", () => 1); setTimeout(() => { while (true); }, 300)</script>'));
  const { app, ui } = await launch();
  await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
  await open(ui, `${site.url}/loop`);
  await expect(activeTab(ui)).toHaveText('Loop');
  await ui.waitForTimeout(600);
  await ui.getByRole('button', { name: 'Close tab Loop' }).click();
  await expect(tabs(ui)).toHaveCount(1);
  await expect.poll(() => pageCount(app)).toBe(0);
});

test('the keyboard goes to the interface when the page in use gives way to an error', async ({ launch, site }) => {
  site.pages.set('/', page('Good'));
  const { app, ui } = await launch();
  await open(ui, site.url);
  await expect(activeTab(ui)).toHaveText('Good');
  const watch = (held: boolean) => app.evaluate(({ webContents }, isHeld) => {
    const state = globalThis as unknown as { given: number };
    state.given = 0;
    for (const contents of webContents.getAllWebContents()) {
      if (contents.getURL().startsWith('mellow:')) contents.focus = () => { state.given += 1; };
      else contents.isFocused = () => isHeld;
    }
  }, held);
  const given = () => app.evaluate(() => (globalThis as unknown as { given: number }).given);
  const fail = () => app.evaluate(({ webContents }) => void webContents.getAllWebContents().find((contents) => !contents.getURL().startsWith('mellow:'))!.loadURL('http://127.0.0.1:1/').catch(() => undefined));
  await watch(false);
  await fail();
  await expect(ui.locator('#error')).toBeVisible();
  expect(await given()).toBe(0);
  await open(ui, site.url);
  await expect(ui.locator('#error')).toBeHidden();
  await expect(activeTab(ui)).toHaveText('Good');
  await watch(true);
  await fail();
  await expect(ui.locator('#error')).toBeVisible();
  await expect.poll(given).toBeGreaterThan(0);
});
