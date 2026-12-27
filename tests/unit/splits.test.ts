import assert from 'node:assert/strict';
import test from 'node:test';
import { Splits } from '../../src/main/splits.ts';
import { cellsOf, framesOf, mostPanes, placeOf } from '../../src/shared/panes.ts';

const split = (names: string, place = mostPanes) => {
  const splits = new Splits<string>();
  for (const name of names.slice(1)) splits.join(names[0]!, name, place);
  return splits;
};

test('pages join one by one up to four, each at the wanted place', () => {
  const splits = new Splits<string>();
  assert.deepEqual([splits.membersOf('a'), splits.sharesOf('a')], [[], undefined]);
  assert.equal(splits.join('a', 'b', 1), true);
  assert.equal(splits.join('b', 'c', 0), true);
  assert.equal(splits.join('a', 'd', 1), true);
  assert.deepEqual(splits.membersOf('b'), ['c', 'd', 'a', 'b']);
  assert.equal(splits.join('a', 'e', 0), false);
  assert.deepEqual([splits.membersOf('a'), splits.membersOf('e')], [['c', 'd', 'a', 'b'], []]);
  assert.equal(splits.join('a', 'b', 0), true);
  assert.deepEqual(splits.membersOf('a'), ['b', 'c', 'd', 'a']);
});

test('joining elsewhere frees a page, and nobody stays in a split alone', () => {
  const splits = split('abc');
  splits.join('x', 'b', 0);
  assert.deepEqual([splits.membersOf('a'), splits.membersOf('x')], [['a', 'c'], ['b', 'x']]);
  splits.join('x', 'a', 9);
  assert.deepEqual([splits.membersOf('c'), splits.membersOf('x')], [[], ['b', 'x', 'a']]);
  splits.leave('b');
  splits.leave('x');
  assert.deepEqual([splits.membersOf('x'), splits.membersOf('a')], [[], []]);
  splits.leave('nobody');
  assert.equal(splits.join('a', 'a', 0), false);
  assert.deepEqual(splits.membersOf('a'), []);
  const whole = split('abcd');
  whole.part('c');
  assert.deepEqual([...'abcd'].map((name) => whole.membersOf(name).length), [0, 0, 0, 0]);
});

test('a full split does not lose a page that cannot get in', () => {
  const splits = split('abcd');
  splits.join('x', 'y', 1);
  assert.equal(splits.join('a', 'y', 0), false);
  assert.deepEqual(splits.membersOf('x'), ['x', 'y']);
});

test('sizes stay within limits and survive a change of places', () => {
  const splits = new Splits<string>();
  splits.join('a', 'b', 1, { share: 500, level: -3 });
  assert.deepEqual(splits.sharesOf('b'), { share: 80, level: 20 });
  splits.resize('b', { share: 33.3, level: 60 });
  splits.join('a', 'b', 0);
  assert.deepEqual([splits.membersOf('a'), splits.sharesOf('a')], [['b', 'a'], { share: 33.3, level: 60 }]);
  splits.join('a', 'c', 2);
  assert.deepEqual(splits.sharesOf('c'), { share: 33.3, level: 60 });
  splits.resize('x', { share: 40, level: 40 });
});

test('members stay next to each other wherever tabs go', () => {
  const cases: [string, string, string | undefined, string][] = [
    ['ab', 'axb', undefined, 'abx'],
    ['ab', 'axb', 'x', 'abx'],
    ['ab', 'bxya', 'a', 'xyab'],
    ['ab', 'bxya', 'b', 'abxy'],
    ['ab', 'xyab', 'x', 'xyab'],
    ['ab', 'axyb', 'b', 'xyab'],
    ['ab', 'xa', 'a', 'xa'],
    ['ab', '', undefined, ''],
    ['ab', 'ba', 'a', 'ba'],
    ['abc', 'abxc', 'x', 'abcx'],
    ['abc', 'bcxa', 'a', 'xabc'],
    ['abc', 'cab', 'c', 'cab'],
    ['abcd', 'axbcyd', 'd', 'xyabcd'],
    ['abcd', 'xbacdy', 'b', 'xbacdy'],
  ];
  for (const [members, tabs, moved, expected] of cases) assert.equal(split(members).arrange([...tabs], moved).join(''), expected, `${members} ${tabs} ${moved}`);

  const splits = split('ab');
  assert.equal(splits.arrange([...'bxa'], 'x').join(''), 'xab');
  assert.equal(splits.arrange([...'ba'], 'a').join(''), 'ba');
  assert.deepEqual(splits.membersOf('a'), ['b', 'a']);
  splits.join('c', 'd', 1);
  assert.equal(splits.arrange([...'acbd']).join(''), 'cdba');
});

test('frames fill the whole area without overlapping, and a new page moves nobody', () => {
  const area = { x: 10, y: 50, width: 1001, height: 701 };
  for (let count = 1; count <= mostPanes; count++) {
    const frames = framesOf(count, { share: 37.5, level: 61 }, area, 10);
    assert.equal(frames.length, count);
    for (const { x, y, width, height } of frames) {
      assert.ok(width > 0 && height > 0 && x >= area.x && y >= area.y && x + width <= area.x + area.width && y + height <= area.y + area.height);
      assert.ok([x, y, width, height].every(Number.isInteger));
    }
    frames.forEach((one, index) => frames.slice(index + 1).forEach((other) => {
      const isApart = one.x + one.width + 10 <= other.x || other.x + other.width + 10 <= one.x || one.y + one.height + 10 <= other.y || other.y + other.height + 10 <= one.y;
      assert.ok(isApart, `${count}`);
    }));
    const last = frames.find(({ x, y, width, height }) => x + width === area.x + area.width && y + height === area.y + area.height);
    assert.ok(last);
    if (count > 1) cellsOf(count - 1).forEach((cell, index) => {
      const now = cellsOf(count)[index]!;
      assert.ok((cell.column === 'whole' || cell.column === now.column) && (cell.row === 'whole' || cell.row === now.row));
    });
  }
  assert.deepEqual(framesOf(1, { share: 50, level: 50 }, area, 10), [area]);
});

test('every point leads to the place a page would take', () => {
  assert.deepEqual([placeOf(2, 'left', 'bottom'), placeOf(2, 'right', 'top')], [0, 1]);
  assert.deepEqual([placeOf(3, 'left', 'top'), placeOf(3, 'left', 'bottom'), placeOf(3, 'right', 'top'), placeOf(3, 'right', 'bottom')], [0, 0, 1, 2]);
  assert.deepEqual([placeOf(4, 'left', 'top'), placeOf(4, 'right', 'top'), placeOf(4, 'right', 'bottom'), placeOf(4, 'left', 'bottom')], [0, 1, 2, 3]);
  assert.equal(placeOf(5, 'left', 'top'), -1);
});
