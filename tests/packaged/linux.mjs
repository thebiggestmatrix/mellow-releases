import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { signUpdate } from '../../scripts/sign-update.ts';

const [step, work] = process.argv.slice(2);
if (process.platform !== 'linux' || !['build', 'run'].includes(step) || !path.isAbsolute(work ?? '')) throw new Error('On Linux: node tests/packaged/linux.mjs build|run /work/folder');
const { version: oldVersion } = JSON.parse(await readFile('package.json', 'utf8'));
const newVersion = '99.0.0';
const foreignVersion = '98.0.0';
const port = 18_347;
const isRpm = existsSync('/etc/fedora-release') || existsSync('/usr/bin/zypper');
const format = isRpm ? 'rpm' : 'deb';
const packageFile = (version) => `Mellow-${version}-${isRpm ? 'x86_64.rpm' : 'amd64.deb'}`;

if (step === 'build') {
  await mkdir(work, { recursive: true });
  const settings = await readFile('electron-builder.yml', 'utf8');
  assert.match(settings, /^publish:\n(?: .+\n)+/m);
  const config = path.join(work, 'electron-builder.yml');
  await writeFile(config, settings.replace(/^publish:\n(?: .+\n)+/m, `publish:\n  provider: generic\n  url: http://127.0.0.1:${port}\n`));
  for (const version of [oldVersion, foreignVersion, newVersion]) {
    execFileSync('npx', ['electron-builder', '--linux', '--x64', '--publish=never', '--config', config, '-c.deb.compression=gz', '-c.rpm.compression=gzip', `-c.extraMetadata.version=${version}`, `-c.directories.output=${path.join(work, version)}`], { stdio: ['ignore', 'ignore', 'inherit'] });
  }
  await copyFile(path.join(work, newVersion, 'latest-linux.yml'), path.join(work, 'good.yml'));
  console.log(`built; sign ${path.join(work, 'good.yml')} and start the run step`);
  process.exit();
}

if (existsSync('/opt/Mellow')) throw new Error('/opt/Mellow exists. This test installs and removes Mellow, run it only in a separate container.');
const program = '/opt/Mellow/mellow';
const home = await mkdtemp(path.join(os.tmpdir(), 'mellow-linux-'));
const profile = path.join(home, '.config', 'Mellow');
const refusal = path.join(home, 'refused');
const swap = path.join(home, 'swapped');
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
async function until(what, check, limit = 40_000) {
  for (const end = Date.now() + limit; Date.now() < end; await wait(250)) if (await check()) return;
  throw new Error(`Waited too long: ${what}`);
}
const root = (...command) => execFileSync('sudo', command, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
const currentVersion = () => {
  const { status, stdout } = isRpm ? spawnSync('rpm', ['-q', '--qf', '%{VERSION}', 'mellow']) : spawnSync('dpkg-query', ['-W', '-f=${Version}', 'mellow']);
  return status === 0 ? stdout.toString() : '';
};
const hasZypper = existsSync('/usr/bin/zypper');
const install = (file) => (hasZypper ? root('zypper', '--non-interactive', 'install', '--allow-unsigned-rpm', file) : isRpm ? root('dnf', 'install', '-y', file) : root('env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'install', '-y', file));
const passwordWindow = `#!/bin/bash
[ -e "$MELLOW_TEST_REFUSAL" ] && exit 126
[ -e "$MELLOW_TEST_SWAP" ] && cp "$(cat "$MELLOW_TEST_SWAP")" "$HOME"/.cache/mellow-updater/pending/Mellow-* && touch "$MELLOW_TEST_SWAP.done"
[ "$1" = --disable-internal-agent ] && shift
exec sudo "$@"
`;
const remove = () => (isRpm ? root('rpm', '-e', 'mellow') : root('dpkg', '--purge', 'mellow'));
const running = () => spawnSync('pgrep', ['-x', 'mellow']).status === 0;
const inHome = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_CACHE_HOME: path.join(home, '.cache'), XDG_DATA_HOME: path.join(home, '.local/share') };

const variant = (name) => path.join(work, `${name}.yml`);
const manifest = path.join(work, newVersion, 'latest-linux.yml');
for (const name of ['unsigned', 'forged']) await copyFile(manifest, variant(name));
await signUpdate(variant('forged'), generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }).privateKey);
const good = await readFile(variant('good'), 'utf8');
assert.match(good, /^signature: /m, 'good.yml is not signed');
await writeFile(variant('renamed'), good.replaceAll(/(url|path): Mellow-\S+(\.\w+)$/gm, `$1: "Mellow-1';touch hacked;'$2"`));
assert.notEqual(await readFile(variant('renamed'), 'utf8'), good);

const requests = [];
let feed = 'none';
const server = http.createServer(async (request, response) => {
  requests.push({ url: request.url, headers: request.headers });
  const name = path.basename(new URL(request.url, 'http://feed').pathname);
  if (name === 'page') return response.setHeader('content-type', 'text/html').end('<title>Page</title>');
  const file = name === 'latest-linux.yml' ? variant(feed === 'tampered' ? 'good' : feed) : path.join(work, newVersion, name);
  if (feed === 'none' || !existsSync(file)) return response.writeHead(404).end();
  if (!file.endsWith(`.${format}`)) return response.end(await readFile(file));
  response.writeHead(200, { 'content-length': (await stat(file)).size });
  let first = feed === 'tampered';
  for await (const chunk of createReadStream(file)) {
    if (first) chunk[chunk.length - 1] ^= 1;
    first = false;
    if (!response.write(chunk)) await new Promise((resolve) => response.once('drain', resolve));
  }
  response.end();
});
await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
const asked = (extension) => requests.filter(({ url }) => url.includes(extension)).length;

async function start(env = {}) {
  const portFile = path.join(profile, 'DevToolsActivePort');
  await rm(portFile, { force: true });
  const child = spawn(program, ['--remote-debugging-port=0', '--mute-audio'], { stdio: 'ignore', env: { ...inHome, ...env } });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const ui = await connect(portFile);
  const quit = async () => {
    child.kill('SIGTERM');
    assert.equal(await exited, 0);
  };
  return { ui, child, exited, quit, offer: ui.locator('#install-update') };
}
async function connect(portFile) {
  await until('program start', () => existsSync(portFile));
  await wait(300);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${(await readFile(portFile, 'utf8')).split('\n')[0]}`);
  let ui;
  await until('interface', () => (ui = browser.contexts().flatMap((context) => context.pages()).find((page) => page.url().startsWith('mellow://app/'))) !== undefined);
  await ui.locator('body[data-ready]').waitFor();
  return ui;
}
const isOffered = (offer) => offer.evaluate((button) => !button.hidden);
const lineOf = (pid) => readFile(`/proc/${pid}/cmdline`, 'utf8').then((text) => text.split('\0'), () => []);

try {
  await writeFile(path.join(home, 'pkexec'), passwordWindow);
  root('install', '-m', '755', path.join(home, 'pkexec'), '/usr/bin/pkexec');
  install(path.join(work, oldVersion, packageFile(oldVersion)));
  assert.equal(currentVersion(), oldVersion);
  const foreign = execFileSync('find', ['/opt/Mellow', '(', '!', '-user', 'root', '-o', '-perm', '-o+w', ')', '!', '-type', 'l']).toString();
  assert.equal(foreign, '', 'program files belong to root and nobody else can change them');
  const entry = await readFile('/usr/share/applications/mellow.desktop', 'utf8');
  assert.match(entry, /^Exec=\/opt\/Mellow\/mellow %U$/m);
  assert.match(entry, /^MimeType=.*x-scheme-handler\/http;.*x-scheme-handler\/https;/m);
  assert.doesNotMatch(entry, /no-sandbox/);
  execFileSync('desktop-file-validate', ['/usr/share/applications/mellow.desktop']);
  assert.ok(existsSync('/usr/share/icons/hicolor/512x512/apps/mellow.png'));
  assert.equal(await realpath('/usr/bin/mellow'), program);
  assert.equal(await readFile('/opt/Mellow/resources/package-type', 'utf8'), format);
  if (isRpm) assert.deepEqual(execFileSync('rpm', ['-ql', 'mellow']).toString().trim().split('\n').filter((file) => !/^\/(opt\/Mellow|usr\/share)(\/|$)/.test(file)), [], 'no files that another program could also bring');
  const names = await readdir('/opt/Mellow/resources');
  for (const name of ['app-update.yml', 'package-type', 'apparmor-profile']) assert.ok(names.includes(name), name);
  assert.match(await readFile('/opt/Mellow/resources/apparmor-profile', 'utf8'), /"\/opt\/Mellow\/mellow" flags=\(unconfined\) \{\s+userns,/);
  console.log('ok: installation, menu entry, icon, file permissions, AppArmor profile');

  const zero = await start();
  assert.equal(await zero.ui.evaluate(() => document.documentElement.lang), 'en');
  assert.ok(!(await lineOf(zero.child.pid)).includes('--no-sandbox'));
  const page = execFileSync('pgrep', ['-f', 'mellow --type=renderer']).toString().trim().split('\n')[0];
  assert.match(await readFile(`/proc/${page}/status`, 'utf8'), /^Seccomp:\t2$/m, 'pages run in the sandbox');
  assert.ok(!(await lineOf(page)).includes('--no-sandbox'));
  const windowClass = execFileSync('sh', ['-c', 'xprop -id "$(xdotool search --onlyvisible --name Mellow | head -1)" WM_CLASS']).toString();
  assert.match(windowClass, /"mellow", "mellow"/);
  assert.match(entry, /^StartupWMClass=mellow$/m, 'the system matches the window with the menu icon');
  const check = () => zero.ui.locator('#check-updates').dispatchEvent('click');
  const status = () => zero.ui.locator('#check-updates span').textContent();
  assert.equal(await zero.ui.locator('#check-updates kbd').textContent(), oldVersion);
  for (feed of ['none', 'unsigned', 'forged', 'renamed']) {
    const before = asked('.yml');
    await check();
    await until(`refused: ${feed}`, async () => asked('.yml') > before && (await status()).startsWith('The update failed'));
    assert.equal(await isOffered(zero.offer), false);
    assert.equal(asked(`.${format}`), 0, 'nothing is downloaded without the signature of the publisher');
  }
  feed = 'tampered';
  await check();
  await until('refused: swapped file', async () => asked(`.${format}`) > 0 && (await status()).startsWith('The update failed'));
  assert.equal(await isOffered(zero.offer), false);
  await zero.quit();
  assert.equal(currentVersion(), oldVersion);
  console.log('ok: the sandbox works; a missing file, a missing signature, a foreign signature, a changed file name and a swapped file are refused');

  feed = 'good';
  const first = await start({ MELLOW_TEST_REFUSAL: refusal });
  await until('update offer', () => isOffered(first.offer));
  assert.equal(await first.offer.textContent(), `Restart and update to ${newVersion}`);
  await first.quit();
  await wait(1_500);
  assert.equal(currentVersion(), oldVersion, 'an ordinary quit asks for no password and installs nothing');
  assert.equal(running(), false);
  console.log('ok: an ordinary quit installs nothing');

  const relaunched = async (wanted, name, before = async () => {}) => {
    const { ui, offer, exited } = await start({ MELLOW_TEST_REFUSAL: refusal, MELLOW_TEST_SWAP: swap });
    await until('update offer', () => isOffered(offer));
    await ui.getByRole('combobox').fill(`http://127.0.0.1:${port}/page`);
    await ui.getByRole('combobox').press('Enter');
    await wait(1_500);
    await before();
    await offer.dispatchEvent('click');
    assert.equal(await exited, 0);
    await until(name, () => currentVersion() === wanted && running());
    await wait(4_000);
    assert.ok(running(), 'the program runs after a restart');
    assert.ok((await readFile(path.join(profile, 'session.json'), 'utf8')).includes('/page'), 'tabs stay');
    execFileSync('pkill', ['-TERM', '-o', '-x', 'mellow']);
    await until('quit', () => !running());
  };
  await writeFile(refusal, '');
  await relaunched(oldVersion, 'return to the old version after a refused password');
  console.log('ok: a refused password leaves the old version and tabs');
  await rm(refusal);
  await relaunched(oldVersion, 'refusal of a file swapped after the download', async () => {
    const pending = path.join(home, '.cache', 'mellow-updater', 'pending', packageFile(newVersion));
    const content = await readFile(pending);
    content[content.length - 1] ^= 1;
    await writeFile(pending, content);
  });
  console.log('ok: a file swapped after the download gets no administrator rights');
  await writeFile(swap, path.join(work, foreignVersion, packageFile(foreignVersion)));
  await relaunched(oldVersion, 'refusal of a file swapped while the password window is open');
  assert.ok(existsSync(`${swap}.done`), 'the file was really swapped');
  await rm(swap);
  assert.equal(existsSync('/var/cache/mellow-update'), false);
  console.log('ok: another working package, put there while the password window is open, is not installed');
  await relaunched(newVersion, 'restart in the new version');
  assert.equal(existsSync('/var/cache/mellow-update'), false);
  assert.equal(await realpath('/usr/bin/mellow'), program, 'the command stays after an update');
  console.log('ok: update on demand, back to the program and tabs');

  assert.equal(existsSync(path.join(profile, '.updaterId')), false);
  const updates = requests.filter(({ url }) => /\.(yml|deb|rpm)/.test(url));
  assert.deepEqual([...new Set(updates.map(({ headers }) => headers['x-user-staging-id']))].filter((id) => id && !/^[0-]+$/.test(id)), []);
  assert.deepEqual(updates.filter(({ url }) => url.endsWith(isRpm ? '.deb' : '.rpm')), [], 'only the package for this system is downloaded');
  assert.ok(updates.every(({ headers }) => !headers.cookie && !headers.referer));
  console.log('ok: requests without identifiers');

  remove();
  for (const left of ['/opt/Mellow', '/usr/bin/mellow', '/usr/share/applications/mellow.desktop', '/etc/apparmor.d/mellow']) assert.equal(existsSync(left), false, left);
  assert.ok(existsSync(profile), 'user data stays');
  console.log('ok: uninstalling removes the program and leaves the data');
} finally {
  spawnSync('pkill', ['-KILL', '-x', 'mellow']);
  if (currentVersion()) remove();
  server.closeAllConnections();
  server.close();
  await rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
}
process.exit();
