import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import type { RequestListener } from 'node:http';
import path from 'node:path';
import { activeTab, address, open, openPrivate, tabs, test, waitForPage } from './app.ts';

const content = Buffer.alloc(300_000, 'mellow ');
const page = (title: string, body = '') => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${body}`;
const file = (name: string, send: RequestListener = (_request, response) => { response.end(content); }): RequestListener => (request, response) => {
  response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': content.length, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}` });
  send(request, response);
};
const endless: RequestListener = (_request, response) => { response.write(content.subarray(0, 100_000)); };
const button = (ui: Page) => ui.getByRole('button', { name: 'Downloads', exact: true });
const rows = (ui: Page) => ui.getByRole('dialog', { name: 'Downloads' }).getByRole('listitem');
const topmost = (app: ElectronApplication) => app.evaluate(({ BaseWindow }) => (BaseWindow.getAllWindows()[0]!.contentView.children.at(-1) as Electron.WebContentsView).webContents.getURL().split(':')[0]);
const recordShell = (app: ElectronApplication) => app.evaluate(({ shell }) => {
  const state = globalThis as unknown as { opened: string[] };
  state.opened = [];
  shell.openPath = async (target) => { state.opened.push(`open ${target}`); return ''; };
  shell.showItemInFolder = (target) => { state.opened.push(`show ${target}`); };
});
const opened = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened);
const answer = (app: ElectronApplication, response: number) => app.evaluate(({ dialog }, button) => {
  const state = globalThis as unknown as { questions: string[] };
  state.questions ??= [];
  dialog.showMessageBox = (async (_window: unknown, { message }: Electron.MessageBoxOptions) => { state.questions.push(message); return { response: button, checkboxChecked: false }; }) as typeof dialog.showMessageBox;
  dialog.showMessageBoxSync = ((_window: unknown, { message }: Electron.MessageBoxSyncOptions) => { state.questions.push(message); return button; }) as typeof dialog.showMessageBoxSync;
}, response);
const questions = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { questions: string[] }).questions);

test('a download saves the exact file, never overwrites and can be opened or shown', async ({ launch, site, userData }) => {
  const folder = path.join(userData, 'Downloads');
  await writeFile(path.join(folder, 'report.pdf'), 'old');
  site.pages.set('/', page('Files', '<a href="/report" id="a">download</a>'));
  site.pages.set('/report', file('report.pdf'));
  const { app, ui } = await launch();
  await recordShell(app);
  await expect(button(ui)).toBeHidden();
  await open(ui, site.url);
  const target = await waitForPage(app, (url) => url.startsWith(site.url));
  await target.click('#a');
  await expect(ui.getByRole('status')).toHaveText('Downloaded report (1).pdf');
  await expect(button(ui).locator('img[src="logo/downloaded.svg"]')).toBeVisible();
  const saved = await readFile(path.join(folder, 'report (1).pdf'));
  expect(createHash('sha256').update(saved).digest('hex')).toBe(createHash('sha256').update(content).digest('hex'));
  expect(await readFile(path.join(folder, 'report.pdf'), 'utf8')).toBe('old');
  expect((await readdir(folder)).sort()).toEqual(['report (1).pdf', 'report.pdf']);

  await button(ui).click();
  await expect.poll(() => topmost(app)).toBe('mellow');
  await expect(rows(ui)).toHaveCount(1);
  await expect(rows(ui).locator('img[src="logo/downloaded.svg"]')).toBeVisible();
  await rows(ui).getByRole('button', { name: 'Open report (1).pdf' }).click();
  await rows(ui).getByRole('button', { name: 'Show in folder report (1).pdf' }).click();
  expect(await opened(app)).toEqual([`open ${path.join(folder, 'report (1).pdf')}`, `show ${path.join(folder, 'report (1).pdf')}`]);
  await rm(path.join(folder, 'report (1).pdf'));
  await rows(ui).getByRole('button', { name: 'Open report (1).pdf' }).click();
  await expect(rows(ui)).toContainText('The file is no longer here');
  expect(await opened(app)).toHaveLength(2);
});

test('a file that can run a program is opened only after a question that names its source', async ({ launch, site }) => {
  site.pages.set('/', page('Files', '<a href="/file" id="a">download</a>'));
  site.pages.set('/file', file('invoice.pdf.exe'));
  const { app, ui } = await launch();
  await recordShell(app);
  await answer(app, 1);
  await open(ui, site.url);
  await (await waitForPage(app, (url) => url.startsWith(site.url))).click('#a');
  await expect(ui.getByRole('status')).toHaveText('Downloaded invoice.pdf.exe');
  await button(ui).click();
  await rows(ui).getByRole('button', { name: 'Open invoice.pdf.exe' }).click();
  await expect.poll(() => questions(app)).toEqual(['Open invoice.pdf.exe?']);
  expect(await opened(app)).toEqual([]);
  await answer(app, 0);
  await rows(ui).getByRole('button', { name: 'Open invoice.pdf.exe' }).click();
  await expect.poll(() => opened(app)).toHaveLength(1);
});

test('progress is shown and cancelling removes the unfinished file', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Files', '<a href="/large" id="a">download</a>'));
  site.pages.set('/large', file('large.zip', endless));
  const { app, ui } = await launch();
  await open(ui, site.url);
  await (await waitForPage(app, (url) => url.startsWith(site.url))).click('#a');
  await button(ui).click();
  await expect(rows(ui)).toContainText('97.7 kB / 293 kB');
  const progress = rows(ui).getByRole('progressbar');
  expect(await progress.evaluate((bar: HTMLProgressElement) => bar.value / bar.max)).toBeCloseTo(1 / 3, 1);
  await expect(button(ui).locator('img')).toBeHidden();
  expect((await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html])).toEqual([]);
  await rows(ui).getByRole('button', { name: 'Cancel download large.zip' }).click();
  await expect(rows(ui)).toHaveCount(0);
  await expect(button(ui)).toBeHidden();
  await expect.poll(() => topmost(app)).toBe('http');
  await expect.poll(() => readdir(path.join(userData, 'Downloads'))).toEqual([]);
});

test('a broken download says so and can be tried again', async ({ launch, site, userData }) => {
  let healthy = false;
  site.pages.set('/', page('Files', '<a href="/file" id="a">download</a>'));
  site.pages.set('/file', file('file.bin', (_request, response) => {
    if (healthy) return void response.end(content);
    response.write(content.subarray(0, 100_000));
    setTimeout(() => response.destroy(), 200);
  }));
  const { app, ui } = await launch();
  await open(ui, site.url);
  await (await waitForPage(app, (url) => url.startsWith(site.url))).click('#a');
  await button(ui).click();
  await expect(rows(ui)).toContainText('Download failed');
  healthy = true;
  await rows(ui).getByRole('button', { name: 'Download again file.bin' }).click();
  await expect(rows(ui).locator('img[src="logo/downloaded.svg"]')).toBeVisible();
  await expect(rows(ui)).toHaveCount(1);
  expect((await readFile(path.join(userData, 'Downloads', 'file.bin'))).equals(content)).toBe(true);
});

test('hostile names stay in the folder and keep the mark of an internet file', async ({ launch, site, userData }) => {
  const names = ['..\\..\\..\\evil.exe', '../../evil.bat', 'CON.txt', 'shortcut.lnk', 'fact\u202Egpj.exe', `${'d'.repeat(400)}.pdf`, 'a:stream.exe'];
  names.forEach((name, index) => site.pages.set(`/${index}`, file(name)));
  site.pages.set('/', page('Files', names.map((_, index) => `<a href="/${index}" id="a${index}">${index}</a>`).join('')));
  const { app, ui } = await launch();
  await open(ui, site.url);
  const target = await waitForPage(app, (url) => url.startsWith(site.url));
  for (let index = 0; index < names.length; index++) await target.click(`#a${index}`);
  const folder = path.join(userData, 'Downloads');
  await button(ui).click();
  await expect(rows(ui).locator('img[src="logo/downloaded.svg"]:visible')).toHaveCount(names.length);
  const saved = await readdir(folder);
  expect(saved).toHaveLength(names.length);
  expect(saved.join()).not.toMatch(process.platform === 'win32' ? /[\u202A-\u202E]|\.lnk/ : /[\u202A-\u202E]/);
  if (process.platform === 'win32') for (const name of saved) expect(await readFile(`${path.join(folder, name)}:Zone.Identifier`, 'utf8')).toContain('ZoneId=3');
  expect((await readdir(userData)).filter((name) => name.includes('evil'))).toEqual([]);
});

test('a page cannot flood the disk: after one file it needs a click or consent', async ({ launch, site, userData }) => {
  for (let index = 0; index < 6; index++) site.pages.set(`/${index}`, file(`${index}.bin`));
  site.pages.set('/', page('Flood'));
  const { app, ui } = await launch();
  await answer(app, 1);
  await open(ui, site.url);
  const target = await waitForPage(app, (url) => url.startsWith(site.url));
  const start = (index: number) => app.evaluate(({ webContents }, [url, id]) => webContents.getAllWebContents().find((contents) => contents.getURL().startsWith(url as string))!.executeJavaScript(`{ const link = document.createElement('a'); link.href = '/${id}'; link.download = ''; document.body.append(link); link.click(); }`), [site.url, index]);
  for (const index of [0, 1, 2]) { await start(index); await target.waitForTimeout(250); }
  expect(await readdir(path.join(userData, 'Downloads'))).toEqual(['0.bin']);
  expect(await questions(app)).toEqual([`${new URL(site.url).host} wants to download another file.`]);
  await target.evaluate(() => { document.body.innerHTML = '<a href="/3" id="a">click</a>'; });
  await target.click('#a');
  await expect.poll(() => readdir(path.join(userData, 'Downloads'))).toEqual(['0.bin', '3.bin']);
  await expect(button(ui).locator('img')).toBeVisible();
});

test('an unwanted file is not written while the question is still open', async ({ launch, site, userData }) => {
  for (const index of [0, 1]) site.pages.set(`/${index}`, file(`${index}.bin`));
  site.pages.set('/', page('Flood', '<script>for (const id of [0, 1, 2]) setTimeout(() => { const link = document.createElement("a"); link.href = id === 2 ? URL.createObjectURL(new Blob(["from memory"])) : "/" + id; link.download = id === 2 ? "2.bin" : ""; document.body.append(link); link.click(); }, id * 200)</script>'));
  const { app, ui } = await launch();
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (() => new Promise((resolve) => { (globalThis as unknown as { reply: (response: number) => void }).reply = (response) => resolve({ response, checkboxChecked: false }); })) as unknown as typeof dialog.showMessageBox;
  });
  const reply = (response: number) => app.evaluate((_electron, answer) => (globalThis as unknown as { reply: (response: number) => void }).reply(answer), response);
  await open(ui, site.url);
  await expect(ui.getByRole('status')).toHaveText('Downloaded 0.bin');
  await ui.waitForTimeout(1000);
  expect(await readdir(path.join(userData, 'Downloads'))).toEqual(['0.bin']);
  await reply(0);
  await expect.poll(() => readdir(path.join(userData, 'Downloads'))).toEqual(['0.bin', '1.bin', '2.bin']);
  await expect(button(ui).locator('img')).toBeVisible();
});

test('a link that only downloads leaves no empty tab behind', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Files', '<a href="/file" target="_blank" id="a">download</a>'));
  site.pages.set('/file', file('file.bin'));
  const { app, ui } = await launch();
  await answer(app, 0);
  await open(ui, `${site.url}/file`);
  await expect(ui.getByRole('status')).toHaveText('Downloaded file.bin');
  await expect(tabs(ui)).toHaveText(['New tab']);
  await expect(address(ui)).toHaveValue('');
  await open(ui, site.url);
  await (await waitForPage(app, (url) => url.startsWith(site.url))).click('#a');
  await expect(ui.getByRole('status')).toHaveText('Downloaded file (1).bin');
  await expect(tabs(ui)).toHaveText(['Files']);
  await expect(activeTab(ui)).toHaveText('Files');
  expect(await readdir(path.join(userData, 'Downloads'))).toEqual(['file (1).bin', 'file.bin']);
  expect(await questions(app)).toEqual(['file.bin is already in the download folder']);
});

test('private downloads are listed only there and do not record where the file came from', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Files', '<a href="/confidential" id="a">download</a>'));
  site.pages.set('/confidential', file('confidential.exe'));
  const { app, ui } = await launch();
  const hidden = await openPrivate(app, ui);
  await open(hidden, site.url);
  await (await waitForPage(app, (url) => url.startsWith(site.url))).click('#a');
  await expect(hidden.getByRole('status')).toHaveText('Downloaded confidential.exe');
  await expect(button(ui)).toBeHidden();
  if (process.platform === 'win32') {
    await expect.poll(() => readFile(`${path.join(userData, 'Downloads', 'confidential.exe')}:Zone.Identifier`, 'utf8')).toBe('[ZoneTransfer]\r\nZoneId=3\r\n');
  }
});

test('closing the window during a download asks first', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Files', '<a href="/large" id="a">download</a>'));
  site.pages.set('/large', file('large.zip', endless));
  const { app, ui } = await launch();
  await open(ui, site.url);
  await (await waitForPage(app, (url) => url.startsWith(site.url))).click('#a');
  await expect(button(ui)).toBeVisible();
  await answer(app, 1);
  const close = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.close());
  await close();
  await expect.poll(() => questions(app)).toEqual(['Stop downloading?']);
  await expect(tabs(ui)).toHaveText(['Files']);
  await answer(app, 0);
  const closed = app.waitForEvent('close');
  await close().catch(() => undefined);
  await closed;
  await expect.poll(() => readdir(path.join(userData, 'Downloads'))).toEqual([]);
});

test('closing the tab does not stop its download', async ({ launch, site, userData }) => {
  let finish = () => {};
  site.pages.set('/', page('Files', '<a href="/file" id="a">download</a>'));
  site.pages.set('/file', file('file.bin', (_request, response) => {
    response.write(content.subarray(0, 100_000));
    finish = () => response.end(content.subarray(100_000));
  }));
  const { app, ui } = await launch();
  await open(ui, site.url);
  await (await waitForPage(app, (url) => url.startsWith(site.url))).click('#a');
  await expect(button(ui)).toBeVisible();
  await ui.locator('#new-tab').click();
  await ui.getByRole('button', { name: 'Close tab Files' }).dispatchEvent('click');
  await expect(tabs(ui)).toHaveCount(1);
  finish();
  await expect(ui.getByRole('status')).toHaveText('Downloaded file.bin');
  expect((await readFile(path.join(userData, 'Downloads', 'file.bin'))).equals(content)).toBe(true);
});

test('files saved from the context menu never ask for consent', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Menu', '<a href="/page">link</a><img src="/cat.svg" width="80" height="80">'));
  site.pages.set('/page', page('Saved'));
  site.pages.set('/cat.svg', (_request, response) => { response.setHeader('content-type', 'image/svg+xml'); response.end('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"/>'); });
  const { app, ui } = await launch();
  await answer(app, 0);
  await app.evaluate(({ Menu }) => {
    const original = Menu.buildFromTemplate;
    Menu.buildFromTemplate = (template) => {
      const menu = original(template);
      menu.popup = () => { (globalThis as unknown as { menu: Electron.Menu }).menu = menu; };
      return menu;
    };
  });
  const choose = (label: string) => expect.poll(() => app.evaluate((_electron, name) => {
    const state = globalThis as unknown as { menu?: Electron.Menu };
    const item = state.menu?.items.find((other) => other.label === name);
    item?.click();
    if (item) state.menu = undefined;
    return item !== undefined;
  }, label)).toBe(true);
  await open(ui, site.url);
  const target = await waitForPage(app, (url) => url.startsWith(site.url));
  for (const [selector, label] of [['img', 'Download image'], ['a', 'Download linked file'], ['img', 'Download image']] as const) {
    await target.click(selector, { button: 'right' });
    await choose(label);
    await target.waitForTimeout(200);
  }
  await expect.poll(() => readdir(path.join(userData, 'Downloads'))).toEqual(['cat (1).svg', 'cat.svg', expect.stringMatching(/^page(\.html?)?$/)]);
  await expect(button(ui).locator('img')).toBeVisible();
  expect(await questions(app)).toEqual(['cat.svg is already in the download folder']);
  await expect(tabs(ui)).toHaveText(['Menu']);
});

test('a broken download left behind does not leave half a file after closing', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Files', '<a href="/file" id="a">download</a>'));
  site.pages.set('/file', file('file.bin', (_request, response) => {
    response.write(content.subarray(0, 100_000));
    setTimeout(() => response.destroy(), 200);
  }));
  const { app, ui } = await launch();
  await open(ui, site.url);
  await (await waitForPage(app, (url) => url.startsWith(site.url))).click('#a');
  await button(ui).click();
  await expect(rows(ui)).toContainText('Download failed');
  await answer(app, 1);
  await app.close();
  expect(await readdir(path.join(userData, 'Downloads'))).toEqual([]);
});
