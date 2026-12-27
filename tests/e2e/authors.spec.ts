import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { crx, id, spki, author, zip } from '../crx-file.ts';
import { open, showPart, test, waitForPage } from './app.ts';

type Net = { bodies: Record<string, { status?: number; body: string }>; asked: string[] };

const dark = 'eimadpbcbfnmbkopoojfekhnkhdbieeh';
const proton = 'ghmbeldphafepmbegfdlkpapadhbakde';
const listAddress = 'https://api.github.com/repos/darkreader/darkreader/releases?per_page=50';
const fileAddress = 'https://github.com/darkreader/darkreader/releases/download/x/darkreader-chrome-mv3.zip';
const picture = await readFile('mellow-logo/png/icon-32.png');
const manifest = { manifest_version: 3, name: 'Night', version: '1.0', icons: { 32: 'i.png' }, action: {}, permissions: ['storage'], host_permissions: ['http://127.0.0.1/*'], content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['c.js'] }] };
const script = 'chrome.storage.local.get({ runs: 0 }).then(({ runs }) => { document.documentElement.dataset.runs = runs; document.documentElement.dataset.version = chrome.runtime.getManifest().version; chrome.storage.local.set({ runs: runs + 1 }); });';
const pack = (change: object = {}) => zip(Object.entries({ 'manifest.json': JSON.stringify({ ...manifest, ...change }), 'i.png': picture, 'c.js': script }).map(([name, data]) => ({ name, data })));
const releases = (version: string, file: Buffer, change: object = {}) => JSON.stringify([{ tag_name: `v${version}`, draft: false, prerelease: false, assets: [{ name: 'darkreader-chrome-mv3.zip', digest: `sha256:${createHash('sha256').update(file).digest('hex')}`, browser_download_url: fileAddress, ...change }] }]);

const serve = (app: ElectronApplication, bodies: Net['bodies']) => app.evaluate(({ session }, given) => {
  const net = globalThis as unknown as Net;
  const isNew = !net.bodies;
  net.bodies = given;
  net.asked ??= [];
  if (!isNew) return;
  session.fromPartition('mellow-service').protocol.handle('https', (request) => {
    net.asked.push(request.url);
    const found = net.bodies[request.url] ?? net.bodies[new URL(request.url).hostname];
    return found ? new Response(Buffer.from(found.body, 'base64'), { status: found.status ?? 200 }) : new Response(null, { status: 404 });
  });
}, bodies);
const publish = (app: ElectronApplication, version: string, file = pack({ version }), change: object = {}) =>
  serve(app, { [listAddress]: { body: Buffer.from(releases(version, file, change)).toString('base64') }, [fileAddress]: { body: file.toString('base64') } });
const asked = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as Net).asked);
const answer = (app: ElectronApplication, ...buttons: number[]) => app.evaluate(({ dialog }, given) => {
  const shown = ((globalThis as unknown as { dialogs: string[] }).dialogs = []) as string[];
  dialog.showMessageBox = (async (_window: unknown, { message, detail }: Electron.MessageBoxOptions) => {
    shown.push(`${message}\n${detail}`);
    return { response: given[shown.length - 1] ?? given.at(-1)!, checkboxChecked: false };
  }) as typeof dialog.showMessageBox;
}, buttons);
const dialogs = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { dialogs: string[] }).dialogs);
const choose = (app: ElectronApplication, file: string | null) => app.evaluate(({ dialog }, given) => {
  dialog.showOpenDialog = (async () => ({ canceled: !given, filePaths: given ? [given] : [] })) as typeof dialog.showOpenDialog;
}, file);
const openPanel = async (ui: Page) => {
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.getByRole('button', { name: 'Extensions' }).click();
  await expect(ui.locator('#extensions')).toBeVisible();
};
const rows = (ui: Page) => ui.locator('#extensions > ul > li');
const button = (ui: Page) => ui.locator('#extension-buttons button');
const saved = async (userData: string) => JSON.parse(await readFile(path.join(userData, 'extensions.json'), 'utf8')) as { items: { id: string; version: string; waiting: string | null; fromFile?: true }[]; checked: number };
const seen = async (app: ElectronApplication, ui: Page, url: string) => {
  await open(ui, url);
  const page = await waitForPage(app, (each) => each === url);
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.runs)).toBeDefined();
  return page.evaluate(() => ({ ...document.documentElement.dataset }));
};

test('an extension comes straight from its author, keeps its store identity and never touches Google', async ({ launch, site, userData }) => {
  site.pages.set('/a', '<title>A</title>');
  site.pages.set('/b', '<title>B</title>');
  const { app, ui } = await launch();
  await publish(app, '1.0');
  await answer(app, 1);
  await openPanel(ui);
  const add = ui.getByRole('button', { name: 'Add Dark Reader' });
  await add.click();
  await expect.poll(async () => (await dialogs(app)).length).toBe(1);
  const [question] = await dialogs(app);
  for (const part of ['Add Night?', 'Official extension. Publisher: Alexander Shutau (darkreader.org)', 'Source: github.com/darkreader/darkreader', 'The file checksum', dark, 'on: 127.0.0.1']) expect(question).toContain(part);
  expect(existsSync(path.join(userData, 'extensions'))).toBe(false);
  await expect(rows(ui)).toHaveCount(0);

  await answer(app, 0);
  await add.click();
  await expect(rows(ui)).toContainText('Night');
  await expect(rows(ui).locator('.note')).toBeEmpty();
  await expect(rows(ui).getByRole('button', { name: 'Author’s files: Night' })).toBeVisible();
  await expect(rows(ui).getByRole('button', { name: /Chrome Web Store/ })).toHaveCount(0);
  await ui.keyboard.press('Escape');
  expect(await seen(app, ui, `${site.url}/a`)).toMatchObject({ runs: '0', version: '1.0' });
  expect(await app.evaluate(({ session }) => session.fromPartition('persist:web').extensions.getAllExtensions().map((each) => each.id))).toEqual([dark]);
  expect([...new Set((await asked(app)).map((url) => new URL(url).hostname))].sort()).toEqual(['api.github.com', 'github.com']);
  expect(JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8')).webStore ?? 'off').toBe('off');
  await app.close();

  const again = await launch();
  await expect(button(again.ui)).toHaveCount(1);
  expect(Number((await seen(again.app, again.ui, `${site.url}/b`)).runs)).toBeGreaterThan(0);
});

for (const [name, change, reason] of [
  ['was swapped', { digest: `sha256:${'0'.repeat(64)}` }, 'differs from what its author published'],
  ['has no checksum', { digest: null }, 'The author does not offer a file'],
  ['lies on another site', { browser_download_url: 'https://example.com/darkreader-chrome-mv3.zip' }, 'The author does not offer a file'],
  ['is a preview', { name: 'darkreader-chrome.zip' }, 'The author does not offer a file'],
] as const) {
  test(`an author's file that ${name} is refused`, async ({ launch, userData }) => {
    const { app, ui } = await launch();
    await publish(app, '1.0', pack(), change);
    await answer(app, 0);
    await ui.evaluate((each) => mellow.extensions({ type: 'install', id: each }), dark);
    expect((await dialogs(app)).at(-1)).toContain(reason);
    expect(await asked(app)).not.toContain('https://example.com/darkreader-chrome-mv3.zip');
    expect(existsSync(path.join(userData, 'extensions'))).toBe(false);
    await expect(button(ui)).toHaveCount(0);
  });
}

test('GitHub that does not answer is a problem with the connection, not with the file', async ({ launch }) => {
  const { app, ui } = await launch();
  await serve(app, { [listAddress]: { status: 403, body: '' } });
  await answer(app, 0);
  await ui.evaluate((each) => mellow.extensions({ type: 'install', id: each }), dark);
  expect((await dialogs(app)).at(-1)).toContain('Check your internet connection');
});

const hookSource = 'const wait = globalThis.setTimeout; globalThis.setTimeout = (run, time, ...rest) => (time === 60000 ? ((globalThis.checkNow = run), 0) : wait(run, time, ...rest));';
const checkNow = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { checkNow(): void }).checkNow());

test('an extension added from the store earlier moves to its author with its data, and Google is not asked', async ({ launch, site, userData }) => {
  site.pages.set('/a', '<title>A</title>');
  site.pages.set('/b', '<title>B</title>');
  const hook = path.join(userData, 'hook.cjs');
  await writeFile(hook, hookSource);
  const first = await launch({ hook });
  await publish(first.app, '1.0');
  await answer(first.app, 0);
  await first.ui.evaluate((each) => mellow.extensions({ type: 'install', id: each }), dark);
  expect(await seen(first.app, first.ui, `${site.url}/a`)).toMatchObject({ runs: '0' });
  await first.app.close();
  expect((await saved(userData)).items[0]).not.toHaveProperty('fromFile');

  const second = await launch({ hook });
  await publish(second.app, '1.1');
  await checkNow(second.app);
  await expect.poll(async () => (await saved(userData)).items[0]!.version).toBe('1.1');
  const before = (await asked(second.app)).length;
  expect((await asked(second.app)).every((url) => new URL(url).hostname.endsWith('github.com'))).toBe(true);
  await checkNow(second.app);
  await second.ui.waitForTimeout(200);
  expect((await asked(second.app)).length).toBe(before);
  await second.app.close();

  await writeFile(path.join(userData, 'extensions.json'), JSON.stringify({ ...(await saved(userData)), checked: 0 }));
  const third = await launch({ hook });
  const moved = await seen(third.app, third.ui, `${site.url}/b`);
  expect(Number(moved.runs)).toBeGreaterThan(0);
  expect(moved.version).toBe('1.1');
  await publish(third.app, '2.0', pack({ version: '2.0', host_permissions: ['<all_urls>'] }));
  await checkNow(third.app);
  await expect.poll(async () => (await saved(userData)).items[0]!.waiting).toBe('2.0');
  expect((await saved(userData)).items[0]!.version).toBe('1.1');
});

test('the Chrome store works only after consent, and switched off it is never asked', async ({ launch, userData }) => {
  const hook = path.join(userData, 'hook.cjs');
  await writeFile(hook, hookSource);
  const { app, ui } = await launch({ hook });
  const shop = { 'clients2.google.com': { body: crx(pack()).toString('base64') } };
  await serve(app, shop);
  const install = () => ui.evaluate((each) => mellow.extensions({ type: 'install', id: each }), id);
  const setting = () => ui.locator('#settings input[name=webStore]:checked').inputValue();

  await answer(app, 1);
  await install();
  expect(await dialogs(app)).toHaveLength(1);
  for (const part of ['Turn on the Chrome Web Store?', 'belongs to Google', '3.3', 'Once a day']) expect((await dialogs(app))[0]).toContain(part);
  expect(await asked(app)).toEqual([]);
  expect(await setting()).toBe('off');

  await answer(app, 0);
  await install();
  expect((await dialogs(app)).map((text) => text.split('\n')[0])).toEqual(['Turn on the Chrome Web Store?', 'Add Night?']);
  await expect(button(ui)).toHaveCount(1);
  expect(await setting()).toBe('on');

  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.getByRole('button', { name: 'Settings', exact: true }).click();
  await showPart(ui, 'pages');
  await ui.getByRole('group', { name: 'Chrome Web Store' }).getByRole('radio', { name: 'Off' }).check();
  await expect.poll(async () => JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8')).webStore).toBe('off');
  await ui.keyboard.press('Escape');
  await openPanel(ui);
  await expect(rows(ui).locator('.note')).toContainText('the Chrome Web Store is off');
  const count = (await asked(app)).length;
  await checkNow(app);
  await ui.waitForTimeout(300);
  expect((await asked(app)).length).toBe(count);
  expect((await saved(userData)).checked).toBe(0);

  await app.close();
  const again = await launch();
  await expect(button(again.ui)).toHaveCount(1);
  expect(await again.ui.locator('#settings input[name=webStore]:checked').inputValue()).toBe('off');
});

test('someone who already had extensions from the store keeps their updates', async ({ launch, userData }) => {
  await writeFile(path.join(userData, 'extensions.json'), JSON.stringify({ items: [{ id, version: '1.0', on: false, waiting: null }], checked: 0 }));
  const { ui } = await launch();
  expect(await ui.locator('#settings input[name=webStore]:checked').inputValue()).toBe('on');
});

test('an extension is added from a file, replaced by a newer one with its data, and never updated by itself', async ({ launch, site, userData }) => {
  site.pages.set('/a', '<title>A</title>');
  site.pages.set('/b', '<title>B</title>');
  const hook = path.join(userData, 'hook.cjs');
  await writeFile(hook, hookSource);
  const { app, ui } = await launch({ hook });
  await serve(app, {});
  await answer(app, 0);
  await openPanel(ui);
  const add = ui.getByRole('button', { name: 'Add from a file' });
  await expect(add).toBeFocused();
  await choose(app, null);
  await add.click();
  await expect(rows(ui)).toHaveCount(0);
  expect(await dialogs(app)).toEqual([]);

  const file = path.join(userData, 'my package.zip');
  await writeFile(file, pack());
  await choose(app, file);
  await add.click();
  await expect(rows(ui)).toContainText('Night');
  const [question] = await dialogs(app);
  for (const part of ['Add Night?', 'the file “my package.zip”', 'does not know who made it', 'on: 127.0.0.1']) expect(question).toContain(part);
  expect(question).not.toContain('Official');
  expect(question).not.toContain('It will replace');
  await expect(rows(ui).locator('.note')).toHaveText('Added from a file. Add a newer version from a file too.');
  await expect(rows(ui).locator('.link')).toHaveCount(0);
  await ui.keyboard.press('Escape');
  expect(await seen(app, ui, `${site.url}/a`)).toMatchObject({ runs: '0', version: '1.0' });

  await writeFile(file, pack({ version: '1.1' }));
  await openPanel(ui);
  await add.click();
  await expect(rows(ui)).toContainText('1.1');
  await expect(rows(ui)).toHaveCount(1);
  expect((await dialogs(app)).at(-1)).toContain('It will replace version 1.0');
  await ui.keyboard.press('Escape');
  expect(await seen(app, ui, `${site.url}/b`)).toMatchObject({ runs: '1', version: '1.1' });
  await checkNow(app);
  await ui.waitForTimeout(200);
  expect(await asked(app)).toEqual([]);
  expect((await saved(userData)).items).toMatchObject([{ version: '1.1', fromFile: true }]);
  await app.close();

  const again = await launch();
  await openPanel(again.ui);
  await expect(rows(again.ui).locator('.note')).toContainText('Added from a file');
});

test('a signed file proves who it belongs to', async ({ launch, userData }) => {
  const { app, ui } = await launch();
  await answer(app, 0);
  const file = path.join(userData, 'signed.crx');
  await writeFile(file, crx(pack()));
  await choose(app, file);
  await ui.evaluate(() => mellow.extensions({ type: 'install-file' }));
  await expect(button(ui)).toHaveCount(1);
  expect((await dialogs(app))[0]).toContain('The signature matches');
  expect((await saved(userData)).items).toMatchObject([{ id, fromFile: true }]);

  const fake = path.join(userData, 'fake.zip');
  await writeFile(fake, pack({ key: spki(author).toString('base64'), version: '9.0' }));
  await choose(app, fake);
  await answer(app, 0);
  await ui.evaluate(() => mellow.extensions({ type: 'install-file' }));
  expect((await dialogs(app))[0]).toContain('remove it first');
  expect((await saved(userData)).items).toMatchObject([{ id, version: '1.0' }]);
  await writeFile(file, crx(pack({ version: '1.1' })));
  await choose(app, file);
  await answer(app, 0);
  await ui.evaluate(() => mellow.extensions({ type: 'install-file' }));
  expect((await saved(userData)).items).toMatchObject([{ id, version: '1.1' }]);
});

test('a file cannot pretend to be a known or already added extension', async ({ launch, userData }) => {
  const { app, ui } = await launch();
  const file = path.join(userData, 'fake.zip');
  await choose(app, file);
  const officials = JSON.stringify(Object.fromEntries([...(await readFile('src/shared/officials.ts', 'utf8')).matchAll(/name: '([^']+)'[^}]*?key: '([^']+)'/g)].map(([, name, key]) => [name, key])));
  const key = (JSON.parse(officials) as Record<string, string>)['Dark Reader']!;
  const tryFile = async (body: Buffer) => {
    await writeFile(file, body);
    await answer(app, 0);
    await ui.evaluate(() => mellow.extensions({ type: 'install-file' }));
    return dialogs(app);
  };
  expect((await tryFile(pack({ key, name: 'Dark Reader' }))).map((text) => text.split('\n')[1])).toEqual([expect.stringContaining('Mellow downloads this extension itself')]);
  await expect(button(ui)).toHaveCount(0);

  await serve(app, { 'clients2.google.com': { body: crx(pack()).toString('base64') } });
  await ui.evaluate((each) => mellow.extensions({ type: 'install', id: each }), id);
  await expect(button(ui)).toHaveCount(1);
  const fake = await tryFile(pack({ key: spki(author).toString('base64'), version: '9.0' }));
  expect(fake).toHaveLength(1);
  expect(fake[0]).toContain('remove it first');
  expect((await saved(userData)).items).toMatchObject([{ id, version: '1.0' }]);
});

for (const [name, body, reason] of [
  ['has no extension inside', zip([{ name: 'folder/manifest.json', data: '{}' }]), 'There is no extension'],
  ['is not an archive', Buffer.from('text'), 'There is no extension'],
  ['is damaged', pack().subarray(0, 300), 'damaged'],
  ['writes outside its folder', zip([{ name: 'manifest.json', data: JSON.stringify(manifest) }, { name: '../../evil.js', data: 'x' }]), 'damaged'],
  ['is an old format', pack({ manifest_version: 2 }), 'Manifest V2'],
  ['has a changed signature', crx(pack({ version: '2.0' }), { signedArchive: pack() }), 'damaged'],
] as const) {
  test(`a file that ${name} is refused with a reason`, async ({ launch, userData }) => {
    const { app, ui } = await launch();
    const file = path.join(userData, 'x.zip');
    await writeFile(file, body);
    await choose(app, file);
    await answer(app, 0);
    await ui.evaluate(() => mellow.extensions({ type: 'install-file' }));
    const shown = await dialogs(app);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toContain('The extension was not added');
    expect(shown[0]).toContain(reason);
    expect(existsSync(path.join(userData, 'extensions'))).toBe(false);
    expect(existsSync(path.join(userData, '..', 'evil.js'))).toBe(false);
  });
}

test('adding from a file and from the store is closed to private windows and pages', async ({ launch }) => {
  const { app, ui } = await launch();
  await answer(app, 0);
  await choose(app, 'C:/not-there/any.zip');
  await ui.evaluate(() => mellow.extensions({ type: 'install-file' }));
  expect((await dialogs(app))[0]).toContain('was not added');
  const waiting = app.waitForEvent('window');
  await ui.evaluate(() => mellow.send({ type: 'new-private-window' }));
  const hidden = await waiting;
  await hidden.locator('body[data-ready]').waitFor();
  const count = (await dialogs(app)).length;
  expect(await hidden.evaluate(() => mellow.extensions({ type: 'install-file' }))).toBeNull();
  expect((await dialogs(app)).length).toBe(count);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the panel with popular extensions is readable: ${colorScheme}`, async ({ launch, userData }) => {
    await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ theme: colorScheme }));
    const { app, ui } = await launch();
    await publish(app, '1.0');
    await answer(app, 0);
    await ui.evaluate((each) => mellow.extensions({ type: 'install', id: each }), dark);
    await openPanel(ui);
    await expect(ui.locator('#suggested-extensions li')).toHaveCount(5);
    await expect(ui.locator(`#suggested-extensions [data-id='${proton}']`)).toBeVisible();
    await expect(ui.locator('#add-from-file')).toBeInViewport();
    await ui.locator('#extensions').evaluate((panel) => Promise.all(panel.getAnimations().map((animation) => animation.finished)));
    if (process.env.PICTURES) await ui.screenshot({ path: `${process.env.PICTURES}/panel-${colorScheme}.png` });
    const { violations } = await new AxeBuilder({ page: ui }).setLegacyMode().include('#extensions').analyze();
    expect(violations.map((each) => [each.id, each.nodes.map((node) => node.html.slice(0, 90))])).toEqual([]);
  });
}
