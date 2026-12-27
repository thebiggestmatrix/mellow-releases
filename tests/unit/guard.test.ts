import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Guard } from '../../src/main/guard.ts';

const guard = () => new Guard((host) => host.endsWith('scam.com'));
const visit = (url: string, method = 'GET', resourceType = 'mainFrame') => ({ url, method, resourceType });
const certificate = (fingerprint: string) => ({ fingerprint }) as Electron.Certificate;

test('dangerous sites are stopped in tabs and frames until accepted, one host at a time', () => {
  const each = guard();
  for (const url of ['https://scam.com/a', 'http://scam.com/', 'https://SCAM.com/']) {
    assert.deepEqual(each.check(visit(url)), { cancel: true });
    assert.deepEqual(each.check(visit(url, 'POST', 'subFrame')), { cancel: true });
  }
  assert.equal(each.refuses('https://scam.com/a'), true);
  assert.equal(each.refuses('not an address'), false);
  assert.equal(each.warning('https://scam.com/a', -20), 'dangerous');
  assert.equal(each.accept('https://scam.com/a', -20), 'https://scam.com/a');
  assert.equal(each.refuses('https://scam.com/a'), false);
  assert.equal(each.check(visit('https://scam.com/a')), null);
  assert.deepEqual(each.check(visit('https://other.scam.com/')), { cancel: true });
  assert.deepEqual(guard().check(visit('https://scam.com/a')), { cancel: true });
});

test('public pages are tried with encryption first', () => {
  const each = guard();
  assert.deepEqual(each.check(visit('http://example.com/a?b=http://c#d')), { redirectURL: 'https://example.com/a?b=http://c#d' });
  assert.equal(each.warning('https://example.com/a', -102), 'insecure');
  assert.equal(each.accept('https://example.com/a', -102), 'http://example.com/a');
  assert.equal(each.check(visit('http://example.com/a')), null);
  assert.deepEqual(each.check(visit('http://www.example.com/a')), { redirectURL: 'https://www.example.com/a' });
});

for (const url of ['http://localhost:3000/', 'http://127.0.0.1/', 'http://192.168.1.1/', 'http://[::1]/', 'http://router/', 'http://printer.local/', 'http://nas.home.arpa.internal/', 'https://example.com/', 'mellow://app/', 'blob:https://a.com/1', 'about:blank', 'junk']) {
  test(`${url} is opened as it is`, () => assert.equal(guard().check(visit(url)), null));
}

test('forms and page parts are not redirected', () => {
  assert.equal(guard().check(visit('http://example.com/', 'POST')), null);
  assert.equal(guard().check(visit('http://example.com/', 'GET', 'subFrame')), null);
});

test('an address opened with https on purpose is never offered without it', () => {
  const each = guard();
  assert.equal(each.warning('https://example.com/', -102), null);
  assert.equal(each.accept('https://example.com/', -102), null);
  each.typed('https://example.com/');
  assert.equal(each.warning('https://example.com/', -102), 'insecure');
  for (const error of [null, 0, -20, -21, -105, -106, -137]) assert.equal(each.warning('https://example.com/', error), null, String(error));
});

test('own certificates are accepted only for local devices and only while they stay the same', () => {
  const each = guard();
  const router = 'https://192.168.1.1/';
  assert.equal(each.trusts(router, certificate('a')), false);
  assert.equal(each.warning(router, -202), 'untrusted');
  assert.equal(each.accept(router, -202), router);
  assert.equal(each.trusts(router, certificate('a')), true);
  assert.equal(each.trusts('https://192.168.1.1:8443/', certificate('a')), false);
  assert.equal(each.trusts(router, certificate('b')), false);
  assert.equal(each.trusts('https://bank.com/', certificate('a')), false);
  assert.equal(each.warning('https://bank.com/', -202), null);
  assert.equal(each.accept('https://bank.com/', -202), null);
});
