import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { signUpdate } from '../../scripts/sign-update.ts';
import { updateKey } from '../../src/main/update-key.ts';
import { isFromPublisher, signedContent } from '../../src/main/update-signature.ts';

const pair = () => generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const { publicKey, privateKey } = pair();
const release = { version: '1.2.3', files: [{ sha512: 'aaa' }] };
const signature = sign(null, signedContent(release), privateKey).toString('base64');

test('a release signed by the publisher is accepted', () => assert.equal(isFromPublisher({ ...release, signature }, publicKey), true));

for (const [name, forged] of Object.entries({
  'no signature': release,
  'an empty signature': { ...release, signature: '' },
  'a signature of another type': { ...release, signature: [signature] },
  'junk instead of a signature': { ...release, signature: 'é'.repeat(500) },
  'a changed file': { ...release, files: [{ sha512: 'bbb' }], signature },
  'an extra file': { ...release, files: [{ sha512: 'aaa' }, { sha512: 'bbb' }], signature },
  'no files': { ...release, files: [], signature },
  'a signature moved to another version': { ...release, version: '9.9.9', signature },
  'a signature by another key': { ...release, signature: sign(null, signedContent(release), pair().privateKey).toString('base64') },
})) test(`${name} is refused`, () => assert.equal(isFromPublisher(forged, publicKey), false));

test('the key built into the program is a public Ed25519 key', () => {
  assert.match(updateKey, /^-----BEGIN PUBLIC KEY-----/);
  assert.doesNotMatch(updateKey, /PRIVATE/);
  assert.equal(isFromPublisher({ ...release, signature }, updateKey), false);
});

test('signing the update description twice leaves one valid signature and the rest unchanged', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'mellow-sign-'));
  const file = path.join(folder, 'latest.yml');
  const text = "version: 1.2.3\nfiles:\n  - url: Mellow-Setup-1.2.3.exe\n    sha512: aaa\n    size: 5\npath: Mellow-Setup-1.2.3.exe\nsha512: aaa\nreleaseDate: '2026-12-25T00:00:00.000Z'\n";
  try {
    await writeFile(file, text);
    await signUpdate(file, privateKey);
    assert.equal(isFromPublisher(await signUpdate(file, privateKey), publicKey), true);
    assert.equal(await readFile(file, 'utf8'), `${text}signature: ${signature}\n`);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
