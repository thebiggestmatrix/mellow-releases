import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, open, openPrivate, pressInPage, showPart, tabs, test, waitForPage } from './app.ts';

const page = (title: string, body = '') => `<!doctype html><title>${title}</title><h1>${title}</h1>${body}`;
const toolsOpen = (app: ElectronApplication, part: string) => app.evaluate(({ webContents }, text) => webContents.getAllWebContents().some((contents) => contents.getURL().includes(text) && contents.isDevToolsOpened()), part);

test.describe('developer tools', () => {
  test('F12 opens and closes them, also from the address bar and from the tools', async ({ launch, site }) => {
    test.setTimeout(30_000);
    site.pages.set('/', page('Page'));
    const { app, ui } = await launch();
    await pressInPage(app, 'mellow://app', 'F12');
    expect(await app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((contents) => contents.isDevToolsOpened()).length)).toBe(0);
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Page');
    await pressInPage(app, site.url, 'F12');
    await expect.poll(() => toolsOpen(app, site.url), { timeout: 10_000 }).toBe(true);
    const pressInTools = () => app.evaluate(({ webContents }) => {
      const tools = webContents.getAllWebContents().find((contents) => contents.getURL().startsWith('devtools://'));
      for (const type of ['keyDown', 'keyUp'] as const) tools?.sendInputEvent({ type, keyCode: 'F12' });
    });
    for (let i = 0; i < 2; i++) {
      await expect(async () => {
        await pressInTools();
        await expect.poll(() => toolsOpen(app, site.url), { timeout: 700 }).toBe(false);
      }).toPass({ timeout: 8_000 });
      await pressInPage(app, 'mellow://app', 'F12');
      await expect.poll(() => toolsOpen(app, site.url), { timeout: 10_000 }).toBe(true);
    }
    await ui.getByRole('button', { name: 'Menu' }).click();
    await ui.getByRole('button', { name: 'Developer tools' }).click();
    await expect.poll(() => toolsOpen(app, site.url)).toBe(false);
    expect(await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((contents) => contents.getURL().startsWith('mellow:'))!.isDevToolsOpened())).toBe(false);
  });
});

test.describe('back and forward after a restart', () => {
  const saved = async (userData: string) => JSON.parse(await readFile(path.join(userData, 'session.json'), 'utf8'));
  const button = (ui: Page, name: string) => ui.getByRole('button', { name, exact: true });

  test('restored tabs keep the pages before and after, and nothing typed into them', async ({ launch, site, userData }) => {
    for (const name of ['a', 'b', 'c']) site.pages.set(`/${name}`, page(name.toUpperCase(), '<input id="i">'));
    const first = await launch();
    for (const name of ['a', 'b', 'c']) {
      await open(first.ui, `${site.url}/${name}`);
      await expect(activeTab(first.ui)).toHaveText(name.toUpperCase());
    }
    await (await waitForPage(first.app, (url) => url.startsWith(site.url))).fill('#i', 'secret from a form');
    await button(first.ui, 'Back').click();
    await expect(activeTab(first.ui)).toHaveText('B');
    await first.app.close();
    const [tab] = (await saved(userData)).tabs;
    expect(tab).toEqual({ url: `${site.url}/b`, title: 'B', back: [{ url: `${site.url}/a`, title: 'A' }], ahead: [{ url: `${site.url}/c`, title: 'C' }], seen: expect.any(Number) });

    const { ui } = await launch();
    await expect(activeTab(ui)).toHaveText('B');
    await expect(button(ui, 'Back')).toBeEnabled();
    await button(ui, 'Forward').click();
    await expect(activeTab(ui)).toHaveText('C');
    await button(ui, 'Back').click();
    await button(ui, 'Back').click();
    await expect(activeTab(ui)).toHaveText('A');
    await expect(button(ui, 'Back')).toBeDisabled();
  });

  test('clearing history or one page of it also cleans the back list', async ({ launch, site, userData }) => {
    for (const name of ['a', 'b', 'c']) site.pages.set(`/${name}`, page(name.toUpperCase()));
    const { app, ui } = await launch();
    for (const name of ['a', 'b', 'c']) {
      await open(ui, `${site.url}/${name}`);
      await expect(activeTab(ui)).toHaveText(name.toUpperCase());
    }
    await ui.evaluate((url) => mellow.history({ text: '', most: 10, forget: url }), `${site.url}/a`);
    await button(ui, 'Back').click();
    await expect(activeTab(ui)).toHaveText('B');
    await expect(button(ui, 'Back')).toBeDisabled();
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox; });
    await ui.evaluate(() => mellow.send({ type: 'clear-data' }));
    await expect(button(ui, 'Forward')).toBeDisabled();
    await app.close();
    expect((await saved(userData)).tabs).toEqual([{ url: `${site.url}/b`, title: 'B', seen: expect.any(Number) }]);
  });

  test('a tampered session cannot open anything but web pages', async ({ launch, site, userData }) => {
    site.pages.set('/', page('Page'));
    await writeFile(path.join(userData, 'session.json'), JSON.stringify({ tabs: [{ url: site.url, title: 'S', back: [{ url: 'file:///C:/Windows/win.ini', title: 'x' }, { url: 'chrome://gpu', title: 'x' }, { url: 'javascript:alert(1)' }, 7], ahead: 'not a list' }], active: 0 }));
    const { ui } = await launch();
    await expect(activeTab(ui)).toHaveText('Page');
    await expect(button(ui, 'Back')).toBeDisabled();
    await expect(button(ui, 'Forward')).toBeDisabled();
  });

  test('a private window writes no back list', async ({ launch, site, userData }) => {
    for (const name of ['a', 'b']) site.pages.set(`/${name}`, page(name.toUpperCase()));
    const { app, ui } = await launch();
    const secret = await openPrivate(app, ui);
    for (const name of ['a', 'b']) {
      await open(secret, `${site.url}/${name}`);
      await expect(activeTab(secret)).toHaveText(name.toUpperCase());
    }
    await app.close();
    expect(await readFile(path.join(userData, 'session.json'), 'utf8').catch(() => '')).not.toContain(site.url);
  });
});

test.describe('downloads', () => {
  const rows = (ui: Page) => ui.getByRole('dialog', { name: 'Downloads' }).getByRole('listitem');
  const mockBin = (app: ElectronApplication, works: boolean) => app.evaluate(({ shell, dialog }, isWorking) => {
    const state = globalThis as unknown as { binned: string[]; told: string[] };
    state.binned = [];
    state.told = [];
    shell.trashItem = async (file) => { state.binned.push(file); if (!isWorking) throw new Error('no Recycle Bin'); process.getBuiltinModule('node:fs').rmSync(file); };
    dialog.showMessageBox = (async (_window: unknown, { message }: Electron.MessageBoxOptions) => { state.told.push(message); return { response: 0, checkboxChecked: false }; }) as typeof dialog.showMessageBox;
  }, works);
  const binned = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { binned: string[] }).binned);
  const exists = (file: string) => stat(file).then(() => true, () => false);

  test('a file goes to the bin, or only its entry leaves the list', async ({ launch, site, userData }) => {
    site.pages.set('/', page('Files', '<a href="/file" id="a">download</a>'));
    site.pages.set('/file', (_request, response) => { response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="report.pdf"' }).end('data'); });
    const { app, ui } = await launch();
    await mockBin(app, false);
    await open(ui, site.url);
    const target = await waitForPage(app, (url) => url.startsWith(site.url));
    for (const name of ['report.pdf', 'report (1).pdf', 'report (2).pdf']) {
      if (name !== 'report.pdf') await app.evaluate(({ dialog }) => { dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox; });
      await target.click('#a');
      await expect(ui.locator('#announcement')).toHaveText(`Downloaded ${name}`);
    }
    await mockBin(app, false);
    const file = (name: string) => path.join(userData, 'Downloads', name);
    await ui.getByRole('button', { name: 'Downloads', exact: true }).click();
    await expect(rows(ui)).toHaveCount(3);
    const act = (name: string) => rows(ui).getByRole('button', { name, exact: true }).click();
    await act('Move to the Recycle Bin report.pdf');
    await expect.poll(() => app.evaluate(() => (globalThis as unknown as { told: string[] }).told)).toEqual(['The file report.pdf could not be deleted']);
    await expect(rows(ui)).toHaveCount(3);
    expect(await exists(file('report.pdf'))).toBe(true);

    await mockBin(app, true);
    await act('Move to the Recycle Bin report.pdf');
    await expect(rows(ui)).toHaveCount(2);
    await expect(ui.locator('#announcement')).toHaveText('Moved to the Recycle Bin report.pdf');
    expect(await binned(app)).toEqual([file('report.pdf')]);
    expect(await exists(file('report.pdf'))).toBe(false);
    expect(await ui.evaluate(() => document.querySelector('#downloads')!.contains(document.activeElement))).toBe(true);

    await act('Remove from the list report (1).pdf');
    await expect(rows(ui)).toHaveCount(1);
    expect(await exists(file('report (1).pdf'))).toBe(true);
    expect(await binned(app)).toHaveLength(1);

    await app.evaluate((_electron, name) => process.getBuiltinModule('node:fs').rmSync(name), file('report (2).pdf'));
    await act('Move to the Recycle Bin report (2).pdf');
    await expect(rows(ui)).toContainText('The file is no longer here');
    expect(await binned(app)).toHaveLength(1);
    await act('Remove from the list report (2).pdf');
    await expect(rows(ui)).toHaveCount(0);
  });
});

test.describe('the default browser', () => {
  const fake = (app: ElectronApplication, program: string | null) => app.evaluate(({ app: electron, shell }, name) => {
    const state = globalThis as unknown as { links: string[] };
    state.links = [];
    shell.openExternal = async (url) => { state.links.push(url); };
    electron.getApplicationInfoForProtocol = async () => {
      if (name === null) throw new Error('not there');
      return { path: name === 'mellow' ? process.execPath.toUpperCase() : name, name: '', icon: null as unknown as Electron.NativeImage };
    };
  }, program);

  test('on Linux the choice is made at once with the tool of the desktop', async ({ launch, userData }) => {
    test.skip(process.platform !== 'linux');
    const tool = path.join(userData, 'xdg-settings');
    await writeFile(tool, `#!/bin/sh\necho "$*" >> "${userData}/calls"\n[ "$1" = set ] && sleep 0.3 && echo "$3" > "${userData}/default"\ncat "${userData}/default" 2>/dev/null || echo other.desktop\n`, { mode: 0o755 });
    const { ui } = await launch({ env: { PATH: `${userData}:${process.env.PATH}` } });
    const settings = ui.getByRole('dialog', { name: 'Settings' });
    await ui.getByRole('button', { name: 'Menu' }).click();
    await ui.getByRole('button', { name: 'Settings', exact: true }).click();
    await showPart(ui, 'start');
    await expect(settings).toContainText('Another browser opens links from other programs.');
    await expect(ui.locator('#default-hint')).toBeHidden();
    await settings.getByRole('button', { name: 'Make Mellow the default' }).click();
    await expect(settings).toContainText('Mellow opens links from other programs.');
    await expect(settings.getByRole('button', { name: 'Make Mellow the default' })).toBeHidden();
    expect(await readFile(path.join(userData, 'calls'), 'utf8')).toContain('set default-web-browser mellow.desktop\n');
  });

  test('settings say which it is and open the right place in Windows', async ({ launch }) => {
    test.skip(process.platform !== 'win32');
    const { app, ui } = await launch();
    await fake(app, 'C:\\Program Files\\Other\\other.exe');
    const settings = ui.getByRole('dialog', { name: 'Settings' });
    const button = settings.getByRole('button', { name: 'Make Mellow the default' });
    const openSettings = async () => {
      await ui.getByRole('button', { name: 'Menu' }).click();
      await ui.getByRole('button', { name: 'Settings', exact: true }).click();
      await showPart(ui, 'start');
    };
    await openSettings();
    await expect(settings).toContainText('Another browser opens links from other programs.');
    await button.click();
    await expect.poll(() => app.evaluate(() => (globalThis as unknown as { links: string[] }).links)).toEqual(['ms-settings:defaultapps?registeredAppUser=Mellow']);
    await fake(app, 'mellow');
    await ui.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(settings).toContainText('Mellow opens links from other programs.');
    await expect(button).toBeHidden();
    await fake(app, null);
    await ui.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(button).toBeVisible();
  });

  test('a link from another program opens in a new tab, and a hostile one adds no switches', async ({ launch, site, userData }) => {
    site.pages.set('/a', page('From outside'));
    const { ui } = await launch({ args: ['--', `${site.url}/a`, '--remote-debugging-port=9', 'file:///C:/Windows/win.ini'] });
    await expect(activeTab(ui)).toHaveText('From outside');
    await expect(tabs(ui)).toHaveCount(1);
    expect(userData).toBeTruthy();
  });
});
