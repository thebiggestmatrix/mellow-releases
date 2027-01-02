import path from 'node:path';
import { displayAddress } from '../shared/address.ts';
import { type Bookmark, groupOf, type HistoryPages, isShare, oneOf, profileColors, profileNameOf, type SavedPage, type Space, type Suggestion, type TabGroup } from '../shared/commands.ts';
import { mostPanes } from '../shared/panes.ts';
import type { Brought } from './browsers.ts';
import { readJson, writeJson } from './json-file.ts';

export type SavedList = { tabs: (SavedPage & { pinned?: boolean; back?: SavedPage[]; ahead?: SavedPage[]; split?: number; level?: number; group?: TabGroup; seen?: number })[]; active: number };
export type SavedSpace = Omit<Space, 'id'> & Partial<SavedList>;
export type SavedTabs = SavedList & { spaces?: SavedSpace[] };
type Visit = SavedPage & { visits: number; last: number };
type Name = 'bookmarks' | 'history' | 'session' | 'icons';

const longestUrl = 8_192;
const longestTitle = 300;
export const longestTrail = 20;
const longestFolderName = 100;
const deepestFolder = 10;
const longestHistory = 5_000;
export const mostBookmarks = 10_000;
const mostSuggestions = 6;
const longestIcon = 40_000;
const mostIconText = 4_000_000;
const saveDelay = 1_000;

function isStorable(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > longestUrl) return false;
  const parsed = URL.parse(url);
  return (parsed?.protocol === 'https:' || parsed?.protocol === 'http:') && !parsed.username && !parsed.password;
}

function readPages(value: unknown): (Record<string, unknown> & SavedPage)[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => isStorable(item?.url))
    .map((item) => ({ ...item, title: typeof item.title === 'string' ? item.title.slice(0, longestTitle) : '' }));
}

const trailOf = (value: unknown) => readPages(value).map(({ url, title }) => ({ url, title }));

function storableList(value: unknown): SavedList {
  const { tabs, active } = (value ?? {}) as Partial<Record<keyof SavedList, unknown>>;
  if (!Array.isArray(tabs) || typeof active !== 'number') return { tabs: [], active: -1 };
  let joined = 1;
  const splits = tabs.map((tab, index) => {
    const next = tabs[index + 1];
    const goesOn = joined < mostPanes && isShare(tab?.split) && isStorable(tab.url) && isStorable(next?.url) && (tab.pinned === true) === (next.pinned === true) && groupOf(tab.group)?.id === groupOf(next.group)?.id;
    const isFirst = joined === 1;
    joined = goesOn ? joined + 1 : 1;
    return goesOn ? { split: tab.split as number, ...(isFirst && isShare(tab.level) && { level: tab.level }) } : {};
  }).filter((_split, index) => isStorable(tabs[index]?.url));
  return {
    tabs: readPages(tabs).map(({ url, title, pinned, ...tab }, index) => {
      const back = trailOf(tab.back).slice(-longestTrail);
      const ahead = trailOf(tab.ahead).slice(0, longestTrail);
      const group = groupOf(tab.group);
      const seen = Math.min(count(tab.seen), Date.now());
      return { url, title, ...(pinned === true && { pinned }), ...(back.length && { back }), ...(ahead.length && { ahead }), ...splits[index], ...(group && { group }), ...(seen > 0 && { seen }) };
    }),
    active: isStorable(tabs[active]?.url) ? readPages(tabs.slice(0, active)).length : -1,
  };
}

function storableTabs(value: unknown): SavedTabs {
  const given = ((value ?? {}) as Partial<Record<keyof SavedTabs, unknown>>).spaces;
  const spaces = (Array.isArray(given) ? given : []).filter((space) => typeof space === 'object' && space !== null);
  const open = spaces.findIndex(({ tabs }) => !Array.isArray(tabs));
  const readable: SavedSpace[] = spaces.map((space, index) => ({ name: profileNameOf(space.name), color: oneOf(profileColors, space.color) ?? profileColors[0], ...(index !== open && storableList(space)) }));
  if (open < 0 && readable.length) readable.unshift({ name: '', color: profileColors[0] });
  return { ...storableList(value), ...(readable.length && { spaces: readable }) };
}

const clean = (name: string, longest: number) => name.replace(/\p{C}/gu, '').trim().slice(0, longest);

function folderOf(value: unknown): { folder?: string[] } {
  if (!Array.isArray(value)) return {};
  const folder = value
    .slice(0, deepestFolder)
    .map((name) => (typeof name === 'string' ? clean(name, longestFolderName) : ''))
    .filter(Boolean);
  return folder.length ? { folder } : {};
}

export function bookmarkOf(value: unknown): (SavedPage & { folder?: string[] }) | undefined {
  return readPages([value]).map(({ url, title, folder }) => ({ url, title, ...folderOf(folder) }))[0];
}

const keyOf = (folder: string[] = []) => JSON.stringify(folder);
const isInside = (folder: string[], from: string[] = []) => folder.length > 0 && keyOf(from.slice(0, folder.length)) === keyOf(folder);
const wordsOf = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);
const latestDate = 8.64e15;

const hostOf = (url: string) => URL.parse(url)?.host ?? '';
const isIcon = (value: unknown): value is string => typeof value === 'string' && value.startsWith('data:image/') && value.length <= longestIcon;

const count = (value: unknown) => (Number.isFinite(value) ? (value as number) : 0);

export class Library {
  readonly #folder: string;
  readonly #pending = new Set<Name>();
  readonly isLost: boolean;
  #timer: NodeJS.Timeout | undefined;
  #bookmarks = new Map<string, Bookmark>();
  #history = new Map<string, Visit>();
  #icons = new Map<string, string>();
  #session: SavedTabs;
  #latest = '';
  #revision = 0;

  constructor(folder: string) {
    this.#folder = folder;
    const stored = readJson(this.#file('bookmarks'));
    this.isLost = !Array.isArray(stored);
    for (const { url, title, favicon, folder: place } of readPages(stored)) {
      if (this.#bookmarks.has(url)) continue;
      this.#bookmarks.set(url, { url, title, favicon: typeof favicon === 'string' && favicon.startsWith('data:image/') ? favicon : '', ...folderOf(place) });
    }
    for (const { url, title, visits, last } of readPages(readJson(this.#file('history')))) {
      this.#history.set(url, { url, title, visits: count(visits), last: count(last) });
    }
    const icons = readJson(this.#file('icons'));
    if (icons && typeof icons === 'object') for (const [host, icon] of Object.entries(icons)) if (isIcon(icon)) this.#icons.set(host, icon);
    this.#pruneIcons();
    this.#session = storableTabs(readJson(this.#file('session')));
  }

  get bookmarks(): Bookmark[] {
    return [...this.#bookmarks.values()];
  }

  get revision(): number {
    return this.#revision;
  }

  get visited(): string[] {
    return [...this.#history.keys()];
  }

  get savedTabs(): SavedTabs {
    return this.#session;
  }

  isBookmarked(url: string): boolean {
    return this.#bookmarks.has(url);
  }

  toggleBookmark({ url, title, favicon }: Bookmark): void {
    if (this.#bookmarks.has(url)) return this.removeBookmark(url);
    if (!isStorable(url)) return;
    this.#bookmarks.set(url, { url, title, favicon });
    this.#save('bookmarks');
  }

  removeBookmark(url: string): void {
    if (this.#bookmarks.delete(url)) this.#save('bookmarks');
  }

  changeBookmark(url: string, title: string, folder: string[]): void {
    const bookmark = this.#bookmarks.get(url);
    if (!bookmark) return;
    bookmark.title = clean(title, longestTitle);
    if (keyOf(folderOf(folder).folder) === keyOf(bookmark.folder)) this.#save('bookmarks');
    else this.placeBookmark(url, folder, '');
  }

  placeBookmark(url: string, folder: string[], before: string): void {
    const bookmark = this.#bookmarks.get(url);
    if (!bookmark) return;
    const { folder: from, ...page } = bookmark;
    const to = folderOf(folder);
    const groups = this.#groups();
    groups.set(keyOf(from), groups.get(keyOf(from))!.filter((other) => other !== bookmark));
    const pages = groups.get(keyOf(to.folder)) ?? [];
    const index = pages.findIndex((other) => other.url === before);
    groups.set(keyOf(to.folder), pages.toSpliced(index < 0 ? pages.length : index, 0, { ...page, ...to }));
    this.#arrange(groups.values());
  }

  renameFolder(folder: string[], to: string[]): void {
    if (!folder.length) return;
    for (const [url, bookmark] of this.#bookmarks) {
      const { folder: from = [], ...page } = bookmark;
      if (isInside(folder, from)) this.#bookmarks.set(url, { ...page, ...folderOf([...to, ...from.slice(folder.length)]) });
    }
    this.#arrange(this.#groups().values());
  }

  pagesIn(folder: string[]): Bookmark[] {
    return this.bookmarks.filter(({ folder: from }) => isInside(folder, from));
  }

  removeFolder(folder: string[]): void {
    this.#bookmarks = new Map([...this.#bookmarks].filter(([, { folder: from }]) => !isInside(folder, from)));
    this.#save('bookmarks');
  }

  placeFolder(folder: string[], before: string[]): void {
    const groups = this.#groups();
    const pages = groups.get(keyOf(folder));
    if (!pages || keyOf(folder) === keyOf(before)) return;
    groups.delete(keyOf(folder));
    const index = before.length ? [...groups.keys()].indexOf(keyOf(before)) : -1;
    this.#arrange([...groups.values()].toSpliced(index < 0 ? groups.size : index, 0, pages));
  }

  #groups(): Map<string, Bookmark[]> {
    return Map.groupBy(this.#bookmarks.values(), ({ folder }) => keyOf(folder));
  }

  #arrange(groups: Iterable<Bookmark[]>): void {
    this.#bookmarks = new Map([...groups].flat().map((bookmark) => [bookmark.url, bookmark]));
    this.#save('bookmarks');
  }

  add(brought: Brought): { bookmarks: number; history: number } {
    const before = this.#bookmarks.size;
    const visited = new Set(this.#history.keys());
    for (const { url, title, folder } of readPages(brought.bookmarks)) {
      if (this.#bookmarks.size >= mostBookmarks) break;
      if (!this.#bookmarks.has(url)) this.#bookmarks.set(url, { url, title, favicon: this.#icons.get(hostOf(url)) ?? '', ...folderOf(folder) });
    }
    for (const { url, title, visits, last } of readPages(brought.history)) {
      const known = this.#history.get(url);
      this.#history.set(url, { url, title: known?.title || title, visits: Math.max(count(visits), known?.visits ?? 0), last: Math.max(count(last), known?.last ?? 0) });
    }
    this.#history = new Map([...this.#history].sort(([, a], [, b]) => a.last - b.last).slice(-longestHistory));
    this.#save('bookmarks');
    this.#save('history');
    return { bookmarks: this.#bookmarks.size - before, history: this.visited.filter((url) => !visited.has(url)).length };
  }

  replace(pages: (SavedPage & { folder?: string[] })[]): void {
    const next = pages.map((page): [string, Bookmark] => [page.url, { ...page, favicon: this.#bookmarks.get(page.url)?.favicon ?? this.#icons.get(hostOf(page.url)) ?? '' }]);
    writeJson(this.#file('bookmarks'), next.map(([, bookmark]) => bookmark));
    this.#bookmarks = new Map(next);
    this.#revision++;
  }

  get iconless(): string[] {
    const origins = this.bookmarks.flatMap(({ url, favicon }) => (!favicon && url.startsWith('https:') ? [new URL(url).origin] : []));
    return [...new Set(origins)];
  }

  giveIcons(icons: Map<string, string>): Set<string> {
    const given = new Set<string>();
    let size = this.bookmarks.reduce((sum, { favicon }) => sum + favicon.length, 0);
    for (const bookmark of this.#bookmarks.values()) {
      const { origin } = new URL(bookmark.url);
      const icon = icons.get(origin);
      if (bookmark.favicon || !isIcon(icon) || size + icon.length > mostIconText) continue;
      bookmark.favicon = icon;
      size += icon.length;
      given.add(origin);
    }
    if (given.size) this.#save('bookmarks');
    return given;
  }

  setIcon(url: string, favicon: string): void {
    const host = hostOf(url);
    if (isIcon(favicon) && this.#history.has(url) && this.#icons.get(host) !== favicon) {
      this.#icons.delete(host);
      this.#icons.set(host, favicon);
      this.#pruneIcons();
      this.#saveSoon('icons');
    }
    const bookmark = this.#bookmarks.get(url);
    if (!bookmark || !favicon || bookmark.favicon === favicon) return;
    bookmark.favicon = favicon;
    this.#save('bookmarks');
  }

  saveTabs(open: SavedTabs): void {
    const next = storableTabs(open);
    if (JSON.stringify(next) === JSON.stringify(this.#session)) return;
    this.#session = next;
    this.#saveSoon('session');
  }

  visit(url: string): void {
    if (url === this.#latest || !isStorable(url)) return;
    const { title = '', visits = 0 } = this.#history.get(url) ?? {};
    this.#latest = url;
    this.#history.delete(url);
    this.#history.set(url, { url, title, visits: visits + 1, last: Date.now() });
    if (this.#history.size > longestHistory) this.#history.delete(this.#history.keys().next().value!);
    this.#saveSoon('history');
  }

  name(url: string, title: string): void {
    const visit = this.#history.get(url);
    if (!visit || visit.title === title) return;
    visit.title = title;
    this.#saveSoon('history');
  }

  suggest(text: string): Suggestion[] {
    const words = wordsOf(text);
    if (!words.length) return [];
    return [...new Set([...this.#bookmarks.keys(), ...this.#history.keys()])]
      .map((url) => {
        const visit = this.#history.get(url);
        const bookmark = this.#bookmarks.get(url);
        const address = displayAddress(url).toLowerCase().replace(/^(http:\/\/)?(www\.)?/, '');
        const title = bookmark?.title || visit?.title || '';
        return { url, title, address, bookmarked: bookmark !== undefined, visits: visit?.visits ?? 0, last: visit?.last ?? 0 };
      })
      .filter(({ address, title }) => words.every((word) => `${address} ${title.toLowerCase()}`.includes(word)))
      .sort(
        (a, b) =>
          Number(b.address.startsWith(words[0]!)) - Number(a.address.startsWith(words[0]!)) ||
          Number(b.bookmarked) - Number(a.bookmarked) ||
          b.visits - a.visits ||
          b.last - a.last,
      )
      .slice(0, mostSuggestions)
      .map(({ url, title, bookmarked }) => ({ url, title, bookmarked }));
  }

  find(text: string, most: number): HistoryPages {
    const words = wordsOf(text);
    const found = [...this.#history.values()].reverse().filter(({ url, title }) => {
      const place = `${displayAddress(url)} ${title}`.toLowerCase();
      return words.every((word) => place.includes(word));
    });
    const pages = found.slice(0, most).map(({ url, title, last }) => ({ url, title, last: last > 0 && last <= latestDate ? last : 0 }));
    const icons = Object.fromEntries([...new Set(pages.map(({ url }) => hostOf(url)))].flatMap((host) => (this.#icons.has(host) ? [[host, this.#icons.get(host)!]] : [])));
    return { pages, more: found.length > most, icons };
  }

  forget(url: string): void {
    if (this.#latest === url) this.#latest = '';
    if (!this.#history.delete(url)) return;
    this.#save('history');
    if (this.#pruneIcons()) this.#save('icons');
  }

  clearHistory(): void {
    this.#history.clear();
    this.#latest = '';
    this.#save('history');
    this.#icons.clear();
    this.#save('icons');
  }

  flush(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    for (const name of this.#pending) this.#save(name);
  }

  #pruneIcons(): boolean {
    const before = this.#icons.size;
    const hosts = new Set([...this.#history.keys()].map(hostOf));
    let size = 0;
    for (const [host, icon] of [...this.#icons].reverse()) if (!hosts.has(host) || (size += icon.length) > mostIconText) this.#icons.delete(host);
    return this.#icons.size < before;
  }

  #file(name: Name): string {
    return path.join(this.#folder, `${name}.json`);
  }

  #saveSoon(name: Name): void {
    this.#pending.add(name);
    this.#timer ??= setTimeout(() => this.flush(), saveDelay);
  }

  #save(name: Name): void {
    this.#pending.delete(name);
    if (name === 'bookmarks') this.#revision++;
    const content = { bookmarks: () => this.bookmarks, history: () => [...this.#history.values()], session: () => this.#session, icons: () => Object.fromEntries(this.#icons) }[name]();
    try {
      writeJson(this.#file(name), content);
    } catch (error) {
      console.error(`${name} was not saved`, error);
    }
  }
}
