import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { keepReportFiles } from '../../src/main/report-files.ts';

const root = mkdtempSync(path.join(tmpdir(), 'mellow-report-'));
const folder = path.join(root, 'report');
const bytes = (...parts: (number[] | string)[]) => Uint8Array.from(parts.flatMap((part) => (typeof part === 'string' ? [...part].map((letter) => letter.charCodeAt(0)) : part))).buffer;
const png = bytes([0x89], 'PNG\r\n\x1a\n', [0, 0, 0, 0]);
const jpeg = bytes([0xff, 0xd8, 0xff], 'the rest of the file');
const mp4 = bytes([0, 0, 0, 24], 'ftypisom', [1, 2, 3]);
after(() => rmSync(root, { recursive: true, force: true }));

test('files get safe names by their content and replace the earlier ones', async () => {
  assert.equal(await keepReportFiles([png, jpeg, mp4], folder), true);
  assert.deepEqual(readdirSync(folder), ['mellow-1.png', 'mellow-2.jpg', 'mellow-3.mp4']);
  assert.deepEqual(readFileSync(path.join(folder, 'mellow-3.mp4')), Buffer.from(mp4));
  assert.equal(await keepReportFiles([mp4], folder), true);
  assert.deepEqual(readdirSync(folder), ['mellow-1.mp4']);
});

test('anything else is refused and leaves the folder alone', async () => {
  const wrong = [null, {}, 'x', [], [null], ['x'], [new ArrayBuffer(0)], [bytes('MZ program')], [png, bytes('<html>')], [bytes('RIFF1234WEBP')], Array(7).fill(png), [new ArrayBuffer(41 * 1024 * 1024)], { length: 1, 0: png }];
  for (const value of wrong) assert.equal(await keepReportFiles(value, folder), false);
  assert.deepEqual(readdirSync(folder), ['mellow-1.mp4']);
});

test('a folder that cannot be written is reported', async (context) => {
  context.mock.method(console, 'error', () => undefined);
  const file = path.join(root, 'file');
  writeFileSync(file, 'x');
  assert.equal(await keepReportFiles([png], path.join(file, 'report')), false);
});
