import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Flood, flood } from '../../src/main/flood.ts';

const send = (counter: Flood, key: number | string, times: number, now: number) => Array.from({ length: times }, () => counter.add(key, now)).at(-1);

test('a page is stopped once, after too many requests in a short time, and the rest is dropped', () => {
  const counter = new Flood();
  assert.equal(send(counter, 1, flood.most - 1, 0), 'pass');
  assert.equal(counter.add(1, 10), 'stop');
  assert.equal(send(counter, 1, 50, 20), 'drop');
});

test('a busy page spread over time and other pages are left alone', () => {
  const counter = new Flood();
  for (let second = 0; second < 60; second++) assert.equal(send(counter, 1, 1500, second * 1000), 'pass');
  send(counter, 2, flood.most, 60_000);
  assert.equal(counter.add('https://example.com', 60_000), 'pass');
});

test('opening the page again starts from zero', () => {
  const counter = new Flood();
  send(counter, 1, flood.most + 5, 0);
  counter.forget(1);
  assert.equal(counter.add(1, 1), 'pass');
});
