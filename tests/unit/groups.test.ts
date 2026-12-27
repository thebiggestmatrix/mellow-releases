import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enter, groupPlaces, moveGroup, newGroup, rejoin, settle } from '../../src/main/groups.ts';
import type { TabGroup } from '../../src/shared/commands.ts';

type Item = { name: string; group: TabGroup | null; pinned: boolean };
const work = newGroup([]);
const home = newGroup(['rose']);
const line = (text: string): Item[] => text.split(' ').map((name) => ({ name, pinned: false, group: name.startsWith('p') ? work : name.startsWith('d') ? home : null }));
const show = (items: Item[]) => items.map(({ name, group }) => name + (group === work ? '/P' : group === home ? '/D' : group ? '/?' : '')).join(' ');
const pick = (items: Item[], ...names: string[]) => names.map((name) => items.find((item) => item.name === name)!);

test('a new group takes a free color, and repeats colors only when all are used', () => {
  assert.deepEqual([work.color, home.color], ['rose', 'peach']);
  assert.notEqual(work.id, home.id);
  assert.equal(newGroup(['rose', 'peach', 'honey', 'sage', 'sky', 'lilac']).color, 'rose');
  assert.deepEqual([work.name, work.collapsed], ['', false]);
});

for (const [name, start, unit, group, expected] of [
  ['joins the end of a group', 'a p1 p2 b', ['a'], work, 'p1/P p2/P a/P b'],
  ['joins a group on its left', 'p1 p2 a b', ['b'], work, 'p1/P p2/P b/P a'],
  ['leaves to the place after its group', 'p1 p2 p3 a', ['p1'], null, 'p2/P p3/P p1 a'],
  ['moves between groups', 'p1 p2 d1 a', ['p1'], home, 'p2/P d1/D p1/D a'],
  ['a pair moves together', 'a b p1 c', ['a', 'b'], work, 'p1/P a/P b/P c'],
  ['a tab alone in its group leaves in place', 'a p1 b', ['p1'], null, 'a p1 b'],
] as const) {
  test(name, () => {
    const items = line(start);
    assert.equal(show(enter(items, pick(items, ...unit), group)), expected);
  });
}

test('a new group made in the middle of another does not cut it in two', () => {
  const items = line('p1 p2 p3 a');
  assert.equal(show(enter(items, pick(items, 'p2'), newGroup([]))), 'p1/P p3/P p2/? a');
});

for (const [name, order, unit, wanted, expected] of [
  ['a tab dropped inside a group joins it', 'p1 a p2', ['a'], undefined, 'p1/P a/P p2/P'],
  ['a tab dropped next to a group stays out', 'p1 p2 a', ['a'], undefined, 'p1/P p2/P a'],
  ['a tab dropped at the edge joins when asked to', 'a p1 p2', ['a'], work, 'a/P p1/P p2/P'],
  ['a tab does not join a group it does not touch', 'a b p1', ['a'], work, 'a b p1/P'],
  ['a tab taken away leaves its group', 'p1 a p2 b', ['p2'], undefined, 'p1/P a p2 b'],
  ['a tab at the edge keeps its group', 'a p1 p2', ['p2'], undefined, 'a p1/P p2/P'],
  ['a tab at the edge leaves when asked to', 'a p1 p2', ['p2'], null, 'a p1/P p2'],
  ['the only tab of a group keeps it', 'a p1 b', ['p1'], undefined, 'a p1/P b'],
  ['a pair joins together', 'd1 a b d2', ['a', 'b'], undefined, 'd1/D a/D b/D d2/D'],
  ['nothing can part a group from inside', 'p1 a p2', ['a'], null, 'p1/P a/P p2/P'],
] as const) {
  test(name, () => {
    const items = line(order);
    settle(items, pick(items, ...unit), wanted);
    assert.equal(show(items), expected);
  });
}

const pinnedLine = (text: string): Item[] => text.split(' ').map((name) => ({ name, pinned: name.startsWith('!'), group: name.includes('p') ? work : name.includes('d') ? home : null }));

for (const [name, order, unit, wanted, expected] of [
  ['a pinned tab dropped inside a folder joins it', '!p1 !a !p2 b', ['!a'], undefined, '!p1/P !a/P !p2/P b'],
  ['a pinned tab at the edge of a folder joins when asked to', '!p1 !a b', ['!a'], work, '!p1/P !a/P b'],
  ['an ordinary tab does not join a folder of pinned tabs', '!p1 a b', ['a'], work, '!p1/P a b'],
  ['a pinned tab does not join an ordinary group', '!a p1 p2', ['!a'], work, '!a p1/P p2/P'],
  ['a tab unpinned next to its folder leaves it', '!p1 p2 a', ['p2'], undefined, '!p1/P p2 a'],
] as const) {
  test(name, () => {
    const items = pinnedLine(order);
    settle(items, pick(items, ...unit), wanted);
    assert.equal(show(items), expected);
  });
}

for (const [name, start, to, expected] of [
  ['a folder moves only among pinned tabs', '!a !p1 !p2 b c', 9, '!a !p1/P !p2/P b c'],
  ['a folder moves to the front', '!a !p1 !p2 b', 0, '!p1/P !p2/P !a b'],
  ['a folder does not cut another folder', '!d1 !d2 !p1 b', 1, '!p1/P !d1/D !d2/D b'],
  ['a folder alone among pinned tabs stays first', '!p1 b c', 2, '!p1/P b c'],
] as const) {
  test(name, () => assert.equal(show(moveGroup(pinnedLine(start), work, to, () => false)), expected));
}

test('any series of moves keeps every group in one piece', () => {
  let seed = 7;
  const random = (most: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % most;
  let items = line('p1 p2 p3 a b d1 d2 c');
  for (let step = 0; step < 3000; step++) {
    const item = items[random(items.length)]!;
    if (random(3) === 0) items = enter(items, [item], [null, work, home][random(3)]!);
    else {
      const others = items.filter((other) => other !== item);
      items = others.toSpliced(random(items.length), 0, item);
      settle(items, [item], [undefined, null, work, home][random(4)]);
    }
    const runs = items.map(({ group }) => group).filter((group, index, all) => group && group !== all[index - 1]);
    assert.equal(new Set(runs).size, runs.length, `step ${step}: ${show(items)}`);
  }
});

test('saved groups come back as shared groups, and a torn one becomes two', () => {
  const saved = { id: 4, name: 'Work', color: 'sky' as const, collapsed: true };
  const [one, two, none, three] = rejoin([{ group: saved }, { group: { ...saved } }, {}, { group: { ...saved } }]);
  assert.equal(one, two);
  assert.equal(none, null);
  assert.notEqual(one, three);
  assert.notEqual(one!.id, three!.id);
  assert.deepEqual({ ...one, id: 4 }, saved);
});

test('a saved group never spans pinned and ordinary tabs', () => {
  const group = { id: 4, name: 'Work', color: 'sky' as const, collapsed: false };
  const [one, two, three] = rejoin([{ group, pinned: true }, { group, pinned: true }, { group }]);
  assert.equal(one, two);
  assert.notEqual(two, three);
});

for (const [name, start, to, expected] of [
  ['a group moves to the end', 'p1 p2 a b', 2, 'a b p1/P p2/P'],
  ['a group moves to the front', 'a b p1 p2', 0, 'p1/P p2/P a b'],
  ['a group never lands inside another group', 'p1 a d1 d2 d3', 2, 'a p1/P d1/D d2/D d3/D'],
  ['a group stays after pinned tabs', '!x !y a p1', 0, '!x !y p1/P a'],
  ['a group does not split a pair', 'a <b >c p1', 2, 'a p1/P <b >c'],
  ['a place past the end is the end', 'p1 a', 99, 'a p1/P'],
  ['the only group stays', 'p1 p2', 5, 'p1/P p2/P'],
] as const) {
  test(name, () => {
    const items = line(start).map((item) => ({ ...item, pinned: item.name.startsWith('!') }));
    assert.equal(show(moveGroup(items, work, to, (left, right) => left.name.startsWith('<') && right.name.startsWith('>'))), expected);
  });
}

test('free places for a group are listed in order', () => {
  const items = line('!x a d1 d2 p1 b').map((item) => ({ ...item, pinned: item.name.startsWith('!') }));
  assert.deepEqual(groupPlaces(items, work, () => false), [1, 2, 4, 5]);
});
