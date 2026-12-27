import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { open, pressInPage, tabs, test, waitForPage } from './app.ts';

const text = 'A domestic cat that sleeps on the windowsill wakes up only when it hears the fridge open. '.repeat(6);
const article = (extra = '', csp = '') => `${csp}<!doctype html><html lang="pl"><title>Cats and fridges | Gazette</title><style>p{color:red}dialog{display:none!important}</style>
  <nav>Page menu</nav><article><h1>Cats and fridges</h1>${`<p>${text}</p>`.repeat(5)}${extra}</article><aside>Shoe advert</aside></html>`;
const button = (ui: Page) => ui.locator('#stop-reading');

const reader = (app: ElectronApplication, part: string, code: string) => app.evaluate(({ webContents }, [where, script]) => {
  const contents = webContents.getAllWebContents().find((each) => each.getURL().includes(where!))!;
  return contents.executeJavaScriptInIsolatedWorld(1001, [{ code: `(()=>{const root=globalThis.mellowReader?.root;return ${script}})()` }]);
}, [part, code]);

test('reading mode shows only the article and Escape brings the page back', async ({ launch, site }) => {
  site.pages.set('/a', article('<p>The rest of this story, though short, is <a href="/next" onclick="document.title=1">here</a>, please click.</p><img src="/cat.png" onerror="this.dataset.failed=1" alt="Cat">'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(tabs(ui)).toContainText('Cats');
  await expect(button(ui)).toBeHidden();
  await pressInPage(app, '/a', 'F9');
  await expect(button(ui)).toBeVisible();
  const shown = await reader(app, '/a', 'root.textContent') as string;
  expect(shown).toContain('Cats and fridges');
  expect(shown).toContain('A domestic cat that sleeps');
  expect(shown).not.toContain('Page menu');
  expect(shown).not.toContain('Shoe advert');
  expect(await reader(app, '/a', '[root.querySelector("a").href, root.querySelector("a").getAttributeNames().join(), root.querySelector("img").getAttributeNames().sort().join()]')).toEqual([`${site.url}/next`, 'href', 'alt,src']);
  expect(await reader(app, '/a', '(({x,y,width,height})=>[x,y,width===innerWidth,height===innerHeight])(root.host.parentElement.getBoundingClientRect())')).toEqual([0, 0, true, true]);
  await pressInPage(app, '/a', 'Escape');
  await expect(button(ui)).toBeHidden();
  const page = await waitForPage(app, (url) => url.endsWith('/a'));
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page.getByText('Page menu')).toBeVisible();
});

test('a page with strict rules can be read too, and its own scripts do not see the text', async ({ launch, site }) => {
  site.pages.set('/a', (_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; require-trusted-types-for 'script'; trusted-types 'none'" });
    response.end(article());
  });
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(tabs(ui)).toContainText('Cats');
  await pressInPage(app, '/a', 'F9');
  await expect(button(ui)).toBeVisible();
  expect(await reader(app, '/a', 'getComputedStyle(root.querySelector("p:not(.source)")).fontSize')).toBe('19px');
  const page = await waitForPage(app, (url) => url.endsWith('/a'));
  expect(await page.evaluate(() => [typeof (globalThis as { mellowReader?: unknown }).mellowReader, document.querySelector('dialog')!.firstElementChild!.shadowRoot])).toEqual(['undefined', null]);
  await button(ui).click();
  await expect(button(ui)).toBeHidden();
});

for (const [name, rules] of [
  ['clears every margin', '*{margin:0;padding:0;box-sizing:border-box}'],
  ['restyles every box', 'div{display:none!important;position:absolute!important;float:left;width:90px!important;margin:0!important;transform:rotate(9deg);opacity:.1;color:red!important;font:5px serif!important}'],
]) test(`the article stays centered and readable when a page ${name}`, async ({ launch, site }) => {
  site.pages.set('/a', article(`<style>${rules}</style>`));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(tabs(ui)).toContainText('Cats');
  await pressInPage(app, '/a', 'F9');
  await expect(button(ui)).toBeVisible();
  const look = await reader(app, '/a', `(() => {
    const host = root.host.getBoundingClientRect(), room = root.host.parentElement, own = getComputedStyle(root.host), line = getComputedStyle(root.querySelector('p:not(.source)'));
    return { gap: Math.round(host.left - (room.clientWidth - host.right)), left: host.left, letters: root.querySelector('.title').getBoundingClientRect().left - host.left, color: line.color === getComputedStyle(room).color, size: line.fontSize, opacity: own.opacity, transform: own.transform };
  })()`) as { gap: number; left: number };
  expect(look).toEqual({ gap: 0, left: expect.any(Number), letters: 24, color: true, size: '19px', opacity: '1', transform: 'none' });
  expect(look.left).toBeGreaterThan(20);
});

test('a page without an article says so and stays as it was', async ({ launch, site }) => {
  site.pages.set('/empty', '<title>Empty</title><button>Buy</button>');
  const { app, ui } = await launch();
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = (async (_window: unknown, options: { message: string }) => { (globalThis as { told?: string }).told = options.message; return { response: 0 }; }) as never; });
  await open(ui, `${site.url}/empty`);
  await expect(tabs(ui)).toContainText('Empty');
  await pressInPage(app, '/empty', 'F9');
  await expect.poll(() => app.evaluate(() => (globalThis as { told?: string }).told)).toBe('There is no article on this page');
  await expect(button(ui)).toBeHidden();
});

test('reading mode follows the theme, ends with the page, and works from the menu', async ({ launch, site }) => {
  site.pages.set('/a', article('<p>The footnote that explains everything needed is at the end of the page <a href="#bottom">at the bottom</a>, as usual.</p><p id="bottom">The end of the page, which is the footnote that was meant to be at the very end of the text.</p>'));
  site.pages.set('/b', '<title>B</title>');
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(tabs(ui)).toContainText('Cats');
  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.locator('#menu').getByRole('button', { name: 'Reading mode' }).click();
  await expect(button(ui)).toBeVisible();
  const color = () => reader(app, '/a', 'getComputedStyle(root.host.parentElement).backgroundColor');
  await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark'; });
  await expect.poll(color).toBe('rgb(30, 24, 26)');
  await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light'; });
  await expect.poll(color).toBe('rgb(255, 248, 249)');
  await reader(app, '/a', 'root.querySelector("a[href*=bottom]").click()');
  await expect.poll(() => reader(app, '/a', 'root.host.parentElement.scrollTop > 0')).toBe(true);
  await expect(button(ui)).toBeVisible();
  await expect(ui.locator('#address')).toHaveValue(new RegExp('/a$'));

  const page = await waitForPage(app, (url) => url.endsWith('/a'));
  await page.evaluate(() => history.replaceState(null, '', '/a#counter'));
  await expect(button(ui)).toBeVisible();
  await page.evaluate(() => history.pushState(null, '', '/other-article'));
  await expect(button(ui)).toBeHidden();
  await expect(page.locator('dialog')).toHaveCount(0);
  await pressInPage(app, '/other-article', 'F9');
  await expect(button(ui)).toBeVisible();
  await open(ui, `${site.url}/b`);
  await expect(tabs(ui)).toContainText('B');
  await expect(button(ui)).toBeHidden();
});

test('searching finds words of the article, not of the page under it', async ({ launch, site }) => {
  site.pages.set('/a', article('<p>A sentence with the exceptional word hippopotamus, which, as is known, is long.</p>').replace('Page menu', 'Page menu hippopotamus hippopotamus'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(tabs(ui)).toContainText('Cats');
  await pressInPage(app, '/a', 'F9');
  await expect(button(ui)).toBeVisible();
  await pressInPage(app, '/a', 'f', ['control']);
  await ui.locator('#find-text').fill('hippopotamus');
  await expect(ui.locator('#found')).toHaveText('1 of 1');
});

test('a hostile article brings no scripts, frames or dangerous links, and a page cannot open reading mode', async ({ launch, site }) => {
  const attack = `<p>${text}<a href="javascript:document.title='hacked'">evil</a><a href="data:text/html,x">data</a><a href="file:///C:/Windows/win.ini">file</a></p>
    <iframe src="/frame"></iframe><svg onload="document.title='hacked'"><script>document.title='hacked'</script></svg>
    <p style="position:fixed;inset:0" onclick="document.title='hacked'">${text}<img src="x" onerror="document.title='hacked'"><img src="file:///C:/a.png"></p><a href="#%E0%A4%A">anchor</a>`;
  site.pages.set('/a', article(attack));
  site.pages.set('/b', article('<form name="cloneNode"></form><form name="createElement"></form>'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(tabs(ui)).toContainText('hacked');
  const page = await waitForPage(app, (url) => url.endsWith('/a'));
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F9', code: 'F9', bubbles: true })));
  await expect(button(ui)).toBeHidden();
  await page.evaluate(() => { document.title = 'Cats'; });
  await pressInPage(app, '/a', 'F9');
  await expect(button(ui)).toBeVisible();
  expect(await reader(app, '/a', '[...root.querySelectorAll("iframe,script,svg,form,object,[style],[onclick],[onerror],[onload],[href^=javascript],[href^=data],[href^=file],[src^=file]")].length')).toBe(0);
  await reader(app, '/a', '[...root.querySelectorAll("a")].forEach((link) => link.click())');
  expect(await page.title()).toBe('Cats');
  await expect(button(ui)).toBeVisible();

  await app.evaluate(({ dialog }) => { dialog.showMessageBox = (async () => ({ response: 0 })) as never; });
  await open(ui, `${site.url}/b`);
  await waitForPage(app, (url) => url.endsWith('/b'));
  await pressInPage(app, '/b', 'F9');
  await pressInPage(app, '/b', 'Escape');
  await open(ui, `${site.url}/a`);
  await expect(ui.locator('#address')).toHaveValue(/\/a$/);
});

test('a long page gives up its scrollbar while reading and stays where it was', async ({ launch, site }) => {
  site.pages.set('/a', article('<div style="height:9000px"></div>').replace('<html lang="pl">', '<html lang="pl" style="overflow: scroll">'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  await expect(tabs(ui)).toContainText('Cats');
  const page = await waitForPage(app, (url) => url.endsWith('/a'));
  const look = () => page.evaluate(() => ({ bar: innerWidth - document.documentElement.clientWidth, top: scrollY, overflow: document.documentElement.style.overflow }));
  await page.evaluate(() => scrollTo(0, 3000));
  const before = await look();
  expect(before.bar).toBeGreaterThan(0);
  await pressInPage(app, '/a', 'F9');
  await expect(button(ui)).toBeVisible();
  expect((await look()).bar).toBe(0);
  await pressInPage(app, '/a', 'Escape');
  await expect(button(ui)).toBeHidden();
  await expect.poll(look).toEqual(before);
});

for (const [name, late] of [['the article', '/a'], ['an endless picture', '/endless.png']] as const) {
  test(`F9 pressed while ${name} is still loading opens the article`, async ({ launch, site }) => {
    site.pages.set('/a', (_request, response) => {
      const [start, end] = article('<img src="/endless.png">').split('<article>');
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.write(start!.padEnd(4_000));
      setTimeout(() => response.end(`<article>${end}`), late === '/a' ? 1_500 : 0);
    });
    site.pages.set('/endless.png', (_request, response) => {
      response.writeHead(200, { 'content-type': 'image/png' });
      if (late === '/a') response.end();
      else response.write('x');
    });
    const { app, ui } = await launch();
    await open(ui, `${site.url}/a`);
    await expect(tabs(ui)).toContainText('Cats');
    await pressInPage(app, '/a', 'F9');
    await expect(button(ui)).toBeVisible();
    if (late === '/a') expect(await reader(app, '/a', 'root.textContent')).toContain('domestic cat');
    await pressInPage(app, '/a', 'Escape');
    await expect(button(ui)).toBeHidden();
    await expect.poll(async () => (await waitForPage(app, (url) => url.endsWith('/a'))).locator('dialog').count()).toBe(0);
  });
}
