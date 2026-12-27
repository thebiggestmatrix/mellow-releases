import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { columns, rows } from './site-texts.ts';

const site = 'https://mellow-browser.github.io/';
const locales: Record<string, readonly [html: string, open: string]> = { de: ['de', 'de_DE'], es: ['es', 'es_ES'], fr: ['fr', 'fr_FR'], it: ['it', 'it_IT'], pt: ['pt-BR', 'pt_BR'], ru: ['ru', 'ru_RU'], ja: ['ja', 'ja_JP'], zh: ['zh-Hans', 'zh_CN'] };
export const translated = Object.keys(locales);

export function translatedPage(english: string, language: string, version: string): string {
  const sizes = /: (?<windows>\d+) MB.*: (?<linux>\d+) MB/.exec(english)!.groups!;
  const fill = (text: string) => text.replace(/\{(\w+)\}/g, (_, name: string) => name === 'version' ? version : sizes[name]!);
  const [html, open] = locales[language]!;
  let page = english;
  const replace = (from: string, to: string) => {
    if (!page.includes(from)) throw new Error(`Not on the English page: ${from}`);
    page = page.replaceAll(from, () => to);
  };
  for (const row of rows) {
    const [from, to] = [fill(row[0]!), fill(row[columns.indexOf(language as 'de')]!)];
    const isText = page.includes(`>${from}<`);
    if (isText) replace(`>${from}<`, `>${to}<`);
    if (!isText || page.includes(`="${from}"`)) replace(`="${from}"`, `="${to}"`);
  }
  const link = new RegExp(`<a href="${language}/index.html"([^>]*)>([^<]+)</a>`).exec(page)!;
  replace(link[0], `<a href="index.html"${link[1]} aria-current="page">${link[2]}</a>`);
  replace('<a href="index.html" hreflang="en" lang="en" aria-current="page">', '<a href="../index.html" hreflang="en" lang="en">');
  page = page.replace(/href="(\w\w)\/index\.html"/g, 'href="../$1/index.html"');
  replace('<span lang="en">English</span>', `<span lang="${html}">${link[2]}</span>`);
  replace('<html lang="en">', `<html lang="${html}">`);
  replace('content="en_US"', `content="${open}"`);
  replace(`property="og:url" content="${site}"`, `property="og:url" content="${site}${language}/"`);
  replace(`rel="canonical" href="${site}"`, `rel="canonical" href="${site}${language}/"`);
  replace('preview-en.jpg', `preview-${language}.jpg`);
  replace('href="privacy.html"', 'href="../privacy.html" hreflang="en"');
  for (const path of ['"img/', ', img/', '"style.css"', '"script.js"']) replace(path, path.replace(/(?=img|style|script)/, '../'));
  return page;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  const english = readFileSync('landing/index.html', 'utf8');
  for (const language of translated) {
    mkdirSync(`landing/${language}`, { recursive: true });
    writeFileSync(`landing/${language}/index.html`, translatedPage(english, language, version));
  }
}
