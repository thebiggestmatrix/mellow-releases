import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, address, open, openPrivate, showPart, test } from './app.ts';

const options = (ui: Page) => ui.locator('#suggestions [role="option"]');
const searches = (ui: Page) => options(ui).filter({ has: ui.locator('[data-icon="search"]') });
const sent = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { sent: string[] }).sent);

async function answer(app: ElectronApplication, given: Record<string, string[]>, slow = ''): Promise<void> {
  await app.evaluate(({ session }, [replies, slowly]) => {
    const state = globalThis as unknown as { sent: string[] };
    state.sent = [];
    const service = session.fromPartition('mellow-service');
    if (service.protocol.isProtocolHandled('https')) service.protocol.unhandle('https');
    service.protocol.handle('https', async ({ url }) => {
      const text = new URL(url).searchParams.get('q');
      if (new URL(url).pathname !== '/ac/' || text === null) return new Response(null, { status: 404 });
      state.sent.push(text);
      if (text === slowly) await new Promise((resolve) => setTimeout(resolve, 900));
      return Response.json([text, (replies as Record<string, string[]>)[text] ?? []]);
    });
    const web = session.fromPartition('persist:web');
    if (!web.protocol.isProtocolHandled('https')) web.protocol.handle('https', ({ url }) => new Response(`<title>Results: ${new URL(url).searchParams.get('q')}</title>`, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
  }, [given, slow] as const);
}

const turnOn = (userData: string, more = {}) => writeFile(path.join(userData, 'settings.json'), JSON.stringify({ asking: 'on', ...more }));

test('nothing typed leaves the computer until suggestions are switched on in settings', async ({ launch, userData }) => {
  const { app, ui } = await launch();
  await answer(app, { cat: ['cat persian', 'cat siamese'] });
  await address(ui).fill('cat');
  await ui.waitForTimeout(700);
  expect(await sent(app)).toEqual([]);
  await expect(options(ui)).toHaveCount(0);

  await ui.getByRole('button', { name: 'Menu' }).click();
  await ui.locator('#open-settings').click();
  await showPart(ui, 'search');
  const group = ui.getByRole('group', { name: 'Search engine suggestions' });
  await expect(group.getByRole('radio', { name: 'Off' })).toBeChecked();
  await expect(group).toHaveAccessibleDescription(/before you press Enter/);
  await group.getByRole('radio', { name: 'On' }).check();
  await expect.poll(async () => JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8')).asking).toBe('on');
  await ui.keyboard.press('Escape');

  await address(ui).fill('');
  await address(ui).pressSequentially('cat', { delay: 20 });
  await expect(searches(ui)).toHaveText(['cat persian', 'cat siamese']);
  expect(await sent(app)).toEqual(['cat']);
  await searches(ui).nth(1).click();
  await expect(activeTab(ui)).toHaveText('Results: cat siamese');
});

test('suggestions follow visited pages and work from the keyboard', async ({ launch, site, userData }) => {
  await turnOn(userData);
  site.pages.set('/Cat', '<title>Cat</title>');
  const { app, ui } = await launch();
  await answer(app, { cat: ['cat persian'] });
  await open(ui, `${site.url}/Cat`);
  await expect(activeTab(ui)).toHaveText('Cat');
  await address(ui).fill('cat');
  await expect(options(ui)).toHaveCount(2);
  await expect(options(ui).first()).toContainText('/Cat');
  expect((await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id }) => id)).toEqual([]);
  await address(ui).press('ArrowUp');
  await expect(address(ui)).toHaveValue('cat persian');
  await expect(searches(ui)).toHaveAttribute('aria-selected', 'true');
  await address(ui).press('Enter');
  await expect(activeTab(ui)).toHaveText('Results: cat persian');
});

test('addresses, quick searches and pasted text opened at once are not sent', async ({ launch, site, userData }) => {
  await turnOn(userData);
  site.pages.set('/a', '<title>A</title>');
  const { app, ui } = await launch();
  await answer(app, {});
  for (const text of ['bank.example', 'https://bank.example/account?key=1', 'ann@example.com', 'C:\\confidential', 'router/panel', 'yt cat']) {
    await address(ui).fill(text);
    await ui.waitForTimeout(350);
  }
  await open(ui, `${site.url}/a`);
  await expect(activeTab(ui)).toHaveText('A');
  await open(ui, 'confidential password');
  await expect(activeTab(ui)).toHaveText('Results: confidential password');
  await address(ui).fill('abandoned');
  await address(ui).blur();
  await ui.waitForTimeout(500);
  expect(await sent(app)).toEqual([]);
});

test('private windows and engines added by hand send nothing', async ({ launch, userData }) => {
  const own = { name: 'Mine', url: 'https://search.example/?q=%s' };
  await turnOn(userData, { engines: [own] });
  const { app, ui } = await launch();
  await answer(app, { cat: ['cat persian'] });
  const secret = await openPrivate(app, ui);
  await address(secret).fill('cat');
  await secret.waitForTimeout(600);
  expect(await sent(app)).toEqual([]);
  await ui.evaluate((engine) => mellow.send({ type: 'set-engine', engine }), own.url);
  await address(ui).fill('cat');
  await ui.waitForTimeout(600);
  expect(await sent(app)).toEqual([]);
});

test('a late answer never replaces a newer one, and hostile answers are only text', async ({ launch, userData }) => {
  await turnOn(userData);
  const { app, ui } = await launch();
  const hostile = '<img src=x onerror=alert(1)>';
  await answer(app, { ko: ['old'], cat: [hostile, 'evil.example.com'] }, 'ko');
  await address(ui).fill('ko');
  await expect.poll(() => sent(app)).toEqual(['ko']);
  await address(ui).fill('cat');
  await expect(searches(ui)).toHaveText([hostile]);
  await ui.waitForTimeout(1_000);
  await expect(options(ui)).toHaveText([hostile]);
  await expect(ui.locator('#suggestions img')).toHaveCount(0);
});
