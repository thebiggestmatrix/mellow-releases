import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Logins } from '../../src/main/logins.ts';

type Given = [string?, string?] | null;
const server = { isProxy: false, host: 'vault.example', port: 443, realm: 'a', scheme: 'basic' };
const ask = (logins: Logins, url: string, change: { info?: Partial<typeof server>; first?: boolean } = {}) => {
  const box: { given: Given } = { given: null };
  logins.ask({ url, firstAuthAttempt: change.first ?? true }, { ...server, ...change.info }, (...given) => { box.given = given as Given; });
  return box;
};

test('the question names the server, says when a password was wrong and when the connection is open', () => {
  const logins = new Logins();
  ask(logins, 'https://vault.example/a?b=1');
  const { id, ...shown } = logins.first!;
  assert.deepEqual(shown, { host: 'vault.example', isProxy: false, isWrong: false, isOpen: false });
  logins.clear();
  ask(logins, 'http://vault.example:8080/', { first: false });
  assert.deepEqual({ ...logins.first, id: 0 }, { id: 0, host: 'vault.example:8080', isProxy: false, isWrong: true, isOpen: true });
  assert.notEqual(logins.first!.id, id);
  logins.clear();
  ask(logins, 'https://page.example/', { info: { isProxy: true, host: 'proxy.company', port: 3128 } });
  assert.deepEqual({ ...logins.first, id: 0 }, { id: 0, host: 'proxy.company:3128', isProxy: true, isWrong: false, isOpen: true });
});

test('one answer serves every request of the same server and never another one', () => {
  const logins = new Logins();
  const first = ask(logins, 'https://vault.example/1');
  const second = ask(logins, 'https://vault.example/2');
  const other = ask(logins, 'https://other.example/', { info: { host: 'other.example' } });
  const realm = ask(logins, 'https://vault.example/3', { info: { realm: 'b' } });
  logins.answer(logins.first!.id, 'ann', 'confidential');
  assert.deepEqual([first.given, second.given, other.given, realm.given], [['ann', 'confidential'], ['ann', 'confidential'], null, null]);
  assert.equal(logins.first!.host, 'other.example');
});

test('an answer to a question that is gone is ignored', () => {
  const logins = new Logins();
  const old = ask(logins, 'https://vault.example/');
  const { id } = logins.first!;
  logins.clear();
  assert.deepEqual(old.given, []);
  const fresh = ask(logins, 'https://vault.example/');
  logins.answer(id, 'ann', 'confidential');
  logins.refuse(id);
  assert.equal(fresh.given, null);
});

test('a refused server cannot ask again until the page changes', () => {
  const logins = new Logins();
  const first = ask(logins, 'https://vault.example/1');
  logins.refuse(logins.first!.id);
  assert.deepEqual(first.given, []);
  assert.deepEqual(ask(logins, 'https://vault.example/2').given, []);
  assert.equal(logins.first, null);
  logins.clear();
  assert.equal(ask(logins, 'https://vault.example/3').given, null);
});
