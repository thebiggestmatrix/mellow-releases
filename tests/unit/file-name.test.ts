import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { freePath, isProgram, repeated } from '../../src/main/file-name.ts';

const folder = mkdtempSync(path.join(os.tmpdir(), 'mellow-names-'));
test.after(() => rmSync(folder, { recursive: true, force: true }));
const nameFor = (name: string, taken: string[] = []) => path.relative(folder, freePath(folder, name, new Set(taken.map((other) => path.join(folder, other)))));

test('existing files and running downloads are never overwritten', () => {
  writeFileSync(path.join(folder, 'report.pdf'), '');
  assert.equal(nameFor('report.pdf'), 'report (1).pdf');
  assert.equal(nameFor('report.pdf', ['report (1).pdf']), 'report (2).pdf');
  assert.equal(nameFor('REPORT.pdf'), process.platform === 'win32' ? 'REPORT (1).pdf' : 'REPORT.pdf');
  assert.equal(nameFor('without-extension', ['without-extension']), 'without-extension (1)');
});

test('the name never leaves the folder', () => {
  for (const name of ['..\\..\\evil.exe', '../../evil.exe', 'C:\\Windows\\evil.exe', '/etc/evil.exe', '..', '.', '']) {
    const result = nameFor(name);
    assert.ok(result && !result.startsWith('..') && !path.isAbsolute(result) && !/[\\/]/.test(result), `${name} -> ${result}`);
  }
});

test('a download without a name gets an English one', () => {
  assert.deepEqual(['', '.', '...'].map((name) => nameFor(name)), ['file', 'file', 'file.']);
});

test('long names are shortened but keep their extension', () => {
  const name = nameFor(`${'d'.repeat(400)}.pdf`);
  assert.ok(name.length <= 130 && name.endsWith('d.pdf'), name);
  assert.ok(nameFor(`a.${'x'.repeat(400)}`).length <= 130);
  assert.ok(!/[\uD800-\uDBFF]$/.test(path.parse(nameFor(`${'a'.repeat(119)}😀😀.txt`)).name), 'no half of a character');
});

test('hidden direction marks cannot disguise the extension', () => {
  assert.equal(nameFor('fact\u202Egpj.exe'), 'factgpj.exe');
  assert.equal(nameFor('a\u2066b\u200F.exe'), 'ab.exe');
});

test('files that can run a program are recognised by the last extension', () => {
  for (const name of ['a.exe', 'A.EXE', 'invoice.pdf.js', 'a.msi', 'a.bat', 'a.ps1', 'a.lnk', 'a.docm', 'a.iso']) assert.ok(isProgram(name), name);
  for (const name of ['a.pdf', 'exe', 'a.exe.txt', 'a.docx', 'a.zip', 'a.json', 'a.png', '']) assert.ok(!isProgram(name), name);
});

test('a file counts as downloaded before only with the same name and size', () => {
  writeFileSync(path.join(folder, 'film.mp4'), '12345');
  mkdirSync(path.join(folder, 'folder.zip'));
  assert.equal(repeated(folder, 'film.mp4', 5), 'film.mp4');
  assert.equal(repeated(folder, '../fi\u202Elm.mp4', 5), 'film.mp4');
  for (const [name, size] of [['film.mp4', 4], ['film.mp4', 0], ['film.mp4', -1], ['other.mp4', 5], ['folder.zip', 0], ['', 5], ['\0', 5]] as const) assert.equal(repeated(folder, name, size), null, `${name} ${size}`);
});

test('files that can start a program on Linux ask before opening too', () => {
  for (const name of ['a.desktop', 'a.SH', 'a.bash', 'a.AppImage', 'a.deb', 'a.rpm', 'a.run', 'a.snap', 'a.flatpakref', 'a.flatpak', 'invoice.pdf.desktop']) assert.equal(isProgram(name), true, name);
  for (const name of ['a.pdf', 'a.zip', 'desktop', 'a.desktop.txt', 'a.shtml']) assert.equal(isProgram(name), false, name);
});
