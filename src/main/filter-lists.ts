import { Blocker, type FilterList, type WebRequest } from './blocker.ts';

export type { FilterList };

const shortestList = 1_000;
export const sources = [
  { url: 'https://easylist.to/easylist/easylist.txt', trusted: false },
  { url: 'https://easylist.to/easylist/easyprivacy.txt', trusted: false },
  ...['filters', 'badware', 'privacy', 'quick-fixes', 'unbreak'].map((name) => ({ url: `https://ublockorigin.github.io/uAssets/filters/${name}.min.txt`, trusted: true })),
  { url: 'https://raw.githubusercontent.com/brave/adblock-lists/master/brave-unbreak.txt', trusted: true },
];

const own: FilterList = { text: '@@||play.google.com/log?$xhr,domain=consent.google.com|consent.youtube.com', trusted: false };

const request = (source: string, type: string, url: string): WebRequest => ({ url, type, source, method: 'GET' });
const ordinary = [
  request('https://www.youtube.com/', 'script', 'https://www.youtube.com/s/desktop/1a2b3c4d/jsbin/desktop_polymer.vflset/desktop_polymer.js'),
  request('https://www.youtube.com/', 'xhr', 'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false'),
  request('https://www.facebook.com/', 'script', 'https://static.xx.fbcdn.net/rsrc.php/v4/yP/r/a1b2c3.js'),
  request('https://discord.com/login', 'script', 'https://discord.com/assets/web.a1b2c3.js'),
  request('https://github.com/', 'script', 'https://github.githubassets.com/assets/environment-a1b2c3.js'),
  request('https://www.reddit.com/', 'script', 'https://www.redditstatic.com/shreddit/en-US/app.js'),
  request('https://consent.google.com/', 'xhr', 'https://play.google.com/log?format=json&hasfast=true&authuser=0'),
  request('https://example.com/', 'script', 'https://www.gstatic.com/recaptcha/releases/a1b2c3/recaptcha__en.js'),
  request('https://example.com/', 'script', 'https://js.stripe.com/v3/'),
  request('https://example.com/', 'script', 'https://cdn.example.com/assets/app'),
  request('https://example.com/', 'stylesheet', 'https://fonts.googleapis.com/css2?family=Roboto'),
  request('https://example.com/', 'image', 'https://images.example.net/photo.jpg'),
];
const trackers = [
  request('https://example.com/', 'script', 'https://www.google-analytics.com/analytics.js'),
  request('https://example.com/', 'script', 'https://securepubads.g.doubleclick.net/tag/js/gpt.js'),
  request('https://example.com/', 'script', 'https://connect.facebook.net/en_US/fbevents.js'),
];

export async function downloadLists(fetch: (url: string) => Promise<Response>): Promise<FilterList[]> {
  return Promise.all(
    sources.map(async ({ url, trusted }) => {
      const response = await fetch(url);
      const text = await response.text();
      if (!response.ok || text.length < shortestList || text.trimStart().startsWith('<')) throw new Error(`Unusable filter list: ${url}`);
      return { text, trusted };
    }),
  );
}

export const findBroken = (blocker: Blocker): WebRequest | undefined => ordinary.find((each) => blocker.request(each)?.block);

export function assertUsable(blocker: Blocker): void {
  const broken = findBroken(blocker);
  if (broken) throw new Error(`Filters would break ${broken.url}`);
  const missed = trackers.find((each) => !blocker.request(each)?.block);
  if (missed) throw new Error(`Filters miss ${missed.url}`);
}

export function buildFilters(module: WebAssembly.Module, lists: FilterList[]): Buffer {
  const blocker = new Blocker(module);
  const saved = blocker.parse([...lists, own]);
  assertUsable(blocker);
  return saved;
}
