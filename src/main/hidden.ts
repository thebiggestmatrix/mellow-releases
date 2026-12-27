import { type HiddenElement, isHost } from '../shared/commands.ts';


const mostHidden = 5_000;
const longestSelector = 500;
const longestPath = 2_000;
const part = /^(?!(?:html|body)(?![\w-]))[a-z][\w-]*(?:#[A-Za-z_][\w-]*)?(?:\.[A-Za-z_][\w-]*)*(?::nth-of-type\([1-9]\d{0,4}\))?$/;

export function isSelector(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > longestSelector) return false;
  const parts = value.split(' > ');
  if (parts[0] === 'body' && parts.length > 1) parts.shift();
  return parts.every((each) => part.test(each));
}

function placeOf(url: string): { host: string; path: string } | null {
  const { protocol, hostname, pathname } = URL.parse(url) ?? {};
  return /^https?:$/.test(protocol ?? '') && isHost(hostname) && pathname!.length <= longestPath ? { host: hostname, path: pathname! } : null;
}

const isAt = (url: string) => {
  const place = placeOf(url);
  return ({ host, path }: HiddenElement) => place !== null && host === place.host && (path === '' || path === place.path);
};

export const hiddenAt = (list: readonly HiddenElement[], url: string) => list.filter(isAt(url)).map(({ selector }) => selector);

export function readHidden(value: unknown): HiddenElement[] {
  const known = new Map<string, HiddenElement>();
  for (const { host, path, selector } of (Array.isArray(value) ? value : []).map((each) => (each ?? {}) as Record<string, unknown>)) {
    const isPath = typeof path === 'string' && (path === '' || path.startsWith('/')) && path.length <= longestPath;
    if (isHost(host) && isPath && isSelector(selector)) known.set(`${host} ${path} ${selector}`, { host, path, selector });
  }
  return [...known.values()].slice(-mostHidden);
}

export function addHidden(list: HiddenElement[], url: string, found: unknown): boolean {
  const { selector, everywhere } = (found || {}) as Record<string, unknown>;
  const place = placeOf(url);
  if (!place || !isSelector(selector) || typeof everywhere !== 'boolean') return false;
  const path = everywhere ? '' : place.path;
  const others = list.filter((each) => each.host !== place.host || each.path !== path || each.selector !== selector);
  list.splice(0, list.length, ...[...others, { host: place.host, path, selector }].slice(-mostHidden));
  return true;
}

export function dropHidden(list: HiddenElement[], url: string, onlyLast: boolean): void {
  const isHere = isAt(url);
  const last = list.findLastIndex(isHere);
  const kept = list.filter((each, index) => (onlyLast ? index !== last : !isHere(each)));
  list.splice(0, list.length, ...kept);
}
