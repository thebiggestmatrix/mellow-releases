import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { rm, stat, utimes, writeFile } from 'node:fs/promises';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pack } from '../../src/main/danger-lists.ts';
import { activeTab, address, open, openPrivate, openssl, tabs, test as base, waitForPage } from './app.ts';

const page = (title: string) => `<title>${title}</title><h1>${title}</h1>`;
const test = base.extend<{ secure: { port: number; hosts: string[] } }>({
  secure: async ({}, use) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mellow-cert-'));
    execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', `${dir}/key.pem`, '-out', `${dir}/cert.pem`], { stdio: 'ignore' });
    const hosts: string[] = [];
    const server = https.createServer({ key: readFileSync(`${dir}/key.pem`), cert: readFileSync(`${dir}/cert.pem`) }, (request, response) => {
      hosts.push(request.headers.host!);
      if (request.url!.endsWith('.txt')) return response.end(lists.get(request.headers.host!) ?? '');
      if (request.headers.host === 'loop.com') return response.writeHead(302, { location: 'http://loop.com/' }).end();
      if (request.url === '/redirect') return response.writeHead(302, { location: 'https://scam.com/' }).end();
      response.end(request.url === '/frame' ? `${page('Frame')}<iframe src="https://scam.com/framed"></iframe>` : page('Encrypted'));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    await use({ port: (server.address() as AddressInfo).port, hosts });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  },
});
const lists = new Map<string, string>();
const error = (ui: Page) => ui.locator('#error');
const title = (ui: Page) => ui.locator('#error-title');
const anyway = (ui: Page) => ui.getByRole('button', { name: 'Open anyway' });
const back = (ui: Page) => ui.getByRole('button', { name: 'Go back', exact: true });
const violations = async (ui: Page) => (await new AxeBuilder({ page: ui }).setLegacyMode().analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html]);
const routes = (http: string, securePort: number) => ['--ignore-certificate-errors', `--host-resolver-rules=MAP *.com:80 ${new URL(http).host},MAP *.com:443 127.0.0.1:${securePort}`];
const listDangers = (userData: string) => writeFile(path.join(userData, 'dangers.bin'), pack(['scam.com']));
const show = (app: ElectronApplication, url: string) => waitForPage(app, (current) => current === url);

test('a listed site is stopped before any request, can be left or opened for this session', async ({ launch, site, secure, userData }) => {
  await listDangers(userData);
  const args = routes(site.url, secure.port);
  const { app, ui } = await launch({ args });
  await open(ui, 'good.com');
  await expect(activeTab(ui)).toHaveText('Encrypted');
  await open(ui, 'scam.com/login');
  await expect(title(ui)).toHaveText('This site may be dangerous');
  await expect(error(ui)).toContainText('scam.com');
  await expect(ui.getByRole('button', { name: 'Try again' })).toBeHidden();
  await expect(address(ui)).toHaveValue('scam.com/login');
  expect(await violations(ui)).toEqual([]);
  await back(ui).click();
  await expect(activeTab(ui)).toHaveText('Encrypted');
  await expect(error(ui)).toBeHidden();

  await open(ui, 'good.com/redirect');
  await expect(title(ui)).toHaveText('This site may be dangerous');
  await open(ui, 'http://www.scam.com/');
  await expect(title(ui)).toHaveText('This site may be dangerous');
  expect(secure.hosts.filter((host) => host.includes('scam'))).toEqual([]);
  expect(site.requests).toEqual([]);

  await open(ui, 'good.com/frame');
  await expect(activeTab(ui)).toHaveText('Frame');
  await expect.poll(async () => (await show(app, 'https://good.com/frame')).frames().length).toBe(2);
  await ui.waitForTimeout(300);
  expect(secure.hosts.filter((host) => host.includes('scam'))).toEqual([]);

  await open(ui, 'scam.com');
  await anyway(ui).click();
  await expect(activeTab(ui)).toHaveText('Encrypted');
  const hidden = await openPrivate(app, ui);
  await open(hidden, 'scam.com');
  await expect(title(hidden)).toHaveText('This site may be dangerous');
  await app.close();
  const again = await launch({ args });
  await expect(title(again.ui)).toHaveText('This site may be dangerous');
  const onlyTab = await tabs(again.ui).count();
  await back(again.ui).click();
  await expect(error(again.ui)).toBeHidden();
  await expect(address(again.ui)).toHaveValue('good.com/frame');
  await expect(tabs(again.ui)).toHaveCount(onlyTab);
});

test('a link to a listed site shows the right warning at once, without another error before it', async ({ launch, site, secure, userData }) => {
  await listDangers(userData);
  const { app, ui } = await launch({ args: routes(site.url, secure.port) });
  await open(ui, 'good.com');
  await expect(activeTab(ui)).toHaveText('Encrypted');
  await ui.evaluate(() => {
    const seen = ((globalThis as unknown as { seen: string[] }).seen = []) as string[];
    const error = document.querySelector<HTMLElement>('#error')!;
    new MutationObserver(() => error.hidden || seen.push(`${error.querySelector('#error-title')!.textContent}: ${document.querySelector<HTMLInputElement>('#address')!.value}`)).observe(error, { attributes: true, childList: true, characterData: true, subtree: true });
  });
  await (await show(app, 'https://good.com/')).evaluate(() => void setTimeout(() => { location.href = 'https://scam.com/login'; }));
  await expect(title(ui)).toHaveText('This site may be dangerous');
  await expect(address(ui)).toHaveValue('scam.com/login');
  await ui.waitForTimeout(300);
  const seen = await ui.evaluate(() => (globalThis as unknown as { seen: string[] }).seen);
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.filter((text) => !text.startsWith('This site may be dangerous'))).toEqual([]);
  expect(secure.hosts.filter((host) => host.includes('scam'))).toEqual([]);
  await back(ui).click();
  await expect(error(ui)).toBeHidden();
  await expect(address(ui)).toHaveValue('good.com');
});

test('pages are opened with encryption first and without it only after a warning', async ({ launch, site, secure }) => {
  site.pages.set('/', page('Opened'));
  const { app, ui } = await launch({ args: routes(site.url, secure.port) });
  await open(ui, 'http://good.com/');
  await expect(activeTab(ui)).toHaveText('Encrypted');
  await expect(address(ui)).toHaveValue('good.com');
  expect(site.requests).toEqual([]);

  await open(ui, 'http://loop.com/');
  await expect(title(ui)).toHaveText('This site does not encrypt the connection');
  expect(await violations(ui)).toEqual([]);
  expect(site.requests).toEqual([]);
  await anyway(ui).click();
  await expect(activeTab(ui)).toHaveText('Opened');
  await expect(address(ui)).toHaveValue('http://loop.com');
  await expect(ui.locator('#insecure')).toBeVisible();
  await show(app, 'http://loop.com/');
});

test('a dead encrypted port leads to the warning, also for a typed address', async ({ launch, site }) => {
  site.pages.set('/', page('Opened'));
  const { ui } = await launch({ args: [`--host-resolver-rules=MAP *.com:80 ${new URL(site.url).host},MAP *.com:443 127.0.0.1:1`] });
  for (const text of ['old.com', 'http://older.com/']) {
    await open(ui, text);
    await expect(title(ui)).toHaveText('This site does not encrypt the connection');
  }
  await open(ui, 'https://onpurpose.com/');
  await expect(title(ui)).toHaveText('This page could not be opened');
  await expect(anyway(ui)).toBeHidden();
  await open(ui, 'old.com');
  await anyway(ui).click();
  await expect(activeTab(ui)).toHaveText('Opened');
});

test('a bad certificate can be accepted for a local device, never for a public site', async ({ launch, secure }) => {
  const { ui } = await launch({ args: [`--host-resolver-rules=MAP *.com:443 127.0.0.1:${secure.port}`] });
  await open(ui, 'https://bank.com/');
  await expect(error(ui)).toContainText('certificate');
  await expect(anyway(ui)).toBeHidden();
  await ui.evaluate(() => mellow.send({ type: 'open-anyway' }));
  await ui.waitForTimeout(300);
  await expect(error(ui)).toBeVisible();
  expect(secure.hosts).toEqual([]);

  await open(ui, `https://127.0.0.1:${secure.port}/`);
  await expect(title(ui)).toHaveText('The identity of this site cannot be confirmed');
  expect(await violations(ui)).toEqual([]);
  expect(secure.hosts).toEqual([]);
  await anyway(ui).click();
  await expect(activeTab(ui)).toHaveText('Encrypted');
});

test('the list of dangerous sites refreshes in the background, a useless download changes nothing', async ({ launch, secure, userData }) => {
  test.setTimeout(45_000);
  await listDangers(userData);
  const file = path.join(userData, 'dangers.bin');
  const old = new Date(Date.now() - 25 * 3600_000);
  await utimes(file, old, old);
  const sources = ['hole.cert.pl', 'raw.githubusercontent.com'];
  for (const host of sources) lists.set(host, 'new-scam.com\n');
  const args = ['--ignore-certificate-errors', `--host-resolver-rules=${[...sources, '*.com'].map((host) => `MAP ${host}:443 127.0.0.1:${secure.port}`).join()}`];
  const first = await launch({ args });
  await expect.poll(() => sources.every((host) => secure.hosts.includes(host)), { timeout: 10_000 }).toBe(true);
  await first.ui.waitForTimeout(500);
  expect((await stat(file)).mtimeMs).toBe(old.getTime());
  await open(first.ui, 'scam.com');
  await expect(title(first.ui)).toHaveText('This site may be dangerous');
  await first.app.close();

  lists.set('raw.githubusercontent.com', Array.from({ length: 100_000 }, (_, index) => `h${index}.evil-test.com`).join('\n'));
  const second = await launch({ args });
  await expect.poll(async () => (await stat(file)).mtimeMs, { timeout: 15_000 }).toBeGreaterThan(old.getTime());
  await open(second.ui, 'new-scam.com');
  await expect(title(second.ui)).toHaveText('This site may be dangerous');
  await open(second.ui, 'scam.com');
  await expect(activeTab(second.ui)).toHaveText('Encrypted');
});
