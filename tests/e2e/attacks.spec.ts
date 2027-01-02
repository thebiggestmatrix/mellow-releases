import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pack } from '../../src/main/danger-lists.ts';
import { address, open, pressInPage, tabs, test, waitForPage } from './app.ts';

const page = (title: string, body = '') => `<title>${title}</title><h1>${title}</h1>${body}`;
const visibleHost = (ui: Page) => address(ui).evaluate((input: HTMLInputElement) => {
  const style = getComputedStyle(input);
  const canvas = document.createElement('canvas').getContext('2d')!;
  canvas.font = style.font;
  const hostEnd = canvas.measureText(input.value.match(/^(?:http:\/\/)?[^/]*/)![0]).width;
  const room = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  return { ends: hostEnd - input.scrollLeft <= room + 1, starts: hostEnd - input.scrollLeft > 0 };
});

test('a long address always shows whose site it is', async ({ launch, site }) => {
  const host = `www.bank.pl.login.${'safe-page.'.repeat(6)}thief.test`;
  site.pages.set('/account', page('Bank'));
  const { ui } = await launch({ args: [`--host-resolver-rules=MAP *.test ${new URL(site.url).host}`] });
  await open(ui, `http://${host}/account?${'a'.repeat(300)}`);
  await expect(ui.locator('#tabs [aria-current="true"]')).toHaveText('Bank');
  await expect.poll(() => visibleHost(ui)).toEqual({ ends: true, starts: true });
  await ui.getByRole('button', { name: 'Menu' }).click();
  await expect.poll(() => visibleHost(ui)).toEqual({ ends: true, starts: true });
});

test('letters from other alphabets cannot imitate a known address', async ({ launch, site }) => {
  site.pages.set('/', page('Fake'));
  const { ui } = await launch({ args: [`--host-resolver-rules=MAP *.test ${new URL(site.url).host}`] });
  await open(ui, 'http://аррӏе.test/');
  await expect(ui.locator('#tabs [aria-current="true"]')).toHaveText('Fake');
  await expect(address(ui)).toHaveValue(/^http:\/\/xn--[a-z0-9-]+\.test$/);
});

test('an answer without a page brings the real address back', async ({ launch, site }) => {
  site.pages.set('/evil', page('Evil'));
  site.pages.set('/bank', (_request, response) => response.writeHead(204).end());
  const { ui } = await launch();
  await open(ui, `${site.url}/evil`);
  await expect(ui.locator('#tabs [aria-current="true"]')).toHaveText('Evil');
  await open(ui, `${site.url}/bank`);
  await expect.poll(() => site.requests.includes('/bank')).toBe(true);
  await expect(address(ui)).toHaveValue(/\/evil$/);
});

test('a page cannot write its own content under an address that is still loading', async ({ launch, site }) => {
  site.pages.set('/bank', () => undefined);
  site.pages.set('/evil', page('Evil', `<button onclick="w=window.open('/bank');w.document.body.innerHTML='Enter password';setTimeout(()=>w.document.body.append('!'),200)">open</button>`));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/evil`);
  await (await waitForPage(app, (url) => url.endsWith('/evil'))).click('button');
  await expect(tabs(ui)).toHaveCount(2);
  await expect.poll(() => site.requests.includes('/bank')).toBe(true);
  await ui.waitForTimeout(600);
  await expect(address(ui)).not.toHaveValue(/bank/);
});

test('a page cannot weaken its own windows', async ({ launch, site }) => {
  site.pages.set('/new', page('New'));
  site.pages.set('/', page('Start', `<button onclick="open('/new','x','nodeIntegration=yes,contextIsolation=no,sandbox=no,webSecurity=no,webviewTag=yes,preload=C:/evil.js')">open</button>`));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/`);
  await (await waitForPage(app, (url) => url === `${site.url}/`)).click('button');
  const opened = await waitForPage(app, (url) => url.endsWith('/new'));
  expect(await opened.evaluate(() => ['require', 'process', 'module'].filter((name) => name in globalThis))).toEqual([]);
  const preferences = await app.evaluate(({ webContents }) => {
    const contents = webContents.getAllWebContents().find((found) => found.getURL().endsWith('/new'))!;
    const { sandbox, contextIsolation, nodeIntegration, webSecurity, webviewTag, preload, safeDialogs, nodeIntegrationInSubFrames } = (contents as unknown as { getLastWebPreferences(): Electron.WebPreferences }).getLastWebPreferences();
    return { sandbox, contextIsolation, nodeIntegration, webSecurity, webviewTag, preload, safeDialogs, nodeIntegrationInSubFrames };
  });
  expect(preferences).toEqual({ sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, webviewTag: false, preload: undefined, safeDialogs: true, nodeIntegrationInSubFrames: true });
});

test('a listed site cannot come back from its own memory', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Scam', `<script>navigator.serviceWorker.register('/sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{document.title='Done'})</script>`));
  site.pages.set('/sw.js', (_request, response) => {
    response.writeHead(200, { 'content-type': 'text/javascript' });
    response.end(`oninstall=()=>skipWaiting();onactivate=(e)=>e.waitUntil(clients.claim());onfetch=(e)=>e.respondWith(new Response('<title>From memory</title>',{headers:{'content-type':'text/html'}}))`);
  });
  const first = await launch();
  await open(first.ui, `${site.url}/`);
  await expect(first.ui.locator('#tabs [aria-current="true"]')).toHaveText('Done');
  await first.app.close();
  await writeFile(path.join(userData, 'dangers.bin'), pack(['127.0.0.1']));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/account`);
  await expect(ui.locator('#error-title')).toHaveText('This site may be dangerous');
  await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().map((contents) => contents.getTitle()))).not.toContain('From memory');
  await expect(ui.locator('#error-title')).toHaveText('This site may be dangerous');
});

const inFullScreen = (app: ElectronApplication) => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.isFullScreen());

test('a full-screen page cannot pass for the browser or hold the user', async ({ launch, site }) => {
  site.pages.set('/film', page('Film', `<button onclick="document.body.requestFullscreen()">full</button><script>for(const n of ['keydown','keyup'])addEventListener(n,(e)=>{e.preventDefault();e.stopImmediatePropagation()},true);Document.prototype.exitFullscreen=()=>{}</script>`));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/film`);
  await (await waitForPage(app, (url) => url.endsWith('/film'))).click('button');
  await expect.poll(() => inFullScreen(app)).toBe(true);
  await expect(ui.locator('#fullscreen-note')).toContainText(new URL(site.url).host);
  await expect(ui.locator('#fullscreen-note')).toContainText('Esc');
  await pressInPage(app, '/film', 'Escape');
  await expect.poll(() => inFullScreen(app)).toBe(false);
});

test('page messages say where they come from and can be silenced', async ({ launch, site }) => {
  site.pages.set('/', page('Alarm'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/`);
  await waitForPage(app, (url) => url === `${site.url}/`);
  const shown = await app.evaluate(async ({ dialog, webContents }) => {
    const options: Electron.MessageBoxOptions[] = [];
    dialog.showMessageBox = (async (...values: unknown[]) => {
      options.push(values.at(-1) as Electron.MessageBoxOptions);
      return { response: 0, checkboxChecked: options.length === 2 };
    }) as typeof dialog.showMessageBox;
    const contents = webContents.getAllWebContents().find((found) => found.getURL().startsWith('http'))!;
    for (let turn = 0; turn < 4; turn++) {
      await new Promise<void>((done) => (contents as unknown as NodeJS.EventEmitter).emit('-run-dialog', { frame: contents.mainFrame, dialogType: 'alert', messageText: 'You have a virus', defaultPromptText: '' }, () => done()));
    }
    return options;
  });
  expect(shown.length).toBe(2);
  expect(shown[1]!.checkboxLabel).toBe('Stop showing messages from this site');
  expect(JSON.stringify(shown[0])).toContain(new URL(site.url).host);
});

test('Escape leaves full screen also while the page keeps loading', async ({ launch, site }) => {
  site.pages.set('/endless.png', (_request, response) => { response.writeHead(200, { 'content-type': 'image/png' }); response.write('x'); });
  site.pages.set('/', '<title>Film</title><button onclick="document.documentElement.requestFullscreen()">full screen</button><img src="/endless.png">');
  const { app, ui } = await launch();
  await ui.locator('#address').fill(site.url);
  await ui.locator('#address').press('Enter');
  const film = await waitForPage(app, (url) => url.startsWith(site.url));
  await film.getByRole('button').click();
  await film.waitForFunction(() => document.fullscreenElement);
  await pressInPage(app, site.url, 'Escape');
  await film.waitForFunction(() => !document.fullscreenElement, null, { timeout: 4_000 });
});
