import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { SavedPage } from '../shared/commands.ts';
import type { FiledPage } from './bookmark-file.ts';

export type Browser = { id: string; name: string; folder: string; isFirefox: boolean };
export type Choice = { bookmarks: boolean; history: boolean };
export type Brought = { bookmarks: FiledPage[]; history: (SavedPage & { visits: number; last: number })[] };
type Places = { local?: string | undefined; roaming?: string | undefined; config?: string; home?: string };

const chromium = [
  ['Chrome', 'local', 'Google/Chrome/User Data'],
  ['Chrome', 'config', 'google-chrome'],
  ['Chromium', 'config', 'chromium'],
  ['Chromium (Snap)', 'home', 'snap/chromium/common/chromium'],
  ['Edge', 'local', 'Microsoft/Edge/User Data'],
  ['Edge', 'config', 'microsoft-edge'],
  ['Brave', 'local', 'BraveSoftware/Brave-Browser/User Data'],
  ['Brave', 'config', 'BraveSoftware/Brave-Browser'],
  ['Vivaldi', 'local', 'Vivaldi/User Data'],
  ['Vivaldi', 'config', 'vivaldi'],
  ['Opera', 'roaming', 'Opera Software/Opera Stable'],
  ['Opera', 'config', 'opera'],
  ['Opera GX', 'roaming', 'Opera Software/Opera GX Stable'],
] as const;
const firefox = [
  ['Firefox', 'roaming', 'Mozilla/Firefox/Profiles'],
  ['Firefox', 'home', '.mozilla/firefox'],
  ['Firefox', 'config', 'mozilla/firefox'],
  ['Firefox (Snap)', 'home', 'snap/firefox/common/.mozilla/firefox'],
] as const;
const mostVisits = 5_000;
const chromiumHistory = `SELECT url, title, visit_count AS visits, last_visit_time / 1000 - 11644473600000 AS last FROM urls WHERE hidden = 0 AND visit_count > 0 ORDER BY last_visit_time DESC LIMIT ${mostVisits}`;
const firefoxHistory = `SELECT url, title, visit_count AS visits, last_visit_date / 1000 AS last FROM moz_places WHERE hidden = 0 AND visit_count > 0 ORDER BY last_visit_date DESC LIMIT ${mostVisits}`;
const firefoxBookmarks = 'SELECT b.id, b.type, b.parent, b.guid, b.title, p.title AS pageTitle, p.url FROM moz_bookmarks b LEFT JOIN moz_places p ON p.id = b.fk ORDER BY b.position';

const foldersIn = async (folder: string) => (await readdir(folder, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory()).map(({ name }) => name);

async function namesIn(folder: string): Promise<Record<string, { name?: unknown } | undefined>> {
  try {
    return JSON.parse(await readFile(path.join(folder, 'Local State'), 'utf8')).profile.info_cache ?? {};
  } catch {
    return {};
  }
}

export async function findBrowsers(places: Places): Promise<Browser[]> {
  const found: Browser[] = [];
  const add = (name: string, isFirefox: boolean, profiles: { folder: string; name: string }[]) => {
    for (const profile of profiles) found.push({ id: profile.folder, name: profiles.length > 1 ? `${name} (${profile.name})` : name, folder: profile.folder, isFirefox });
  };
  for (const [name, place, location] of chromium) {
    if (!places[place]) continue;
    const root = path.join(places[place], location);
    const names = await namesIn(root);
    const profiles = ['', ...(await foldersIn(root)).filter((folder) => /^(Default|Profile \d+)$/.test(folder))];
    add(name, false, profiles.flatMap((folder) => {
      const title = names[folder]?.name;
      return ['Bookmarks', 'History'].some((file) => existsSync(path.join(root, folder, file))) ? [{ folder: path.join(root, folder), name: typeof title === 'string' && title ? title : folder }] : [];
    }));
  }
  for (const [name, place, location] of firefox) {
    if (!places[place]) continue;
    const root = path.join(places[place], location);
    add(name, true, (await foldersIn(root)).filter((folder) => existsSync(path.join(root, folder, 'places.sqlite'))).map((folder) => ({ folder: path.join(root, folder), name: folder.replace(/^[^.]*\./, '') })));
  }
  return found;
}

async function readCopy<Result>(file: string, copy: string, read: (database: DatabaseSync) => Result): Promise<Result> {
  await rm(copy, { recursive: true, force: true });
  await mkdir(copy, { recursive: true });
  try {
    await copyFile(file, path.join(copy, 'data'));
    if (existsSync(`${file}-wal`)) await copyFile(`${file}-wal`, path.join(copy, 'data-wal'));
    const { DatabaseSync } = await import('node:sqlite');
    const database = new DatabaseSync(path.join(copy, 'data'));
    try {
      return read(database);
    } finally {
      database.close();
    }
  } finally {
    await rm(copy, { recursive: true, force: true, maxRetries: 5 });
  }
}

function collect(node: unknown, folder: string[], found: FiledPage[]): void {
  const { type, url, name, children } = (node ?? {}) as Record<string, unknown>;
  const title = typeof name === 'string' ? name : '';
  if (type === 'url' && typeof url === 'string') found.push({ url, title, folder });
  else if (type === 'folder' && Array.isArray(children)) for (const child of children) collect(child, title ? [...folder, title] : folder, found);
}

async function readChromiumBookmarks(folder: string, otherBookmarks: string): Promise<FiledPage[]> {
  const found: FiledPage[] = [];
  for (const name of ['Bookmarks', 'AccountBookmarks']) {
    const file = path.join(folder, name);
    if (!existsSync(file)) continue;
    const { bookmark_bar: bar, ...others } = JSON.parse(await readFile(file, 'utf8')).roots ?? {};
    collect({ type: 'folder', children: bar?.children }, [], found);
    for (const other of Object.values(others)) collect({ type: 'folder', name: otherBookmarks, children: (other as { children?: unknown } | null)?.children }, [], found);
  }
  return found;
}

function readFirefoxBookmarks(database: DatabaseSync, otherBookmarks: string): FiledPage[] {
  const rows = Map.groupBy(database.prepare(firefoxBookmarks).all(), ({ parent }) => parent);
  const found: FiledPage[] = [];
  const visit = (id: unknown, folder: string[]) => {
    for (const row of rows.get(id as number) ?? []) {
      if (row.type === 1 && typeof row.url === 'string') found.push({ url: row.url, title: String(row.title || row.pageTitle || ''), folder });
      else if (row.type === 2) visit(row.id, row.title ? [...folder, String(row.title)] : folder);
    }
  };
  const roots = [...rows.values()].flat();
  for (const [guid, folder] of [['toolbar_____', []], ['menu________', []], ['unfiled_____', [otherBookmarks]], ['mobile______', [otherBookmarks]]] as const) {
    visit(roots.find((row) => row.guid === guid)?.id, [...folder]);
  }
  return found;
}

const readHistory = (database: DatabaseSync, query: string) => database.prepare(query).all() as Brought['history'];

export async function readBrowser({ folder, isFirefox }: Browser, { bookmarks, history }: Choice, copy: string, otherBookmarks: string): Promise<Brought> {
  if (isFirefox) {
    return readCopy(path.join(folder, 'places.sqlite'), copy, (database) => ({
      bookmarks: bookmarks ? readFirefoxBookmarks(database, otherBookmarks) : [],
      history: history ? readHistory(database, firefoxHistory) : [],
    }));
  }
  const file = path.join(folder, 'History');
  return {
    bookmarks: bookmarks ? await readChromiumBookmarks(folder, otherBookmarks) : [],
    history: history && existsSync(file) ? await readCopy(file, copy, (database) => readHistory(database, chromiumHistory)) : [],
  };
}
