import { app, ipcMain, session } from 'electron';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { Blocker, type WebRequest } from './blocker.ts';
import { refreshDaily } from './daily.ts';
import { downloadLists, findBroken } from './filter-lists.ts';
import { Flood } from './flood.ts';
import type { Guard } from './guard.ts';

const maxNames = 20_000;
const standInLifetime = 30_000;

type RequestDetails = Electron.OnBeforeRequestListenerDetails | Electron.OnHeadersReceivedListenerDetails;

const addressOf = (contents?: Electron.WebContents) => (contents && !contents.isDestroyed() ? contents.getURL() : '');

function toRequest(details: RequestDetails): WebRequest {
  const { url, method, resourceType, initiatorOrigin, webContents, referrer } = details as Electron.OnBeforeRequestListenerDetails;
  const source = initiatorOrigin && initiatorOrigin !== 'null' ? initiatorOrigin : addressOf(webContents) || referrer;
  return { url, method, type: resourceType, source };
}

const isNames = (value: unknown): value is string[] => Array.isArray(value) && value.length <= maxNames && value.every((name) => typeof name === 'string');

export function siteOf(url: string): string {
  const parsed = URL.parse(url);
  return parsed && /^https?:$/.test(parsed.protocol) ? parsed.hostname.replace(/^www\./, '') : '';
}

export class Filters {
  readonly #dist = path.join(app.getAppPath(), 'dist');
  readonly #updated = path.join(app.getPath('userData'), 'filters.bin');
  readonly #module = new WebAssembly.Module(readFileSync(path.join(this.#dist, 'blocker.wasm')));
  readonly #resources = readFileSync(path.join(this.#dist, 'resources.json'), 'utf8');
  readonly #shared = new Map<string, string>();
  readonly #unprotected = new WeakMap<Electron.Session, ReadonlySet<string>>();
  #blocker = this.#load();

  constructor() {
    ipcMain.on('page-rules', (event, url: unknown) => {
      const site = event.senderFrame?.parent ? event.sender.getURL() : url;
      const isAsked = typeof url === 'string' && typeof site === 'string' && !this.#isOff(event.sender.session, site);
      event.returnValue = isAsked ? this.#ask((blocker) => blocker.page(url)) : null;
    });
    ipcMain.handle('page-names', (_event, classes: unknown, ids: unknown, exceptions: unknown) =>
      isNames(classes) && isNames(ids) && isNames(exceptions) ? (this.#ask((blocker) => blocker.names(classes, ids, exceptions)) ?? []) : []);
    refreshDaily(this.#updated, () => this.#download());
  }

  protect(target: Electron.Session, unprotected: ReadonlySet<string>, guard: Guard, flooded: (contents: Electron.WebContents | undefined, origin: string) => void): void {
    const flood = new Flood();
    const standIns = new Map<string, string>();
    const keep = (standIn: string) => {
      const host = randomUUID();
      if (!this.#shared.has(standIn)) this.#shared.set(standIn, standIn);
      standIns.set(host, this.#shared.get(standIn)!);
      setTimeout(() => standIns.delete(host), standInLifetime);
      return host;
    };
    this.#unprotected.set(target, unprotected);
    target.registerPreloadScript({ type: 'frame', filePath: path.join(this.#dist, 'preload-page.cjs') });
    target.protocol.handle('mellow-filter', async (request) => {
      const standIn = standIns.get(new URL(request.url).host);
      if (!standIn) return new Response(null, { status: 404 });
      const { body, headers } = await fetch(standIn);
      return new Response(body, { headers: { 'content-type': headers.get('content-type')!, 'access-control-allow-origin': '*' } });
    });
    target.webRequest.onBeforeRequest((details, respond) => {
      const isDocument = details.resourceType === 'mainFrame' || details.resourceType === 'subFrame';
      const decision = isDocument ? guard.check(details) : null;
      const request = toRequest(details);
      const sender = details.webContentsId ?? request.source;
      if (details.resourceType === 'mainFrame') flood.forget(sender);
      if (decision || details.resourceType === 'mainFrame') return respond(decision ?? {});
      if (request.source.startsWith('chrome-extension://')) return respond({});
      const pace = flood.add(sender);
      if (pace === 'stop') flooded(details.webContents, request.source);
      if (pace !== 'pass') return respond({ cancel: true });
      if (this.#isOff(target, addressOf(details.webContents) || request.source)) return respond({});
      const verdict = this.#ask((blocker) => blocker.request(request));
      if (verdict?.block && verdict.redirect) respond({ redirectURL: `mellow-filter://${keep(verdict.redirect)}/` });
      else if (verdict?.block) respond({ cancel: true });
      else if (verdict?.rewritten && details.method === 'GET') respond({ redirectURL: verdict.rewritten });
      else respond({});
    });
    target.webRequest.onHeadersReceived((details, respond) => {
      const isDocument = details.resourceType === 'mainFrame' || details.resourceType === 'subFrame';
      const site = details.resourceType === 'mainFrame' ? details.url : addressOf(details.webContents);
      const policy = isDocument && !this.#isOff(target, site) ? this.#ask((blocker) => blocker.policy(toRequest(details))) : null;
      if (!policy) return respond({});
      const responseHeaders = { ...details.responseHeaders };
      const name = Object.keys(responseHeaders).find((header) => header.toLowerCase() === 'content-security-policy') ?? 'content-security-policy';
      responseHeaders[name] = [...(responseHeaders[name] ?? []), policy];
      respond({ responseHeaders });
    });
  }

  #isOff(session: Electron.Session, url: string): boolean {
    return this.#unprotected.get(session)?.has(siteOf(url)) ?? false;
  }

  #ask<Answer>(question: (blocker: Blocker) => Answer): Answer | null {
    try {
      return question(this.#blocker);
    } catch (error) {
      console.error('The blocker was restarted', error);
      this.#blocker = this.#load();
      return null;
    }
  }

  #open(saved: Uint8Array): Blocker | null {
    const blocker = new Blocker(this.#module);
    return blocker.load(saved) && blocker.useResources(this.#resources) && !findBroken(blocker) ? blocker : null;
  }

  #load(): Blocker {
    for (const file of [this.#updated, path.join(this.#dist, 'filters.bin')]) {
      const blocker = existsSync(file) && this.#open(readFileSync(file));
      if (blocker) return blocker;
    }
    return new Blocker(this.#module);
  }

  async #download(): Promise<Uint8Array> {
    const service = session.fromPartition('mellow-service');
    const lists = await downloadLists((url) => service.fetch(url, { credentials: 'omit', cache: 'no-store' }));
    const worker = new Worker(path.join(this.#dist, 'filters-worker.cjs'), { workerData: { module: this.#module, lists } });
    const [saved] = (await once(worker, 'message')) as [Uint8Array];
    const blocker = this.#open(saved);
    if (!blocker) throw new Error('Fresh filters cannot be opened');
    this.#blocker = blocker;
    return saved;
  }
}
