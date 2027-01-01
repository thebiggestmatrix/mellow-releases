import AxeBuilder from '@axe-core/playwright';
import electronPath from 'electron';
import { spawn } from 'node:child_process';
import { expect } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { shownPages, test, waitForPage } from './app.ts';
import { defaultWords } from '../../src/shared/address.ts';
import { messages } from '../../src/shared/i18n.ts';
import { defaultKeys } from '../../src/shared/keys.ts';

const barColor = { light: 'rgb(251, 231, 235)', dark: 'rgb(44, 35, 38)' };
const themeSource = (app: import('@playwright/test').ElectronApplication) => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource);

test('every view is sandboxed, isolated and without Node', async ({ launch, site }) => {
  site.pages.set('/', '<title>Page</title><h1>Page</h1>');
  const { app } = await launch({ args: [site.url] });
  await waitForPage(app, (url) => url.startsWith(site.url));
  const views = await app.evaluate(({ webContents }) =>
    webContents.getAllWebContents().map((contents) => {
      const preferences = (contents as unknown as { getLastWebPreferences(): Electron.WebPreferences }).getLastWebPreferences();
      return {
        url: contents.getURL(),
        sandbox: preferences.sandbox,
        contextIsolation: preferences.contextIsolation,
        nodeIntegration: preferences.nodeIntegration,
        nodeIntegrationInSubFrames: preferences.nodeIntegrationInSubFrames,
        webSecurity: preferences.webSecurity,
        webviewTag: preferences.webviewTag,
      };
    }),
  );
  expect(views).toHaveLength(2);
  expect(await app.evaluate(({ app: electron }) => electron.commandLine.hasSwitch('no-sandbox'))).toBe(false);
  for (const { url, ...preferences } of views) {
    expect(preferences, url).toEqual({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: url.startsWith('http'),
      webSecurity: true,
      webviewTag: false,
    });
  }
});

test('a website cannot see Node, Electron or the Mellow bridge', async ({ launch, site }) => {
  site.pages.set('/', '<h1>Page</h1><iframe src="/frame"></iframe>');
  site.pages.set('/frame', '<p>frame</p>');
  const { app, ui } = await launch({ args: [site.url] });
  const page = await waitForPage(app, (url) => url.startsWith(site.url));
  await page.waitForLoadState();
  const globals = () => ['require', 'process', 'module', 'Buffer', 'global', 'mellow', 'electron', 'ipcRenderer'].filter((name) => name in globalThis);
  for (const frame of page.frames()) expect(await frame.evaluate(globals)).toEqual([]);
  expect(await ui.evaluate(globals)).toEqual(['mellow']);
  expect(await ui.evaluate(() => Object.keys((globalThis as unknown as { mellow: object }).mellow).sort())).toEqual(['ask', 'attach', 'extensions', 'history', 'imports', 'isDefault', 'onCopied', 'onEdge', 'onFocusAddress', 'onOpenPanel', 'onState', 'send', 'shareSources', 'siteData', 'suggest']);
});

test('a website cannot open or read the interface address', async ({ launch, site }) => {
  site.pages.set('/', '<h1>Page</h1>');
  const { app } = await launch({ args: [site.url] });
  const page = await waitForPage(app, (url) => url.startsWith(site.url));
  await page.waitForLoadState();
  expect(await page.evaluate(() => fetch('mellow://app/index.html').then(() => 'read', () => 'blocked'))).toBe('blocked');
  await page.evaluate(() => {
    const frame = document.createElement('iframe');
    frame.src = 'mellow://app/index.html';
    document.body.append(frame);
    location.href = 'mellow://app/index.html';
  });
  await page.waitForTimeout(500);
  expect(page.url()).toBe(`${site.url}/`);
  expect(page.frames().some((frame) => frame.url().startsWith('mellow:') && frame !== page.mainFrame())).toBe(false);
  const interfaces = await app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((c) => c.getURL().startsWith('mellow:')).length);
  expect(interfaces).toBe(1);
});

test('rarely needed permissions are refused without a question and storage is separate', async ({ launch, site }) => {
  site.pages.set('/', '<h1>Page</h1>');
  const { app } = await launch({ args: [site.url] });
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (async () => { (globalThis as unknown as { asked: boolean }).asked = true; return { response: 0, checkboxChecked: false }; }) as typeof dialog.showMessageBox;
  });
  const page = await waitForPage(app, (url) => url.startsWith(site.url));
  await page.waitForLoadState();
  expect(await page.evaluate(() => navigator.requestMIDIAccess({ sysex: true }).then(() => 'granted', () => 'refused'))).toBe('refused');
  expect(await app.evaluate(() => 'asked' in globalThis)).toBe(false);
  const sessions = await app.evaluate(({ webContents }) => new Set(webContents.getAllWebContents().map((contents) => contents.session)).size);
  expect(sessions).toBe(2);
});

test('location and clipboard ask first, embedded sign-in may reach its own cookies', async ({ launch, site }) => {
  const other = site.url.replace('127.0.0.1', 'localhost');
  site.pages.set('/', `<h1>Page</h1><iframe src="${other}/login"></iframe>`);
  site.pages.set('/login', '<button onclick="document.title = \'clicked\'; document.requestStorageAccess().then(() => { document.title = \'present\' }, () => { document.title = \'none\' })">Sign in</button>');
  const { app } = await launch({ args: [site.url] });
  await app.evaluate(({ dialog }) => {
    const state = globalThis as unknown as { questions: string[] };
    state.questions = [];
    dialog.showMessageBox = (async (_window: unknown, options: Electron.MessageBoxOptions) => { state.questions.push(options.message); return { response: 1, checkboxChecked: false }; }) as typeof dialog.showMessageBox;
  });
  const page = await waitForPage(app, (url) => url.startsWith(site.url));
  const title = () => page.frames()[1]!.evaluate(() => document.title);
  await expect(async () => {
    await page.frameLocator('iframe').getByRole('button').click();
    await expect.poll(title, { timeout: 500 }).not.toBe('');
  }).toPass();
  await expect.poll(title).toBe('present');
  const results = await page.evaluate(async () => [
    await new Promise((resolve) => navigator.geolocation.getCurrentPosition(() => resolve('granted'), () => resolve('refused'))),
    await navigator.clipboard.readText().then(() => 'granted', () => 'refused'),
  ]);
  expect(results).toEqual(['refused', 'refused']);
  const { host } = new URL(site.url);
  expect(await app.evaluate(() => (globalThis as unknown as { questions: string[] }).questions)).toEqual([`${host} wants to know your location.`, `${host} wants to read text and images from your clipboard.`]);
});

test('the interface stays put when something tries to navigate it or run foreign code', async ({ launch, site }) => {
  site.pages.set('/', 'foreign page');
  const { app, ui } = await launch();
  await ui.evaluate((url) => { location.href = url; }, site.url);
  await ui.evaluate((url) => { window.open(url); }, site.url);
  const inline = await ui.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.injected = true';
    document.body.append(script);
    return 'injected' in window;
  });
  expect(inline).toBe(false);
  expect(await ui.evaluate((url) => fetch(url, { mode: 'no-cors' }).then(() => 'read', () => 'blocked'), site.url)).toBe('blocked');
  expect(await ui.evaluate(() => fetch('mellow://app/../../package.json').then((r) => r.status, () => 'blocked'))).toBe('blocked');
  await ui.waitForTimeout(300);
  expect(ui.url()).toBe('mellow://app/index.html');
  expect(site.requests).toEqual([]);
  expect(await app.evaluate(({ webContents }) => webContents.getAllWebContents().length)).toBe(1);
});

test('the interface protocol serves only files of the interface', async ({ launch }) => {
  const { app } = await launch();
  const statuses = await app.evaluate(async ({ session }) => {
    const ui = session.fromPartition('mellow-ui');
    const paths = ['index.html', 'missing.html', '%2e%2e/main.cjs', '..%2fmain.cjs', '%2e%2e%5cmain.cjs', 'C:%5cWindows%5cwin.ini', '%00', '%E0%A4%A', '%2e%2e%5c%2e%2e%5cmellow-logo%5csvg%5cicon.svg', '..%2f..%2fmellow-logo%2fsvg%2ficon.svg'];
    return Promise.all(paths.map((path) => ui.fetch(`mellow://app/${path}`).then((r) => r.status, () => 0)));
  });
  expect(statuses[0]).toBe(200);
  for (const status of statuses.slice(1)) expect([0, 400, 404]).toContain(status);
  expect(await app.evaluate(({ session }) => session.fromPartition('mellow-ui').fetch('mellow://other/index.html').then((r) => r.status, () => 0))).toBe(404);
});

test('theme follows the system, switches by hand and survives a restart', async ({ launch, userData }) => {
  const first = await launch();
  expect(await themeSource(first.app)).toBe('system');
  await first.ui.getByRole('button', { name: 'Menu' }).click();
  await first.ui.getByRole('button', { name: 'Settings' }).click();
  await expect(first.ui.getByRole('radio', { name: 'System' })).toBeChecked();
  for (const [label, theme] of [['Dark', 'dark'], ['Light', 'light'], ['Dark', 'dark']] as const) {
    await first.ui.getByRole('radio', { name: label, exact: true }).click();
    await expect.poll(() => themeSource(first.app)).toBe(theme);
    await expect(first.ui.locator('header')).toHaveCSS('background-color', barColor[theme]);
  }
  await first.app.close();
  expect(JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'))).toEqual({ theme: 'dark', language: 'en', color: '#E79AAE', unprotected: [], forgetting: false, kept: [], engine: 'https://duckduckgo.com/?q=%s', engines: [], startup: 'restore', startPage: '', downloadFolder: '', layout: 'top', bar: 'never', buttons: ['back', 'forward', 'reload', 'bookmark', 'newTab', 'extensions'], start: ['logo', 'bookmarks'], background: 'plain', image: 0, corners: 'round', density: 'normal', size: 100, zoom: 100, sleepAfter: 30, scrolling: 'normal', autoVideo: 'off', sideTabs: 'shown', dimming: 'off', closing: 'off', saveAs: 'off', asking: 'off', newTabs: 'end', lastTab: 'close', saving: 'off', gestures: 'off', closeAfter: 0, addressWidth: 'normal', addressPlace: 'start', addressText: 'full', glass: 'off', webStore: 'off', styles: [], sideWidth: 200, sideFolded: false, awake: [], zooms: [], hidden: [], undimmed: [], keys: defaultKeys, tweaks: [], words: defaultWords('en') });
  const second = await launch({ locale: 'pl' });
  expect(await themeSource(second.app)).toBe('dark');
  await expect(second.ui.locator('html')).toHaveAttribute('lang', 'en');
});

test('somebody who already has Mellow and never chose a language keeps the one of the system, and can change it at once', async ({ launch }) => {
  const { ui } = await launch({ locale: 'en-US' });
  await expect(ui.locator('html')).toHaveAttribute('lang', 'en');
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.getByRole('button', { name: 'Settings' }).click();
  await expect(ui.getByRole('group', { name: 'Theme' })).toBeVisible();
  await ui.getByRole('radio', { name: 'Deutsch' }).click();
  await expect(ui.getByRole('group', { name: messages.de.theme })).toBeVisible();
  await expect(ui.locator('html')).toHaveAttribute('lang', 'de');
  await expect(ui.getByRole('radio', { name: 'Deutsch' })).toBeChecked();
});

test('damaged settings do not stop the browser', async ({ launch, userData }) => {
  await writeFile(path.join(userData, 'settings.json'), '{"theme":');
  const { app } = await launch();
  expect(await themeSource(app)).toBe('system');
});

test('malformed interface messages are ignored', async ({ launch }) => {
  const { app, ui } = await launch();
  await ui.evaluate(() => {
    const { send } = (globalThis as unknown as { mellow: { send(value: unknown): void } }).mellow;
    for (const value of [null, 1, 'x', {}, { type: 'set-theme', theme: 'x' }, { type: 'set-language', language: '../../x' }, 'a'.repeat(1_000_000)]) send(value);
  });
  await ui.waitForTimeout(200);
  expect(await themeSource(app)).toBe('system');
  await expect(ui.locator('html')).toHaveAttribute('lang', 'en');
});

test('the menu works from the keyboard and shows above the page', async ({ launch, site }) => {
  site.pages.set('/', '<h1>Page</h1>');
  const { app, ui } = await launch({ args: [site.url] });
  await waitForPage(app, (url) => url.startsWith(site.url));
  const topmost = () => app.evaluate(({ BaseWindow }) => {
    const views = BaseWindow.getAllWindows()[0]!.contentView.children as Electron.WebContentsView[];
    return views.at(-1)!.webContents.getURL().split(':')[0];
  });
  expect(await topmost()).toBe('http');
  const button = ui.getByRole('button', { name: 'Menu' });
  await button.focus();
  await ui.keyboard.press('Enter');
  await expect(ui.getByRole('dialog', { name: 'Menu' })).toBeVisible();
  await expect.poll(topmost).toBe('mellow');
  await ui.keyboard.press('Tab');
  await expect(ui.getByRole('button', { name: 'New private window' })).toBeFocused();
  await ui.keyboard.press('Tab');
  await expect(ui.locator('#menu').getByRole('button', { name: 'Spaces' })).toBeFocused();
  await ui.keyboard.press('Tab');
  await expect(ui.locator('#menu').getByRole('button', { name: 'Open tabs' })).toBeFocused();
  await ui.keyboard.press('Tab');
  await expect(ui.getByRole('switch', { name: 'Block ads on 127.0.0.1' })).toBeFocused();
  for (const name of ['Zoom out', 'Zoom 100%. Back to the default', 'Zoom in', 'Split View', 'Full screen (F11)', 'Reading mode', 'Video in a small window', 'Hide parts of the page', 'Own style of the site', 'Find on page', 'Print', 'Save as PDF', 'Save as a picture', 'Developer tools', 'Bookmarks', 'History', 'Downloads', 'Extensions', 'Profiles', 'Import and export', 'Cookies and site data', 'Clear history and site data', 'Settings']) {
    await ui.keyboard.press('Tab');
    await expect(ui.locator('#menu').getByRole('button', { name: name === 'History' ? /^History/ : name, exact: name === 'Zoom in' })).toBeFocused();
  }
  await ui.keyboard.press('Enter');
  await expect(ui.getByLabel('Search settings')).toBeFocused();
  await ui.keyboard.press('Tab');
  await expect(ui.getByRole('tab', { name: 'Look and language' })).toBeFocused();
  await ui.keyboard.press('Tab');
  await expect(ui.getByRole('radio', { name: 'System' })).toBeFocused();
  await ui.keyboard.press('ArrowRight');
  await expect.poll(() => themeSource(app)).toBe('light');
  await expect(ui.getByRole('radio', { name: 'Light', exact: true })).toBeFocused();
  await ui.keyboard.press('Escape');
  await expect(ui.getByRole('group', { name: 'Theme' })).toBeHidden();
  await expect(button).toBeFocused();
  await expect.poll(topmost).toBe('http');
});

test('the menu opens under its button', async ({ launch }) => {
  const { ui } = await launch();
  const button = ui.getByRole('button', { name: 'Menu' });
  await button.click();
  const panel = ui.locator('#menu');
  await panel.evaluate((menu) => Promise.all(menu.getAnimations().map((animation) => animation.finished)));
  const [anchor, box] = [(await button.boundingBox())!, (await panel.boundingBox())!];
  expect(box.y).toBeCloseTo(anchor.y + anchor.height + 8, 0);
  expect(box.x + box.width).toBeCloseTo(anchor.x + anchor.width, 0);
});

for (const isMaximized of [false, true]) test(`a ${isMaximized ? 'maximized' : 'normal'} window that changes while minimized comes back whole`, async ({ launch, site }) => {
  test.skip(process.platform !== 'win32', 'The virtual screen has no window manager to minimize with');
  site.pages.set('/late', '<title>Early</title><h1>Page</h1>');
  const { app, ui } = await launch({ args: [`${site.url}/late`] });
  const late = await waitForPage(app, (url) => url.endsWith('/late'));
  if (isMaximized) await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.maximize());
  const frames = () => app.evaluate(({ BaseWindow }) => {
    const [window] = BaseWindow.getAllWindows();
    const [width = 0, height = 0] = window!.getContentSize();
    return { isMinimized: window!.isMinimized(), isMaximized: window!.isMaximized(), margins: window!.contentView.children.map((view) => [width - view.getBounds().width, height - view.getBounds().height]) };
  });
  await expect.poll(async () => (await frames()).isMaximized).toBe(isMaximized);
  await expect.poll(async () => (await frames()).margins.length).toBe(2);
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.minimize());
  await expect.poll(async () => (await frames()).isMinimized).toBe(true);
  await late.evaluate(() => { document.title = 'Changed while minimized'; });
  await expect(ui.locator('#tabs [aria-current="true"]')).toHaveText('Changed while minimized');
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.restore());
  await expect.poll(async () => (await frames()).isMinimized).toBe(false);
  await ui.waitForTimeout(500);
  const { isMaximized: isStillMaximized, margins: [bar, shown] } = await frames();
  expect(isStillMaximized).toBe(isMaximized);
  expect(Math.max(...bar!)).toBeLessThanOrEqual(2);
  expect(Math.max(...shown!)).toBeLessThanOrEqual(52);
});

test('a layout chosen while the window is minimized is in place when it comes back', async ({ launch, site }) => {
  test.skip(process.platform !== 'win32', 'The virtual screen has no window manager to minimize with');
  site.pages.set('/page', '<title>Page</title><h1>Page</h1>');
  const { app, ui } = await launch({ args: [`${site.url}/page`] });
  await waitForPage(app, (url) => url.endsWith('/page'));
  const top = async () => (await shownPages(app))['/page']?.y;
  await expect.poll(top).toBeGreaterThan(0);
  const before = (await top())!;
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.minimize());
  await expect.poll(() => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.isMinimized())).toBe(true);
  await ui.evaluate(() => mellow.send({ type: 'tune', name: 'density', value: 'roomy' }));
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.restore());
  await expect.poll(top).toBeGreaterThan(before);
});

test('only one instance runs per profile and a second start hands over its address', async ({ launch, site, userData }) => {
  site.pages.set('/second', '<h1>second</h1>');
  const { app } = await launch();
  const { spawn } = await import('node:child_process');
  const executable = await app.evaluate(({ app }) => app.getPath('exe'));
  const second = spawn(executable, ['.', `--user-data-dir=${userData}`, `${site.url}/second`], { stdio: 'ignore' });
  const code = await new Promise((resolve) => second.once('exit', resolve));
  expect(code).toBe(0);
  await waitForPage(app, (url) => url === `${site.url}/second`);
});

for (const theme of ['light', 'dark'] as const) {
  for (const locale of ['pl', 'en-US']) {
    test(`accessibility and layout: ${theme}, ${locale}`, async ({ launch, userData }) => {
      await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ theme }));
      const { app, ui } = await launch({ locale });
      await ui.getByRole('button', { name: 'Menu' }).click();
      await expect(ui.locator('header')).toHaveCSS('background-color', barColor[theme]);
      await ui.locator('#menu').evaluate((menu) => Promise.all(menu.getAnimations().map((animation) => animation.finished)));
      const { violations } = await new AxeBuilder({ page: ui }).setLegacyMode().analyze();
      expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.html)])).toEqual([]);
      expect(await ui.evaluate(() => document.fonts.load('16px "Quicksand Variable"', 'Dvořák').then((faces) => faces.length))).toBe(2);
      const [minWidth, minHeight] = await app.evaluate(({ BaseWindow }) => {
        const window = BaseWindow.getAllWindows()[0]!;
        const minimum = window.getMinimumSize();
        window.setSize(minimum[0]!, minimum[1]!);
        return minimum;
      });
      expect(minWidth! * minHeight!).toBeGreaterThan(0);
      await expect.poll(() => ui.evaluate(() => innerWidth)).toBeLessThanOrEqual(minWidth!);
      const overflow = await ui.evaluate(() => [...document.querySelectorAll('body *')].filter((element) => !element.parentElement!.closest('#menu')).filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && (box.right > innerWidth + 0.5 || box.bottom > innerHeight + 0.5 || box.left < -0.5);
      }).map((element) => element.outerHTML.slice(0, 80)));
      expect(overflow).toEqual([]);
    });
  }
}

test('a window closed just as its interface loads does not fail', async ({ userData }) => {
  const hook = path.join(userData, 'hook.cjs');
  await writeFile(hook, `const { app, BaseWindow } = require('electron');
app.on('web-contents-created', (_event, contents) => contents.once('did-finish-load', () => {
  for (const window of BaseWindow.getAllWindows()) window.destroy();
}));`);
  const program = spawn(electronPath as unknown as string, ['-r', hook, '.', `--user-data-dir=${userData}`, '--lang=en-US']);
  let output = '';
  for (const stream of [program.stdout, program.stderr]) stream.on('data', (chunk) => { output += chunk; });
  await new Promise((resolve) => program.once('exit', resolve));
  expect(output).not.toMatch(/uncaught|TypeError/i);
});
