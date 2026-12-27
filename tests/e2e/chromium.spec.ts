import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { activeTab, open, openPrivate, showPart, tabs, test, waitForPage } from './app.ts';

const wave = Buffer.alloc(8_044, 128);
wave.write('RIFF');
wave.writeUInt32LE(8_036, 4);
wave.write('WAVEfmt ', 8);
[16, 0x10001, 8_000, 8_000, 0x80001].forEach((value, index) => wave.writeUInt32LE(value, 16 + index * 4));
wave.write('data', 36);
wave.writeUInt32LE(8_000, 40);

const page = (title: string, body = '') => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${body}`;
const group = (ui: Page) => ui.locator('#settings').getByRole('group', { name: 'Chromium settings' });
const option = (ui: Page, name: string) => group(ui).getByRole('checkbox', { name });
const restart = (ui: Page) => group(ui).getByRole('button', { name: 'Restart Mellow' });
const openSettings = async (ui: Page) => {
  await ui.locator('#menu-button').click();
  await ui.locator('#open-settings').click();
  await expect(ui.locator('#settings')).toBeVisible();
  await showPart(ui, 'engine');
};
const stored = async (userData: string) => JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8')).tweaks;
const store = (userData: string, tweaks: string[]) => writeFile(path.join(userData, 'settings.json'), JSON.stringify({ tweaks }));
const switches = (app: ElectronApplication) => app.evaluate(({ app }) => ['disable-smooth-scrolling', 'disable-quic', 'no-sandbox', 'disable-web-security'].filter((name) => app.commandLine.hasSwitch(name)));
const graphics = (app: ElectronApplication) => app.evaluate(({ app }) => app.getGPUFeatureStatus().gpu_compositing);
const play = (app: ElectronApplication, url: string) => app.evaluate(({ webContents }, [url, sound]) => webContents.getAllWebContents().find((each) => each.getURL().startsWith(url!))!
  .executeJavaScript(`new Audio('data:audio/wav;base64,${sound}').play().then(() => 'playing', (error) => error.name)`) as Promise<string>, [url, wave.toString('base64')]);
const experimental = (target: Page) => target.evaluate(() => Object.getOwnPropertyNames(window).length);
const candidates = (target: Page | ReturnType<Page['mainFrame']>) => target.evaluate(() => new Promise<string[]>((resolve, reject) => {
  const found: string[] = [];
  const connection = new RTCPeerConnection();
  connection.createDataChannel('data');
  connection.onicecandidate = ({ candidate }) => (candidate ? found.push(candidate.candidate) : resolve(found));
  void connection.createOffer().then((offer) => connection.setLocalDescription(offer));
  setTimeout(() => reject(new Error('gathering never ended')), 8_000);
}));

test('no page can learn the address of this computer in the home network', async ({ launch, site }) => {
  test.skip(!Object.values(os.networkInterfaces()).flat().some((each) => each && !each.internal), 'needs a network');
  site.pages.set('/', page('Page', `<iframe src="${site.url.replace('127.0.0.1', 'localhost')}/frame"></iframe><a href="/second" target="_blank">open</a>`));
  site.pages.set('/frame', page('Frame'));
  site.pages.set('/second', page('Second'));
  const { app, ui } = await launch({ args: [site.url] });
  const first = await waitForPage(app, (url) => url === `${site.url}/`);
  await expect(activeTab(ui)).toHaveText('Page');
  expect(await candidates(first)).toEqual([]);
  expect(await candidates(first.frames().find((frame) => frame.url().endsWith('/frame'))! as never)).toEqual([]);
  await first.getByRole('link', { name: 'open' }).click();
  expect(await candidates(await waitForPage(app, (url) => url.endsWith('/second')))).toEqual([]);
  await open(ui, `${site.url.replace('127.0.0.1', 'localhost')}/frame`);
  await expect(activeTab(ui)).toHaveText('Frame');
  const moved = app.windows().filter((each) => each.url().endsWith('/frame'));
  expect(moved).toHaveLength(1);
  expect(await candidates(moved[0]!)).toEqual([]);

  const privateUi = await openPrivate(app, ui);
  await open(privateUi, `${site.url}/second`);
  await expect(activeTab(privateUi)).toHaveText('Second');
  for (const each of app.windows().filter((each) => each.url().endsWith('/second'))) expect(await candidates(each)).toEqual([]);
});

test('engine settings wait for a restart, then work, and the defaults come back with one button', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page'));
  const first = await launch({ args: [site.url] });
  const before = await waitForPage(first.app, (url) => url.startsWith(site.url));
  await expect(activeTab(first.ui)).toHaveText('Page');
  const ordinary = await experimental(before);
  expect(await play(first.app, site.url)).toBe('playing');
  expect(await switches(first.app)).toEqual([]);
  if (process.env.MELLOW_NO_GPU !== '1') expect(await graphics(first.app)).toBe('enabled');
  await openSettings(first.ui);
  await expect(group(first.ui).getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect(restart(first.ui)).toBeHidden();
  for (const name of ['Turn off graphics acceleration', 'Turn off smooth scrolling', 'Turn off the QUIC protocol', 'Stop automatic playback', 'Limit WebRTC to a proxy server', 'Turn on experimental features']) await option(first.ui, name).check();
  await expect(restart(first.ui)).toBeVisible();
  expect((await new AxeBuilder({ page: first.ui }).setLegacyMode().include('#tweaks').analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html])).toEqual([]);
  await expect.poll(() => stored(userData)).toEqual(['noAcceleration', 'noSmoothScrolling', 'noQuic', 'noAutoplay', 'strictWebrtc', 'experimental']);
  await first.app.close();

  const second = await launch();
  const after = await waitForPage(second.app, (url) => url.startsWith(site.url));
  await expect(activeTab(second.ui)).toHaveText('Page');
  expect(await play(second.app, site.url)).toBe('NotAllowedError');
  expect(await experimental(after)).toBeGreaterThan(ordinary);
  expect(await switches(second.app)).toEqual(['disable-smooth-scrolling', 'disable-quic']);
  expect(await graphics(second.app)).not.toBe('enabled');
  expect(await second.app.evaluate(({ webContents }, url) => webContents.getAllWebContents().find((each) => each.getURL().startsWith(url))!.getWebRTCIPHandlingPolicy(), site.url)).toBe('disable_non_proxied_udp');
  expect(await candidates(after)).toEqual([]);
  await openSettings(second.ui);
  await expect(option(second.ui, 'Turn off the QUIC protocol')).toBeChecked();
  await expect(restart(second.ui)).toBeHidden();
  await group(second.ui).getByRole('button', { name: 'Restore defaults' }).click();
  await expect(group(second.ui).getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect(restart(second.ui)).toBeVisible();
  await option(second.ui, 'Turn off the QUIC protocol').check();
  await expect.poll(() => stored(userData)).toEqual(['noQuic']);
});

test('a page opened by a page follows the engine settings too, and the interface itself never does', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page', '<a href="/second" target="_blank">open</a>'));
  site.pages.set('/second', page('Second'));
  await store(userData, ['strictWebrtc', 'experimental']);
  const { app, ui } = await launch({ args: [site.url] });
  const opener = await waitForPage(app, (url) => url === `${site.url}/`);
  await opener.getByRole('link', { name: 'open' }).click();
  const opened = await waitForPage(app, (url) => url.endsWith('/second'));
  await expect(tabs(ui)).toHaveCount(2);
  expect(await experimental(opened)).toBeGreaterThan((await experimental(ui)) + 20);
  expect(await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((each) => each.getURL().endsWith('/second'))!.getWebRTCIPHandlingPolicy())).toBe('disable_non_proxied_udp');
});

test('the restart button starts Mellow again once, without the address it was opened with', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page'));
  const { app, ui } = await launch({ args: [site.url] });
  await expect(activeTab(ui)).toHaveText('Page');
  const log = path.join(userData, 'restart.json');
  await app.evaluate(({ app }, log) => {
    const { appendFileSync } = process.getBuiltinModule('node:fs');
    app.relaunch = (options) => appendFileSync(log, `${JSON.stringify(options?.args)}\n`);
  }, log);
  await openSettings(ui);
  await option(ui, 'Turn off smooth scrolling').check();
  const closed = new Promise<void>((resolve) => app.once('close', () => resolve()));
  await restart(ui).click();
  await closed;
  const calls = (await readFile(log, 'utf8')).trim().split('\n').map((line) => JSON.parse(line) as string[]);
  expect(calls).toHaveLength(1);
  expect(calls[0]!.filter((argument) => argument.includes('127.0.0.1'))).toEqual([]);
  expect(calls[0]).toContain(`--user-data-dir=${userData}`);
});

test('a restart given up because of a download does not happen later', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page', '<a href="/file" download>download</a>'));
  site.pages.set('/file', (_request, response) => {
    response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': '1000000', 'content-disposition': 'attachment; filename=file.bin' });
    response.write('x'.repeat(1_000));
  });
  const { app, ui } = await launch({ args: [site.url] });
  const log = path.join(userData, 'restart.json');
  await writeFile(log, '');
  await app.evaluate(({ app, dialog }, log) => {
    const { appendFileSync } = process.getBuiltinModule('node:fs');
    app.relaunch = () => appendFileSync(log, 'restart\n');
    const answers = [1, 0];
    Object.assign(globalThis, { answers });
    dialog.showMessageBoxSync = (() => answers.shift()!) as typeof dialog.showMessageBoxSync;
  }, log);
  await (await waitForPage(app, (url) => url.startsWith(site.url))).getByRole('link', { name: 'download' }).click();
  await expect(ui.locator('#downloads-button')).toBeVisible();
  await openSettings(ui);
  await option(ui, 'Turn off smooth scrolling').check();
  await restart(ui).click();
  const answersLeft = () => app.evaluate(() => (globalThis as unknown as { answers: number[] }).answers.length);
  await expect.poll(answersLeft).toBe(1);
  await expect(activeTab(ui)).toHaveText('Page');
  await app.close();
  expect(await readFile(log, 'utf8')).toBe('');
});

test('the graphics report opens beside Mellow, leads nowhere else and closes with its window', async ({ launch }) => {
  const { app, ui } = await launch();
  await openSettings(ui);
  await group(ui).getByRole('button', { name: 'Check graphics acceleration' }).click();
  const report = await waitForPage(app, (url) => url.startsWith('chrome://gpu'));
  await expect(report).toHaveTitle(/GPU/);
  await report.evaluate(() => { location.href = 'https://example.com/'; });
  await report.evaluate(() => void window.open('https://example.com/'));
  await report.waitForTimeout(300);
  expect(report.url()).toMatch(/^chrome:\/\/gpu/);
  expect(app.windows().filter((each) => each.url().includes('example.com'))).toEqual([]);
  expect(await app.evaluate(({ webContents }) => {
    const { sandbox, contextIsolation, nodeIntegration, preload } = (webContents.getAllWebContents().find((each) => each.getURL().startsWith('chrome:')) as unknown as { getLastWebPreferences(): Electron.WebPreferences }).getLastWebPreferences();
    return { sandbox, contextIsolation, nodeIntegration, preload };
  })).toEqual({ sandbox: true, contextIsolation: true, nodeIntegration: false, preload: undefined });
  const closed = new Promise<void>((resolve) => app.once('close', () => resolve()));
  await app.evaluate(({ BaseWindow }) => void setImmediate(() => BaseWindow.getAllWindows().find((each) => !each.getParentWindow())!.close()));
  await closed;
});

test('typing chrome:// does not open an internal page and pages cannot reach one', async ({ launch, site }) => {
  site.pages.set('/', page('Page'));
  const { app, ui } = await launch({ args: [site.url] });
  await expect(activeTab(ui)).toHaveText('Page');
  await open(ui, 'chrome://gpu');
  await (await waitForPage(app, (url) => url.startsWith(site.url))).evaluate(() => { location.href = 'chrome://gpu'; });
  await ui.waitForTimeout(400);
  expect(app.windows().filter((each) => each.url().startsWith('chrome:'))).toEqual([]);
});
