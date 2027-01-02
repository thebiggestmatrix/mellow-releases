import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { sources as dangerSources } from '../../src/main/danger-lists.ts';
import { store } from '../../src/main/extension-rules.ts';
import { sources as filterSources } from '../../src/main/filter-lists.ts';
import { searchAddress } from '../../src/shared/address.ts';

const page = (folder: string, tag: string, name: string, download: string, hreflang = tag) => ({ file: `landing/${folder}index.html`, url: pathToFileURL(`landing/${folder}index.html`).href, tag, hreflang, name, download });
const pages = {
  en: page('', 'en', 'English', 'Download'),
  de: page('de/', 'de', 'Deutsch', 'Download'),
  es: page('es/', 'es', 'Español', 'Descargar'),
  fr: page('fr/', 'fr', 'Français', 'Télécharger'),
  it: page('it/', 'it', 'Italiano', 'Scarica'),
  pl: page('pl/', 'pl', 'Polski', 'Pobierz'),
  pt: page('pt/', 'pt-BR', 'Português', 'Baixar', 'pt'),
  ru: page('ru/', 'ru', 'Русский', 'Скачать'),
  ja: page('ja/', 'ja', '日本語', 'ダウンロード'),
  zh: page('zh/', 'zh-Hans', '简体中文', '下载'),
};
const everyLanguage = Object.keys(pages) as (keyof typeof pages)[];
const sizes = [[1920, 1080], [1440, 900], [1280, 720], [820, 1100], [390, 844], [320, 640]] as const;

const loadImages = (page: Page) => page.evaluate(async () => {
  for (const image of document.images) image.loading = 'eager';
  await Promise.all(Array.from(document.images, (image) => image.decode()));
});

for (const language of everyLanguage) {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const [width, height] of language === 'pl' || language === 'en' ? sizes : [sizes[1], sizes[3], sizes[5]]) {
      test(`${language}, ${colorScheme}, ${width}px: readable, complete and self-contained`, async ({ page }) => {
        const requests: string[] = [];
        const problems: string[] = [];
        page.on('request', (request) => requests.push(request.url()));
        page.on('requestfailed', (request) => problems.push(request.url()));
        page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
        page.on('pageerror', (error) => problems.push(error.message));
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await page.goto(pages[language].url);
        await loadImages(page);

        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        const button = (await page.locator('.hero .button').boundingBox())!;
        expect(button.y + button.height).toBeLessThan(height);
        const lines = await page.locator('h1').evaluate((h1) => Math.round(h1.getBoundingClientRect().height / parseFloat(getComputedStyle(h1).lineHeight)));
        expect(lines).toBeLessThanOrEqual(width >= 820 ? 2 : 3);
        for (const link of await page.locator('.site-header a:visible').all()) {
          const box = (await link.boundingBox())!;
          expect(box.x + box.width).toBeLessThanOrEqual(width);
          expect(box.height).toBeGreaterThanOrEqual(24);
        }
        expect(await page.evaluate(async () => (await document.fonts.ready).check('700 40px "Quicksand Variable"', document.body.innerText.replaceAll('œ', '')))).toBe(true);
        expect(await page.evaluate(() => document.body.innerText + document.title + Array.from(document.images, (image) => image.alt).join())).not.toMatch(/[–—]/);
        expect(requests.filter((url) => !url.startsWith('file:') && !url.startsWith('data:'))).toEqual([]);
        expect(problems).toEqual([]);

        await page.evaluate(() => { for (const details of document.querySelectorAll('details')) details.open = true; });
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.html)])).toEqual([]);
      });
    }
  }

  test(`${language}: the buttons for each system lead to the published files of this version`, async ({ page }) => {
    await page.goto(pages[language].url);
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    const files = [`Mellow-Setup-${version}.exe`, `Mellow-${version}-amd64.deb`, `Mellow-${version}-x86_64.rpm`];
    const published = files.map((name) => `https://github.com/thebiggestmatrix/Mellow/releases/download/v${version}/${name}`);
    expect(await page.locator('.download .button').evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href))).toEqual(published);
    await expect(page.locator('details code')).toHaveText([`sudo apt install ./${files[1]}`, `sudo dnf install ./${files[2]}`, `sudo zypper install --allow-unsigned-rpm ./${files[2]}`], { useInnerText: false });
    expect(await page.locator('.site-footer a[href^="https:"]').evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href))).toEqual(['https://www.youtube.com/@MellowBrowser', 'https://github.com/sponsors/thebiggestmatrix', 'https://ko-fi.com/thebiggestmatrix']);
    for (const place of ['.hero', '.download']) await expect(page.locator(`${place} .source`)).toHaveAttribute('href', 'https://github.com/thebiggestmatrix/Mellow');
    const sizes = [...(await page.locator('.download p').innerText()).matchAll(/(\d+)\sMB/g)].map((match) => Number(match[1]));
    expect(sizes).toHaveLength(3);
    for (const [index, name] of files.entries()) expect(Math.abs(statSync(`release/${name}`).size / 2 ** 20 - sizes[index]!), name).toBeLessThan(1);
  });

  for (const [system, platform] of [['Windows', 'Win32'], ['macOS', 'MacIntel'], ['Linux', 'Linux x86_64'], ['Android', 'Linux armv81'], ['no JavaScript', null]] as const) {
    test(`${language}, ${system}: the main buttons lead to the choice of systems, not to a file`, async ({ browser }) => {
      const context = await browser.newContext({ javaScriptEnabled: platform !== null, reducedMotion: 'reduce' });
      if (platform) await context.addInitScript((value) => Object.defineProperty(navigator, 'platform', { get: () => value }), platform);
      const page = await context.newPage();
      const choice = page.locator('.download');
      for (const [width, height] of [[1440, 900], [390, 844], [320, 640]] as const) {
        await page.setViewportSize({ width, height });
        for (const place of ['.site-header', '.hero']) {
          await page.goto(pages[language].url);
          const button = page.locator(place).getByRole('link', { name: pages[language].download, exact: true });
          await expect(button).toHaveAttribute('href', `#${await choice.getAttribute('id')}`);
          await expect(page.locator(`${place} a[href*=".exe"], ${place} a[href*=".deb"], ${place} a[href*=".rpm"]`)).toHaveCount(0);
          await button.click();
          await expect(choice.locator('.button')).toHaveCount(3);
          for (const file of await choice.locator('.button').all()) {
            await expect(file).toBeInViewport({ ratio: 1 });
            const [box, header] = [(await file.boundingBox())!, (await page.locator('.site-header').boundingBox())!];
            expect(box.y, `${place} ${width}px`).toBeGreaterThanOrEqual(header.y + header.height);
          }
        }
      }
      await context.close();
    });
  }

  test(`${language}: the language menu leads to every version and closes by itself`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(pages[language].url);
    const menu = page.locator('#languages');
    await page.getByRole('button', { name: pages[language].name }).click();
    await expect(menu).toBeVisible();
    await expect(menu.locator('[aria-current]')).toHaveText(pages[language].name);
    const box = (await menu.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    const { violations } = await new AxeBuilder({ page }).include('#languages').analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    if (language !== 'en') return;
    for (const other of everyLanguage) {
      await page.goto(pages[language].url);
      await page.getByRole('button', { name: pages[language].name }).click();
      await menu.getByRole('link', { name: pages[other].name }).click();
      await expect(page).toHaveURL(pages[other].url);
      await expect(page.locator('html')).toHaveAttribute('lang', pages[other].tag);
      await expect(page.locator('.site-header button')).toHaveText(pages[other].name);
      const targets = await menu.locator('a').evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href));
      expect(targets).toEqual(everyLanguage.map((each) => pages[each].url));
    }
  });

  test(`${language}: works with the keyboard alone`, async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1100 });
    await page.goto(pages[language].url);
    const focused: string[] = [];
    for (let step = 0; step < 30; step++) {
      await page.keyboard.press('Tab');
      const name = await page.evaluate(() => {
        const element = document.activeElement!;
        return element === document.body ? '' : `${element.tagName}:${getComputedStyle(element).outlineStyle}`;
      });
      if (!name) break;
      focused.push(name);
    }
    expect(focused).toEqual([...Array(3).fill('A:solid'), 'BUTTON:solid', 'A:solid', 'A:solid', 'A:solid', 'DIV:solid', ...Array(8).fill('SUMMARY:solid'), ...Array(8).fill('A:solid')]);

    await page.locator('.strip').focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => page.locator('.strip').evaluate((strip) => strip.scrollLeft)).toBeGreaterThan(0);

    const question = page.locator('summary').first();
    await question.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('details p').first()).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('details p').first()).toBeHidden();
  });

  test(`${language}: header links lead to their sections below the header`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(pages[language].url);
    for (const link of await page.locator('nav a.wide').all()) {
      await link.click();
      const heading = page.locator(`${await link.getAttribute('href')} h2`);
      await expect(heading).toBeInViewport();
      expect((await heading.boundingBox())!.y).toBeGreaterThan(56);
    }
  });
}

const policies = Object.fromEntries(everyLanguage.map((language) => [language, pages[language].file.replace('index', 'privacy')])) as Record<keyof typeof pages, string>;
for (const language of everyLanguage) {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const [width, height] of [[1440, 900], [320, 640]] as const) {
      test(`policy, ${language}, ${colorScheme}, ${width}px: readable and self-contained`, async ({ page }) => {
        const outside: string[] = [];
        page.on('request', (request) => { if (!/^(file|data):/.test(request.url())) outside.push(request.url()); });
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme });
        await page.goto(pages[language].url);
        await page.locator('.site-footer a[href$="privacy.html"]').click();
        await expect(page).toHaveURL(pathToFileURL(policies[language]).href);
        await expect(page.locator('html')).toHaveAttribute('lang', pages[language].tag);
        await loadImages(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(await page.evaluate(() => document.body.innerText + document.title)).not.toMatch(/[–—]/);
        expect(outside).toEqual([]);
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.html)])).toEqual([]);
      });
    }
  }

  test(`policy, ${language}: names every server Mellow contacts by itself`, async ({ page }) => {
    await page.goto(pathToFileURL(policies[language]).href);
    const text = await page.locator('main').innerText();
    const hosts = new Set([...filterSources, ...dangerSources, { url: searchAddress('x') }, { url: store }, ...['github.com', 'api.github.com', 'release-assets.githubusercontent.com'].map((host) => ({ url: `https://${host}/` }))].map(({ url }) => new URL(url).hostname));
    expect(hosts.size).toBeGreaterThan(4);
    for (const host of hosts) expect(text).toContain(host);
    await expect(page.locator('a[href="mailto:mellowcontactinc@gmail.com"]')).toHaveCount(2);
    await expect(page.locator('#website + p')).toContainText('GitHub Pages');
    for (const other of everyLanguage) {
      await page.goto(pathToFileURL(policies[language]).href);
      await page.getByRole('button', { name: pages[language].name }).click();
      await page.locator('#languages').getByRole('link', { name: pages[other].name }).click();
      await expect(page).toHaveURL(pathToFileURL(policies[other]).href);
      await expect(page.locator('#languages [aria-current]')).toHaveText(pages[other].name, { useInnerText: false });
    }
    await page.goto(pathToFileURL(policies[language]).href);
    await page.locator('.site-header a').first().click();
    await expect(page).toHaveURL(pages[language].url);
  });
}

test('the page says what the lists really hold', async ({ page }) => {
  const scams = readFileSync('dist/dangers.bin').length / 8;
  for (const language of everyLanguage) {
    await page.goto(pages[language].url);
    const text = await page.evaluate(() => { for (const details of document.querySelectorAll('details')) details.open = true; return document.body.innerText; });
    const [, thousands, tenThousands] = /(\d{3})(?:[.,\s]000|\stysięcy)|(\d{2})\s?万/.exec(text)!;
    const said = thousands ? Number(thousands) * 1000 : Number(tenThousands) * 10_000;
    expect(Math.abs(scams - said) / scams).toBeLessThan(0.05);
    const makers = { easylist: 'EasyList', ublockorigin: 'uBlock Origin', brave: 'Brave', 'cert.pl': 'CERT Polska', phishdestroy: 'PhishDestroy' };
    const used = [...filterSources, ...dangerSources].map(({ url }) => Object.entries(makers).find(([part]) => url.toLowerCase().includes(part))![1]);
    const listed = await page.locator('dl dd').first().innerText();
    expect(Object.values(makers).filter((name) => listed.includes(name))).toEqual(Object.values(makers).filter((name) => used.includes(name)));
    expect(listed).not.toContain('Phishing.Database');
  }
});

test('all languages have the same structure and nothing is left in English', async ({ page }) => {
  const outline = async (url: string) => {
    await page.goto(url);
    return page.evaluate(() => Array.from(document.body.querySelectorAll('*'), (element) => element.tagName).join());
  };
  const texts = () => page.evaluate(() => [document.title, ...Array.from(document.querySelectorAll('h1, h2, h3, p, li, dt, dd, summary'), (element) => element.textContent!), ...Array.from(document.querySelectorAll('[alt]:not([alt=""]), [aria-label]'), (element) => element.getAttribute('alt') ?? element.getAttribute('aria-label')!), ...Array.from(document.querySelectorAll('meta[content]'), (meta) => meta.getAttribute('content')!)].filter((text) => text.trim().split(/\s+/).length > 3 && !text.startsWith('width=')));
  const links = () => page.locator('main a').evaluateAll((all) => all.map((link) => link.getAttribute('href')!).sort());
  for (const [address, least] of [[(language: keyof typeof pages) => pages[language].url, 45], [(language: keyof typeof pages) => pathToFileURL(policies[language]).href, 35]] as const) {
    const english = await outline(address('en'));
    const inEnglish = new Set(await texts());
    const sameLinks = await links();
    expect(inEnglish.size).toBeGreaterThan(least);
    for (const language of everyLanguage.slice(1)) {
      expect(await outline(address(language)), language).toBe(english);
      expect((await texts()).filter((text) => inEnglish.has(text)), language).toEqual([]);
      if (address('en').includes('privacy')) expect(await links(), language).toEqual(sameLinks);
    }
  }
});

test('the tab icon falls asleep while the page is hidden', async ({ page }) => {
  await page.goto(pages.en.url);
  const icon = page.locator('link[rel="icon"]');
  const setHidden = (hidden: boolean) => page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await setHidden(true);
  await expect(icon).toHaveAttribute('href', /sleeping-tab\.svg$/);
  await setHidden(false);
  await expect(icon).toHaveAttribute('href', /icon\.svg$/);
});

test('nothing moves when the system asks for less motion', async ({ page }) => {
  const animations = async (reducedMotion: 'reduce' | 'no-preference') => {
    await page.emulateMedia({ reducedMotion });
    await page.goto(pages.pl.url);
    return page.evaluate(() => [document.getAnimations().length, getComputedStyle(document.documentElement).scrollBehavior]);
  };
  expect(await animations('no-preference')).toEqual([1, 'smooth']);
  expect(await animations('reduce')).toEqual([0, 'auto']);
});

test('the page still reads without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(pages.pl.url);
  await page.locator('summary').first().click();
  await expect(page.locator('details p').first()).toBeVisible();
  await context.close();
});

test('search engines and link previews get one full address per page', async ({ page }) => {
  const sets = [everyLanguage.map((language) => [language, pages[language].file] as const), everyLanguage.map((language) => [language, policies[language]] as const)];
  const site = /^https:\/\/[^/]+\//.exec(/rel="canonical" href="([^"]+)"/.exec(readFileSync('landing/index.html', 'utf8'))?.[1] ?? '')?.[0];
  expect(site).toBeTruthy();
  const title = {} as Record<keyof typeof pages, string>;
  for (const language of everyLanguage) {
    await page.goto(pages[language].url);
    title[language] = (await page.locator('h1').innerText()).trim();
  }
  const address = (file: string) => site + file.replace('landing/', '').replace('index.html', '');
  for (const set of sets) {
    for (const [language, file] of set) {
      await page.goto(pathToFileURL(file).href);
      const head = await page.evaluate(() => ({
        canonical: Array.from(document.querySelectorAll('link[rel="canonical"]'), (link) => link.getAttribute('href')),
        alternates: Array.from(document.querySelectorAll('link[rel="alternate"]'), (link) => [link.getAttribute('hreflang'), link.getAttribute('href')]),
        meta: Object.fromEntries(Array.from(document.querySelectorAll('meta[property], meta[name]'), (meta) => [meta.getAttribute('property') ?? meta.getAttribute('name'), meta.getAttribute('content')])),
      }));
      expect(head.canonical).toEqual([address(file)]);
      expect(head.alternates).toEqual([...set.map(([each, twin]) => [pages[each].hreflang, address(twin)]), ['x-default', address(set[0]![1])]]);
      expect(head.meta['og:url']).toBe(address(file));
      expect(head.meta['twitter:card']).toBe('summary_large_image');
      expect(head.meta['og:image:alt']).toContain(title[language]);
      const picture = head.meta['og:image']!;
      expect(picture.startsWith(site!)).toBe(true);
      const local = picture.replace(site!, 'landing/');
      expect(statSync(local).size).toBeLessThan(600_000);
      const size = await page.evaluate(async (url) => { const image = new Image(); image.src = url; await image.decode(); return [image.naturalWidth, image.naturalHeight]; }, pathToFileURL(local).href);
      expect(size).toEqual([1200, 630]);
    }
  }
});

test('nothing on the site points at this computer', () => {
  for (const file of [...everyLanguage.flatMap((language) => [pages[language].file, policies[language]]), 'landing/style.css', 'landing/script.js']) {
    expect(readFileSync(file, 'utf8')).not.toMatch(/file:|\.\.\/release|[A-Z]:[\\/]|localhost/);
  }
});
