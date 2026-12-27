import { _electron } from '@playwright/test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { account, startVault } from './vault.mjs';

const bitwarden = 'nngceckbapebfimnlniiiahkandclblb';
const proton = 'ghmbeldphafepmbegfdlkpapadhbakde';
const pictures = process.argv[2];
const sleep = (time) => new Promise((resolve) => setTimeout(resolve, time));
const folder = mkdtempSync(path.join(os.tmpdir(), 'mellow-managers-'));
mkdirSync(`${folder}/profile`);
writeFileSync(`${folder}/profile/settings.json`, '{}');
const site = http.createServer((request, response) => {
  response.setHeader('content-type', 'text/html; charset=utf-8');
  const form = '<form method="post" action="/welcome"><input name="username" autocomplete="username"><input type="password" name="password" autocomplete="current-password"><button>Sign in</button></form>';
  response.end(`<!doctype html><title>${request.url === '/welcome' ? 'Welcome' : 'Sign-in'}</title>${request.url === '/welcome' ? '<h1>Welcome</h1>' : form}`);
});
await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
const address = `http://localhost:${site.address().port}/`;
const vault = await startVault(folder, address);
let app;
let ui;
let failed = 0;

async function until(find, time = 20_000) {
  for (const end = Date.now() + time; Date.now() < end; await sleep(150)) {
    const found = await find();
    if (found) return found;
  }
  throw new Error('Waited too long');
}

async function start() {
  app = await _electron.launch({ args: ['.', `--user-data-dir=${folder}/profile`, '--lang=en-US', ...vault.flags] });
  app.process().stderr.on('data', (data) => process.argv[3] && console.log(`   ${String(data).trim().slice(0, 600)}`));
  ui = await until(() => app.windows().find((page) => page.url() === 'mellow://app/index.html'));
  if (process.argv[3]) {
    await app.evaluate(({ ipcMain, app: program }) => {
      const answer = ipcMain._invokeHandlers.get('crx-msg');
      ipcMain._invokeHandlers.set('crx-msg', async (event, ...args) => {
        console.error('QUESTION', JSON.stringify(args.slice(1)).slice(0, 300));
        return answer(event, ...args);
      });
      program.on('browser-window-created', (_event, window) => console.error('WINDOW', window.id));
      program.on('web-contents-created', (_event, contents) => {
        contents.on('will-frame-navigate', (event) => console.error('NAVIGATION', event.url.slice(0, 200)));
        contents.on('destroyed', () => console.error('END OF PAGE'));
        contents.on('did-fail-load', (_e, code, text, url) => console.error('NOT LOADED', code, text, url.slice(0, 200)));
      });
    });
  }
  await app.evaluate(({ dialog }) => {
    globalThis.asked = [];
    dialog.showMessageBox = async (_window, { message, detail }) => {
      globalThis.asked.push(`${message}\n${detail}`);
      return { response: 0, checkboxChecked: false };
    };
  });
}

async function showQuestion(source) {
  const question = await app.evaluate(() => globalThis.asked.at(-1));
  console.log(question.replace(/^/gm, '     | '));
  if (!question.includes(source)) throw new Error(`Source is missing: ${source}`);
}

async function step(name, run) {
  if (process.argv[4] && !name.includes(process.argv[4])) return;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`ERROR ${name}: ${error.message.split('\n')[0]}`);
    const popup = popupOf(bitwarden) ?? popupOf(proton);
    console.log('     |', (await popup?.evaluate(() => document.body.innerText).catch(() => ''))?.replace(/\s+/g, ' ').slice(0, 300));
    console.log('     | open:', app.windows().map((page) => page.url().slice(0, 90)).join('  '));
    if (pictures) await popup?.screenshot({ path: path.join(pictures, `error-${failed}.png`) }).catch(() => undefined);
  }
}

const popupOf = (id) => app.windows().find((page) => page.url().startsWith(`chrome-extension://${id}/`) && /popup/.test(page.url()));
const web = () => app.windows().find((page) => page.url().startsWith(address));
const button = (name) => ui.locator('#extension-buttons').getByRole('button', { name });
const install = (id) => ui.evaluate((each) => mellow.extensions({ type: 'install', id: each }), id);
const fields = () => web().evaluate(() => [...document.querySelectorAll('input')].map((input) => input.value));
const open = (url) => ui.evaluate((text) => mellow.send({ type: 'navigate', text }), url);
const closePopup = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.destroy()));
async function openPopup(name, id) {
  await closePopup();
  await sleep(600);
  await button(name).click();
  const popup = await until(() => popupOf(id));
  popup.setDefaultTimeout(15_000);
  return popup;
}

try {
  await start();
  await open(address);
  await until(web);
  await step('Bitwarden downloaded from its author and added', async () => {
    await install(bitwarden);
    await button(/Bitwarden/).waitFor({ timeout: 60_000 });
    await until(() => app.windows().find((page) => page.url().startsWith('https://bitwarden.com/')));
    await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((page) => page.getURL().startsWith('https://bitwarden.com/')).close());
    await showQuestion('Publisher: Bitwarden Inc. (bitwarden.com)');
    await showQuestion('Source: github.com/bitwarden/clients');
    if (await app.evaluate(() => globalThis.asked.length) !== 1) throw new Error('Bitwarden should not need the Chrome Web Store');
  });
  await step('signing in to a pretended vault', async () => {
    const popup = await openPopup(/Bitwarden/, bitwarden);
    const login = popup.getByRole('button', { name: /^Log in$/ });
    await popup.getByRole('button', { name: /^Skip$/ }).click();
    await until(async () => {
      await login.click({ timeout: 1_000 }).catch(() => undefined);
      return /#\/login/.test(popup.url());
    });
    await popup.locator('environment-selector button').first().click();
    await popup.getByRole('menuitem').last().click();
    await popup.getByLabel(/server url/i).fill('https://vault.example');
    await popup.getByRole('button', { name: /^Save$/ }).click();
    await popup.locator('input[type=email]').fill(account.email);
    await popup.getByRole('button', { name: /^Continue$/ }).click();
    await popup.locator('input[type=password]').first().fill(account.password);
    await login.click();
    await popup.getByText('Test page').first().waitFor();
    if (pictures) await popup.screenshot({ path: path.join(pictures, 'bitwarden.png') });
  });
  await step('filling in the login and password on a page', async () => {
    const popup = await openPopup(/Bitwarden/, bitwarden);
    await popup.getByRole('button', { name: /^(Fill|Autofill)/i }).first().click();
    await until(async () => JSON.stringify(await fields()) === JSON.stringify([account.site.user, account.site.pass]));
  });
  await step('menu next to a field on a page', async () => {
    await sleep(1_500);
    await closePopup();
    await open(address);
    await sleep(2_500);
    await web().locator('input[name=username]').click();
    await until(() => web().frames().some((frame) => /overlay\/menu-list/.test(frame.url())), 8_000);
    await sleep(1_000);
    if (pictures) await web().screenshot({ path: path.join(pictures, 'menu.png') });
  });
  await step('offer to save a new login', async () => {
    await open(`${address}?new`);
    await sleep(2_500);
    await web().locator('input[name=username]').pressSequentially('new.person');
    await web().locator('input[name=password]').pressSequentially('new-password-123');
    await web().locator('button').click();
    await until(() => web().frames().some((frame) => /notification/.test(frame.url())), 8_000);
  });
  await step('the vault remembers the account after a restart', async () => {
    await app.close();
    await start();
    await button(/Bitwarden/).waitFor();
    const popup = await openPopup(/Bitwarden/, bitwarden);
    await popup.getByText(account.email).first().waitFor();
    await popup.locator('input[type=password]').first().fill(account.password);
    await popup.getByRole('button', { name: /^Unlock$/ }).click();
    await popup.getByText('Test page').first().waitFor();
  });
  await step('Proton Pass downloaded from the store opens and shows its sign-in', async () => {
    await install(proton);
    await button(/Proton Pass/).waitFor({ timeout: 60_000 });
    await showQuestion('Publisher: Proton AG (proton.me)');
    await until(() => app.windows().find((page) => /extension-onboarding/.test(page.url())));
    await sleep(2_000);
    const popup = await openPopup(/Proton Pass/, proton);
    await sleep(3_000);
    console.log('     |', (await popup.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 200));
    if (pictures) await popup.screenshot({ path: path.join(pictures, 'proton.png') });
    await popup.getByRole('button', { name: /sign in/i }).first().click();
    await until(() => app.windows().find((page) => /account\.proton\.me\/(authorize|login)/.test(page.url())));
  });
} finally {
  console.log([...new Set(vault.requests)].filter((line) => !line.endsWith('200')).join('\n'));
  await app?.close();
  vault.server.closeAllConnections();
  vault.server.close();
  site.closeAllConnections();
  site.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => undefined);
}
process.exitCode = failed ? 1 : 0;
