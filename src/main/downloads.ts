import { app, shell } from 'electron';
import { existsSync, statSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { DownloadCommand, DownloadState } from '../shared/commands.ts';
import { freePath, isProgram, repeated } from './file-name.ts';

type Entry = Omit<DownloadState, 'speed'> & {
  url: string;
  file: string;
  item: Electron.DownloadItem;
  contents: Electron.WebContents | undefined;
  finished: boolean;
  isPlaced: boolean;
};
type Host = {
  isPrivate: boolean;
  folder(): string;
  placeTitle(): string;
  changed(): void;
  started(contents: Electron.WebContents): void;
  ask(contents: Electron.WebContents, site: string): Promise<boolean>;
  repeat(contents: Electron.WebContents, name: string): Promise<boolean>;
};

const longestList = 50;
const cleaningTurns = 5;

function isFolder(place: string): boolean {
  try {
    return statSync(place).isDirectory();
  } catch {
    return false;
  }
}

let nextId = 1;

export class Downloads {
  readonly #session: Electron.Session;
  readonly #host: Host;
  readonly #expected = new Map<string, string>();
  readonly #consents = new Map<string, Promise<boolean> | null>();
  #entries: Entry[] = [];

  constructor(session: Electron.Session, host: Host) {
    this.#session = session;
    this.#host = host;
    session.on('will-download', (event, item, contents: Electron.WebContents | undefined) => {
      const url = item.getURLChain()[0] ?? item.getURL();
      const name = this.#expected.get(url) || item.getFilename();
      const consent = this.#consent(item, contents, url);
      if (!consent) return this.#add(item, contents, url, name);
      event.preventDefault();
      void consent.then((allowed) => {
        if (allowed && contents && !contents.isDestroyed()) this.save(contents, url, name);
      });
    });
  }

  get states(): DownloadState[] {
    return this.#entries.map(({ id, name, received, total, status, item }) => ({ id, name, received, total, status, speed: status === 'active' ? item.getCurrentBytesPerSecond() : 0 }));
  }

  get isActive(): boolean {
    return this.#entries.some(({ status }) => status === 'active');
  }

  isFrom(contents: Electron.WebContents): boolean {
    return this.#entries.some((entry) => entry.status === 'active' && entry.contents === contents);
  }

  get folder(): string {
    const chosen = this.#host.folder();
    return chosen && isFolder(chosen) ? chosen : app.getPath('downloads');
  }

  expect(url: string, name = ''): void {
    this.#expected.set(url, name);
  }

  save(contents: Electron.WebContents, url: string, name?: string): void {
    this.expect(url, name);
    contents.downloadURL(url);
  }

  run({ type, id }: DownloadCommand): void {
    const entry = this.#entries.find((other) => other.id === id);
    if (!entry) return;
    if (type === 'cancel-download' && entry.status === 'active') entry.item.cancel();
    if (type === 'retry-download' && entry.status === 'failed') this.#retry(entry);
    if (type === 'forget-download' && entry.status !== 'active') return entry.finished ? this.#remove(entry) : entry.item.cancel();
    if (entry.status !== 'done' || (type !== 'open-download' && type !== 'show-download')) return;
    if (!existsSync(entry.file)) this.#change(entry, { status: 'missing' });
    else if (type === 'show-download') shell.showItemInFolder(entry.file);
    else void shell.openPath(entry.file);
  }

  async trash(id: number): Promise<string | null> {
    const entry = this.#entries.find((other) => other.id === id && other.status === 'done');
    if (!entry) return null;
    if (existsSync(entry.file)) {
      const isMoved = await shell.trashItem(entry.file).then(() => true, () => !existsSync(entry.file));
      if (!isMoved) return entry.name;
      this.#remove(entry);
    } else this.#change(entry, { status: 'missing' });
    return null;
  }

  sourceOfProgram(id: number): { name: string; host: string } | null {
    const entry = this.#entries.find((other) => other.id === id);
    return entry && isProgram(entry.name) ? { name: entry.name, host: URL.parse(entry.url)?.host || entry.url.slice(0, 100) } : null;
  }

  async cancelAll(): Promise<void> {
    const active = this.#entries.filter(({ finished }) => !finished);
    for (const { item } of active) item.cancel();
    for (let turn = 0; turn < cleaningTurns && active.length; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      await Promise.all(active.filter(({ isPlaced }) => isPlaced).map(({ file }) => rm(file, { force: true }).catch(() => undefined)));
    }
  }

  clearFinished(): void {
    this.#entries = this.#entries.filter(({ finished }) => !finished);
    this.#host.changed();
  }

  #change(entry: Entry, change: Partial<Entry>): void {
    Object.assign(entry, change);
    this.#host.changed();
  }

  #remove(entry: Entry): void {
    this.#entries = this.#entries.filter((other) => other !== entry);
    this.#host.changed();
  }

  #retry(entry: Entry): void {
    if (!entry.finished && entry.item.canResume()) return entry.item.resume();
    if (!entry.finished) entry.item.cancel();
    this.#remove(entry);
    this.expect(entry.url);
    this.#session.downloadURL(entry.url);
  }

  #consent(item: Electron.DownloadItem, contents: Electron.WebContents | undefined, url: string): Promise<boolean> | null {
    if (this.#expected.delete(url) || item.hasUserGesture() || !contents) return null;
    const site = URL.parse(contents.getURL()) ?? URL.parse(url);
    const origin = site?.origin ?? '';
    const known = this.#consents.get(origin);
    if (known === undefined) {
      this.#consents.set(origin, null);
      return null;
    }
    const answer = known ?? this.#host.ask(contents, site?.host ?? '').catch(() => false);
    this.#consents.set(origin, answer);
    return answer;
  }

  #confirm(entry: Entry, contents: Electron.WebContents, name: string): void {
    entry.item.pause();
    void this.#host.repeat(contents, name).catch(() => false).then(async (isWanted) => {
      if (!entry.finished) return isWanted ? entry.item.resume() : entry.item.cancel();
      if (isWanted || entry.status !== 'done') return;
      await rm(entry.file, { force: true }).catch((error) => console.error('Repeated download was not removed', error));
      this.#remove(entry);
    });
  }

  #add(item: Electron.DownloadItem, contents: Electron.WebContents | undefined, url: string, name: string): void {
    const file = freePath(this.folder, name, this.#entries.filter(({ finished }) => !finished).map((entry) => entry.file));
    const title = this.#host.placeTitle();
    const isPlaced = !title;
    const extension = /\.(\w+)$/.exec(file)?.[1];
    if (isPlaced) item.setSavePath(file);
    else item.setSaveDialogOptions({ title, defaultPath: file, filters: [extension ?? [], '*'].flat().map((each) => ({ name: `*.${each}`, extensions: [each] })) });
    const entry: Entry = {
      id: nextId++,
      name: path.basename(file),
      received: 0,
      total: item.getTotalBytes(),
      status: 'active',
      url,
      file,
      item,
      contents,
      finished: false,
      isPlaced,
    };
    this.#entries.unshift(entry);
    const oldest = this.#entries.findLastIndex(({ finished }) => finished);
    if (this.#entries.length > longestList && oldest >= 0) this.#entries.splice(oldest, 1);

    const settle = () => {
      const chosen = isPlaced ? '' : item.getSavePath();
      if (chosen) Object.assign(entry, { file: chosen, name: path.basename(chosen) });
    };
    item.on('updated', (_event, state) => {
      settle();
      this.#change(entry, { received: item.getReceivedBytes(), total: item.getTotalBytes(), status: state === 'interrupted' ? 'failed' : 'active' });
    });
    item.once('done', (_event, state) => {
      settle();
      if (state === 'cancelled') entry.finished = true;
      if (state === 'cancelled') return this.#remove(entry);
      this.#change(entry, { received: item.getReceivedBytes(), status: state === 'completed' ? 'done' : 'failed', finished: true, contents: undefined });
      if (state === 'completed' && this.#host.isPrivate && process.platform === 'win32') {
        writeFile(`${entry.file}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch((error) => console.error('Download source was not removed', error));
      }
    });

    const known = contents && isPlaced ? repeated(this.folder, name, entry.total) : null;
    if (known) this.#confirm(entry, contents!, known);
    if (contents) this.#host.started(contents);
    this.#host.changed();
  }
}
