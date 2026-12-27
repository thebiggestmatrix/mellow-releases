import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, catchMenu, open, openPrivate, pressInPage, tabs, test, waitForPage } from './app.ts';

const chips = (ui: Page) => ui.locator('#tabs > .group');
const chip = (ui: Page, name: string) => ui.getByRole('button', { name: new RegExp(`^Tab group: ${name}( \\d+)?$`) });
const editor = (ui: Page) => ui.getByRole('dialog', { name: 'Tab group' });
const line = (ui: Page) => ui.locator('#tabs > li').evaluateAll((items) => (items as HTMLElement[]).filter((item) => item.checkVisibility()).map((item) => {
  const text = item.querySelector(item.matches('.group') ? 'button' : '.title')!.textContent!.trim();
  return item.matches('.group') ? `[${text}]` : text + (item.dataset.color ? '*' : '');
}).join(' '));
const named = (ui: Page, title: string) => ui.locator('#tabs > li:not(.group)').filter({ has: ui.locator('.title').getByText(title, { exact: true }) });
const drag = async (ui: Page, tab: string, target: string, part: number) => {
  const from = (await named(ui, tab).boundingBox())!;
  const to = (await (target === 'Work' ? chips(ui) : named(ui, target)).boundingBox())!;
  await ui.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await ui.mouse.down();
  await ui.mouse.move(to.x + to.width * part, to.y + to.height / 2, { steps: 12 });
  await ui.mouse.up();
};

async function start(launch: () => Promise<{ app: ElectronApplication; ui: Page }>, site: { url: string; pages: Map<string, unknown> }, names = ['A', 'B', 'C', 'D']) {
  for (const name of names) site.pages.set(`/${name}`, `<title>${name}</title><h1>${name}</h1>`);
  const { app, ui } = await launch();
  for (const [index, name] of names.entries()) {
    if (index) await ui.getByRole('button', { name: 'New tab' }).click();
    await open(ui, `${site.url}/${name}`);
    await expect(tabs(ui).nth(index)).toContainText(name);
  }
  return { app, ui, menu: await catchMenu(app) };
}

const make = async (ui: Page, menu: Awaited<ReturnType<typeof catchMenu>>, tab: string, name: string, color?: string) => {
  await menu.choose(ui, tab, 'New group with this tab');
  await expect(editor(ui)).toBeVisible();
  await editor(ui).getByLabel('Name').fill(name);
  if (color) await editor(ui).getByRole('radio', { name: color }).check();
  await editor(ui).getByRole('button', { name: 'Save' }).click();
  await expect(editor(ui)).toBeHidden();
};

test('tabs join a group with a name and color, fold away and come back after a restart', async ({ launch, site, userData }) => {
  const { app, ui, menu } = await start(launch, site as never);
  await make(ui, menu, 'B', 'Work', 'Sky blue');
  await expect.poll(() => line(ui)).toBe('A [Work] B* C D');
  await expect(chips(ui)).toHaveAttribute('data-color', 'sky');
  await menu.choose(ui, 'D', 'Work');
  await expect.poll(() => line(ui)).toBe('A [Work] B* D* C');

  await named(ui, 'A').click();
  await chip(ui, 'Work').click();
  await expect.poll(() => line(ui)).toBe('A [Work 2] C');
  await expect(chip(ui, 'Work')).toHaveAttribute('aria-expanded', 'false');
  await app.close();

  const session = JSON.parse(await readFile(path.join(userData, 'session.json'), 'utf8'));
  expect(session.tabs.map(({ group }: { group?: { name: string } }) => group?.name)).toEqual([undefined, 'Work', 'Work', undefined]);
  const second = await launch();
  await expect.poll(() => line(second.ui)).toBe('A [Work 2] C');
  await chip(second.ui, 'Work').click();
  await expect.poll(() => line(second.ui)).toBe('A [Work] B* D* C');
});

test('the tab in use stays visible in a folded group, and the keyboard skips the hidden ones', async ({ launch, site }) => {
  const { app, ui, menu } = await start(launch, site as never);
  await make(ui, menu, 'B', 'Work');
  await menu.choose(ui, 'C', 'Work');
  await named(ui, 'B').click();
  await chip(ui, 'Work').click();
  await expect.poll(() => line(ui)).toBe('A [Work 2] B* D');
  await expect(activeTab(ui)).toContainText('B');
  await expect(chip(ui, 'Work')).toBeFocused();
  await pressInPage(app, '/B', 'Tab', ['control']);
  await expect(activeTab(ui)).toContainText('D');
  await expect.poll(() => line(ui)).toBe('A [Work 2] D');
  await pressInPage(app, '/D', 'Tab', ['control']);
  await expect(activeTab(ui)).toContainText('A');
  await pressInPage(app, '/A', 'Tab', ['control']);
  await expect(activeTab(ui)).toContainText('D');
  await pressInPage(app, '/D', '1', ['control']);
  await expect(activeTab(ui)).toContainText('A');
  await pressInPage(app, '/A', '2', ['control']);
  await expect(activeTab(ui)).toContainText('D');
});

test('dragging takes a tab into a group and out of it', async ({ launch, site }) => {
  const { ui, menu } = await start(launch, site as never);
  await make(ui, menu, 'A', 'Work');
  await menu.choose(ui, 'B', 'Work');
  await expect.poll(() => line(ui)).toBe('[Work] A* B* C D');
  await drag(ui, 'D', 'B', 0.3);
  await expect.poll(() => line(ui)).toBe('[Work] A* D* B* C');
  await drag(ui, 'C', 'A', 0.3);
  await expect.poll(() => line(ui)).toBe('[Work] C* A* D* B*');
  await drag(ui, 'A', 'Work', 0.1);
  await expect.poll(() => line(ui)).toBe('A [Work] C* D* B*');
  await drag(ui, 'C', 'B', 0.9);
  await expect.poll(() => line(ui)).toBe('A [Work] D* B* C*');
  await chip(ui, 'Work').click();
  await expect.poll(() => line(ui)).toBe('A [Work 3] C*');
  await named(ui, 'A').click();
  await expect.poll(() => line(ui)).toBe('A [Work 3]');
  await drag(ui, 'A', 'Work', 0.9);
  await expect.poll(() => line(ui)).toBe('[Work 3] A');
});

test('the menu of a group opens a tab in it, renames, ungroups and closes', async ({ launch, site }) => {
  const { ui, menu } = await start(launch, site as never);
  await make(ui, menu, 'A', '');
  await menu.choose(ui, 'B', 'Unnamed');
  await expect.poll(() => line(ui)).toBe('[2] A* B* C D');
  await menu.openOn(chip(ui, 'Unnamed'));
  expect(await menu.labels()).toEqual(['Change name and color', 'New tab in group', 'Pin group', 'Collapse group', '(Move group earlier)', 'Move group later', 'Ungroup tabs', 'Close group']);
  await menu.pick('New tab in group');
  await expect.poll(() => line(ui)).toBe('[3] A* B* New tab* C D');
  await menu.openOn(chip(ui, 'Unnamed'));
  await menu.pick('Change name and color');
  await editor(ui).getByLabel('Name').fill('Home');
  await editor(ui).getByLabel('Name').press('Enter');
  await expect.poll(() => line(ui)).toBe('[Home] A* B* New tab* C D');
  await expect(chip(ui, 'Home')).toBeFocused();
  await menu.choose(ui, 'A', 'Remove from group');
  await expect.poll(() => line(ui)).toBe('[Home] B* New tab* A C D');
  await menu.openOn(chip(ui, 'Home'));
  await menu.pick('Ungroup tabs');
  await expect.poll(() => line(ui)).toBe('B New tab A C D');
  await make(ui, menu, 'B', 'Shopping');
  await menu.choose(ui, 'A', 'Shopping');
  await menu.openOn(chip(ui, 'Shopping'));
  await menu.pick('Close group');
  await expect.poll(() => line(ui)).toBe('New tab C D');
});

test('closing a group with every tab leaves an empty one', async ({ launch, site }) => {
  const { ui, menu } = await start(launch, site as never, ['A', 'B']);
  await make(ui, menu, 'A', 'Work');
  await menu.choose(ui, 'B', 'Work');
  await menu.openOn(chip(ui, 'Work'));
  await menu.pick('Close group');
  await expect.poll(() => line(ui)).toBe('New tab');
});

test('links stay in the group, a pinned tab leaves it, and a pair belongs to one group', async ({ launch, site }) => {
  site.pages.set('/A2', '<title>A2</title>');
  const { app, ui, menu } = await start(launch, site as never);
  await make(ui, menu, 'A', 'Work');
  await named(ui, 'A').click();
  const page = await waitForPage(app, (url) => url.endsWith('/A'));
  await page.evaluate((url) => document.body.insertAdjacentHTML('beforeend', `<a href="${url}" target="_blank">next</a>`), `${site.url}/A2`);
  await page.getByText('next').click();
  await expect.poll(() => line(ui)).toBe('[Work] A* A2* B C D');
  await menu.choose(ui, 'C', 'Open in Split View');
  await expect.poll(() => line(ui)).toBe('[Work] A* A2* C* B D');
  await menu.choose(ui, 'A', 'Pin tab');
  await expect.poll(() => line(ui)).toBe('A [Work] A2* C* B D');
  await menu.openOn(named(ui, 'A'));
  expect(await menu.labels()).toContain('New group with this tab');
  await menu.choose(ui, 'C (in Split View with: A2)', 'Remove from group');
  await expect.poll(() => line(ui)).toBe('A A2 C B D');
});

test('pinned tabs have folders of their own that fold away, stay in front and come back after a restart', async ({ launch, site, userData }) => {
  const { app, ui, menu } = await start(launch, site as never);
  await make(ui, menu, 'B', 'Work');
  await menu.choose(ui, 'C', 'Work');
  await expect.poll(() => line(ui)).toBe('A [Work] B* C* D');
  await menu.openOn(chips(ui));
  await menu.pick('Pin group');
  await expect.poll(() => line(ui)).toBe('[Work] B* C* A D');
  await expect(ui.getByRole('button', { name: 'Tab group: Work (pinned)' })).toBeVisible();
  await expect(chips(ui).locator('[data-icon="folder"]')).toBeVisible();
  await expect(named(ui, 'B')).toHaveClass(/pinned/);

  await menu.openOn(named(ui, 'A'));
  expect((await menu.labels())!.join()).not.toContain('Work');
  await drag(ui, 'A', 'B', 0.9);
  await expect.poll(() => line(ui)).toBe('[Work] B* C* A D');
  await menu.choose(ui, 'A', 'Pin tab');
  await expect.poll(() => line(ui)).toBe('[Work] B* C* A D');
  await menu.openOn(named(ui, 'A'));
  await menu.pick('Work');
  await expect.poll(() => line(ui)).toBe('[Work] B* C* A* D');
  await menu.openOn(named(ui, 'C'));
  await menu.pick('Unpin tab');
  await expect.poll(() => line(ui)).toBe('[Work] B* A* C D');

  await menu.openOn(chips(ui));
  await menu.pick('New tab in group');
  await expect(tabs(ui)).toHaveCount(6);
  await expect(activeTab(ui).locator('..')).toHaveClass(/pinned/);
  await open(ui, `${site.url}/D`);
  await expect(activeTab(ui)).toContainText('D');
  await tabs(ui).last().click();
  await chips(ui).click();
  await expect.poll(() => line(ui)).toBe('[Work 3] C D');
  await app.close();

  const saved = JSON.parse(await readFile(path.join(userData, 'session.json'), 'utf8')).tabs as { pinned?: boolean; group?: { name: string } }[];
  expect(saved.map(({ pinned, group }) => [pinned === true, group?.name])).toEqual([[true, 'Work'], [true, 'Work'], [true, 'Work'], [false, undefined], [false, undefined]]);
  await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ startup: 'blank' }));
  const second = await launch();
  await expect.poll(() => line(second.ui)).toBe('[Work 3] New tab');
  const again = await catchMenu(second.app);
  await again.openOn(chips(second.ui));
  await again.pick('Unpin group');
  await expect(chips(second.ui).locator('[data-icon="folder"]')).toBeHidden();
  await expect(second.ui.locator('#tabs > .pinned')).toHaveCount(0);
});

test('Split View and links keep pinned folders whole', async ({ launch, site }) => {
  const { app, ui, menu } = await start(launch, site as never);
  await make(ui, menu, 'A', 'Work');
  await menu.choose(ui, 'B', 'Work');
  await menu.openOn(chips(ui));
  await menu.pick('Pin group');
  await named(ui, 'A').click();
  const page = await waitForPage(app, (url) => url.endsWith('/A'));
  await page.evaluate((url) => document.body.insertAdjacentHTML('beforeend', `<a href="${url}" target="_blank">next</a>`), `${site.url}/D`);
  await page.getByText('next').click();
  await expect.poll(() => line(ui)).toBe('[Work] A* B* D C D');
  await named(ui, 'A').click();
  await menu.choose(ui, 'C', 'Open in Split View');
  await expect.poll(() => line(ui)).toBe('[Work] A* C* B* D D');
  await expect(ui.locator('#tabs > .pinned')).toHaveCount(3);
});

test('groups work with tabs on the side, in both themes, also with hostile names', async ({ launch, site, userData }) => {
  await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ layout: 'side', theme: 'dark' }));
  const { ui, menu } = await start(launch, site as never);
  await make(ui, menu, 'A', '<img src=x onerror=alert(1)>');
  await expect(chips(ui)).toContainText('<img src=x onerror=alert(1)>');
  await expect(chips(ui).locator('img')).toHaveCount(0);
  await menu.choose(ui, 'B', '<img src=x onerror=alert(1)>');
  const strip = (await ui.locator('#tab-strip').boundingBox())!;
  const box = (await chips(ui).boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(strip.x + strip.width);
  await drag(ui, 'D', 'B', 0.4);
  await expect.poll(() => line(ui)).toBe('[<img src=x onerror=alert(1)>] A* D* B* C');
});

test('private windows have groups too and write nothing about them', async ({ launch, site, userData }) => {
  site.pages.set('/T', '<title>Confidential</title>');
  const { app, ui } = await launch();
  const hidden = await openPrivate(app, ui);
  await open(hidden, `${site.url}/T`);
  await expect(tabs(hidden)).toContainText('Confidential');
  const menu = await catchMenu(app);
  await make(hidden, menu, 'Confidential', 'Secret');
  await expect.poll(() => line(hidden)).toBe('[Secret] Confidential*');
  await app.close();
  expect(await readFile(path.join(userData, 'session.json'), 'utf8').catch(() => '')).not.toContain('Secret');
});

test('commands about unknown groups change nothing', async ({ launch, site }) => {
  const { ui, menu } = await start(launch, site as never, ['A', 'B']);
  await make(ui, menu, 'A', 'Work');
  await ui.evaluate(() => {
    const { mellow } = globalThis as unknown as { mellow: { send(command: unknown): void } };
    mellow.send({ type: 'toggle-group', id: 9999 });
    mellow.send({ type: 'group-menu', id: 9999, x: 1, y: 1 });
    mellow.send({ type: 'change-group', id: 9999, name: 'X', color: 'sky' });
    mellow.send({ type: 'move-tab', id: 9999, to: 0, group: 9999 });
  });
  await menu.openOn(named(ui, 'B'));
  await expect.poll(() => line(ui)).toBe('[Work] A* B');
});
