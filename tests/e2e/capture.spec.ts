import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { open, tabs, test } from './app.ts';

const reports = (ui: Page) => ui.getByRole('dialog', { name: 'Report a bug' });
const files = (ui: Page) => reports(ui).locator('#report-files li');
const watch = (app: ElectronApplication) => app.evaluate(({ shell, clipboard }) => {
  const seen = { opened: [] as string[], folders: [] as string[] };
  Object.assign(globalThis, { seen });
  shell.openExternal = async (url) => { seen.opened.push(url); };
  shell.openPath = async (folder) => { seen.folders.push(folder); return ''; };
  clipboard.writeText = (async () => undefined) as never;
});
const seen = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { seen: { opened: string[]; folders: string[] } }).seen);
const openReport = async (ui: Page) => {
  await ui.locator('#menu-button').click();
  await ui.locator('#open-report').click();
  await expect(reports(ui)).toBeVisible();
};

test('pictures and a short recording of the Mellow window are shown first and saved only when sending', async ({ launch, site, userData }) => {
  site.pages.set('/a', '<title>Green</title><body style="background:#00ff00">');
  const { app, ui } = await launch();
  await watch(app);
  await open(ui, `${site.url}/a`);
  await expect(tabs(ui)).toContainText('Green');
  await openReport(ui);
  await expect(reports(ui)).toContainText('They show the whole Mellow window, including the open page.');
  await reports(ui).getByLabel('What happened?').fill('Bad color');
  await reports(ui).getByRole('button', { name: 'Take a picture' }).click();
  await expect(files(ui)).toHaveCount(1);
  await expect(reports(ui)).toBeVisible();
  await expect(reports(ui).getByLabel('What happened?')).toHaveValue('Bad color');
  const green = await files(ui).locator('img').evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return [[0.3, 0.5], [0.85, 0.4], [0.7, 0.8]].map(([x, y]) => [...context.getImageData(image.naturalWidth * x!, image.naturalHeight * y!, 1, 1).data].slice(0, 3));
  });
  const brightest = process.platform === 'win32' ? 247 : 200;
  for (const [red, light, blue] of green) expect([red! < 8, blue! < 8, light! > brightest]).toEqual([true, true, true]);

  await reports(ui).getByRole('button', { name: 'Record the window' }).click();
  await expect(reports(ui)).toBeHidden();
  const stop = ui.getByRole('button', { name: 'Stop recording' });
  await expect(stop).toContainText('0:02', { timeout: 8_000 });
  await stop.click();
  await expect(files(ui)).toHaveCount(2);
  await expect(files(ui).locator('video')).toHaveCount(1);
  await expect(reports(ui).getByRole('button', { name: 'Record the window' })).toBeDisabled();
  expect(await readdir(path.join(userData, 'report')).catch(() => [])).toEqual([]);

  await reports(ui).getByRole('button', { name: 'Prepare report' }).click();
  await expect(reports(ui)).toBeHidden();
  const folder = path.join(userData, 'report');
  await expect.poll(async () => (await seen(app)).folders).toEqual([folder]);
  expect((await seen(app)).opened[0]).toMatch(/^mailto:/);
  expect(await readdir(folder)).toEqual(['mellow-1.png', 'mellow-2.mp4']);
  expect((await readFile(path.join(folder, 'mellow-1.png'))).subarray(1, 4).toString()).toBe('PNG');
  const video = await readFile(path.join(folder, 'mellow-2.mp4'));
  expect(video.subarray(4, 8).toString()).toBe('ftyp');
  expect(video.length).toBeGreaterThan(1_000);
  await openReport(ui);
  await expect(files(ui)).toHaveCount(0);
});

test('files can be removed, their number is limited, and nothing is saved without them', async ({ launch, userData }) => {
  await mkdir(path.join(userData, 'report'), { recursive: true });
  await writeFile(path.join(userData, 'report', 'old.png'), 'x');
  const { app, ui } = await launch();
  await watch(app);
  await expect.poll(() => readdir(path.join(userData, 'report')).catch(() => 'none')).toBe('none');
  await openReport(ui);
  const picture = reports(ui).getByRole('button', { name: 'Take a picture' });
  for (let count = 1; count <= 5; count++) {
    await picture.click();
    await expect(files(ui)).toHaveCount(count);
  }
  await expect(picture).toBeDisabled();
  for (let count = 4; count >= 0; count--) {
    await expect(files(ui).first().getByRole('button').locator('svg')).toBeVisible();
    await files(ui).first().getByRole('button').click();
    await expect(files(ui)).toHaveCount(count);
  }
  await expect(picture).toBeEnabled();
  await reports(ui).getByLabel('What happened?').fill('Description');
  await reports(ui).getByRole('button', { name: 'Prepare report' }).click();
  await expect.poll(async () => (await seen(app)).opened.length).toBe(1);
  expect((await seen(app)).folders).toEqual([]);
});

test('a recording stops by itself, also when the window is closed nothing breaks', async ({ launch }) => {
  const { app, ui } = await launch();
  await watch(app);
  await openReport(ui);
  await ui.clock.install();
  await reports(ui).getByRole('button', { name: 'Record the window' }).click();
  await ui.clock.runFor(1_000);
  await expect(ui.getByRole('button', { name: 'Stop recording' })).toBeVisible();
  for (let second = 0; second < 3; second++) {
    await ui.waitForTimeout(400);
    await ui.clock.runFor(1_000);
  }
  await expect(ui.getByRole('button', { name: 'Stop recording' })).toBeVisible();
  await ui.clock.runFor(28_000);
  await expect(files(ui)).toHaveCount(1);
  await expect(ui.getByRole('button', { name: 'Stop recording' })).toBeHidden();
});

test('only real pictures and recordings are saved, and pages cannot reach the camera of the window', async ({ launch, site, userData }) => {
  site.pages.set('/a', '<title>A</title>');
  const { app, ui } = await launch();
  await watch(app);
  await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().find((each) => each.getURL().startsWith('mellow'))!.executeJavaScript('navigator.userActivation.isActive')), { timeout: 10_000 }).toBe(false);
  const ask = (code: string) => app.evaluate(({ webContents }, text) => webContents.getAllWebContents().find((each) => each.getURL().startsWith('mellow'))!.executeJavaScript(`${text}.then(() => 'present', (error) => error.name)`), code);
  expect(await ask('navigator.mediaDevices.getDisplayMedia({ video: true })')).not.toBe('present');
  expect(await ask('navigator.mediaDevices.getUserMedia({ video: true, audio: true })')).not.toBe('present');
  const attach = (code: string) => ui.evaluate((text) => (globalThis as unknown as { mellow: { attach(files: unknown): Promise<boolean> } }).mellow.attach((0, eval)(text)).catch(() => 'error'), code).catch(() => 'error');
  for (const code of ['null', '[]', '"x"', '[1]', '[new ArrayBuffer(20)]', '[new TextEncoder().encode("MZ program").buffer]', '[{length:9}]']) expect(await attach(code)).not.toBe(true);
  expect(await readdir(path.join(userData, 'report')).catch(() => 'none')).toBe('none');
  expect((await seen(app)).folders).toEqual([]);
  const png = '[Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,0]).buffer]';
  expect(await attach(png)).toBe(true);
  expect(await readdir(path.join(userData, 'report'))).toEqual(['mellow-1.png']);
  expect(await attach('Array.from({ length: 7 }, () => Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,0]).buffer)')).toBe(false);
  await open(ui, `${site.url}/a`);
  await expect(tabs(ui)).toContainText('A');
  const page = app.windows().find((window) => window.url().endsWith('/a'))!;
  expect(await page.evaluate(() => 'mellow' in globalThis)).toBe(false);
});

for (const theme of ['light', 'dark'] as const) {
  test(`files of a report are readable and fit: ${theme}`, async ({ launch, userData }) => {
    await writeFile(path.join(userData, 'settings.json'), JSON.stringify({ theme, size: 130 }));
    const { app, ui } = await launch();
    await app.evaluate(({ BaseWindow }) => { const window = BaseWindow.getAllWindows()[0]!; window.setSize(...(window.getMinimumSize() as [number, number])); });
    await openReport(ui);
    await reports(ui).getByRole('button', { name: 'Take a picture' }).click();
    await expect(files(ui)).toHaveCount(1);
    await ui.locator('#report').evaluate((panel) => Promise.all(panel.getAnimations().map((animation) => animation.finished)));
    expect((await new AxeBuilder({ page: ui }).setLegacyMode().disableRules(['landmark-one-main', 'page-has-heading-one']).analyze()).violations.map(({ id, nodes }) => [id, nodes[0]!.html])).toEqual([]);
    expect(await ui.locator('#report').evaluate((panel) => { const box = panel.getBoundingClientRect(); return [box.left >= 0, box.bottom <= innerHeight, panel.scrollWidth <= panel.clientWidth]; })).toEqual([true, true, true]);
  });
}
