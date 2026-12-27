import assert from 'node:assert/strict';
import { test } from 'node:test';
import { longestStyle, readStyles, setStyle, styleAt } from '../../src/main/styles.ts';

test('a style belongs to one host and goes away when emptied', () => {
  const styles = new Map<string, string>();
  assert.ok(setStyle(styles, 'a.pl', 'p { color: red }'));
  assert.equal(styleAt(styles, 'https://a.pl/x?y#z'), 'p { color: red }');
  assert.equal(styleAt(styles, 'http://a.pl:8080/'), 'p { color: red }');
  for (const url of ['https://b.a.pl/', 'https://b.pl/', 'file:///a.pl', 'chrome://a.pl', 'about:blank', '']) assert.equal(styleAt(styles, url), '', url);
  assert.ok(setStyle(styles, 'a.pl', ' \n '));
  assert.equal(styles.size, 0);
});

test('odd hosts, too long styles and too many sites are refused', () => {
  const styles = new Map<string, string>();
  for (const host of ['', 'A.PL', 'a b', '../x', 'a'.repeat(254)]) assert.equal(setStyle(styles, host, 'p{}'), false, host);
  assert.equal(setStyle(styles, 'a.pl', 'x'.repeat(longestStyle + 1)), false);
  for (let index = 0; index < 500; index++) assert.ok(setStyle(styles, `${index}.pl`, 'p{}'));
  assert.equal(setStyle(styles, 'new.pl', 'p{}'), false);
  assert.ok(setStyle(styles, '7.pl', 'b{}'));
  assert.ok(setStyle(styles, '8.pl', ''));
  assert.ok(setStyle(styles, 'new.pl', 'p{}'));
});

test('damaged settings keep only sound styles', () => {
  const value = [['a.pl', 'p{}'], ['a.pl', 'b{}'], ['b.pl', ''], ['b.pl'], [5, 'p{}'], ['c.pl', 5], 'd.pl', null, ['e.pl', 'x'.repeat(longestStyle + 1)]];
  assert.deepEqual(readStyles(value), [['a.pl', 'b{}']]);
  for (const odd of [undefined, null, {}, 'x', 5]) assert.deepEqual(readStyles(odd), []);
});
