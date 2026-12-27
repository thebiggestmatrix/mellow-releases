import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { type Brought, findBrowsers, readBrowser } from '../../src/main/browsers.ts';
import { bookmark, bookmarkFolder, makeChromium, makeFirefox } from '../browser-data.ts';

let root: string;
beforeEach(() => { root = mkdtempSync(path.join(os.tmpdir(), 'mellow-browsers-')); });
afterEach(() => rmSync(root, { recursive: true, force: true }));
const places = () => ({ local: path.join(root, 'Local'), roaming: path.join(root, 'Roaming') });
const local = (...parts: string[]) => path.join(root, 'Local', ...parts);
const roaming = (...parts: string[]) => path.join(root, 'Roaming', ...parts);
const everything = { bookmarks: true, history: true };
const read = async (index = 0, what = everything) => JSON.parse(JSON.stringify(await readBrowser((await findBrowsers(places()))[index]!, what, path.join(root, 'copy'), 'Other bookmarks'))) as Brought;

test('no other browser means an empty list', async () => {
  assert.deepEqual(await findBrowsers(places()), []);
  assert.deepEqual(await findBrowsers({ local: undefined, roaming: undefined }), []);
  mkdirSync(local('Google/Chrome/User Data/Default'), { recursive: true });
  assert.deepEqual(await findBrowsers(places()), []);
});

test('every supported browser is found, and profiles have their own names', async () => {
  for (const folder of [local('Google/Chrome/User Data/Default'), local('Google/Chrome/User Data/Profile 2'), local('Google/Chrome/User Data/System Profile'), local('Microsoft/Edge/User Data/Default'), local('BraveSoftware/Brave-Browser/User Data/Default'), local('Vivaldi/User Data/Default'), roaming('Opera Software/Opera Stable'), roaming('Opera Software/Opera GX Stable/Default')]) makeChromium(folder, {});
  writeFileSync(local('Google/Chrome/User Data/Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: 'Home' }, 'Profile 2': { name: 'Work' } } } }));
  makeFirefox(roaming('Mozilla/Firefox/Profiles/x.default-release'), []).close();
  mkdirSync(roaming('Mozilla/Firefox/Profiles/empty.default'));
  assert.deepEqual((await findBrowsers(places())).map(({ name }) => name), ['Chrome (Home)', 'Chrome (Work)', 'Edge', 'Brave', 'Vivaldi', 'Opera', 'Opera GX', 'Firefox']);
  assert.equal(new Set((await findBrowsers(places())).map(({ id }) => id)).size, 8);
});

test('browsers installed on Linux are found, also those from Snap', async () => {
  const linux = { local: undefined, roaming: undefined, config: path.join(root, '.config'), home: root };
  assert.deepEqual(await findBrowsers(linux), []);
  for (const folder of ['.config/google-chrome/Default', '.config/chromium/Default', '.config/microsoft-edge/Default', '.config/BraveSoftware/Brave-Browser/Default', '.config/vivaldi/Default', '.config/opera/Default', 'snap/chromium/common/chromium/Default']) makeChromium(path.join(root, folder), { bar: [bookmark('https://a.pl/', 'A')] });
  for (const folder of ['.mozilla/firefox/x.default-release', '.config/mozilla/firefox/y.default-release', 'snap/firefox/common/.mozilla/firefox/z.default']) makeFirefox(path.join(root, folder), [{ url: 'https://f.pl/', title: 'F' }]).close();
  const found = await findBrowsers(linux);
  assert.deepEqual(found.map(({ name }) => name), ['Chrome', 'Chromium', 'Chromium (Snap)', 'Edge', 'Brave', 'Vivaldi', 'Opera', 'Firefox', 'Firefox', 'Firefox (Snap)']);
  assert.equal(new Set(found.map(({ id }) => id)).size, 10);
  for (const browser of [found[2]!, found[9]!]) assert.equal((await readBrowser(browser, everything, path.join(root, 'copy'), 'Other bookmarks'))[browser.isFirefox ? 'history' : 'bookmarks'].length, 1);
});

test('bookmarks and history of a Chromium browser keep folders, dates and counts', async () => {
  const now = Date.UTC(2026, 11, 25);
  makeChromium(local('Microsoft/Edge/User Data/Default'), {
    bar: [bookmark('https://a.pl/', 'A'), bookmarkFolder('Recipes', [bookmarkFolder('Cakes', [bookmark('https://b.pl/', 'B')])])],
    other: [bookmark('https://c.pl/', 'C')],
    history: [{ url: 'https://old.pl/', title: 'Old', visits: 7, last: now - 5000 }, { url: 'https://new.pl/', title: 'New', last: now }, { url: 'https://hidden.pl/', title: '', hidden: 1 }],
  });
  assert.deepEqual(await read(), {
    bookmarks: [{ url: 'https://a.pl/', title: 'A', folder: [] }, { url: 'https://b.pl/', title: 'B', folder: ['Recipes', 'Cakes'] }, { url: 'https://c.pl/', title: 'C', folder: ['Other bookmarks'] }],
    history: [{ url: 'https://new.pl/', title: 'New', visits: 1, last: now }, { url: 'https://old.pl/', title: 'Old', visits: 7, last: now - 5000 }],
  });
  assert.deepEqual((await read(0, { bookmarks: true, history: false })).history, []);
  assert.deepEqual((await read(0, { bookmarks: false, history: true })).bookmarks, []);
});

test('bookmarks kept by Chrome in the Google account are read too', async () => {
  const profile = local('Google/Chrome/User Data/Default');
  makeChromium(profile, { bar: [bookmark('https://a.pl/', 'A')] });
  writeFileSync(path.join(profile, 'AccountBookmarks'), JSON.stringify({ roots: { bookmark_bar: bookmarkFolder('', [bookmark('https://account.pl/', 'Account')]) } }));
  assert.deepEqual((await read()).bookmarks.map(({ url }) => url), ['https://a.pl/', 'https://account.pl/']);
});

test('Firefox is read while it runs, with what it has not written down yet', async () => {
  const profile = roaming('Mozilla/Firefox/Profiles/x.default-release');
  const running = makeFirefox(profile, [{ url: 'https://f.pl/', title: 'F', visits: 3, last: 1_700_000_000_000 }]);
  assert.ok(existsSync(path.join(profile, 'places.sqlite-wal')));
  const found = await read();
  running.close();
  assert.deepEqual(found, {
    bookmarks: [{ url: 'https://bar.pl/', title: 'Bar', folder: [] }, { url: 'https://cheesecake.pl/', title: 'Cheesecake', folder: ['Recipes'] }, { url: 'https://rest.pl/', title: 'Rest', folder: ['Other bookmarks'] }],
    history: [{ url: 'https://f.pl/', title: 'F', visits: 3, last: 1_700_000_000_000 }],
  });
});

test('the other browser stays untouched and no copy of its history is left', async () => {
  const profile = local('Google/Chrome/User Data/Default');
  makeChromium(profile, { bar: [bookmark('https://a.pl/')], history: [{ url: 'https://secret.pl/', title: 'S' }] });
  const before = readdirSync(profile).map((name) => [name, readFileSync(path.join(profile, name), 'base64')]);
  await read();
  assert.deepEqual(readdirSync(profile).map((name) => [name, readFileSync(path.join(profile, name), 'base64')]), before);
  assert.equal(existsSync(path.join(root, 'copy')), false);
  writeFileSync(path.join(profile, 'History'), 'this is not a database');
  await assert.rejects(read());
  assert.equal(existsSync(path.join(root, 'copy')), false);
});

test('damaged bookmarks are reported instead of silently skipped', async () => {
  const profile = local('Google/Chrome/User Data/Default');
  makeChromium(profile, {});
  for (const content of ['{', '[]', '{"roots":5}', '']) {
    writeFileSync(path.join(profile, 'Bookmarks'), content);
    if (content === '{' || content === '') await assert.rejects(read());
    else assert.deepEqual((await read()).bookmarks, []);
  }
  writeFileSync(path.join(profile, 'Bookmarks'), JSON.stringify({ roots: { bookmark_bar: { children: [null, 5, { type: 'url' }, { type: 'folder', name: 7, children: 'x' }, bookmark('https://ok.pl/', 'Ok')] } } }));
  assert.deepEqual((await read()).bookmarks.map(({ url }) => url), ['https://ok.pl/']);
});
