import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { contact, reportAddress, reportText, repository } from '../../src/shared/report.ts';

test('a report holds the description, the versions and nothing else', () => {
  assert.equal(reportText('  Does not work \n sound ', '0.17.0', 'Windows 10.0.26200'), 'Does not work \n sound\n\nMellow 0.17.0, Windows 10.0.26200');
});

test('an e-mail and an issue carry the whole text, whatever is in it', () => {
  const text = 'Naïve & <b>100%</b>?\nto=someone@other.test&bcc=x#y';
  const mail = reportAddress('email', text);
  assert.equal(mail.fits, true);
  assert.ok(mail.url.startsWith(`mailto:${contact}?subject=`));
  const asked = new URL(mail.url);
  assert.equal(asked.pathname, contact);
  assert.deepEqual([...asked.searchParams], [['subject', 'Mellow: Naïve & <b>100%</b>?'], ['body', text.replace('\n', '\r\n')]]);
  const issue = reportAddress('issue', text);
  const address = new URL(issue.url);
  assert.equal(address.origin + address.pathname, `https://github.com/${repository}/issues/new`);
  assert.deepEqual([...address.searchParams], [['title', 'Naïve & <b>100%</b>?'], ['body', text]]);
});

test('a text too long for an address is left out of it', () => {
  for (const [way, most] of [['email', 2_000], ['issue', 7_000]] as const) {
    const { url, fits } = reportAddress(way, 'é'.repeat(3_000));
    assert.equal(fits, false);
    assert.ok(url.length < most);
    assert.equal(new URL(url).searchParams.get('body'), null);
  }
});

test('a broken character does not break the report', () => {
  assert.doesNotThrow(() => reportAddress('issue', 'a\uD800b'));
});

test('reports and updates use the same repository', () => {
  const [owner, repo] = repository.split('/');
  const settings = readFileSync('electron-builder.yml', 'utf8');
  assert.match(settings, new RegExp(`owner: ${owner}\\s`));
  assert.match(settings, new RegExp(`repo: ${repo}\\s`));
});
