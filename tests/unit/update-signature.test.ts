import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { signUpdate } from '../../scripts/sign-update.ts';
import { updateKey } from '../../src/main/update-key.ts';
import { checkedInstall, isFromPublisher, signedContent } from '../../src/main/update-signature.ts';

const pair = () => generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const { publicKey, privateKey } = pair();
const release = { version: '1.2.3', files: [{ url: 'Mellow-1.2.3-amd64.deb', sha512: 'aaa' }] };
const signature = sign(null, signedContent(release), privateKey).toString('base64');

test('a release signed by the publisher is accepted', () => assert.equal(isFromPublisher({ ...release, signature }, publicKey), true));

for (const [name, forged] of Object.entries({
  'no signature': release,
  'an empty signature': { ...release, signature: '' },
  'a signature of another type': { ...release, signature: [signature] },
  'junk instead of a signature': { ...release, signature: 'é'.repeat(500) },
  'a changed file': { ...release, files: [{ url: 'Mellow-1.2.3-x86_64.rpm', sha512: 'bbb' }], signature },
  'an extra file': { ...release, files: [{ url: 'Mellow-1.2.3-amd64.deb', sha512: 'aaa' }, { url: 'Mellow-1.2.3-x86_64.rpm', sha512: 'bbb' }], signature },
  'no files': { ...release, files: [], signature },
  'a signature moved to another version': { ...release, version: '9.9.9', signature },
  'a signature by another key': { ...release, signature: sign(null, signedContent(release), pair().privateKey).toString('base64') },
})) test(`${name} is refused`, () => assert.equal(isFromPublisher(forged, publicKey), false));

for (const url of ["Mellow-1';id;'.deb", 'Mellow-%27;id;%27.deb', 'Mellow-1.deb;id', 'Mellow-1.$(id).deb', '../Mellow-1.deb', 'https://evil.test/Mellow-1.deb', 'Mellow-1.deb\n', 'Mellow-1.sh', '', undefined]) {
  test(`a signed file under another name is refused: ${JSON.stringify(url)}`, () => assert.equal(isFromPublisher({ ...release, files: [{ url: url as string, sha512: 'aaa' }], signature }, publicKey), false));
}

test('on Linux the administrator side installs its own copy, and only when its checksum is right', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'mellow-install-'));
  const [installer, safe, done] = ['a $(touch hacked).deb', 'safe', 'done'].map((name) => `${folder.replaceAll('\\', '/')}/${name}`) as [string, string, string];
  const escaped = installer.replaceAll(/([\\$() ])/g, '\\$1');
  const sum = createHash('sha512').update('package').digest('base64');
  const run = (tool: string, expected: string) => {
    const [command, ...rest] = checkedInstall([tool, escaped, done], escaped, expected);
    assert.deepEqual(rest, []);
    return spawnSync('bash', ['-c', command!.replaceAll('/var/cache/mellow-update', safe).replace(process.platform === 'win32' ? '-m 700 ' : '', '')], { cwd: folder }).status;
  };
  try {
    await writeFile(installer, 'package');
    assert.equal(run('cp', sum), 0);
    assert.equal(await readFile(done, 'utf8'), 'package');
    await rm(done);
    assert.notEqual(run('false', sum), 0, 'a failed installation is reported');
    await writeFile(installer, 'another');
    assert.notEqual(run('cp', sum), 0);
    assert.equal(existsSync(done), false, 'a swapped package is not installed');
    assert.equal(existsSync(safe), false, 'no copy stays');
    assert.equal(existsSync(path.join(folder, 'hacked')), false);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
  assert.match(checkedInstall(['dpkg', '-i', '/a.deb'], '/a.deb', sum)[0]!, /dpkg -i \/var\/cache\/mellow-update\/package\.deb/);
  assert.throws(() => checkedInstall(['dpkg', '-i', "/a';id;'.deb"], "/a';id;'.deb", sum));
  assert.deepEqual(checkedInstall(['apt-get', 'install', '-f', '-y'], '/a.deb', sum), ['apt-get', 'install', '-f', '-y']);
});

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
