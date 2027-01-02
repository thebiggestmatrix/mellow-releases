import { _electron, type ElectronApplication, expect, type Locator, type Page, test as base } from '@playwright/test';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

export const openssl = process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl';
export type Mellow = { app: ElectronApplication; ui: Page };

type Fixtures = {
  userData: string;
  launch: (options?: { args?: string[]; locale?: string; hook?: string; env?: Record<string, string> }) => Promise<Mellow>;
  site: { url: string; requests: string[]; pages: Map<string, string | http.RequestListener> };
};

function quitBetweenTasks(app: ElectronApplication): void {
  const close = app.close.bind(app);
  const closed = new Promise<void>((resolve) => app.once('close', () => resolve()));
  app.close = async () => {
    const isAsked = await app.evaluate(({ app }) => void setImmediate(() => app.quit())).then(() => true, () => false);
    await (isAsked ? closed : close());
  };
}

export const test = base.extend<Fixtures>({
  userData: async ({}, use) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'mellow-e2e-'));
    for (const list of ['filters.bin', 'dangers.bin']) await copyFile(`dist/${list}`, path.join(dir, list));
    await mkdir(path.join(dir, 'Downloads'));
    await writeFile(path.join(dir, 'settings.json'), '{}');
    await use(dir);
    await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  },
  launch: async ({ userData }, use) => {
    const running: ElectronApplication[] = [];
    let output = '';
    await use(async ({ args = [], locale = 'en-US', hook, env = {} } = {}) => {
      const app = await _electron.launch({ colorScheme: null, chromiumSandbox: true, args: [...(hook ? ['-r', hook] : []), '.', `--user-data-dir=${userData}`, `--lang=${locale}`, '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost , EXCLUDE *.localhost', ...args], env: { ...process.env as Record<string, string>, ...env } });
      quitBetweenTasks(app);
      running.push(app);
      app.process().stderr?.on('data', (chunk) => { output += chunk; });
      await app.evaluate(({ app }, folder) => app.setPath('downloads', folder), path.join(userData, 'Downloads'));
      const ui = await waitForPage(app, (url) => url.startsWith('mellow://app/'));
      await ui.locator('body[data-ready]').waitFor();
      return { app, ui };
    });
    await Promise.all(running.map((app) => app.close().catch(() => undefined)));
    expect(output.split('\n').filter((line) => /uncaught|unhandled|TypeError|ReferenceError/i.test(line)), output).toEqual([]);
  },
  site: async ({}, use) => {
    const requests: string[] = [];
    const pages = new Map<string, string | http.RequestListener>();
    const server = http.createServer((request, response) => {
      requests.push(request.url ?? '');
      const body = pages.get(new URL(request.url ?? '/', 'http://site').pathname);
      if (typeof body === 'function') return body(request, response);
      response.writeHead(body === undefined ? 404 : 200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(body ?? 'missing');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    await use({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests, pages });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  },
});

export async function waitForPage(app: ElectronApplication, matches: (url: string) => boolean): Promise<Page> {
  let found: Page | undefined;
  await expect.poll(() => (found = app.windows().find((page) => matches(page.url()))) !== undefined, { timeout: 10_000, intervals: [50] }).toBe(true);
  return found!;
}

export const address = (ui: Page) => ui.getByRole('combobox', { name: 'Address or search' });
export const tabs = (ui: Page) => ui.locator('#tabs > li');
export const showPart = (ui: Page, part: string) => ui.locator(`#settings [data-part=${part}]`).click();
export const activeTab = (ui: Page) => ui.locator('#tabs [aria-current="true"]');

export async function open(ui: Page, text: string): Promise<void> {
  await address(ui).fill(text);
  await address(ui).press('Enter');
}

export async function pressInPage(app: ElectronApplication, urlPart: string, keyCode: string, modifiers: string[] = []): Promise<void> {
  await app.evaluate(({ webContents }, [part, key, held]) => {
    const target = webContents.getAllWebContents().find((contents) => contents.getURL().includes(part as string))!;
    for (const type of ['keyDown', 'keyUp'] as const) target.sendInputEvent({ type, keyCode: key as string, modifiers: held as 'control'[] });
  }, [urlPart, keyCode, modifiers]);
}

export async function openPrivate(app: ElectronApplication, ui: Page): Promise<Page> {
  const before = new Set(app.windows());
  await ui.locator('#menu-button').click();
  await ui.locator('#new-private-window').click();
  let opened: Page | undefined;
  await expect.poll(() => (opened = app.windows().find((page) => !before.has(page) && page.url().startsWith('mellow:'))) !== undefined).toBe(true);
  await opened!.locator('body[data-ready][data-private]').waitFor();
  return opened!;
}

export async function catchMenu(app: ElectronApplication) {
  await app.evaluate(({ Menu }) => {
    Menu.buildFromTemplate = ((template: Electron.MenuItemConstructorOptions[]) => {
      (globalThis as unknown as { template: typeof template }).template = template;
      return { popup: () => undefined };
    }) as unknown as typeof Menu.buildFromTemplate;
  });
  const labels = () => app.evaluate(() => (globalThis as unknown as { template?: Electron.MenuItemConstructorOptions[] }).template?.flatMap((item) => [item, ...((item.submenu ?? []) as Electron.MenuItemConstructorOptions[])]).filter(({ type, visible }) => type !== 'separator' && visible !== false).map(({ label, enabled, checked }) => `${checked ? '+' : ''}${enabled === false ? `(${label})` : label}`));
  const pick = async (label: string) => {
    await expect.poll(async () => (await labels())?.map((each) => each.replace(/^\+/, ''))).toContain(label);
    await app.evaluate((_electron, name) => {
      const { template } = globalThis as unknown as { template: Electron.MenuItemConstructorOptions[] };
      const all = template.flatMap((item) => [item, ...((item.submenu ?? []) as typeof template)]);
      (all.find((item) => item.label === name)!.click as () => void)();
    }, label);
  };
  const openOn = async (target: Locator) => {
    await app.evaluate(() => { delete (globalThis as { template?: unknown }).template; });
    await target.click({ button: 'right' });
    await expect.poll(labels).toBeTruthy();
  };
  const choose = async (ui: Page, tab: string, label: string) => {
    await openOn(tabs(ui).filter({ has: ui.getByTitle(tab, { exact: true }) }));
    await pick(label);
  };
  return { labels, pick, openOn, choose };
}

export type Box = { x: number; y: number; width: number; height: number };

export const shownPages = (app: ElectronApplication): Promise<Record<string, Box>> => app.evaluate(({ BaseWindow }) => Object.fromEntries(BaseWindow.getAllWindows().flatMap((window) => window.contentView.children)
  .map((child) => child as Electron.WebContentsView)
  .filter((view) => view.getVisible() && /^https?:/.test(view.webContents.getURL()))
  .map((view) => [new URL(view.webContents.getURL()).pathname, view.getBounds()])));

export const pressMouse = async (app: ElectronApplication, part: string, x = 20, y = 20, modifiers: string[] = []) => {
  await expect.poll(async () => Object.keys(await shownPages(app))).toContain(part);
  await app.evaluate(async ({ webContents }, [text, left, top, held]) => {
    const target = webContents.getAllWebContents().find((contents) => contents.getURL().includes(text as string))!;
    await target.executeJavaScript('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))');
    target.focus();
    for (const type of ['mouseDown', 'mouseUp'] as const) target.sendInputEvent({ type, x: left as number, y: top as number, button: 'left', clickCount: 1, modifiers: held as 'alt'[] });
  }, [part, x, y, modifiers] as const);
};
