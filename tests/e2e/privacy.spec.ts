import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Blocker } from '../../src/main/blocker.ts';
import { activeTab, address, open, openPrivate, openssl, pressInPage, test, waitForPage } from './app.ts';

const page = (title: string, body = '') => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${body}`;
const engine = new WebAssembly.Module(readFileSync('engine/blocker.wasm'));
const useFilters = (userData: string, rules: string[]) => writeFile(path.join(userData, 'filters.bin'), new Blocker(engine).parse([{ text: rules.join('\n'), trusted: true }]));

const load = (target: Page, url: string) => target.evaluate((src) => new Promise((resolve) => {
  const script = document.createElement('script');
  script.onload = () => resolve('loaded');
  script.onerror = () => resolve('blocked');
  script.src = src;
  document.body.append(script);
}), url);

async function openIn(app: ElectronApplication, ui: Page, url: string, title: string): Promise<Page> {
  const known = new Set(app.windows());
  await open(ui, url);
  await expect(activeTab(ui)).toHaveText(title);
  return waitForPage({ ...app, windows: () => app.windows().filter((other) => !known.has(other)) } as ElectronApplication, (current) => current.startsWith(url));
}

test('known trackers are blocked from the first start, in ordinary and private windows', async ({ launch, site, userData }) => {
  await rm(path.join(userData, 'filters.bin'));
  site.pages.set('/', page('Page'));
  site.pages.set('/ordinary.js', (_request, response) => { response.setHeader('content-type', 'text/javascript'); response.end(''); });
  const { app, ui } = await launch();
  const hidden = await openPrivate(app, ui);
  for (const window of [ui, hidden]) {
    const target = await openIn(app, window, site.url, 'Page');
    await app.evaluate(({ webContents }) => {
      const state = globalThis as unknown as { sent: string[] };
      state.sent = [];
      for (const contents of webContents.getAllWebContents()) contents.session.webRequest.onSendHeaders(({ url }) => { if (!url.startsWith('mellow') && !url.endsWith('/favicon.ico')) state.sent.push(new URL(url).host); });
    });
    const trackers = ['https://www.google-analytics.com/analytics.js', 'https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'https://connect.facebook.net/en_US/fbevents.js', 'https://static.hotjar.com/c/hotjar-1.js'];
    for (const url of trackers) await load(target, url);
    await load(target, `${site.url}/ordinary.js`);
    expect(await app.evaluate(() => (globalThis as unknown as { sent: string[] }).sent)).toEqual([new URL(site.url).host]);
    expect(await target.evaluate(() => typeof (window as unknown as { ga: unknown }).ga)).toBe('function');
    expect(await load(target, `${site.url}/ordinary.js`)).toBe('loaded');
  }
});

test('saved filters that break ordinary pages give way to the shipped ones', async ({ launch, site, userData }) => {
  await useFilters(userData, ['||google.com/log^', '||127.0.0.1^*/own.js']);
  site.pages.set('/', page('Page'));
  site.pages.set('/own.js', (_request, response) => { response.setHeader('content-type', 'text/javascript'); response.end(''); });
  const { app, ui } = await launch();
  expect(await load(await openIn(app, ui, site.url, 'Page'), `${site.url}/own.js`)).toBe('loaded');
});

test('filters block requests, frames and page elements, also without a referrer', async ({ launch, site, userData }) => {
  await useFilters(userData, ['||localhost^$third-party', '||localhost^*/frame', '@@/allowed.js', '127.0.0.1##.banner', '127.0.0.1##+js(set-constant, detected, true)']);
  const other = site.url.replace('127.0.0.1', 'localhost');
  site.pages.set('/', page('Page', `<meta name="referrer" content="no-referrer"><div class="banner">ADVERT</div><p>content</p><iframe src="${other}/frame"></iframe>`));
  site.pages.set('/frame', page('Frame'));
  for (const name of ['advert', 'allowed', 'own']) site.pages.set(`/${name}.js`, (_request, response) => { response.setHeader('content-type', 'text/javascript'); response.end(''); });
  const { app, ui } = await launch();
  const hidden = await openPrivate(app, ui);
  for (const window of [ui, hidden]) {
    site.requests.length = 0;
    const target = await openIn(app, window, site.url, 'Page');
    await expect(target.locator('.banner')).toBeHidden();
    await expect(target.locator('p')).toBeVisible();
    await target.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div class="banner" id="late">ADVERT</div>'));
    await expect(target.locator('#late')).toBeHidden();
    expect(await load(target, `${other}/advert.js`)).toBe('blocked');
    expect(await load(target, `${other}/allowed.js`)).toBe('loaded');
    expect(await load(target, `${site.url}/own.js`)).toBe('loaded');
    await expect.poll(() => target.evaluate(() => (window as unknown as { detected?: boolean }).detected)).toBe(true);
    expect(site.requests.filter((url) => /frame|advert/.test(url))).toEqual([]);
    expect(await target.evaluate(() => ['require', 'ipcRenderer', 'process', 'mellow'].filter((name) => name in window))).toEqual([]);
  }
  await open(ui, `${other}/frame`);
  await expect(activeTab(ui)).toHaveText('Frame');
});

test('page scripts of a filter run before the page and inside embedded frames', async ({ launch, site, userData }) => {
  const other = site.url.replace('127.0.0.1', 'localhost');
  await useFilters(userData, ['127.0.0.1,localhost##+js(set-constant, detected, true)', 'localhost##.banner']);
  const early = '<script>document.title = `Before: ${window.detected}`</script>';
  site.pages.set('/', page('Page', `${early}<iframe src="${other}/film"></iframe>`));
  site.pages.set('/film', page('Film', `${early}<div class="banner">ADVERT</div>`));
  const { app, ui } = await launch();
  const target = await openIn(app, ui, site.url, 'Before: true');
  const film = target.frameLocator('iframe');
  await expect(film.locator('.banner')).toBeHidden();
  expect(await target.frames()[1]!.evaluate(() => document.title)).toBe('Before: true');
  for (const frame of target.frames()) expect(await frame.evaluate(() => ['require', 'ipcRenderer', 'process', 'mellow', 'Buffer', 'scriptletGlobals', 'setConstant', 'safeSelf'].filter((name) => name in window))).toEqual([]);
});

test('filters find elements by text, attributes, style, parents and position', async ({ launch, site, userData }) => {
  await useFilters(userData, [
    '127.0.0.1##.entry:has-text(/^Sponsored/)',
    '127.0.0.1##.label:has-text(Advert):upward(2)',
    '127.0.0.1##.card:matches-attr("data-kind"="/^ad-/")',
    '127.0.0.1##.bar:matches-css(position: fixed)',
    '127.0.0.1##.only-here:matches-path(/other)',
    '127.0.0.1##:xpath(//p[contains(text(),"xpath")])',
    '127.0.0.1##.remove:remove()',
    '127.0.0.1##.locked:remove-class(locked)',
    '127.0.0.1##a:remove-attr(ping)',
    '127.0.0.1##.scrolling:style(overflow: auto !important)',
    '127.0.0.1##.a:has-text(yes) > .b',
    '127.0.0.1##.broken:has-text(/(/)',
  ]);
  site.pages.set('/', page('Page', `<style>.bar{position:fixed}.scrolling{overflow:hidden}</style>
    <div class="entry" id="hide1">Sponsored</div><div class="entry" id="show1">Ordinary entry, not Sponsored</div>
    <div id="hide2"><div><span class="label">Advert</span></div></div><div id="show2"><div><span class="label">Article</span></div></div>
    <div class="card" data-kind="ad-1" id="hide3">x</div><div class="card" data-kind="bad-1" id="show3">x</div>
    <div class="bar" id="hide4">x</div><div class="bar" style="position:static" id="show4">x</div>
    <div class="only-here" id="show5">x</div><p id="hide5">xpath</p><div class="remove">x</div><div class="locked" id="locked">x</div>
    <a href="/" ping="/track">x</a><div class="scrolling">x</div>
    <div class="a">yes<div class="b" id="hide6">x</div></div><div class="a">no<div class="b" id="show6">x</div></div><div class="broken" id="show7">(</div>`));
  const { app, ui } = await launch();
  const target = await openIn(app, ui, site.url, 'Page');
  for (let index = 1; index <= 6; index++) await expect(target.locator(`#hide${index}`), `hide${index}`).toBeHidden();
  for (let index = 1; index <= 7; index++) await expect(target.locator(`#show${index}`), `show${index}`).toBeVisible();
  await expect(target.locator('.remove')).toHaveCount(0);
  await expect(target.locator('#locked')).not.toHaveClass('locked');
  await expect(target.locator('a')).not.toHaveAttribute('ping');
  await expect(target.locator('.scrolling')).toHaveCSS('overflow', 'auto');
  await target.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div class="entry" id="late">Sponsored later</div>'));
  await expect(target.locator('#late')).toBeHidden();
});

test('a filter can tighten the security policy of a page but never loosen it', async ({ launch, site, userData }) => {
  await useFilters(userData, ["||127.0.0.1^$csp=script-src 'self' 'unsafe-inline' 'unsafe-eval'; img-src 'none'"]);
  site.pages.set('/', (_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "script-src 'self'" });
    response.end(page('Page', '<script>document.title = "injected"</script><img src="/image.png">'));
  });
  const { app, ui } = await launch();
  await openIn(app, ui, site.url, 'Page');
  await ui.waitForTimeout(200);
  await expect(activeTab(ui)).toHaveText('Page');
  expect(site.requests).not.toContain('/image.png');
});

test('a blocked script gets a harmless stand-in that pages cannot reach on their own', async ({ launch, site, userData }) => {
  await useFilters(userData, ['||localhost^$script,redirect=google-analytics_analytics.js', '||localhost^$xhr,redirect=noop.txt']);
  const other = site.url.replace('127.0.0.1', 'localhost');
  site.pages.set('/', (_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': `script-src ${other}` });
    response.end(page('Page'));
  });
  const { app, ui } = await launch();
  const target = await openIn(app, ui, site.url, 'Page');
  expect(await load(target, `${other}/ga.js`)).toBe('loaded');
  expect(await target.evaluate(() => new Promise((resolve) => { (window as unknown as { ga: (...values: unknown[]) => void }).ga('send', 'event', { hitCallback: () => resolve('called') }); }))).toBe('called');
  expect(await target.evaluate((url) => fetch(url).then((response) => response.status), `${other}/data`)).toBe(200);
  expect(await load(target, 'mellow-filter://guesses/google-analytics_analytics.js')).toBe('blocked');
  expect(await load(target, 'mellow://app/ui.js')).toBe('blocked');
  expect(site.requests).not.toContain('/ga.js');
  expect(await target.evaluate(() => performance.getEntriesByType('resource').map((entry) => entry.name).join())).not.toContain('mellow-filter');
});

test('blocking can be switched off for one site and stays off after a restart, private windows remember nothing', async ({ launch, site, userData }) => {
  await useFilters(userData, ['||localhost^$third-party', '127.0.0.1##.banner', "||127.0.0.1^$csp=img-src 'none'"]);
  const script = `${site.url.replace('127.0.0.1', 'localhost')}/a.js`;
  site.pages.set('/', page('Page', '<div class="banner">ADVERT</div><iframe src="/frame"></iframe>'));
  site.pages.set('/frame', page('Frame'));
  site.pages.set('/a.js', (_request, response) => { response.setHeader('content-type', 'text/javascript'); response.end(''); });
  const first = await launch();
  const toggle = async (ui: Page) => {
    await ui.getByRole('button', { name: 'Menu' }).click();
    await ui.getByRole('switch', { name: 'Block ads on 127.0.0.1' }).click();
  };
  const switched = (ui: Page) => ui.locator('#protection').getAttribute('aria-checked');

  await first.ui.getByRole('button', { name: 'Menu' }).click();
  await expect(first.ui.locator('#protection')).toBeHidden();
  await first.ui.keyboard.press('Escape');

  const hidden = await openPrivate(first.app, first.ui);
  const secret = await openIn(first.app, hidden, site.url, 'Page');
  expect(await load(secret, script)).toBe('blocked');
  await toggle(hidden);
  await expect.poll(() => load(secret, script).catch(() => 'reloading')).toBe('loaded');
  expect(await switched(hidden)).toBe('false');

  const target = await openIn(first.app, first.ui, site.url, 'Page');
  expect(await switched(first.ui)).toBe('true');
  expect(await load(target, script)).toBe('blocked');
  expect(await readFile(path.join(userData, 'settings.json'), 'utf8').catch(() => '')).not.toContain('127.0.0.1');
  await toggle(first.ui);
  await expect(target.locator('.banner')).toBeVisible();
  await expect.poll(() => load(target, script).catch(() => 'reloading')).toBe('loaded');
  await first.app.close();

  const second = await launch({ args: [site.url] });
  const again = await waitForPage(second.app, (url) => url.startsWith(site.url));
  await expect(again.locator('.banner')).toBeVisible();
  expect(await load(again, script)).toBe('loaded');
  await toggle(second.ui);
  await expect(again.locator('.banner')).toBeHidden();
  await expect.poll(() => load(again, script).catch(() => 'reloading')).toBe('blocked');
});

test('damaged filters fall back to the built-in ones', async ({ launch, site, userData }) => {
  await writeFile(path.join(userData, 'filters.bin'), Buffer.from('damaged'.repeat(500)));
  site.pages.set('/', page('Page'));
  const { app, ui } = await launch();
  const target = await openIn(app, ui, site.url, 'Page');
  expect(await load(target, 'https://static.hotjar.com/c/hotjar-1.js')).toBe('blocked');
});

test('old filters refresh in the background and apply without a restart', async ({ launch, site, userData }) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mellow-cert-'));
  execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=easylist.to', '-keyout', `${dir}/key.pem`, '-out', `${dir}/cert.pem`], { stdio: 'ignore' });
  const asked: { url: string; headers: string }[] = [];
  const extra = ['localhost', 'google-analytics.com', 'doubleclick.net', 'facebook.net'].map((host) => `||${host}^$third-party\n`).join('');
  const lists = https.createServer({ key: readFileSync(`${dir}/key.pem`), cert: readFileSync(`${dir}/cert.pem`) }, (request, response) => {
    asked.push({ url: request.url!, headers: JSON.stringify(request.headers) });
    response.end('! list\n' + '||other.test^\n'.repeat(100) + extra);
  });
  await new Promise<void>((resolve) => lists.listen(0, '127.0.0.1', resolve));
  await useFilters(userData, ['||nothing.test^']);
  const old = new Date(Date.now() - 25 * 3600_000);
  const file = path.join(userData, 'filters.bin');
  await utimes(file, old, old);
  site.pages.set('/', page('Page'));
  site.pages.set('/a.js', (_request, response) => { response.setHeader('content-type', 'text/javascript'); response.end(''); });
  const { app, ui } = await launch({ args: [`--host-resolver-rules=${['easylist.to', 'ublockorigin.github.io', 'raw.githubusercontent.com'].map((host) => `MAP ${host} 127.0.0.1:${(lists.address() as AddressInfo).port}`).join()}`, '--ignore-certificate-errors'] });
  const target = await openIn(app, ui, site.url, 'Page');
  const script = `${site.url.replace('127.0.0.1', 'localhost')}/a.js`;
  expect(await load(target, script)).toBe('loaded');
  await expect.poll(async () => (await stat(file)).mtimeMs, { timeout: 10_000 }).toBeGreaterThan(old.getTime() + 1000);
  await expect.poll(() => load(target, script)).toBe('blocked');
  expect(asked.every(({ url }) => url.endsWith('.txt'))).toBe(true);
  expect(asked.map(({ headers }) => headers).join()).not.toMatch(/mellow|electron|cookie/i);
  lists.closeAllConnections();
  await new Promise((resolve) => lists.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

const storeEverything = async (secret: string) => {
  document.cookie = `cookie=${secret}; max-age=86400`;
  localStorage.setItem('local', secret);
  sessionStorage.setItem('session', secret);
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(secret, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('s').put(secret, secret);
    request.onsuccess = () => { request.result.close(); resolve(); };
    request.onerror = () => reject(request.error);
  });
  await (await caches.open(secret)).put(`/${secret}`, new Response(secret));
  await (await fetch(`/${secret}.txt`)).text();
};

async function filesContaining(folder: string, secret: string): Promise<string[]> {
  const needles = [Buffer.from(secret, 'utf8'), Buffer.from(secret, 'utf16le')];
  const found: string[] = [];
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    if (entry.name.includes(secret)) found.push(file);
    if (!entry.isFile()) continue;
    const content = await readFile(file).catch(() => Buffer.alloc(0));
    if (needles.some((needle) => content.includes(needle))) found.push(file);
  }
  return found;
}

test('a private window leaves no trace on disk, an ordinary one does', async ({ launch, site, userData }) => {
  const [open1, secret] = [`plain${Date.now()}x`, `confidential${Date.now()}y`];
  for (const name of [open1, secret]) {
    site.pages.set(`/${name}`, `<!doctype html><title>${name}</title><link rel="icon" href="/${name}.svg">`);
    for (const [suffix, type] of [['.txt', 'text/plain'], ['.svg', 'image/svg+xml']]) {
      site.pages.set(`/${name}${suffix}`, (_request, response) => {
        response.writeHead(200, { 'content-type': type!, 'cache-control': 'max-age=86400' });
        response.end(suffix === '.svg' ? `<svg xmlns="http://www.w3.org/2000/svg" id="${name}" width="9" height="9"/>` : name.repeat(2000));
      });
    }
  }
  const first = await launch();
  const hidden = await openPrivate(first.app, first.ui);
  await (await openIn(first.app, first.ui, `${site.url}/${open1}`, open1)).evaluate(storeEverything, open1);
  const target = await openIn(first.app, hidden, `${site.url}/${secret}`, secret);
  expect(await target.evaluate(() => document.cookie)).toBe('');
  await target.evaluate(storeEverything, secret);
  expect(await target.evaluate(() => localStorage.length)).toBe(1);
  await expect(hidden.locator('#tabs img[src^="data:"]')).toHaveCount(1);
  await target.waitForTimeout(1000);
  await first.app.evaluate(async ({ session }) => { await session.fromPartition('persist:web').cookies.flushStore(); session.fromPartition('persist:web').flushStorageData(); });
  await first.app.close();
  expect((await filesContaining(userData, open1)).length).toBeGreaterThan(0);
  expect(await filesContaining(userData, secret)).toEqual([]);
});

test('closing the last private window forgets it, while two private windows share one session', async ({ launch, site }) => {
  site.pages.set('/', page('Page'));
  const { app, ui } = await launch({ args: ['--use-fake-device-for-media-stream'] });
  const closeWindow = (ui: Page) => ui.evaluate(() => mellow.send({ type: 'close-tab', id: Number(document.querySelector<HTMLElement>('#tabs li')!.dataset.id) }));
  const cookie = async (window: Page) => (await openIn(app, window, site.url, 'Page')).evaluate(() => { const before = document.cookie; document.cookie = 'a=1; max-age=9999'; return before; });
  await app.evaluate(({ dialog }) => {
    const state = globalThis as unknown as { questions: number };
    state.questions = 0;
    dialog.showMessageBox = (async () => { state.questions++; return { response: 0, checkboxChecked: false }; }) as unknown as typeof dialog.showMessageBox;
  });
  const askedAfter = async (window: Page) => {
    const target = app.windows().filter((other) => other.url().startsWith(site.url)).at(-1)!;
    expect(await target.evaluate(() => navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'granted', (error: Error) => error.name))).toBe('granted');
    await expect(window.locator('body')).toHaveAttribute('data-private');
    return app.evaluate(() => (globalThis as unknown as { questions: number }).questions);
  };
  const first = await openPrivate(app, ui);
  expect(await cookie(first)).toBe('');
  expect(await askedAfter(first)).toBe(1);
  const second = await openPrivate(app, ui);
  expect(await cookie(second)).toBe('a=1');
  await closeWindow(first);
  await closeWindow(second);
  await expect.poll(() => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length)).toBe(1);
  const third = await openPrivate(app, ui);
  expect(await cookie(third)).toBe('');
  expect(await askedAfter(third)).toBe(2);
  expect(await cookie(ui)).toBe('');
});

for (const theme of ['light', 'dark']) {
  test(`the private window says what it is: ${theme}`, async ({ launch, userData }) => {
    await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ theme }));
    const { app, ui } = await launch();
    const hidden = await openPrivate(app, ui);
    await expect(hidden.getByRole('heading', { name: 'Private mode' })).toBeVisible();
    await expect(hidden.locator('#start')).toContainText('your internet provider can still see');
    const faces = hidden.locator('img[src="logo/private-mode.svg"]:visible');
    await expect(faces).toHaveCount(2);
    expect(await faces.first().evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await expect(hidden.locator('header')).toHaveCSS('background-color', 'rgb(44, 35, 38)');
    await expect(address(hidden)).toBeFocused();
    expect((await new AxeBuilder({ page: hidden }).setLegacyMode().analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html])).toEqual([]);
    await expect(ui.locator('body')).not.toHaveAttribute('data-private');
    await expect(ui.locator('img[src="logo/private-mode.svg"]:visible')).toHaveCount(0);
  });
}

test('links from a private window stay private and links from outside open in the ordinary one', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page', '<a href="/next" target="_blank">next</a>'));
  site.pages.set('/next', page('Next'));
  site.pages.set('/from-outside', page('From outside'));
  const { app, ui } = await launch();
  const hidden = await openPrivate(app, ui);
  const target = await openIn(app, hidden, site.url, 'Page');
  await target.click('a');
  await expect(activeTab(hidden)).toHaveText('Next');
  const persistent = (part: string) => app.evaluate(({ webContents }, text) => webContents.getAllWebContents().find((contents) => contents.getURL().endsWith(text))!.session.isPersistent(), part);
  expect(await persistent('/next')).toBe(false);
  await pressInPage(app, '/next', 'N', ['control', 'shift']);
  await expect.poll(() => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length)).toBe(3);
  const { spawn } = await import('node:child_process');
  spawn(await app.evaluate(({ app }) => app.getPath('exe')), ['.', `--user-data-dir=${userData}`, `${site.url}/from-outside`], { stdio: 'ignore' });
  await expect(activeTab(ui)).toHaveText('From outside');
  expect(await persistent('/from-outside')).toBe(true);
});
