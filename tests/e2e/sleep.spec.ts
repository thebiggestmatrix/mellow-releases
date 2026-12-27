import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { activeTab, address, open, tabs, test, waitForPage } from './app.ts';

const page = (title: string, body = '') => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${body}`;
const shortNaps = (app: ElectronApplication, delay = 400) => app.evaluate((_electron, wait) => {
  const original = globalThis.setTimeout;
  globalThis.setTimeout = ((run: () => void, time: number, ...rest: []) => original(run, time === 30 * 60_000 ? wait : time, ...rest)) as typeof setTimeout;
}, delay);
const asleep = (ui: Page) => ui.locator('#tabs img[src="logo/sleeping-tab.svg"]:visible');
const alive = (app: ElectronApplication, part: string) => app.evaluate(({ webContents }, text) => webContents.getAllWebContents().filter((contents) => contents.getURL().includes(text)).length, part);
const newTab = (ui: Page) => ui.locator('#new-tab').click();

async function visit(ui: Page, url: string, title: string): Promise<void> {
  await open(ui, url);
  await expect(activeTab(ui)).toHaveText(title);
}

test('an unused tab falls asleep, frees its process and wakes with its history, form and scroll', async ({ launch, site }) => {
  site.pages.set('/1', page('One'));
  site.pages.set('/2', page('Form', '<form><textarea name="t"></textarea><input type="password" name="p"></form><div style="height:4000px"></div>'));
  const { app, ui } = await launch();
  await shortNaps(app, 6500);
  await visit(ui, `${site.url}/1`, 'One');
  await visit(ui, `${site.url}/2`, 'Form');
  const form = await waitForPage(app, (url) => url.endsWith('/2'));
  await form.locator('textarea').pressSequentially('note');
  await form.locator('input').pressSequentially('password');
  await form.evaluate(() => scrollTo(0, 900));
  const pid = await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((contents) => contents.getURL().endsWith('/2'))!.getOSProcessId());
  await newTab(ui);
  await expect(asleep(ui)).toHaveCount(0);
  await expect(asleep(ui)).toHaveCount(1, { timeout: 9000 });
  await expect(tabs(ui).first().getByRole('button', { name: 'Sleeping tab Form' })).toBeVisible();
  expect(await alive(app, '/2')).toBe(0);
  await expect.poll(() => { try { process.kill(pid, 0); return 'runs'; } catch { return 'gone'; } }).toBe('gone');

  await tabs(ui).first().locator('.tab').click();
  await expect(asleep(ui)).toHaveCount(0);
  await expect(activeTab(ui)).toHaveText('Form');
  const woken = await waitForPage(app, (url) => url.endsWith('/2'));
  await expect(woken.locator('textarea')).toHaveValue('note');
  await expect(woken.locator('input')).toHaveValue('');
  await expect.poll(() => woken.evaluate(() => Math.round(scrollY))).toBe(900);
  await ui.getByRole('button', { name: 'Back' }).click();
  await expect(activeTab(ui)).toHaveText('One');
});

test('tabs with sound, unsaved work, a download or camera consent stay awake', async ({ launch, site }) => {
  const sound = `<audio loop src="data:audio/wav;base64,${wav()}"></audio>`;
  site.pages.set('/sound', page('Sound', sound));
  site.pages.set('/work', page('Work', '<input><script>addEventListener("beforeunload", (event) => event.preventDefault())</script>'));
  site.pages.set('/file', (_request, response) => { response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': '900000', 'content-disposition': 'attachment; filename=a.bin' }); response.write(Buffer.alloc(1000)); });
  site.pages.set('/downloading', page('Downloading', '<a href="/file">a</a>'));
  site.pages.set('/call', page('Call'));
  site.pages.set('/ordinary', page('Ordinary'));
  const { app, ui } = await launch({ args: ['--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
    dialog.showMessageBoxSync = (() => 0) as unknown as typeof dialog.showMessageBoxSync;
  });
  const prepare: Record<string, (target: Page) => Promise<unknown>> = {
    sound: async (target) => {
      await target.evaluate(() => document.querySelector('audio')!.play());
      await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().some((contents) => contents.isCurrentlyAudible()))).toBe(true);
    },
    work: async (target) => { await target.click('input'); await target.keyboard.type('a'); },
    downloading: (target) => target.click('a'),
    call: (target) => target.evaluate(() => navigator.mediaDevices.getUserMedia({ video: true }).then(() => 1)),
    ordinary: async () => undefined,
  };
  const titles = ['Sound', 'Work', 'Downloading', 'Call', 'Ordinary'];
  for (const [index, [name, act]] of Object.entries(prepare).entries()) {
    if (index) await newTab(ui);
    await visit(ui, `${site.url}/${name}`, titles[index]!);
    await act(await waitForPage(app, (url) => url.endsWith(`/${name}`)));
  }
  await shortNaps(app);
  await newTab(ui);
  for (let index = 0; index < 5; index++) await tabs(ui).nth(index).locator('.tab').click();
  await tabs(ui).nth(5).locator('.tab').click();
  await expect(asleep(ui)).toHaveCount(1);
  await ui.waitForTimeout(1500);
  await expect(tabs(ui).filter({ has: ui.locator('img[src="logo/sleeping-tab.svg"]:visible') })).toHaveText(['Ordinary']);
  for (const name of ['/sound', '/work', '/downloading', '/call']) expect(await alive(app, name)).toBe(1);
  expect(await alive(app, '/ordinary')).toBe(0);
});

test('restored tabs start asleep, the active tab never sleeps and a page sent by form is not sent twice', async ({ launch, site }) => {
  let posts = 0;
  site.pages.set('/', page('Purchase', '<form method="post" action="/order"><button>Order</button></form>'));
  site.pages.set('/order', (request, response) => {
    if (request.method === 'POST') posts++;
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(page('Ordered'));
  });
  const first = await launch();
  await shortNaps(first.app);
  await visit(first.ui, site.url, 'Purchase');
  await (await waitForPage(first.app, (url) => url.startsWith(site.url))).click('button');
  await expect(activeTab(first.ui)).toHaveText('Ordered');
  await first.ui.waitForTimeout(900);
  await expect(asleep(first.ui)).toHaveCount(0);
  await newTab(first.ui);
  await expect(asleep(first.ui)).toHaveCount(1);
  await tabs(first.ui).first().locator('.tab').click();
  await expect(asleep(first.ui)).toHaveCount(0);
  await first.ui.waitForTimeout(500);
  expect(posts).toBe(1);
  await expect(address(first.ui)).toHaveValue(`${site.url}/order`);
  await expect(activeTab(first.ui)).toHaveText('Ordered');
  await expect(first.ui.locator('#error')).toBeHidden();
  await newTab(first.ui);
  await visit(first.ui, site.url, 'Purchase');
  await first.app.close();
  const second = await launch();
  await expect(asleep(second.ui)).toHaveCount(1);
  await expect(activeTab(second.ui)).toHaveText('Purchase');
});

function wav(): string {
  const samples = 8000;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + samples * 2, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22); buffer.writeUInt32LE(samples, 24); buffer.writeUInt32LE(samples * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) buffer.writeInt16LE(Math.round(Math.sin(i / 3) * 2000), 44 + i * 2);
  return buffer.toString('base64');
}
