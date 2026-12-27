import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { extensionId, NotAnExtension, openCrx, openPackage, readZip, TooLarge } from '../../src/main/crx.ts';
import { author, crx, id, spki, stranger, zip } from '../crx-file.ts';

const manifest = JSON.stringify({ manifest_version: 3, name: 'Trial', version: '1.0' });
const good = zip([{ name: 'manifest.json', data: manifest }, { name: 'a/b.js', data: 'x'.repeat(5_000) }, { name: 'a/', method: 0 }]);

test('an extension signed by its author opens and keeps its identity', () => {
  const { files, key } = openCrx(crx(good), id);
  assert.deepEqual([...files.keys()], ['manifest.json', 'a/b.js']);
  assert.equal(files.get('a/b.js')!.length, 5_000);
  assert.equal(extensionId(Buffer.from(key, 'base64')), id);
  assert.equal(id, [...createHash('sha256').update(spki(author)).digest('hex').slice(0, 32)].map((digit) => String.fromCharCode(97 + parseInt(digit, 16))).join(''));
});

test('extensions that are not exactly what the author signed are refused', () => {
  const other = zip([{ name: 'manifest.json', data: '{}' }]);
  assert.throws(() => openCrx(crx(other, { signedArchive: good }), id));
  assert.throws(() => openCrx(crx(good, { signers: [stranger] }), id));
  assert.throws(() => openCrx(crx(good), 'a'.repeat(32)));
  assert.throws(() => openCrx(crx(good, { claimed: 'a'.repeat(32) }), id));
  assert.throws(() => openCrx(crx(good, { signers: [] }), id));
});

test('damaged extension files never open', () => {
  const file = crx(good);
  for (let size = 0; size < file.length; size += 97) assert.throws(() => openCrx(file.subarray(0, size), id), `${size}`);
  for (let at = 0; at < file.length; at += 53) {
    const damaged = Buffer.from(file);
    damaged[at]! ^= 0x41;
    try {
      openCrx(damaged, id);
      assert.fail(`${at}`);
    } catch (error) {
      assert.ok(!(error instanceof assert.AssertionError), `byte ${at} was not protected`);
    }
  }
});

test('archives cannot write outside their folder, hide links or grow without end', () => {
  for (const name of ['../a', 'a/../../b', '/a', 'C:/a', 'a\\..\\b', 'a:b', 'a\0b', './a', 'a//b', 'con', 'x/NUL.js', 'a. ', 'a.', '_metadata/../../x', '']) {
    assert.throws(() => readZip(zip([{ name, data: 'x' }])), name);
  }
  assert.throws(() => readZip(zip([{ name: 'link', data: '../x', attributes: 0o120777 * 65_536 }])));
  assert.throws(() => readZip(zip([{ name: 'a', data: 'x' }, { name: 'A', data: 'y' }])));
  assert.throws(() => readZip(zip([{ name: 'a', data: 'x', flags: 1 }])));
  assert.throws(() => readZip(zip([{ name: 'a', data: 'x', method: 12 }])));
  assert.throws(() => readZip(zip([{ name: 'a', data: Buffer.alloc(3_000_000), size: 10 }])));
  assert.throws(() => readZip(zip([{ name: 'a', data: 'x', size: 0xfffffff0 }])), TooLarge);
  assert.throws(() => readZip(Buffer.alloc(40)));
});

test('a file from the disk gets a proven identity only when it is signed', () => {
  const signed = openPackage(crx(good));
  assert.deepEqual([signed.id, signed.isSigned, signed.manifest.name], [id, true, 'Trial']);
  assert.throws(() => openPackage(crx(good, { claimed: 'a'.repeat(32) })));
  assert.throws(() => openPackage(crx(zip([{ name: 'manifest.json', data: '{}' }]), { signedArchive: good })));

  const pack = (change: object, more: Parameters<typeof zip>[0] = []) => openPackage(zip([{ name: 'manifest.json', data: `\uFEFF${JSON.stringify({ ...JSON.parse(manifest), ...change })}` }, ...more]));
  const own = pack({});
  assert.equal(own.isSigned, false);
  assert.equal(own.id, pack({ version: '2.0' }).id);
  assert.notEqual(own.id, pack({ name: 'Other' }).id);
  assert.equal(own.id, extensionId(Buffer.from(own.manifest.key!, 'base64')));
  const texts = (name: string) => [{ name: '_locales/en/messages.json', data: JSON.stringify({ name: { message: name } }) }];
  assert.notEqual(pack({ name: '__MSG_name__', default_locale: 'en' }, texts('A')).id, pack({ name: '__MSG_name__', default_locale: 'en' }, texts('B')).id);
  const claimed = pack({ key: spki(author).toString('base64') });
  assert.deepEqual([claimed.id, claimed.isSigned], [id, false]);
  for (const key of [4, '', '!', '-----BEGIN PUBLIC KEY-----', {}]) assert.equal(pack({ key }).id, own.id, String(key));
});

test('a file without an extension inside is told apart from a damaged one', () => {
  for (const file of [zip([{ name: 'a.txt', data: 'x' }]), zip([{ name: 'folder/manifest.json', data: manifest }]), Buffer.from('ordinary text'), Buffer.alloc(0)]) assert.throws(() => openPackage(file), NotAnExtension);
  assert.throws(() => openPackage(zip([{ name: 'manifest.json', data: 'not json' }])), (error) => !(error instanceof NotAnExtension));
  for (let size = 0; size < good.length; size += 61) assert.throws(() => openPackage(good.subarray(0, size)));
});
