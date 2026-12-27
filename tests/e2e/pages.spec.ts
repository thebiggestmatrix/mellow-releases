import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, catchMenu, open, openPrivate, showPart, tabs, test, waitForPage } from './app.ts';

const page = (title: string, body = '', head = '') => `<!doctype html><meta charset="utf-8"><title>${title}</title>${head}<h1>${title}</h1>${body}`;
const store = (userData: string, settings: object) => writeFile(path.join(userData, 'settings.json'), JSON.stringify(settings));
const stored = async (userData: string, name = 'settings') => JSON.parse(await readFile(path.join(userData, `${name}.json`), 'utf8'));
const pick = async (ui: Page, item: string) => {
  await ui.locator('#menu-button').click();
  await ui.locator(item).click();
};
const day = 86_400_000;

type Drag = { button?: 'right' | 'left'; from: [number, number]; to: [number, number]; via?: [number, number] };
async function drag(app: ElectronApplication, part: string, { button = 'right', from, to, via }: Drag): Promise<void> {
  await app.evaluate(async ({ webContents }, [text, name, points]) => {
    const target = webContents.getAllWebContents().find((contents) => contents.getURL().includes(text as string))!;
    await target.executeJavaScript('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))');
    await new Promise((resolve) => setTimeout(resolve, 600));
    target.focus();
    const list = points as [number, number][];
    const send = (type: 'mouseDown' | 'mouseMove' | 'mouseUp', [x, y]: [number, number]) => target.sendInputEvent({ type, x, y, button: name as 'right', clickCount: type === 'mouseMove' ? 0 : 1 });
    send('mouseDown', list[0]!);
    for (const point of list.slice(1)) send('mouseMove', point);
    send('mouseUp', list.at(-1)!);
  }, [part, button, [from, ...(via ? [via] : []), to]] as [string, string, [number, number][]]);
}
async function wheel(app: ElectronApplication, part: string, steps: [number, number][], at: [number, number] = [300, 300]): Promise<void> {
  await app.evaluate(async ({ webContents }, [text, moves, [x, y]]) => {
    const target = webContents.getAllWebContents().find((contents) => contents.getURL().includes(text as string))!;
    await target.executeJavaScript('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))');
    await new Promise((resolve) => setTimeout(resolve, 600));
    for (const [deltaX, deltaY] of moves as [number, number][]) {
      target.sendInputEvent({ type: 'mouseWheel', x, y, deltaX, deltaY, canScroll: true });
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  }, [part, steps, at] as const);
}
const times = (count: number, step: [number, number]) => Array.from({ length: count }, () => step);

test.describe('gestures', () => {
  test.beforeEach(({ site }) => {
    const log = '<script>window.seen=[];for(const type of ["mousedown","mouseup","contextmenu"])addEventListener(type,(event)=>seen.push(type))</script>';
    for (const name of ['a', 'b', 'c']) site.pages.set(`/${name}`, page(name.toUpperCase(), `${log}<div style="height:3000px"></div>`));
  });
  const visitAll = async (ui: Page, url: string) => {
    for (const name of ['a', 'b', 'c']) {
      await open(ui, `${url}/${name}`);
      await expect(activeTab(ui)).toHaveText(name.toUpperCase());
    }
  };

  test('dragging with the right button goes back and forward without a menu', async ({ launch, site, userData }) => {
    await store(userData, { gestures: 'on' });
    const { app, ui } = await launch();
    const menu = await catchMenu(app);
    await visitAll(ui, site.url);
    await drag(app, '/c', { from: [400, 300], to: [300, 310] });
    await expect(activeTab(ui)).toHaveText('B');
    await drag(app, '/b', { from: [400, 300], to: [250, 300] });
    await expect(activeTab(ui)).toHaveText('A');
    await drag(app, '/a', { from: [300, 300], to: [420, 290] });
    await expect(activeTab(ui)).toHaveText('B');
    expect(await menu.labels()).toBeUndefined();
  });

  test('a plain right click, a drag that came back, an upward drag and the left button change nothing', async ({ launch, site, userData }) => {
    await store(userData, { gestures: 'on' });
    const { app, ui } = await launch();
    const menu = await catchMenu(app);
    await visitAll(ui, site.url);
    await drag(app, '/c', { button: 'left', from: [400, 300], to: [250, 300] });
    expect(await menu.labels()).toBeUndefined();
    await drag(app, '/c', { from: [400, 300], via: [200, 300], to: [395, 300] });
    await expect.poll(menu.labels).toContain('Back');
    await drag(app, '/c', { from: [400, 300], to: [390, 100] });
    await drag(app, '/c', { from: [400, 300], to: [400, 300] });
    await ui.waitForTimeout(300);
    await expect(activeTab(ui)).toHaveText('C');
    const c = await waitForPage(app, (url) => url.endsWith('/c'));
    expect(await c.evaluate(() => (globalThis as unknown as { seen: string[] }).seen.filter((type) => type === 'contextmenu').length)).toBe(3);
  });

  test('with nowhere to go the page gets the whole click', async ({ launch, site, userData }) => {
    await store(userData, { gestures: 'on' });
    const { app, ui } = await launch();
    await catchMenu(app);
    await open(ui, `${site.url}/a`);
    await expect(activeTab(ui)).toHaveText('A');
    await drag(app, '/a', { from: [300, 300], to: [420, 300] });
    const a = await waitForPage(app, (url) => url.endsWith('/a'));
    await expect.poll(() => a.evaluate(() => (globalThis as unknown as { seen: string[] }).seen)).toEqual(process.platform === 'win32' ? ['mousedown', 'mouseup', 'contextmenu'] : ['mousedown', 'contextmenu', 'mouseup']);
  });

  test('gestures are off until switched on in settings', async ({ launch, site, userData }) => {
    const { app, ui } = await launch();
    await catchMenu(app);
    await visitAll(ui, site.url);
    await drag(app, '/c', { from: [400, 300], to: [250, 300] });
    await wheel(app, '/c', times(6, [120, 0]));
    await ui.waitForTimeout(400);
    await expect(activeTab(ui)).toHaveText('C');
    await pick(ui, '#open-settings');
    await showPart(ui, 'pages');
    await ui.locator('#settings').getByRole('group', { name: 'Gestures' }).getByRole('radio', { name: 'On' }).check({ force: true });
    await expect.poll(async () => (await stored(userData)).gestures).toBe('on');
    await ui.keyboard.press('Escape');
    await drag(app, '/c', { from: [400, 300], to: [250, 300] });
    await expect(activeTab(ui)).toHaveText('B');
  });

  test('sideways scrolling goes back once and forward once', async ({ launch, site, userData }) => {
    await store(userData, { gestures: 'on' });
    const { app, ui } = await launch();
    await visitAll(ui, site.url);
    await wheel(app, '/c', times(2, [100, 0]));
    await ui.waitForTimeout(600);
    await expect(activeTab(ui)).toHaveText('C');
    await wheel(app, '/c', times(40, [100, 0]));
    await expect(activeTab(ui)).toHaveText('B');
    await ui.waitForTimeout(400);
    await expect(activeTab(ui)).toHaveText('B');
    await wheel(app, '/b', times(8, [-100, 0]));
    await expect(activeTab(ui)).toHaveText('C');
  });

  test('scrolling something sideways, scrolling down and a page that handles the wheel do not navigate', async ({ launch, site, userData }) => {
    await store(userData, { gestures: 'on' });
    const wide = '<div id="wide" style="width:500px;height:400px;overflow-x:auto"><div style="width:900px;height:300px"></div></div>';
    site.pages.set('/wide', page('Wide', wide));
    site.pages.set('/map', page('Map', '<script>addEventListener("wheel",(event)=>event.preventDefault(),{passive:false})</script><div style="height:3000px"></div>'));
    const { app, ui } = await launch();
    await open(ui, `${site.url}/a`);
    await expect(activeTab(ui)).toHaveText('A');
    await open(ui, `${site.url}/map`);
    await expect(activeTab(ui)).toHaveText('Map');
    await wheel(app, '/map', times(8, [100, 0]));
    await ui.waitForTimeout(300);
    await expect(activeTab(ui)).toHaveText('Map');
    await open(ui, `${site.url}/wide`);
    await expect(activeTab(ui)).toHaveText('Wide');
    const target = await waitForPage(app, (url) => url.endsWith('/wide'));
    await target.evaluate(() => { document.querySelector('#wide')!.scrollLeft = 250; });
    await wheel(app, '/wide', times(12, [100, 0]), [200, 200]);
    await expect.poll(() => target.evaluate(() => document.querySelector('#wide')!.scrollLeft)).toBe(0);
    await wheel(app, '/wide', times(8, [60, -120]));
    await ui.waitForTimeout(300);
    await expect(activeTab(ui)).toHaveText('Wide');
  });
});

test.describe('page as a picture', () => {
  const offer = (app: ElectronApplication, file: string) => app.evaluate(({ dialog }, target) => {
    const state = globalThis as unknown as { offered: string; target: string; told: string[] };
    Object.assign(state, { target, told: [], offered: '' });
    dialog.showSaveDialog = (async (_window: unknown, options: Electron.SaveDialogOptions) => { state.offered = options.defaultPath!; return { canceled: !state.target, filePath: state.target }; }) as unknown as typeof dialog.showSaveDialog;
    dialog.showMessageBox = (async (_window: unknown, { message }: Electron.MessageBoxOptions) => { state.told.push(message); return { response: 0, checkboxChecked: false }; }) as unknown as typeof dialog.showMessageBox;
  }, file);
  const told = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { told: string[] }).told);
  const colors = (app: ElectronApplication, file: string, places: [number, number][]) => app.evaluate(({ nativeImage }, [source, points]) => {
    const image = nativeImage.createFromPath(source as string);
    const { width, height } = image.getSize();
    if (!width) return null;
    const bytes = image.toBitmap();
    return { width, height, colors: (points as [number, number][]).map(([x, y]) => { const at = (Math.floor(y * (height - 1)) * width + Math.floor(x * (width - 1))) * 4; return [bytes[at + 2]!, bytes[at + 1]!, bytes[at]!]; }) };
  }, [file, places] as const);
  const tall = (height: number, extra = '') => `<!doctype html><title>Long: page</title><style>body{margin:0;height:${height}px;background:linear-gradient(rgb(255,0,0),rgb(0,0,255))}</style>${extra}`;

  for (const [name, settings, height] of [['a short page', {}, 1_800], ['a very long page', {}, 30_000], ['an enlarged page', { zoom: 125 }, 9_000], ['a darkened page', { dimming: 'on', theme: 'dark' }, 9_000]] as const) {
    test(`${name} is saved whole and stays as it was`, async ({ launch, site, userData }) => {
      await store(userData, settings);
      site.pages.set('/', tall(height, '<div style="position:fixed;top:0;right:0;width:80px;height:40px;background:lime"></div><script>onload=()=>scrollTo(0,500)</script>'));
      const { app, ui } = await launch();
      await open(ui, site.url);
      await expect(activeTab(ui)).toHaveText('Long: page');
      const file = path.join(userData, 'page.png');
      await offer(app, file);
      await pick(ui, '#save-image');
      await expect.poll(() => colors(app, file, [[0.1, 0]]), { timeout: 12_000 }).not.toBeNull();
      const image = (await colors(app, file, [[0.1, 0.02], [0.1, 0.5], [0.1, 0.98], [0.97, 0]]))!;
      const target = await waitForPage(app, (url) => url.startsWith(site.url));
      const ratio = await target.evaluate(() => devicePixelRatio);
      expect(Math.abs(image.height - height * ratio)).toBeLessThan(8);
      if (name !== 'a darkened page') {
        for (const [index, part] of [0.02, 0.5, 0.98].entries()) expect(Math.abs(image.colors[index]![2]! - 255 * part)).toBeLessThan(8);
        expect(image.colors[3]).toEqual([0, 255, 0]);
      }
      expect(await target.evaluate(() => scrollY)).toBe(500);
      expect(path.basename(await app.evaluate(() => (globalThis as unknown as { offered: string }).offered))).toBe('Long page.png');
      expect(await told(app)).toEqual([]);
      expect(await app.evaluate(({ webContents }, url) => webContents.getAllWebContents().find((contents) => contents.getURL().startsWith(url))!.debugger.isAttached(), site.url)).toBe(name === 'a darkened page');
    });
  }

  test('pictures loaded only while scrolling are in the file', async ({ launch, site, userData }) => {
    const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="rgb(0,200,0)"/></svg>`;
    site.pages.set('/image.svg', (_request, response) => { response.writeHead(200, { 'content-type': 'image/svg+xml' }); response.end(picture); });
    site.pages.set('/', '<!doctype html><title>Lazy</title><style>body{margin:0}img{display:block}</style><div style="height:12000px"></div><img loading="lazy" src="/image.svg" width="400" height="200">');
    const { app, ui } = await launch();
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Lazy');
    expect(site.requests).not.toContain('/image.svg');
    const file = path.join(userData, 'x.png');
    await offer(app, file);
    await pick(ui, '#save-image');
    await expect.poll(async () => (await colors(app, file, [[0.05, 0.999]]))?.colors[0], { timeout: 12_000 }).toEqual([0, 200, 0]);
  });

  test('pictures in a part added while scrolling are in the file', async ({ launch, site, userData }) => {
    site.pages.set('/image.svg', (_request, response) => { response.writeHead(200, { 'content-type': 'image/svg+xml' }); response.end('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="rgb(0,200,0)"/></svg>'); });
    site.pages.set('/', '<!doctype html><title>Growing</title><style>body{margin:0}img{display:block}</style><div style="height:5000px"></div><script>addEventListener("scroll",()=>{if(scrollY<3000||window.grown)return;window.grown=true;document.body.insertAdjacentHTML("beforeend",\'<div style="height:9000px"></div><img loading="lazy" src="/image.svg" width="400" height="200">\')})</script>');
    const { app, ui } = await launch();
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Growing');
    const file = path.join(userData, 'x.png');
    await offer(app, file);
    await pick(ui, '#save-image');
    await expect.poll(async () => (await colors(app, file, [[0.05, 0.999]]))?.colors[0], { timeout: 12_000 }).toEqual([0, 200, 0]);
  });

  test('an endless page is cut with a note, a failed write is reported and cancelling writes nothing', async ({ launch, site, userData }) => {
    site.pages.set('/', tall(400_000));
    const { app, ui } = await launch();
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Long: page');
    await offer(app, '');
    await pick(ui, '#save-image');
    await ui.waitForTimeout(400);
    expect(await told(app)).toEqual([]);
    const file = path.join(userData, 'x.png');
    await offer(app, file);
    await pick(ui, '#save-image');
    await expect.poll(() => told(app), { timeout: 14_000 }).toEqual(['The picture shows only the upper part of the page']);
    const image = (await colors(app, file, [[0.1, 0.5]]))!;
    expect(image.height).toBeGreaterThan(20_000);
    expect(image.width * image.height).toBeLessThan(62_000_000);
    await open(ui, `${site.url}/?short`);
    site.pages.set('/', tall(900));
    await open(ui, `${site.url}/?short2`);
    await expect.poll(() => app.windows().some((each) => each.url().endsWith('?short2'))).toBe(true);
    await offer(app, path.join(userData, 'none', 'x.png'));
    await pick(ui, '#save-image');
    await expect.poll(() => told(app)).toEqual(['The picture of the page could not be saved']);
  });

  test('closing the tab during the capture leaves Mellow working', async ({ launch, site, userData }) => {
    site.pages.set('/', tall(40_000));
    site.pages.set('/b', page('B'));
    const { app, ui } = await launch();
    await open(ui, `${site.url}/b`);
    await expect(activeTab(ui)).toHaveText('B');
    await ui.evaluate(() => mellow.send({ type: 'new-tab' }));
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Long: page');
    await offer(app, path.join(userData, 'x.png'));
    await pick(ui, '#save-image');
    await ui.waitForTimeout(250);
    await tabs(ui).nth(1).locator('.close').click();
    await expect(tabs(ui)).toHaveCount(1);
    await ui.waitForTimeout(500);
    expect(await told(app)).toEqual([]);
    await open(ui, `${site.url}/b`);
    await expect(activeTab(ui)).toHaveText('B');
  });
});

test.describe('own style of a site', () => {
  const editor = (ui: Page) => ui.locator('#style-editor');
  const css = (ui: Page) => editor(ui).getByRole('textbox');
  const look = (target: Page, selector: string, name: string) => target.evaluate(([where, property]) => getComputedStyle(document.querySelector(where!)!).getPropertyValue(property!), [selector, name]);

  test('is applied at once, survives a restart, spares other sites and can be removed', async ({ launch, site, userData }) => {
    const head = '<style>:root{--back:rgb(1,1,1)} h1{color:rgb(9,9,9)!important;margin:0} body#x.y{background:rgb(255,255,255)}</style>';
    site.pages.set('/', page('Page', '<p class="z">a</p>', head).replace('<h1>', '<body id="x" class="y"><h1>'));
    const other = site.url.replace('127.0.0.1', 'localhost');
    const first = await launch();
    await open(first.ui, site.url);
    await expect(activeTab(first.ui)).toHaveText('Page');
    await pick(first.ui, '#open-style');
    await expect(editor(first.ui)).toContainText('127.0.0.1');
    await expect(css(first.ui)).toBeFocused();
    await expect(editor(first.ui).getByRole('button', { name: 'Remove style' })).toBeHidden();
    const text = '@import "https://example.com/evil.css";\nbody { background: var(--back) }\nh1 { color: rgb(1, 2, 3); font-family: "a;b", serif; & + p { color: rgb(4, 5, 6) } }\n@media (min-width: 1px) { h1 { margin: 7px !important } }';
    await css(first.ui).fill(text);
    await new AxeBuilder({ page: first.ui }).setLegacyMode().include('#style-editor').analyze().then(({ violations }) => expect(violations.map(({ id }) => id)).toEqual([]));
    await editor(first.ui).getByRole('button', { name: 'Apply' }).click();
    const target = await waitForPage(first.app, (url) => url.startsWith(site.url));
    await expect.poll(() => look(target, 'h1', 'color')).toBe('rgb(1, 2, 3)');
    expect(await look(target, 'body', 'background-color')).toBe('rgb(1, 1, 1)');
    expect(await look(target, 'h1', 'margin-top')).toBe('7px');
    expect(await look(target, 'h1', 'font-family')).toBe('"a;b", serif');
    expect(await look(target, 'p', 'color')).toBe('rgb(4, 5, 6)');
    expect(await target.evaluate(() => document.styleSheets.length + document.adoptedStyleSheets.length)).toBe(1);
    await expect.poll(async () => (await stored(userData)).styles).toEqual([['127.0.0.1', text]]);
    await open(first.ui, other);
    const spared = await waitForPage(first.app, (url) => url.startsWith(other));
    await expect.poll(() => look(spared, 'h1', 'color')).toBe('rgb(9, 9, 9)');
    await first.app.close();

    const second = await launch();
    await open(second.ui, site.url);
    const again = await waitForPage(second.app, (url) => url.startsWith(site.url));
    await expect.poll(() => look(again, 'h1', 'color')).toBe('rgb(1, 2, 3)');
    await pick(second.ui, '#open-style');
    await expect(css(second.ui)).toHaveValue(text);
    await editor(second.ui).getByRole('button', { name: 'Remove style' }).click();
    await expect.poll(() => look(again, 'h1', 'color')).toBe('rgb(9, 9, 9)');
    await expect.poll(async () => (await stored(userData)).styles).toEqual([]);
  });

  test('text that is not a style is refused and the page cannot be locked out', async ({ launch, site, userData }) => {
    site.pages.set('/', page('Page'));
    const { app, ui } = await launch();
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Page');
    await pick(ui, '#open-style');
    await css(ui).fill('this is not a style');
    await editor(ui).getByRole('button', { name: 'Apply' }).click();
    await expect(editor(ui).getByRole('alert')).toHaveText('There is no valid CSS rule here.');
    await expect(css(ui)).toBeFocused();
    await css(ui).fill('html { display: none } </style><script>document.title="evil"</script>');
    await expect(ui.locator('#style-refused')).toBeEmpty();
    await editor(ui).getByRole('button', { name: 'Apply' }).click();
    const target = await waitForPage(app, (url) => url.startsWith(site.url));
    await expect.poll(() => look(target, 'html', 'display')).toBe('none');
    expect(await target.title()).toBe('Page');
    await pick(ui, '#open-style');
    await editor(ui).getByRole('button', { name: 'Remove style' }).click();
    await expect.poll(() => look(target, 'html', 'display')).toBe('block');
    expect((await stored(userData)).styles).toEqual([]);
  });

  test('a private window forgets its styles and does not see or change ordinary ones', async ({ launch, site, userData }) => {
    await store(userData, { styles: [['localhost', 'h1{color:rgb(1,2,3)}']] });
    site.pages.set('/', page('Page'));
    const { app, ui } = await launch();
    const hidden = await openPrivate(app, ui);
    await open(hidden, site.url);
    await expect(activeTab(hidden)).toHaveText('Page');
    await pick(hidden, '#open-style');
    await css(hidden).fill('h1{color:rgb(7,7,7)}');
    await editor(hidden).getByRole('button', { name: 'Apply' }).click();
    const target = await waitForPage(app, (url) => url.startsWith(site.url));
    await expect.poll(() => look(target, 'h1', 'color')).toBe('rgb(7, 7, 7)');
    await ui.evaluate(() => mellow.send({ type: 'set-theme', theme: 'dark' }));
    await expect.poll(async () => (await stored(userData)).theme).toBe('dark');
    expect(JSON.stringify(await stored(userData))).not.toContain('127.0.0.1');
  });
});

test.describe('closing long unused tabs', () => {
  const hook = 'const wait = globalThis.setInterval; globalThis.setInterval = (run, time, ...rest) => (time === 600000 ? ((globalThis.closeNow = globalThis.closeNow ?? []).push(run), wait(() => undefined, 2 ** 30)) : wait(run, time, ...rest));';
  const closeNow = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { closeNow: (() => void)[] }).closeNow.forEach((run) => run()));
  const saveSession = async (userData: string, url: string) => {
    const old = Date.now() - 8 * day;
    const tab = (name: string, seen: number, more = {}) => ({ url: `${url}/${name}`, title: name, seen, ...more });
    await writeFile(path.join(userData, 'session.json'), JSON.stringify({
      tabs: [tab('pinned', old, { pinned: true }), tab('current', old), tab('old', old), tab('fresh', Date.now() - 6 * day), { url: `${url}/unknown`, title: 'unknown' }],
      active: 1,
      spaces: [{ name: '', color: 'rose' }, { name: 'Home', color: 'sky', tabs: [tab('home1', old), tab('home2', old), { ...tab('radio', old), url: 'http://localhost/radio' }], active: 1 }],
    }));
  };
  const titles = (ui: Page) => ui.locator('#tabs > li .title');

  test('only old, unpinned and unused ones go, in every space, and they can be brought back', async ({ launch, site, userData }) => {
    await store(userData, { closeAfter: 7, awake: ['localhost'] });
    await saveSession(userData, site.url);
    await writeFile(path.join(userData, 'hook.cjs'), hook);
    for (const name of ['pinned', 'current', 'old', 'fresh', 'unknown', 'home1', 'home2']) site.pages.set(`/${encodeURIComponent(name)}`, page(name));
    const { app, ui } = await launch({ hook: path.join(userData, 'hook.cjs') });
    await expect(tabs(ui)).toHaveCount(5);
    await closeNow(app);
    await expect(titles(ui)).toHaveText(['pinned', 'current', 'fresh', 'unknown'], { useInnerText: false });
    await expect.poll(async () => (await stored(userData, 'session')).spaces[1].tabs.map(({ title }: { title: string }) => title)).toEqual(['home2', 'radio']);
    await ui.evaluate(() => mellow.send({ type: 'reopen-tab' }));
    await ui.evaluate(() => mellow.send({ type: 'reopen-tab' }));
    await expect.poll(async () => JSON.stringify(await stored(userData, 'session'))).toContain('old');
    await closeNow(app);
    await ui.waitForTimeout(400);
    expect(JSON.stringify(await stored(userData, 'session'))).toContain('old');
  });

  test('nothing closes when the setting is off, and choosing it closes nothing at once', async ({ launch, site, userData }) => {
    await saveSession(userData, site.url);
    await writeFile(path.join(userData, 'hook.cjs'), hook);
    const { app, ui } = await launch({ hook: path.join(userData, 'hook.cjs') });
    await expect(tabs(ui)).toHaveCount(5);
    await closeNow(app);
    await ui.waitForTimeout(400);
    await expect(tabs(ui)).toHaveCount(5);
    await pick(ui, '#open-settings');
    await showPart(ui, 'tabs');
    await ui.locator('#settings').getByLabel('Close a tab unused for').selectOption({ label: '7 days' });
    await expect.poll(async () => (await stored(userData)).closeAfter).toBe(7);
    await ui.waitForTimeout(400);
    await expect(tabs(ui)).toHaveCount(5);
    await closeNow(app);
    await expect(tabs(ui)).toHaveCount(4);
  });

  test('a page with unsaved work and a site that must stay awake are spared without questions', async ({ launch, site, userData }) => {
    await store(userData, { closeAfter: 1, sleepAfter: 0, awake: ['localhost'] });
    await writeFile(path.join(userData, 'hook.cjs'), hook);
    site.pages.set('/work', page('Work', '<input><script>addEventListener("beforeunload",(event)=>event.preventDefault())</script>'));
    site.pages.set('/ordinary', page('Ordinary'));
    site.pages.set('/radio', page('Radio'));
    const { app, ui } = await launch({ hook: path.join(userData, 'hook.cjs') });
    await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = (() => { (globalThis as { asked?: boolean }).asked = true; return 0; }) as unknown as typeof dialog.showMessageBoxSync; });
    await open(ui, `${site.url}/work`);
    const work = await waitForPage(app, (url) => url.endsWith('/work'));
    await work.click('input');
    await work.keyboard.type('a');
    for (const [url, title] of [[`${site.url}/ordinary`, 'Ordinary'], [`${site.url.replace('127.0.0.1', 'localhost')}/radio`, 'Radio']] as const) {
      await ui.evaluate(() => mellow.send({ type: 'new-tab' }));
      await open(ui, url);
      await expect(activeTab(ui)).toHaveText(title);
    }
    await ui.evaluate(() => mellow.send({ type: 'new-tab' }));
    await expect(tabs(ui)).toHaveCount(4);
    await app.evaluate(() => { const now = Date.now; Date.now = () => now() + 3 * 86_400_000; });
    await closeNow(app);
    await expect(ui.locator('#tabs > li').filter({ hasText: 'Ordinary' }).locator('img[src="logo/sleeping-tab.svg"]')).toBeVisible();
    await closeNow(app);
    await expect(ui.locator('#tabs > li').filter({ hasText: 'Ordinary' })).toHaveCount(0);
    await expect(tabs(ui)).toHaveCount(3);
    await expect(ui.locator('#tabs')).toContainText('Work');
    await expect(ui.locator('#tabs')).toContainText('Radio');
    expect(await app.evaluate(() => (globalThis as { asked?: boolean }).asked)).toBeUndefined();
  });
});
