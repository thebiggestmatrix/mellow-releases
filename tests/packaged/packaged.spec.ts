import { type Browser, chromium, expect, type Page, test as base } from '@playwright/test';
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { cp, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

const isWindows = process.platform === 'win32';
const program = process.env.MELLOW_EXE ?? path.resolve(isWindows ? 'release/win-unpacked/Mellow.exe' : '/opt/Mellow/mellow');
const kill = (child: ChildProcess) => void (isWindows ? spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']) : child.kill('SIGKILL'));
type Running = { browser: Browser; ui: Page; process: ChildProcess; close: () => Promise<void> };

const test = base.extend<{ userData: string; launch: () => Promise<Running>; site: string }>({
  userData: async ({}, use) => {
    const folder = await mkdtemp(path.join(os.tmpdir(), 'mellow-packaged-'));
    await writeFile(path.join(folder, 'settings.json'), '{}');
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  },
  launch: async ({ userData }, use) => {
    const running: ChildProcess[] = [];
    await use(async () => {
      const child = spawn(program, [`--user-data-dir=${userData}`, '--lang=en-US', '--mute-audio', '--remote-debugging-port=0'], { stdio: 'ignore' });
      running.push(child);
      const portFile = path.join(userData, 'DevToolsActivePort');
      let port = '';
      await expect.poll(async () => (port = (await readFile(portFile, 'utf8').catch(() => '')).split('\n')[0]!), { timeout: 15_000 }).toMatch(/^\d+$/);
      await rm(portFile);
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
      const ui = await findPage(browser, 'mellow://app/');
      await ui.locator('body[data-ready]').waitFor();
      const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
      const close = async () => {
        if (isWindows) spawnSync('taskkill', ['/PID', String(child.pid)]);
        else child.kill('SIGTERM');
        await exited;
      };
      return { browser, ui, process: child, close };
    });
    for (const child of running) if (child.exitCode === null) kill(child);
  },
  site: async ({}, use) => {
    const server = http.createServer((_request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end('<title>Packed</title><h1>works</h1><div class="ad-banner" id="ad_banner">x</div>');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    server.closeAllConnections();
    server.close();
  },
});

async function findPage(browser: Browser, start: string): Promise<Page> {
  let found: Page | undefined;
  await expect.poll(() => (found = browser.contexts().flatMap((context) => context.pages()).find((page) => page.url().startsWith(start))) !== undefined, { timeout: 15_000 }).toBe(true);
  return found!;
}

test('the packaged program browses, blocks trackers and restores tabs', async ({ launch, site }) => {
  const first = await launch();
  await expect(first.ui.getByRole('img', { name: 'Mellow' })).toBeVisible();
  expect(await first.ui.evaluate(() => document.fonts.ready.then(() => document.fonts.check('16px "Quicksand Variable"')))).toBe(true);
  await first.ui.getByRole('combobox').fill(site);
  await first.ui.getByRole('combobox').press('Enter');
  await expect(first.ui.locator('#tabs [aria-current="true"]')).toHaveText('Packed');
  const opened = await findPage(first.browser, site);
  const blocked = await opened.evaluate(() => new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://www.googletagmanager.com/gtag/js?id=G-1';
    script.onload = () => resolve(performance.getEntriesByName(script.src).length && 'loaded');
    script.onerror = () => resolve('blocked');
    document.head.append(script);
  }));
  expect(blocked).not.toBe('loaded');
  expect(await opened.evaluate(() => [typeof (globalThis as { require?: unknown }).require, typeof (globalThis as { mellow?: unknown }).mellow, navigator.userAgent.match(/electron|mellow/i)])).toEqual(['undefined', 'undefined', null]);
  await first.browser.close();
  await first.close();
  const second = await launch();
  await expect(second.ui.locator('#tabs [aria-current="true"]')).toHaveText('Packed');
});

test('only our own files are inside, with the licences next to the program', async () => {
  const folder = path.dirname(program);
  const names = await readdir(folder);
  expect(names).toEqual(expect.arrayContaining(['LICENSE.electron.txt', 'LICENSES.chromium.html', 'LICENSES.mellow.txt']));
  const { listPackage } = await import('@electron/asar');
  const files = listPackage(path.join(folder, 'resources/app.asar'), { isPack: false }).map((name) => name.replaceAll('\\', '/'));
  expect(files.filter((name) => !name.startsWith('/dist') && name !== '/package.json')).toEqual([]);
  expect(await readdir(path.join(folder, 'resources'))).not.toContain('app.asar.unpacked');
});

test('the program cannot be turned into a general Node runtime', async ({ userData }) => {
  const script = path.join(userData, 'intruder.js');
  await (await open(script, 'w')).close();
  const trace = path.join(userData, 'trace.txt');
  const code = `require('fs').writeFileSync(${JSON.stringify(trace)}, 'x')`;
  const run = (args: string[], env: NodeJS.ProcessEnv, exe = program) => spawnSync(exe, args, { env: { ...process.env, ...env }, timeout: 4_000 });
  run(['-e', code], { ELECTRON_RUN_AS_NODE: '1' }, path.resolve(`node_modules/electron/dist/electron${isWindows ? '.exe' : ''}`));
  await rm(trace);
  run(['-e', code, `--user-data-dir=${userData}`], { ELECTRON_RUN_AS_NODE: '1' });
  const required = path.join(userData, 'required.cjs');
  const handle = await open(required, 'w');
  await handle.writeFile(code);
  await handle.close();
  run([`--user-data-dir=${userData}`], { NODE_OPTIONS: `--require ${required.replaceAll('\\', '/')}` });
  await expect(stat(trace)).rejects.toThrow();
  const inspected = spawn(program, [`--user-data-dir=${userData}`, '--inspect=127.0.0.1:19229'], { stdio: 'ignore' });
  await new Promise((resolve) => setTimeout(resolve, 2_500));
  await expect(fetch('http://127.0.0.1:19229/json')).rejects.toThrow();
  kill(inspected);
});

test('the first start of the packaged program shows the tour and plays the song', async ({ launch, userData }) => {
  await rm(path.join(userData, 'settings.json'));
  const { ui } = await launch();
  await expect(ui.locator('#tour')).toBeVisible();
  await expect.poll(() => ui.locator('#song').evaluate((element) => (element as HTMLAudioElement).currentTime)).toBeGreaterThan(0.3);
});

test('changed program files stop it from starting', async ({ userData }) => {
  test.skip(!isWindows, 'Electron checks its files only on Windows and macOS; on Linux they belong to root');
  const copy = path.join(userData, 'copy');
  await cp(path.dirname(program), copy, { recursive: true });
  const start = () => spawnSync(path.join(copy, 'Mellow.exe'), [`--user-data-dir=${path.join(userData, 'profile')}`, '--mute-audio'], { timeout: 5_000 });
  expect((start().error as NodeJS.ErrnoException).code).toBe('ETIMEDOUT');
  const archive = path.join(copy, 'resources/app.asar');
  const content = await readFile(archive);
  const position = content.indexOf('New tab');
  expect(position).toBeGreaterThan(0);
  const handle = await open(archive, 'r+');
  await handle.write('X', position);
  await handle.close();
  const changed = start();
  expect(changed.error).toBeUndefined();
  expect(changed.status).not.toBe(0);
});
