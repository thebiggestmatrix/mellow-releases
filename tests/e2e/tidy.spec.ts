import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, catchMenu, open, openPrivate, pressInPage, pressMouse, shownPages, showPart, tabs, test, waitForPage } from './app.ts';

const page = (title: string, body = '', head = '') => `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{margin:0}div,p,aside{margin:0;height:100px}</style>${head}${body}`;
const settings = async (userData: string) => JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'));
const store = (userData: string, value: object) => writeFile(path.join(userData, 'settings.json'), JSON.stringify(value));
const bar = (ui: Page) => ui.locator('#hide-bar');
const pick = async (ui: Page, item: string) => {
  await ui.locator('#menu-button').click();
  await ui.locator(item).click();
};
const start = async (ui: Page) => {
  await pick(ui, '#toggle-hiding');
  await expect(bar(ui)).toBeVisible();
};
const overlay = (target: Page) => target.locator('html > div[popover]');
const point = async (app: ElectronApplication, part: string, x: number, y: number) => {
  await app.evaluate(({ webContents }, [text, left, top]) => {
    webContents.getAllWebContents().find((contents) => contents.getURL().includes(text as string))!.sendInputEvent({ type: 'mouseMove', x: left as number, y: top as number });
  }, [part, x, y] as const);
};
const colorAt = (app: ElectronApplication, part: string, x: number, y: number) => app.evaluate(async ({ webContents }, [text, left, top]) => {
  const contents = webContents.getAllWebContents().find((each) => each.getURL().includes(text as string))!;
  const image = await contents.capturePage().catch(() => null);
  const inner = await Promise.race([contents.executeJavaScript('innerWidth').catch(() => 0), new Promise((resolve) => setTimeout(resolve, 1_000))]) as number | undefined;
  if (!image || image.isEmpty() || !inner) return NaN;
  const { width } = image.getSize();
  const scale = width / inner;
  const at = (Math.round((top as number) * scale) * width + Math.round((left as number) * scale)) * 4;
  const [blue, green, red] = image.toBitmap().subarray(at, at + 3);
  return (red! + green! + blue!) / 3;
}, [part, x, y] as const);
const axe = async (ui: Page, area: string) => expect((await new AxeBuilder({ page: ui }).setLegacyMode().include(area).analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html])).toEqual([]);

test('a clicked element disappears for good, one click at a time, and can be brought back', async ({ launch, site, userData }) => {
  const body = '<div id="top">top</div><aside class="promo"><p>advert</p></aside><div id="content" onclick="document.title=\'clicked\'">content</div><div><p>loose</p></div>';
  for (const each of ['/a', '/b']) site.pages.set(each, page(each.slice(1), body));
  const first = await launch();
  await open(first.ui, `${site.url}/a`);
  const a = await waitForPage(first.app, (url) => url.endsWith('/a'));
  await expect(activeTab(first.ui)).toHaveText('a');
  await expect(bar(first.ui)).toBeHidden();
  await start(first.ui);
  await expect(overlay(a)).toHaveCount(1);
  await axe(first.ui, '#hide-bar');
  await expect(bar(first.ui).getByRole('button', { name: 'Undo' })).toBeDisabled();
  await point(first.app, '/a', 50, 150);
  await pressMouse(first.app, '/a', 50, 150);
  await expect(a.locator('.promo')).toBeHidden();
  await expect(bar(first.ui)).toContainText('Hidden here: 1');
  await pressMouse(first.app, '/a', 50, 150);
  await expect(a.locator('#content')).toBeHidden();
  expect(await a.title()).toBe('a');
  await bar(first.ui).getByRole('button', { name: 'Undo' }).click();
  await expect(a.locator('#content')).toBeVisible();
  await expect(a.locator('.promo')).toBeHidden();
  await bar(first.ui).getByRole('button', { name: 'Done' }).click();
  await expect(bar(first.ui)).toBeHidden();
  await expect(overlay(a)).toHaveCount(0);
  await pressMouse(first.app, '/a', 50, 150);
  await expect.poll(() => a.title()).toBe('clicked');

  await open(first.ui, `${site.url}/b`);
  const b = await waitForPage(first.app, (url) => url.endsWith('/b'));
  await expect(activeTab(first.ui)).toHaveText('b');
  await expect(b.locator('.promo')).toBeHidden();
  await expect(b.locator('#top')).toBeVisible();
  await open(first.ui, `${site.url.replace('127.0.0.1', 'localhost')}/a`);
  await expect(activeTab(first.ui)).toHaveText('a');
  await expect((await waitForPage(first.app, (url) => url.startsWith('http://localhost'))).locator('.promo')).toBeVisible();
  await expect.poll(async () => (await settings(userData)).hidden).toEqual([{ host: '127.0.0.1', path: '', selector: 'aside.promo' }]);
  await first.app.close();

  const second = await launch({ args: [`${site.url}/a`] });
  const again = await waitForPage(second.app, (url) => url.startsWith('http://127') && url.endsWith('/a'));
  await expect(activeTab(second.ui)).toHaveText('a');
  await expect(again.locator('.promo')).toBeHidden();
  await start(second.ui);
  await bar(second.ui).getByRole('button', { name: 'Show hidden' }).click();
  await expect(again.locator('.promo')).toBeVisible();
  await expect.poll(async () => (await settings(userData)).hidden).toEqual([]);
});

test('a late message meant for the previous page does not bring hidden elements or the usual look back', async ({ launch, site, userData }) => {
  site.pages.set('/a', page('a', '<aside class="promo">advert</aside><p>text</p>'));
  await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ hidden: [{ host: '127.0.0.1', path: '', selector: 'aside.promo' }], styles: [['127.0.0.1', 'p { color: rgb(1, 2, 3) }']] }));
  const { app, ui } = await launch({ args: [`${site.url}/a`] });
  const a = await waitForPage(app, (url) => url.endsWith('/a'));
  await expect(activeTab(ui)).toHaveText('a');
  await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((contents) => contents.getURL().endsWith('/a'))!.mainFrame.send('page:outfit', { hidden: [], style: '' }));
  await a.waitForTimeout(200);
  await expect(a.locator('.promo')).toBeHidden();
  await expect(a.locator('p')).toHaveCSS('color', 'rgb(1, 2, 3)');
});

test('an element without a name of its own is hidden only on its page, also when the page changes without loading', async ({ launch, site }) => {
  const body = '<main><div>first</div><div>second</div><div>third</div></main>';
  for (const each of ['/a', '/b']) site.pages.set(each, page(each.slice(1), body));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  const a = await waitForPage(app, (url) => url.endsWith('/a'));
  await expect(activeTab(ui)).toHaveText('a');
  await start(ui);
  await pressMouse(app, '/a', 50, 150);
  await expect(a.getByText('second')).toBeHidden();
  await expect(a.getByText('third')).toBeVisible();
  await a.evaluate(() => history.pushState(null, '', '/b'));
  await expect(a.getByText('second')).toBeVisible();
  await a.evaluate(() => history.back());
  await expect(a.getByText('second')).toBeHidden();
  await open(ui, `${site.url}/b`);
  await expect(activeTab(ui)).toHaveText('b');
  await expect((await waitForPage(app, (url) => url.endsWith('/b'))).getByText('second')).toBeVisible();
});

test('choosing ends with Escape, with a new page and in reader mode, and a page dialog can be hidden too', async ({ launch, site }) => {
  site.pages.set('/a', page('a', '<div id="x">x</div>'));
  site.pages.set('/window', page('window', '<div id="x">x</div><dialog id="consent" style="width:300px;height:200px">consent</dialog><script>consent.showModal()</script>'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('a');
  await start(ui);
  await pressInPage(app, '/a', 'Escape');
  await expect(bar(ui)).toBeHidden();
  await start(ui);
  await bar(ui).getByRole('button', { name: 'Done' }).focus();
  await ui.keyboard.press('Escape');
  await expect(bar(ui)).toBeHidden();
  await start(ui);
  await open(ui, `${site.url}/window`);
  await expect(activeTab(ui)).toHaveText('window');
  await expect(bar(ui)).toBeHidden();
  const target = await waitForPage(app, (url) => url.endsWith('/window'));
  await start(ui);
  const box = (await target.locator('#consent').boundingBox())!;
  await pressMouse(app, '/window', Math.round(box.x + 100), Math.round(box.y + 100));
  await expect(target.locator('#consent')).toBeHidden();
});

test('the page menu hides the element under the pointer, at any zoom, and a frame as a whole', async ({ launch, site }) => {
  site.pages.set('/a', page('a', '<div id="top">top</div><div id="bottom">bottom</div><iframe src="/frame" style="display:block;border:0;width:300px;height:100px" class="film"></iframe>'));
  site.pages.set('/frame', page('frame', '<p id="inside">inside</p>'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  const a = await waitForPage(app, (url) => url.endsWith('/a'));
  await expect(activeTab(ui)).toHaveText('a');
  await ui.evaluate(() => (globalThis as unknown as { mellow: { send(value: unknown): void } }).mellow.send({ type: 'zoom', by: 1 }));
  await expect.poll(() => a.evaluate(() => devicePixelRatio)).toBeGreaterThan(1);
  const menu = await catchMenu(app);
  await a.locator('.film').click({ button: 'right', position: { x: 40, y: 40 } });
  await menu.pick('Hide this element');
  await expect(a.locator('.film')).toBeHidden();
  await expect(bar(ui)).toContainText('Hidden here: 1');
  await bar(ui).getByRole('button', { name: 'Done' }).click();
  await menu.openOn(a.locator('#bottom'));
  await menu.pick('Hide this element');
  await expect(a.locator('#bottom')).toBeHidden();
  await expect(a.locator('#top')).toBeVisible();
});

test('a page can neither hide elements itself nor read what was hidden, and a private window keeps nothing', async ({ launch, site, userData }) => {
  site.pages.set('/a', page('a', '<div id="x">x</div><script>window.seen=[];new MutationObserver((l)=>l.forEach((m)=>m.addedNodes.forEach((n)=>seen.push(n.nodeName)))).observe(document,{childList:true,subtree:true})</script>'));
  const { app, ui } = await launch();
  const privateUi = await openPrivate(app, ui);
  await open(privateUi, `${site.url}/a`);
  const a = await waitForPage(app, (url) => url.endsWith('/a'));
  await expect(activeTab(privateUi)).toHaveText('a');
  expect(await a.evaluate(() => ['pickerCode', 'mellow', 'ipcRenderer'].filter((name) => name in globalThis))).toEqual([]);
  await start(privateUi);
  await expect(overlay(a)).toBeAttached();
  await a.evaluate(() => {
    const cover = document.querySelector('html > div[popover]')!;
    cover.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 50, clientY: 50 }));
    return cover.shadowRoot;
  });
  await a.waitForTimeout(150);
  await expect(a.locator('#x')).toBeVisible();
  await pressMouse(app, '/a', 50, 50);
  await expect(a.locator('#x')).toBeHidden();
  expect((await settings(userData)).hidden ?? []).toEqual([]);
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('a');
  await expect.poll(async () => (await Promise.all(app.windows().filter((each) => each.url().endsWith('/a')).map((each) => each.locator('#x').isVisible()))).sort()).toEqual([false, true]);
});

test('light pages turn dark in the dark theme, also in frames, and a site can be left alone', async ({ launch, site, userData }) => {
  await store(userData, { theme: 'dark', dimming: 'on' });
  const other = site.url.replace('127.0.0.1', 'localhost');
  site.pages.set('/light', page('light', `<div>text</div><iframe src="${other}/frame" style="border:0;display:block;width:300px;height:100px"></iframe><iframe src="/frame" style="border:0;display:block;width:300px;height:100px"></iframe>`, '<style>html,body{background:#fff;color:#111;height:100%}</style>'));
  site.pages.set('/frame', page('frame', '', '<style>html{background:#fff}</style>'));
  site.pages.set('/dark', page('dark', '', '<style>html{background:#fff}@media(prefers-color-scheme:dark){html{background:rgb(90,90,90)}}</style>'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/dark`);
  await expect(activeTab(ui)).toHaveText('dark');
  await expect.poll(() => colorAt(app, '/dark', 100, 100)).toBeCloseTo(90, -1);
  await open(ui, `${site.url}/light`);
  await expect(activeTab(ui)).toHaveText('light');
  await expect.poll(() => colorAt(app, '/light', 200, 50)).toBeLessThan(60);
  for (const y of [150, 250]) await expect.poll(() => colorAt(app, '/light', 200, y)).toBeLessThan(60);
  await ui.locator('#menu-button').click();
  const dimming = ui.getByRole('switch', { name: 'Darken 127.0.0.1' });
  await expect(dimming).toBeChecked();
  await dimming.click();
  await expect(dimming).not.toBeChecked();
  await expect.poll(() => colorAt(app, '/light', 200, 50)).toBeGreaterThan(240);
  for (const y of [150, 250]) await expect.poll(() => colorAt(app, '/light', 200, y)).toBeGreaterThan(240);
  await expect.poll(async () => (await settings(userData)).undimmed).toEqual(['127.0.0.1']);
  await dimming.click();
  await expect.poll(() => colorAt(app, '/light', 200, 50)).toBeLessThan(60);
  await ui.keyboard.press('Escape');
  await ui.evaluate(() => (globalThis as unknown as { mellow: { send(value: unknown): void } }).mellow.send({ type: 'set-theme', theme: 'light' }));
  await expect.poll(() => colorAt(app, '/light', 200, 50)).toBeGreaterThan(240);
  await ui.locator('#menu-button').click();
  await expect(ui.locator('#dimming')).toBeHidden();
});

test('dimming follows the address, a wake up, a crash and open developer tools', async ({ launch, site, userData }) => {
  await store(userData, { theme: 'dark', dimming: 'on', undimmed: ['localhost'] });
  site.pages.set('/a', page('a', '', '<style>html{background:#fff}</style>'));
  site.pages.set('/transition', (_request, response) => response.writeHead(302, { location: `${site.url.replace('127.0.0.1', 'localhost')}/a` }).end());
  const { app, ui } = await launch();
  const color = () => colorAt(app, '/a', 100, 100);
  const go = async (url: string) => {
    await open(ui, url);
    await expect(ui.locator('#address-form')).not.toHaveClass(/loading/);
  };
  await go(`${site.url}/a`);
  await expect.poll(color).toBeLessThan(60);
  await go(`${site.url}/transition`);
  await expect.poll(color).toBeGreaterThan(240);
  await go(`${site.url}/a`);
  await expect.poll(color).toBeLessThan(60);
  const contents = (code: string) => app.evaluate(async ({ webContents }, code) => {
    const target = webContents.getAllWebContents().find((each) => each.getURL().endsWith('/a'))!;
    if (code === 'crash') target.forcefullyCrashRenderer();
    else if (code === 'tools') target.openDevTools({ mode: 'detach', activate: false });
    else target.closeDevTools();
  }, code);
  await contents('tools');
  await ui.waitForTimeout(700);
  await expect.poll(color).toBeLessThan(60);
  await contents('close');
  await contents('crash');
  await expect(ui.locator('#error')).toBeVisible();
  await ui.evaluate(() => (globalThis as unknown as { mellow: { send(value: unknown): void } }).mellow.send({ type: 'reload', fresh: false }));
  await expect.poll(color).toBeLessThan(60);
});

test('without the setting pages keep their own look and the menu says nothing about it', async ({ launch, site, userData }) => {
  await store(userData, { theme: 'dark' });
  site.pages.set('/light', page('light', '', '<style>html{background:#fff}</style>'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/light`);
  await expect(activeTab(ui)).toHaveText('light');
  await expect.poll(() => colorAt(app, '/light', 100, 100)).toBeGreaterThan(240);
  expect(await (await waitForPage(app, (url) => url.endsWith('/light'))).evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('normal');
  await ui.locator('#menu-button').click();
  await expect(ui.locator('#dimming')).toBeHidden();
});

for (const folded of [false, true]) {
  test(`hidden side tabs${folded ? ' folded to icons' : ''} slide out at the left edge and give the page the whole width`, async ({ launch, site, userData }) => {
    await store(userData, { layout: 'side', sideTabs: 'hidden', sideFolded: folded });
    for (const each of ['/a', '/b']) site.pages.set(each, page(each.slice(1), `<div>${each}</div>`));
    const { app, ui } = await launch();
    await open(ui, `${site.url}/a`);
    await expect(activeTab(ui)).toHaveText('a');
    const strip = ui.locator('#tab-strip');
    const isOut = async () => (await strip.evaluate((element) => element.getBoundingClientRect().right)) > 40;
    const onTop = () => app.evaluate(({ BaseWindow }) => (BaseWindow.getAllWindows()[0]!.contentView.children.at(-1) as Electron.WebContentsView).webContents.getURL().split(':')[0]);
    await expect.poll(async () => (await shownPages(app))['/a']!.x).toBe(6);
    await expect.poll(isOut).toBe(false);
    await ui.mouse.move(2, 300);
    await expect.poll(isOut).toBe(true);
    await expect.poll(onTop).toBe('mellow');
    expect((await shownPages(app))['/a']!.x).toBe(6);
    await ui.locator('#new-tab').click();
    await expect(tabs(ui)).toHaveCount(2);
    await expect.poll(isOut).toBe(true);
    await ui.mouse.move(600, 300);
    await expect.poll(isOut).toBe(false);
    await open(ui, `${site.url}/b`);
    await expect(activeTab(ui)).toHaveText('b');
    await ui.mouse.move(2, 300);
    await expect.poll(isOut).toBe(true);
    await tabs(ui).first().click();
    await expect(activeTab(ui)).toHaveText('a');
    await ui.mouse.move(600, 300);
    await expect.poll(onTop).toBe('http');
    await ui.locator('#address').focus();
    for (let step = 0; step < 40 && !(await strip.evaluate((element) => element.contains(document.activeElement))); step++) await ui.keyboard.press('Tab');
    await expect.poll(isOut).toBe(true);
    await ui.locator('#address').focus();
    await expect.poll(isOut).toBe(false);
  });
}

test('a short brush against the edge does not open the tabs, and dragging a tab or a menu keeps them in place', async ({ launch, site, userData }) => {
  await store(userData, { layout: 'side', sideTabs: 'hidden' });
  for (const each of ['/a', '/b']) site.pages.set(each, page(each.slice(1)));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('a');
  const isOut = () => ui.evaluate(() => document.body.classList.contains('side-out'));
  await ui.mouse.move(2, 300);
  await ui.mouse.move(300, 300);
  await ui.waitForTimeout(300);
  expect(await isOut()).toBe(false);
  await ui.mouse.move(2, 300);
  await expect.poll(isOut).toBe(true);
  await tabs(ui).first().hover();
  await ui.mouse.down();
  await ui.mouse.move(700, 400, { steps: 5 });
  expect(await isOut()).toBe(true);
  await ui.mouse.move(100, 200, { steps: 5 });
  await ui.mouse.up();
  await ui.mouse.move(700, 400);
  await expect.poll(isOut).toBe(false);
  await expect.poll(async () => (await shownPages(app))['/a']!.x).toBe(6);
  await pick(ui, '#open-settings');
  await showPart(ui, 'tabs');
  await ui.locator('#settings').getByRole('group', { name: 'Tabs on the side' }).getByRole('radio', { name: 'Always visible' }).click();
  await expect.poll(async () => (await shownPages(app))['/a']!.x).toBeGreaterThan(150);
  await axe(ui, '#settings');
});

for (const [theme, layout] of [['light', 'top'], ['dark', 'side']] as const) {
  test(`the hiding bar and slid out tabs fit the smallest window with large text: ${theme}`, async ({ launch, site, userData }) => {
    await store(userData, { theme, layout, sideTabs: 'hidden', size: 130 });
    site.pages.set('/a', page('a', '<div id="x">x</div>'));
    const { app, ui } = await launch();
    await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(10, 10));
    await open(ui, `${site.url}/a`);
    await expect(activeTab(ui)).toHaveText('a');
    await start(ui);
    await pressMouse(app, '/a', 40, 40);
    await expect(bar(ui)).toContainText('Hidden here: 1');
    await axe(ui, '#hide-bar');
    expect(await bar(ui).evaluate((element) => {
      const box = element.getBoundingClientRect();
      return [...element.children].every((child) => child.getBoundingClientRect().right <= box.right + 1 && child.getBoundingClientRect().bottom <= box.bottom + 1) && box.right <= innerWidth;
    })).toBe(true);
    const barBottom = await bar(ui).evaluate((element) => element.getBoundingClientRect().bottom * 1.3);
    expect((await shownPages(app))['/a']!.y).toBeGreaterThanOrEqual(Math.floor(barBottom));
  });
}

test('on Linux the edge of the page brings hidden side tabs too, but not while something is dragged', async ({ launch, site, userData }) => {
  test.skip(process.platform !== 'linux', 'Linux keeps the first pixels of a window for resizing');
  await store(userData, { layout: 'side', sideTabs: 'hidden' });
  site.pages.set('/a', page('a', '<div>a</div>'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('a');
  const isOut = () => ui.locator('#tab-strip').evaluate((element) => element.getBoundingClientRect().right > 40);
  const move = (x: number, button = 'none') => app.evaluate(({ webContents }, [left, held]) => {
    webContents.getAllWebContents().find((contents) => contents.getURL().endsWith('/a'))!.emit('before-mouse-event', {}, { type: 'mouseMove', x: left, y: 300, button: held });
  }, [x, button] as const);
  await move(2, 'left');
  await ui.waitForTimeout(500);
  expect(await isOut()).toBe(false);
  await move(2);
  await move(200);
  await ui.waitForTimeout(500);
  expect(await isOut()).toBe(false);
  await move(2);
  await expect.poll(isOut).toBe(true);
});
