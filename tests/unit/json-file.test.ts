import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { writeJson } from '../../src/main/json-file.ts';

async function hold(file: string, time: number) {
  const program = `const { openSync, closeSync } = require('node:fs'); const handle = openSync(process.argv[1], 'r'); process.stdout.write('ok'); setTimeout(() => closeSync(handle), ${time});`;
  const holder = spawn(process.execPath, ['-e', program, file]);
  await once(holder.stdout, 'data');
  return holder;
}

test('a file held for a moment by another program is still saved', { skip: process.platform !== 'win32' }, async (context) => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'mellow-json-'));
  context.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const file = path.join(folder, 'a.json');
  writeFileSync(file, '{"a":0}');
  const holder = await hold(file, 100);
  writeJson(file, { a: 1 });
  assert.equal(readFileSync(file, 'utf8'), '{"a":1}');
  assert.deepEqual(readdirSync(folder), ['a.json']);
  await once(holder, 'exit');
});

test('a file held for long is reported and stays as it was', { skip: process.platform !== 'win32' }, async (context) => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'mellow-json-'));
  context.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const file = path.join(folder, 'a.json');
  writeFileSync(file, '{"a":0}');
  const holder = await hold(file, 5_000);
  const start = Date.now();
  assert.throws(() => writeJson(file, { a: 1 }), /EPERM|EBUSY|EACCES/);
  assert.ok(Date.now() - start < 1_500);
  assert.equal(readFileSync(file, 'utf8'), '{"a":0}');
  holder.kill();
  await once(holder, 'exit');
});
