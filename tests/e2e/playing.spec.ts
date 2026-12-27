import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import type http from 'node:http';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { activeTab, open, openPrivate, tabs, test, waitForPage } from './app.ts';

const rate = 8_000;
const samples = Buffer.from(Array.from({ length: rate }, (_value, index) => 128 + Math.round(3 * Math.sin((index * 2 * Math.PI * 440) / rate))));
const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + samples.length, 4);
header.write('WAVEfmt ', 8);
[[16, 16, 4], [1, 20, 2], [1, 22, 2], [rate, 24, 4], [rate, 28, 4], [1, 32, 2], [8, 34, 2]].forEach(([value, at, size]) => header.writeUIntLE(value!, at!, size!));
header.write('data', 36);
header.writeUInt32LE(samples.length, 40);
const sound: http.RequestListener = (_request, response) => response.writeHead(200, { 'content-type': 'audio/wav' }).end(Buffer.concat([header, samples]));
const song = '<audio src="/tone.wav" loop autoplay></audio>';
const tone = '<script>const a = new AudioContext(), g = a.createGain(), o = a.createOscillator(); g.gain.value = 0.004; o.connect(g).connect(a.destination); o.start();</script>';
const page = (title: string, body = '') => `<!doctype html><title>${title}</title><h1>${title}</h1>${body}`;

const button = (ui: Page) => ui.locator('#playing-button');
const panel = (ui: Page) => ui.getByRole('dialog', { name: 'Now playing' });
const rows = (ui: Page) => panel(ui).locator('li');
const act = (ui: Page, name: string) => panel(ui).getByRole('button', { name, exact: true });
const isPaused = (view: Page) => view.evaluate(() => document.querySelector('audio')!.paused);
const violations = async (ui: Page) => (await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)]);
const told = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { told?: string[] }).told ?? []);
const listen = (app: ElectronApplication) => app.evaluate(({ dialog }) => {
  const state = globalThis as unknown as { told: string[] };
  state.told = [];
  dialog.showMessageBox = (async (_window: unknown, { message }: Electron.MessageBoxOptions) => { state.told.push(message); return { response: 0, checkboxChecked: false }; }) as typeof dialog.showMessageBox;
});

async function next(ui: Page, url: string, title: string): Promise<void> {
  await ui.getByRole('button', { name: 'New tab', exact: true }).last().click();
  await open(ui, url);
  await expect(activeTab(ui)).toHaveText(title);
}

test('what plays in another tab can be paused, resumed, muted and opened', async ({ launch, site }) => {
  site.pages.set('/tone.wav', sound);
  site.pages.set('/music', page('Music', song));
  site.pages.set('/text', page('Text'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/music`);
  const music = await waitForPage(app, (url) => url.endsWith('/music'));
  await expect(ui.locator('#tabs .sound')).toBeVisible();
  await expect(button(ui)).toBeHidden();
  await next(ui, `${site.url}/text`, 'Text');
  await expect(button(ui)).toHaveAccessibleName('Now playing');
  await button(ui).click();
  await expect(rows(ui)).toHaveCount(1);
  await expect(rows(ui)).toContainText('Music');

  await act(ui, 'Pause: Music').focus();
  await ui.keyboard.press('Enter');
  await expect.poll(() => isPaused(music)).toBe(true);
  await expect(act(ui, 'Resume: Music')).toBeFocused();
  await expect(ui.locator('#tabs .sound').first()).toBeHidden({ timeout: 10_000 });
  await expect(rows(ui)).toHaveCount(1);
  await ui.keyboard.press('Enter');
  await expect.poll(() => isPaused(music)).toBe(false);
  await expect(act(ui, 'Pause: Music')).toBeFocused();
  for (const paused of [true, false]) {
    await ui.keyboard.press('Enter');
    await expect.poll(() => isPaused(music)).toBe(paused);
    await expect(act(ui, paused ? 'Resume: Music' : 'Pause: Music')).toBeFocused();
  }

  await act(ui, 'Mute tab: Music').click();
  await expect(act(ui, 'Unmute tab: Music')).toBeVisible();
  expect(await isPaused(music)).toBe(false);
  await ui.waitForTimeout(3_000);
  await expect(rows(ui)).toHaveCount(1);
  await act(ui, 'Unmute tab: Music').click();

  await rows(ui).locator('.open').click();
  await expect(panel(ui)).toBeHidden();
  await expect(activeTab(ui)).toHaveText('Music');
  await expect(button(ui)).toBeHidden();
});

test('the middle of a playing tab always opens it, however narrow it is', async ({ launch, site }) => {
  site.pages.set('/tone.wav', sound);
  site.pages.set('/music', page('Music', song));
  site.pages.set('/text', page('Text'));
  const { ui } = await launch();
  await open(ui, `${site.url}/music`);
  await expect(ui.locator('#tabs .sound')).toBeVisible();
  await next(ui, `${site.url}/text`, 'Text');
  await expect(ui.locator('#tabs .sound').first()).toBeVisible();
  const covered = await tabs(ui).first().evaluate((item) => {
    const wrong: number[] = [];
    for (let width = 36; width <= 190; width += 2) {
      Object.assign(item.style, { width: `${width}px`, flex: 'none' });
      const { left, top, height } = item.getBoundingClientRect();
      if (!document.elementFromPoint(left + width / 2, top + height / 2)?.closest('.tab')) wrong.push(width);
    }
    return wrong;
  });
  expect(covered).toEqual([]);
});

test('sound from another space and from a frame is listed and stops', async ({ launch, site }) => {
  site.pages.set('/tone.wav', sound);
  site.pages.set('/frame', page('Frame', song));
  site.pages.set('/radio', page('Radio', `<iframe src="${site.url.replace('127.0.0.1', 'localhost')}/frame" allow="autoplay"></iframe>`));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/radio`);
  await expect(ui.locator('#tabs .sound')).toBeVisible();
  await ui.evaluate(() => mellow.send({ type: 'add-space', name: 'School', color: 'sage' }));
  await expect(ui.locator('#space-button')).toHaveAccessibleName('Space: School');
  await button(ui).click();
  await expect(rows(ui)).toContainText('Main');
  await act(ui, 'Pause: Radio').click();
  await expect(act(ui, 'Resume: Radio')).toBeVisible();
  const radio = await waitForPage(app, (url) => url.endsWith('/radio'));
  const frame = radio.frames().find((each) => each.url().endsWith('/frame'))!;
  expect(await frame.evaluate(() => document.querySelector('audio')!.paused)).toBe(true);
  await rows(ui).locator('.open').click();
  await expect(activeTab(ui)).toHaveText('Radio');
  await expect(ui.locator('#space-button')).toHaveAccessibleName('Space: Main');
});

test('a paused tab leaves the list when it opens another page, and the page cannot see how it was paused', async ({ launch, site }) => {
  site.pages.set('/tone.wav', sound);
  site.pages.set('/music', page('Music', `${song}<video id="quiet" src="/tone.wav" loop autoplay muted></video>`));
  site.pages.set('/text', page('Text'));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/music`);
  const music = await waitForPage(app, (url) => url.endsWith('/music'));
  await expect(ui.locator('#tabs .sound')).toBeVisible();
  const before = await music.evaluate(() => Object.getOwnPropertyNames(globalThis).length);
  await next(ui, `${site.url}/text`, 'Text');
  await button(ui).click();
  await act(ui, 'Pause: Music').click();
  await expect(act(ui, 'Resume: Music')).toBeVisible();
  expect(await music.evaluate(() => Object.getOwnPropertyNames(globalThis).length)).toBe(before);
  expect(await music.evaluate(() => document.querySelector<HTMLVideoElement>('#quiet')!.paused)).toBe(false);
  await music.evaluate((url) => { location.href = url; }, `${site.url}/text`);
  await expect(rows(ui)).toHaveCount(0);
  await expect(panel(ui)).toContainText('Nothing is playing now.');
  await ui.keyboard.press('Escape');
  await expect(button(ui)).toBeHidden();
});

test('sound that cannot be paused is explained and can be muted', async ({ launch, site }) => {
  site.pages.set('/game', page('Game', tone));
  site.pages.set('/text', page('Text'));
  const { app, ui } = await launch();
  await listen(app);
  await open(ui, `${site.url}/game`);
  await expect(ui.locator('#tabs .sound')).toBeVisible();
  await next(ui, `${site.url}/text`, 'Text');
  await button(ui).click();
  await act(ui, 'Pause: Game').click();
  await expect.poll(() => told(app)).toEqual(['This tab cannot be paused']);
  await act(ui, 'Mute tab: Game').click();
  await expect(act(ui, 'Unmute tab: Game')).toBeVisible();
});

test('private windows list only their own sound', async ({ launch, site }) => {
  site.pages.set('/tone.wav', sound);
  for (const name of ['plain', 'confidential']) site.pages.set(`/${name}`, page(name, song));
  const { app, ui } = await launch();
  await open(ui, `${site.url}/plain`);
  await expect(ui.locator('#tabs .sound')).toBeVisible();
  const secret = await openPrivate(app, ui);
  await open(secret, `${site.url}/confidential`);
  await expect(secret.locator('#tabs .sound')).toBeVisible();
  await next(secret, `${site.url}/none`, `${site.url}/none`);
  await button(secret).click();
  await expect(rows(secret)).toHaveCount(1);
  await expect(rows(secret)).toContainText('confidential');
  const id = Number(await tabs(ui).first().getAttribute('data-id'));
  await secret.evaluate((other) => mellow.send({ type: 'hold-tab', id: other }), id);
  await secret.waitForTimeout(300);
  expect(await isPaused(await waitForPage(app, (url) => url.endsWith('/plain')))).toBe(false);
});

for (const [theme, layout] of [['light', 'top'], ['dark', 'side']] as const) {
  test(`the list of sounds is accessible in the ${theme} theme with tabs on the ${layout}, also with a hostile name`, async ({ launch, site, userData }) => {
    const hostile = '<img src=x onerror=alert(1)>'.repeat(6);
    site.pages.set('/tone.wav', sound);
    site.pages.set('/music', page(hostile.replaceAll('<', '&lt;'), song));
    site.pages.set('/text', page('Text'));
    await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ theme, layout }));
    const { ui } = await launch();
    await open(ui, `${site.url}/music`);
    await expect(ui.locator('#tabs .sound')).toBeVisible();
    await next(ui, `${site.url}/text`, 'Text');
    await button(ui).click();
    await expect(rows(ui).locator('.title')).toHaveText(hostile);
    await expect(ui.locator('#playing img[src="x"]')).toHaveCount(0);
    expect(await violations(ui)).toEqual([]);
    const [outer, inner] = [(await panel(ui).boundingBox())!, (await act(ui, `Mute tab: ${hostile}`).boundingBox())!];
    expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
    const { width, height } = await ui.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    expect(outer.x).toBeGreaterThanOrEqual(0);
    expect(outer.x + outer.width).toBeLessThanOrEqual(width);
    expect(outer.y + outer.height).toBeLessThanOrEqual(height);
  });
}
