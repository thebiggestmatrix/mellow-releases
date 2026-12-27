import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, address, catchMenu, type Mellow, open, openPrivate, pressMouse, shownPages, tabs, test, waitForPage } from './app.ts';

const page = (title: string, body = '') => `<!doctype html><title>${title}</title><h1>${title}</h1>${body}`;
const divider = (ui: Page) => ui.getByRole('separator', { name: 'Page widths in Split View' });
const other = (ui: Page) => ui.locator('.other-pane:visible');
const paths = async (app: ElectronApplication) => Object.keys(await shownPages(app)).sort();

async function fill({ ui }: Mellow, url: string, names: string[]): Promise<void> {
  for (const [index, name] of names.entries()) {
    if (index) await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
    await open(ui, `${url}/${name}`);
    await expect(activeTab(ui)).toHaveText(name.toUpperCase());
  }
}
const serve = (pages: Map<string, unknown>, names: string[]) => names.forEach((name) => pages.set(`/${name}`, page(name.toUpperCase())));

test('the menu opens an empty page next to the current one, and a click decides which is in use', async ({ launch, site }) => {
  serve(site.pages, ['a', 'b']);
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, ['a']);
  const whole = (await shownPages(app))['/a']!;
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.getByRole('button', { name: 'Split View', exact: true }).click();
  await expect(tabs(ui)).toHaveCount(2);
  await expect(address(ui)).toBeFocused();
  await expect(address(ui)).toHaveValue('');
  await expect(ui.locator('#start')).toBeVisible();
  await open(ui, `${site.url}/b`);
  await expect.poll(() => paths(app)).toEqual(['/a', '/b']);
  await ui.getByRole('button', { name: 'Menu' }).click();
  await expect(ui.getByRole('button', { name: 'End Split View', exact: true })).toHaveClass(/on/);
  await ui.keyboard.press('Escape');
  const { '/a': left, '/b': right } = await shownPages(app);
  expect(left!.x).toBe(whole.x);
  expect(left!.x + left!.width).toBeLessThan(right!.x);
  expect(right!.x + right!.width).toBe(whole.x + whole.width);
  expect(Math.abs(left!.width - right!.width)).toBeLessThanOrEqual(1);
  expect([left!.y, left!.height]).toEqual([right!.y, right!.height]);

  await expect(activeTab(ui)).toHaveText('B');
  await pressMouse(app, '/a');
  await expect(activeTab(ui)).toHaveText('A');
  await expect(address(ui)).toHaveValue(`${site.url}/a`);
  await expect.poll(() => paths(app)).toEqual(['/a', '/b']);
  await pressMouse(app, '/b');
  await expect(activeTab(ui)).toHaveText('B');

  await ui.getByRole('button', { name: 'Close tab B', exact: true }).click();
  await expect(activeTab(ui)).toHaveText('A');
  await expect.poll(async () => (await shownPages(app))['/a']).toEqual(whole);
  await expect(divider(ui)).toBeHidden();
});

test('a tab joins and leaves from its menu, and other tabs show the pair on return', async ({ launch, site }) => {
  serve(site.pages, ['a', 'b', 'c']);
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, ['a', 'b', 'c']);
  const menu = await catchMenu(app);
  await menu.choose(ui, 'A', 'Open in Split View');
  await expect(tabs(ui)).toHaveText(['B', 'C', 'A']);
  await expect.poll(() => paths(app)).toEqual(['/a', '/c']);
  await expect(activeTab(ui)).toHaveText('A');
  await expect(ui.getByRole('button', { name: 'A (in Split View with: C)' })).toBeVisible();
  await tabs(ui).first().click();
  await expect.poll(() => paths(app)).toEqual(['/b']);
  await tabs(ui).nth(1).click();
  await expect.poll(() => paths(app)).toEqual(['/a', '/c']);
  await expect(activeTab(ui)).toHaveText('C');
  await menu.choose(ui, 'B', 'Open in Split View');
  await expect.poll(() => paths(app)).toEqual(['/a', '/b', '/c']);
  await expect(tabs(ui)).toHaveText(['C', 'A', 'B']);
  await expect(activeTab(ui)).toHaveText('B');
  await menu.choose(ui, 'A (in Split View with: C, B)', 'Take out of Split View');
  await expect.poll(() => paths(app)).toEqual(['/b', '/c']);
  await expect(tabs(ui)).toHaveText(['C', 'B', 'A']);
  await menu.choose(ui, 'C (in Split View with: B)', 'End Split View');
  await expect.poll(() => paths(app)).toEqual(['/b']);
  await expect(tabs(ui)).toHaveCount(3);
});

test('the divider follows the mouse and the keyboard, and the pair comes back after a restart', async ({ launch, site, userData }) => {
  serve(site.pages, ['a', 'b']);
  const first = await launch();
  await fill(first, site.url, ['a', 'b']);
  await (await catchMenu(first.app)).choose(first.ui, 'A', 'Open in Split View');
  await expect.poll(() => paths(first.app)).toEqual(['/a', '/b']);
  const width = async (app: ElectronApplication, name: string) => (await shownPages(app))[name]!.width;
  const even = await width(first.app, '/b');
  const box = (await divider(first.ui).boundingBox())!;
  await first.ui.mouse.move(box.x + box.width / 2, 300);
  await first.ui.mouse.down();
  await first.ui.mouse.move(box.x + 200, 320, { steps: 5 });
  await first.ui.mouse.up();
  await expect.poll(async () => Math.abs((await width(first.app, '/b')) - even - 195)).toBeLessThan(8);
  await divider(first.ui).dblclick();
  await expect.poll(() => width(first.app, '/b')).toBe(even);
  await divider(first.ui).focus();
  await first.ui.keyboard.press('ArrowLeft');
  await expect(divider(first.ui)).toHaveAttribute('aria-valuenow', '45');
  await first.ui.keyboard.press('Home');
  await expect(divider(first.ui)).toHaveAttribute('aria-valuenow', '20');
  await first.ui.keyboard.press('ArrowLeft');
  await expect(divider(first.ui)).toHaveAttribute('aria-valuenow', '20');
  const narrow = await width(first.app, '/b');
  await first.app.close();
  const saved = JSON.parse(await readFile(path.join(userData, 'session.json'), 'utf8'));
  expect(saved.tabs.map(({ split }: { split?: number }) => split ?? null)).toEqual([20, null]);

  const second = await launch();
  await expect.poll(() => paths(second.app)).toEqual(['/a', '/b']);
  expect(await width(second.app, '/b')).toBe(narrow);
  await expect(divider(second.ui)).toHaveAttribute('aria-valuenow', '20');
});

test('dragging a tab onto the page puts it on the chosen side, and Escape leaves everything alone', async ({ launch, site }) => {
  serve(site.pages, ['a', 'b', 'c']);
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, ['a', 'b', 'c']);
  const { x, y, width, height } = (await shownPages(app))['/c']!;
  const carry = async (index: number, part: number) => {
    const from = (await tabs(ui).nth(index).boundingBox())!;
    await ui.mouse.move(from.x + 20, from.y + 10);
    await ui.mouse.down();
    await ui.mouse.move(x + width * part, y + height / 2, { steps: 6 });
  };
  const zone = ui.locator('#drop-zone');
  await carry(0, 0.8);
  await expect(zone).toBeVisible();
  await ui.keyboard.press('Escape');
  await expect(zone).toBeHidden();
  await ui.mouse.up();
  await expect(tabs(ui)).toHaveText(['A', 'B', 'C']);
  expect(await paths(app)).toEqual(['/c']);

  await carry(0, 0.2);
  await ui.mouse.up();
  await expect(zone).toBeHidden();
  await expect(tabs(ui)).toHaveText(['B', 'A', 'C']);
  await expect(activeTab(ui)).toHaveText('A');
  const placed = await shownPages(app);
  expect(placed['/a']!.x).toBeLessThan(placed['/c']!.x);

  await carry(0, 0.8);
  await ui.mouse.up();
  await expect(tabs(ui)).toHaveText(['A', 'C', 'B']);
  await expect.poll(() => paths(app)).toEqual(['/a', '/b', '/c']);
});

test('four pages fill the window, and closing them one by one gives the space back', async ({ launch, site }) => {
  const names = ['a', 'b', 'c', 'd', 'e'];
  serve(site.pages, names);
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, names);
  const whole = (await shownPages(app))['/e']!;
  await tabs(ui).first().click();
  await expect(activeTab(ui)).toHaveText('A');
  const menu = await catchMenu(app);
  await menu.choose(ui, 'B', 'Open in Split View');
  await menu.choose(ui, 'C', 'Open in Split View');
  await expect.poll(() => paths(app)).toEqual(['/a', '/b', '/c']);
  const three = await shownPages(app);
  expect(three['/a']!.height).toBe(whole.height);
  expect([three['/b']!.x, three['/b']!.width]).toEqual([three['/c']!.x, three['/c']!.width]);
  expect(three['/b']!.y + three['/b']!.height).toBeLessThan(three['/c']!.y);
  await menu.choose(ui, 'D', 'Open in Split View');
  await expect.poll(() => paths(app)).toEqual(['/a', '/b', '/c', '/d']);
  const four = await shownPages(app);
  expect(four['/b']).toEqual(three['/b']);
  expect(four['/c']).toEqual(three['/c']);
  expect([four['/d']!.x, four['/d']!.y]).toEqual([whole.x, four['/c']!.y]);
  expect(four['/a']!.y + four['/a']!.height).toBeLessThan(four['/d']!.y);
  await menu.openOn(tabs(ui).filter({ hasText: 'E' }));
  expect(await menu.labels()).toContain('(Open in Split View)');
  await expect(ui.getByRole('separator', { name: 'Page widths in Split View' })).toBeVisible();
  await expect(ui.getByRole('separator', { name: 'Page heights in Split View' })).toBeVisible();

  await pressMouse(app, '/c');
  await expect(activeTab(ui)).toHaveText('C');
  await expect.poll(() => paths(app)).toEqual(['/a', '/b', '/c', '/d']);
  await ui.getByRole('button', { name: 'Close tab C', exact: true }).click();
  await expect(activeTab(ui)).toHaveText('D');
  await expect.poll(() => paths(app)).toEqual(['/a', '/b', '/d']);
  await ui.getByRole('button', { name: 'Close tab A', exact: true }).click();
  await ui.getByRole('button', { name: 'Close tab B', exact: true }).click();
  await expect.poll(async () => (await shownPages(app))['/d']).toEqual(whole);
  await expect(divider(ui)).toBeHidden();
});

test('an empty page joins from the menu of a tab, and each empty page keeps its own place', async ({ launch, site }) => {
  serve(site.pages, ['a']);
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, ['a']);
  await ui.evaluate(() => mellow.send({ type: 'toggle-split' }));
  const menu = await catchMenu(app);
  await menu.choose(ui, 'A (in Split View with: New tab)', 'Add a page to Split View');
  await expect(tabs(ui)).toHaveCount(3);
  await menu.choose(ui, 'A (in Split View with: New tab, New tab)', 'Add a page to Split View');
  await expect(tabs(ui)).toHaveCount(4);
  await expect(other(ui)).toHaveCount(2);
  const middle = await ui.locator('#stage').evaluate((stage) => ({ x: stage.getBoundingClientRect().left + stage.clientWidth / 2, y: stage.getBoundingClientRect().top + stage.clientHeight / 2 }));
  const boxes = [await ui.locator('main').boundingBox(), ...(await Promise.all([0, 1].map((index) => other(ui).nth(index).boundingBox())))].map((box) => `${box!.x + 9 > middle.x} ${box!.y + 9 > middle.y}`);
  expect(boxes.sort()).toEqual(['false true', 'true false', 'true true']);
  await menu.openOn(tabs(ui).first());
  expect(await menu.labels()).toContain('(Add a page to Split View)');
  await other(ui).first().click();
  await expect(other(ui)).toHaveCount(2);
  await expect(tabs(ui).nth(1).locator('.tab')).toHaveAttribute('aria-current', 'true');
});

test('the second divider sets heights by mouse and keyboard, and four pages come back after a restart', async ({ launch, site, userData }) => {
  const names = ['a', 'b', 'c', 'd'];
  serve(site.pages, names);
  const first = await launch();
  await fill(first, site.url, names);
  const menu = await catchMenu(first.app);
  for (const name of ['A', 'B', 'C']) await menu.choose(first.ui, name, 'Open in Split View');
  await expect.poll(() => paths(first.app)).toEqual(['/a', '/b', '/c', '/d']);
  await expect(tabs(first.ui)).toHaveText(['D', 'A', 'B', 'C']);
  const rows = (ui: Page) => ui.getByRole('separator', { name: 'Page heights in Split View' });
  const height = async (app: ElectronApplication, name: string) => (await shownPages(app))[name]!.height;
  const even = await height(first.app, '/a');
  const box = (await rows(first.ui).boundingBox())!;
  await first.ui.mouse.move(box.x + 40, box.y + box.height / 2);
  await first.ui.mouse.down();
  await first.ui.mouse.move(box.x + 60, box.y + 100, { steps: 5 });
  await first.ui.mouse.up();
  await expect.poll(async () => Math.abs((await height(first.app, '/a')) - even - 95)).toBeLessThan(8);
  await rows(first.ui).dblclick({ position: { x: 40, y: 4 } });
  await expect.poll(() => height(first.app, '/a')).toBe(even);
  await rows(first.ui).focus();
  await first.ui.keyboard.press('ArrowUp');
  await expect(rows(first.ui)).toHaveAttribute('aria-valuenow', '45');
  await first.ui.keyboard.press('End');
  await expect(rows(first.ui)).toHaveAttribute('aria-valuenow', '80');
  await expect(divider(first.ui)).toHaveAttribute('aria-valuenow', '50');
  await expect.poll(() => height(first.app, '/a')).toBeGreaterThan(even + 50);
  const frames = await shownPages(first.app);
  await first.app.close();
  const saved = JSON.parse(await readFile(path.join(userData, 'session.json'), 'utf8'));
  expect(saved.tabs.map(({ split, level }: { split?: number; level?: number }) => [split ?? null, level ?? null])).toEqual([[50, 80], [50, null], [50, null], [null, null]]);
  const second = await launch();
  await expect.poll(() => shownPages(second.app)).toEqual(frames);
});

test('a dragged tab shows where it will land and takes that quarter', async ({ launch, site }) => {
  const names = ['a', 'b', 'c', 'd', 'e'];
  serve(site.pages, names);
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, names);
  const area = (await shownPages(app))['/e']!;
  const zone = ui.locator('#drop-zone');
  const carry = async (name: string, partX: number, partY: number) => {
    const from = (await tabs(ui).filter({ hasText: name }).boundingBox())!;
    await ui.mouse.move(from.x + 20, from.y + 10);
    await ui.mouse.down();
    await ui.mouse.move(area.x + area.width * partX, area.y + area.height * partY, { steps: 6 });
  };
  await carry('A', 0.8, 0.5);
  await ui.mouse.up();
  await expect.poll(() => paths(app)).toEqual(['/a', '/e']);
  await carry('B', 0.8, 0.2);
  const target = (await zone.boundingBox())!;
  await ui.mouse.up();
  await expect.poll(() => paths(app)).toEqual(['/a', '/b', '/e']);
  const placed = (await shownPages(app))['/b']!;
  for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(target[key] - placed[key])).toBeLessThanOrEqual(1);
  await expect(tabs(ui)).toHaveText(['C', 'D', 'E', 'B', 'A']);
  await carry('C', 0.2, 0.8);
  await ui.mouse.up();
  await expect.poll(() => paths(app)).toEqual(['/a', '/b', '/c', '/e']);
  const four = await shownPages(app);
  expect([four['/c']!.x, four['/c']!.y]).toEqual([area.x, four['/a']!.y]);
  await carry('D', 0.2, 0.2);
  await expect(zone).toBeHidden();
  await ui.mouse.up();
  await expect.poll(() => paths(app)).toEqual(['/d']);
  await tabs(ui).filter({ hasText: 'E' }).click();
  await expect.poll(() => paths(app)).toEqual(['/a', '/b', '/c', '/e']);
  await carry('E', 0.8, 0.8);
  await ui.mouse.up();
  await expect.poll(async () => (await shownPages(app))['/e']).toEqual(four['/a']);
  expect(await paths(app)).toEqual(['/a', '/b', '/c', '/e']);
});

test('four pages fit the smallest window with the largest text', async ({ launch, site }) => {
  serve(site.pages, ['a']);
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, ['a']);
  await ui.evaluate(() => mellow.send({ type: 'tune', name: 'size', value: 130 }));
  await ui.evaluate(() => mellow.send({ type: 'toggle-split' }));
  const menu = await catchMenu(app);
  await menu.choose(ui, 'A (in Split View with: New tab)', 'Add a page to Split View');
  await menu.choose(ui, 'A (in Split View with: New tab, New tab)', 'Add a page to Split View');
  await expect(tabs(ui)).toHaveCount(4);
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(300, 300));
  await ui.evaluate(() => mellow.send({ type: 'resize-split', share: 80, level: 80 }));
  await expect(divider(ui)).toHaveAttribute('aria-valuenow', '80');
  const outside = () => ui.evaluate(() => [...document.querySelectorAll('main, .other-pane')].filter((pane) => {
    const { left, right, top, bottom } = pane.getBoundingClientRect();
    const isOut = [...pane.querySelectorAll('button, h1, p, input')].some((element) => {
      const box = element.getBoundingClientRect();
      return box.width > 0 && getComputedStyle(element).visibility === 'visible' && (box.left < left - 1 || box.right > right + 1);
    });
    return pane.checkVisibility() && (right - left < 60 || bottom - top < 30 || isOut);
  }).map((pane) => pane.outerHTML.slice(0, 90)));
  await expect.poll(outside).toEqual([]);
  await open(ui, 'http://127.0.0.1:1/');
  await expect(ui.locator('#error')).toBeVisible();
  await expect.poll(outside).toEqual([]);
  await ui.locator('#retry').scrollIntoViewIfNeeded();
  await expect(ui.locator('#retry')).toBeInViewport();
  expect((await new AxeBuilder({ page: ui }).setLegacyMode().analyze()).violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
});

test('the pair stays together when tabs move or get pinned', async ({ launch, site }) => {
  serve(site.pages, ['a', 'b', 'c', 'd']);
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, ['a', 'b', 'c', 'd']);
  const menu = await catchMenu(app);
  await menu.choose(ui, 'C', 'Open in Split View');
  await expect(tabs(ui)).toHaveText(['A', 'B', 'D', 'C']);
  const move = (index: number, to: number) => ui.evaluate(([from, place]) => mellow.send({ type: 'move-tab', id: Number((document.querySelectorAll<HTMLElement>('#tabs > li')[from!]!).dataset.id), to: place! }), [index, to]);
  await move(3, 0);
  await expect(tabs(ui)).toHaveText(['D', 'C', 'A', 'B']);
  await move(2, 1);
  await expect(tabs(ui)).toHaveText(['D', 'C', 'A', 'B']);
  await move(0, 1);
  await expect(tabs(ui)).toHaveText(['C', 'D', 'A', 'B']);
  await menu.choose(ui, 'D (in Split View with: C)', 'Pin tab');
  await expect(ui.locator('#tabs > li.pinned')).toHaveCount(2);
  await expect(tabs(ui)).toHaveText(['C', 'D', 'A', 'B']);
  await menu.choose(ui, 'C (pinned, in Split View with: D)', 'Unpin tab');
  await expect(ui.locator('#tabs > li.pinned')).toHaveCount(0);
});

test('a page that failed or asks something covers only its own side', async ({ launch, site }) => {
  serve(site.pages, ['a']);
  site.pages.set('/vault', (_request, response) => response.writeHead(401, { 'www-authenticate': 'Basic realm="x"' }).end('no'));
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, ['a']);
  const whole = (await shownPages(app))['/a']!;
  await ui.evaluate(() => mellow.send({ type: 'toggle-split' }));
  await expect(tabs(ui)).toHaveCount(2);
  await open(ui, 'http://127.0.0.1:1/');
  await expect(ui.locator('#error')).toBeVisible();
  const main = (await ui.locator('main').boundingBox())!;
  const left = (await shownPages(app))['/a']!;
  expect(left.width).toBeLessThan(whole.width / 2);
  expect(main.x).toBeGreaterThanOrEqual(left.x + left.width);
  await pressMouse(app, '/a');
  await expect(activeTab(ui)).toHaveText('A');
  await expect(ui.locator('main')).toBeHidden();
  await expect(other(ui)).toBeVisible();
  await other(ui).click();
  await expect(ui.locator('#error')).toBeVisible();
  await open(ui, `${site.url}/vault`);
  const form = ui.getByRole('form', { name: /asks you to sign in/ });
  await expect(form).toBeVisible();
  expect((await form.boundingBox())!.x).toBeGreaterThan(left.x + left.width);
  expect(await paths(app)).toEqual(['/a']);
  await pressMouse(app, '/a');
  await expect(form).toBeHidden();
  await other(ui).click();
  await expect(form).toBeVisible();
});

test('full screen shows one page alone, and leaving it brings the pair back', async ({ launch, site }) => {
  site.pages.set('/a', page('A', '<button style="position:fixed;inset:0" onclick="document.documentElement.requestFullscreen()">x</button>'));
  serve(site.pages, ['b']);
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, ['b']);
  await ui.evaluate(() => mellow.send({ type: 'toggle-split' }));
  await open(ui, `${site.url}/a`);
  const web = await waitForPage(app, (url) => url.endsWith('/a'));
  await expect.poll(() => paths(app)).toEqual(['/a', '/b']);
  await web.click('button');
  await expect.poll(() => paths(app)).toEqual(['/a']);
  await expect.poll(async () => (await shownPages(app))['/a']!.x).toBe(0);
  await web.evaluate(() => document.exitFullscreen());
  await expect.poll(() => paths(app)).toEqual(['/a', '/b']);
  await expect.poll(async () => (await shownPages(app))['/a']!.x).toBeGreaterThan(0);
  await ui.evaluate(() => mellow.send({ type: 'toggle-full-screen' }));
  await expect.poll(async () => (await shownPages(app))['/b']!.y).toBe(0);
  const { '/a': right, '/b': left } = await shownPages(app);
  expect(left!.x + left!.width).toBeLessThan(right!.x);
});

test('a visible page does not fall asleep beside the one in use', async ({ launch, site }) => {
  serve(site.pages, ['a', 'b', 'c']);
  const launched = await launch();
  const { app, ui } = launched;
  await app.evaluate(() => {
    const original = globalThis.setTimeout;
    globalThis.setTimeout = ((run: () => void, time: number, ...rest: []) => original(run, time === 30 * 60_000 ? 1_200 : time, ...rest)) as typeof setTimeout;
  });
  await fill(launched, site.url, ['a', 'b', 'c']);
  await (await catchMenu(app)).choose(ui, 'B', 'Open in Split View');
  await expect.poll(() => paths(app)).toEqual(['/b', '/c']);
  await expect(ui.locator('#tabs > li.asleep')).toHaveText(['A'], { timeout: 10_000 });
  await ui.waitForTimeout(3_000);
  expect(await paths(app)).toEqual(['/b', '/c']);
  await expect(ui.locator('#tabs > li.asleep')).toHaveText(['A']);
  await tabs(ui).first().click();
  await expect(ui.locator('#tabs > li.asleep')).toHaveCount(2, { timeout: 10_000 });
  await tabs(ui).last().click();
  await expect.poll(() => paths(app)).toEqual(['/b', '/c']);
});

test('the other page cannot take over by asking for focus', async ({ launch, site }) => {
  site.pages.set('/a', page('A', '<input autofocus><script>setInterval(() => { window.focus(); document.querySelector("input").focus(); }, 50)</script>'));
  serve(site.pages, ['b']);
  const launched = await launch();
  const { app, ui } = launched;
  await fill(launched, site.url, ['a', 'b']);
  await (await catchMenu(app)).choose(ui, 'A', 'Open in Split View');
  await pressMouse(app, '/b');
  await expect(activeTab(ui)).toHaveText('B');
  await ui.waitForTimeout(800);
  await expect(activeTab(ui)).toHaveText('B');
  expect(await app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL())).toBe(`${site.url}/b`);
});

test('private windows split too and write nothing', async ({ launch, site, userData }) => {
  serve(site.pages, ['a', 'b']);
  const { app, ui } = await launch();
  const secret = await openPrivate(app, ui);
  await fill({ app, ui: secret }, site.url, ['a']);
  await secret.evaluate(() => mellow.send({ type: 'toggle-split' }));
  await open(secret, `${site.url}/b`);
  await expect.poll(() => paths(app)).toEqual(['/a', '/b']);
  await app.close();
  expect(await readFile(path.join(userData, 'session.json'), 'utf8').catch(() => '')).not.toContain('split');
});

for (const theme of ['light', 'dark'] as const) {
  test(`the split view is accessible in the ${theme} theme and fits the smallest window`, async ({ launch, site }) => {
    serve(site.pages, ['a']);
    const launched = await launch();
    const { app, ui } = launched;
    await ui.evaluate((name) => mellow.send({ type: 'set-theme', theme: name }), theme);
    await fill(launched, site.url, ['a']);
    await ui.evaluate(() => mellow.send({ type: 'toggle-split' }));
    await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setSize(300, 300));
    await ui.evaluate(() => mellow.send({ type: 'set-layout', layout: 'side' }));
    await expect(ui.locator('body')).toHaveAttribute('data-layout', 'side');
    await expect(divider(ui)).toBeVisible();
    expect((await new AxeBuilder({ page: ui }).setLegacyMode().analyze()).violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
    const main = (await ui.locator('main').boundingBox())!;
    expect(main.width).toBeGreaterThan(150);
    expect(main.x + main.width).toBeLessThanOrEqual(await ui.evaluate(() => innerWidth));

    await ui.evaluate(() => {
      mellow.send({ type: 'tune', name: 'size', value: 130 });
      mellow.send({ type: 'resize-split', share: 80, level: 50 });
    });
    const outside = () => ui.evaluate(() => {
      const { left, right } = document.querySelector('main')!.getBoundingClientRect();
      return [...document.querySelectorAll('main *')].filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && (box.left < left - 1 || box.right > right + 1);
      }).map((element) => element.outerHTML.slice(0, 80));
    });
    await expect(divider(ui)).toHaveAttribute('aria-valuenow', '80');
    await expect.poll(async () => (await ui.locator('main').boundingBox())!.width).toBeLessThan(main.width);
    await expect.poll(outside).toEqual([]);
    await open(ui, 'http://127.0.0.1:1/');
    await expect(ui.locator('#error')).toBeVisible();
    await expect.poll(outside).toEqual([]);
  });
}
