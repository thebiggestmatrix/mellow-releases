import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { activeTab, address, open, openPrivate, pressInPage, showPart, tabs, test, waitForPage } from './app.ts';

const page = (title: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>`;
const panel = (ui: Page) => ui.locator('#settings');
const openSettings = async (ui: Page, part = 'look') => {
  await ui.locator('#menu-button').click();
  await ui.locator('#open-settings').click();
  await expect(panel(ui)).toBeVisible();
  await showPart(ui, part);
};
const stored = async (userData: string) => JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'));
const store = (userData: string, settings: object) => writeFile(path.join(userData, 'settings.json'), JSON.stringify(settings));
const mark = (url: string, title: string, ...folder: string[]) => ({ url, title, favicon: '', folder });
const storeBookmarks = (userData: string, marks: object[]) => writeFile(path.join(userData, 'bookmarks.json'), JSON.stringify(marks));
const pick = (app: ElectronApplication, filePaths: string[]) => app.evaluate(({ dialog }, filePaths) => {
  const seen = globalThis as unknown as { told: string[]; filters: unknown };
  seen.told ??= [];
  dialog.showOpenDialog = (async (_window: unknown, options: Electron.OpenDialogOptions) => ((seen.filters = options.filters), { canceled: !filePaths.length, filePaths })) as unknown as typeof dialog.showOpenDialog;
  dialog.showMessageBox = (async (_window: unknown, { message }: Electron.MessageBoxOptions) => (seen.told.push(message), { response: 0, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
}, filePaths);
const told = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { told: string[] }).told);
const pageBounds = (app: ElectronApplication, part: string) => app.evaluate(({ BaseWindow, WebContentsView }, part) => {
  for (const window of BaseWindow.getAllWindows()) {
    const view = window.contentView.children.find((child) => child instanceof WebContentsView && child.webContents.getURL().includes(part));
    if (view) return { ...view.getBounds(), all: window.getContentSize() };
  }
  return null;
}, part);
const settle = (ui: Page, selector: string) => ui.locator(selector).evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map(({ finished }) => finished)));
const violations = async (ui: Page) => (await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html]);

function png(width: number, height: number, [r, g, b]: number[]): Buffer {
  const crcOf = (bytes: Buffer) => {
    let crc = ~0;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return ~crc >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, crc] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    crc.writeUInt32BE(crcOf(body));
    return Buffer.concat([size, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width);
  head.writeUInt32BE(height, 4);
  head.set([8, 2], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(width).fill(Buffer.from([r!, g!, b!])))]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

const colorAt = async (ui: Page, x: number, y: number) => {
  const shot = (await ui.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString('base64');
  return ui.evaluate(async (shot) => {
    const image = new Image();
    image.src = `data:image/png;base64,${shot}`;
    await image.decode();
    const context = document.createElement('canvas').getContext('2d')!;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, shot);
};

test('tabs move to the side and back, the page makes room, a restart remembers it', async ({ launch, site, userData }) => {
  for (const name of ['A', 'B', 'C']) site.pages.set(`/${name}`, page(name));
  const { app, ui } = await launch({ args: [`${site.url}/A`] });
  await waitForPage(app, (url) => url.endsWith('/A'));
  await expect(activeTab(ui)).toHaveText('A');
  const usual = (await pageBounds(app, '/A'))!;
  await openSettings(ui, 'tabs');
  await panel(ui).getByRole('group', { name: 'Tabs', exact: true }).getByRole('radio', { name: 'On the side' }).check();
  await ui.keyboard.press('Escape');
  await expect.poll(async () => (await pageBounds(app, '/A'))!.x).toBe(206);
  const moved = (await pageBounds(app, '/A'))!;
  expect([moved.y, moved.width + moved.x, moved.height]).toEqual([usual.y, usual.width + usual.x, usual.height]);
  for (const name of ['B', 'C']) {
    await ui.locator('#new-tab').click();
    await expect(address(ui)).toBeFocused();
    await open(ui, `${site.url}/${name}`);
    await expect(activeTab(ui)).toHaveText(name);
  }
  const boxes = await tabs(ui).evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()));
  expect(new Set(boxes.map(({ x }) => x)).size).toBe(1);
  expect(boxes.every(({ y }, index) => y >= 44 && (index === 0 || y >= boxes[index - 1].bottom))).toBe(true);
  expect(boxes.every(({ right }) => right <= 206)).toBe(true);
  const drag = async (from: number, to: number) => {
    await ui.mouse.move(boxes[from].x + 20, boxes[from].y + 16);
    await ui.mouse.down();
    await ui.mouse.move(boxes[from].x + 20, boxes[to].y + 16 + (to > from ? 10 : -10), { steps: 8 });
    await ui.mouse.up();
  };
  await drag(0, 2);
  await expect(tabs(ui)).toHaveText(['B', 'C', 'A']);
  await drag(2, 0);
  await expect(tabs(ui)).toHaveText(['A', 'B', 'C']);
  await app.close();
  expect((await stored(userData)).layout).toBe('side');
  const again = await launch();
  await expect(tabs(again.ui)).toHaveText(['A', 'B', 'C']);
  await expect.poll(async () => (await pageBounds(again.app, site.url))?.x).toBe(206);
  await openSettings(again.ui, 'tabs');
  await panel(again.ui).getByRole('radio', { name: 'At the top' }).check();
  await expect.poll(async () => (await pageBounds(again.app, site.url))!.x).toBe(6);
});

test('many side tabs scroll, the active one and the new tab button stay visible', async ({ launch, userData }) => {
  await store(userData, { layout: 'side' });
  await writeFile(path.join(userData, 'session.json'), JSON.stringify({ tabs: Array.from({ length: 60 }, (_, index) => ({ url: `https://${index}.test/`, title: `Card ${index}` })), active: 0 }));
  const { ui } = await launch();
  await expect(tabs(ui)).toHaveCount(60);
  const visible = (selector: string) => ui.locator(selector).evaluate((element) => {
    const box = element.getBoundingClientRect();
    return box.top >= 44 && box.bottom <= innerHeight && element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  });
  expect(await visible('#new-tab')).toBe(true);
  await ui.locator('#new-tab').click();
  await expect(tabs(ui)).toHaveCount(61);
  await expect.poll(() => visible('#tabs [aria-current]')).toBe(true);
  expect(await visible('#new-tab')).toBe(true);
});

test('full screen from a page covers side tabs and the bookmarks bar', async ({ launch, site, userData }) => {
  await store(userData, { layout: 'side', bar: 'always' });
  await storeBookmarks(userData, [mark('https://a.test/', 'A')]);
  site.pages.set('/', '<!doctype html><title>Film</title><button style="position:fixed;inset:0" onclick="document.documentElement.requestFullscreen()">x</button>');
  const { app, ui } = await launch({ args: [site.url] });
  const content = await waitForPage(app, (url) => url.startsWith(site.url));
  await expect(activeTab(ui)).toHaveText('Film');
  await expect.poll(async () => (await pageBounds(app, site.url))!.y).toBe(80);
  await content.click('button');
  await expect.poll(async () => {
    const { x, y, width, height, all } = (await pageBounds(app, site.url))!;
    return [x, y, width - all[0]!, height - all[1]!];
  }).toEqual([0, 0, 0, 0]);
  await pressInPage(app, site.url, 'Escape');
  await expect.poll(async () => (await pageBounds(app, site.url))!.x).toBe(206);
});

test('the bookmarks bar appears always, only on a new tab or never', async ({ launch, site, userData }) => {
  site.pages.set('/A', page('A'));
  site.pages.set('/B', page('B'));
  await storeBookmarks(userData, [mark(`${site.url}/A`, 'Page A'), mark(`${site.url}/B`, 'Page B', 'Work'), mark('https://c.test/', 'C', 'Home')]);
  const { app, ui } = await launch();
  const bar = ui.locator('#bookmarks-bar');
  await expect(bar).toBeHidden();
  await openSettings(ui, 'tabs');
  const choice = panel(ui).getByRole('group', { name: 'Bookmarks bar' });
  await expect(choice.getByRole('radio', { name: 'Never' })).toBeChecked();
  await choice.getByRole('radio', { name: 'On a new tab' }).check();
  await ui.keyboard.press('Escape');
  await expect(bar.getByRole('button')).toHaveText(['Work', 'Home', 'Page A']);
  await bar.getByRole('button', { name: 'Page A' }).click();
  await expect(activeTab(ui)).toHaveText('A');
  await expect(bar).toBeHidden();
  expect((await pageBounds(app, '/A'))!.y).toBe(44);
  await openSettings(ui, 'tabs');
  await choice.getByRole('radio', { name: 'Always' }).check();
  await ui.keyboard.press('Escape');
  await expect(bar).toBeVisible();
  await expect.poll(async () => (await pageBounds(app, '/A'))!.y).toBe(80);
  const inFolder = ui.locator('#bar-folder');
  await bar.getByRole('button', { name: 'Work' }).click();
  await expect(inFolder.getByRole('button')).toHaveText(['Page B']);
  await bar.getByRole('button', { name: 'Home' }).click();
  await expect(inFolder.getByRole('button')).toHaveText(['C']);
  await bar.getByRole('button', { name: 'Home' }).click();
  await expect(inFolder).toBeHidden();
  await bar.getByRole('button', { name: 'Work' }).press('Enter');
  await expect(inFolder.getByRole('button')).toBeFocused();
  await ui.keyboard.press('Escape');
  await expect(bar.getByRole('button', { name: 'Work' })).toBeFocused();
  await ui.keyboard.press('Enter');
  await inFolder.getByRole('button', { name: 'Page B' }).click();
  await expect(activeTab(ui)).toHaveText('B');
  await expect(inFolder).toBeHidden();
  await expect(tabs(ui)).toHaveCount(1);
  await bar.getByRole('button', { name: 'Page A' }).click({ button: 'middle' });
  await expect(tabs(ui)).toHaveText(['B', 'A']);
  await expect(activeTab(ui)).toHaveText('B');
  await bar.getByRole('button', { name: 'Page A' }).click({ modifiers: ['Control'] });
  await expect(tabs(ui)).toHaveCount(3);
  await expect(activeTab(ui)).toHaveText('B');
  await ui.locator('#bookmark').click();
  await ui.locator('#bookmark').click();
  await expect(bar.getByRole('button')).toHaveText(['Home', 'Page A', 'B']);
  await expect(bar.getByRole('button', { name: 'Work' })).toHaveCount(0);
  await app.close();
  expect((await stored(userData)).bar).toBe('always');
});

test('an empty bookmarks bar says how to fill it, a private window has no bar', async ({ launch, userData }) => {
  await store(userData, { bar: 'always' });
  const { app, ui } = await launch();
  await expect(ui.locator('#bookmarks-bar')).toContainText('Click the star');
  await expect(ui.locator('#bookmarks-empty')).toBeHidden();
  await storeBookmarks(userData, [mark('https://confidential.test/', 'Confidential')]);
  const hidden = await openPrivate(app, ui);
  await expect(hidden.locator('#bookmarks-bar')).toBeHidden();
  expect(await hidden.locator('body').textContent()).not.toContain('Confidential');
});

test('buttons can be taken off the bar and added, shortcuts keep working', async ({ launch, site, userData }) => {
  site.pages.set('/', page('Page'));
  const { app, ui } = await launch({ args: [site.url] });
  await waitForPage(app, (url) => url.startsWith(site.url));
  await expect(activeTab(ui)).toHaveText('Page');
  await openSettings(ui, 'tabs');
  const buttons = panel(ui).getByRole('group', { name: 'Buttons on the bar' });
  const names = await buttons.getByRole('checkbox').evaluateAll((boxes) => boxes.map((box) => [(box as HTMLInputElement).value, (box as HTMLInputElement).checked]));
  expect(names).toEqual([['back', true], ['forward', true], ['reload', true], ['bookmark', true], ['newTab', true], ['extensions', true], ['history', false], ['downloads', false], ['settings', false]]);
  for (const name of ['History', 'Downloads', 'Settings']) await buttons.getByRole('checkbox', { name }).check();
  for (const name of ['Back', 'Forward', 'Reload', 'Add bookmark', 'New tab', 'Extensions']) await buttons.getByRole('checkbox', { name }).uncheck();
  await ui.keyboard.press('Escape');
  for (const id of ['back', 'forward', 'reload', 'stop', 'bookmark', 'new-tab']) await expect(ui.locator(`#${id}`)).toBeHidden();
  await expect(ui.locator('#menu-button')).toBeVisible();
  await ui.locator('#history-button').click();
  await expect(ui.locator('#history')).toBeVisible();
  await ui.keyboard.press('Escape');
  await ui.locator('#downloads-button').click();
  await expect(ui.locator('#downloads')).toBeVisible();
  await ui.keyboard.press('Escape');
  await ui.locator('#settings-button').click();
  await expect(panel(ui)).toBeVisible();
  await ui.keyboard.press('Escape');
  await pressInPage(app, site.url, 'D', ['control']);
  await expect.poll(() => readFile(path.join(userData, 'bookmarks.json'), 'utf8').catch(() => '')).toContain(site.url);
  await pressInPage(app, site.url, 'T', ['control']);
  await expect(tabs(ui)).toHaveCount(2);
  const hidden = await openPrivate(app, ui);
  await expect(hidden.locator('#history-button')).toBeHidden();
  await expect(hidden.locator('#settings-button')).toBeVisible();
  await app.close();
  expect((await stored(userData)).buttons).toEqual(['history', 'downloads', 'settings']);
  const again = await launch();
  await expect(again.ui.locator('#history-button')).toBeVisible();
  await expect(again.ui.locator('#back')).toBeHidden();
});

test('a new tab shows a clock, bookmarks or nothing at all', async ({ launch, userData }) => {
  await storeBookmarks(userData, [mark('https://a.test/', 'My bookmark')]);
  const { app, ui } = await launch();
  const [logo, clock, bookmark] = [ui.locator('#start-logo'), ui.locator('#clock'), ui.locator('#bookmarks').getByText('My bookmark')];
  await expect(logo).toBeVisible();
  await expect(bookmark).toBeVisible();
  await expect(clock).toBeHidden();
  await openSettings(ui);
  const parts = panel(ui).getByRole('group', { name: 'New tab', exact: true });
  await parts.getByRole('checkbox', { name: 'Clock' }).check();
  await expect(clock).toBeVisible();
  const now = await ui.evaluate(() => [0, 60_000].map((later) => new Date(Date.now() - later).toLocaleTimeString([], { timeStyle: 'short' })));
  expect(now).toContain(await clock.textContent());
  await parts.getByRole('checkbox', { name: 'Logo' }).uncheck();
  await expect(logo).toBeHidden();
  await parts.getByRole('checkbox', { name: 'Bookmarks' }).uncheck();
  await parts.getByRole('checkbox', { name: 'Clock' }).uncheck();
  await ui.keyboard.press('Escape');
  for (const part of [logo, clock, bookmark]) await expect(part).toBeHidden();
  await expect.poll(async () => (await stored(userData)).start).toEqual([]);
  await ui.locator('#menu-button').click();
  await ui.locator('#open-bookmarks').click();
  await expect(bookmark).toBeVisible();
  await ui.locator('#new-tab').click();
  await expect(tabs(ui)).toHaveCount(2);
  await expect(bookmark).toBeHidden();
  await app.close();
});

test('the clock moves on with the time', async ({ launch, userData }) => {
  await store(userData, { start: ['clock'] });
  const { ui } = await launch();
  await ui.clock.install({ time: new Date('2026-03-01T10:41:58') });
  await ui.reload();
  await ui.locator('body[data-ready]').waitFor();
  await expect(ui.locator('#clock')).toHaveText(/^10:41(\sAM)?$/);
  await ui.clock.runFor(3_000);
  await expect(ui.locator('#clock')).toHaveText(/^10:42(\sAM)?$/);
  await ui.clock.runFor(60_000);
  await expect(ui.locator('#clock')).toHaveText(/^10:43(\sAM)?$/);
});

test('an own picture fills a new tab, other files are refused, removing it leaves no copy', async ({ launch, userData }) => {
  const files = path.join(userData, 'pictures');
  await mkdir(files);
  const [red, blue, fake, huge] = ['red.png', 'blue.png', 'pretended.png', 'huge.png'].map((name) => path.join(files, name)) as [string, string, string, string];
  await writeFile(red, png(40, 30, [200, 20, 20]));
  await writeFile(blue, png(40, 30, [20, 20, 200]));
  await writeFile(fake, '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
  await writeFile(huge, Buffer.concat([png(1, 1, [0, 0, 0]), Buffer.alloc(20 * 1024 * 1024)]));
  const copy = path.join(userData, 'background.picture');
  const { app, ui } = await launch();
  await openSettings(ui);
  const background = panel(ui).getByRole('group', { name: 'New tab background' });
  const own = background.getByRole('radio', { name: 'Your own picture' });
  await expect(background.getByRole('radio', { name: 'Plain' })).toBeChecked();
  await pick(app, []);
  await own.click();
  await expect(background.getByRole('radio', { name: 'Plain' })).toBeChecked();
  for (const [index, bad] of [fake, huge, path.join(files, 'not there.png'), files].entries()) {
    await pick(app, [bad]);
    await own.click();
    await expect.poll(() => told(app)).toHaveLength(index + 1);
    await expect(background.getByRole('radio', { name: 'Plain' })).toBeChecked();
  }
  expect(new Set(await told(app))).toEqual(new Set(['This picture cannot be used as a background.']));
  await expect(stat(copy)).rejects.toThrow();
  await pick(app, [red]);
  await own.click();
  await expect(own).toBeChecked();
  await ui.keyboard.press('Escape');
  await expect.poll(() => colorAt(ui, 30, 120)).toEqual([200, 20, 20]);
  await openSettings(ui);
  await pick(app, [blue]);
  await background.getByRole('button', { name: 'Change picture' }).click();
  await ui.keyboard.press('Escape');
  await expect.poll(() => colorAt(ui, 30, 120)).toEqual([20, 20, 200]);
  await rm(files, { recursive: true });
  const hidden = await openPrivate(app, ui);
  expect(await colorAt(hidden, 30, 120)).toEqual([30, 24, 26]);
  await app.close();
  const again = await launch();
  await expect.poll(() => colorAt(again.ui, 30, 120)).toEqual([20, 20, 200]);
  await openSettings(again.ui);
  const later = panel(again.ui).getByRole('group', { name: 'New tab background' });
  await later.getByRole('radio', { name: 'Accent color' }).check();
  await expect(later.getByRole('button', { name: 'Remove picture' })).toBeHidden();
  await later.getByRole('radio', { name: 'Your own picture' }).click();
  await later.getByRole('button', { name: 'Remove picture' }).click();
  await expect(later.getByRole('radio', { name: 'Plain' })).toBeChecked();
  await expect(later.getByRole('radio', { name: 'Plain' })).toBeFocused();
  await expect.poll(() => stat(copy).then(() => 'present', () => 'not there')).toBe('not there');
  expect((await stored(userData)).image).toBe(0);
});

test('pages cannot reach the picture and hostile commands change nothing', async ({ launch, site, userData }) => {
  await writeFile(path.join(userData, 'background.picture'), png(4, 4, [1, 2, 3]));
  await writeFile(path.join(userData, 'secret.png'), png(4, 4, [1, 2, 3]));
  await store(userData, { theme: 'dark', background: 'image', image: 5 });
  site.pages.set('/', page('Evil'));
  const { app, ui } = await launch({ args: [site.url] });
  const evil = await waitForPage(app, (url) => url.startsWith(site.url));
  await expect(activeTab(ui)).toHaveText('Evil');
  const load = (target: Page, url: string) => target.evaluate((url) => new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve('visible');
    image.onerror = () => resolve('none');
    image.src = url;
  }), url);
  expect(await load(ui, 'mellow://app/background/main?5')).toBe('visible');
  expect(await load(evil, 'mellow://app/background/main?5')).toBe('none');
  for (const bad of ['background/', 'background/x', 'background/..%2Fsecret.png', 'background/main%2F..%2Fsecret.png', 'background/00000000-0000-0000-0000-000000000000', '..%2F..%2Fsecret.png']) expect(await load(ui, `mellow://app/${bad}`)).toBe('none');
  await writeFile(path.join(userData, 'background.picture'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  expect(await load(ui, 'mellow://app/background/main?6')).toBe('none');
  await openSettings(ui);
  await panel(ui).getByRole('radio', { name: 'Light', exact: true }).check();
  await expect.poll(async () => (await stored(userData)).theme).toBe('light');
  const before = await stored(userData);
  await ui.evaluate(() => {
    const { send } = (globalThis as unknown as { mellow: { send(value: unknown): void } }).mellow;
    for (const value of [
      { type: 'set-layout', layout: '__proto__' },
      { type: 'set-bar', bar: ['always'] },
      { type: 'set-buttons', buttons: 'back' },
      { type: 'set-background', background: 'C:/Windows/win.ini' },
      { type: 'open-beside', url: 'file:///C:/Windows/win.ini' },
      { type: 'open-beside', url: 'https://not-a-bookmark.test/' },
    ]) send(value);
  });
  await ui.waitForTimeout(300);
  expect(await stored(userData)).toEqual(before);
  await expect(tabs(ui)).toHaveCount(1);
});

test('each profile has its own look and picture', async ({ launch, userData }) => {
  const id = '11111111-2222-4333-8444-555555555555';
  const other = path.join(userData, 'profiles', id);
  await mkdir(other, { recursive: true });
  await writeFile(path.join(userData, 'profiles.json'), JSON.stringify({ profiles: [{ id: 'main', name: '', color: 'rose' }, { id, name: 'Work', color: 'sky' }], removed: [], last: 'main' }));
  await store(userData, { background: 'image', image: 1, start: [] });
  await store(other, { background: 'image', image: 1, start: [], layout: 'side' });
  await writeFile(path.join(userData, 'background.picture'), png(8, 8, [200, 20, 20]));
  await writeFile(path.join(other, 'background.picture'), png(8, 8, [20, 200, 20]));
  const { app, ui } = await launch();
  await expect.poll(() => colorAt(ui, 230, 300)).toEqual([200, 20, 20]);
  await expect(ui.locator('body')).toHaveAttribute('data-layout', 'top');
  await ui.locator('#profile-button').click();
  await ui.locator('#profiles').getByRole('button', { name: 'Work', exact: true }).click();
  let second: Page | undefined;
  await expect.poll(() => (second = app.windows().find((window) => window !== ui && window.url().startsWith('mellow:'))) !== undefined).toBe(true);
  await expect(second!.locator('body')).toHaveAttribute('data-layout', 'side');
  await expect.poll(() => colorAt(second!, 230, 300)).toEqual([20, 200, 20]);
});

test('private windows offer only the settings that work there', async ({ launch }) => {
  const { app, ui } = await launch();
  const hidden = await openPrivate(app, ui);
  await openSettings(hidden, 'tabs');
  await expect(panel(hidden).getByRole('group', { name: 'Tabs', exact: true })).toBeVisible();
  for (const name of ['Bookmarks bar', 'New tab background']) await expect(panel(hidden).getByRole('group', { name })).toBeHidden();
  await hidden.locator('#settings-search').fill('clock');
  await expect(panel(hidden)).toContainText('No setting like this');
  await panel(hidden).locator('#settings-search').fill('on the side');
  await panel(hidden).getByRole('radio', { name: 'On the side' }).check();
  await expect(hidden.locator('body')).toHaveAttribute('data-layout', 'side');
  await expect(ui.locator('body')).toHaveAttribute('data-layout', 'side');
});

for (const theme of ['light', 'dark'] as const) {
  for (const locale of ['pl', 'en-US']) {
    test(`every new look fits the smallest window and is accessible: ${theme}, ${locale}`, async ({ launch, userData }) => {
      await writeFile(path.join(userData, 'background.picture'), png(64, 48, theme === 'light' ? [30, 30, 40] : [240, 240, 230]));
      await store(userData, { theme, layout: 'side', bar: 'always', background: 'image', image: 1, start: ['logo', 'clock', 'bookmarks'], buttons: ['back', 'forward', 'reload', 'bookmark', 'newTab', 'extensions', 'history', 'downloads', 'settings'] });
      await storeBookmarks(userData, [...Array.from({ length: 12 }, (_, index) => mark(`https://${index}.test/`, `A very long bookmark name number ${index}`)), mark('https://x.test/', 'X', 'A folder with a very long name that does not fit')]);
      const { app, ui } = await launch({ locale });
      await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(640, 460));
      await expect.poll(() => ui.evaluate(() => innerWidth)).toBeLessThanOrEqual(640);
      expect(await violations(ui)).toEqual([]);
      expect(await ui.evaluate(() => document.querySelector('#menu-button')!.getBoundingClientRect().right)).toBeLessThanOrEqual(await ui.evaluate(() => innerWidth - 138));
      await ui.locator('#bookmarks-bar button').first().click();
      await settle(ui, '#bar-folder');
      expect(await violations(ui)).toEqual([]);
      const box = (await ui.locator('#bar-folder').boundingBox())!;
      expect(box.x >= 0 && box.x + box.width <= 640).toBe(true);
      await ui.keyboard.press('Escape');
      await ui.locator('#menu-button').click();
      await ui.locator('#open-settings').click();
      await settle(ui, '#settings');
      expect(await violations(ui)).toEqual([]);
      const outside = await ui.evaluate(() => [...document.querySelectorAll('#settings *')].filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && (box.right > innerWidth - 12 || box.left < 12);
      }).map((element) => element.outerHTML.slice(0, 80)));
      expect(outside).toEqual([]);
      await ui.locator('[name=background][value=tint]').check();
      await ui.keyboard.press('Escape');
      expect(await violations(ui)).toEqual([]);
    });
  }
}
