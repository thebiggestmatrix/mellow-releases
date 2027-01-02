import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { openPrivate, showPart, test } from './app.ts';

const page = (name: string, folder?: string[]) => ({ url: `http://${name}.test/`, title: name, favicon: '', ...(folder && { folder }) });
const computer = async (userData: string, name: string, bookmarks: unknown[], settings = {}) => {
  const dir = path.join(userData, name);
  await mkdir(dir, { recursive: true });
  for (const list of ['filters.bin', 'dangers.bin']) await copyFile(`dist/${list}`, path.join(dir, list));
  await writeFile(path.join(dir, 'settings.json'), JSON.stringify({ bar: 'always', ...settings }));
  await writeFile(path.join(dir, 'bookmarks.json'), JSON.stringify(bookmarks));
  return dir;
};
const at = (dir: string) => ({ args: [`--user-data-dir=${dir}`] });
const shared = async (userData: string) => {
  const folder = path.join(userData, 'Shared');
  await mkdir(folder, { recursive: true });
  return folder;
};
const answer = (app: ElectronApplication, folder: string | null, choice = 0) => app.evaluate(({ dialog }, [chosen, response]) => {
  dialog.showOpenDialog = (async () => ({ canceled: !chosen, filePaths: chosen ? [chosen] : [] })) as unknown as typeof dialog.showOpenDialog;
  dialog.showMessageBox = (async () => ({ response, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
}, [folder, choice] as const);
const openSync = async (ui: Page) => {
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.getByRole('button', { name: 'Settings', exact: true }).click();
  await showPart(ui, 'start');
  return ui.getByRole('group', { name: 'Sync through a folder' });
};
const turnOn = async (app: ElectronApplication, ui: Page, folder: string) => {
  await answer(app, folder);
  const part = await openSync(ui);
  await part.getByRole('button', { name: 'Choose a folder' }).click();
  await expect(part.locator('#sync-folder')).toHaveText(folder);
  return part;
};
const code = async (ui: Page) => {
  await expect(ui.locator('#sync-code')).toHaveText(/^([0-9A-Z]{5}-){4}[0-9A-Z]{5}$/);
  return (await ui.locator('#sync-code').textContent())!;
};
const nudge = (app: ElectronApplication) => app.evaluate(({ BaseWindow }) => void BaseWindow.getAllWindows()[0]!.emit('focus'));
const titles = async (dir: string) => (JSON.parse(await readFile(path.join(dir, 'bookmarks.json'), 'utf8')) as { title: string }[]).map(({ title }) => title);
const files = async (folder: string) => (await readdir(folder)).filter((name) => name.endsWith('.mellowsync'));
const violations = async (ui: Page) => (await new AxeBuilder({ page: ui }).setLegacyMode().include('#sync').analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html]);

test('two computers share bookmarks and settings, in both directions, and the folder gives nothing away', async ({ launch, userData }) => {
  const [home, work, folder] = [await computer(userData, 'home', [page('alpha'), page('beta', ['Recipes'])], { theme: 'dark', size: 115 }), await computer(userData, 'work', [page('gamma')], { theme: 'light' }), await shared(userData)];
  const one = await launch(at(home));
  const part = await turnOn(one.app, one.ui, folder);
  const shown = await code(one.ui);
  await expect(part.locator('#sync-last')).toContainText('Last synced');
  expect(await violations(one.ui)).toEqual([]);
  const [first] = await files(folder);
  const content = await readFile(path.join(folder, first!), 'utf8');
  for (const hidden of ['alpha', 'beta', 'Recipes', 'dark', shown, shown.replaceAll('-', '')]) expect(content).not.toContain(hidden);

  const two = await launch(at(work));
  const other = await turnOn(two.app, two.ui, folder);
  await expect(other.locator('#sync-problem')).toContainText('another computer');
  await expect(other.locator('#sync-code')).toBeHidden();
  expect(await files(folder)).toHaveLength(1);
  const field = other.getByRole('textbox', { name: 'Code from the other computer' });
  expect(await two.ui.evaluate(() => document.activeElement?.id)).toBe('sync-other-code');
  await field.fill('12345');
  await field.press('Enter');
  await expect(other.locator('#sync-problem')).toContainText('does not match');
  expect(await violations(two.ui)).toEqual([]);
  await field.fill(shown.toLowerCase());
  await field.press('Enter');
  await expect(other.locator('#sync-code')).toHaveText(shown);
  await expect.poll(() => titles(work)).toEqual(['alpha', 'beta', 'gamma']);
  await expect(two.ui.locator('#bookmarks-bar li')).toHaveText(['Recipes', 'alpha', 'gamma']);
  const settings = async (dir: string) => JSON.parse(await readFile(path.join(dir, 'settings.json'), 'utf8'));
  await expect.poll(async () => (await settings(work)).theme).toBe('dark');
  expect((await settings(work)).size).toBe(100);

  await nudge(one.app);
  await expect.poll(() => titles(home)).toEqual(['alpha', 'beta', 'gamma']);
  await one.ui.evaluate(() => mellow.send({ type: 'remove-bookmark', url: 'http://alpha.test/' }));
  await one.ui.evaluate(() => mellow.send({ type: 'change-bookmark', url: 'http://gamma.test/', title: 'renamed', folder: ['Work'] }));
  await one.ui.evaluate(() => mellow.send({ type: 'tune', name: 'corners', value: 'square' }));
  await expect.poll(async () => {
    await nudge(two.app);
    return titles(work);
  }, { intervals: [500] }).toEqual(['beta', 'renamed']);
  await expect(two.ui.locator('html')).toHaveAttribute('data-corners', 'square');
});

test('a folder that settled is left alone, and the last change is written when the window closes', async ({ launch, userData }) => {
  const [home, folder] = [await computer(userData, 'home', [page('alpha')]), await shared(userData)];
  const { app, ui } = await launch(at(home));
  await turnOn(app, ui, folder);
  await code(ui);
  await expect.poll(() => files(folder)).toHaveLength(1);
  const [own] = await files(folder);
  const time = async () => (await stat(path.join(folder, own!))).mtimeMs;
  const before = await time();
  await nudge(app);
  await ui.waitForTimeout(2_000);
  expect(await time()).toBe(before);
  await ui.evaluate(() => mellow.send({ type: 'remove-bookmark', url: 'http://alpha.test/' }));
  await expect.poll(() => titles(home)).toEqual([]);
  const closed = new Promise<void>((resolve) => app.once('close', () => resolve()));
  await app.evaluate(({ BaseWindow }) => void setImmediate(() => BaseWindow.getAllWindows()[0]!.close()));
  await closed;
  expect(await time()).toBeGreaterThan(before);
  expect(await readdir(folder)).toEqual([own]);
});

test('a lost or damaged list of bookmarks comes back from the folder instead of emptying it', async ({ launch, userData }) => {
  const [home, folder] = [await computer(userData, 'home', [page('alpha'), page('beta')]), await shared(userData)];
  const first = await launch(at(home));
  await turnOn(first.app, first.ui, folder);
  await code(first.ui);
  await expect.poll(() => files(folder)).toHaveLength(1);
  await first.app.close();
  await writeFile(path.join(home, 'bookmarks.json'), '[{"url":"http://alp');
  const again = await launch(at(home));
  await expect.poll(() => titles(home)).toEqual(['alpha', 'beta']);
  await expect(again.ui.locator('#bookmarks-bar li')).toHaveCount(2);
});

test('junk, conflict copies and a missing folder do no harm, and sync goes on when the folder is back', async ({ launch, userData }) => {
  const [home, folder] = [await computer(userData, 'home', [page('alpha')]), await shared(userData)];
  await writeFile(path.join(folder, 'mellow-junk.mellowsync'), '{"mellow":');
  await mkdir(path.join(folder, 'mellow-folder.mellowsync'));
  await writeFile(path.join(folder, 'notes.txt'), 'mine');
  const { app, ui } = await launch(at(home));
  const part = await turnOn(app, ui, folder);
  await code(ui);
  const own = async () => (await files(folder)).find((name) => /^mellow-[0-9a-f-]{36}\./.test(name));
  await expect.poll(own).toBeTruthy();
  await copyFile(path.join(folder, (await own())!), path.join(folder, 'mellow-copy (conflicted copy).mellowsync'));
  await ui.evaluate(() => mellow.send({ type: 'change-bookmark', url: 'http://alpha.test/', title: 'newer', folder: [] }));
  await ui.waitForTimeout(2_500);
  expect(await titles(home)).toEqual(['newer']);
  expect(await readFile(path.join(folder, 'notes.txt'), 'utf8')).toBe('mine');
  await rm(folder, { recursive: true });
  await nudge(app);
  await expect(part.locator('#sync-problem')).toContainText('cannot be opened');
  expect(await titles(home)).toEqual(['newer']);
  await mkdir(folder);
  await nudge(app);
  await expect(part.locator('#sync-problem')).toBeHidden();
  await expect.poll(own).toBeTruthy();
});

test('sync is turned off with a question and takes only its own file away', async ({ launch, userData }) => {
  const [home, folder] = [await computer(userData, 'home', [page('alpha')]), await shared(userData)];
  const { app, ui } = await launch(at(home));
  const part = await turnOn(app, ui, folder);
  await code(ui);
  await expect.poll(() => files(folder)).toHaveLength(1);
  await writeFile(path.join(folder, 'mellow-other.mellowsync'), 'x');
  await part.getByRole('button', { name: 'Copy code' }).click();
  await expect(part.locator('#sync-copied')).toHaveText('Code copied');
  await answer(app, null, 1);
  await part.getByRole('button', { name: 'Turn off sync' }).click();
  await expect(part.locator('#sync-code')).toBeVisible();
  await answer(app, null, 0);
  await part.getByRole('button', { name: 'Turn off sync' }).click();
  await expect(part.getByRole('button', { name: 'Choose a folder' })).toBeFocused();
  await expect.poll(() => readdir(folder)).toEqual(['mellow-other.mellowsync']);
  expect(await titles(home)).toEqual(['alpha']);
  expect(await readdir(home)).not.toContain('sync.json');
});

test('without the code one can start over, and settings can stay separate', async ({ launch, userData }) => {
  const [home, work, folder] = [await computer(userData, 'home', [page('alpha')], { theme: 'dark' }), await computer(userData, 'work', [page('gamma')], { theme: 'light' }), await shared(userData)];
  const one = await launch(at(home));
  const first = await turnOn(one.app, one.ui, folder);
  const old = await code(one.ui);
  await first.getByRole('radiogroup', { name: 'Sync settings too' }).getByRole('radio', { name: 'Off' }).check({ force: true });
  await expect.poll(async () => JSON.parse(await readFile(path.join(home, 'sync.json'), 'utf8')).withSettings).toBe(false);
  await one.app.close();
  const two = await launch(at(work));
  const part = await turnOn(two.app, two.ui, folder);
  await part.getByRole('button', { name: 'Start over without the code' }).click();
  expect(await code(two.ui)).not.toBe(old);
  await expect.poll(() => files(folder)).toHaveLength(2);
  expect(await titles(work)).toEqual(['gamma']);
  await two.app.close();
  const again = await launch(at(work));
  await openSync(again.ui);
  expect(await code(again.ui)).not.toBe(old);
});

test('a private window neither offers sync nor shows the code', async ({ launch, userData }) => {
  const [home, folder] = [await computer(userData, 'home', [page('alpha')]), await shared(userData)];
  const { app, ui } = await launch(at(home));
  await turnOn(app, ui, folder);
  const shown = await code(ui);
  await ui.keyboard.press('Escape');
  const hidden = await openPrivate(app, ui);
  await expect(hidden.locator('#sync-code')).not.toHaveText(shown);
  await hidden.evaluate(() => mellow.send({ type: 'start-sync' }));
  await hidden.getByRole('button', { name: 'Menu' }).click();
  await hidden.getByRole('button', { name: 'Settings', exact: true }).click();
  await showPart(hidden, 'start');
  await expect(hidden.locator('#sync')).toBeHidden();
});
