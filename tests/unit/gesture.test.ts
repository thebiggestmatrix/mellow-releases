import assert from 'node:assert/strict';
import { test } from 'node:test';
import { directionOf } from '../../src/main/gesture.ts';

test('only a clear sideways drag is a gesture', () => {
  assert.equal(directionOf(-60, 0), 'back');
  assert.equal(directionOf(-300, 100), 'back');
  assert.equal(directionOf(60, -20), 'forward');
  for (const [x, y] of [[0, 0], [59, 0], [-59, 0], [0, 200], [0, -200], [60, 40], [-100, 90], [NaN, 0]] as const) assert.equal(directionOf(x, y), null, `${x} ${y}`);
});
