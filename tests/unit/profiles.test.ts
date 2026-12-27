import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { mainProfile, Profiles } from '../../src/main/profiles.ts';

let dir: string;
const file = () => path.join(dir, 'profiles.json');
const main = { id: mainProfile, name: '', color: 'rose' };

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'mellow-profiles-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

test('without a file there is only the main profile, kept where the data has always been', async () => {
  const profiles = new Profiles(dir);
  assert.deepEqual(profiles.list, [main]);
  assert.equal(profiles.last, mainProfile);
  assert.equal(profiles.folder(mainProfile), dir);
  assert.equal(profiles.partition(mainProfile), 'web');
  assert.deepEqual(await readdir(dir), []);
});

test('an added profile has its own folder and partition and is read back', () => {
  const profiles = new Profiles(dir);
  const [work, home] = [profiles.add('Work', 'sky'), profiles.add('Home', 'sage')];
  profiles.change(work, 'Office', 'honey');
  profiles.use(home);
  const read = new Profiles(dir);
  assert.deepEqual(read.list, [main, { id: work, name: 'Office', color: 'honey' }, { id: home, name: 'Home', color: 'sage' }]);
  assert.equal(read.last, home);
  assert.notEqual(read.folder(work), read.folder(home));
  assert.notEqual(read.partition(work), read.partition(home));
  assert.ok(read.folder(work).startsWith(path.join(dir, 'profiles') + path.sep));
});

test('the main profile can get a name and a colour but cannot be removed', () => {
  const profiles = new Profiles(dir);
  profiles.change(mainProfile, 'Private', 'lilac');
  profiles.remove(mainProfile);
  assert.deepEqual(new Profiles(dir).list, [{ id: mainProfile, name: 'Private', color: 'lilac' }]);
});

test('unknown profiles are not changed, used or removed', async () => {
  const profiles = new Profiles(dir);
  profiles.change('nope', 'X', 'sky');
  profiles.use('nope');
  profiles.remove('nope');
  assert.deepEqual(profiles.list, [main]);
  assert.equal(profiles.last, mainProfile);
  await profiles.forget('..');
  await profiles.forget(mainProfile);
  assert.ok(existsSync(dir));
});

test('files of a removed profile are deleted at once or, when they are in use, at the next start', async () => {
  const profiles = new Profiles(dir);
  const [doomed, kept] = [profiles.add('A', 'sky'), profiles.add('B', 'sky')];
  const places = (id: string) => [profiles.folder(id), path.join(dir, 'Partitions', profiles.partition(id))];
  for (const folder of [...places(doomed), ...places(kept)]) {
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'data'), 'x');
  }
  profiles.use(doomed);
  profiles.remove(doomed);
  assert.equal(profiles.last, mainProfile);
  assert.ok(places(doomed).every(existsSync));
  const next = new Profiles(dir);
  assert.deepEqual(next.list.map(({ id }) => id), [mainProfile, kept]);
  await next.forgetRemoved();
  assert.ok(!places(doomed).some(existsSync));
  assert.ok(places(kept).every(existsSync));
  assert.ok(!(await readFile(file(), 'utf8')).includes(doomed));
});

test('folders that are not on the list are never deleted, also when the list is damaged', async () => {
  const id = new Profiles(dir).add('Work', 'sky');
  const folder = new Profiles(dir).folder(id);
  await mkdir(folder, { recursive: true });
  await writeFile(file(), '{"profiles":[{"id"');
  const profiles = new Profiles(dir);
  assert.deepEqual(profiles.list, [main]);
  await profiles.forgetRemoved();
  assert.ok(existsSync(folder));
  assert.ok((await readdir(dir)).includes('profiles.json.damaged'));
});

test('junk in the file cannot point outside the profile folders', async () => {
  const good = '0b7c6f7e-2f43-4b0e-9d0b-0f6f5e1b2a3c';
  await writeFile(file(), JSON.stringify({
    profiles: [null, 7, { id: '../..', name: 'X', color: 'sky' }, { id: good, name: '  Work\n ', color: 'black' }, { id: good, name: 'Second', color: 'sky' }, { id: 'web', name: 'Y', color: 'sky' }],
    removed: ['../..', '', 'main', 7, good],
    last: '../..',
  }));
  const profiles = new Profiles(dir);
  assert.deepEqual(profiles.list, [main, { id: good, name: 'Work', color: 'rose' }]);
  assert.equal(profiles.last, mainProfile);
  await mkdir(profiles.folder(good), { recursive: true });
  await profiles.forgetRemoved();
  assert.ok(existsSync(profiles.folder(good)));
});
