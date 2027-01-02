import assert from 'node:assert/strict';
import { test } from 'node:test';
import { iconIn } from '../../src/main/icon-link.ts';

const page = 'https://site.pl/';
for (const [name, html, icon] of [
  ['a usual link', '<link rel="icon" href="/a.png">', 'https://site.pl/a.png'],
  ['an old link with capitals and no quotes', '<LINK HREF=b.ico REL="Shortcut Icon">', 'https://site.pl/b.ico'],
  ['another host and an entity', "<link rel='icon' href='https://cdn.pl/i?a=1&amp;b=2'>", 'https://cdn.pl/i?a=1&b=2'],
  ['the site icon before the one for phones', '<link rel="apple-touch-icon" href="/big.png"><link rel="icon" href="/small.png">', 'https://site.pl/small.png'],
  ['the one for phones when there is no other', '<link rel="apple-touch-icon" href="/big.png">', 'https://site.pl/big.png'],
  ['a picture written in the page', '<link rel="icon" href="data:image/png;base64,aa">', 'data:image/png;base64,aa'],
  ['a mask, a style and an empty link', '<link rel="mask-icon" href="/m.svg"><link rel="stylesheet" href="/icon.css"><link rel="icon" href="">', ''],
  ['a broken address', '<link rel="icon" href="https://[">', ''],
  ['a page without links', '<title>icon</title>', ''],
  ['nothing', '', ''],
] as const) test(`the icon is found in a page: ${name}`, () => assert.equal(iconIn(html, page), icon));

test('a hostile page is read quickly', () => {
  const start = performance.now();
  for (const html of ['<link '.repeat(80_000), `<link ${' rel'.repeat(900)}>`.repeat(140), `<link rel="icon"${' '.repeat(3_900)}>`.repeat(130)]) iconIn(html, page);
  assert.ok(performance.now() - start < 1_000);
});
