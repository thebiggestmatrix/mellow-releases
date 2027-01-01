import { app, MessageChannelMain, WebContentsView } from 'electron';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { maxAddressLength } from '../shared/address.ts';
import type { Found, Login, SavedPage, Share, TabGroup, Tuning, Tweak } from '../shared/commands.ts';
import type { Palette } from '../shared/palette.ts';
import { crashed, flooded } from '../shared/page-error.ts';
import { soundCode, videoCode } from './float.ts';
import { darken } from './dimming.ts';
import { fetchIcon } from './favicon.ts';
import { type Direction, directionOf } from './gesture.ts';
import { longestTrail } from './library.ts';
import { Logins } from './logins.ts';
import { pageImage, unrollCode } from './page-image.ts';
import type { Outfit } from './styles.ts';

export const isolated: Electron.WebPreferences = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInSubFrames: false,
  webSecurity: true,
  webviewTag: false,
  spellcheck: false,
};

export type TabHost = {
  session: Electron.Session;
  changed(): void;
  attached(contents: Electron.WebContents): void;
  visited(url: string): void;
  named(url: string, title: string): void;
  iconFound(url: string, favicon: string): void;
  closed(tab: Tab): void;
  slept(tab: Tab, view: WebContentsView): void;
  keepsAwake(contents: Electron.WebContents): boolean;
  sleepAfter(): number;
  scrolling(): Tuning['scrolling'];
  stillsPictures(): boolean;
  outfit(url: string): Outfit;
  gestures(): boolean;
  gestured(tab: Tab, direction: Direction): boolean;
  dims(url: string): boolean;
  picked(tab: Tab, found: unknown): void;
  zoom(url: string): number;
  zoomed(by: 1 | -1): void;
  focused(tab: Tab): void;
  pointed(tab: Tab, isAtTop: boolean): void;
  neared(tab: Tab, isAtLeft: boolean): void;
  confirmLeave(tab: Tab): boolean;
  trusts(url: string, certificate: Electron.Certificate): boolean;
  refuses(url: string): boolean;
  readonly tweaks: readonly Tweak[];
  silenceText(): string;
  contextMenu(tab: Tab, params: Electron.ContextMenuParams): void;
  key(event: Electron.Event, input: Electron.Input, only?: 'toggle-tools'): void;
  asked(tab: Tab): void;
  linked(opener: Tab, url: string): void;
  glanced(opener: Tab, url: string): void;
  dismissed(tab: Tab): boolean;
  opened(opener: Tab, details: Electron.HandlerDetails, contents?: Electron.WebContents): Electron.WebContents;
};

const maxTitleLength = 300;
const longestLook = 1_000;
const longestPicture = 30_000;
const swipePause = 700;
const gestureLifetime = 5_000;
const gestures = new Set(['mouseDown', 'mouseUp', 'keyDown', 'rawKeyDown', 'touchEnd']);
const leftEdge = 6;
const menuOpensOnPress = process.platform !== 'win32';
const canOpenInTab = (url: string) => url === '' || url === 'about:blank' || /^(https?|blob):/i.test(url);
const isSameExtension = (url: string, opener: string) => /^chrome-extension:\/\/[a-p]{32}\//.test(url) && opener.startsWith(url.slice(0, 52));
const aborted = -3;
const blocked = -20;
const ownWorld = 1_000;
const readerWorld = 1_001;
const pickerWorld = 1_002;
const isAlive = (contents: Electron.WebContents) => !contents.isDestroyed() && !contents.mainFrame.isDestroyed();
const longestMessage = 2_000;
const unresponsiveAfter = 1_500;

let nextId = 1;

const runInPage = (contents: Pick<Electron.WebContents, 'postMessage'>, world: number, code: string, isAsked = false) => new Promise<unknown>((resolve) => {
  const { port1, port2 } = new MessageChannelMain();
  port1.once('message', ({ data }) => {
    resolve(data);
    port1.close();
  });
  port1.once('close', () => resolve(false));
  port1.start();
  contents.postMessage('page:run', { world, code, isAsked }, [port2]);
});

export type ReaderLook = Palette['light'] & { accent: string; isDark: boolean };

export class Tab {
  readonly id = nextId++;
  url = '';
  title = '';
  favicon = '';
  error: number | null = null;
  loading = false;
  fullScreen = false;
  pinned = false;
  group: TabGroup | null = null;
  used = 0;
  seen = Date.now();
  reading = false;
  hiding = false;
  muted = false;
  wasClosed = false;
  found: Found | null = null;
  back: SavedPage[] = [];
  ahead: SavedPage[] = [];
  sharing = false;
  view: WebContentsView | null = null;
  readonly origins = new Set<string>();
  readonly #host: TabHost;
  #lastGesture = -Infinity;
  #iconRequest = 0;
  #search = -1;
  #closing: NodeJS.Timeout | undefined;
  #resting: NodeJS.Timeout | undefined;
  #shaped: { view: WebContentsView; radius: number; zoom: number } | null = null;
  #fallingAsleep = false;
  #memory: Electron.RestoreOptions | null = null;
  #going = '';
  #readLook = '';
  #scrolling: Tuning['scrolling'] | null = null;
  #stilled: { contents: Electron.WebContents; isStill: boolean } | null = null;
  #worn = '';
  #isFlooding = false;
  #pictured = false;
  #swiped = -Infinity;
  held = false;
  floating = false;
  floatsAlone = false;
  #picking: (Share & { decide(grant: Electron.Streams | null): void }) | null = null;
  readonly #logins = new Logins();

  constructor(host: TabHost, contents?: Electron.WebContents) {
    this.#host = host;
    if (contents) {
      this.url = contents.getURL() || 'about:blank';
      contents.once('did-navigate', () => (this.#shaped = null));
      this.#attach(new WebContentsView({ webContents: contents, webPreferences: this.#preferences }));
    }
  }

  get contents(): Electron.WebContents | undefined {
    return this.view?.webContents;
  }

  get asleep(): boolean {
    return this.view === null && this.url !== '';
  }

  get sound(): 'on' | 'muted' | null {
    if (this.muted) return 'muted';
    return this.contents?.isCurrentlyAudible() ? 'on' : null;
  }

  get playing(): 'on' | 'held' | null {
    if (!this.contents) return null;
    return this.held ? 'held' : this.contents.isCurrentlyAudible() ? 'on' : null;
  }

  get login(): Login | null {
    return this.#logins.first;
  }

  get share(): Share | null {
    return this.#picking && { id: this.#picking.id, host: this.#picking.host, audio: this.#picking.audio };
  }

  get isAsking(): boolean {
    return this.#logins.first !== null || this.#picking !== null;
  }

  get showsPage(): boolean {
    return this.view !== null && this.url !== '' && this.error === null;
  }

  navigate(url: string, options?: Electron.LoadURLOptions): void {
    this.url = url;
    const view = this.view ?? this.#attach(this.#createView());
    this.error = null;
    this.#host.changed();
    view.webContents.loadURL(url, options).catch(() => undefined);
  }

  follow(url: string): void {
    this.view!.webContents.loadURL(url).catch(() => undefined);
  }

  wake(): void {
    clearTimeout(this.#resting);
    if (!this.asleep) return;
    if (!this.#memory && this.back.length + this.ahead.length) this.#memory = { entries: [...this.back, { url: this.url, title: this.title }, ...this.ahead], index: this.back.length };
    if (!this.#memory) return this.navigate(this.url);
    const { webContents } = this.#attach(this.#createView());
    const { title, favicon } = this;
    webContents.once('did-navigate', () => Object.assign(this, { title, favicon }));
    webContents.navigationHistory.restore(this.#memory).catch(() => undefined);
    this.#memory = null;
    this.#host.changed();
  }

  rest(): void {
    clearTimeout(this.#resting);
    const minutes = this.#host.sleepAfter();
    if (minutes) this.#resting = setTimeout(() => this.#sleep(), minutes * 60_000);
  }

  shape(radius: number, zoom: number): void {
    const { view } = this;
    if (!view || (this.#shaped?.view === view && this.#shaped.radius === radius && this.#shaped.zoom === zoom)) return;
    this.#shaped = { view, radius, zoom };
    view.setBorderRadius(radius);
    view.webContents.setZoomMode('isolated');
    view.webContents.setZoomFactor(zoom / 100);
  }

  find(text: string, forward: boolean, isFresh: boolean): void {
    if (!this.showsPage) return;
    this.found = { ...(this.found ?? { current: 0, total: null }), text };
    if (text) this.#search = this.contents!.findInPage(text, { forward, findNext: isFresh });
    else this.stopFinding('clearSelection');
    this.#host.changed();
  }

  stopFinding(action: 'clearSelection' | 'keepSelection'): void {
    this.#search = -1;
    this.found &&= { ...this.found, current: 0, total: null };
    this.contents?.stopFindInPage(action);
  }

  async read(look: ReaderLook): Promise<boolean> {
    const { contents, url } = this;
    if (!contents || !this.showsPage) return true;
    const code = await readFile(path.join(app.getAppPath(), 'dist', 'reader.js'), 'utf8');
    this.#readLook = JSON.stringify(look);
    const isFound = await runInPage(contents, readerWorld, `${code};readerCode.open(${this.#readLook})`);
    if (this.contents !== contents || this.url !== url) return true;
    this.reading = isFound === true;
    if (this.reading) contents.focus();
    this.#host.changed();
    return this.reading;
  }

  repaint(look: ReaderLook): void {
    const next = JSON.stringify(look);
    if (!this.reading || next === this.#readLook) return;
    this.#readLook = next;
    this.#inReader(`paint(${next})`);
  }

  stopReading(): void {
    if (!this.reading) return;
    this.reading = false;
    this.#inReader('close()');
    this.#host.changed();
  }

  #inReader(call: string): void {
    if (this.contents) void runInPage(this.contents, readerWorld, `globalThis.mellowReader?.${call}`);
  }

  #ask(frames: Electron.WebFrameMain[], code: string, isAsked = false): Promise<number[]> {
    return Promise.all(frames.map(async (frame) => Number(await Promise.race([runInPage(frame, ownWorld, code, isAsked), new Promise((resolve) => setTimeout(resolve, longestLook))])) || 0));
  }

  async float(onlyPlaying = false, isWanted = () => true): Promise<boolean> {
    const frames = this.#frames;
    const sizes = await this.#ask(frames, videoCode('look', onlyPlaying));
    const largest = Math.max(0, ...sizes);
    if (!largest) return false;
    const frame = frames[sizes.indexOf(largest)]!;
    if (!isWanted() || frame.isDestroyed()) return true;
    this.floatsAlone = onlyPlaying;
    void runInPage(frame, ownWorld, videoCode('enter', onlyPlaying), true);
    return true;
  }

  land(): void {
    this.floating = this.floatsAlone = false;
    for (const frame of this.#frames) void runInPage(frame, ownWorld, videoCode('leave'));
  }

  still(): void {
    const { contents } = this;
    const isStill = this.#host.stillsPictures();
    if (!contents || (this.#stilled?.contents === contents && this.#stilled.isStill === isStill)) return;
    this.#stilled = { contents, isStill };
    contents.setImageAnimationPolicy(isStill ? 'noAnimation' : 'animate');
  }

  glide(): void {
    const scrolling = this.#host.scrolling();
    if (scrolling === this.#scrolling || !this.contents) return;
    this.#scrolling = scrolling;
    for (const frame of this.#frames) frame.send('page:scrolling', scrolling);
  }

  get #frames(): Electron.WebFrameMain[] {
    return this.contents && isAlive(this.contents) ? this.contents.mainFrame.framesInSubtree : [];
  }

  wear(): Outfit {
    const outfit = this.#host.outfit(this.contents!.mainFrame.url);
    this.#worn = JSON.stringify(outfit);
    return outfit;
  }

  dress(): void {
    if (!this.contents || !isAlive(this.contents)) return;
    const last = this.#worn;
    this.wear();
    if (this.#worn !== last) this.contents.mainFrame.send('page:outfit');
  }

  dim(): void {
    const { contents } = this;
    if (!contents || !isAlive(contents) || this.#pictured) return;
    const isDimmed = contents.debugger.isAttached();
    if (this.#host.dims(this.#going || this.url) === isDimmed) return;
    if (!isDimmed) return darken(contents);
    contents.debugger.detach();
    contents.invalidate();
  }

  async picture(): Promise<{ image: Buffer; isWhole: boolean } | null> {
    const { contents } = this;
    if (!contents || !this.showsPage || this.#pictured) return null;
    const engine = contents.debugger;
    const isOwn = !engine.isAttached();
    this.#pictured = true;
    let place: unknown;
    let timer: NodeJS.Timeout | undefined;
    try {
      if (isOwn) engine.attach('1.3');
      const late = new Promise<never>((_resolve, reject) => (timer = setTimeout(() => reject(new Error('The page was not captured in time')), longestPicture)));
      const take = async () => {
        place = await runInPage(contents, ownWorld, unrollCode);
        return pageImage(engine);
      };
      return await Promise.race([take(), late]);
    } finally {
      clearTimeout(timer);
      this.#pictured = false;
      if (isAlive(contents)) {
        if (isOwn && engine.isAttached()) engine.detach();
        if (Array.isArray(place)) void runInPage(contents, ownWorld, `scrollTo({ left: ${Number(place[0])}, top: ${Number(place[1])}, behavior: 'instant' })`);
        this.dim();
      }
    }
  }

  tire(): void {
    if (this.view) this.#sleep();
  }

  async hide(accent: string, place?: { x: number; y: number }): Promise<void> {
    const { contents } = this;
    if (!contents || !this.showsPage) return;
    this.stopReading();
    this.stopFinding('clearSelection');
    this.found = null;
    const wasHiding = this.hiding;
    this.hiding = true;
    this.#host.changed();
    const code = await readFile(path.join(app.getAppPath(), 'dist', 'picker.js'), 'utf8');
    const ask = (call: string) => (this.hiding && this.contents === contents ? runInPage(contents, pickerWorld, `if(!globalThis.pickerCode){${code}}pickerCode.${call}`) : null);
    if (place) {
      const zoom = contents.getZoomFactor();
      this.#host.picked(this, await ask(`at(${place.x / zoom},${place.y / zoom})`));
    }
    if (wasHiding) return;
    contents.focus();
    for (let found = await ask(`next(${JSON.stringify(accent)})`); found; found = await ask(`next(${JSON.stringify(accent)})`)) this.#host.picked(this, found);
  }

  stopHiding(): void {
    if (!this.hiding) return;
    this.hiding = false;
    if (this.contents) void runInPage(this.contents, pickerWorld, 'globalThis.pickerCode?.stop()');
    this.#host.changed();
  }

  mute(): void {
    this.muted = !this.muted;
    this.contents?.setAudioMuted(this.muted);
    this.#host.changed();
  }

  async hold(): Promise<boolean> {
    const { contents, held } = this;
    const found = await this.#ask(this.#frames, soundCode(held ? 'resume' : 'pause'), held);
    if (!contents || this.contents !== contents) return true;
    this.held = found.some(Boolean) && !(held && contents.isCurrentlyAudible());
    this.#host.changed();
    return held || this.held;
  }

  stop(): void {
    this.#dropQuestions();
    this.contents?.stop();
    this.#host.changed();
  }

  logIn(id: number, name: string, password: string): void {
    this.#logins.answer(id, name, password);
    this.#host.changed();
  }

  refuseLogin(id: number): void {
    this.#logins.refuse(id);
    this.#host.changed();
  }

  pickScreen(host: string, audio: boolean): Promise<Electron.Streams | null> {
    const { promise, resolve } = Promise.withResolvers<Electron.Streams | null>();
    if (this.#picking || !this.contents) return Promise.resolve(null);
    this.#picking = { id: nextId++, host, audio, decide: resolve };
    if (this.fullScreen) this.#leaveFullScreen(this.contents);
    this.#host.asked(this);
    return promise;
  }

  answerShare(id: number, grant: Electron.Streams | null): void {
    if (this.#picking?.id !== id) return;
    this.#picking.decide(grant);
    this.#picking = null;
    if (grant) this.sharing = true;
    this.#host.changed();
  }

  forget(url: string | null): void {
    const isKept = (page: SavedPage) => url !== null && page.url !== url;
    this.back = this.back.filter(isKept);
    this.ahead = this.ahead.filter(isKept);
    if (this.#memory) {
      const { entries, index = 0 } = this.#memory;
      const kept = entries.filter((entry, place) => place === index || isKept(entry));
      this.#memory = { entries: kept, index: kept.indexOf(entries[index]!) };
    }
    const history = this.contents?.navigationHistory;
    if (!history) return;
    for (let place = history.length() - 1; place >= 0; place--) {
      if (place !== history.getActiveIndex() && !isKept(history.getEntryAtIndex(place))) history.removeEntryAtIndex(place);
    }
  }

  holds(origin: string): boolean {
    return this.#frames.some((frame) => frame.origin === origin);
  }

  stopFlood(): void {
    if (!this.contents || !isAlive(this.contents)) return;
    this.#isFlooding = true;
    this.contents.forcefullyCrashRenderer();
  }

  reload(fresh: boolean): void {
    if (fresh) this.contents?.reloadIgnoringCache();
    else this.contents?.reload();
  }

  close(): void {
    const { contents } = this;
    this.wasClosed = true;
    if (!contents) return this.#host.closed(this);
    this.#remember(contents);
    this.#fallingAsleep = false;
    clearTimeout(this.#closing);
    this.#closing = setTimeout(() => contents.close(), unresponsiveAfter);
    contents.close({ waitForBeforeUnload: true });
  }

  destroy(): void {
    this.contents?.close();
  }

  get #preferences(): Electron.WebPreferences {
    const { tweaks } = this.#host;
    const autoplayPolicy = tweaks.includes('noAutoplay') ? 'document-user-activation-required' : 'no-user-gesture-required';
    return { ...isolated, autoplayPolicy, experimentalFeatures: tweaks.includes('experimental'), nodeIntegrationInSubFrames: true, safeDialogs: true, safeDialogsMessage: this.#host.silenceText(), zoomMode: 'isolated', zoomFactor: this.#host.zoom(this.url) / 100 };
  }

  #createView(): WebContentsView {
    return new WebContentsView({ webPreferences: { ...this.#preferences, session: this.#host.session } });
  }

  #remember({ navigationHistory }: Electron.WebContents): void {
    const entries = navigationHistory.getAllEntries();
    this.#memory = entries.length ? { entries, index: navigationHistory.getActiveIndex() } : null;
  }

  #mark({ navigationHistory }: Electron.WebContents): void {
    const pages = navigationHistory.getAllEntries().map(({ url, title }) => ({ url, title }));
    const place = navigationHistory.getActiveIndex();
    this.back = pages.slice(Math.max(0, place - longestTrail), place);
    this.ahead = pages.slice(place + 1, place + 1 + longestTrail);
  }

  #dropQuestions(): void {
    this.#logins.clear();
    this.#picking?.decide(null);
    this.#picking = null;
  }

  #leaveFullScreen(contents: Electron.WebContents): void {
    this.fullScreen = false;
    this.#host.changed();
    void runInPage(contents, ownWorld, 'document.exitFullscreen()');
  }

  #sleep(): void {
    const { contents } = this;
    if (!contents) return;
    const isBusy = !this.showsPage || this.loading || this.floating || contents.isCurrentlyAudible() || this.isAsking || contents.isDevToolsOpened() || this.#host.keepsAwake(contents);
    if (isBusy || !/^https?:/i.test(this.url)) return this.rest();
    this.#remember(contents);
    this.#fallingAsleep = true;
    contents.close({ waitForBeforeUnload: true });
  }

  #attach(view: WebContentsView): WebContentsView {
    const contents = view.webContents;
    const update = (change: Partial<Pick<Tab, 'url' | 'title' | 'favicon' | 'error' | 'loading' | 'fullScreen'>>) => {
      Object.assign(this, change);
      this.#host.changed();
    };
    const verdict = (url: string) => (this.#host.refuses(url) ? blocked : null);
    this.view = view;
    this.found = null;
    this.reading = this.hiding = this.held = false;
    this.fullScreen = false;
    contents.setAudioMuted(this.muted);
    contents.setWebRTCIPHandlingPolicy(this.#host.tweaks.includes('strictWebrtc') ? 'disable_non_proxied_udp' : 'default_public_interface_only');

    contents.on('did-start-loading', () => update({ loading: true }));
    contents.on('did-stop-loading', () => {
      const shown = this.error === null && isAlive(contents) && contents.mainFrame.url;
      update({ loading: false, url: shown || this.url });
    });
    contents.on('did-start-navigation', ({ url, isMainFrame, isSameDocument }) => {
      if (!isMainFrame || isSameDocument) return;
      this.held = false;
      this.#going = url;
      this.#dropQuestions();
      const error = verdict(url);
      update(error === null ? { error } : { url, title: '', favicon: '', error });
    });
    contents.on('did-redirect-navigation', ({ url, isMainFrame }) => {
      if (!isMainFrame) return;
      this.#going = url;
      this.origins.add(URL.parse(url)?.origin ?? '');
    });
    contents.on('login', (event, details, server, answer) => {
      event.preventDefault();
      const origin = URL.parse(details.url)?.origin;
      const isExpected = server.isProxy || [this.#going, contents.getURL()].some((page) => URL.parse(page)?.origin === origin);
      if (!isExpected) return answer();
      this.#logins.ask(details, server, answer);
      if (!this.#logins.first) return;
      if (details.isRequestForNavigation && details.url === this.#going) this.url = details.url;
      this.#host.asked(this);
    });
    contents.on('did-navigate', (_event, url, status) => {
      this.origins.add(URL.parse(url)?.origin ?? '');
      this.#iconRequest++;
      this.found = null;
      this.reading = this.hiding = this.floating = this.floatsAlone = false;
      this.sharing = false;
      this.#mark(contents);
      update({ ...(url === this.url ? {} : { url, title: '', favicon: '' }), error: verdict(url) });
      if (this.error !== null) {
        const reload = () => (contents.isDestroyed() ? undefined : contents.loadURL(url));
        return void contents.session.clearStorageData({ origin: new URL(url).origin, storages: ['serviceworkers'] }).then(reload).catch(() => undefined);
      }
      if (status < 400) this.#host.visited(url);
    });
    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!isMainFrame) return;
      this.#mark(contents);
      if (url.split('#')[0] !== this.url.split('#')[0]) this.stopReading();
      update({ url });
      this.#host.visited(url);
    });
    contents.on('did-fail-load', (_event, code, _description, url, isMainFrame) => {
      if (!isMainFrame) return;
      if (code === aborted) {
        const shown = contents.getURL() || this.url;
        update({ url: shown, error: verdict(shown) });
      }
      else update({ url: url || this.url, title: '', favicon: '', error: code });
    });
    contents.on('certificate-error', (event, url, _error, certificate, answer) => {
      if (!this.#host.trusts(url, certificate)) return;
      event.preventDefault();
      answer(true);
    });
    contents.on('render-process-gone', (_event, { reason }) => {
      this.sharing = false;
      this.#dropQuestions();
      if (reason !== 'clean-exit') update({ error: this.#isFlooding ? flooded : crashed, loading: false });
      this.#isFlooding = false;
    });
    contents.on('page-title-updated', (_event, title, isExplicit) => {
      update({ title: title.slice(0, maxTitleLength) });
      if (isExplicit) this.#host.named(this.url, this.title);
    });
    contents.on('page-favicon-updated', async (_event, [icon]) => {
      const request = ++this.#iconRequest;
      const favicon = await fetchIcon(contents.session, icon, contents.getURL());
      if (request !== this.#iconRequest || this.view !== view) return;
      update({ favicon });
      this.#host.iconFound(this.url, favicon);
    });
    contents.on('found-in-page', (_event, { requestId, activeMatchOrdinal, matches, finalUpdate }) => {
      if (!this.found || !finalUpdate || requestId !== this.#search) return;
      this.found = { ...this.found, current: activeMatchOrdinal, total: matches };
      this.#host.changed();
    });
    contents.on('audio-state-changed', ({ audible }) => {
      if (audible) this.held = false;
      this.#host.changed();
    });
    contents.on('zoom-changed', (_event, direction) => this.#host.zoomed(direction === 'in' ? 1 : -1));
    contents.on('focus', () => this.#host.focused(this));
    let start: { x: number; y: number } | null = null;
    let menu: Electron.ContextMenuParams | null = null;
    let isMenuDue = false;
    contents.on('before-mouse-event', (event, { type, x, y, button }) => {
      if (type === 'mouseMove') this.#host.pointed(this, y <= 1);
      if (type === 'mouseMove' || type === 'mouseLeave') this.#host.neared(this, type === 'mouseMove' && x < leftEdge && (button as string) === 'none');
      if (type === 'mouseDown') {
        start = button === 'right' ? { x, y } : null;
        menu = null;
        isMenuDue = false;
      }
      if (type !== 'mouseUp' || button !== 'right' || !start) return;
      const direction = directionOf(x - start.x, y - start.y);
      const held = menu;
      start = menu = null;
      if (direction && this.#host.gestured(this, direction)) {
        event.preventDefault();
        isMenuDue = menuOpensOnPress && !held;
      } else if (held) this.#host.contextMenu(this, held);
    });
    contents.on('enter-html-full-screen', () => update({ fullScreen: true }));
    contents.on('leave-html-full-screen', () => update({ fullScreen: false }));
    contents.on('will-prevent-unload', (event) => {
      this.#memory = null;
      if (this.#fallingAsleep) {
        this.#fallingAsleep = false;
        return this.rest();
      }
      clearTimeout(this.#closing);
      if (this.#host.confirmLeave(this)) event.preventDefault();
    });
    contents.on('context-menu', (_event, params) => {
      if (isMenuDue) isMenuDue = false;
      else if (start && this.#host.gestures()) menu = params;
      else this.#host.contextMenu(this, params);
    });
    contents.on('before-input-event', (event, input) => {
      if (input.key === 'Escape' && input.type === 'keyDown' && this.reading && !this.fullScreen) {
        event.preventDefault();
        return this.stopReading();
      }
      if (input.key === 'Escape' && input.type === 'keyDown' && this.hiding && !this.fullScreen) {
        event.preventDefault();
        return this.stopHiding();
      }
      if (input.key !== 'Escape' || (!this.fullScreen && (input.type !== 'keyDown' || !this.#host.dismissed(this)))) return this.#host.key(event, input);
      event.preventDefault();
      if (!this.fullScreen) return;
      this.#leaveFullScreen(contents);
    });
    (contents as unknown as NodeJS.EventEmitter).prependListener('-run-dialog', (info: { frame: Electron.WebFrameMain | null; messageText: string }) => {
      info.messageText = `${URL.parse(info.frame?.url ?? '')?.host || this.url}:\n\n${info.messageText.slice(0, longestMessage)}`;
    });
    contents.on('input-event', (_event, { type }) => {
      if (gestures.has(type)) this.#lastGesture = performance.now();
    });
    contents.ipc.on('page:floating', (_event, isFloating: unknown) => (this.floating = isFloating === true));
    contents.ipc.on('page:swipe', (_event, by: unknown) => {
      if ((by !== 1 && by !== -1) || performance.now() - this.#swiped < swipePause) return;
      if (this.#host.gestured(this, by < 0 ? 'back' : 'forward')) this.#swiped = performance.now();
    });
    contents.ipc.handle('page:scrolling', () => (this.#scrolling = this.#host.scrolling()));
    contents.ipc.on('glance', (_event, url: unknown) => {
      if (performance.now() - this.#lastGesture > gestureLifetime || typeof url !== 'string' || url.length > maxAddressLength || !/^https?:/i.test(url)) return;
      this.#lastGesture = -Infinity;
      this.#host.glanced(this, url);
    });
    contents.setWindowOpenHandler((details) => {
      if (performance.now() - this.#lastGesture > gestureLifetime || !(canOpenInTab(details.url) || isSameExtension(details.url, contents.getURL()))) return { action: 'deny' };
      this.#lastGesture = -Infinity;
      return {
        action: 'allow',
        outlivesOpener: true,
        createWindow: (options) => this.#host.opened(this, details, (options as { webContents?: Electron.WebContents }).webContents),
      };
    });
    contents.on('devtools-opened', () => {
      contents.devToolsWebContents?.on('input-event', (event, input) => {
        if (input.type === 'rawKeyDown') this.#host.key(event, { ...(input as unknown as Electron.Input), type: 'keyDown' }, 'toggle-tools');
      });
    });
    contents.on('devtools-open-url', (_event, url) => {
      if (/^https?:/i.test(url)) this.#host.linked(this, url);
    });
    contents.once('destroyed', () => {
      this.sharing = false;
      this.#dropQuestions();
      clearTimeout(this.#closing);
      clearTimeout(this.#resting);
      if (!this.#fallingAsleep) return this.#host.closed(this);
      this.#fallingAsleep = false;
      this.view = null;
      this.#host.slept(this, view);
    });
    this.#host.attached(contents);
    return view;
  }
}
