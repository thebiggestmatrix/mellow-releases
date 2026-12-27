import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

type Page = { url: string; title: string; visits?: number; last?: number; hidden?: number };

const page = (url: string, name = url) => ({ type: 'url', name, url });
const folder = (name: string, children: object[]) => ({ type: 'folder', name, children });

export function makeChromium(profile: string, { bar = [], other = [], history = [] }: { bar?: object[]; other?: object[]; history?: Page[] }): void {
  mkdirSync(profile, { recursive: true });
  writeFileSync(path.join(profile, 'Bookmarks'), JSON.stringify({ checksum: 'x', roots: { bookmark_bar: folder('Bookmarks bar', bar), other: folder('Other', other), synced: folder('Phone', []) }, version: 1 }));
  const db = new DatabaseSync(path.join(profile, 'History'));
  db.exec('CREATE TABLE urls(id INTEGER PRIMARY KEY AUTOINCREMENT, url LONGVARCHAR, title LONGVARCHAR, visit_count INTEGER DEFAULT 0 NOT NULL, typed_count INTEGER DEFAULT 0 NOT NULL, last_visit_time INTEGER NOT NULL, hidden INTEGER DEFAULT 0 NOT NULL)');
  const add = db.prepare('INSERT INTO urls(url, title, visit_count, last_visit_time, hidden) VALUES (?, ?, ?, ?, ?)');
  db.exec('BEGIN');
  for (const { url, title, visits = 1, last = 0, hidden = 0 } of history) add.run(url, title, visits, (BigInt(last) + 11_644_473_600_000n) * 1000n, hidden);
  db.exec('COMMIT');
  db.close();
}

export function makeFirefox(profile: string, history: Page[]): DatabaseSync {
  mkdirSync(profile, { recursive: true });
  const db = new DatabaseSync(path.join(profile, 'places.sqlite'));
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE moz_places(id INTEGER PRIMARY KEY, url LONGVARCHAR, title LONGVARCHAR, visit_count INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0 NOT NULL, last_visit_date INTEGER);
    CREATE TABLE moz_bookmarks(id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title LONGVARCHAR, guid TEXT);
    INSERT INTO moz_bookmarks VALUES (1, 2, NULL, 0, 0, '', 'root________'), (2, 2, NULL, 1, 0, 'menu', 'menu________'), (3, 2, NULL, 1, 1, 'toolbar', 'toolbar_____'), (4, 2, NULL, 1, 2, 'tags', 'tags________'), (5, 2, NULL, 1, 3, 'unfiled', 'unfiled_____');
    INSERT INTO moz_places VALUES (1, 'https://bar.pl/', 'Bar', 0, 0, NULL), (2, 'https://cheesecake.pl/', 'Page', 0, 0, NULL), (3, 'https://rest.pl/', 'Rest', 0, 0, NULL), (4, 'https://tag.pl/', 'Tag', 0, 0, NULL);
    INSERT INTO moz_bookmarks VALUES (10, 2, NULL, 3, 1, 'Recipes', 'a'), (11, 1, 2, 10, 0, 'Cheesecake', 'b'), (12, 1, 1, 3, 0, NULL, 'c'), (13, 1, 3, 5, 0, 'Rest', 'd'), (14, 2, NULL, 4, 0, 'label', 'e'), (15, 1, 4, 14, 0, NULL, 'f'), (16, 3, NULL, 3, 2, '', 'g');`);
  const add = db.prepare('INSERT INTO moz_places(url, title, visit_count, last_visit_date, hidden) VALUES (?, ?, ?, ?, ?)');
  for (const { url, title, visits = 1, last = 0, hidden = 0 } of history) add.run(url, title, visits, BigInt(last) * 1000n, hidden);
  return db;
}

export const bookmark = page;
export const bookmarkFolder = folder;

const isWindows = process.platform === 'win32';
export const browserPlaces = (root: string) => ({ LOCALAPPDATA: path.join(root, 'Local'), APPDATA: path.join(root, 'Roaming'), ...(!isWindows && { HOME: path.join(root, 'Home'), XDG_CONFIG_HOME: path.join(root, 'Config') }) });
export const chromeFolder = (root: string) => path.join(root, isWindows ? 'Local/Google/Chrome/User Data' : 'Config/google-chrome');
export const firefoxFolder = (root: string) => path.join(root, isWindows ? 'Roaming/Mozilla/Firefox/Profiles' : 'Home/.mozilla/firefox');
