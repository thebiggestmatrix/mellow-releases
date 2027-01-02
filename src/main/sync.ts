import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { StoredSettings, SyncInfo } from '../shared/commands.ts';
import { readJson, writeJson } from './json-file.ts';
import { bookmarkOf, type Library } from './library.ts';
import { settingsFrom } from './settings.ts';
import { syncedSettings } from './settings-file.ts';
import { codeOf, keyIn, keyName, makeCode, seal, showCode, unseal } from './sync-code.ts';
import { begin, emptyState, listed, type Local, merge, note, readState, type SyncState, writeState } from './sync-state.ts';

const interval = 30_000;
const delay = 1_500;
const largestFile = 30_000_000;
const mostFiles = 100;
const fileName = /^mellow-.+\.mellowsync$/i;

type Config = { folder: string; code: string; device: string; withSettings: boolean; ignored: string[] };
type Read = { stamp: string; key: string; state: SyncState | null };
type Options = { folder: string; isMain: boolean; library: Library; settings(): StoredSettings; changeSettings(change: Partial<StoredSettings>): void; changed(): void };

export class Sync {
  readonly #options: Options;
  readonly #file: string;
  readonly #seen = new Map<string, Read>();
  #config: Config | null = null;
  #state: SyncState | null = null;
  #strangers: string[] = [];
  #written = '';
  #settled = '';
  #last = 0;
  #problem: SyncInfo['problem'] = '';
  #running: Promise<void> | null = null;
  #isAskedAgain = false;
  #soon: NodeJS.Timeout | undefined;
  #timer: NodeJS.Timeout | undefined;

  constructor(options: Options) {
    this.#options = options;
    this.#file = path.join(options.folder, 'sync.json');
    const { folder, device, withSettings, ignored, state, code: given } = (readJson(this.#file) ?? {}) as Record<string, unknown>;
    const code = codeOf(given);
    if (!code || typeof folder !== 'string' || !path.isAbsolute(folder) || typeof device !== 'string' || !/^[0-9a-f-]{36}$/.test(device)) return;
    this.#config = { folder, code, device, withSettings: withSettings === true, ignored: Array.isArray(ignored) ? ignored.filter((key) => typeof key === 'string') : [] };
    if (state && options.library.isLost) this.#save();
    else if (state) this.#state = readState(state, Date.now());
    if (this.#state && !existsSync(path.join(options.folder, 'settings.json'))) this.#state.settings.clear();
    this.#watch();
  }

  get info(): SyncInfo | null {
    if (!this.#config) return null;
    const { folder, code, withSettings } = this.#config;
    return { folder, code: showCode(code), withSettings, last: this.#last, problem: this.#problem };
  }

  start(folder: string): void {
    this.#adopt({ folder, code: makeCode(), device: randomUUID(), withSettings: true, ignored: [] });
  }

  async join(text: string): Promise<void> {
    await this.#running;
    const code = codeOf(text);
    if (!this.#config) return;
    if (code && this.#strangers.includes(keyName(code))) return this.#adopt({ ...this.#config, code });
    this.#problem = 'wrong';
    this.#options.changed();
  }

  async startAnew(): Promise<void> {
    await this.#running;
    if (this.#config) this.#adopt({ ...this.#config, ignored: [...new Set([...this.#config.ignored, ...this.#strangers])] });
  }

  async setSettings(on: boolean): Promise<void> {
    await this.#running;
    if (!this.#config) return;
    this.#config = { ...this.#config, withSettings: on };
    this.#state?.settings.clear();
    this.#save();
    this.#options.changed();
    void this.run();
  }

  async stop(): Promise<void> {
    const config = this.#config;
    this.close();
    this.#config = null;
    await this.#running;
    this.#state = null;
    rmSync(this.#file, { force: true });
    this.#options.changed();
    if (config) await rm(this.#ownFile(config), { force: true }).catch((error) => console.error('The sync file of this computer was not removed', error));
  }

  close(): void {
    clearInterval(this.#timer);
    clearTimeout(this.#soon);
    this.#timer = this.#soon = undefined;
  }

  soon(): void {
    if (this.#timer) this.#soon ??= setTimeout(() => {
      this.#soon = undefined;
      void this.run();
    }, delay);
  }

  run(): Promise<void> {
    if (this.#running) this.#isAskedAgain = true;
    return (this.#running ??= this.#repeat().finally(() => (this.#running = null)));
  }

  async #repeat(): Promise<void> {
    do {
      this.#isAskedAgain = false;
      const config = this.#config;
      if (!config) return;
      const before = this.#problem;
      try {
        this.#problem = await this.#exchange(config);
      } catch (error) {
        console.error('Sync failed', error);
        this.#problem = 'failed';
      }
      if (this.#problem === 'other' && before === 'wrong') this.#problem = 'wrong';
      if (!this.#problem) this.#last = Date.now();
      if (this.#config) this.#options.changed();
    } while (this.#isAskedAgain);
  }

  async #exchange(config: Config): Promise<SyncInfo['problem']> {
    const own = this.#ownFile(config);
    const names = await readdir(config.folder).catch(() => null);
    if (!names) return 'folder';
    const files = names.filter((name) => fileName.test(name)).sort().slice(0, mostFiles);
    await this.#read(config, files);
    if (this.#config !== config) return '';
    const key = keyName(config.code);
    const found = [...this.#seen];
    this.#strangers = [...new Set(found.map(([, read]) => read.key).filter((each) => each && each !== key && !config.ignored.includes(each)))];
    if (this.#strangers.length && !found.some(([name, read]) => read.key === key && name !== path.basename(own))) return 'other';

    const now = [this.#options.library.revision, JSON.stringify(this.#options.settings()), config.withSettings, ...found.map(([name, { stamp }]) => `${name} ${stamp}`)].join('\n');
    if (this.#state && now === this.#settled) return '';
    const remote = found.flatMap(([, { state }]) => state ?? []).reduce(merge, emptyState());
    const local = this.#local(config);
    const mine = this.#state ? note(this.#state, local, Date.now()) : begin(local, remote, Date.now());
    const merged = merge(mine, remote);
    merged.settings = this.#accept(merged.settings, mine.settings, local.settings);
    const pages = listed(merged);
    if (JSON.stringify(pages) !== JSON.stringify(local.pages)) this.#options.library.replace(pages);
    const before = this.#state && `${key} ${writeState(this.#state)}`;
    const content = `${key} ${writeState(merged)}`;
    this.#state = merged;
    if (content !== before) this.#save();
    if (content !== this.#written || !files.includes(path.basename(own))) {
      const temporary = path.join(config.folder, `.${config.device}.tmp`);
      await rm(temporary, { force: true });
      await writeFile(temporary, seal(writeState(merged), config.code), { flag: 'wx' });
      await rename(temporary, own);
      this.#written = content;
    } else this.#settled = now;
    return '';
  }

  async #read({ folder, code }: Config, files: string[]): Promise<void> {
    for (const name of this.#seen.keys()) if (!files.includes(name)) this.#seen.delete(name);
    for (const name of files) {
      const file = path.join(folder, name);
      const info = await stat(file).catch(() => null);
      const stamp = info ? `${info.mtimeMs} ${info.size}` : '';
      if (!info?.isFile() || info.size > largestFile || this.#seen.get(name)?.stamp === stamp) continue;
      const sealed = keyIn(await readFile(file, 'utf8').catch(() => ''));
      const content = sealed?.key === keyName(code) ? unseal(sealed.data, code) : undefined;
      if (sealed && (content || sealed.key !== keyName(code))) this.#seen.set(name, { stamp, key: sealed.key, state: content ? readState(content, Date.now()) : null });
    }
  }

  #local({ withSettings }: Config): Local {
    return { pages: this.#options.library.bookmarks.flatMap((bookmark) => bookmarkOf(bookmark) ?? []), settings: withSettings ? syncedSettings(this.#options.settings(), this.#options.isMain) : null };
  }

  #accept(merged: SyncState['settings'], mine: SyncState['settings'], local: Local['settings']): SyncState['settings'] {
    if (!local) return new Map();
    const current = this.#options.settings();
    const wanted = Object.fromEntries([...merged].filter(([name]) => Object.hasOwn(local, name)).map(([name, { value }]) => [name, value]));
    const checked = syncedSettings(settingsFrom({ ...current, ...wanted }, current.language), this.#options.isMain);
    const isSame = (name: string, values: Record<string, unknown>) => JSON.stringify(checked[name]) === JSON.stringify(values[name]);
    const change = Object.fromEntries(Object.entries(checked).filter(([name]) => isSame(name, wanted) && !isSame(name, local)));
    if (Object.keys(change).length) this.#options.changeSettings(change);
    return new Map(Object.keys(local).map((name) => [name, isSame(name, wanted) ? merged.get(name)! : mine.get(name)!]));
  }

  #adopt(config: Config): void {
    this.#config = config;
    this.#state = null;
    this.#seen.clear();
    this.#written = this.#settled = '';
    this.#problem = '';
    this.#save();
    this.#watch();
  }

  #watch(): void {
    this.#timer ??= setInterval(() => void this.run(), interval);
    void this.run();
  }

  #save(): void {
    try {
      writeJson(this.#file, { ...this.#config, state: this.#state && JSON.parse(writeState(this.#state)) });
    } catch (error) {
      console.error('Sync was not saved', error);
    }
  }

  #ownFile({ folder, device }: Config): string {
    return path.join(folder, `mellow-${device}.mellowsync`);
  }
}
