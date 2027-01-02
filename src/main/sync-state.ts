import type { SavedPage } from '../shared/commands.ts';
import { bookmarkOf, mostBookmarks } from './library.ts';

export type Page = SavedPage & { folder?: string[] };
export type Mark = { at: number; page?: Page };
export type Setting = { at: number; value: unknown };
export type SyncState = { marks: Map<string, Mark>; order: { at: number; urls: string[] }; settings: Map<string, Setting> };
export type Local = { pages: Page[]; settings: Record<string, unknown> | null };

const mostMarks = 50_000;
const mostRemoved = 10_000;
const mostSettings = 200;
const year = 366 * 24 * 3600_000;

const text = JSON.stringify;
const urlsOf = (pages: Page[]) => pages.map(({ url }) => url);
const newest = <Each extends { at: number }>(one: Each, other: Each | undefined) => (!other || one.at > other.at || (one.at === other.at && text(one) >= text(other)) ? one : other);

export const emptyState = (): SyncState => ({ marks: new Map(), order: { at: 0, urls: [] }, settings: new Map() });

export function listed({ marks, order }: SyncState): Page[] {
  const pageAt = (url: string) => marks.get(url)?.page;
  const placed = new Set(order.urls);
  const rest = [...marks].filter(([url]) => !placed.has(url)).sort(([a, one], [b, other]) => one.at - other.at || (a < b ? -1 : 1));
  return [...placed, ...rest.map(([url]) => url)].flatMap((url) => pageAt(url) ?? []).slice(0, mostBookmarks);
}

function mergeMaps<Each extends { at: number }>(one: Map<string, Each>, other: Map<string, Each>): Map<string, Each> {
  const merged = new Map(one);
  for (const [name, each] of other) merged.set(name, newest(each, merged.get(name)));
  return merged;
}

export function merge(one: SyncState, other: SyncState): SyncState {
  return { marks: mergeMaps(one.marks, other.marks), order: newest(one.order, other.order), settings: mergeMaps(one.settings, other.settings) };
}

function noteSettings(known: SyncState['settings'], settings: Local['settings'], stamp: () => number): SyncState['settings'] {
  const noted = new Map(settings ? known : []);
  for (const [name, value] of Object.entries(settings ?? {})) {
    const before = noted.get(name);
    if (!before) noted.set(name, { at: 0, value });
    else if (text(before.value) !== text(value)) noted.set(name, { at: stamp(), value });
  }
  return noted;
}

export function note(state: SyncState, { pages, settings }: Local, now: number): SyncState {
  let latest = [...state.marks.values(), ...state.settings.values()].reduce((most, { at }) => Math.max(most, at), Math.max(now, state.order.at));
  const stamp = () => ++latest;
  const noted: SyncState = { ...state, marks: new Map(state.marks), settings: noteSettings(state.settings, settings, stamp) };
  const urls = urlsOf(pages);
  const kept = new Set(urls);
  for (const { url } of listed(state)) if (!kept.has(url)) noted.marks.set(url, { at: stamp() });
  for (const page of pages) if (text(state.marks.get(page.url)?.page) !== text(page)) noted.marks.set(page.url, { at: stamp(), page });
  if (text(urlsOf(listed(noted))) !== text(urls)) noted.order = { at: stamp(), urls };
  return noted;
}

export function begin({ pages, settings }: Local, found: SyncState, now: number): SyncState {
  const timeOf = ({ url }: Page, index: number) => {
    const known = found.marks.get(url);
    return !known ? index + 1 : known.page ? 0 : Math.max(now, known.at + 1);
  };
  const marks = pages.map((page, index): [string, Mark] => [page.url, { at: timeOf(page, index), page }]);
  const order = found.order.at || !pages.length ? emptyState().order : { at: 1, urls: urlsOf(pages) };
  const own = Object.entries(settings ?? {}).map(([name, value]): [string, Setting] => [name, { at: found.settings.has(name) ? 0 : 1, value }]);
  return { marks: new Map(marks), order, settings: new Map(own) };
}

export function writeState({ marks, order, settings }: SyncState): string {
  const removed = [...marks].filter(([, { page }]) => !page).sort(([, one], [, other]) => other.at - one.at);
  const old = new Set(removed.slice(mostRemoved).map(([url]) => url));
  return text({ marks: [...marks].filter(([url]) => !old.has(url)), order, settings: [...settings] });
}

const pairs = (value: unknown, most: number): [string, Record<string, unknown>][] =>
  (Array.isArray(value) ? value.slice(0, most) : []).filter((pair) => Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'object' && pair[1] !== null);

export function readState(value: unknown, now: number): SyncState {
  const given = (value ?? {}) as Partial<Record<keyof SyncState, unknown>>;
  const isTime = (at: unknown): at is number => Number.isSafeInteger(at) && (at as number) >= 0 && (at as number) <= now + year;
  const marks = pairs(given.marks, mostMarks).flatMap(([url, { at, page }]): [string, Mark][] => {
    const read = bookmarkOf({ ...(page as object | undefined), url });
    return read && isTime(at) ? [[url, page === undefined ? { at } : { at, page: read }]] : [];
  });
  const { at, urls } = (given.order ?? {}) as Record<string, unknown>;
  const order = isTime(at) && Array.isArray(urls) ? { at, urls: urls.filter((url) => typeof url === 'string').slice(0, mostMarks) } : emptyState().order;
  return { marks: new Map(marks), order, settings: new Map(pairs(given.settings, mostSettings).flatMap(([name, { at, value }]) => (isTime(at) ? [[name, { at, value }]] : []))) };
}
