import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultWords, displayAddress, engines, isInsecure, pageAddress, resolveAddress, searchAddress } from '../../src/shared/address.ts';

const search = (text: string) => `https://duckduckgo.com/?q=${encodeURIComponent(text)}`;

for (const [input, expected] of Object.entries({
  'example.com': 'https://example.com/',
  '  example.com  ': 'https://example.com/',
  'EXAMPLE.com/Path?q=1#x': 'https://example.com/Path?q=1#x',
  'example.com:8443/a': 'https://example.com:8443/a',
  'https://example.com': 'https://example.com/',
  'http://example.com': 'http://example.com/',
  'HTTPS://EXAMPLE.COM/': 'https://example.com/',
  'github.io': 'https://github.io/',
  'allegro.pl': 'https://allegro.pl/',
  'bücher.de': 'https://xn--bcher-kva.de/',
  'https://user:pass@example.com/': 'https://user:pass@example.com/',
  localhost: 'http://localhost/',
  'localhost:3000/a': 'http://localhost:3000/a',
  '127.0.0.1:8080': 'http://127.0.0.1:8080/',
  '192.168.1.1': 'http://192.168.1.1/',
  '[::1]:8080': 'http://[::1]:8080/',
  'nas:5000': 'http://nas:5000/',
})) {
  test(`opens ${input}`, () => assert.equal(resolveAddress(input), expected));
}

for (const input of [
  'weather london',
  'mellow',
  'node.js',
  'package.json',
  '3.14',
  '42',
  '1.2.3',
  '999.1.1.1',
  'com',
  'what is example.com',
  'define:word',
  'site:example.com cat',
  'jan@example.com',
  'https://',
  'http://a b',
  '?',
  '.',
  '...',
  '100%',
  'a&b=c#d',
  '🙂',
  'C++',
  '<script>alert(1)</script>',
]) {
  test(`searches for ${input}`, () => assert.equal(resolveAddress(input), search(input)));
}

for (const input of [
  '',
  '   ',
  'javascript:alert(1)',
  'JaVaScRiPt:alert(1)',
  ' javascript:alert(1)',
  'java\nscript:alert(1)',
  'data:text/html,<h1>x</h1>',
  'file:///C:/Windows/win.ini',
  'file:C:/x',
  'mellow://app/index.html',
  'chrome://gpu',
  'devtools://devtools/bundled/inspector.html',
  'view-source:https://example.com',
  'blob:https://example.com/1',
  'about:blank',
  'vbscript:x',
  'x'.repeat(40_000),
]) {
  test(`refuses ${JSON.stringify(input.slice(0, 40))}`, () => assert.equal(resolveAddress(input), null));
}

test('text with a broken surrogate pair is still searchable', () => {
  assert.equal(resolveAddress('a\uD800'), search('a\uFFFD'));
});

test('random input only ever gives a web address or nothing', () => {
  const alphabet = 'abz019 .:/\\?#@%[]<>"\'&=+\t\n\u0000éß🙂javascript:file:data:'.match(/./gsu)!;
  for (let round = 0; round < 20_000; round++) {
    const text = Array.from({ length: Math.random() * 14 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
    const result = resolveAddress(text);
    if (result !== null) assert.match(result, /^https?:\/\/[^/]/, JSON.stringify(text));
  }
});

for (const [url, shown] of Object.entries({
  'https://example.com/': 'example.com',
  'https://example.com/a/': 'example.com/a/',
  'https://example.com/?q=1': 'example.com/?q=1',
  'http://example.com/': 'http://example.com',
  'https://xn--bcher-kva.de/': 'xn--bcher-kva.de',
  'https://good.test@evil.test/': 'evil.test',
  'about:blank': 'about:blank',
  '': '',
})) {
  test(`shows ${url || 'nothing'} as ${shown || 'nothing'}`, () => assert.equal(displayAddress(url), shown));
}

for (const [url, insecure] of [
  ['http://example.com/', true],
  ['http://192.168.1.1/', true],
  ['http://localhost.evil.test/', true],
  ['https://example.com/', false],
  ['http://localhost:3000/', false],
  ['http://127.0.0.1/', false],
  ['http://[::1]/', false],
  ['about:blank', false],
  ['', false],
] as const) {
  test(`${url || 'an empty tab'} is ${insecure ? '' : 'not '}marked as unencrypted`, () => assert.equal(isInsecure(url), insecure));
}

test('words go to the chosen search engine, addresses do not', () => {
  const engine = 'https://search.test/s?q=%s&l=pl';
  assert.equal(resolveAddress('café & cat', engine), `https://search.test/s?q=${encodeURIComponent('café & cat')}&l=pl`);
  assert.equal(resolveAddress('wp.pl', engine), 'https://wp.pl/');
  assert.equal(resolveAddress('javascript:alert(1)', engine), null);
});

test('the searched text cannot change the rest of the address', () => {
  for (const text of ['$&', '$`', "$'", '%s', '&a=b#c', '/../x']) {
    assert.equal(searchAddress(text, 'https://a.test/?q=%s&x=1'), `https://a.test/?q=${encodeURIComponent(text)}&x=1`);
  }
});

test('ready search engines are encrypted and take the text', () => {
  assert.equal(new Set(engines.map(({ url }) => url)).size, engines.length);
  for (const { url } of engines) assert.match(url, /^https:\/\/[a-z.]+\/.*%s/);
});

test('only an address is a page address', () => {
  assert.equal(pageAddress('wp.pl/a'), 'https://wp.pl/a');
  assert.equal(pageAddress('localhost:3000'), 'http://localhost:3000/');
  for (const text of ['', 'two words', 'word', 'file:///C:/x', 'mellow://app/']) assert.equal(pageAddress(text), null);
});

test('a known word at the start searches on its site', () => {
  const words = [...defaultWords('en'), { name: 'shop', url: 'https://shop.test/%s/list' }];
  const open = (text: string) => resolveAddress(text, engines[1]!.url, words);
  assert.equal(open('yt café cat'), 'https://www.youtube.com/results?search_query=caf%C3%A9%20cat');
  assert.equal(open('  YT   cat '), 'https://www.youtube.com/results?search_query=cat');
  assert.equal(open('wiki Zürich'), 'https://en.wikipedia.org/w/index.php?search=Z%C3%BCrich');
  assert.equal(open('shop a/b?c&d'), 'https://shop.test/a%2Fb%3Fc%26d/list');
  assert.equal(open('gh https://a.test/'), 'https://github.com/search?q=https%3A%2F%2Fa.test%2F');
  for (const text of ['yt', 'ytcat', 'cat yt', 'unknown cat']) assert.equal(open(text), searchAddress(text, engines[1]!.url));
  assert.equal(resolveAddress('yt cat'), search('yt cat'));
  assert.equal(new URL(defaultWords('en')[1]!.url).host, 'en.wikipedia.org');
});
