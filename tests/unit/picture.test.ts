import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { keepPicture, pictureFile, pictureType } from '../../src/main/picture.ts';

const bytes = (...parts: (string | number[])[]) => Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));

test('pictures are recognised by content', () => {
  assert.equal(pictureType(bytes([0x89], 'PNG\r\n\x1a\n', 'rest')), 'image/png');
  assert.equal(pictureType(bytes([0xff, 0xd8, 0xff, 0xe0], 'rest')), 'image/jpeg');
  assert.equal(pictureType(bytes('RIFF', [1, 2, 3, 4], 'WEBP', 'rest')), 'image/webp');
});

for (const [name, content] of Object.entries({
  empty: bytes(),
  svg: bytes('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'),
  html: bytes('<!doctype html><script>alert(1)</script>'),
  sound: bytes('RIFF', [1, 2, 3, 4], 'WAVE'),
  program: bytes('MZ', [0x90, 0]),
  'cut png': bytes([0x89], 'PN'),
  'png later in the file': bytes(' ', [0x89], 'PNG\r\n\x1a\n'),
})) {
  test(`not a picture: ${name}`, () => assert.equal(pictureType(content), null));
}

test('a kept picture is a copy, a refused file leaves the previous one and no traces', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'mellow-picture-'));
  const good = path.join(folder, 'a.png');
  const bad = path.join(folder, 'b.png');
  const picture = bytes([0x89], 'PNG\r\n\x1a\n', 'rest');
  await writeFile(good, picture);
  await writeFile(bad, '<svg/>');
  assert.equal(await keepPicture(good, folder), true);
  for (const refused of [bad, folder, path.join(folder, 'none.png')]) assert.equal(await keepPicture(refused, folder), false);
  await writeFile(bad, Buffer.concat([picture, Buffer.alloc(20 * 1024 * 1024)]));
  assert.equal(await keepPicture(bad, folder), false);
  assert.deepEqual(await readFile(pictureFile(folder)), picture);
  assert.deepEqual((await readdir(folder)).toSorted(), ['a.png', 'b.png', 'background.picture']);
  await rm(folder, { recursive: true });
});
