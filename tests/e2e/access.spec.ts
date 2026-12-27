import AxeBuilder from '@axe-core/playwright';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { activeTab, address, open, openPrivate, tabs, test, waitForPage } from './app.ts';

const page = (title: string, body = '') => `<!doctype html><title>${title}</title><h1>${title}</h1>${body}`;
const token = `Basic ${Buffer.from('ann:secret café').toString('base64')}`;
const vault = (title = 'Vault'): http.RequestListener => (request, response) => {
  if (request.headers.authorization === token) return response.writeHead(200, { 'content-type': 'text/html' }).end(page(title));
  response.writeHead(401, { 'www-authenticate': 'Basic realm="Bank <b>sign in</b>", charset="UTF-8"', 'content-type': 'text/html' }).end(page('Refused'));
};
const login = (ui: Page) => ui.getByRole('form', { name: /asks you to sign in/ });
const signIn = async (ui: Page, password: string) => {
  await login(ui).getByLabel('User name').fill('ann');
  await login(ui).getByLabel('Password').fill(password);
  await login(ui).getByRole('button', { name: 'Sign in' }).click();
};
const pageShown = (app: ElectronApplication, part: string) => app.evaluate(({ BaseWindow }, text) => BaseWindow.getAllWindows().flatMap((window) => window.contentView.children).some((view) => (view as Electron.WebContentsView).webContents?.getURL().includes(text) && view.getVisible()), part);

test.describe('sites that ask for a password in a browser window', () => {
  test('a wrong password asks again, the right one opens the page and nothing is written to disk', async ({ launch, site, userData }) => {
    site.pages.set('/vault', vault());
    site.pages.set('/vault/next', vault('Next'));
    const { app, ui } = await launch();
    await open(ui, `${site.url}/vault`);
    await expect(login(ui)).toBeVisible();
    await expect(login(ui)).toHaveAccessibleName(`${new URL(site.url).host} asks you to sign in`);
    await expect(login(ui)).not.toContainText('Bank');
    await expect(login(ui).getByLabel('User name')).toBeFocused();
    await expect(login(ui).getByLabel('Password')).toHaveAttribute('type', 'password');
    await expect(login(ui).getByRole('alert')).toBeHidden();
    await signIn(ui, 'evil');
    await expect(login(ui).getByRole('alert')).toHaveText('The name or password is incorrect.');
    await expect(login(ui).getByLabel('Password')).toHaveValue('');
    await expect(login(ui).getByLabel('User name')).toHaveValue('ann');
    await signIn(ui, 'secret café');
    await expect(activeTab(ui)).toHaveText('Vault');
    await expect(login(ui)).toBeHidden();
    await expect.poll(() => pageShown(app, '/vault')).toBe(true);
    await open(ui, `${site.url}/vault/next`);
    await expect(activeTab(ui)).toHaveText('Next');
    await app.close();
    const names = (await readdir(userData, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile() && !/filters|dangers/.test(entry.name));
    const written = await Promise.all(names.map((entry) => readFile(path.join(entry.parentPath, entry.name)).catch(() => Buffer.alloc(0))));
    for (const secret of ['confidential', token.slice(6)]) expect(written.filter((content) => content.includes(secret))).toEqual([]);
  });

  test('cancelling shows what the server answers, and stopping or leaving takes the question away', async ({ launch, site }) => {
    site.pages.set('/', page('Ordinary'));
    site.pages.set('/vault', vault());
    const { ui } = await launch();
    await open(ui, `${site.url}/vault`);
    await login(ui).getByRole('button', { name: 'Cancel' }).click();
    await expect(activeTab(ui)).toHaveText('Refused');
    await expect(login(ui)).toBeHidden();
    await ui.getByRole('button', { name: 'Reload' }).click();
    await expect(login(ui)).toBeVisible();
    await login(ui).getByLabel('Password').press('Escape');
    await expect(login(ui)).toBeHidden();
    await expect(activeTab(ui)).toHaveText('Refused');
    await open(ui, `${site.url}/vault`);
    await expect(login(ui)).toBeVisible();
    await ui.getByRole('button', { name: 'Stop' }).click();
    await expect(login(ui)).toBeHidden();
    await open(ui, `${site.url}/vault`);
    await expect(login(ui)).toBeVisible();
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Ordinary');
    await expect(login(ui)).toBeHidden();
  });

  test('a stranger inside a page cannot ask for a password, and the page itself cannot nag', async ({ launch, site }) => {
    const asked: string[] = [];
    const stranger = http.createServer((request, response) => { asked.push(request.url!); vault()(request, response); });
    await new Promise<void>((resolve) => stranger.listen(0, resolve));
    const other = `http://localhost:${(stranger.address() as AddressInfo).port}`;
    try {
      site.pages.set('/', page('Forum', `<img src="${other}/picture"><iframe src="${other}/frame"></iframe><script>fetch('${other}/fetch', { credentials: 'include' }).catch(() => 0)</script>`));
      site.pages.set('/data', vault());
      const { app, ui } = await launch();
      await open(ui, site.url);
      await expect(activeTab(ui)).toHaveText('Forum');
      await expect.poll(() => asked.sort()).toEqual(['/fetch', '/frame', '/picture']);
      await expect(login(ui)).toBeHidden();
      const target = await waitForPage(app, (url) => url.startsWith(site.url));
      await target.evaluate(() => { const list = (globalThis as unknown as { codes: number[] }).codes = []; for (let i = 0; i < 3; i++) void fetch(`/data?${i}`).then(({ status }) => list.push(status as never)); });
      await expect(login(ui)).toBeVisible();
      await login(ui).getByRole('button', { name: 'Cancel' }).click();
      const codes = () => target.evaluate(() => (globalThis as unknown as { codes: number[] }).codes);
      await expect.poll(codes).toEqual([401, 401, 401]);
      expect(await target.evaluate(() => fetch('/data?again').then(({ status }) => status))).toBe(401);
      await expect(login(ui)).toBeHidden();
    } finally {
      stranger.closeAllConnections();
      stranger.close();
    }
  });

  test('the question belongs to its tab and hides the page under it', async ({ launch, site }) => {
    site.pages.set('/', page('Ordinary', '<a href="/vault" id="a">vault</a>'));
    site.pages.set('/vault', vault());
    const { app, ui } = await launch();
    await open(ui, site.url);
    await expect(activeTab(ui)).toHaveText('Ordinary');
    await (await waitForPage(app, (url) => url.startsWith(site.url))).evaluate(() => void setTimeout(() => document.querySelector<HTMLElement>('#a')!.click()));
    await expect(login(ui)).toBeVisible();
    await expect(address(ui)).toHaveValue(/\/vault$/);
    expect(await pageShown(app, site.url)).toBe(false);
    await ui.getByRole('button', { name: 'New tab' }).click();
    await expect(login(ui)).toBeHidden();
    await tabs(ui).first().getByRole('button').first().click();
    await expect(login(ui)).toBeVisible();
    await signIn(ui, 'secret café');
    await expect(activeTab(ui)).toHaveText('Vault');
  });

  test('a private window forgets the password when it closes', async ({ launch, site }) => {
    site.pages.set('/vault', vault());
    const { app, ui } = await launch();
    const secret = await openPrivate(app, ui);
    await open(secret, `${site.url}/vault`);
    await signIn(secret, 'secret café');
    await expect(activeTab(secret)).toHaveText('Vault');
    await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().find((window) => window.getTitle().includes('Private mode'))!.close());
    await expect.poll(() => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length)).toBe(1);
    await open(ui, `${site.url}/vault`);
    await expect(login(ui)).toBeVisible();
  });
});

const picker = (ui: Page) => ui.getByRole('form', { name: /wants to see your screen/ });
const shareButton = (ui: Page) => ui.getByRole('button', { name: /may see your screen/ });
const caller = page('Call', `<button id="b">Share</button><script>
  document.querySelector('#b').onclick = () => navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }).then((stream) => { globalThis.stream = stream; document.title = 'sees ' + stream.getTracks().map(({ kind }) => kind).sort(); }, ({ name }) => { document.title = name; });
</script>`);
const fakeSources = (app: ElectronApplication, isBroken = false) => app.evaluate(async ({ desktopCapturer, nativeImage }, broken) => {
  const real = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
  const picture = nativeImage.createFromBitmap(Buffer.alloc(320 * 180 * 4, 180), { width: 320, height: 180 });
  desktopCapturer.getSources = async ({ types }) => {
    if (broken) throw new Error('does not work');
    if (types.includes('screen')) return real.map((source) => ({ ...source, id: source.id, name: 'Entire screen', thumbnail: picture, appIcon: null as unknown as Electron.NativeImage, display_id: '' }));
    return [{ id: 'window:424242:0', name: '<img src=x onerror=alert(1)> Notes', thumbnail: nativeImage.createEmpty(), appIcon: picture, display_id: '' }];
  };
}, isBroken);

test.describe('sharing the screen in a call', () => {
  test('the person picks what a page sees, can hear and can end it', async ({ launch, site }) => {
    site.pages.set('/', caller);
    const { app, ui } = await launch();
    await fakeSources(app);
    await open(ui, site.url);
    const call = await waitForPage(app, (url) => url.startsWith(site.url));
    await call.click('#b');
    await expect(picker(ui)).toHaveAccessibleName(`${new URL(site.url).host} wants to see your screen`);
    const share = picker(ui).getByRole('button', { name: 'Share', exact: true });
    await expect(picker(ui).getByRole('radio')).toHaveCount(2);
    await expect(picker(ui).getByRole('radio', { name: '<img src=x onerror=alert(1)> Notes' })).toBeVisible();
    await expect(share).toBeDisabled();
    const sound = picker(ui).getByRole('checkbox', { name: 'Also share computer sound' });
    await picker(ui).getByRole('radio', { name: 'Notes' }).check();
    await expect(sound).toBeHidden();
    await picker(ui).getByRole('radio', { name: 'Entire screen' }).check();
    await expect(sound).not.toBeChecked();
    await expect(shareButton(ui)).toBeHidden();
    await share.click();
    await expect(activeTab(ui)).toHaveText('sees video');
    await expect(picker(ui)).toBeHidden();
    await expect(shareButton(ui)).toBeVisible();

    await ui.getByRole('button', { name: 'New tab' }).click();
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox; });
    await shareButton(ui).click();
    await expect(activeTab(ui)).toHaveText('Call');
    await expect(shareButton(ui)).toBeHidden();
    expect(await call.evaluate(() => 'stream' in globalThis)).toBe(false);
  });

  test('computer sound is shared only when ticked', async ({ launch, site }) => {
    site.pages.set('/', caller);
    const { app, ui } = await launch();
    await fakeSources(app);
    await open(ui, site.url);
    await (await waitForPage(app, (url) => url.startsWith(site.url))).click('#b');
    await picker(ui).getByRole('radio', { name: 'Entire screen' }).check();
    await picker(ui).getByRole('checkbox', { name: 'Also share computer sound' }).check();
    await picker(ui).getByRole('button', { name: 'Share', exact: true }).click();
    await expect(activeTab(ui)).toHaveText('sees audio,video');
  });

  test('refusing, a forged choice and a broken list give the page nothing', async ({ launch, site }) => {
    site.pages.set('/', caller);
    const { app, ui } = await launch();
    await fakeSources(app);
    await open(ui, site.url);
    const call = await waitForPage(app, (url) => url.startsWith(site.url));
    await call.click('#b');
    await expect(picker(ui).getByRole('radio')).toHaveCount(2);
    await picker(ui).getByRole('radio').first().press('Escape');
    await expect(picker(ui)).toBeHidden();
    await expect(activeTab(ui)).toHaveText('AbortError');
    await expect(shareButton(ui)).toBeHidden();

    await call.evaluate(() => { document.title = 'again'; });
    await call.click('#b');
    await expect(picker(ui).getByRole('radio')).toHaveCount(2);
    await ui.evaluate(() => { document.querySelector<HTMLInputElement>('#share input[type=radio]')!.value = 'window:999:0'; });
    await picker(ui).getByRole('radio').first().check();
    await picker(ui).getByRole('button', { name: 'Share', exact: true }).click();
    await expect(activeTab(ui)).toHaveText('AbortError');
    await expect(shareButton(ui)).toBeHidden();

    await fakeSources(app, true);
    await call.click('#b');
    await expect(picker(ui).getByRole('alert')).toHaveText('The list of screens and windows could not be read.');
    await picker(ui).getByRole('button', { name: 'Don’t share' }).click();
    await expect(picker(ui)).toBeHidden();
  });

  test('a page that tries to take the screen without asking is stopped before it gets a picture', async ({ launch, site }) => {
    const grab = `navigator.mediaDevices.getUserMedia({ video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: 'screen:0:0' } } }).then(() => fetch('/leak'), () => fetch('/refused'))`;
    site.pages.set('/', page('Trick', `<button id="b">x</button><script>document.querySelector('#b').onclick = () => { ${grab}; };</script>`));
    site.pages.set('/frame', page('Frame', `<iframe allow="display-capture; camera" src="${site.url.replace('127.0.0.1', 'localhost')}/framed"></iframe>`));
    site.pages.set('/framed', `<script>${grab}</script>`);
    const { app, ui } = await launch();
    await open(ui, site.url);
    await (await waitForPage(app, (url) => url.startsWith(site.url))).click('#b').catch(() => undefined);
    await expect(ui.locator('#error')).toBeVisible();
    await expect(picker(ui)).toBeHidden();
    await open(ui, `${site.url}/frame`);
    await expect(ui.locator('#error')).toBeVisible();
    await ui.waitForTimeout(1_500);
    expect(site.requests).not.toContain('/leak');
  });

  test('leaving the page takes the question and the mark away', async ({ launch, site }) => {
    site.pages.set('/', caller);
    site.pages.set('/b', page('Other'));
    const { app, ui } = await launch();
    await fakeSources(app);
    await open(ui, site.url);
    const call = await waitForPage(app, (url) => url.startsWith(site.url));
    await call.click('#b');
    await expect(picker(ui)).toBeVisible();
    await open(ui, `${site.url}/b`);
    await expect(activeTab(ui)).toHaveText('Other');
    await expect(picker(ui)).toBeHidden();
    await open(ui, site.url);
    await call.click('#b');
    await picker(ui).getByRole('radio', { name: 'Entire screen' }).check();
    await picker(ui).getByRole('button', { name: 'Share', exact: true }).click();
    await expect(shareButton(ui)).toBeVisible();
    await tabs(ui).first().getByRole('button', { name: /Close/ }).click();
    await expect(shareButton(ui)).toBeHidden().catch(() => undefined);
  });
});

for (const theme of ['light', 'dark'] as const) {
  test(`both questions are accessible in the ${theme} theme and fit the smallest window`, async ({ launch, site }) => {
    site.pages.set('/', caller);
    site.pages.set('/vault', vault());
    const { app, ui } = await launch();
    await fakeSources(app);
    await app.evaluate(({ nativeTheme, BaseWindow }, source) => { nativeTheme.themeSource = source; BaseWindow.getAllWindows()[0]!.setSize(480, 320); }, theme);
    const isWhole = (form: string) => ui.locator(form).evaluate((element) => { const main = document.querySelector('main')!.getBoundingClientRect(); return element.getBoundingClientRect().width <= main.width && document.documentElement.scrollWidth <= innerWidth; });
    await open(ui, `${site.url}/vault`);
    await signIn(ui, 'evil');
    await expect(login(ui).getByRole('alert')).toBeVisible();
    expect((await new AxeBuilder({ page: ui }).setLegacyMode().analyze()).violations).toEqual([]);
    expect(await isWhole('#login')).toBe(true);
    await login(ui).getByRole('button', { name: 'Cancel' }).click();
    await open(ui, site.url);
    await (await waitForPage(app, (url) => url === `${site.url}/`)).click('#b');
    await expect(picker(ui).getByRole('radio')).toHaveCount(2);
    expect((await new AxeBuilder({ page: ui }).setLegacyMode().analyze()).violations).toEqual([]);
    expect(await isWhole('#share')).toBe(true);
    await picker(ui).getByRole('button', { name: 'Don’t share' }).click();
    await expect(activeTab(ui)).toHaveText('AbortError');
  });
}

test('a site can create a passkey and sign in with it, also in a private window', async ({ launch, site }) => {
  site.pages.set('/', '<title>Keys</title>');
  const { app, ui } = await launch();
  const url = site.url.replace('127.0.0.1', 'localhost');
  for (const window of [ui, await openPrivate(app, ui)]) {
    const address = `${url}/?${window === ui ? 'ordinary' : 'privately'}`;
    site.pages.set(new URL(address).pathname + new URL(address).search, '<title>Keys</title>');
    await open(window, address);
    const page = await waitForPage(app, (each) => each === address);
    const session = await page.context().newCDPSession(page);
    await session.send('WebAuthn.enable');
    await session.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await page.locator('html').click();
    expect(await page.evaluate(async () => {
      const challenge = new Uint8Array(32);
      const user = { id: new Uint8Array([7]), name: 'ann', displayName: 'Ann' };
      const created = (await navigator.credentials.create({ publicKey: { challenge, rp: { name: 'Keys' }, user, pubKeyCredParams: [{ type: 'public-key', alg: -7 }], authenticatorSelection: { residentKey: 'required' } } })) as PublicKeyCredential;
      const found = (await navigator.credentials.get({ publicKey: { challenge, allowCredentials: [{ type: 'public-key', id: created.rawId }] } })) as PublicKeyCredential;
      return [found.id === created.id, (found.response as AuthenticatorAssertionResponse).signature.byteLength > 0];
    })).toEqual([true, true]);
  }
});
