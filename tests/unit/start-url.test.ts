import assert from 'node:assert/strict';
import { test } from 'node:test';
import { urlFromArguments } from '../../src/main/start-url.ts';

test('takes the last web address from the command line', () => {
  assert.equal(urlFromArguments(['mellow.exe', '--flag', 'https://example.com/a?b=c']), 'https://example.com/a?b=c');
  assert.equal(urlFromArguments(['mellow.exe', 'http://a.test', 'http://b.test']), 'http://b.test/');
});

for (const argument of [
  '.',
  'C:/Windows/win.ini',
  'file:///C:/Windows/win.ini',
  'javascript:alert(1)',
  'data:text/html,hi',
  'mellow://app/index.html',
  '--x=https://example.com',
  'https://',
]) {
  test(`ignores ${argument}`, () => assert.equal(urlFromArguments(['mellow.exe', argument]), null));
}

test('ignores an empty command line', () => assert.equal(urlFromArguments([]), null));
