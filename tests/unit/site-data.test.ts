import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSiteDataAction } from '../../src/shared/commands.ts';
import { originsOf, ownerOf } from '../../src/main/site-data.ts';

for (const [host, owner] of [
  ['.example.com', 'example.com'],
  ['mail.google.com', 'google.com'],
  ['www.allegro.co.uk', 'allegro.co.uk'],
  ['one.github.io', 'one.github.io'],
  ['127.0.0.1', '127.0.0.1'],
  ['[::1]', '[::1]'],
  ['localhost', 'localhost'],
] as const) test(`${host} belongs to ${owner}`, () => assert.equal(ownerOf(host), owner));

test('only origins of doomed sites are chosen, once each and only from the web', () => {
  const chosen = originsOf(['.a.com', 'x.a.com', 'b.com'], ['https://a.com:8443', 'https://a.com', 'https://b.com', 'about:blank', '', 'mellow://app', 'file:///c:/a.com', 'junk'], (site) => site === 'a.com');
  assert.deepEqual(chosen.sort(), ['http://a.com', 'http://x.a.com', 'https://a.com', 'https://a.com:8443', 'https://x.a.com']);
  assert.deepEqual(originsOf(['nota.com', 'a.com.evil.net'], [], (site) => site === 'a.com'), []);
});

for (const action of [{ type: 'set-forgetting', on: true }, { type: 'keep', on: false, site: 'a.com' }, { type: 'forget', site: '127.0.0.1' }, { type: 'forget-all' }] as const) {
  test(`${action.type} is accepted without extra fields`, () => assert.deepEqual(parseSiteDataAction({ ...action, extra: 1 }), action));
}
for (const value of [null, undefined, 'forget-all', [], {}, { type: 'forget' }, { type: 'forget', site: '' }, { type: 'forget', site: 'a b' }, { type: 'forget', site: 'https://a.com/' }, { type: 'forget', site: 'a'.repeat(254) }, { type: 'keep', site: 'a.com' }, { type: 'set-forgetting', on: 'true' }]) {
  test(`${JSON.stringify(value)?.slice(0, 60)} is refused`, () => assert.equal(parseSiteDataAction(value), null));
}
