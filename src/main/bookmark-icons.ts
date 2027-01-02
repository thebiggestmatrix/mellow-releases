import { net } from 'electron';
import path from 'node:path';
import { siteIcon } from './favicon.ts';
import { readJson, writeJson } from './json-file.ts';
import type { Library } from './library.ts';

const atOnce = 6;
const pause = 3 * 24 * 3600_000;

export class BookmarkIcons {
  readonly #session: Electron.Session;
  readonly #library: Library;
  readonly #file: string;
  readonly #changed: () => void;
  readonly #missing: Map<string, number>;
  #isBusy = false;
  #isClosed = false;

  constructor(session: Electron.Session, library: Library, folder: string, changed: () => void) {
    this.#session = session;
    this.#library = library;
    this.#file = path.join(folder, 'missing-icons.json');
    this.#changed = changed;
    const stored = readJson(this.#file);
    this.#missing = new Map(Object.entries(stored && typeof stored === 'object' ? stored : {}).filter(([, time]) => typeof time === 'number' && time <= Date.now()));
  }

  close(): void {
    this.#isClosed = true;
  }

  async fill(): Promise<void> {
    if (this.#isBusy) return;
    this.#isBusy = true;
    try {
      for (let wanted = this.#wanted; wanted.length && !this.#isClosed && net.isOnline(); wanted = this.#wanted) {
        const found = await Promise.all(wanted.map(async (origin) => [origin, await siteIcon(this.#session, origin)] as const));
        if (this.#isClosed) return;
        const given = this.#library.giveIcons(new Map(found));
        for (const origin of wanted) if (!given.has(origin)) this.#missing.set(origin, Date.now());
        if (given.size < wanted.length) this.#save();
        if (given.size) this.#changed();
      }
    } catch (error) {
      console.error('Icons of bookmarks were not loaded', error);
    } finally {
      this.#isBusy = false;
    }
  }

  get #wanted(): string[] {
    return this.#library.iconless.filter((origin) => Date.now() - (this.#missing.get(origin) ?? 0) > pause).slice(0, atOnce);
  }

  #save(): void {
    const iconless = new Set(this.#library.iconless);
    for (const origin of this.#missing.keys()) if (!iconless.has(origin)) this.#missing.delete(origin);
    writeJson(this.#file, Object.fromEntries(this.#missing));
  }
}
