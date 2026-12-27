import { parse } from 'tldts';

export const maxAddressLength = 32_768;
export type Engine = { name: string; url: string };

export const engines: Engine[] = [
  { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  { name: 'Brave Search', url: 'https://search.brave.com/search?q=%s' },
  { name: 'Startpage', url: 'https://www.startpage.com/do/search?q=%s' },
  { name: 'Qwant', url: 'https://www.qwant.com/?q=%s' },
  { name: 'Ecosia', url: 'https://www.ecosia.org/search?q=%s' },
  { name: 'Google', url: 'https://www.google.com/search?q=%s' },
  { name: 'Bing', url: 'https://www.bing.com/search?q=%s' },
];

export const defaultWords = (language: string): Engine[] => [
  { name: 'yt', url: 'https://www.youtube.com/results?search_query=%s' },
  { name: 'wiki', url: `https://${language}.wikipedia.org/w/index.php?search=%s` },
  { name: 'gh', url: 'https://github.com/search?q=%s' },
  { name: 'osm', url: 'https://www.openstreetmap.org/search?query=%s' },
];

const refusedScheme = /^(about|blob|chrome|data|devtools|file|filesystem|javascript|mellow|vbscript|view-source):/i;
const ipv4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const localName = /^[a-z0-9-]+:\d{2,5}(?=\/|$)/i;

const clean = (text: string) => text.replace(/[\t\r\n]/g, '').trim();
const isRefused = (input: string) => !input || input.length > maxAddressLength || refusedScheme.test(input);

export function searchAddress(text: string, engine = engines[0]!.url): string {
  return engine.replaceAll('%s', () => encodeURIComponent(text.toWellFormed()));
}

export function resolveAddress(text: string, engine?: string, words: Engine[] = []): string | null {
  const input = clean(text);
  const [, first, rest] = /^(\S+)\s+(.+)$/.exec(input) ?? [];
  const word = words.find(({ name }) => name === first?.toLowerCase());
  return isRefused(input) ? null : (pageAddress(input) ?? (word ? searchAddress(rest!, word.url) : searchAddress(input, engine)));
}

export function pageAddress(text: string): string | null {
  const input = clean(text);
  if (isRefused(input) || /\s/.test(input)) return null;
  if (/^https?:/i.test(input)) return URL.parse(input)?.href ?? null;

  const url = URL.parse(`http://${input}`);
  if (!url || url.username || url.password || input.includes('\\')) return null;
  const typedHost = input.split(/[/?#]/, 1)[0]!.replace(/:\d*$/, '');
  const isLocal = url.hostname === 'localhost' || typedHost.startsWith('[') || ipv4.test(typedHost) || localName.test(input);
  if (isLocal) return url.href;
  const { domain, isIcann } = parse(url.hostname);
  return domain && isIcann ? (URL.parse(`https://${input}`)?.href ?? null) : null;
}

export function displayAddress(url: string): string {
  const parsed = URL.parse(url);
  if (parsed?.protocol !== 'https:' && parsed?.protocol !== 'http:') return url;
  const scheme = parsed.protocol === 'http:' ? 'http://' : '';
  const rest = parsed.pathname + parsed.search + parsed.hash;
  return scheme + parsed.host + (rest === '/' ? '' : rest);
}

export function isInsecure(url: string): boolean {
  const parsed = URL.parse(url);
  return parsed?.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(parsed.hostname);
}
