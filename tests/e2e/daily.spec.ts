import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, address, catchMenu, open, openPrivate, pressInPage, tabs, test, waitForPage } from './app.ts';

const page = (title: string, body = '') => `<!doctype html><title>${title}</title><h1>${title}</h1>${body}`;
const stored = async (userData: string, name = 'settings') => JSON.parse(await readFile(path.join(userData, `${name}.json`), 'utf8'));
const finder = (ui: Page) => ui.locator('#find-bar');
const findText = (ui: Page) => ui.getByRole('textbox', { name: 'Find on page' });
const found = (ui: Page) => ui.locator('#found');
const zoomIn = (app: ElectronApplication, part: string) => app.evaluate(({ webContents }, text) => Math.round((webContents.getAllWebContents().find((contents) => contents.getURL().includes(text))?.getZoomFactor() ?? 0) * 100), part);
const mutedIn = (app: ElectronApplication, part: string) => app.evaluate(({ webContents }, text) => webContents.getAllWebContents().find((contents) => contents.getURL().includes(text))!.isAudioMuted(), part);
const view = (app: ElectronApplication, part: string) => app.evaluate(({ BaseWindow }, text) => {
  for (const window of BaseWindow.getAllWindows()) {
    const shown = window.contentView.children.find((child) => (child as Electron.WebContentsView).webContents?.getURL().includes(text));
    if (!shown) continue;
    const [width, height] = window.getContentSize();
    const bounds = shown.getBounds();
    return { full: window.isFullScreen(), covers: JSON.stringify(bounds) === JSON.stringify({ x: 0, y: 0, width, height }), top: bounds.y };
  }
  return null;
}, part);
const focused = (app: ElectronApplication, part: string) => app.evaluate(({ webContents }, text) => webContents.getAllWebContents().find((contents) => contents.getURL().includes(text))!.isFocused(), part);

test.describe('finding on a page', () => {
  const text = '<p>Cat and cat.</p><p>CAT</p><iframe srcdoc="cat"></iframe>';

  test('counts, moves both ways, closes with Escape and gives the page back', async ({ launch, site }) => {
    site.pages.set('/', page('Cats', text));
    const { app, ui } = await launch();
    await open(ui, site.url);
    await waitForPage(app, (url) => url.startsWith(site.url));
    await expect(activeTab(ui)).toHaveText('Cats');
    const { top } = (await view(app, site.url))!;
    await pressInPage(app, site.url, 'F', ['control']);
    await expect(findText(ui)).toBeFocused();
    await expect.poll(async () => (await view(app, site.url))!.top).toBe(top + 36);
    await expect(found(ui)).toHaveText('');
    await findText(ui).pressSequentially('cat');
    await expect(found(ui)).toHaveText('1 of 5');
    await findText(ui).press('Enter');
    await expect(found(ui)).toHaveText('2 of 5');
    await findText(ui).press('Shift+Enter');
    await findText(ui).press('Shift+Enter');
    await expect(found(ui)).toHaveText('5 of 5');
    await ui.getByRole('button', { name: 'Next result' }).click();
    await expect(found(ui)).toHaveText('1 of 5');
    await ui.getByRole('button', { name: 'Previous result' }).click();
    await expect(found(ui)).toHaveText('5 of 5');
    await findText(ui).fill('naïve %s <b>');
    await expect(found(ui)).toHaveText('No results');
    await findText(ui).fill('');
    await expect(found(ui)).toHaveText('');
    await findText(ui).press('Escape');
    await expect(finder(ui)).toBeHidden();
    await expect.poll(async () => (await view(app, site.url))!.top).toBe(top);
    await expect.poll(() => focused(app, site.url)).toBe(true);
  });

  test('belongs to one tab, remembers the last text and ends with the page', async ({ launch, site }) => {
    site.pages.set('/a', page('A', text));
    site.pages.set('/b', page('B', 'dog'));
    const { app, ui } = await launch();
    await open(ui, `${site.url}/a`);
    await expect(activeTab(ui)).toHaveText('A');
    await ui.keyboard.press('Control+f');
    await ui.locator('#menu-button').click();
    await ui.locator('#open-find').click();
    await expect(ui.locator('#menu')).toBeHidden();
    await expect(findText(ui)).toBeFocused();
    await findText(ui).fill('cat');
    await expect(found(ui)).toHaveText('1 of 4');
    await ui.evaluate(() => mellow.send({ type: 'new-tab' }));
    await expect(tabs(ui)).toHaveCount(2);
    await expect(finder(ui)).toBeHidden();
    await open(ui, `${site.url}/b`);
    await expect(activeTab(ui)).toHaveText('B');
    await pressInPage(app, '/b', 'F', ['control']);
    await expect(findText(ui)).toHaveValue('cat');
    await expect(found(ui)).toHaveText('No results');
    await tabs(ui).first().click();
    await expect(findText(ui)).toHaveValue('cat');
    await expect(found(ui)).toHaveText('1 of 4');
    await ui.locator('#reload').click();
    await expect(finder(ui)).toBeHidden();
  });

  test('does nothing on an empty tab and never reaches the disk', async ({ launch, site, userData }) => {
    site.pages.set('/', page('Cats', text));
    const { app, ui } = await launch();
    await ui.locator('#menu-button').click();
    for (const id of ['open-find', 'print', 'save-pdf', 'zoom-row']) await expect(ui.locator(`#${id}`)).toBeHidden();
    await ui.keyboard.press('Escape');
    await ui.evaluate(() => mellow.send({ type: 'open-find' }));
    await ui.evaluate(() => mellow.send({ type: 'find', text: 'cat', forward: true, fresh: true }));
    await ui.waitForTimeout(200);
    await expect(finder(ui)).toBeHidden();
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Cats');
    await pressInPage(app, site.url, 'F', ['control']);
    await findText(ui).fill('mystery');
    await expect(found(ui)).toHaveText('No results');
    await app.close();
    for (const name of ['settings', 'history', 'session']) expect(JSON.stringify(await stored(userData, name))).not.toContain('mystery');
  });
});

test.describe('zoom of one site', () => {
  test('is shared by its tabs, spares other sites, survives a restart and can be reset', async ({ launch, site, userData }) => {
    site.pages.set('/a', page('A'));
    site.pages.set('/b', page('B'));
    const other = site.url.replace('127.0.0.1', 'localhost');
    const first = await launch();
    await open(first.ui, `${site.url}/a`);
    await expect(activeTab(first.ui)).toHaveText('A');
    await expect(first.ui.locator('#page-zoom')).toBeHidden();
    await pressInPage(first.app, '/a', '=', ['control']);
    await expect(first.ui.locator('#page-zoom')).toHaveText('110%');
    await pressInPage(first.app, '/a', 'Plus', ['control', 'shift']);
    await expect.poll(() => zoomIn(first.app, '/a')).toBe(125);
    await first.ui.evaluate(() => mellow.send({ type: 'new-tab' }));
    await expect(first.ui.locator('#page-zoom')).toBeHidden();
    await open(first.ui, `${site.url}/b`);
    await expect.poll(() => zoomIn(first.app, '/b')).toBe(125);
    await open(first.ui, `${other}/b`);
    await expect.poll(() => zoomIn(first.app, 'localhost')).toBe(100);
    await expect(first.ui.locator('#page-zoom')).toBeHidden();
    await first.ui.locator('#menu-button').click();
    await first.ui.getByRole('button', { name: 'Zoom out' }).click();
    await expect(first.ui.locator('#zoom-reset')).toHaveText('90%');
    await expect.poll(() => zoomIn(first.app, 'localhost')).toBe(90);
    await first.ui.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await expect(first.ui.locator('#zoom-reset')).toHaveText('100%');
    await first.app.close();
    expect((await stored(userData)).zooms).toEqual([['127.0.0.1', 125]]);
    const second = await launch();
    await tabs(second.ui).first().click();
    await expect.poll(() => zoomIn(second.app, '/a')).toBe(125);
    await second.ui.locator('#page-zoom').click();
    await expect.poll(() => zoomIn(second.app, '/a')).toBe(100);
    await expect(second.ui.locator('#page-zoom')).toBeHidden();
    expect((await stored(userData)).zooms).toEqual([]);
  });

  test('stops at both ends and follows the default from the settings', async ({ launch, site, userData }) => {
    await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ zoom: 150 }));
    site.pages.set('/', page('A'));
    const { app, ui } = await launch();
    await open(ui, site.url);
    await expect.poll(() => zoomIn(app, site.url)).toBe(150);
    for (let press = 0; press < 20; press++) await ui.evaluate(() => mellow.send({ type: 'zoom', by: 1 }));
    await expect.poll(() => zoomIn(app, site.url)).toBe(500);
    for (let press = 0; press < 30; press++) await ui.evaluate(() => mellow.send({ type: 'zoom', by: -1 }));
    await expect.poll(() => zoomIn(app, site.url)).toBe(25);
    await pressInPage(app, site.url, '0', ['control']);
    await expect.poll(() => zoomIn(app, site.url)).toBe(150);
    await app.evaluate(({ webContents }, url) => webContents.getAllWebContents().find((contents) => contents.getURL().startsWith(url))!.emit('zoom-changed', {}, 'in'), site.url);
    await expect.poll(() => zoomIn(app, site.url)).toBe(175);
  });

  test('is forgotten by private windows and by clearing the data', async ({ launch, site, userData }) => {
    site.pages.set('/', page('A'));
    const { app, ui } = await launch();
    const secret = await openPrivate(app, ui);
    await open(secret, site.url);
    await expect(activeTab(secret)).toHaveText('A');
    await secret.evaluate(() => mellow.send({ type: 'zoom', by: 1 }));
    await expect(secret.locator('#page-zoom')).toHaveText('110%');
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('A');
    await expect(ui.locator('#page-zoom')).toBeHidden();
    expect((await stored(userData)).zooms ?? []).toEqual([]);
    await ui.evaluate(() => mellow.send({ type: 'zoom', by: 1 }));
    await expect.poll(async () => (await stored(userData)).zooms).toEqual([['127.0.0.1', 110]]);
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as typeof dialog.showMessageBox; });
    await ui.evaluate(() => mellow.send({ type: 'clear-data' }));
    await expect.poll(async () => (await stored(userData)).zooms).toEqual([]);
    await expect(ui.locator('#page-zoom')).toBeHidden();
  });
});

test.describe('full screen', () => {
  test('F11 hides the bar, the address and the top edge bring it back', async ({ launch, site }) => {
    site.pages.set('/', page('Film', '<div style="height:3000px">'));
    const { app, ui } = await launch();
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Film');
    const { top } = (await view(app, site.url))!;
    await pressInPage(app, site.url, 'F11');
    await expect.poll(() => view(app, site.url)).toEqual({ full: true, covers: true, top: 0 });
    await expect(ui.locator('#fullscreen-note')).toHaveText('Full screen. Press F11 to leave.');
    await pressInPage(app, site.url, 'L', ['control']);
    await expect(address(ui)).toBeFocused();
    await expect(ui.locator('#fullscreen-note')).toBeHidden();
    await expect.poll(() => view(app, site.url)).toEqual({ full: true, covers: false, top });
    await address(ui).press('Escape');
    await expect.poll(() => view(app, site.url)).toEqual({ full: true, covers: true, top: 0 });
    const move = (y: number) => app.evaluate(({ webContents }, [url, to]) => webContents.getAllWebContents().find((contents) => contents.getURL().startsWith(url as string))!.sendInputEvent({ type: 'mouseMove', x: 300, y: to as number }), [site.url, y]);
    await move(0);
    await expect.poll(() => view(app, site.url)).toEqual({ full: true, covers: false, top });
    await move(200);
    await expect.poll(() => view(app, site.url)).toEqual({ full: true, covers: true, top: 0 });
    await pressInPage(app, site.url, 'F11');
    await expect.poll(() => view(app, site.url)).toEqual({ full: false, covers: false, top });
  });

  test('works from the menu, on an empty tab and around a full-screen video', async ({ launch, site }) => {
    site.pages.set('/', page('Film', '<button onclick="document.documentElement.requestFullscreen()">Full</button>'));
    const { app, ui } = await launch();
    const isFull = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.isFullScreen());
    await ui.evaluate(() => mellow.send({ type: 'toggle-full-screen' }));
    await expect.poll(isFull).toBe(true);
    await expect(address(ui)).toBeVisible();
    await open(ui, site.url);
    const film = await waitForPage(app, (url) => url.startsWith(site.url));
    await expect.poll(() => view(app, site.url)).toMatchObject({ full: true, covers: true });
    await film.getByRole('button').click();
    await film.waitForFunction(() => document.fullscreenElement);
    await expect(ui.locator('#fullscreen-note')).toContainText('Esc');
    await pressInPage(app, site.url, 'Escape');
    await film.waitForFunction(() => !document.fullscreenElement);
    await expect.poll(() => view(app, site.url)).toMatchObject({ full: true, covers: true });
    await pressInPage(app, site.url, 'L', ['control']);
    await expect(address(ui)).toBeFocused();
    await ui.locator('#menu-button').click();
    await ui.getByRole('button', { name: 'Full screen' }).click();
    await expect.poll(() => view(app, site.url)).toMatchObject({ full: false, covers: false });
  });
});

test.describe('printing', () => {
  test('opens the system window from the shortcut and the menu, and explains a failure', async ({ launch, site }) => {
    site.pages.set('/', page('Print'));
    const { app, ui } = await launch();
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Print');
    await app.evaluate(({ dialog, webContents }, url) => {
      const state = globalThis as unknown as { printed: number; told: string[]; reason: string };
      Object.assign(state, { printed: 0, told: [], reason: 'Print job canceled' });
      const target = webContents.getAllWebContents().find((contents) => contents.getURL().startsWith(url))!;
      target.print = (_options, done) => { state.printed++; done?.(false, state.reason); };
      dialog.showMessageBox = (async (_window: unknown, { message }: Electron.MessageBoxOptions) => { state.told.push(message); return { response: 0, checkboxChecked: false }; }) as unknown as typeof dialog.showMessageBox;
    }, site.url);
    const state = () => app.evaluate(() => { const { printed, told } = globalThis as unknown as { printed: number; told: string[] }; return { printed, told }; });
    await pressInPage(app, site.url, 'P', ['control']);
    await expect.poll(state).toEqual({ printed: 1, told: [] });
    await app.evaluate(() => { (globalThis as unknown as { reason: string }).reason = 'Invalid printer settings'; });
    await ui.locator('#menu-button').click();
    await ui.locator('#print').click();
    await expect(ui.locator('#menu')).toBeHidden();
    await expect.poll(state).toEqual({ printed: 2, told: ['The page could not be printed'] });
  });

  test('saves a real PDF under a safe name, and says when it cannot', async ({ launch, site, userData }) => {
    site.pages.set('/', page('a/b: "c"?', '<p style="background:red">x</p>'));
    const { app, ui } = await launch();
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('a/b: "c"?');
    const file = path.join(userData, 'page.pdf');
    await app.evaluate(({ dialog }, target) => {
      const state = globalThis as unknown as { offered: string; target: string; told: string[] };
      Object.assign(state, { target, told: [] });
      dialog.showSaveDialog = (async (_window: unknown, options: Electron.SaveDialogOptions) => { state.offered = options.defaultPath!; return { canceled: !state.target, filePath: state.target }; }) as unknown as typeof dialog.showSaveDialog;
      dialog.showMessageBox = (async (_window: unknown, { message }: Electron.MessageBoxOptions) => { state.told.push(message); return { response: 0, checkboxChecked: false }; }) as unknown as typeof dialog.showMessageBox;
    }, file);
    const save = async () => {
      await ui.locator('#menu-button').click();
      await ui.locator('#save-pdf').click();
    };
    await save();
    await expect.poll(() => readFile(file, 'latin1').catch(() => '')).toMatch(/^%PDF-[\s\S]*%%EOF\s*$/);
    expect(path.basename(await app.evaluate(() => (globalThis as unknown as { offered: string }).offered))).toBe('a b c.pdf');
    const told = () => app.evaluate(() => (globalThis as unknown as { told: string[] }).told);
    expect(await told()).toEqual([]);
    await app.evaluate((_electron, target) => { (globalThis as unknown as { target: string }).target = target; }, path.join(userData, 'none', 'x.pdf'));
    await save();
    await expect.poll(told).toEqual(['The PDF could not be saved']);
  });
});

test.describe('closed tabs', () => {
  test('come back in order, in place and with their history', async ({ launch, site }) => {
    for (const name of ['a', 'b', 'c', 'd']) site.pages.set(`/${name}`, page(name.toUpperCase()));
    const { app, ui } = await launch();
    await open(ui, `${site.url}/a`);
    await expect(activeTab(ui)).toHaveText('A');
    await ui.evaluate(() => mellow.send({ type: 'new-tab' }));
    await open(ui, `${site.url}/b`);
    await expect(activeTab(ui)).toHaveText('B');
    await open(ui, `${site.url}/c`);
    await expect(activeTab(ui)).toHaveText('C');
    await ui.evaluate(() => mellow.send({ type: 'new-tab' }));
    await open(ui, `${site.url}/d`);
    await expect(activeTab(ui)).toHaveText('D');
    await tabs(ui).nth(1).click();
    await expect(activeTab(ui)).toHaveText('C');
    await pressInPage(app, '/c', 'W', ['control']);
    await expect(tabs(ui)).toHaveText(['A', 'D']);
    await expect(activeTab(ui)).toHaveText('D');
    await pressInPage(app, '/d', 'W', ['control']);
    await expect(tabs(ui)).toHaveText(['A']);
    await pressInPage(app, '/a', 'T', ['control', 'shift']);
    await expect(tabs(ui)).toHaveText(['A', 'D']);
    await expect(activeTab(ui)).toHaveText('D');
    await ui.evaluate(() => mellow.send({ type: 'reopen-tab' }));
    await expect(tabs(ui)).toHaveText(['A', 'C', 'D']);
    await expect(activeTab(ui)).toHaveText('C');
    await expect(ui.locator('#back')).toBeEnabled();
    await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().some((each) => each.getURL().endsWith('/c') && !each.isLoading()))).toBe(true);
    await ui.locator('#back').click();
    await expect(activeTab(ui)).toHaveText('B');
    await ui.evaluate(() => mellow.send({ type: 'reopen-tab' }));
    await ui.waitForTimeout(200);
    await expect(tabs(ui)).toHaveCount(3);
  });

  test('sleeping tabs come back too, empty ones do not, and clearing the data forgets them all', async ({ launch, site, userData }) => {
    site.pages.set('/a', page('A'));
    site.pages.set('/b', page('B'));
    await writeFile(path.join(userData, 'session.json'), JSON.stringify({ tabs: [{ url: `${site.url}/a`, title: 'A' }, { url: `${site.url}/b`, title: 'B' }], active: 0 }));
    const { app, ui } = await launch();
    await expect(tabs(ui)).toHaveText(['A', 'B']);
    await tabs(ui).nth(1).click({ button: 'middle' });
    await expect(tabs(ui)).toHaveText(['A']);
    await ui.evaluate(() => mellow.send({ type: 'new-tab' }));
    await expect(tabs(ui)).toHaveCount(2);
    await ui.evaluate(() => mellow.send({ type: 'close-tab', id: Number(document.querySelector<HTMLElement>('#tabs li:has([aria-current])')!.dataset.id) }));
    await expect(tabs(ui)).toHaveText(['A']);
    await ui.evaluate(() => mellow.send({ type: 'reopen-tab' }));
    await expect(tabs(ui)).toHaveText(['A', 'B']);
    await waitForPage(app, (url) => url.endsWith('/b'));
    await tabs(ui).nth(1).click({ button: 'middle' });
    await expect(tabs(ui)).toHaveText(['A']);
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as typeof dialog.showMessageBox; });
    await ui.evaluate(() => mellow.send({ type: 'clear-data' }));
    await expect.poll(() => stored(userData, 'history')).toEqual([]);
    await ui.evaluate(() => mellow.send({ type: 'reopen-tab' }));
    await ui.waitForTimeout(300);
    await expect(tabs(ui)).toHaveText(['A']);
  });
});

test.describe('pinned and muted tabs', () => {
  const four = (url: string) => ({ tabs: ['a', 'b', 'c'].map((name) => ({ url: `${url}/${name}`, title: name.toUpperCase() })), active: 0 });

  test('pinned tabs stay in front, small and through restarts', async ({ launch, site, userData }) => {
    for (const name of ['a', 'b', 'c']) site.pages.set(`/${name}`, page(name.toUpperCase()));
    await writeFile(path.join(userData, 'session.json'), JSON.stringify(four(site.url)));
    const first = await launch();
    const { ui } = first;
    const { labels, choose } = await catchMenu(first.app);
    const order = () => ui.locator('#tabs .tab').evaluateAll((all) => all.map((button) => (button as HTMLElement).title));
    await choose(ui, 'C', 'Pin tab');
    expect(await labels()).toEqual(['Duplicate tab', 'Open in Split View', 'New group with this tab', 'Pin tab', 'Mute tab', 'Never put this site to sleep', 'Close tab', 'Close other tabs', '(Reopen closed tab)']);
    await expect.poll(order).toEqual(['C (pinned)', 'A', 'B']);
    const pin = tabs(ui).first();
    expect((await pin.boundingBox())!.width).toBeLessThan(40);
    await expect(pin.locator('.close')).toBeHidden();
    await choose(ui, 'B', 'Pin tab');
    await expect.poll(order).toEqual(['C (pinned)', 'B (pinned)', 'A']);
    const id = Number(await tabs(ui).nth(2).getAttribute('data-id'));
    await ui.evaluate((tab) => mellow.send({ type: 'move-tab', id: tab, to: 0 }), id);
    await ui.waitForTimeout(150);
    expect(await order()).toEqual(['C (pinned)', 'B (pinned)', 'A']);
    await ui.evaluate((tab) => mellow.send({ type: 'move-tab', id: tab, to: 9 }), Number(await pin.getAttribute('data-id')));
    await expect.poll(order).toEqual(['B (pinned)', 'C (pinned)', 'A']);
    await tabs(ui).nth(1).click();
    await waitForPage(first.app, (url) => url.endsWith('/c'));
    await pressInPage(first.app, '/c', 'W', ['control']);
    await expect.poll(order).toEqual(['B (pinned)', 'A']);
    await ui.evaluate(() => mellow.send({ type: 'reopen-tab' }));
    await expect.poll(order).toEqual(['B (pinned)', 'C (pinned)', 'A']);
    await first.app.close();
    expect((await stored(userData, 'session')).tabs).toEqual([{ url: `${site.url}/b`, title: 'B', pinned: true, seen: expect.any(Number) }, { url: `${site.url}/c`, title: 'C', pinned: true, seen: expect.any(Number) }, { url: `${site.url}/a`, title: 'A', seen: expect.any(Number) }]);
    await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ startup: 'blank' }));
    const second = await launch();
    await expect(tabs(second.ui)).toHaveCount(3);
    await expect(activeTab(second.ui)).toHaveAttribute('title', 'New tab');
    const menu = await catchMenu(second.app);
    await expect(second.ui.locator('#tabs').getByRole('button', { name: 'Sleeping tab C (pinned)', exact: true })).toBeVisible();
    await menu.choose(second.ui, 'C (pinned)', 'Unpin tab');
    await expect(tabs(second.ui).nth(1)).not.toHaveClass(/pinned/);
    expect(await second.ui.locator('#tabs .tab').evaluateAll((all) => all.map((button) => (button as HTMLElement).title))).toEqual(['B (pinned)', 'C', 'New tab']);
  });

  test('a playing tab shows a speaker that silences it, also after a new page', async ({ launch, site }) => {
    site.pages.set('/game', page('Game', '<script>const a = new AudioContext(), g = a.createGain(), o = a.createOscillator(); g.gain.value = 0.004; o.connect(g).connect(a.destination); o.start();</script>'));
    site.pages.set('/silence', page('Silence'));
    const { app, ui } = await launch();
    await open(ui, `${site.url}/silence`);
    await expect(activeTab(ui)).toHaveText('Silence');
    await expect(ui.locator('.sound')).toBeHidden();
    await ui.mouse.move(5, 300);
    await expect(tabs(ui).locator('.close')).toHaveCSS('opacity', '1');
    await open(ui, `${site.url}/game`);
    await ui.getByRole('button', { name: 'Mute tab: Game' }).click();
    await expect.poll(() => mutedIn(app, '/game')).toBe(true);
    await expect(ui.getByRole('button', { name: 'Unmute tab: Game' })).toBeVisible();
    await open(ui, `${site.url}/silence`);
    await expect(ui.getByRole('button', { name: 'Unmute tab: Silence' })).toBeVisible();
  });
});

for (const theme of ['light', 'dark'] as const) {
  test(`the find bar, zoom and pinned tabs are accessible in the ${theme} theme`, async ({ launch, site, userData }) => {
    site.pages.set('/a', page('A', 'cat'));
    await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ theme }));
    await writeFile(path.join(userData, 'session.json'), JSON.stringify({ tabs: [{ url: `${site.url}/a`, title: 'A', pinned: true }, { url: `${site.url}/a`, title: 'A' }], active: 1 }));
    const { app, ui } = await launch();
    await expect(activeTab(ui)).toHaveText('A');
    await ui.evaluate(() => mellow.send({ type: 'zoom', by: 1 }));
    await expect(ui.locator('#page-zoom')).toBeVisible();
    await waitForPage(app, (url) => url.endsWith('/a'));
    await pressInPage(app, '/a', 'F', ['control']);
    await findText(ui).fill('cat');
    await expect(found(ui)).toHaveText('1 of 1');
    expect((await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
    await ui.locator('#menu-button').click();
    expect((await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
  });
}
