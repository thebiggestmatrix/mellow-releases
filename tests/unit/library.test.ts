import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { Library, type SavedTabs } from '../../src/main/library.ts';

let folder: string;
beforeEach(() => { folder = mkdtempSync(path.join(os.tmpdir(), 'mellow-library-')); });
afterEach(() => rmSync(folder, { recursive: true, force: true }));
const file = (name: string) => path.join(folder, name);
const mark = (url: string, title = url) => ({ url, title, favicon: '' });
const urls = (items: { url: string }[]) => items.map(({ url }) => url);

test('a new library is empty and writes nothing', () => {
  const library = new Library(folder);
  library.flush();
  assert.deepEqual([library.bookmarks, library.savedTabs, library.suggest('a')], [[], { tabs: [], active: -1 }, []]);
  assert.deepEqual(readdirSync(folder), []);
});

test('bookmarks toggle, survive a restart and can be removed', () => {
  const library = new Library(folder);
  library.toggleBookmark(mark('https://a.pl/', 'A'));
  library.toggleBookmark(mark('https://b.pl/', 'B'));
  assert.equal(library.isBookmarked('https://a.pl/'), true);
  assert.deepEqual(urls(new Library(folder).bookmarks), ['https://a.pl/', 'https://b.pl/']);
  library.toggleBookmark(mark('https://a.pl/'));
  library.removeBookmark('https://unknown.pl/');
  assert.deepEqual(urls(new Library(folder).bookmarks), ['https://b.pl/']);
  library.removeBookmark('https://b.pl/');
  assert.deepEqual(new Library(folder).bookmarks, []);
});

test('a bookmark made before the icon arrived gets it later', () => {
  const library = new Library(folder);
  library.toggleBookmark(mark('https://a.pl/', 'A'));
  library.setIcon('https://a.pl/', '');
  library.setIcon('https://b.pl/', 'data:image/png;base64,bb');
  library.setIcon('https://a.pl/', 'data:image/png;base64,aa');
  assert.deepEqual(new Library(folder).bookmarks, [{ url: 'https://a.pl/', title: 'A', favicon: 'data:image/png;base64,aa' }]);
});

test('only plain web addresses are ever stored', () => {
  const library = new Library(folder);
  const refused = ['', 'about:blank', 'file:///C:/a.html', 'javascript:alert(1)', 'data:text/html,a', 'mellow://app/', 'blob:https://a.pl/1', 'https://user:password@a.pl/', `https://a.pl/${'x'.repeat(9000)}`, 'not an address'];
  for (const url of refused) {
    library.toggleBookmark(mark(url));
    library.visit(url);
  }
  library.saveTabs({ tabs: refused.map((url) => ({ url, title: '' })), active: 3 });
  library.flush();
  const again = new Library(folder);
  assert.deepEqual([again.bookmarks, again.savedTabs], [[], { tabs: [], active: -1 }]);
  assert.equal(readdirSync(folder).map((name) => readFileSync(file(name), 'utf8')).join().includes('password'), false);
});

test('tampered files cannot smuggle in other addresses, types or icons', () => {
  writeFileSync(file('bookmarks.json'), JSON.stringify([null, 5, { url: 'file:///C:/a' }, { url: 'https://a.pl/', title: 7, favicon: 'https://tracks.test/x.png' }, { url: 'https://a.pl/', title: 'repeat' }]));
  writeFileSync(file('session.json'), JSON.stringify({ tabs: [{ url: 'javascript:1' }, { url: 'https://b.pl/', title: ['x'] }, { url: 'https://c.pl/', title: 'C' }], active: 2 }));
  writeFileSync(file('history.json'), JSON.stringify([{ url: 'https://d.pl/', title: 'D', visits: 'many', last: null }, 'x']));
  const library = new Library(folder);
  assert.deepEqual(library.bookmarks, [{ url: 'https://a.pl/', title: '', favicon: '' }]);
  assert.deepEqual(library.savedTabs, { tabs: [{ url: 'https://b.pl/', title: '' }, { url: 'https://c.pl/', title: 'C' }], active: 1 });
  assert.deepEqual(urls(library.suggest('d.pl')), ['https://d.pl/']);
});

for (const content of ['', '{', 'null', '5', '{"tabs":7}', '[[]]']) {
  test(`a damaged file does not stop the browser: ${JSON.stringify(content)}`, () => {
    for (const name of ['bookmarks', 'session', 'history']) writeFileSync(file(`${name}.json`), content);
    const library = new Library(folder);
    assert.deepEqual([library.bookmarks, library.savedTabs, library.suggest('a')], [[], { tabs: [], active: -1 }, []]);
  });
}

test('unreadable bookmarks are set aside before they are overwritten', () => {
  writeFileSync(file('bookmarks.json'), '[{"url":"https://important.pl/"');
  new Library(folder).toggleBookmark(mark('https://a.pl/'));
  assert.equal(readFileSync(file('bookmarks.json.damaged'), 'utf8'), '[{"url":"https://important.pl/"');
});

test('open tabs are saved shortly after a change, together with the active one', async () => {
  const library = new Library(folder);
  library.saveTabs({ tabs: [{ url: 'https://a.pl/', title: 'A' }, { url: 'https://b.pl/', title: 'B' }], active: 1 });
  assert.equal(existsSync(file('session.json')), false);
  await new Promise((resolve) => setTimeout(resolve, 1200));
  assert.deepEqual(new Library(folder).savedTabs, { tabs: [{ url: 'https://a.pl/', title: 'A' }, { url: 'https://b.pl/', title: 'B' }], active: 1 });
});

test('the active tab is still right when tabs before it cannot be saved', () => {
  const library = new Library(folder);
  library.saveTabs({ tabs: [{ url: '', title: '' }, { url: 'https://a.pl/', title: 'A' }], active: 1 });
  assert.equal(library.savedTabs.active, 0);
  library.saveTabs({ tabs: [{ url: '', title: '' }, { url: 'https://a.pl/', title: 'A' }], active: 0 });
  assert.equal(library.savedTabs.active, -1);
});

test('history suggests by address and title, best matches first', () => {
  const library = new Library(folder);
  const visit = (url: string, title: string, times = 1) => { for (let i = 0; i < times; i++) { library.visit(url); library.visit('https://other.pl/'); } library.name(url, title); };
  visit('https://www.cat.pl/', 'Domestic cats', 2);
  visit('https://en.wikipedia.org/wiki/Cat', 'Domestic cat', 9);
  visit('https://shop.pl/', 'Food for a cat', 3);
  library.toggleBookmark(mark('https://zoo.pl/', 'Feline matters and a cat'));
  assert.deepEqual(urls(library.suggest('cat')), ['https://www.cat.pl/', 'https://zoo.pl/', 'https://en.wikipedia.org/wiki/Cat', 'https://shop.pl/']);
  assert.deepEqual(urls(library.suggest('  DOMESTIC  wiki ')), ['https://en.wikipedia.org/wiki/Cat']);
  assert.deepEqual(library.suggest('zoo'), [{ url: 'https://zoo.pl/', title: 'Feline matters and a cat', bookmarked: true }]);
  assert.deepEqual([library.suggest(''), library.suggest('   '), library.suggest('nothing')], [[], [], []]);
});

test('suggestions never exceed six and special characters are plain text', () => {
  const library = new Library(folder);
  for (let i = 0; i < 20; i++) library.visit(`https://page${i}.pl/?a=.*[(`);
  assert.equal(library.suggest('page').length, 6);
  assert.equal(library.suggest('.*[(').length, 6);
});

test('history keeps the newest five thousand pages and stays fast', () => {
  const library = new Library(folder);
  for (let i = 0; i < 6000; i++) library.visit(`https://page${i}.pl/`);
  library.flush();
  const started = performance.now();
  assert.equal(library.suggest('page5999').length, 1);
  assert.ok(performance.now() - started < 100);
  const again = new Library(folder);
  assert.deepEqual([again.suggest('page999.pl').length, again.suggest('page5999.pl').length], [0, 1]);
});

test('clearing history empties the file but keeps bookmarks', () => {
  const library = new Library(folder);
  library.toggleBookmark(mark('https://bookmark.pl/'));
  library.visit('https://secret.pl/');
  library.flush();
  library.visit('https://secret.pl/2');
  library.clearHistory();
  library.flush();
  assert.deepEqual([library.suggest('secret'), urls(library.suggest('bookmark'))], [[], ['https://bookmark.pl/']]);
  assert.equal(readdirSync(folder).map((name) => readFileSync(file(name), 'utf8')).join().includes('secret'), false);
});

test('a folder that cannot be written does not crash the browser', () => {
  const library = new Library(path.join(file('file'), 'inside'));
  writeFileSync(file('file'), '');
  library.toggleBookmark(mark('https://a.pl/'));
  library.visit('https://a.pl/');
  library.flush();
  assert.equal(library.isBookmarked('https://a.pl/'), true);
});

const brought = (bookmarks: object[], history: object[] = []) => ({ bookmarks, history }) as Parameters<Library['add']>[0];

test('imported bookmarks and history join the existing ones without repeats', () => {
  const library = new Library(folder);
  library.toggleBookmark(mark('https://a.pl/', 'My name'));
  library.visit('https://today.pl/');
  const more = brought(
    [{ url: 'https://a.pl/', title: 'Other', folder: ['X'] }, { url: 'https://b.pl/', title: 'B', folder: ['Recipes', 'Cakes'] }, { url: 'https://b.pl/', title: 'Repeat', folder: [] }],
    [{ url: 'https://former.pl/', title: 'Former', visits: 4, last: 1000 }, { url: 'https://today.pl/', title: 'Today', visits: 9, last: 5 }],
  );
  assert.deepEqual(library.add(more), { bookmarks: 1, history: 1 });
  assert.deepEqual(library.add(more), { bookmarks: 0, history: 0 });
  library.flush();
  const again = new Library(folder);
  assert.deepEqual(again.bookmarks, [mark('https://a.pl/', 'My name'), { ...mark('https://b.pl/', 'B'), folder: ['Recipes', 'Cakes'] }]);
  assert.deepEqual(again.visited, ['https://former.pl/', 'https://today.pl/']);
  const saved = JSON.parse(readFileSync(file('history.json'), 'utf8'));
  assert.deepEqual([saved[1].visits, saved[1].title, saved[1].last > 5], [9, 'Today', true]);
});

test('imports cannot smuggle in other addresses, endless names or endless lists', () => {
  const library = new Library(folder);
  const bad = ['javascript:alert(1)', 'file:///C:/a', 'chrome://settings/', 'https://user:password@a.pl/', 7, null];
  assert.deepEqual(library.add(brought(bad.map((url) => ({ url, title: 'x', folder: [] })), bad.map((url) => ({ url, title: 'x', visits: 1, last: 1 })))), { bookmarks: 0, history: 0 });
  library.add(brought([{ url: 'https://a.pl/', title: 'x'.repeat(9000), folder: Array(50).fill('y'.repeat(9000)) }]));
  assert.ok(JSON.stringify(library.bookmarks).length < 3000);
  assert.deepEqual(library.add(brought(Array.from({ length: 12_000 }, (_, i) => ({ url: `https://z${i}.pl/`, title: '', folder: [] })), Array.from({ length: 6000 }, (_, i) => ({ url: `https://h${i}.pl/`, title: '', visits: 1, last: i })))), { bookmarks: 9_999, history: 5_000 });
  assert.equal(library.visited.at(-1), 'https://h5999.pl/');
  library.visit('https://new.pl/');
  assert.deepEqual([library.visited.length, library.visited[0]], [5000, 'https://h1001.pl/']);
});

test('tampered folders in the saved file are cleaned', () => {
  writeFileSync(file('bookmarks.json'), JSON.stringify([{ url: 'https://a.pl/', title: 'A', folder: 'x' }, { url: 'https://b.pl/', title: 'B', folder: [5, ' ', 'Good\u0000', null] }]));
  assert.deepEqual(new Library(folder).bookmarks, [mark('https://a.pl/', 'A'), { ...mark('https://b.pl/', 'B'), folder: ['Good'] }]);
});

const filed = (url: string, folder: string[] = []) => ({ url, title: url, folder });
const stocked = (...bookmarks: object[]) => {
  const library = new Library(folder);
  library.add(brought(bookmarks));
  return library;
};
const layout = (library: Library) => library.bookmarks.map(({ url, folder: place = [] }) => `${place.join('>')}|${url.slice(8, 9)}`);
const saved = () => layout(new Library(folder));

test('a bookmark can be renamed and moved into a new or existing folder', () => {
  const library = stocked(filed('https://a.pl/'), filed('https://b.pl/', ['X']), filed('https://c.pl/'));
  library.changeBookmark('https://a.pl/', ' New\u0000 name ', []);
  assert.deepEqual(library.bookmarks.map(({ title }) => title), ['New name', 'https://b.pl/', 'https://c.pl/']);
  library.changeBookmark('https://a.pl/', '', ['X']);
  library.changeBookmark('https://c.pl/', 'C', ['Y', 'Z']);
  library.changeBookmark('https://unknown.pl/', 'N', ['Y']);
  assert.deepEqual(saved(), ['X|b', 'X|a', 'Y>Z|c']);
  library.changeBookmark('https://b.pl/', 'B', []);
  assert.deepEqual(saved(), ['X|a', 'Y>Z|c', '|b']);
});

test('names and folders from the form are cleaned like imported ones', () => {
  const library = stocked(filed('https://a.pl/'));
  library.changeBookmark('https://a.pl/', 'x'.repeat(9000), [' ', 'Good\u0007', ...Array(50).fill('y'.repeat(9000))]);
  const [{ title, folder: place }] = library.bookmarks as unknown as [{ title: string; folder?: string[] }];
  assert.deepEqual([title.length, place!.length, place![0], place![1]!.length], [300, 9, 'Good', 100]);
});

test('bookmarks are placed before another one, at the end or in another folder without shuffling folders', () => {
  const library = stocked(filed('https://a.pl/', ['X']), filed('https://b.pl/', ['Y']), filed('https://c.pl/', ['X']), filed('https://d.pl/', ['Y']), filed('https://e.pl/'));
  library.placeBookmark('https://a.pl/', ['X'], '');
  assert.deepEqual(saved(), ['X|c', 'X|a', 'Y|b', 'Y|d', '|e']);
  library.placeBookmark('https://d.pl/', ['X'], 'https://a.pl/');
  assert.deepEqual(saved(), ['X|c', 'X|d', 'X|a', 'Y|b', '|e']);
  library.placeBookmark('https://b.pl/', [], 'https://e.pl/');
  assert.deepEqual(saved(), ['X|c', 'X|d', 'X|a', '|b', '|e']);
  for (const [url, before] of [['https://no.pl/', ''], ['https://c.pl/', 'https://c.pl/']] as const) library.placeBookmark(url, ['X'], before);
  assert.equal(library.bookmarks.length, 5);
  library.placeBookmark('https://c.pl/', ['X'], 'https://no.pl/');
  assert.deepEqual(saved(), ['X|d', 'X|a', 'X|c', '|b', '|e']);
});

test('folders are renamed with everything inside, merged, reordered and dissolved without losing bookmarks', () => {
  const library = stocked(filed('https://a.pl/', ['X']), filed('https://b.pl/', ['X', 'W']), filed('https://c.pl/', ['Y']), filed('https://d.pl/', ['XY']), filed('https://e.pl/'));
  library.renameFolder(['X'], ['Q', 'R']);
  assert.deepEqual(saved(), ['Q>R|a', 'Q>R>W|b', 'Y|c', 'XY|d', '|e']);
  library.placeFolder(['XY'], ['Q', 'R']);
  assert.deepEqual(saved(), ['XY|d', 'Q>R|a', 'Q>R>W|b', 'Y|c', '|e']);
  library.placeFolder(['XY'], []);
  assert.deepEqual(saved(), ['Q>R|a', 'Q>R>W|b', 'Y|c', '|e', 'XY|d']);
  library.placeFolder(['Not there'], ['Y']);
  library.placeFolder(['Y'], ['Y']);
  assert.equal(library.bookmarks.length, 5);
  library.renameFolder(['Y'], ['XY']);
  library.renameFolder(['Q', 'R'], []);
  library.renameFolder([], ['Everything']);
  assert.deepEqual(saved().toSorted(), ['W|b', 'XY|c', 'XY|d', '|a', '|e']);
});

test('a folder is removed with its bookmarks and subfolders, similar names stay', () => {
  const library = stocked(filed('https://a.pl/', ['X']), filed('https://b.pl/', ['X', 'W']), filed('https://c.pl/', ['XY']), filed('https://d.pl/', ['W', 'X']), filed('https://e.pl/'));
  assert.deepEqual([library.pagesIn(['X']).length, library.pagesIn(['Not there']).length, library.pagesIn([]).length], [2, 0, 0]);
  library.removeFolder(['Not there']);
  library.removeFolder([]);
  assert.equal(library.bookmarks.length, 5);
  library.removeFolder(['X']);
  assert.deepEqual(saved(), ['XY|c', 'W>X|d', '|e']);
});

test('ten thousand bookmarks are rearranged quickly', () => {
  const library = stocked(...Array.from({ length: 10_000 }, (_, i) => filed(`https://z${i}.pl/`, [`F${i % 50}`])));
  const started = performance.now();
  library.placeBookmark('https://z0.pl/', ['F49'], 'https://z49.pl/');
  library.renameFolder(['F1'], ['New']);
  assert.ok(performance.now() - started < 500);
  assert.equal(library.bookmarks.length, 10_000);
});

test('history is searched by title and address, newest first, in portions', () => {
  const library = new Library(folder);
  for (const [url, title] of [['https://a.pl/cat', 'Animal'], ['https://b.pl/', 'CAT in boots'], ['https://c.pl/.*', 'Dog']]) { library.visit(url!); library.name(url!, title!); }
  assert.deepEqual(urls(library.find('', 10).pages), ['https://c.pl/.*', 'https://b.pl/', 'https://a.pl/cat']);
  assert.deepEqual(urls(library.find(' cat ', 10).pages), ['https://b.pl/', 'https://a.pl/cat']);
  assert.deepEqual(urls(library.find('.*', 10).pages), ['https://c.pl/.*']);
  assert.deepEqual([library.find('nothing', 10), library.find('', 2).more, library.find('', 3).more], [{ pages: [], more: false, icons: {} }, true, false]);
  assert.ok(Math.abs(library.find('', 1).pages[0]!.last - Date.now()) < 5000);
});

test('one page can be forgotten for good, its bookmark stays', () => {
  const library = new Library(folder);
  library.toggleBookmark(mark('https://secret.pl/'));
  library.visit('https://plain.pl/');
  library.visit('https://secret.pl/');
  library.flush();
  library.forget('https://secret.pl/');
  library.forget('https://unknown.pl/');
  assert.equal(readFileSync(file('history.json'), 'utf8').includes('secret'), false);
  assert.deepEqual([urls(library.find('', 10).pages), library.isBookmarked('https://secret.pl/')], [['https://plain.pl/'], true]);
  library.visit('https://secret.pl/');
  assert.equal(library.find('secret', 10).pages.length, 1);
});

test('impossible dates in a tampered history never reach the interface', () => {
  writeFileSync(file('history.json'), '[{"url":"https://a.pl/","last":1e300},{"url":"https://b.pl/","last":-1e300},{"url":"https://c.pl/","last":"x"}]');
  assert.deepEqual(new Library(folder).find('', 10).pages.map(({ last }) => last), [0, 0, 0]);
});

test('the revision grows with every change of bookmarks and only then', () => {
  const library = new Library(folder);
  const changes: [string, () => void, boolean][] = [
    ['add', () => library.toggleBookmark(mark('https://a.pl/')), true],
    ['icon', () => library.setIcon('https://a.pl/', 'data:image/png;base64,AA'), true],
    ['same icon', () => library.setIcon('https://a.pl/', 'data:image/png;base64,AA'), false],
    ['visit', () => (library.visit('https://a.pl/'), library.flush()), false],
    ['change', () => library.changeBookmark('https://a.pl/', 'A', ['X']), true],
    ['rename', () => library.renameFolder(['X'], ['Y']), true],
    ['remove unknown', () => library.removeBookmark('https://b.pl/'), false],
    ['remove folder', () => library.removeFolder(['Y']), true],
    ['import', () => library.add({ bookmarks: [{ ...mark('https://c.pl/'), folder: [] }], history: [] }), true],
  ];
  for (const [name, change, grows] of changes) {
    const before = library.revision;
    change();
    assert.equal(library.revision > before, grows, name);
  }
});

test('only a real pin is saved with a tab', () => {
  const library = new Library(folder);
  const tabs = [{ url: 'https://a.pl/', title: 'A', pinned: true }, { url: 'https://b.pl/', title: 'B', pinned: false }, { url: 'https://c.pl/', title: 'C', pinned: 'yes' as unknown as boolean }];
  library.saveTabs({ tabs, active: 0 });
  library.flush();
  assert.deepEqual(new Library(folder).savedTabs, { tabs: [{ url: 'https://a.pl/', title: 'A', pinned: true }, { url: 'https://b.pl/', title: 'B' }, { url: 'https://c.pl/', title: 'C' }], active: 0 });
});

test('a tab keeps the pages before and after it, within limits and only from the web', () => {
  const library = new Library(folder);
  const pages = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => ({ url: `https://a.pl/${from + index}`, title: `${from + index}` }));
  library.saveTabs({ tabs: [{ url: 'https://a.pl/', title: 'A', back: pages(0, 30), ahead: pages(50, 90) }, { url: 'https://b.pl/', title: 'B', back: [], ahead: [] }], active: 0 });
  library.flush();
  const [first, second] = new Library(folder).savedTabs.tabs;
  assert.deepEqual(first, { url: 'https://a.pl/', title: 'A', back: pages(10, 30), ahead: pages(50, 70) });
  assert.deepEqual(second, { url: 'https://b.pl/', title: 'B' });
  writeFileSync(file('session.json'), JSON.stringify({ tabs: [{ url: 'https://a.pl/', title: 'A', back: [{ url: 'file:///C:/a' }, { url: 'https://ok.pl/', title: 5, pageState: 'confidential' }, null], ahead: { 0: 'x' } }], active: 0 }));
  assert.deepEqual(new Library(folder).savedTabs.tabs, [{ url: 'https://a.pl/', title: 'A', back: [{ url: 'https://ok.pl/', title: '' }] }]);
});

test('splits of up to four pages are saved, but only between pages that can be saved', () => {
  const library = new Library(folder);
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((name) => ({ url: `https://${name}.pl/`, title: name }));
  const saved = (tabs: object[]) => {
    library.saveTabs({ tabs: tabs as SavedTabs['tabs'], active: 0 });
    return library.savedTabs.tabs.map(({ split }) => split);
  };
  assert.deepEqual(saved([{ ...a, split: 30 }, b!, c!]), [30, undefined, undefined]);
  assert.deepEqual(saved([{ ...a, split: 30 }, { ...b, split: 30 }, { ...c, split: 30 }]), [30, 30, undefined]);
  assert.deepEqual(saved([{ ...a, split: 30 }, b!, { ...c, split: 40 }, d!]), [30, undefined, 40, undefined]);
  assert.deepEqual(saved([a, b, c, d, e].map((tab) => ({ ...tab, split: 50 }))), [50, 50, 50, undefined, undefined]);
  library.saveTabs({ tabs: [{ ...a, split: 30, level: 70 }, { ...b, split: 30, level: 70 }, { ...c, level: 70 }] as SavedTabs['tabs'], active: 0 });
  assert.deepEqual(library.savedTabs.tabs.map(({ level }) => level), [70, undefined, undefined]);
  library.saveTabs({ tabs: [{ ...a, split: 30, level: 95 }, b!] as SavedTabs['tabs'], active: 0 });
  assert.deepEqual(library.savedTabs.tabs[0], { ...a, split: 30 });
  assert.deepEqual(saved([{ ...a, split: 30 }, { url: '', title: '' }, b!]), [undefined, undefined]);
  assert.deepEqual(saved([{ ...a, split: 30, pinned: true }, b!]), [undefined, undefined]);
  assert.deepEqual(saved([{ ...a, split: 30, pinned: true }, { ...b, pinned: true }]), [30, undefined]);
  for (const split of [0, 19, 81, NaN, '50', null, true, {}]) assert.deepEqual(saved([{ ...a, split }, b!]), [undefined, undefined], String(split));
});

const icon = (length = 40) => `data:image/png;base64,${'A'.repeat(length)}`;

test('history shows the icon of each site, also after a restart', () => {
  const library = new Library(folder);
  for (const url of ['https://yt.pl/film', 'https://yt.pl/other', 'https://without.pl/']) library.visit(url);
  library.setIcon('https://yt.pl/film', icon());
  library.setIcon('https://unvisited.pl/', icon());
  library.setIcon('https://without.pl/', '');
  library.flush();
  assert.deepEqual(library.find('', 10).icons, { 'yt.pl': icon() });
  assert.deepEqual(new Library(folder).find('', 10).icons, { 'yt.pl': icon() });
  assert.deepEqual(library.find('without', 10).icons, {});
  assert.equal(readFileSync(file('icons.json'), 'utf8').includes('unvisited'), false);
});

test('an icon goes away with the last page of its site and with the whole history', () => {
  const library = new Library(folder);
  for (const url of ['https://yt.pl/a', 'https://yt.pl/b', 'https://other.pl/']) library.visit(url);
  library.setIcon('https://yt.pl/a', icon());
  library.setIcon('https://other.pl/', icon(20));
  library.flush();
  library.forget('https://yt.pl/a');
  assert.ok(readFileSync(file('icons.json'), 'utf8').includes('yt.pl'));
  library.forget('https://yt.pl/b');
  assert.equal(readFileSync(file('icons.json'), 'utf8').includes('yt.pl'), false);
  library.clearHistory();
  assert.equal(readFileSync(file('icons.json'), 'utf8'), '{}');
});

test('stored icons stay small, and a tampered file gives only pictures', () => {
  const library = new Library(folder);
  for (let i = 0; i < 130; i++) {
    library.visit(`https://s${i}.pl/`);
    library.setIcon(`https://s${i}.pl/`, icon(39_000));
  }
  library.setIcon('https://s0.pl/', icon(200_000));
  library.flush();
  assert.ok(readFileSync(file('icons.json')).length < 4_100_000);
  const { icons } = library.find('', 200);
  assert.deepEqual(['s0.pl' in icons, 's129.pl' in icons], [false, true]);
  writeFileSync(file('history.json'), '[{"url":"https://a.pl/"},{"url":"https://b.pl/"},{"url":"https://c.pl/"}]');
  writeFileSync(file('icons.json'), JSON.stringify({ 'a.pl': 'https://spy.test/x.png', 'b.pl': 5, 'c.pl': icon(), '__proto__': icon() }));
  assert.deepEqual(new Library(folder).find('', 10).icons, { 'c.pl': icon() });
  for (const junk of ['[]', 'null', '"x"', '{', '7']) {
    writeFileSync(file('icons.json'), junk);
    assert.deepEqual(new Library(folder).find('', 10).icons, {});
  }
});

test('groups of tabs are saved, also of pinned tabs, and junk is dropped', () => {
  const library = new Library(folder);
  const group = { id: 1, name: 'Work', color: 'sky' as const, collapsed: true };
  const tab = (name: string, more: object = {}) => ({ url: `https://${name}.pl/`, title: name, ...more });
  library.saveTabs({ tabs: [tab('a', { pinned: true, group }), tab('b', { group }), tab('c', { group }), tab('d')], active: 1 });
  library.flush();
  assert.deepEqual(new Library(folder).savedTabs.tabs, [tab('a', { pinned: true, group }), tab('b', { group }), tab('c', { group }), tab('d')]);
  const bad = [5, null, 'x', { ...group, id: 'a' }, { ...group, color: 'black' }, { ...group, name: 7 }];
  writeFileSync(file('session.json'), JSON.stringify({ tabs: bad.map((each) => tab('b', { group: each })), active: 0 }));
  assert.ok(new Library(folder).savedTabs.tabs.every((each) => !('group' in each)));
  writeFileSync(file('session.json'), JSON.stringify({ tabs: [tab('b', { group: { ...group, name: 'x'.repeat(41), collapsed: 'yes' } })], active: 0 }));
  assert.deepEqual(new Library(folder).savedTabs.tabs[0]!.group, { ...group, name: '', collapsed: false });
});

test('a pair torn between two groups is not joined again', () => {
  const group = { id: 1, name: '', color: 'sky', collapsed: false };
  writeFileSync(file('session.json'), JSON.stringify({ tabs: [{ url: 'https://a.pl/', split: 50, group }, { url: 'https://b.pl/' }], active: 0 }));
  assert.equal('split' in new Library(folder).savedTabs.tabs[0]!, false);
});

test('spaces are saved with their tabs, and the open one keeps the usual place', () => {
  const library = new Library(folder);
  const tab = (name: string, more: object = {}) => ({ url: `https://${name}.pl/`, title: name, ...more });
  const open = { tabs: [tab('a')], active: 0, spaces: [{ name: '', color: 'rose' as const }, { name: 'School', color: 'sky' as const, tabs: [tab('b', { split: 40 }), tab('c')], active: 1 }] };
  library.saveTabs(open);
  library.flush();
  assert.deepEqual(new Library(folder).savedTabs, open);
  library.saveTabs({ tabs: [tab('a')], active: 0 });
  assert.equal('spaces' in library.savedTabs, false);
});

test('a tampered list of spaces keeps what can be read and always has one open space', () => {
  const read = (spaces: unknown) => {
    writeFileSync(file('session.json'), JSON.stringify({ tabs: [{ url: 'https://a.pl/' }], active: 0, spaces }));
    return new Library(folder).savedTabs.spaces;
  };
  for (const junk of [5, 'x', null, {}, []]) assert.equal(read(junk), undefined, JSON.stringify(junk));
  assert.deepEqual(read([null, 7, 'x']), undefined);
  assert.deepEqual(read([{ name: 'A', color: 'black', tabs: [{ url: 'file:///C:/x' }, { url: 'https://b.pl/' }], active: 1 }]), [{ name: '', color: 'rose' }, { name: 'A', color: 'rose', tabs: [{ url: 'https://b.pl/', title: '' }], active: 0 }]);
  assert.deepEqual(read([{ name: 'A', color: 'sky' }, { name: 'x'.repeat(41), color: 'sky' }]), [{ name: 'A', color: 'sky' }, { name: '', color: 'sky', tabs: [], active: -1 }]);
  assert.deepEqual(read([{ name: 'A', color: 'sky' }]), [{ name: 'A', color: 'sky' }]);
});

test('tabs remember when they were last seen, but never a time from the future', () => {
  const now = Date.now();
  const tab = (url: string, seen: unknown) => ({ url, title: '', seen }) as unknown as SavedTabs['tabs'][number];
  new Library(folder).saveTabs({ tabs: [], active: -1 });
  writeFileSync(file('session.json'), JSON.stringify({ tabs: [tab('https://a.pl/', 1000), tab('https://b.pl/', now * 2), tab('https://c.pl/', 'yesterday'), tab('https://d.pl/', -5), tab('https://e.pl/', undefined)], active: 0 }));
  const [a, b, c, d, e] = new Library(folder).savedTabs.tabs;
  assert.equal(a!.seen, 1000);
  assert.ok(b!.seen! >= now && b!.seen! <= Date.now());
  for (const tab of [c, d, e]) assert.equal('seen' in tab!, false);
});

test('sites of bookmarks without an icon are named once, only encrypted ones and never with a path', () => {
  const library = new Library(folder);
  for (const url of ['https://a.pl/secret?token=1', 'https://a.pl/other', 'http://plain.pl/', 'https://b.pl:8443/x']) library.toggleBookmark(mark(url));
  library.toggleBookmark({ ...mark('https://c.pl/'), favicon: 'data:image/png;base64,cc' });
  assert.deepEqual(library.iconless, ['https://a.pl', 'https://b.pl:8443']);
});

test('a found icon goes to every bookmark of its site that has none', () => {
  const library = new Library(folder);
  for (const url of ['https://a.pl/1', 'https://a.pl/2', 'https://b.pl/']) library.toggleBookmark(mark(url));
  library.setIcon('https://a.pl/2', 'data:image/png;base64,own');
  const before = library.revision;
  const given = library.giveIcons(new Map([['https://a.pl', 'data:image/png;base64,aa'], ['https://b.pl', ''], ['https://unknown.pl', 'data:image/png;base64,uu']]));
  assert.deepEqual([...given], ['https://a.pl']);
  assert.equal(library.revision, before + 1);
  assert.deepEqual(new Library(folder).bookmarks.map(({ favicon }) => favicon), ['data:image/png;base64,aa', 'data:image/png;base64,own', '']);
  assert.equal(library.giveIcons(new Map()).size, 0);
  assert.equal(library.revision, before + 1);
});

test('found icons that are too big, not pictures or too many in total are refused', () => {
  const library = new Library(folder);
  const many = Array.from({ length: 120 }, (_, index) => `https://s${index}.pl`);
  for (const origin of many) library.toggleBookmark(mark(`${origin}/`));
  assert.equal(library.giveIcons(new Map([[many[0]!, `data:image/png;base64,${'a'.repeat(40_000)}`], [many[1]!, 'javascript:alert(1)'], [many[2]!, 'data:text/html,x']])).size, 0);
  const big = `data:image/png;base64,${'a'.repeat(39_000)}`;
  assert.equal(library.giveIcons(new Map(many.map((origin) => [origin, big]))).size, 102);
});

test('imported bookmarks take the icon of a site that is already in the history', () => {
  const library = new Library(folder);
  library.visit('https://a.pl/');
  library.setIcon('https://a.pl/', 'data:image/png;base64,aa');
  library.add({ bookmarks: [{ url: 'https://a.pl/deep', title: 'Deep', folder: [] }, { url: 'https://b.pl/', title: 'B', folder: [] }], history: [] });
  assert.deepEqual(library.bookmarks.map(({ favicon }) => favicon), ['data:image/png;base64,aa', '']);
});
