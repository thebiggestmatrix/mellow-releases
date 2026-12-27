import { type Engine, engines, resolveAddress, searchAddress } from '../shared/address.ts';
import { readUpTo } from './read-up-to.ts';

const longestText = 100;
const longestAnswer = 200;
const mostAnswers = 5;
const maxBytes = 128 * 1024;
const looksLikeAddress = /[/\\:@]|^\S*\.\S*$/;

const addresses: Record<string, string> = {
  DuckDuckGo: 'https://duckduckgo.com/ac/?q=%s&type=list',
  'Brave Search': 'https://search.brave.com/api/suggest?q=%s',
  Startpage: 'https://www.startpage.com/osuggestions?q=%s',
  Qwant: 'https://api.qwant.com/v3/suggest?q=%s&client=opensearch',
  Ecosia: 'https://ac.ecosia.org/autocomplete?q=%s&type=list',
  Google: 'https://www.google.com/complete/search?client=firefox&q=%s',
  Bing: 'https://api.bing.com/osjson.aspx?query=%s',
};

const isSearch = (text: string, engine: string, words: Engine[]) => resolveAddress(text, engine, words) === searchAddress(text, engine);

export function askAddress(typed: string, engine: string, words: Engine[]): string | null {
  const text = typed.trim();
  const address = addresses[engines.find(({ url }) => url === engine)?.name ?? ''];
  return address && text && text.length <= longestText && !looksLikeAddress.test(text) && isSearch(text, engine, words) ? searchAddress(text, address) : null;
}

export async function ask(typed: string, engine: string, words: Engine[], fetch: (url: string, init: RequestInit) => Promise<Response>, signal: AbortSignal): Promise<string[]> {
  const address = askAddress(typed, engine, words);
  if (!address) return [];
  try {
    const response = await fetch(address, { credentials: 'omit', cache: 'no-store', redirect: 'error', signal });
    const content = response.ok ? await readUpTo(response.body, maxBytes) : null;
    const answer: unknown = content && JSON.parse(content.toString('utf8'));
    const list: unknown[] = Array.isArray(answer) && Array.isArray(answer[1]) ? answer[1] : [];
    const found = new Map([[typed.trim().toLowerCase(), '']]);
    for (const each of list) {
      const text = typeof each === 'string' ? each.replace(/\p{C}/gu, '').replace(/\s+/g, ' ').trim() : '';
      if (text && text.length <= longestAnswer && !found.has(text.toLowerCase()) && isSearch(text, engine, words)) found.set(text.toLowerCase(), text);
    }
    return [...found.values()].slice(1, mostAnswers + 1);
  } catch {
    return [];
  }
}
