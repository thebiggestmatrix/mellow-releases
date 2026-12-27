import { BaseWindow, BrowserWindow, ipcMain, session as sessions, webContents } from 'electron';
import { ElectronChromeExtensions } from 'electron-chrome-extensions';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { type ExtensionAction, type ExtensionButton, type ExtensionInfo, isExtensionId } from '../shared/commands.ts';
import { type MessageKey, type Messages, withName } from '../shared/i18n.ts';
import { type AuthorPackage, officials } from '../shared/officials.ts';
import { newestOffer, type Offer, releasesOf } from './author-packages.ts';
import { manifestIn, NotAnExtension, openCrx, openPackage, readZip, TooLarge } from './crx.ts';
import { asksAboutPage, checkCall, covers, gapsOf, grantsOf, holds, hostsAfterClick, isFromStore, isNewer, isVersion, type Manifest, mayOpen, mayUse, nameOf, refusalOf, store, trim, trimEvent, widens } from './extension-rules.ts';
import { readJson, replaceFile, writeJson } from './json-file.ts';
import { isolated } from './tab.ts';
import { windowIcon } from './window.ts';

type MenuItem = { id: string | number };
type Item = { id: string; version: string; on: boolean; waiting: string | null; updatedFrom?: string | null; menus?: MenuItem[]; fromFile?: true; signed?: true };
type Fetched = { files: Map<string, Buffer>; manifest: Manifest };
type Action = { title?: string; text?: string; color?: unknown; icon?: { path?: string | Record<string, string>; imageData?: string | Record<string, string> } };
type RouterEvent = Electron.IpcMainInvokeEvent | Electron.IpcMainServiceWorkerInvokeEvent;
type Listener = { type: string; extensionId: string; host?: Electron.WebContents };
type Library = {
  router: {
    listeners: Map<string, Listener[]>;
    delegate: Record<'onRouterMessage' | 'onRemoteMessage' | 'onAddListener' | 'onRemoveListener', (event: RouterEvent, id: string, name: string, ...args: unknown[]) => unknown>;
    filterListeners(keep: (listener: Listener) => boolean): void;
    sendEvent(id: string | undefined, name: string, ...args: unknown[]): void;
  };
  store: { windows: Set<BaseWindow>; tabs: Set<Electron.WebContents>; getActiveTabFromWindow(window: BaseWindow): Electron.WebContents | undefined };
};
type ToolbarLibrary = {
  actionMap: Map<string, Action & { tabs: Record<number, Action> }>;
  observers: Set<{ isDestroyed(): boolean; send(): void }>;
  getPopupUrl(id: string, tabId: number): string | undefined;
  activateClick(details: { extensionId: string; tabId?: number; anchorRect: { x: number; width: number } }): void;
};

export type BrowserHost = {
  base: BaseWindow;
  barBottom: number;
  activeContents: Electron.WebContents | undefined;
  openFor(url: string, active: boolean): Electron.WebContents;
  showContents(contents: Electron.WebContents): void;
  closeContents(contents: Electron.WebContents): void;
  confirmText(message: string, detail: string, button: string): Promise<boolean>;
  tell(message: string, detail: string): void;
  pickExtension(): Promise<string | undefined>;
  editMenu(window: BaseWindow, contents: Electron.WebContents, params: Electron.ContextMenuParams): void;
};
type Host = {
  folder: string;
  windows(): BrowserHost[];
  language(): string;
  texts(): Messages;
  mayUseStore(): boolean;
  allowStore(): void;
  changed(): void;
};

const largestDownload = 200 * 1024 * 1024;
const largestList = 20 * 1024 * 1024;
const firstCheck = 60_000;
const checkInterval = 3600_000;
const maxAge = 24 * 3600_000;
const popupSize = { width: 380, height: 600, minimum: 25, widest: 800, gap: 5, margin: 6 };
const toggleTime = 400;
const accessTime = 30_000;
const ownManifest = 'manifest.mellow';
const preferredIcons = [32, 48, 64, 128, 38, 24, 19, 16];

class Refused extends Error {
  readonly reason: MessageKey;
  constructor(reason: MessageKey) {
    super(reason);
    this.reason = reason;
  }
}

const names = (folder: string) => (existsSync(folder) ? readdirSync(folder) : []);
const originOf = (id: string) => `chrome-extension://${id}/`;
const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time));
const isMenuItem = (value: unknown): value is MenuItem => ['string', 'number'].includes(typeof (value as MenuItem | null)?.id);
const siteOf = (contents: Electron.WebContents) => URL.parse(contents.getURL())?.origin ?? '';

function readItems(file: string): { items: Item[]; checked: number } {
  const saved = readJson(file) as { items?: unknown; checked?: unknown } | undefined;
  const items = Array.isArray(saved?.items) ? (saved.items as Item[]) : [];
  return {
    items: items
      .filter((item) => isExtensionId(item?.id) && isVersion(item.version))
      .map(({ id, version, on, waiting, updatedFrom, menus, fromFile, signed }) => ({
        id,
        version,
        on: on === true,
        waiting: isVersion(waiting) ? waiting : null,
        ...(updatedFrom === null || isVersion(updatedFrom) ? { updatedFrom } : {}),
        ...(Array.isArray(menus) ? { menus: menus.filter(isMenuItem) } : {}),
        ...(fromFile === true ? { fromFile } : {}),
        ...(signed === true ? { signed } : {}),
      })),
    checked: typeof saved?.checked === 'number' ? saved.checked : 0,
  };
}

export class Extensions {
  readonly #session: Electron.Session;
  readonly #host: Host;
  readonly #root: string;
  readonly #file: string;
  readonly #library: ElectronChromeExtensions;
  readonly #toolbar: ToolbarLibrary;
  readonly #pages = new Set<BrowserWindow>();
  readonly #icons = new Map<string, string>();
  readonly #busy = new Set<string>();
  readonly #clicked = new WeakMap<Electron.WebContents, Map<string, string>>();
  readonly #kept = new Map<string, { action: Action & { tabs: Record<number, Action> } | undefined; heard: { name: string; listener: Listener }[] }>();
  readonly #added = new Map<string, string[]>();
  readonly #granted = new Map<string, string[]>();
  readonly #capturing = new WeakMap<Electron.WebContents, string>();
  #items: Item[];
  #checked: number;
  #popup: { id: string; window: BrowserWindow } | null = null;
  #lastPopup = { id: '', at: 0 };
  #settling: NodeJS.Timeout | undefined;
  #savingMenus: NodeJS.Immediate | undefined;

  constructor(session: Electron.Session, host: Host) {
    this.#session = session;
    this.#host = host;
    this.#root = path.join(host.folder, 'extensions');
    this.#file = path.join(host.folder, 'extensions.json');
    ({ items: this.#items, checked: this.#checked } = readItems(this.#file));
    this.#library = new ElectronChromeExtensions({
      session,
      createTab: async ({ url, active, windowId }) => {
        const window = this.#windowOf(windowId);
        return [window.openFor(url ?? 'about:blank', active !== false), window.base];
      },
      removeTab: (contents, window) => {
        if (window && !window.isDestroyed()) this.#parts.store.windows.add(window);
        if (contents.isDestroyed()) return;
        this.#host.windows().forEach((window) => window.closeContents(contents));
        [...this.#pages].find((page) => page.webContents === contents)?.destroy();
      },
      createWindow: async ({ url, width, height }) => this.#openWindow([url ?? 'about:blank'].flat(), width, height),
      removeWindow: async (window) => {
        if (this.#pages.has(window as BrowserWindow)) return window.destroy();
        if (!window.isDestroyed()) this.#parts.store.windows.add(window);
      },
      requestPermissions: async () => false,
    });
    for (const [name, type] of [['crx-mv2-preload', 'frame'], ['crx-mv3-preload', 'service-worker']] as const) {
      session.unregisterPreloadScript(name);
      session.registerPreloadScript({ id: name, type, filePath: path.join(import.meta.dirname, 'chrome-extension-api.preload.js') });
    }
    this.#toolbar = (this.#library as unknown as { api: { browserAction: ToolbarLibrary } }).api.browserAction;
    this.#toolbar.observers.add({ isDestroyed: () => false, send: () => host.changed() });
    this.#toolbar.activateClick = ({ extensionId, anchorRect }) => this.press(extensionId, this.#windowOf(undefined), anchorRect.x + anchorRect.width, false);
    session.extensions.on('extension-loaded', (_event, { id }) => this.#restore(id));
    this.#guardMessages();
  }

  get #parts(): Library {
    return (this.#library as unknown as { ctx: Library }).ctx;
  }

  get #menus(): Map<string, Map<string | number, MenuItem>> {
    return (this.#library as unknown as { api: { contextMenus: { menus: Map<string, Map<string | number, MenuItem>> } } }).api.contextMenus.menus;
  }

  get origins(): string[] {
    return this.#items.map(({ id }) => originOf(id).slice(0, -1));
  }

  async start(): Promise<void> {
    await Promise.all([this.#sweepFiles(), this.#sweepSettings()]);
    await Promise.all(this.#items.filter(({ on }) => on).map((item) => this.#load(item)));
    setTimeout(() => void this.#updateDaily(), firstCheck);
    setInterval(() => void this.#updateDaily(), checkInterval);
  }

  watch(contents: Electron.WebContents, window: BaseWindow): void {
    const active = this.#parts.store.getActiveTabFromWindow(window);
    this.#library.addTab(contents, window);
    if (active) this.#library.selectTab(active);
    contents.on('did-navigate', () => {
      this.#capturing.delete(contents);
      for (const [id, site] of this.#clicked.get(contents) ?? []) if (site !== siteOf(contents)) this.#clicked.get(contents)!.delete(id);
      this.#settleSoon();
    });
    contents.once('destroyed', () => this.#settleSoon());
  }

  select(contents: Electron.WebContents): void {
    this.#library.selectTab(contents);
  }

  menuItems(contents: Electron.WebContents, params: Electron.ContextMenuParams): Electron.MenuItem[] {
    return this.#library.getContextMenuItems(contents, params);
  }

  has(id: string): boolean {
    return this.#items.some((item) => item.id === id);
  }

  allows(origin: string, permission: string, contents?: Electron.WebContents | null): boolean {
    const id = origin.match(/^chrome-extension:\/\/([a-p]{32})(?:\/|$)/)?.[1];
    if (permission === 'display-capture') return Boolean(id && contents && this.#capturing.get(contents) === id && this.#capturing.delete(contents));
    const needed = { 'clipboard-read': 'clipboardRead', notifications: 'notifications', geolocation: 'geolocation' }[permission];
    const manifest = id && (this.#session.extensions.getExtension(id)?.manifest as Manifest | undefined);
    return Boolean(needed && manifest && manifest.permissions?.includes(needed));
  }

  buttons(contents: Electron.WebContents | undefined): ExtensionButton[] {
    return this.#items.flatMap(({ id, on, version }) => {
      const extension = on && this.#session.extensions.getExtension(id);
      const action = extension && this.#toolbar.actionMap.get(id);
      if (!action) return [];
      const shown = { ...action, ...(contents ? action.tabs[contents.id] : undefined) };
      const name = this.#name(this.#manifest(id, version), extension.path);
      return [{
        id,
        name,
        title: typeof shown.title === 'string' && !shown.title.startsWith('__MSG_') ? shown.title.slice(0, 200) : name,
        icon: this.#actionIcon(shown.icon, extension.path) || this.#icon(id, version),
        badge: typeof shown.text === 'string' ? shown.text.slice(0, 4) : '',
      }];
    });
  }

  list(): ExtensionInfo[] {
    const texts = this.#host.texts();
    return this.#items.map(({ id, version, on, waiting, fromFile }) => {
      const manifest = this.#manifest(id, version);
      const gaps = gapsOf(manifest).map((gap) => texts[gap]);
      return {
        id,
        version,
        on,
        name: this.#name(manifest, this.#folder(id, version)),
        icon: this.#icon(id, version),
        grants: this.#describe(manifest),
        gaps: gaps.length ? withName(texts.extensionGaps, gaps.join(', ')) : '',
        waiting: waiting !== null,
        options: on && Boolean(manifest.options_page || manifest.options_ui?.page),
        note: fromFile ? texts.extensionByHand : isFromStore({ id }) && !this.#host.mayUseStore() ? texts.extensionStoreOff : '',
      };
    });
  }

  async run(action: ExtensionAction, window: BrowserHost): Promise<void> {
    if (action.type === 'install-file') return this.#installFile(window);
    const item = this.#items.find(({ id }) => id === action.id);
    switch (action.type) {
      case 'install':
        return this.#install(action.id, window);
      case 'set-enabled':
        if (!item || item.on === action.on) return;
        item.on = action.on;
        this.#save();
        return action.on ? this.#load(item) : this.#unload(item.id);
      case 'remove': {
        const texts = this.#host.texts();
        if (!item) return;
        const name = this.#name(this.#manifest(item.id, item.version), this.#folder(item.id, item.version));
        if (await window.confirmText(withName(texts.removeExtensionTitle, name), texts.removeExtensionDetail, texts.remove)) return this.#remove(item);
        return;
      }
      case 'options': {
        const manifest = item?.on ? this.#manifest(item.id, item.version) : {};
        const page = manifest.options_ui?.page ?? manifest.options_page;
        const url = page && item ? (URL.parse(page, originOf(item.id))?.href ?? '') : '';
        if (item && url.startsWith(originOf(item.id))) window.openFor(url, true);
      }
    }
  }

  press(id: string, window: BrowserHost, right: number, isClick = true): void {
    const wasOpen = this.#lastPopup.id === id && Date.now() - this.#lastPopup.at < toggleTime;
    this.#popup?.window.destroy();
    if (wasOpen) return;
    const contents = window.activeContents;
    const extension = this.#session.extensions.getExtension(id);
    const action = this.#toolbar.actionMap.get(id);
    if (!extension || !action) return;
    void (isClick ? this.#admit(id, contents) : Promise.resolve()).then(() => {
      if (!window.base.isDestroyed() && !contents?.isDestroyed()) this.#act(id, window, right, contents);
    });
  }

  #act(id: string, window: BrowserHost, right: number, contents: Electron.WebContents | undefined): void {
    const url = this.#toolbar.getPopupUrl(id, contents?.id ?? -1);
    if (url) return this.#openPopup(id, url, window, right);
    if (!contents) return;
    const tab = { id: contents.id, url: contents.getURL(), title: contents.getTitle(), active: true, windowId: window.base.id };
    this.#parts.router.sendEvent(id, 'browserAction.onClicked', tab);
  }

  async #admit(id: string, contents: Electron.WebContents | undefined): Promise<void> {
    if (!contents) return;
    const site = siteOf(contents);
    this.#clicked.set(contents, (this.#clicked.get(contents) ?? new Map<string, string>()).set(id, site));
    const item = this.#items.find((other) => other.id === id);
    const manifest = item && this.#manifest(id, item.version);
    if (!manifest || !/^https?:/.test(site) || this.#granted.get(id)?.includes(site) || !hostsAfterClick(manifest, [site]).length) return;
    const allowed = [...(manifest.host_permissions ?? []), ...hostsAfterClick(manifest, [])];
    if (!covers({ ...manifest, host_permissions: allowed }, contents.getURL())) await this.#reload(item);
  }

  async #reload(item: Item): Promise<void> {
    const { id } = item;
    if (this.#busy.has(id)) return;
    this.#busy.add(id);
    try {
      const { listeners } = this.#parts.router;
      const heard = [...listeners].flatMap(([name, all]) => all.filter(({ type, extensionId }) => type === 'service-worker' && extensionId === id).map((listener) => ({ name, listener })));
      this.#saveMenus();
      this.#kept.set(id, { action: this.#toolbar.actionMap.get(id), heard });
      this.#session.extensions.removeExtension(id);
      await this.#load(item);
      for (const page of this.#openPages(id)) page.reload();
    } finally {
      this.#kept.delete(id);
      this.#busy.delete(id);
    }
  }

  #restore(id: string): void {
    const item = this.#items.find((other) => other.id === id);
    if (item?.menus?.length && item.updatedFrom === undefined) this.#menus.set(id, new Map(item.menus.map((menu) => [menu.id, menu])));
    const { action, heard = [] } = this.#kept.get(id) ?? {};
    if (action) this.#toolbar.actionMap.set(id, action);
    const { listeners } = this.#parts.router;
    for (const { name, listener } of heard) listeners.set(name, [...(listeners.get(name) ?? []), listener]);
  }

  #openPages(id: string): Electron.WebContents[] {
    const shown = [...this.#pages].map((page) => page.webContents);
    return webContents.getAllWebContents().filter((contents) => contents.session === this.#session && contents.getURL().startsWith(originOf(id)) && (shown.includes(contents) || this.#parts.store.tabs.has(contents)));
  }

  #settleSoon(): void {
    if (this.#granted.size) this.#settling ??= setTimeout(() => void this.#settle(), accessTime);
  }

  async #settle(): Promise<void> {
    this.#settling = undefined;
    for (const [id, sites] of this.#granted) {
      const item = this.#items.find((other) => other.id === id && other.on);
      if (!item || sites.every((site) => this.#clickedSites(id).includes(site))) continue;
      if (this.#busy.has(id) || this.#popup?.id === id || this.#openPages(id).length) this.#settleSoon();
      else await this.#reload(item);
    }
  }

  #clickedSites(id: string): string[] {
    const tabs = webContents.getAllWebContents().filter((contents) => contents.session === this.#session && this.#wasClicked(id, contents));
    return [...new Set(tabs.map(siteOf))];
  }

  #wasClicked(id: string, contents: Electron.WebContents): boolean {
    const site = siteOf(contents);
    return /^https?:/.test(site) && this.#clicked.get(contents)?.get(id) === site;
  }

  async #photograph(id: string, manifest: Manifest, args: unknown[]): Promise<string> {
    const contents = this.#windowOf(undefined).activeContents;
    if (!contents || (!covers(manifest, contents.getURL()) && !this.#wasClicked(id, contents))) throw new Error('The extension was not clicked on this tab');
    const image = await contents.capturePage();
    const isPng = args.some((arg) => (arg as { format?: string } | null)?.format === 'png');
    return isPng ? image.toDataURL() : `data:image/jpeg;base64,${image.toJPEG(92).toString('base64')}`;
  }

  #capture(id: string, options: unknown, sender: Electron.WebContents | undefined): string {
    const contents = webContents.fromId((options as { targetTabId?: number } | undefined)?.targetTabId ?? this.#windowOf(undefined).activeContents?.id ?? -1);
    if (contents?.session !== this.#session || !this.#wasClicked(id, contents)) throw new Error('The extension was not clicked on this tab');
    const listener = webContents.getAllWebContents().find((other) => other.session === this.#session && other.getType() === 'remote' && other.getURL().startsWith(originOf(id))) ?? sender;
    if (!listener) throw new Error('The extension has no page that can receive the sound');
    this.#capturing.set(contents, id);
    return contents.getMediaSourceId(listener);
  }

  close(): void {
    const items = this.#items;
    this.#items = [];
    clearTimeout(this.#settling);
    this.closePages();
    for (const { id } of items) this.#unload(id);
  }

  closePages(): void {
    this.#popup?.window.destroy();
    for (const page of this.#pages) page.destroy();
  }

  #windowOf(id: number | undefined): BrowserHost {
    const windows = this.#host.windows();
    const focused = BaseWindow.getFocusedWindow();
    const window = windows.find(({ base }) => base.id === id) ?? windows.find(({ base }) => base === focused || base.getChildWindows().includes(focused!)) ?? windows[0];
    if (!window) throw new Error('There is no open window');
    return window;
  }

  #guardMessages(): void {
    const { router } = this.#parts;
    const { delegate } = router;
    const manifestOf = (id: string) => {
      const manifest = this.#session.extensions.getExtension(id)?.manifest as Manifest | undefined;
      const added = new Set(this.#added.get(id));
      return manifest && { ...manifest, host_permissions: (manifest.host_permissions ?? []).filter((pattern) => !added.has(pattern as string)) };
    };
    const clickedIn = (id: string) => (tab: unknown) => {
      const contents = typeof tab === 'number' && webContents.fromId(tab);
      return Boolean(contents && contents.session === this.#session && this.#wasClicked(id, contents));
    };
    const isOurs = (event: RouterEvent) => (event.type === 'service-worker' ? event.session : event.sender.session) === this.#session;
    const isFrom = (event: RouterEvent, id: string) => {
      if (!isExtensionId(id)) return false;
      const sender = event.type === 'service-worker' ? event.serviceWorker.scope : `${event.senderFrame?.origin}/`;
      return sender === originOf(id);
    };
    const answer = delegate.onRouterMessage;
    delegate.onRouterMessage = async (event, id, name, ...args) => {
      if (!isOurs(event)) return answer(event, id, name, ...args);
      const manifest = isFrom(event, id) ? manifestOf(id) : undefined;
      if (!manifest) throw new Error('Unknown sender');
      checkCall(id, manifest, name, args);
      if (name === 'permissions.contains') return holds(manifest, args[0]);
      if (name === 'tabs.captureVisibleTab') return this.#photograph(id, manifest, args);
      if (name === 'tabCapture.getMediaStreamId') return this.#capture(id, args[0], event.type === 'frame' ? event.sender : undefined);
      const result = await answer(event, id, name, ...args);
      if (name === 'tabs.update') this.#showUpdated(result, args);
      if (name.startsWith('contextMenus.')) this.#savingMenus ??= setImmediate(() => this.#saveMenus());
      const shown = trim(manifest, name, result, clickedIn(id));
      return name === 'tabs.query' && asksAboutPage(args[0]) ? (shown as object[]).filter((tab) => 'url' in tab) : shown;
    };
    delegate.onRemoteMessage = async () => {
      throw new Error('Unknown sender');
    };
    for (const method of ['onAddListener', 'onRemoveListener'] as const) {
      const change = delegate[method];
      delegate[method] = (event, id, name) => {
        if (!isOurs(event)) return change(event, id, name);
        const manifest = isFrom(event, id) ? manifestOf(id) : undefined;
        if (!manifest || !mayUse(manifest, name) || (event.type === 'frame' && event.senderFrame?.parent)) return;
        change(event, id, name);
        if (name === 'runtime.onInstalled' && method === 'onAddListener' && event.type === 'service-worker') this.#announce(id, event.serviceWorker);
      };
    }
    ipcMain.removeHandler('crx-msg');
    ipcMain.removeHandler('crx-msg-remote');
    ipcMain.removeAllListeners('crx-add-listener');
    ipcMain.removeAllListeners('crx-remove-listener');
    ipcMain.handle('crx-msg', delegate.onRouterMessage);
    ipcMain.on('crx-add-listener', (event, id: string, name: string) => void delegate.onAddListener(event as unknown as RouterEvent, id, name));
    ipcMain.on('crx-remove-listener', (event, id: string, name: string) => void delegate.onRemoveListener(event as unknown as RouterEvent, id, name));

    const send = router.sendEvent.bind(router);
    const isAdmitted = new WeakSet<object>();
    router.sendEvent = (target, name, ...args) => {
      const [info, tab] = args as [object, { id: number }];
      if (target && name === 'contextMenus.onClicked' && !isAdmitted.has(info)) {
        isAdmitted.add(info);
        return void this.#admit(target, webContents.fromId(tab.id)).then(() => router.sendEvent(target, name, ...args));
      }
      router.filterListeners(({ type, host, extensionId }) => type !== 'frame' || (!host!.isDestroyed() && host!.getURL().startsWith(originOf(extensionId))));
      for (const id of new Set((router.listeners.get(name) ?? []).map(({ extensionId }) => extensionId))) {
        const manifest = manifestOf(id);
        const shown = manifest && (target === undefined || target === id) ? (target ? args : trimEvent(manifest, name, args, clickedIn(id))) : null;
        if (shown) send(id, name, ...shown);
      }
    };
  }

  #announce(id: string, { versionId }: Electron.ServiceWorkerMain): void {
    const item = this.#items.find((other) => other.id === id);
    if (!item || (item.updatedFrom === undefined && item.menus)) return;
    const details = item.updatedFrom === undefined ? { reason: 'chrome_update' } : item.updatedFrom ? { reason: 'update', previousVersion: item.updatedFrom } : { reason: 'install' };
    delete item.updatedFrom;
    item.menus ??= [];
    this.#save();
    const { serviceWorkers } = this.#session;
    const tell = () => serviceWorkers.getWorkerFromVersionID(versionId)?.send('crx-runtime.onInstalled', details);
    if (versionId in serviceWorkers.getAllRunning()) return tell();
    const wait = (status: Electron.ServiceWorkersRunningStatusChangedEventParams) => {
      if (status.versionId !== versionId || status.runningStatus === 'starting') return;
      serviceWorkers.off('running-status-changed', wait);
      if (status.runningStatus === 'running') tell();
    };
    serviceWorkers.on('running-status-changed', wait);
  }

  #showUpdated(tab: unknown, args: unknown[]): void {
    const wanted = args.find((arg) => typeof arg === 'object' && arg !== null) as { active?: unknown } | undefined;
    const contents = wanted?.active === true && webContents.fromId((tab as { id?: number } | undefined)?.id ?? -1);
    if (contents) for (const window of this.#host.windows()) window.showContents(contents);
  }

  #openPopup(id: string, url: string, host: BrowserHost, right: number): void {
    if (!url.startsWith(originOf(id))) return;
    const window = this.#createPage(id, { parent: host.base, frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true });
    const { webContents } = window;
    host.base.once('closed', () => window.isDestroyed() || window.destroy());
    const popup = { id, window };
    let size = { width: popupSize.width, height: popupSize.height };
    const place = () => {
      const within = (value: number, most: number) => Math.min(Math.max(Math.ceil(value), popupSize.minimum), most);
      const area = host.base.getContentBounds();
      const width = within(size.width, Math.min(popupSize.widest, area.width - 2 * popupSize.margin));
      const height = within(size.height, popupSize.height);
      const x = Math.min(Math.max(right - width, popupSize.margin), area.width - width - popupSize.margin);
      window.setBounds({ x: Math.round(area.x + x), y: area.y + host.barBottom + popupSize.gap, width, height });
    };
    const close = () => window.destroy();
    webContents.on('preferred-size-changed', (_event, preferred) => {
      if (preferred.width < popupSize.minimum || preferred.height < popupSize.minimum) return;
      size = preferred;
      place();
    });
    webContents.on('before-input-event', (event, input) => {
      if (input.key !== 'Escape' || input.type !== 'keyDown') return;
      event.preventDefault();
      setImmediate(close);
    });
    host.base.on('focus', close);
    host.base.on('resize', close);
    window.once('closed', () => {
      if (!host.base.isDestroyed()) host.base.off('focus', close).off('resize', close);
      this.#lastPopup = { id, at: Date.now() };
      if (this.#popup === popup) this.#popup = null;
    });
    this.#popup = popup;
    place();
    webContents.loadURL(url).then(() => window.isDestroyed() || window.show(), () => window.isDestroyed() || window.destroy());
  }

  #openWindow(urls: string[], width = 480, height = 640): BaseWindow {
    const own = urls.length === 1 ? urls[0]!.match(/^chrome-extension:\/\/([a-p]{32})\//)?.[1] : undefined;
    if (!own) {
      const host = this.#windowOf(undefined);
      for (const url of urls) host.openFor(url, true);
      return host.base;
    }
    const within = (value: unknown, fallback: number) => (typeof value === 'number' && value >= 200 && value <= 2_000 ? Math.round(value) : fallback);
    const window = this.#createPage(own, { width: within(width, 480), height: within(height, 640), autoHideMenuBar: true, icon: windowIcon });
    this.#pages.add(window);
    window.once('closed', () => this.#pages.delete(window));
    window.once('ready-to-show', () => window.show());
    this.#library.addTab(window.webContents, window);
    window.webContents.loadURL(urls[0]!).catch(() => window.isDestroyed() || window.destroy());
    return window;
  }

  #createPage(id: string, options: Electron.BrowserWindowConstructorOptions): BrowserWindow {
    const window = new BrowserWindow({ ...options, show: false, backgroundColor: '#ffffff', webPreferences: { ...isolated, session: this.#session, enablePreferredSizeMode: true } });
    const { webContents } = window;
    const openTab = (url: string) => mayOpen(id, url) && this.#windowOf(undefined).openFor(url, true);
    webContents.setWindowOpenHandler(({ url }) => {
      setImmediate(openTab, url);
      return { action: 'deny' };
    });
    webContents.on('will-frame-navigate', (event) => {
      if (!event.isMainFrame || event.url.startsWith(originOf(id))) return;
      event.preventDefault();
      setImmediate(openTab, event.url);
    });
    webContents.on('context-menu', (_event, params) => this.#windowOf(undefined).editMenu(window, webContents, params));
    return window;
  }

  #folder(id: string, version: string): string {
    return path.join(this.#root, id, version);
  }

  #manifest(id: string, version: string): Manifest {
    try {
      const own = path.join(this.#folder(id, version), ownManifest);
      return JSON.parse(readFileSync(existsSync(own) ? own : path.join(this.#folder(id, version), 'manifest.json'), 'utf8')) as Manifest;
    } catch {
      return {};
    }
  }

  #name(manifest: Manifest, folder: string): string {
    return nameOf(manifest, this.#host.language(), (file) => {
      const target = path.join(folder, file);
      return existsSync(target) ? readFileSync(target, 'utf8') : undefined;
    });
  }

  #describe(manifest: Manifest): string[] {
    const texts = this.#host.texts();
    return grantsOf(manifest).map(({ text, hosts }) => withName(texts[text], hosts));
  }

  #icon(id: string, version: string): string {
    const { icons, action } = this.#manifest(id, version);
    return this.#actionIcon({ path: icons ?? action?.default_icon }, this.#folder(id, version));
  }

  #actionIcon(icon: Action['icon'], folder: string): string {
    const source = icon?.imageData ?? icon?.path;
    const key = typeof source === 'object' ? (preferredIcons.find((size) => source[size]) ?? Object.keys(source)[0]) : undefined;
    const value = typeof source === 'object' ? source[key!] : source;
    if (typeof value !== 'string') return '';
    if (icon?.imageData) return /^data:image\/png;base64,[\w+/=]+$/.test(value) && value.length < 200_000 ? value : '';
    const file = path.join(folder, value);
    if (!file.startsWith(folder + path.sep) || !/\.png$/i.test(file)) return '';
    if (!this.#icons.has(file)) this.#icons.set(file, existsSync(file) ? `data:image/png;base64,${readFileSync(file).toString('base64')}` : '');
    return this.#icons.get(file)!;
  }

  async #load(item: Item): Promise<void> {
    try {
      const extension = await this.#start(item);
      if (extension.id === item.id) return this.#host.changed();
      this.#session.extensions.removeExtension(extension.id);
      throw new Error('Extension has a different identity');
    } catch (error) {
      console.error(`Extension ${item.id} was not started`, error);
      item.on = false;
      this.#save();
    }
  }

  async #start({ id, version }: Item): Promise<Electron.Extension> {
    const folder = this.#folder(id, version);
    const [file, own] = [path.join(folder, 'manifest.json'), path.join(folder, ownManifest)];
    if (existsSync(own)) replaceFile(own, file);
    const manifest = this.#manifest(id, version);
    const sites = this.#clickedSites(id);
    const hosts = hostsAfterClick(manifest, sites).filter((host) => !manifest.host_permissions?.includes(host));
    if (!hosts.length) {
      this.#granted.delete(id);
      this.#added.delete(id);
      return this.#session.extensions.loadExtension(folder);
    }
    this.#added.set(id, hosts);
    if (sites.length) this.#granted.set(id, sites);
    else this.#granted.delete(id);
    replaceFile(file, own);
    let extension: Electron.Extension;
    try {
      writeFileSync(file, JSON.stringify({ ...manifest, host_permissions: [...(manifest.host_permissions ?? []), ...hosts] }));
      extension = await this.#session.extensions.loadExtension(folder);
    } finally {
      replaceFile(own, file);
    }
    await this.#awaken(id, manifest);
    return extension;
  }

  async #awaken(id: string, manifest: Manifest): Promise<void> {
    if (!manifest.background?.service_worker) return;
    for (const end = Date.now() + 3_000; Date.now() < end; await wait(25)) {
      if (await this.#session.serviceWorkers.startWorkerForScope(originOf(id)).then(() => true, () => false)) return;
    }
  }

  #saveMenus(): void {
    clearImmediate(this.#savingMenus);
    this.#savingMenus = undefined;
    const before = JSON.stringify(this.#items);
    for (const item of this.#items) if (this.#session.extensions.getExtension(item.id)) item.menus = [...(this.#menus.get(item.id)?.values() ?? [])];
    if (JSON.stringify(this.#items) !== before) this.#save();
  }

  #unload(id: string): void {
    this.#granted.delete(id);
    this.#added.delete(id);
    if (this.#popup?.id === id) this.#popup.window.destroy();
    for (const contents of webContents.getAllWebContents()) {
      if (contents.session !== this.#session || !contents.getURL().startsWith(originOf(id))) continue;
      for (const window of this.#host.windows()) window.closeContents(contents);
    }
    for (const page of this.#pages) if (page.webContents.getURL().startsWith(originOf(id))) page.destroy();
    if (this.#session.extensions.getExtension(id)) this.#session.extensions.removeExtension(id);
    this.#host.changed();
  }

  async #remove(item: Item): Promise<void> {
    this.#items = this.#items.filter((other) => other !== item);
    this.#save();
    if (item.on) await this.#forgetSettings(item.id);
    this.#unload(item.id);
    await this.#session.clearData({ origins: [originOf(item.id).slice(0, -1)] }).catch((error) => console.error('Extension data was not cleared', error));
    await this.#sweepFiles();
  }

  async #forgetSettings(id: string): Promise<void> {
    const page = this.#createPage(id, {});
    try {
      await page.loadURL(`${originOf(id)}manifest.json`);
      await page.webContents.executeJavaScript('chrome.storage ? Promise.all([chrome.storage.local.clear(), chrome.storage.sync.clear()]).then(() => true) : true');
    } catch (error) {
      console.error(`Settings of extension ${id} will be deleted at the next start`, error);
    } finally {
      page.destroy();
    }
  }

  async #install(id: string, window: BrowserHost): Promise<void> {
    if (this.#busy.has(id)) return;
    this.#busy.add(id);
    const texts = this.#host.texts();
    try {
      const own = officials[id]?.package;
      if (!own && !this.#host.mayUseStore()) {
        if (!(await window.confirmText(texts.webStoreTitle, texts.webStoreDetail, texts.webStoreTurnOn))) return;
        this.#host.allowStore();
      }
      await this.#add(id, await this.#download(id), own ? withName(texts.extensionSourceAuthor, `github.com/${own.repo}`) : texts.extensionSource, window);
    } catch (error) {
      this.#refuse(id, error, window);
    } finally {
      this.#busy.delete(id);
    }
  }

  async #installFile(window: BrowserHost): Promise<void> {
    const file = await window.pickExtension();
    if (!file) return;
    const texts = this.#host.texts();
    let id = '';
    try {
      const found = await this.#opened(async () => {
        if ((await stat(file)).size > largestDownload) throw new Refused('extensionTooLarge');
        return openPackage(await readFile(file));
      });
      const before = this.#items.find((other) => other.id === found.id);
      if (officials[found.id]?.package || (!found.isSigned && (officials[found.id] || (before && (!before.fromFile || before.signed))))) throw new Refused('extensionKnown');
      if (this.#busy.has(found.id)) return;
      this.#busy.add((id = found.id));
      await this.#add(id, found, withName(found.isSigned ? texts.extensionSourceSigned : texts.extensionSourceFile, path.basename(file)), window, true, found.isSigned);
    } catch (error) {
      this.#refuse(path.basename(file), error, window);
    } finally {
      this.#busy.delete(id);
    }
  }

  #refuse(what: string, error: unknown, window: BrowserHost): void {
    const texts = this.#host.texts();
    console.error(`Extension ${what} was not added`, error);
    window.tell(texts.extensionFailed, texts[error instanceof Refused ? error.reason : 'extensionTryAgain']);
  }

  async #add(id: string, { files, manifest }: Fetched, source: string, window: BrowserHost, fromFile = false, signed = false): Promise<void> {
    const texts = this.#host.texts();
    const refusal = refusalOf(manifest);
    if (refusal) throw new Refused(refusal);
    const name = nameOf(manifest, this.#host.language(), (file) => files.get(file)?.toString('utf8'));
    const gaps = gapsOf(manifest).map((gap) => texts[gap]);
    const official = officials[id];
    const before = this.#items.find((other) => other.id === id);
    const detail = [
      gaps.length ? withName(texts.extensionGaps, gaps.join(', ')) : texts.extensionLimits,
      official ? withName(texts.extensionOfficial, `${official.publisher} (${new URL(official.site).host})`) : '',
      `${source}\n${withName(texts.extensionId, id)}`,
      fromFile && before ? withName(texts.extensionReplaces, before.version) : '',
      [texts.extensionWillBeAbleTo, ...(this.#describe(manifest).length ? this.#describe(manifest) : [texts.grantNothing]).map((grant) => `• ${grant}`)].join('\n'),
      texts.extensionTrust,
    ].filter(Boolean).join('\n\n');
    if (!(await window.confirmText(withName(texts.addExtensionTitle, name), detail, texts.addExtension))) return;
    await this.#write(id, manifest, files);
    this.#unload(id);
    const item: Item = { id, version: manifest.version!, on: true, waiting: null, updatedFrom: before?.version ?? null, ...(fromFile && { fromFile }), ...(signed && { signed }) };
    this.#items = [...this.#items.filter((other) => other.id !== id), item];
    this.#save();
    await this.#load(item);
    if (!item.on) throw new Refused('extensionDamaged');
  }

  async #opened<Result>(open: () => Promise<Result>): Promise<Result> {
    try {
      return await open();
    } catch (error) {
      if (error instanceof Refused) throw error;
      console.error('An extension file was refused', error);
      throw new Refused(error instanceof TooLarge ? 'extensionTooLarge' : error instanceof NotAnExtension ? 'extensionNotInFile' : 'extensionDamaged');
    }
  }

  async #download(id: string): Promise<Fetched> {
    const own = officials[id]?.package;
    const fetched = await (own ? this.#fromAuthor(own) : this.#fromStore(id));
    const refusal = refusalOf(fetched.manifest);
    if (refusal) throw new Refused(refusal);
    return fetched;
  }

  async #findOffer(own: AuthorPackage): Promise<Offer> {
    const response = await this.#fetch(releasesOf(own));
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const offer = newestOffer(JSON.parse((await this.#read(response, largestList)).toString('utf8')), own);
    if (!offer) throw new Refused('extensionNoFile');
    return offer;
  }

  async #fromAuthor(own: AuthorPackage): Promise<Fetched> {
    const { url, hash } = await this.#findOffer(own);
    const response = await this.#fetch(url);
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const file = await this.#read(response, largestDownload);
    return this.#opened(async () => {
      if (createHash('sha256').update(file).digest('hex') !== hash) throw new Error('The file is not the one its author published');
      const files = readZip(file);
      return { files, manifest: { ...manifestIn(files), key: own.key } };
    });
  }

  async #fromStore(id: string): Promise<Fetched> {
    const query = new URLSearchParams({ response: 'redirect', prodversion: process.versions.chrome, acceptformat: 'crx3', x: `id=${id}&uc` });
    const response = await this.#fetch(`${store}?${query}`);
    if (response.status === 204 || response.status === 404) throw new Refused('extensionMissing');
    if (!response.ok) throw new Error(`The store answered ${response.status}`);
    const file = await this.#read(response, largestDownload);
    return this.#opened(async () => {
      const { files, key } = openCrx(file, id);
      return { files, manifest: { ...manifestIn(files), key } };
    });
  }

  async #read({ body }: Response, most: number): Promise<Buffer> {
    if (!body) throw new Error('The answer is empty');
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > most) throw new Refused('extensionTooLarge');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  #fetch(url: string): Promise<Response> {
    return sessions.fromPartition('mellow-service').fetch(url, { credentials: 'omit', cache: 'no-store' });
  }

  async #write(id: string, manifest: Manifest, files: Map<string, Buffer>): Promise<void> {
    const folder = this.#folder(id, manifest.version!);
    const temporary = path.join(this.#root, `${id}.tmp`);
    await rm(temporary, { recursive: true, force: true });
    for (const [name, data] of files) {
      const file = path.join(temporary, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, data);
    }
    for (const name of ['_metadata', ownManifest]) await rm(path.join(temporary, name), { recursive: true, force: true });
    await writeFile(path.join(temporary, 'manifest.json'), JSON.stringify(manifest));
    await mkdir(path.dirname(folder), { recursive: true });
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
    await rename(temporary, folder);
  }

  async #updateDaily(): Promise<void> {
    if (Date.now() - this.#checked < maxAge) return;
    const own = this.#items.flatMap(({ id }) => (officials[id]?.package ? [{ id, own: officials[id].package }] : []));
    const fromStore = this.#host.mayUseStore() ? this.#items.filter(isFromStore) : [];
    if (!own.length && !fromStore.length) return;
    const answers = await Promise.allSettled([
      ...own.map(async ({ id, own }): Promise<[string, string][]> => [[id, (await this.#findOffer(own)).version]]),
      ...(fromStore.length ? [this.#askStore(fromStore)] : []),
    ]);
    for (const answer of answers) if (answer.status === 'rejected') console.error('Extensions were not checked', answer.reason);
    const found = answers.flatMap((answer) => (answer.status === 'fulfilled' ? [answer.value] : []));
    if (!found.length) return;
    this.#checked = Date.now();
    this.#save();
    for (const [id, version] of found.flat()) {
      const item = this.#items.find((other) => other.id === id);
      if (item && !item.fromFile && isVersion(version) && isNewer(version, item.waiting ?? item.version)) await this.#update(item);
    }
  }

  async #askStore(items: Item[]): Promise<[string, string][]> {
    const query = new URLSearchParams({ response: 'updatecheck', prodversion: process.versions.chrome, acceptformat: 'crx3' });
    for (const { id, version } of items) query.append('x', `id=${id}&v=${version}&uc`);
    const response = await this.#fetch(`${store}?${query}`);
    if (!response.ok) throw new Error(`The store answered ${response.status}`);
    const answer = await response.text();
    return [...answer.matchAll(/<app\b[^>]*\bappid="([a-p]{32})"[^>]*>(.*?)<\/app>/gs)].map(([, id, body]) => [id!, body!.match(/<updatecheck\b[^>]*\bversion="([\d.]+)"/)?.[1] ?? '']);
  }

  async #update(item: Item): Promise<void> {
    if (this.#busy.has(item.id)) return;
    this.#busy.add(item.id);
    try {
      const { files, manifest } = await this.#download(item.id);
      if (!isNewer(manifest.version!, item.version)) return;
      if (widens(this.#manifest(item.id, item.version), manifest)) item.waiting = manifest.version!;
      else {
        await this.#write(item.id, manifest, files);
        Object.assign(item, { version: manifest.version!, waiting: null, updatedFrom: item.updatedFrom === null ? null : item.version });
      }
      if (this.#items.includes(item)) this.#save();
    } catch (error) {
      console.error(`Extension ${item.id} was not updated`, error);
    } finally {
      this.#busy.delete(item.id);
    }
  }

  async #sweepFiles(): Promise<void> {
    const running = new Set(this.#session.extensions.getAllExtensions().map((extension) => extension.path));
    const kept = new Map(this.#items.map(({ id, version }) => [id, version]));
    const doomed = names(this.#root).flatMap((id) => {
      const folder = path.join(this.#root, id);
      if (this.#busy.has(id.replace(/\.tmp$/, ''))) return [];
      if (!kept.has(id)) return [folder];
      return names(folder).filter((version) => version !== kept.get(id)).map((version) => path.join(folder, version)).filter((each) => !running.has(each));
    });
    await this.#delete(doomed);
  }

  async #sweepSettings(): Promise<void> {
    const doomed: string[] = [];
    for (const area of ['Local Extension Settings', 'Sync Extension Settings', 'Managed Extension Settings']) {
      const folder = path.join(this.#session.storagePath!, area);
      doomed.push(...names(folder).filter((id) => isExtensionId(id) && !this.has(id)).map((id) => path.join(folder, id)));
    }
    await this.#delete(doomed);
  }

  async #delete(folders: string[]): Promise<void> {
    await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true }).catch((error) => console.error('An extension folder was not deleted', error))));
  }

  #save(): void {
    this.#host.changed();
    try {
      writeJson(this.#file, { items: this.#items, checked: this.#checked });
    } catch (error) {
      console.error('Extensions were not saved', error);
    }
  }
}
