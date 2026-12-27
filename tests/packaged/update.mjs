import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { keyFile, signUpdate } from '../../scripts/sign-update.ts';

const local = process.env.LOCALAPPDATA;
const profile = path.join(process.env.APPDATA, 'MellowTest');
const installed = path.join(local, 'Programs', 'mellow-test');
const cache = path.join(local, 'mellow-test-updater');
const program = path.join(installed, 'MellowTest.exe');
const real = [path.join(local, 'mellow-updater'), path.join(process.env.APPDATA, 'Mellow')];
const realBefore = real.map((folder) => existsSync(folder));
for (const folder of [profile, installed, cache]) if (existsSync(folder)) throw new Error(`${folder} exists. It is left over from an interrupted test: uninstall MellowTest and delete this folder.`);

const { version: oldVersion } = JSON.parse(await readFile('package.json', 'utf8'));
const newVersion = '99.0.0';
const work = await mkdtemp(path.join(os.tmpdir(), 'mellow-update-'));
const requests = [];
let feed = 'none';
let sent = 0;
const server = http.createServer(async (request, response) => {
  requests.push({ url: request.url, headers: request.headers });
  const name = path.basename(new URL(request.url, 'http://feed').pathname);
  const file = path.join(work, 'new', name === 'latest.yml' ? `${feed === 'tampered' ? 'good' : feed}.yml` : name);
  if (feed === 'none' || !existsSync(file)) return response.writeHead(404).end();
  if (!file.endsWith('.exe')) return response.end(await readFile(file));
  const { size } = await stat(file);
  const range = request.headers.range?.match(/^bytes=(\d+)-(\d+)$/);
  if (request.headers.range && !range) return response.writeHead(416).end();
  const [start, end] = range ? [Number(range[1]), Number(range[2])] : [0, size - 1];
  response.writeHead(range ? 206 : 200, { 'content-length': end - start + 1, ...(range && { 'content-range': `bytes ${start}-${end}/${size}` }) });
  let first = feed === 'tampered';
  for await (const chunk of createReadStream(file, { start, end })) {
    sent += chunk.length;
    if (first) chunk[chunk.length - 1] ^= 1;
    first = false;
    if (!response.write(chunk)) await new Promise((resolve) => response.once('drain', resolve));
  }
  response.end();
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

const run = promisify(execFile);
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
async function until(what, check, limit = 40_000) {
  for (const end = Date.now() + limit; Date.now() < end; await wait(250)) if (await check()) return;
  throw new Error(`Waited too long: ${what}`);
}
const config = path.join(work, 'electron-builder.yml');
const settings = await readFile('electron-builder.yml', 'utf8');
const localFeed = `publish:\n  provider: generic\n  useMultipleRangeRequest: false\n  url: http://127.0.0.1:${server.address().port}\n`;
assert.match(settings, /^publish:\n(?: .+\n)+/m);
await writeFile(config, settings.replace(/^publish:\n(?: .+\n)+/m, localFeed));
const build = (folder, version) => run(process.execPath, ['node_modules/electron-builder/out/cli/cli.js', '--win', '--publish=never', '--config', config, '-c.compression=store', `-c.directories.output=${path.join(work, folder)}`, `-c.extraMetadata.version=${version}`, '-c.extraMetadata.name=mellow-test', '-c.extraMetadata.productName=MellowTest', '-c.productName=MellowTest', '-c.appId=app.mellow.test'], { maxBuffer: 1e8 });
const install = (folder, version) => run(path.join(work, folder, `Mellow-Setup-${version}.exe`), ['/S']);
const currentVersion = () => execFileSync('pwsh', ['-NoProfile', '-Command', `(Get-Item '${program}' -ErrorAction SilentlyContinue).VersionInfo.FileVersion`]).toString().trim();
const running = () => execFileSync('tasklist', ['/FI', 'IMAGENAME eq MellowTest.exe', '/NH']).toString().includes('MellowTest.exe');

async function start() {
  const portFile = path.join(profile, 'DevToolsActivePort');
  await rm(portFile, { force: true });
  const child = spawn(program, ['--remote-debugging-port=0', '--lang=en-US', '--mute-audio'], { stdio: 'ignore' });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  await until('program start', () => existsSync(portFile));
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${(await readFile(portFile, 'utf8')).split('\n')[0]}`);
  let ui;
  await until('interface', () => (ui = browser.contexts().flatMap((context) => context.pages()).find((page) => page.url().startsWith('mellow://app/'))) !== undefined);
  await ui.locator('body[data-ready]').waitFor();
  const quit = async () => {
    await browser.close();
    execFileSync('taskkill', ['/PID', String(child.pid)]);
    assert.equal(await exited, 0);
  };
  return { ui, exited, quit, offer: ui.locator('#install-update') };
}
const readKey = (key, name) => {
  try {
    return execFileSync('reg', ['query', `HKCU\\${key}`, ...(name === undefined ? [] : name ? ['/v', name] : ['/ve'])], { stdio: 'pipe' }).toString().match(/REG_SZ\s+(.*)/)?.[1]?.trim() ?? '';
  } catch {
    return null;
  }
};
const browserKey = 'Software\\Clients\\StartMenuInternet\\MellowTest';
const linkKey = 'Software\\Classes\\MellowTestURL';
const registered = () => [readKey('Software\\RegisteredApplications', 'MellowTest'), readKey(`${browserKey}\\Capabilities\\URLAssociations`, 'https'), readKey(`${linkKey}\\shell\\open\\command`, '')];
const expected = [`${browserKey}\\Capabilities`, 'MellowTestURL', `"${program}" -- "%1"`];
const userChoice = () => readKey('Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', 'ProgId');
const choiceBefore = userChoice();
const isOffered = (offer) => offer.evaluate((button) => !button.hidden);

try {
  await Promise.all([build('old', oldVersion), build('new', newVersion)]);
  console.log('built', await readdir(path.join(work, 'new')));
  const manifest = path.join(work, 'new', 'latest.yml');
  const variant = (name) => path.join(work, 'new', `${name}.yml`);
  for (const name of ['unsigned', 'forged', 'good']) await copyFile(manifest, variant(name));
  await signUpdate(variant('forged'), generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }).privateKey);
  await signUpdate(variant('good'), await readFile(keyFile, 'utf8'));
  await copyFile(path.join(work, 'old', `Mellow-Setup-${oldVersion}.exe.blockmap`), path.join(work, 'new', `Mellow-Setup-${oldVersion}.exe.blockmap`));
  await install('old', oldVersion);
  assert.deepEqual(registered(), expected);
  console.log('ok: Windows knows the program as a browser');

  const zero = await start();
  assert.equal(await zero.ui.evaluate(() => document.documentElement.lang), 'en', 'a new person starts in English');
  const check = () => zero.ui.locator('#check-updates').dispatchEvent('click');
  const status = () => zero.ui.locator('#check-updates span').textContent();
  assert.equal(await zero.ui.locator('#check-updates kbd').textContent(), oldVersion);
  for (feed of ['none', 'unsigned', 'forged']) {
    await check();
    await until(`refused: ${feed}`, async () => (await status()).startsWith('The update failed'));
    assert.equal(await isOffered(zero.offer), false);
    assert.equal(requests.some(({ url }) => url.includes('.exe')), false, 'nothing is downloaded without the signature of the publisher');
  }
  await zero.quit();
  console.log('ok: a missing file, a missing signature and a foreign signature are refused before the download');

  feed = 'tampered';
  const first = await start();
  await until('download of a swapped version', () => requests.some(({ url }) => url.includes('.exe')));
  await wait(6_000);
  assert.equal(await isOffered(first.offer), false, 'a swapped file must not be offered');
  await first.quit();
  await wait(4_000);
  assert.equal(currentVersion(), `${oldVersion}`);
  console.log('ok: the swapped file is refused');

  feed = 'good';
  sent = 0;
  const second = await start();
  await until('update offer', () => isOffered(second.offer));
  const { size } = await stat(path.join(work, 'new', `Mellow-Setup-${newVersion}.exe`));
  console.log(`downloaded ${(sent / 1e6).toFixed(1)} MB of ${(size / 1e6).toFixed(1)} MB`);
  assert.ok(sent < size / 4, 'only the changed part is downloaded');
  assert.equal(await second.offer.textContent(), `Restart and update to ${newVersion}`);
  await second.quit();
  await until('update after quitting', () => currentVersion() === newVersion && !existsSync(path.join(installed, 'old-install')));
  await wait(3_000);
  assert.equal(running(), false, 'after an ordinary quit the program does not come back by itself');
  assert.deepEqual(registered(), expected, 'browser entries stay after an update');
  console.log('ok: update when quitting');

  await install('old', oldVersion);
  assert.equal(currentVersion(), oldVersion);
  const third = await start();
  await until('update offer', () => isOffered(third.offer));
  await third.ui.getByRole('combobox').fill(`http://127.0.0.1:${server.address().port}/page`);
  await third.ui.getByRole('combobox').press('Enter');
  await wait(1_500);
  await third.offer.dispatchEvent('click');
  assert.equal(await third.exited, 0);
  await until('restart in the new version', () => currentVersion() === newVersion && running());
  await wait(4_000);
  assert.ok((await readFile(path.join(profile, 'session.json'), 'utf8')).includes('/page'), 'tabs stay');
  console.log('ok: update on demand, back to the program');

  assert.equal(existsSync(path.join(profile, '.updaterId')), false, 'no identifier on the disk');
  const updates = requests.filter(({ url }) => !url.includes('/page') && !url.includes('favicon'));
  assert.deepEqual([...new Set(updates.map(({ headers }) => headers['x-user-staging-id']))].filter((id) => id && !/^[0-]+$/.test(id)), []);
  assert.ok(updates.every(({ headers }) => !headers.cookie && !headers.referer));
  console.log('ok: requests without identifiers', [...new Set(updates.map(({ url, headers }) => `${url.replace(/\?.*/, '?…')} ${headers['user-agent']}`))]);
} finally {
  if (running()) execFileSync('taskkill', ['/IM', 'MellowTest.exe', '/F', '/T']);
  if (existsSync(program)) await run(path.join(installed, 'Uninstall MellowTest.exe'), ['/currentuser', '/S']);
  await until('uninstalling', () => !existsSync(program)).catch(console.error);
  await until('removal of browser entries', () => registered().every((value) => value === null) && readKey(browserKey) === null).catch(console.error);
  assert.equal(userChoice(), choiceBefore, 'the default browser of the user is unchanged');
  server.closeAllConnections();
  server.close();
  for (const folder of [profile, cache, work]) await rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  assert.deepEqual(real.map((folder) => existsSync(folder)), realBefore, 'folders of the real Mellow are unchanged');
}
