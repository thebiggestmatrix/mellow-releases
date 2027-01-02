import { expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { openssl, test as base } from './app.ts';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const ico = Buffer.concat([Buffer.from([0, 0, 1, 0]), png]);
type Asked = { host: string; url: string; cookie: string | undefined };
const test = base.extend<{ sites: { args: string[]; asked: Asked[] } }>({
  sites: async ({}, use) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mellow-cert-'));
    execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', `${dir}/key.pem`, '-out', `${dir}/cert.pem`], { stdio: 'ignore' });
    const asked: Asked[] = [];
    const server = https.createServer({ key: readFileSync(`${dir}/key.pem`), cert: readFileSync(`${dir}/cert.pem`) }, (request, response) => {
      const { host = '', cookie } = request.headers;
      const url = request.url!;
      asked.push({ host, url, cookie });
      const send = (type: string, body: string | Buffer) => response.writeHead(200, { 'content-type': type, 'set-cookie': 'seen=1' }).end(body);
      if (url === '/favicon.ico') {
        if (host === 'plain.com') return send('image/png', png);
        if (host === 'twitchy.com') return send('application/octet-stream', ico);
        if (host === 'sneaky.com') return send('application/octet-stream', '<script>alert(1)</script>');
        if (host === 'router.com') return response.writeHead(302, { location: 'https://192.168.0.1/favicon.ico' }).end();
        return response.writeHead(404).end();
      }
      if (url === '/icons/linked.png') return send('image/png', png);
      if (url === '/' && host === 'linked.com') return send('text/html; charset=utf-8', `<head><link rel="icon" href="/icons/linked.png"></head>${'x'.repeat(2_000_000)}`);
      response.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    await use({ args: ['--ignore-certificate-errors', `--host-resolver-rules=MAP *.com:443 127.0.0.1:${(server.address() as AddressInfo).port},MAP * ~NOTFOUND`], asked });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  },
});

const store = (userData: string, urls: string[], settings = {}) => Promise.all([
  writeFile(path.join(userData, 'bookmarks.json'), JSON.stringify(urls.map((url) => ({ url, title: new URL(url).host, favicon: '' })))),
  writeFile(path.join(userData, 'settings.json'), JSON.stringify({ bar: 'always', ...settings })),
]);
const pretendPublic = async (userData: string, address = '93.184.215.14') => {
  const hook = path.join(userData, 'hook.cjs');
  await writeFile(hook, `require('electron').app.on('session-created', (session) => { session.resolveHost = async (host) => ({ endpoints: [{ address: host === 'home.com' ? '192.168.0.7' : '${address}', family: 'ipv4' }] }); });`);
  return hook;
};
const icon = (ui: Page, host: string) => ui.locator('#bookmarks-bar li', { hasText: host }).locator('img');
const globe = (ui: Page, host: string) => ui.locator('#bookmarks-bar li', { hasText: host }).locator('[data-icon]');
const missing = async (userData: string) => Object.keys(JSON.parse(await readFile(path.join(userData, 'missing-icons.json'), 'utf8').catch(() => '{}'))).sort();

test('bookmarks never visited show the logo of their site, asked for without cookies or the saved address', async ({ launch, sites, userData }) => {
  await store(userData, ['https://plain.com/private?token=1', 'https://plain.com/other', 'https://twitchy.com/', 'https://linked.com/deep', 'https://none.com/']);
  const hook = await pretendPublic(userData);
  const { app, ui } = await launch({ args: sites.args, hook });
  for (const host of ['twitchy.com', 'linked.com']) await expect(icon(ui, host)).toHaveAttribute('src', /^data:image\//);
  await expect(icon(ui, 'plain.com')).toHaveCount(2);
  for (const each of await icon(ui, 'plain.com').all()) await expect(each).toBeVisible();
  await expect(globe(ui, 'none.com')).toBeVisible();
  await expect.poll(() => missing(userData)).toEqual(['https://none.com']);
  const places = sites.asked.map(({ host, url }) => `${host}${url}`).sort();
  expect(places).toEqual(['linked.com/', 'linked.com/favicon.ico', 'linked.com/icons/linked.png', 'none.com/', 'none.com/favicon.ico', 'plain.com/favicon.ico', 'twitchy.com/favicon.ico']);
  expect(sites.asked.filter(({ cookie }) => cookie)).toEqual([]);
  expect(await app.evaluate(({ session }) => session.defaultSession.cookies.get({}))).toEqual([]);
  await app.close();

  sites.asked.length = 0;
  const again = await launch({ args: sites.args, hook });
  await expect(icon(again.ui, 'linked.com')).toBeVisible();
  await expect(globe(again.ui, 'none.com')).toBeVisible();
  await again.ui.evaluate(() => mellow.send({ type: 'tune', name: 'corners', value: 'square' }));
  await expect(again.ui.locator('html')).toHaveAttribute('data-corners', 'square');
  expect(sites.asked).toEqual([]);
});

test('devices at home, plain connections and files that are not pictures give no logo', async ({ launch, sites, userData }) => {
  await store(userData, ['https://home.com/', 'http://plain.com/', 'https://sneaky.com/', 'https://router.com/', 'https://192.168.0.9/', 'https://twitchy.com/']);
  const { ui } = await launch({ args: sites.args, hook: await pretendPublic(userData) });
  await expect(icon(ui, 'twitchy.com')).toBeVisible();
  await expect.poll(() => missing(userData)).toEqual(['https://192.168.0.9', 'https://home.com', 'https://router.com', 'https://sneaky.com']);
  for (const host of ['home.com', 'plain.com', 'sneaky.com', 'router.com', '192.168.0.9']) await expect(globe(ui, host), host).toBeVisible();
  expect([...new Set(sites.asked.map(({ host }) => host))].sort()).toEqual(['router.com', 'sneaky.com', 'twitchy.com']);
});

test('a tampered list of sites without a logo does not stop the browser', async ({ launch, sites, userData }) => {
  await store(userData, ['https://twitchy.com/', 'https://plain.com/']);
  await writeFile(path.join(userData, 'missing-icons.json'), JSON.stringify({ 'https://twitchy.com': 'soon', 'https://plain.com': Date.now() + 1e12 }));
  const { ui } = await launch({ args: sites.args, hook: await pretendPublic(userData) });
  for (const host of ['twitchy.com', 'plain.com']) await expect(icon(ui, host)).toBeVisible();
});
