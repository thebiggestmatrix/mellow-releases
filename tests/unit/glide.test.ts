import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, glides, isOver, type Motion } from '../../src/shared/glide.ts';

for (const [name, { pull }] of Object.entries(glides)) {
  for (const rate of [30, 60, 144]) {
    test(`${name} glide reaches its target without passing it at ${rate} frames a second`, () => {
      let motion: Motion = { place: 0, target: 500, speed: 0 };
      let frames = 0;
      while (!isOver(motion)) {
        const next = advance(motion, pull, 1 / rate);
        assert.ok(next.place >= motion.place && next.place <= 500);
        motion = next;
        assert.ok(++frames < rate * 2);
      }
    });
  }
}

test('a glide takes the same way whatever the frame rate', () => {
  const after = (rate: number) => Array.from({ length: rate / 5 }).reduce<Motion>((motion) => advance(motion, 13, 1 / rate), { place: 0, target: 300, speed: 0 }).place;
  assert.ok(Math.abs(after(60) - after(240)) < 0.001);
});

test('a long pause does not throw the page away', () => {
  assert.ok(Math.abs(advance({ place: 100, target: 40, speed: -900 }, 9, 60).place - 40) < 0.001);
});
