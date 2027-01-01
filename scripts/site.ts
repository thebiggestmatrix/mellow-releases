import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { policies } from './policy-texts.ts';
import { columns, rows } from './site-texts.ts';

const site = 'https://mellow-browser.github.io/';
const locales: Record<string, readonly [html: string, open: string]> = { de: ['de', 'de_DE'], es: ['es', 'es_ES'], fr: ['fr', 'fr_FR'], it: ['it', 'it_IT'], pt: ['pt-BR', 'pt_BR'], ru: ['ru', 'ru_RU'], ja: ['ja', 'ja_JP'], zh: ['zh-Hans', 'zh_CN'] };
export const translated = Object.keys(locales);

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const change = (page: string, from: string, to: string) => {
  if (!page.includes(from)) throw new Error(`Not on the English page: ${from}`);
  return page.replaceAll(from, () => to);
};
const wordsOf = (english: string, language: string) => rows.find(([text]) => text === english)![columns.indexOf(language as 'de')]!;

function localized(english: string, language: string, file: string): string {
  const [html, open] = locales[language]!;
  const place = file === 'index.html' ? '' : file;
  let page = english;
  const replace = (from: string, to: string) => void (page = change(page, from, to));
  const link = new RegExp(`<a href="${language}/${escape(file)}"([^>]*)>([^<]+)</a>`).exec(page)!;
  replace(link[0], `<a href="${file}"${link[1]} aria-current="page">${link[2]}</a>`);
  replace(`<a href="${file}" hreflang="en" lang="en" aria-current="page">`, `<a href="../${file}" hreflang="en" lang="en">`);
  page = page.replace(new RegExp(`href="(\\w\\w)/${escape(file)}"`, 'g'), `href="../$1/${file}"`);
  replace('<span lang="en">English</span>', `<span lang="${html}">${link[2]}</span>`);
  replace('<html lang="en">', `<html lang="${html}">`);
  replace('content="en_US"', `content="${open}"`);
  replace(`property="og:url" content="${site}${place}"`, `property="og:url" content="${site}${language}/${place}"`);
  replace(`rel="canonical" href="${site}${place}"`, `rel="canonical" href="${site}${language}/${place}"`);
  replace('preview-en.jpg', `preview-${language}.jpg`);
  for (const path of ['"img/', '"style.css"', '"script.js"']) replace(path, path.replace(/(?=img|style|script)/, '../'));
  return page.replaceAll(', img/', ', ../img/');
}

export function translatedPage(english: string, language: string, version: string): string {
  const sizes = /: (?<windows>\d+) MB.*: (?<linux>\d+) MB.*: (?<rpm>\d+) MB/.exec(english)!.groups!;
  const fill = (text: string) => text.replace(/\{(\w+)\}/g, (_, name: string) => name === 'version' ? version : sizes[name]!);
  let page = english;
  for (const row of rows) {
    const [from, to] = [fill(row[0]!), fill(row[columns.indexOf(language as 'de')]!)];
    const isText = page.includes(`>${from}<`);
    if (isText) page = change(page, `>${from}<`, `>${to}<`);
    if (!isText || page.includes(`="${from}"`)) page = change(page, `="${from}"`, `="${to}"`);
  }
  return localized(page, language, 'index.html');
}

export function translatedPolicy(english: string, language: string): string {
  const { title, description, home, texts } = policies[language]!;
  const left = [...texts];
  let page = english.replace(/(<(h1|h2|p|li)(?: id="\w+")?>)(.*?)(?=<\/\2>)/g, (_, tag: string, _name, block: string) => {
    const links = block.match(/<a [^>]+>/g) ?? [];
    const text = left.shift() ?? '';
    if ((text.match(/<a>/g) ?? []).length !== links.length) throw new Error(`Other links than in the English policy, ${language}: ${text}`);
    return tag + text.replaceAll('<a>', () => links.shift()!);
  });
  if (left.length || page.includes('></p>')) throw new Error(`The policy has a different number of texts: ${language}`);
  const [head, picture] = [/<title>(.+)<\/title>/.exec(english)![1]!, /og:image:alt" content="([^"]+)"/.exec(english)![1]!];
  page = change(page, head, title);
  page = change(page, /name="description" content="([^"]+)"/.exec(english)![1]!, description);
  page = change(page, picture, wordsOf(picture, language));
  page = change(page, 'Mellow, home page', home);
  page = change(page, 'Page menu', wordsOf('Page menu', language));
  return localized(page, language, 'privacy.html');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  const english = readFileSync('landing/index.html', 'utf8');
  const policy = readFileSync('landing/privacy.html', 'utf8');
  for (const language of translated) {
    mkdirSync(`landing/${language}`, { recursive: true });
    writeFileSync(`landing/${language}/index.html`, translatedPage(english, language, version));
    writeFileSync(`landing/${language}/privacy.html`, translatedPolicy(policy, language));
  }
}
