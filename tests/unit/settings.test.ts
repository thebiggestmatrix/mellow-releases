import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { loadSettings, saveSettings } from '../../src/main/settings.ts';
import { defaultWords, engines } from '../../src/shared/address.ts';
import { defaultKeys } from '../../src/shared/keys.ts';

const rest = { color: '#E79AAE', unprotected: [], forgetting: false, kept: [], engine: engines[0]!.url, engines: [], startup: 'restore' as const, startPage: '', downloadFolder: '', layout: 'top' as const, bar: 'never' as const, buttons: ['back' as const, 'forward' as const, 'reload' as const, 'bookmark' as const, 'newTab' as const, 'extensions' as const], start: ['logo' as const, 'bookmarks' as const], background: 'plain' as const, image: 0, corners: 'round' as const, density: 'normal' as const, size: 100 as const, zoom: 100 as const, sleepAfter: 30 as const, scrolling: 'normal' as const, autoVideo: 'off' as const, sideTabs: 'shown' as const, closing: 'off' as const, saveAs: 'off' as const, asking: 'off' as const, newTabs: 'end' as const, lastTab: 'close' as const, saving: 'off' as const, gestures: 'off' as const, closeAfter: 0 as const, addressWidth: 'normal' as const, addressPlace: 'start' as const, addressText: 'full' as const, glass: 'off' as const, webStore: 'off' as const, styles: [], dimming: 'off' as const, sideWidth: 200, sideFolded: false, awake: [], zooms: [], hidden: [], undimmed: [], keys: defaultKeys, tweaks: [], words: defaultWords('pl') };

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'mellow-settings-'));
  file = path.join(dir, 'settings.json');
});
afterEach(() => rm(dir, { recursive: true, force: true }));

test('missing file gives defaults in the fallback language', () => {
  assert.deepEqual(loadSettings(file, 'pl'), { theme: 'system', language: 'pl', ...rest });
  assert.deepEqual(loadSettings(file, 'en'), { theme: 'system', language: 'en', ...rest, words: defaultWords('en') });
});

test('saved settings are read back and leave no temporary file', async () => {
  saveSettings(file, { theme: 'dark', language: 'en', ...rest });
  assert.deepEqual(loadSettings(file, 'pl'), { theme: 'dark', language: 'en', ...rest });
  assert.deepEqual(await readdir(dir), ['settings.json']);
});

test('saving creates the missing folder', () => {
  const nested = path.join(dir, 'a', 'b', 'settings.json');
  saveSettings(nested, { theme: 'light', language: 'pl', ...rest });
  assert.equal(loadSettings(nested, 'en').theme, 'light');
});

for (const [name, content] of Object.entries({
  empty: '',
  truncated: '{"theme":"da',
  null: 'null',
  array: '[]',
  number: '7',
  'wrong types': '{"theme":1,"language":{}}',
  'unknown values': '{"theme":"pink","language":"xx"}',
  'prototype names': '{"theme":"constructor","language":"__proto__"}',
})) {
  test(`damaged file falls back to defaults: ${name}`, async () => {
    await writeFile(file, content);
    assert.deepEqual(loadSettings(file, 'pl'), { theme: 'system', language: 'pl', ...rest });
  });
}

test('one bad field does not discard the good one, extra fields are dropped', async () => {
  await writeFile(file, '{"theme":"dark","language":"xx","extra":true}');
  assert.deepEqual(loadSettings(file, 'pl'), { theme: 'dark', language: 'pl', ...rest });
});

test('sites without blocking are read back, junk among them is dropped', async () => {
  await writeFile(file, JSON.stringify({ unprotected: ['a.test', 7, '', 'https://b.test', 'x'.repeat(300), 'a.test', null, 'café.test'] }));
  assert.deepEqual(loadSettings(file, 'pl').unprotected, ['a.test']);
  await writeFile(file, '{"unprotected":"a.test"}');
  assert.deepEqual(loadSettings(file, 'pl').unprotected, []);
});

test('clearing after closing is on only when the file says so exactly, kept sites are cleaned of junk', async () => {
  await writeFile(file, JSON.stringify({ forgetting: 1, kept: ['a.test', {}, 'https://b.test'] }));
  assert.equal(loadSettings(file, 'pl').forgetting, false);
  assert.deepEqual(loadSettings(file, 'pl').kept, ['a.test']);
  await writeFile(file, '{"forgetting":true}');
  assert.equal(loadSettings(file, 'pl').forgetting, true);
});

test('file on disk is plain JSON with only known fields', async () => {
  saveSettings(file, { theme: 'dark', language: 'en', ...rest });
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { theme: 'dark', language: 'en', ...rest });
});

test('own search engines, start page, color and download folder are read back', () => {
  const own = { name: 'Mine', url: 'https://search.test/?q=%s' };
  const chosen = { theme: 'dark' as const, language: 'pl' as const, ...rest, color: '#12AB34', engine: own.url, engines: [own], startup: 'page' as const, startPage: 'https://start.test/', downloadFolder: path.resolve(dir) };
  saveSettings(file, chosen);
  assert.deepEqual(loadSettings(file, 'en'), chosen);
});

test('junk in the new settings falls back to safe values', async () => {
  const good = { name: 'A', url: 'https://a.test/?q=%s' };
  await writeFile(file, JSON.stringify({
    color: 'red;background:url(x)',
    engine: 'https://unknown.test/?q=%s',
    engines: [good, good, null, 7, { name: '', url: 'https://b.test/%s' }, { name: 'B', url: 'javascript:alert(%s)' }, { name: 'C', url: 'http://c.test/%s' }, { name: 'D', url: 'https://%s.test/' }, { name: 'E', url: 'https://e.test/' }, engines[1]],
    startup: 'constructor',
    startPage: 'javascript:alert(1)',
    downloadFolder: '..\\x',
  }));
  assert.deepEqual(loadSettings(file, 'pl'), { theme: 'system', language: 'pl', ...rest, engines: [good] });
});

test('a start page must be an address, not words to search for', async () => {
  for (const [startPage, expected] of [['two words', ''], ['https://a:b@c.test/', ''], ['wp.pl', 'https://wp.pl/'], [7, '']]) {
    await writeFile(file, JSON.stringify({ startPage }));
    assert.equal(loadSettings(file, 'pl').startPage, expected);
  }
});

test('the look of the bar, tabs and new tab is read back, also with everything turned off', () => {
  for (const look of [
    { layout: 'side' as const, bar: 'always' as const, buttons: ['history' as const], start: ['clock' as const], background: 'image' as const, image: 1_700_000_000_000 },
    { layout: 'top' as const, bar: 'blank' as const, buttons: [], start: [], background: 'tint' as const, image: 0 },
  ]) {
    const chosen = { theme: 'dark' as const, language: 'pl' as const, ...rest, ...look };
    saveSettings(file, chosen);
    assert.deepEqual(loadSettings(file, 'en'), chosen);
  }
});

test('a damaged look falls back to the usual one', async () => {
  await writeFile(file, JSON.stringify({ layout: 'left', bar: 1, buttons: 'back', start: { 0: 'logo' }, background: 'constructor', image: '../x' }));
  assert.deepEqual(loadSettings(file, 'pl'), { theme: 'system', language: 'pl', ...rest });
  await writeFile(file, JSON.stringify({ buttons: ['back', 'x', 'back', null], background: 'image', image: -1 }));
  const settings = loadSettings(file, 'pl');
  assert.deepEqual(settings.buttons, ['back']);
  assert.equal(settings.background, 'plain');
});

test('sizes, sleeping and shortcuts are read back, each bad one alone falls back', async () => {
  const good = { corners: 'square', density: 'compact', size: 130, zoom: 150, sleepAfter: 0, awake: ['a.test'], keys: { ...defaultKeys, newTab: 'Ctrl+K' } };
  await writeFile(file, JSON.stringify(good));
  assert.deepEqual({ ...loadSettings(file, 'pl'), ...good }, loadSettings(file, 'pl'));
  await writeFile(file, JSON.stringify({ corners: 'huge', density: 1, size: 5000, zoom: '150', sleepAfter: -1, awake: ['a.test', 'https://b.test', 3], keys: { newTab: 'Ctrl+C' } }));
  assert.deepEqual(loadSettings(file, 'pl'), { theme: 'system', language: 'pl', ...rest, awake: ['a.test'] });
});

test('engine tweaks survive a restart and anything that is not on the list is dropped', async () => {
  const read = async (tweaks: unknown) => {
    await writeFile(file, JSON.stringify({ tweaks }));
    return loadSettings(file, 'pl').tweaks;
  };
  assert.deepEqual(await read(['experimental', 'noQuic']), ['noQuic', 'experimental']);
  assert.deepEqual(await read(['no-sandbox', 'disable-web-security', { noQuic: true }, null, 'noQuic', 'noQuic']), ['noQuic']);
  for (const junk of ['noQuic', { length: 1, 0: 'noQuic' }, 7, null, undefined]) assert.deepEqual(await read(junk), []);
});

test('zoom of sites keeps only known steps and real host names', () => {
  const file = path.join(dir, 'zooms.json');
  const read = (zooms: unknown) => {
    writeFileSync(file, JSON.stringify({ zooms }));
    return loadSettings(file, 'pl').zooms;
  };
  assert.deepEqual(read([['a.test', 110], ['b.test', 111], ['c.test', '110'], ['HTTP://x', 110], ['a.test', 150], ['d.test'], null, 7, { 0: 'e.test', 1: 110 }]), [['a.test', 150]]);
  for (const junk of [null, 'a.test', 5, { 'a.test': 110 }, [[]]]) assert.deepEqual(read(junk), []);
  assert.equal(read(Array.from({ length: 6_000 }, (_value, index) => [`s${index}.test`, 110])).length, 5_000);
});

test('words of the address bar keep only safe ones, once each, and can all be removed', () => {
  const good = { name: 'shop', url: 'https://shop.test/%s' };
  const words = [{ name: 'SHOP', url: 'https://other.test/%s' }, good, null, 5, { name: 'two words', url: good.url }, { name: 'a.pl', url: good.url }, { name: 'a/b', url: good.url }, { name: '', url: good.url }, { name: 'x'.repeat(21), url: good.url }, { name: 'evil', url: 'javascript:alert(%s)' }, { name: 'bez', url: 'https://a.test/' }];
  writeFileSync(file, JSON.stringify({ words }));
  assert.deepEqual(loadSettings(file, 'pl').words, [good]);
  writeFileSync(file, JSON.stringify({ words: [] }));
  assert.deepEqual(loadSettings(file, 'pl').words, []);
  for (const junk of ['yt', null, 5, {}]) {
    writeFileSync(file, JSON.stringify({ words: junk }));
    assert.deepEqual(loadSettings(file, 'en').words, defaultWords('en'));
  }
  writeFileSync(file, JSON.stringify({ words: Array.from({ length: 80 }, (_each, index) => ({ name: `s${index}`, url: good.url })) }));
  assert.equal(loadSettings(file, 'pl').words.length, 50);
});

test('the width of side tabs and new choices are kept within limits', async () => {
  for (const [stored, sideWidth] of [[48, 120], [260.4, 260], [9999, 360], [-1, 120], ['200', 200], [null, 200]]) {
    writeFileSync(file, JSON.stringify({ sideWidth: stored, sideFolded: 'yes', scrolling: 'fast', autoVideo: true }));
    const { sideWidth: width, sideFolded, scrolling, autoVideo } = loadSettings(file, 'pl');
    assert.deepEqual([width, sideFolded, scrolling, autoVideo], [sideWidth, false, 'normal', 'off']);
  }
});

test('the Chrome store stays on only for those who already use it', async () => {
  const [store, own] = ['a'.repeat(32), 'nngceckbapebfimnlniiiahkandclblb'];
  for (const [items, wanted] of [
    [[{ id: store }], 'on'],
    [[{ id: own }], 'off'],
    [[{ id: store, fromFile: true }], 'off'],
    [[{ id: own }, { id: store, fromFile: 'yes' }], 'on'],
    [[], 'off'],
    [[null, 4, { id: 'x' }], 'off'],
    ['x', 'off'],
  ] as const) {
    await writeFile(path.join(dir, 'extensions.json'), JSON.stringify({ items }));
    for (const saved of ['{}', '{"theme":"dark"}', '{"webStore":"?"}']) {
      await writeFile(file, saved);
      assert.equal(loadSettings(file, 'pl').webStore, saved.includes('?') ? 'off' : wanted, JSON.stringify(items) + saved);
    }
    await writeFile(file, '{"webStore":"off"}');
    assert.equal(loadSettings(file, 'pl').webStore, 'off');
    await writeFile(file, '{"webStore":"on"}');
    assert.equal(loadSettings(file, 'pl').webStore, 'on');
  }
});
