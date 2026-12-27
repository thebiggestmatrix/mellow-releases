import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildDangers, downloadHosts, isListed, pack, read } from '../../src/main/danger-lists.ts';

const many = Array.from({ length: 100_000 }, (_, index) => `h${index}.evil-test.com`).join('\n');
const build = (text: string, checkedByPeople = false, popular = pack([])) => buildDangers([{ text: many, checkedByPeople: false }, { text, checkedByPeople }], popular);

test('a listed host is found with its www form and, for a whole domain, its subdomains', () => {
  const listed = pack(['scam.com', 'login.bank-test.com', 'evil.github.io']);
  for (const host of ['scam.com', 'www.scam.com', 'a.b.scam.com', 'scam.com.', 'login.bank-test.com', 'evil.github.io']) assert.ok(isListed(listed, host), host);
  for (const host of ['bank-test.com', 'other.bank-test.com', 'good.github.io', 'github.io', 'notscam.com', 'com', '', 'localhost', '127.0.0.1', '[::1]']) assert.ok(!isListed(listed, host), host);
});

test('popular sites are left out unless people checked the entry', () => {
  const popular = pack(['gravatar-test.com']);
  assert.ok(!isListed(build('gravatar-test.com\nwww.gravatar-test.com', false, popular), 'gravatar-test.com'));
  assert.ok(isListed(build('gravatar-test.com', true, popular), 'gravatar-test.com'));
  assert.ok(isListed(build('login.gravatar-test.com', false, popular), 'login.gravatar-test.com'));
});

test('junk lines are skipped and Windows line ends do no harm', () => {
  const listed = build('# description\r\nSCAM.com\r\ncom\r\n1.2.3.4\r\nhttps://address.com/a\r\n*.star.com\r\na b.com\r\n');
  assert.equal(listed.length, 100_001);
  assert.ok(isListed(listed, 'scam.com'));
});

test('sites shipped with the program stay listed after a refresh, without doubles', () => {
  const listed = buildDangers([{ text: many, checkedByPeople: false }], pack([]), pack(['old.com', 'h1.evil-test.com']));
  assert.equal(listed.length, 100_001);
  assert.ok(isListed(listed, 'old.com') && isListed(listed, 'h7.evil-test.com'));
});

test('a list that shrank suspiciously is refused', () => assert.throws(() => buildDangers([{ text: 'a.com\nb.com', checkedByPeople: true }], pack([])), /Only 2/));

test('error pages and failures are not taken for lists', async () => {
  await assert.rejects(downloadHosts(async () => new Response('<html>', { status: 200 })), /Unusable/);
  await assert.rejects(downloadHosts(async () => new Response('a.com', { status: 500 })), /Unusable/);
});

test('saved data survives a round trip, a damaged file only loses entries', () => {
  const listed = pack(['a.com', 'b.com']);
  const bytes = new Uint8Array(listed.buffer);
  assert.deepEqual(read(bytes), listed);
  assert.equal(read(Buffer.concat([Buffer.alloc(3), bytes]).subarray(3)).length, 2);
  assert.equal(read(bytes.subarray(0, 13)).length, 1);
  assert.ok(!isListed(read(new Uint8Array()), 'a.com'));
});

test('shipped data does not warn about well-known sites', { skip: !existsSync('dist/dangers.bin') }, () => {
  const listed = read(readFileSync('dist/dangers.bin'));
  assert.ok(listed.length > 400_000);
  assert.deepEqual(listed.slice(0, 5_000), listed.slice(0, 5_000).sort());
  const known = ['www.google.com', 'youtube.com', 'github.com', 'gravatar.com', 'pastebin.com', 'www.amazon.ie', 'mercadolibre.com.ar', 'getpocket.com', 'telegra.ph', 'allegro.pl', 'mbank.pl', 'ipko.pl', 'paypal.com', 'x.com', 'wikipedia.org', 'bbc.co.uk', 'duckduckgo.com', 'helium.computer', 'proton.me', 'bitwarden.com', 'sites.google.com', 'mine.github.io'];
  assert.deepEqual(known.filter((host) => isListed(listed, host)), []);
});
