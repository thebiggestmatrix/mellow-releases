import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, open, openPrivate, showPart, tabs, test, waitForPage } from './app.ts';

const newTab = (ui: Page) => ui.locator('#new-tab').click();
const page = (title: string, body = '') => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${body}`;

const answer = (app: ElectronApplication, response: number) => app.evaluate(({ dialog }, button) => {
  const state = globalThis as unknown as { questions: string[] };
  state.questions ??= [];
  dialog.showMessageBox = (async (_window: unknown, options: Electron.MessageBoxOptions) => { state.questions.push(options.message); return { response: button, checkboxChecked: false }; }) as typeof dialog.showMessageBox;
}, response);
const questions = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { questions: string[] }).questions);
const camera = (target: Page) => target.evaluate(() => navigator.mediaDevices.getUserMedia({ video: true }).then((stream) => { Object.assign(window, { stream }); return 'granted'; }, (error: Error) => error.name));
const notify = (target: Page) => target.evaluate(() => Notification.requestPermission());
const rows = (ui: Page) => ui.locator('#permissions li');
const isUntouched = (target: Page) => target.evaluate(() => 'before' in window).catch(() => true);
const settings = async (ui: Page) => {
  await ui.locator('#menu-button').click();
  await ui.locator('#open-settings').click();
  await showPart(ui, 'pages');
};

test.describe('consents of sites', () => {
  test('are listed, taken back with the open tabs reloaded, and asked for again', async ({ launch, site, userData }) => {
    site.pages.set('/', page('Call'));
    const { app, ui } = await launch({ args: ['--use-fake-device-for-media-stream'] });
    const { host } = new URL(site.url);
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Call');
    await settings(ui);
    await expect(ui.locator('#permissions-empty')).toBeVisible();
    await ui.keyboard.press('Escape');
    const target = await waitForPage(app, (url) => url.startsWith(site.url));
    await answer(app, 0);
    expect(await camera(target)).toBe('granted');
    await answer(app, 1);
    expect(await notify(target)).toBe('denied');
    await settings(ui);
    await expect(rows(ui)).toHaveCount(2);
    await expect(ui.locator('#permissions-empty')).toBeHidden();
    await expect(rows(ui).filter({ hasText: 'Camera or microphone: allowed' })).toContainText(host);
    await expect(rows(ui).filter({ hasText: 'Notifications: blocked' })).toContainText(host);
    const { violations } = await new AxeBuilder({ page: ui }).setLegacyMode().include('#settings').analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
    await target.evaluate(() => Object.assign(window, { before: true }));

    await rows(ui).filter({ hasText: 'Camera' }).getByRole('button').click();
    await expect.poll(() => questions(app)).toContain('Take back this permission?');
    await expect(rows(ui)).toHaveCount(2);
    expect(await target.evaluate(() => 'before' in window)).toBe(true);

    await answer(app, 0);
    await rows(ui).filter({ hasText: 'Camera' }).getByRole('button').click();
    await expect(rows(ui)).toHaveCount(1);
    await expect.poll(() => isUntouched(target)).toBe(false);
    const asked = (await questions(app)).length;
    await rows(ui).getByRole('button').click();
    await expect(rows(ui)).toHaveCount(0);
    expect(await questions(app)).toHaveLength(asked);
    await expect(ui.locator('#permissions-empty')).toBeVisible();
    await answer(app, 1);
    expect(await camera(target)).toBe('NotAllowedError');
    expect((await questions(app)).at(-1)).toBe(`${host} wants to use your camera or microphone.`);
    expect(await readFile(path.join(userData, 'settings.json'), 'utf8')).not.toContain(host);
  });

  test('of a frame are taken back in the tab that holds it, and other tabs stay', async ({ launch, site }) => {
    const other = site.url.replace('127.0.0.1', 'localhost');
    site.pages.set('/', page('With frame', `<iframe src="${other}/frame" allow="camera"></iframe>`));
    site.pages.set('/frame', page('frame'));
    site.pages.set('/other', page('Other'));
    const { app, ui } = await launch({ args: ['--use-fake-device-for-media-stream'] });
    await open(ui, `${site.url}/other`);
    await expect(activeTab(ui)).toHaveText('Other');
    await newTab(ui);
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('With frame');
    const [holder, plain] = [await waitForPage(app, (url) => url === `${site.url}/`), await waitForPage(app, (url) => url.endsWith('/other'))];
    for (const each of [holder, plain]) await each.evaluate(() => Object.assign(window, { before: true }));
    await answer(app, 0);
    await expect(holder.frameLocator('iframe').locator('h1')).toHaveText('frame');
    const frame = holder.frames().find((each) => each.url().includes('/frame'))!;
    expect(await frame.evaluate(() => navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'granted', (error: Error) => error.name))).toBe('granted');
    await settings(ui);
    await expect(rows(ui)).toContainText([new URL(other).host]);
    await rows(ui).getByRole('button').click();
    await expect(rows(ui)).toHaveCount(0);
    await expect.poll(() => isUntouched(holder)).toBe(false);
    expect(await plain.evaluate(() => 'before' in window)).toBe(true);
  });

  test('of a private window are not shown in an ordinary one', async ({ launch, site }) => {
    site.pages.set('/', page('Page'));
    const { app, ui } = await launch({ args: ['--use-fake-device-for-media-stream'] });
    const secret = await openPrivate(app, ui);
    await open(secret, site.url);
    await expect(activeTab(secret)).toHaveText('Page');
    await answer(app, 0);
    expect(await notify(await waitForPage(app, (url) => url.startsWith(site.url)))).toBe('granted');
    await settings(secret);
    await expect(rows(secret)).toHaveCount(1);
    await settings(ui);
    await expect(ui.locator('#permissions-empty')).toBeVisible();
    await expect(rows(ui)).toHaveCount(0);
  });
});

const each = 500;
const threads = `for (let each = 0; each < 2; each++) new Worker(URL.createObjectURL(new Blob(["for (let i = 0; i < 20; i++) fetch('" + location.origin + "/x' + Math.random(), { mode: 'no-cors' }).catch(() => {})"])))`;
const louder = async (userData: string) => {
  const hook = path.join(userData, 'hook.cjs');
  await writeFile(hook, `require('electron').app.on('session-created', ({ webRequest }) => {
    const { onBeforeRequest } = webRequest;
    webRequest.onBeforeRequest = (listener) => onBeforeRequest.call(webRequest, (details, respond) => {
      if (/\\/x0/.test(details.url)) for (let i = 1; i < ${each}; i++) listener(details, () => undefined);
      listener(details, respond);
    });
  });`);
  return hook;
};

test('a long site name is shown whole, because its end says who it is', async ({ launch, site }) => {
  const host = `account.bank.example.${'long-name-'.repeat(4)}pages.localhost`;
  site.pages.set('/', page('Page'));
  const { app, ui } = await launch();
  await open(ui, site.url.replace('127.0.0.1', host));
  await expect(activeTab(ui)).toHaveText('Page');
  await answer(app, 0);
  await notify(await waitForPage(app, (url) => url.includes(host)));
  await settings(ui);
  await expect(rows(ui).locator('b')).toContainText(host);
  expect(await rows(ui).locator('b').evaluate((name) => name.scrollWidth <= name.clientWidth && name.scrollHeight <= name.clientHeight)).toBe(true);
  const [name, remove] = [(await rows(ui).locator('b').boundingBox())!, (await rows(ui).getByRole('button').boundingBox())!];
  expect(name.x + name.width).toBeLessThan(remove.x);
});

test.describe('a page that floods Mellow with requests', () => {
  test('is stopped and explained, other tabs live on, and it can be opened again', async ({ launch, site, userData }) => {
    site.pages.set('/', page('Calm'));
    site.pages.set('/flood', page('Flood', `<script>addEventListener('click', () => { ${threads} })</script>`));
    const { app, ui } = await launch({ hook: await louder(userData) });
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Calm');
    await newTab(ui);
    await open(ui, `${site.url}/flood`);
    await expect(activeTab(ui)).toHaveText('Flood');
    const calm = await waitForPage(app, (url) => url === `${site.url}/`);
    const wild = await waitForPage(app, (url) => url.endsWith('/flood'));
    await wild.evaluate(() => void document.body.click());
    await expect(ui.locator('#error')).toContainText('sending thousands of requests', { timeout: 20_000 });
    expect(await calm.title()).toBe('Calm');
    await ui.locator('#reload').click();
    await expect(ui.locator('#error')).toBeHidden();
    await expect(activeTab(ui)).toHaveText('Flood');
    await expect(tabs(ui)).toHaveCount(2);
    expect(await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((contents) => contents.getURL().endsWith('/flood'))!.executeJavaScript("fetch('/').then(({ status }) => status, () => 0)"))).toBe(200);
  });

  test('from a frame of another site stops the whole tab', async ({ launch, site, userData }) => {
    const other = site.url.replace('127.0.0.1', 'localhost');
    site.pages.set('/', page('Gazette', `<iframe src="${other}/frame"></iframe>`));
    site.pages.set('/frame', page('frame', `<script>addEventListener('click', () => { ${threads} })</script>`));
    const { app, ui } = await launch({ hook: await louder(userData) });
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Gazette');
    const holder = await waitForPage(app, (url) => url === `${site.url}/`);
    await expect(holder.frameLocator('iframe').locator('h1')).toHaveText('frame');
    await holder.frames().find((each) => each.url().includes('/frame'))!.evaluate(() => void document.body.click());
    await expect(ui.locator('#error')).toContainText('sending thousands of requests', { timeout: 20_000 });
    await expect.poll(() => app.evaluate(({ app: electron }) => electron.getAppMetrics().filter(({ type, cpu }) => type === 'Tab' && cpu.percentCPUUsage > 30).length)).toBe(0);
  });

  test('from its service worker is stopped with it', async ({ launch, site, userData }) => {
    site.pages.set('/', page('Worker', `<script>navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(() => { document.title = 'Ready' }); addEventListener('click', () => navigator.serviceWorker.getRegistration().then((each) => each.active.postMessage('flood')))</script>`));
    site.pages.set('/sw.js', (_request, response) => {
      response.setHeader('content-type', 'text/javascript');
      response.end(`addEventListener('message', () => setInterval(() => { for (let i = 0; i < 2; i++) fetch('/x' + Math.random()).catch(() => {}) }, 100))`);
    });
    const { app, ui } = await launch({ hook: await louder(userData) });
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Ready');
    const wild = await waitForPage(app, (url) => url === `${site.url}/`);
    await wild.evaluate(() => void document.body.click());
    await expect(ui.locator('#error')).toContainText('sending thousands of requests', { timeout: 20_000 });
    await expect.poll(() => app.evaluate(({ webContents }, origin) => Object.values(webContents.getAllWebContents().find((each) => !each.getURL().startsWith('mellow'))!.session.serviceWorkers.getAllRunning()).filter(({ scope }) => scope.startsWith(origin)).length, site.url), { timeout: 10_000 }).toBe(0);
  });

  test('from a service worker is stopped with every page of its site, and the worker is removed', async ({ launch, site, userData }) => {
    site.pages.set('/', page('Worker', `<script>navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(({ active }) => { active.postMessage('flood'); document.title = 'Ready' })</script>`));
    site.pages.set('/sw.js', (_request, response) => {
      response.setHeader('content-type', 'text/javascript');
      response.end(`addEventListener('message', (event) => event.waitUntil(new Promise(() => setTimeout(() => setInterval(() => { for (let i = 0; i < 2; i++) fetch('/x' + Math.random()).catch(() => {}) }, 100), 2500))))`);
    });
    site.pages.set('/empty', page('Empty'));
    const { app, ui } = await launch({ hook: await louder(userData) });
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Ready');
    await newTab(ui);
    await tabs(ui).first().getByRole('button', { name: /Close/ }).click();
    await expect(tabs(ui)).toHaveCount(1);
    await open(ui, `${site.url}/empty`);
    await expect(activeTab(ui)).toHaveText('Empty');
    const empty = await waitForPage(app, (url) => url.endsWith('/empty'));
    const registered = () => empty.evaluate(() => navigator.serviceWorker.getRegistrations().then(({ length }) => length)).catch(() => -1);
    await expect.poll(registered).toBe(1);
    await expect(ui.locator('#error')).toContainText('sending thousands of requests', { timeout: 10_000 });
    await ui.locator('#reload').click();
    await expect(activeTab(ui)).toHaveText('Empty');
    expect(await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((contents) => contents.getURL().endsWith('/empty'))!.executeJavaScript('navigator.serviceWorker.getRegistrations().then(({ length }) => length)'))).toBe(0);
  });
});
