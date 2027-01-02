import assert from 'node:assert/strict';
import { test } from 'node:test';
import { begin, emptyState, listed, type Local, merge, note, type Page, readState, type SyncState, writeState } from '../../src/main/sync-state.ts';

const now = Date.parse('2027-01-02T12:00:00Z');
const page = (name: string, title = name, folder?: string[]): Page => ({ url: `https://${name}.pl/`, title, ...(folder && { folder }) });
const local = (pages: Page[], settings: Local['settings'] = null): Local => ({ pages, settings });
const names = (state: SyncState) => listed(state).map(({ url }) => new URL(url).host.replace('.pl', ''));
const start = (pages: Page[], settings: Local['settings'] = null) => begin(local(pages, settings), emptyState(), now);
const reread = (state: SyncState) => readState(JSON.parse(writeState(state)), now + 1e6);

test('two computers that start with their own bookmarks end up with all of them', () => {
  const one = start([page('a'), page('b')]);
  const other = begin(local([page('b', 'Other title'), page('c')]), one, now);
  assert.deepEqual(listed(merge(one, other)), [page('a'), page('b'), page('c')], 'what is in the folder comes first and keeps its names');
  assert.deepEqual(listed(merge(one, other)), listed(merge(other, one)));
});

test('additions, changes, moves and removals travel, and an unchanged computer adds nothing', () => {
  const first = start([page('a'), page('b'), page('c')]);
  const second = note(first, local([page('c'), page('a', 'New name', ['Work', 'Now']), page('d')]), now);
  const merged = merge(first, second);
  assert.deepEqual(listed(merged), [page('c'), page('a', 'New name', ['Work', 'Now']), page('d')]);
  assert.equal(writeState(note(merged, local(listed(merged)), now + 5)), writeState(merged));
});

test('the later change wins, also when the clock of one computer is late', () => {
  const both = start([page('a')]);
  const ahead = note(both, local([page('a', 'From the future')]), now + 3600_000);
  const late = note(merge(both, ahead), local([page('a', 'Written later')]), now - 3600_000);
  assert.deepEqual(listed(merge(ahead, late)), [page('a', 'Written later')]);
});

test('a bookmark removed on one computer and changed later on another comes back', () => {
  const both = start([page('a'), page('b')]);
  const removed = note(both, local([page('b')]), now);
  const changed = note(both, local([page('a', 'Still needed'), page('b')]), now + 10);
  assert.ok(names(merge(removed, changed)).includes('a'));
  const removedLater = note(both, local([page('b')]), now + 20);
  assert.deepEqual(names(merge(removedLater, changed)), ['b']);
});

test('a computer that joins takes settings of the folder also when nobody changed them since the start', () => {
  for (const [here, there] of [['a', 'z'], ['z', 'a']]) {
    const folder = start([page('a', there), page('b')], { theme: there });
    const joined = merge(begin(local([page('b'), page('a', here)], { theme: here }), folder, now), folder);
    assert.deepEqual(listed(joined), [page('a', there), page('b')]);
    assert.equal(joined.settings.get('theme')!.value, there);
  }
});

test('a computer that joins keeps its bookmark even if the folder remembers its removal', () => {
  const folder = note(start([page('a'), page('b')]), local([page('b')]), now);
  const joined = merge(begin(local([page('a')]), folder, now + 1), folder);
  assert.deepEqual(names(joined).sort(), ['a', 'b']);
});

test('settings of the folder win when joining, later changes win afterwards, and unknown ones do not override', () => {
  const folder = note(start([], { theme: 'system', bar: 'never' }), local([], { theme: 'dark', bar: 'never' }), now);
  const joined = merge(begin(local([], { theme: 'light', bar: 'always', fresh: 1 }), folder, now), folder);
  assert.equal(joined.settings.get('theme')!.value, 'dark');
  const changed = note(joined, local([], { theme: 'light', bar: 'always', fresh: 1 }), now + 1);
  assert.equal(merge(folder, changed).settings.get('theme')!.value, 'light');
  assert.equal(note(folder, local([], { fresh: 1 }), now).settings.get('fresh')!.at, 0);
  assert.equal(note(folder, local([], null), now).settings.size, 0);
});

test('any order of changes and exchanges between three computers ends the same everywhere', () => {
  let seed = 7;
  const random = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
  for (let round = 0; round < 60; round++) {
    const pages = [0, 1, 2].map((each) => Array.from({ length: 4 }, (_, index) => page(`s${each}x${index}`)));
    const states = pages.map((own) => start(own));
    const files: SyncState[] = [];
    let time = now;
    const exchange = (each: number) => {
      states[each] = files.reduce(merge, note(states[each]!, local(pages[each]!), time + [0, -9_000, 5_000][each]!));
      pages[each] = listed(states[each]!);
      files[each] = reread(states[each]!);
    };
    for (const each of [0, 1, 2]) files[each] = reread(states[each]!);
    for (let step = 0; step < 40; step++) {
      const each = random(3);
      const own = pages[each]!;
      const at = random(Math.max(own.length, 1));
      time += random(3_000);
      switch (random(5)) {
        case 0: own.push(page(`n${round}x${step}`)); break;
        case 1: own.splice(at, 1); break;
        case 2: if (own[at]) own[at] = { ...own[at], title: `t${step}` }; break;
        case 3: own.push(...own.splice(at, 1)); break;
        default: exchange(each);
      }
    }
    for (const each of [0, 1, 2, 0, 1, 2, 0, 1, 2]) exchange(each);
    assert.deepEqual(pages[1], pages[0]);
    assert.deepEqual(pages[2], pages[0]);
    const settled = files.map(writeState);
    for (const each of [0, 1, 2]) exchange(each);
    assert.deepEqual(files.map(writeState), settled, 'a settled folder is not written again');
  }
});

for (const junk of [undefined, null, 5, 'x', [], {}, { marks: 5, order: 5, settings: 5 }, { marks: [[1, {}], ['https://a.pl/'], ['https://a.pl/', null], null], order: { at: 'now', urls: {} }, settings: [[{}, 1]] }]) {
  test(`junk from the folder gives an empty state: ${JSON.stringify(junk)}`, () => assert.deepEqual(readState(junk, now), emptyState()));
}

test('a tampered state cannot bring in other addresses, endless names or times that block later changes', () => {
  const marks = [
    ['javascript:alert(1)', { at: 1, page: { title: 'x' } }],
    ['file:///C:/secret', { at: 1, page: { title: 'x' } }],
    ['https://user:pass@a.pl/', { at: 1, page: { title: 'x' } }],
    ['https://late.pl/', { at: now + 400 * 24 * 3600_000, page: { title: 'x' } }],
    ['https://broken.pl/', { at: 1.5, page: { title: 'x' } }],
    ['https://a.pl/', { at: 2, page: { url: 'https://evil.pl/', title: 'y'.repeat(5_000), folder: ['a\u0000b', 5, '', ...Array(50).fill('deep')] } }],
  ];
  const [only, ...rest] = listed(readState({ marks, order: { at: 1, urls: ['https://a.pl/', 'https://unknown.pl/', 3] } }, now));
  assert.equal(rest.length, 0);
  assert.equal(only!.url, 'https://a.pl/');
  assert.equal(only!.title.length, 300);
  assert.deepEqual(only!.folder!.slice(0, 2), ['ab', 'deep']);
  assert.ok(only!.folder!.length <= 10);
  assert.deepEqual(Object.getPrototypeOf(readState({ settings: [['__proto__', { at: 1, value: { polluted: true } }]] }, now).settings), Map.prototype);
  assert.equal(({} as { polluted?: boolean }).polluted, undefined);
});

test('ten thousand bookmarks are compared and merged quickly, and old removals are forgotten', () => {
  const pages = Array.from({ length: 10_000 }, (_, index) => page(`p${index}`));
  const state = start(pages);
  const before = performance.now();
  const changed = note(state, local(pages.slice(0, 5_000)), now);
  assert.equal(listed(merge(state, changed)).length, 5_000);
  assert.ok(performance.now() - before < 1_000);
  const many: SyncState = { ...emptyState(), marks: new Map(Array.from({ length: 15_000 }, (_, index) => [`https://r${index}.pl/`, { at: index }])) };
  const kept = readState(JSON.parse(writeState(many)), now);
  assert.equal(kept.marks.size, 10_000);
  assert.ok(kept.marks.has('https://r14999.pl/'));
});
