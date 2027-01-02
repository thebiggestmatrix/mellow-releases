import { app } from 'electron';
import { DebUpdater, NsisUpdater, RpmUpdater } from 'electron-updater';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { UpdateState } from '../shared/commands.ts';
import { urlFromArguments } from './start-url.ts';
import { updateKey } from './update-key.ts';
import { checkedInstall, isFromPublisher } from './update-signature.ts';

const firstCheckAfter = 10_000;
const checkEvery = 6 * 60 * 60_000;
const isWindows = process.platform === 'win32';
const sumOf = (file: string) => createHash('sha512').update(readFileSync(file)).digest('base64');
const nobody = '00000000-0000-0000-0000-000000000000';

export class Updates {
  readonly #changed: () => void;
  readonly #updater: DebUpdater | NsisUpdater | RpmUpdater | null = null;
  #state: UpdateState = { status: 'off', version: '' };
  #isUntouched = () => true;
  #restartRequested = false;
  #restarts = false;

  constructor(changed: () => void) {
    this.#changed = changed;
    app.on('before-quit', () => {
      this.#restarts = this.#restartRequested;
      this.#restartRequested = false;
    });
    app.on('quit', (_event, code) => {
      if (code !== 0) return;
      const isInstalled = this.#state.status === 'ready' && (isWindows || (this.#restarts && this.#isUntouched())) && this.#updater!.install(true, this.#restarts);
      if (this.#restarts && !isInstalled) app.relaunch({ args: process.argv.slice(1).filter((argument) => !urlFromArguments([argument])) });
    });
    const resource = (name: string) => path.join(process.resourcesPath, name);
    if (!app.isPackaged || !existsSync(resource('app-update.yml'))) return;
    const format = existsSync(resource('package-type')) && readFileSync(resource('package-type'), 'utf8').trim();
    const Updater = isWindows ? NsisUpdater : format === 'deb' ? DebUpdater : format === 'rpm' ? RpmUpdater : null;
    if (!Updater) return;
    const updater = (this.#updater = new Updater());
    Object.assign(updater, { stagingUserIdPromise: { value: Promise.resolve(nobody) } });
    updater.logger = null;
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.disableWebInstaller = true;
    updater.on('error', (error) => console.error('Update failed', error));
    this.#state = { status: 'idle', version: '' };
    setTimeout(() => void this.check(), firstCheckAfter);
    setInterval(() => void this.check(), checkEvery);
  }

  get state(): UpdateState {
    return this.#state;
  }

  async check(): Promise<void> {
    if (!this.#updater || ['checking', 'downloading', 'ready'].includes(this.#state.status)) return;
    this.#set('checking');
    try {
      const found = await this.#updater.checkForUpdates();
      if (!found?.isUpdateAvailable) return this.#set('current');
      const { updateInfo } = found;
      if (!isFromPublisher(updateInfo, updateKey)) throw new Error(`Update ${updateInfo.version} is not signed by the publisher`);
      this.#set('downloading', updateInfo.version);
      const [file] = await this.#updater.downloadUpdate();
      const signed = updateInfo.files.map(({ sha512 }) => sha512).find((sum) => sum === sumOf(file!));
      if (!signed) throw new Error(`Update ${updateInfo.version} was changed after the download`);
      this.#isUntouched = () => existsSync(file!) && sumOf(file!) === signed;
      if (!isWindows) this.#checkAsRoot(signed);
      this.#set('ready', updateInfo.version);
    } catch (error) {
      console.error('Update refused', error);
      this.#set('failed');
    }
  }

  #checkAsRoot(sha512: string): void {
    const updater = this.#updater as unknown as { installerPath: string; runCommandWithSudoIfNeeded(command: string[]): string };
    const run = Object.getPrototypeOf(updater).runCommandWithSudoIfNeeded as typeof updater.runCommandWithSudoIfNeeded;
    updater.runCommandWithSudoIfNeeded = (command) => run.call(updater, checkedInstall(command, updater.installerPath, sha512));
  }

  get isRestarting(): boolean {
    return this.#restarts;
  }

  stay(): void {
    this.#restarts = false;
  }

  restart(): void {
    this.#restartRequested = true;
    app.quit();
  }

  #set(status: UpdateState['status'], version = ''): void {
    this.#state = { status, version };
    this.#changed();
  }
}
