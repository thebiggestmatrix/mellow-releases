import { app, shell } from 'electron';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

const isLinux = process.platform === 'linux';
const desktopFile = 'mellow.desktop';
const xdgSettings = (...options: string[]) => promisify(execFile)('xdg-settings', options, { timeout: 10_000 });
let choice: Promise<unknown> = Promise.resolve();

export async function isDefaultBrowser(): Promise<boolean> {
  try {
    await choice;
    if (isLinux) return (await xdgSettings('get', 'default-web-browser')).stdout.trim() === desktopFile;
    return path.relative((await app.getApplicationInfoForProtocol('https://')).path, process.execPath) === '';
  } catch {
    return false;
  }
}

export function chooseDefaultBrowser(): void {
  const chosen = isLinux ? xdgSettings('set', 'default-web-browser', desktopFile) : shell.openExternal(`ms-settings:defaultapps?registeredAppUser=${encodeURIComponent(app.name)}`);
  choice = chosen.catch((error: unknown) => console.error('The default browser was not changed', error));
}
