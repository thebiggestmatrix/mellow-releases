import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addHidden, dropHidden, hiddenAt, isSelector, readHidden } from '../../src/main/hidden.ts';

const entry = (host: string, path: string, selector: string) => ({ host, path, selector });

test('only plain selectors made by Mellow are accepted', () => {
  for (const selector of ['div#advert', 'aside.promo.box', 'my-banner', 'main > div.card:nth-of-type(3)', 'body > div:nth-of-type(12) > p', 'div._hidden-1']) assert.ok(isSelector(selector), selector);
  for (const selector of ['', '*', 'div{}', 'div}body{color:red', 'a, body', 'div /* x', 'div:has(p)', '[href]', 'div:nth-of-type(', 'div:nth-of-type(2n)', 'div#1a', 'div >', '> div', 'div  p', 'div\n', '@import "x"', 'html', 'body', 'html > body', 'body.dark', 'a'.repeat(501), null, 5, ['div']]) assert.ok(!isSelector(selector), String(selector));
});

test('elements are hidden on their host, everywhere or only on their page', () => {
  const list = [entry('a.pl', '', 'div#x'), entry('a.pl', '/article', 'p.y'), entry('b.pl', '', 'div#z')];
  assert.deepEqual(hiddenAt(list, 'https://a.pl/'), ['div#x']);
  assert.deepEqual(hiddenAt(list, 'https://a.pl/article?page=2#bottom'), ['div#x', 'p.y']);
  assert.deepEqual(hiddenAt(list, 'https://www.a.pl/article'), []);
  assert.deepEqual(hiddenAt(list, 'about:blank'), []);
  assert.deepEqual(hiddenAt(list, ''), []);
});

test('a found element is kept once, only for web pages, and strange answers from a page are dropped', () => {
  const list: ReturnType<typeof readHidden> = [];
  assert.ok(addHidden(list, 'https://a.pl/x?y', { selector: 'div#a', everywhere: true }));
  assert.ok(addHidden(list, 'https://a.pl/x?y', { selector: 'p:nth-of-type(2)', everywhere: false }));
  assert.ok(addHidden(list, 'https://a.pl/z', { selector: 'div#a', everywhere: true }));
  assert.deepEqual(list, [entry('a.pl', '/x', 'p:nth-of-type(2)'), entry('a.pl', '', 'div#a')]);
  for (const found of [null, false, {}, 'div#a', { selector: 'body', everywhere: true }, { selector: 'div#b' }, { selector: 'x{}', everywhere: true }]) assert.ok(!addHidden(list, 'https://a.pl/', found));
  for (const url of ['', 'about:blank', 'file:///c:/x', 'chrome-extension://abc/x']) assert.ok(!addHidden(list, url, { selector: 'div#b', everywhere: true }));
  assert.equal(list.length, 2);
});

test('undoing brings back the last element of this page, showing all brings back every one that applies here', () => {
  const list = [entry('a.pl', '', 'div#x'), entry('b.pl', '', 'div#z'), entry('a.pl', '/x', 'p.y'), entry('a.pl', '/other', 'p.q')];
  dropHidden(list, 'https://a.pl/x', true);
  assert.deepEqual(hiddenAt(list, 'https://a.pl/x'), ['div#x']);
  dropHidden(list, 'https://a.pl/x', false);
  assert.deepEqual(list, [entry('b.pl', '', 'div#z'), entry('a.pl', '/other', 'p.q')]);
  dropHidden(list, 'https://c.pl/', true);
  assert.equal(list.length, 2);
});

test('a damaged list from disk keeps only sound entries and never grows without end', () => {
  assert.deepEqual(readHidden([entry('a.pl', '', 'div#x'), entry('a.pl', '', 'div#x'), entry('A B', '', 'div#x'), entry('a.pl', 'without-slash', 'div#x'), entry('a.pl', '/x', 'body'), { host: 'a.pl' }, null, 7]), [entry('a.pl', '', 'div#x')]);
  assert.deepEqual(readHidden('nothing'), []);
  assert.equal(readHidden(Array.from({ length: 6_000 }, (_, index) => entry('a.pl', '', `div#x${index}`))).length, 5_000);
  assert.equal(readHidden([entry('a.pl', `/${'x'.repeat(5_000)}`, 'div#x')]).length, 0);
});
