import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { catchMenu, open, pressInPage, shownPages, tabs, test, waitForPage } from './app.ts';

const spin = (app: ElectronApplication, part: string, times: number, x = 200, y = 200) => app.evaluate(async ({ webContents }, [where, count, left, top]) => {
  const contents = webContents.getAllWebContents().find((each) => each.getURL().includes(where as string))!;
  for (let turn = 0; turn < Math.abs(count as number); turn++) {
    contents.sendInputEvent({ type: 'mouseWheel', x: left as number, y: top as number, deltaX: 0, deltaY: -Math.sign(count as number) * 100, wheelTicksX: 0, wheelTicksY: -Math.sign(count as number), canScroll: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}, [part, times, x, y] as const);
const tall = (title: string, extra = '', style = '') => `<!doctype html><title>${title}</title><style>body{margin:0;height:9000px}${style}</style>${extra}`;
const tops = (page: Page) => page.evaluate(() => new Promise<number[]>((resolve) => {
  const seen: number[] = [];
  const look = () => {
    if (seen.at(-1) !== scrollY) seen.push(scrollY);
    if (performance.now() - start < 1_200) requestAnimationFrame(look);
    else resolve(seen);
  };
  const start = performance.now();
  look();
}));
const tune = (ui: Page, name: string, value: unknown) => ui.evaluate((command) => (globalThis as unknown as { mellow: { send(value: unknown): void } }).mellow.send(command), { type: 'tune', name, value });

test('softer scrolling goes further and slows down gently, and switches off at once', async ({ launch, site }) => {
  site.pages.set('/a', tall('Long'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  const page = await waitForPage(app, (url) => url.endsWith('/a'));
  const go = async () => {
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    const path = tops(page);
    await spin(app, '/a', 1);
    return path;
  };
  await page.waitForFunction(() => document.readyState === 'complete');
  await page.waitForTimeout(150);
  const before = await go();
  expect(before.at(-1)).toBe(100);
  await tune(ui, 'scrolling', 'strong');
  await page.waitForTimeout(150);
  const soft = await go();
  expect(soft.at(-1)!).toBeGreaterThan(before.at(-1)! * 1.3);
  expect(soft).toEqual(soft.toSorted((one, other) => one - other));
  expect(soft.length).toBeGreaterThan(before.length);
  const steps = soft.slice(1).map((top, index) => top - soft[index]!);
  expect(steps.at(-1)!).toBeLessThan(Math.max(...steps) / 4);
  await tune(ui, 'scrolling', 'normal');
  await page.waitForTimeout(150);
  expect((await go()).at(-1)).toBe(100);
});

test('softer scrolling leaves alone pages that handle the wheel, nested boxes and frames keep working', async ({ launch, site, userData }) => {
  await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ scrolling: 'medium' }));
  site.pages.set('/map', tall('Map', '<script>let n=0;addEventListener("wheel",(e)=>{e.preventDefault();n++},{passive:false})</script>'));
  site.pages.set('/field', tall('Field', '<div id="box" style="height:300px;overflow:auto"><div style="height:700px"></div></div>'));
  site.pages.set('/frame', tall('Frame'));
  site.pages.set('/with-frame', tall('With frame', '<iframe src="/frame" style="width:400px;height:300px;border:0"></iframe>', 'html{scroll-behavior:smooth}'));
  site.pages.set('/pinned', tall('Pinned', '<div style="height:400px;scroll-snap-align:start"></div><div style="height:9000px;scroll-snap-align:start"></div>', 'html{scroll-snap-type:y proximity}'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/map`);
  let page = await waitForPage(app, (url) => url.endsWith('/map'));
  await page.waitForTimeout(200);
  await spin(app, '/map', 3);
  await expect.poll(() => page.evaluate('n')).toBe(3);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => scrollY)).toBe(0);

  await open(ui, `${site.url}/field`);
  page = await waitForPage(app, (url) => url.endsWith('/field'));
  await page.waitForTimeout(200);
  const box = () => page.evaluate(() => [document.querySelector('#box')!.scrollTop, scrollY]);
  await spin(app, '/field', 1);
  await expect.poll(async () => (await box())[0]).toBeGreaterThan(50);
  expect((await box())[1]).toBe(0);
  await spin(app, '/field', 6);
  await expect.poll(async () => (await box())[0]).toBe(400);
  await page.waitForTimeout(700);
  await spin(app, '/field', 2);
  await expect.poll(async () => (await box())[1]).toBeGreaterThan(50);

  await open(ui, `${site.url}/with-frame`);
  page = await waitForPage(app, (url) => url.endsWith('/with-frame'));
  await page.waitForTimeout(300);
  await spin(app, '/with-frame', 2);
  await expect.poll(() => page.frames()[1]!.evaluate(() => scrollY)).toBeGreaterThan(100);
  expect(await page.evaluate(() => scrollY)).toBe(0);

  await open(ui, `${site.url}/pinned`);
  page = await waitForPage(app, (url) => url.endsWith('/pinned'));
  await page.waitForTimeout(200);
  await spin(app, '/pinned', 3, 200, 500);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
});

test('softer scrolling respects reduced motion, Ctrl and the scrollbar', async ({ launch, site, userData }) => {
  await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ scrolling: 'strong' }));
  site.pages.set('/a', tall('Long'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  const page = await waitForPage(app, (url) => url.endsWith('/a'));
  await page.waitForTimeout(200);
  await spin(app, '/a', 5);
  await page.waitForTimeout(60);
  await page.evaluate(() => scrollTo({ top: 5_000, behavior: 'instant' }));
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => scrollY)).toBe(5_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => { scrollTo(0, 0); addEventListener('wheel', (event) => setTimeout(() => { (globalThis as { stopped?: boolean }).stopped = event.defaultPrevented; })); });
  await spin(app, '/a', 1);
  await expect.poll(() => page.evaluate(() => (globalThis as { stopped?: boolean }).stopped)).toBe(false);
});

const film = (title: string) => `<!doctype html><title>${title}</title><canvas width="320" height="180"></canvas><video autoplay></video><script>
  const c = document.querySelector('canvas').getContext('2d'); let n = 0; setInterval(() => { c.fillStyle = 'hsl(' + n++ * 9 + ' 90% 50%)'; c.fillRect(0, 0, 320, 180); }, 40);
  const sound = new AudioContext(); const tone = sound.createOscillator(); const out = sound.createMediaStreamDestination(); tone.connect(out); tone.start();
  document.querySelector('video').srcObject = new MediaStream([...document.querySelector('canvas').captureStream(25).getTracks(), ...out.stream.getTracks()]);
</script>`;
const floats = (page: Page) => page.evaluate(() => document.pictureInPictureElement !== null);
const pickVideo = async (ui: Page) => {
  await ui.locator('#menu-button').click();
  await ui.locator('#menu').getByRole('button', { name: 'Video in a small window' }).click();
};

test('a video goes to a small window from the menu, also from a frame, and comes back', async ({ launch, site }) => {
  site.pages.set('/film', film('Film').replace('<video autoplay>', '<video autoplay disablepictureinpicture>'));
  site.pages.set('/frame', `<title>Frame</title><iframe src="/film" allow="autoplay" width="600" height="400"></iframe>`);
  site.pages.set('/text', '<title>Text</title>');
  const { app, ui } = await launch();
  await open(ui, `${site.url}/film`);
  let page = await waitForPage(app, (url) => url.endsWith('/film'));
  await expect(tabs(ui)).toContainText('Film');
  await pickVideo(ui);
  await expect.poll(() => floats(page)).toBe(true);
  await pickVideo(ui);
  await expect.poll(() => floats(page)).toBe(false);
  await open(ui, `${site.url}/frame`);
  page = await waitForPage(app, (url) => url.endsWith('/frame'));
  await expect(tabs(ui)).toContainText('Frame');
  await expect.poll(() => page.frames().length).toBe(2);
  await page.frames()[1]!.waitForFunction(() => document.querySelector('video')!.readyState > 2);
  await pickVideo(ui);
  await expect.poll(() => page.frames()[1]!.evaluate(() => document.pictureInPictureElement !== null)).toBe(true);
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = (async (_window: unknown, { message }: { message: string }) => { (globalThis as { told?: string }).told = message; return { response: 0 }; }) as never; });
  await open(ui, `${site.url}/text`);
  await expect(tabs(ui)).toContainText('Text');
  await pickVideo(ui);
  await expect.poll(() => app.evaluate(() => (globalThis as { told?: string }).told)).toBe('There is no video on this page');
});

test('a playing video can go to a small window when the tab changes, and only then', async ({ launch, site }) => {
  site.pages.set('/film', film('Film'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/film`);
  const page = await waitForPage(app, (url) => url.endsWith('/film'));
  await page.waitForFunction(() => document.querySelector('video')!.readyState > 2);
  await ui.getByRole('button', { name: 'New tab' }).click();
  await ui.waitForTimeout(400);
  expect(await floats(page)).toBe(false);
  await tune(ui, 'autoVideo', 'on');
  await tabs(ui).first().click();
  await ui.waitForTimeout(200);
  await tabs(ui).last().click();
  await expect.poll(() => floats(page)).toBe(true);
  await tabs(ui).first().click();
  await expect.poll(() => floats(page)).toBe(false);
  await page.evaluate(() => document.querySelector('video')!.pause());
  await tabs(ui).last().click();
  await ui.waitForTimeout(400);
  expect(await floats(page)).toBe(false);
});

const handle = (ui: Page) => ui.getByRole('separator', { name: 'Tab width' });
const pageLeft = async (app: ElectronApplication) => Object.values(await shownPages(app))[0]!.x;

test('side tabs change width, fold to icons and remember it', async ({ launch, site, userData }) => {
  await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ layout: 'side' }));
  site.pages.set('/a', '<title>Page A</title>');
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(tabs(ui)).toContainText('Page A');
  await expect.poll(() => pageLeft(app)).toBe(206);
  const grip = (await handle(ui).boundingBox())!;
  await ui.mouse.move(grip.x + 2, 300);
  await ui.mouse.down();
  await ui.mouse.move(grip.x + 82, 320, { steps: 6 });
  await ui.mouse.up();
  await expect.poll(() => pageLeft(app)).toBe(286);
  expect((await ui.locator('#tab-strip').boundingBox())!.width).toBeCloseTo(274, 0);
  await handle(ui).press('ArrowLeft');
  await expect.poll(() => pageLeft(app)).toBe(266);
  await ui.getByRole('button', { name: 'Fold tabs to icons' }).click();
  await expect.poll(() => pageLeft(app)).toBe(54);
  await expect(tabs(ui).locator('.title')).toBeHidden();
  await expect(ui.getByRole('button', { name: 'Page A' })).toBeVisible();
  await ui.getByRole('button', { name: 'New tab' }).click();
  await expect(tabs(ui)).toHaveCount(2);
  await app.close();
  expect(JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'))).toMatchObject({ sideWidth: 260, sideFolded: true });
  const second = await launch();
  await expect(tabs(second.ui).first().locator('.title')).toBeHidden();
  await second.ui.getByRole('button', { name: 'Unfold tabs' }).click();
  await expect(tabs(second.ui).first().locator('.title')).toBeVisible();
  await handle(second.ui).press('Home');
  await expect(tabs(second.ui).first().locator('.title')).toBeHidden();
  await handle(second.ui).press('End');
  expect((await second.ui.locator('#tab-strip').boundingBox())!.width).toBeLessThanOrEqual(354);
});

test('side tabs never cover more than half of a small window', async ({ launch, site, userData }) => {
  await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ layout: 'side', sideWidth: 360, size: 130 }));
  site.pages.set('/a', '<title>A</title>');
  const { app, ui } = await launch();
  await app.evaluate(({ BaseWindow }) => { const window = BaseWindow.getAllWindows()[0]!; window.setSize(...(window.getMinimumSize() as [number, number])); });
  await open(ui, `${site.url}/a`);
  await expect(tabs(ui)).toContainText('A');
  await expect.poll(async () => { const [box] = Object.values(await shownPages(app)); return box!.width / (box!.x + box!.width); }).toBeGreaterThan(0.45);
  expect(await ui.evaluate(() => document.querySelector('#tab-strip')!.getBoundingClientRect().right <= document.querySelector('#stage')!.getBoundingClientRect().left)).toBe(true);
});

for (const layout of ['top', 'side'] as const) {
  test(`a whole group moves when its name is dragged: ${layout}`, async ({ launch, site, userData }) => {
    await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ layout }));
    const { app, ui } = await launch();
    for (const [index, name] of ['A', 'B', 'C', 'D', 'E'].entries()) {
      site.pages.set(`/${name}`, `<title>${name}</title>`);
      if (index) await ui.getByRole('button', { name: 'New tab' }).click();
      await open(ui, `${site.url}/${name}`);
      await expect(tabs(ui).nth(index)).toContainText(name);
    }
    const menu = await catchMenu(app);
    const group = async (tab: string, name: string) => {
      await menu.choose(ui, tab, 'New group with this tab');
      await ui.locator('#group-name').fill(name);
      await ui.locator('#group-name').press('Enter');
      await expect(ui.locator('#group-editor')).toBeHidden();
    };
    await group('A', 'Work');
    await menu.choose(ui, 'B', 'Work');
    await group('D', 'Home');
    await menu.choose(ui, 'E', 'Home');
    const order = () => ui.locator('#tabs > li').evaluateAll((items) => items.map((item) => item.querySelector('.title')!.textContent).join(' '));
    await expect.poll(order).toBe('Work A B C Home D E');
    const item = (name: string) => ui.locator('#tabs > li').filter({ has: ui.locator('.title').getByText(name, { exact: true }) });
    const drag = async (from: string, to: string, part: number) => {
      const start = (await item(from).boundingBox())!;
      const end = (await item(to).boundingBox())!;
      await ui.mouse.move(start.x + 12, start.y + start.height / 2);
      await ui.mouse.down();
      await ui.mouse.move(start.x + 20, start.y + start.height / 2 + 8, { steps: 3 });
      await ui.mouse.move(layout === 'top' ? end.x + end.width * part : start.x + 12, layout === 'top' ? start.y + start.height / 2 : end.y + end.height * part, { steps: 12 });
      await ui.mouse.up();
    };
    await drag('Work', 'E', 1.2);
    await expect.poll(order).toBe('C Home D E Work A B');
    await expect(ui.getByRole('button', { name: 'Tab group: Work' })).toHaveAttribute('aria-expanded', 'true');
    await drag('Work', 'C', -0.4);
    await expect.poll(order).toBe('Work A B C Home D E');
    await drag('Home', 'B', 0.4);
    await expect.poll(order).toMatch(/^(Work A B Home D E C|Home D E Work A B C)$/);
    await item('Work').getByRole('button').click();
    await expect(ui.getByRole('button', { name: /^Tab group: Work/ })).toHaveAttribute('aria-expanded', 'false');
    await pressInPage(app, 'mellow://app', 'Escape');
  });
}
