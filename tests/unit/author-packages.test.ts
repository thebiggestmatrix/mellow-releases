import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newestOffer } from '../../src/main/author-packages.ts';
import { extensionId } from '../../src/main/crx.ts';
import { officials } from '../../src/shared/officials.ts';

const source = { repo: 'author/padlock', file: /^padlock-[\d.]+\.zip$/, key: '' };
const hash = 'a'.repeat(64);
const asset = (name: string, change: object = {}) => ({ name, digest: `sha256:${hash}`, browser_download_url: `https://github.com/author/padlock/releases/download/x/${name}`, ...change });
const release = (tag_name: unknown, assets: unknown = [asset('padlock-1.0.zip')], change: object = {}) => ({ tag_name, draft: false, prerelease: false, assets, ...change });
const versionIn = (releases: unknown) => newestOffer(releases, source)?.version;

test('the newest finished release with the right file wins, whatever the order', () => {
  assert.deepEqual(newestOffer([release('v1.9'), release('browser-v1.10.2'), release('1.10')], source), { version: '1.10.2', hash, url: 'https://github.com/author/padlock/releases/download/x/padlock-1.0.zip' });
  assert.equal(versionIn([release('v3.0', undefined, { prerelease: true }), release('v2.0', undefined, { draft: true }), release('v1.0')]), '1.0');
  assert.equal(versionIn([release('desktop-v9.0', [asset('Padlock-Setup.exe')]), release('v1.0')]), '1.0');
  assert.equal(versionIn([release('v2.0', [asset('padlock-firefox-2.0.zip'), asset('badpadlock-2.0.zip'), asset('padlock-2.0.zip.exe')]), release('v1.0')]), '1.0');
});

test('a release that cannot be checked or leads elsewhere is never offered', () => {
  for (const change of [
    { digest: undefined }, { digest: null }, { digest: 'sha256:' }, { digest: `md5:${hash}` }, { digest: `sha256:${hash}0` }, { digest: 7 },
    { browser_download_url: 'https://example.com/padlock-1.0.zip' },
    { browser_download_url: 'http://github.com/author/padlock/releases/download/x/padlock-1.0.zip' },
    { browser_download_url: 'https://github.com/author/padlock2/releases/download/x/padlock-1.0.zip' },
    { browser_download_url: 'https://github.com.example.com/author/padlock/releases/download/x/padlock-1.0.zip' },
    { browser_download_url: 'https://github.com/author/padlock/releases/download/../../../../other/padlock-1.0.zip' },
    { browser_download_url: undefined },
  ]) assert.equal(newestOffer([release('v1.0', [asset('padlock-1.0.zip', change)])], source), null, JSON.stringify(change));
  for (const tag of ['new', 'v1', 'v1.0-beta', 'v1.2.3.4.5', '', null, 4]) assert.equal(newestOffer([release(tag)], source), null, String(tag));
  for (const strange of [null, {}, 'x', [null], [4], [release('v1.0', null)], [release('v1.0', [null, 3])], { message: 'API rate limit exceeded' }]) assert.equal(newestOffer(strange, source), null);
});

test('every extension from its author keeps the identity it had in the store', () => {
  const own = Object.entries(officials).filter(([, official]) => official.package);
  assert.deepEqual(own.map(([, { name }]) => name), ['Bitwarden', 'Dark Reader', 'SponsorBlock', 'Stylus', 'Return YouTube Dislike']);
  for (const [id, official] of own) {
    assert.equal(extensionId(Buffer.from(official.package!.key, 'base64')), id, official.name);
    assert.equal(official.code, `https://github.com/${official.package!.repo}`);
    assert.ok(official.package!.file.source.startsWith('^') && official.package!.file.source.endsWith('$'), official.name);
  }
});
