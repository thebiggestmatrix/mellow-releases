import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ask, askAddress } from '../../src/main/ask.ts';
import { defaultWords, engines } from '../../src/shared/address.ts';

const duck = engines[0]!.url;
const words = defaultWords('en');
const reply = (body: string, init?: ResponseInit) => async () => new Response(body, init);
const never = new AbortController().signal;

test('every built-in search engine has its own https address for suggestions', () => {
  const hosts = engines.map(({ url }) => new URL(askAddress('cat', url, words)!));
  assert.equal(hosts.length, 7);
  assert.equal(new Set(hosts.map(({ host }) => host)).size, 7);
  for (const url of hosts) {
    assert.equal(url.protocol, 'https:');
    assert.ok([...url.searchParams.values()].includes('cat'), url.href);
  }
});

test('the typed text cannot change the address', () => {
  const url = new URL(askAddress('cat & dog #1 %s éü', duck, words)!);
  assert.equal(url.host, 'duckduckgo.com');
  assert.equal(url.searchParams.get('q'), 'cat & dog #1 %s éü');
  assert.equal(url.hash, '');
});

for (const text of [
  '', '   ', 'onet.pl', 'onet.p', 'localhost:3000', 'https:', 'https://bank.example/account?key=1', 'https://bank.example/a b', 'javascript:alert(1)',
  'C:\\Users\\ann', 'ann@example.com', 'ann@example.com password', 'router/admin', 'yt cat', 'YT cat', 'wiki cat', 'a'.repeat(101),
]) {
  test(`nothing is sent for: ${text.slice(0, 40) || '(empty)'}`, () => assert.equal(askAddress(text, duck, words), null));
}

test('an engine added by hand is never asked', () => {
  assert.equal(askAddress('cat', 'https://search.example/?q=%s', words), null);
});

test('suggestions are read, cleaned, shortened to five and never repeat the typed text', async () => {
  const body = JSON.stringify(['cat', ['cat', 'CAT', 'cat  persian', 'cat persian', 'cat\u202e\u0007 siamese', 7, null, '', 'a'.repeat(201), 'cat 1', 'cat 2', 'cat 3', 'cat 4'], [], { x: 1 }]);
  assert.deepEqual(await ask('cat', duck, words, reply(body), never), ['cat persian', 'cat siamese', 'cat 1', 'cat 2', 'cat 3']);
});

test('a suggestion that would open a page instead of searching is dropped', async () => {
  const body = JSON.stringify(['cat', ['evil.example.com', 'https://evil.example', 'localhost:80', 'javascript:alert(1)', 'yt cat', 'cat domestic']]);
  assert.deepEqual(await ask('cat', duck, words, reply(body), never), ['cat domestic']);
});

for (const [name, answer] of [
  ['an error page', reply('["cat",["cat a"]]', { status: 500 })],
  ['no content', reply(null as never, { status: 204 })],
  ['broken text', reply('<html>')],
  ['an object', reply('{"a":1}')],
  ['nothing', reply('null')],
  ['a wrong list', reply('["cat","cat a"]')],
  ['too much', reply(JSON.stringify(['cat', ['cat a', 'a'.repeat(200_000)]]))],
  ['a lost connection', async () => { throw new TypeError('network'); }],
] as const) {
  test(`${name} gives no suggestions`, async () => assert.deepEqual(await ask('cat', duck, words, answer, never), []));
}

test('requests carry no cookies, follow no redirects and can be stopped', async () => {
  let seen: RequestInit | undefined;
  const stop = new AbortController();
  await ask('cat', duck, words, async (_url, init) => { seen = init; return new Response('[]'); }, stop.signal);
  assert.equal(seen?.credentials, 'omit');
  assert.equal(seen?.cache, 'no-store');
  assert.equal(seen?.redirect, 'error');
  stop.abort();
  assert.equal(seen?.signal?.aborted, true);
});
