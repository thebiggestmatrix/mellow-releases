import { expect } from '@playwright/test';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { open, test, waitForPage } from './app.ts';

const askForStandIn = async () => {
  const response = await fetch('https://www.googletagmanager.com/gtag/js?id=G-1').catch((error: Error) => ({ url: String(error), type: 'error' }));
  return { url: response.url, type: response.type, entries: performance.getEntriesByType('resource').map(({ name }) => name) };
};

test('sites cannot recognize the browser by the address of a stand-in', async ({ launch, site }) => {
  site.pages.set('/a', '<title>A</title>');
  site.pages.set('/b', '<title>B</title>');
  const { app, ui } = await launch();
  await open(ui, `${site.url}/a`);
  const first = await (await waitForPage(app, (url) => url.endsWith('/a'))).evaluate(askForStandIn);
  await open(ui, `${site.url}/b`);
  const second = await (await waitForPage(app, (url) => url.endsWith('/b'))).evaluate(askForStandIn);
  const marks = ({ url, entries }: typeof first) => [url, ...entries].flatMap((text) => text.match(/mellow-filter:\/\/([^/]+)/)?.[1] ?? []);
  expect(first.url).toContain('mellow-filter://');
  expect(marks(first).filter((mark) => marks(second).includes(mark))).toEqual([]);
});

test('an icon cannot reach the home network without a question', async ({ launch, site }) => {
  const reached: string[] = [];
  const proxy = http.createServer((request, response) => {
    const url = request.url!;
    reached.push(url);
    if (url.endsWith('/page')) return response.setHeader('content-type', 'text/html').end('<title>Public</title><link rel="icon" href="http://192.168.1.1/reboot">');
    if (url.endsWith('/second')) return response.setHeader('content-type', 'text/html').end('<title>Second</title><link rel="icon" href="http://8.8.4.4/redirection">');
    if (url.endsWith('/redirection')) return response.writeHead(302, { location: 'http://192.168.1.1/restart' }).end();
    if (url.endsWith('/third')) return response.setHeader('content-type', 'text/html').end('<title>Third</title><link rel="icon" href="http://router.test/name">');
    if (url.endsWith('/fourth')) return response.setHeader('content-type', 'text/html').end('<title>Fourth</title><link rel="icon" href="http://8.8.4.4/good.png">');
    if (url.endsWith('/good.png')) return response.setHeader('content-type', 'image/png').end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64'));
    response.writeHead(404).end();
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => proxy.once('listening', resolve));
  const { ui } = await launch({ args: [`--proxy-server=127.0.0.1:${(proxy.address() as AddressInfo).port}`, '--proxy-bypass-list=router.test', `--host-resolver-rules=MAP router.test ${new URL(site.url).host}`] });
  const current = ui.locator('#tabs [aria-current="true"]');
  for (const [page, title] of [['page', 'Public'], ['second', 'Second'], ['third', 'Third'], ['fourth', 'Fourth']] as const) {
    await open(ui, `http://8.8.8.8/${page}`);
    await expect(current).toHaveText(title);
    await ui.waitForTimeout(500);
  }
  await expect(current.locator('img')).toHaveAttribute('src', /^data:image\/png/);
  expect(reached.filter((url) => url.includes('192.168.'))).toEqual([]);
  expect(site.requests).toEqual([]);
  proxy.close();
});
