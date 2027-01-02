import { app, BaseWindow, BrowserWindow, clipboard, dialog, nativeTheme, powerMonitor, session, shell, WebContentsView } from 'electron';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { getDomain } from 'tldts';
import { displayAddress, engines, resolveAddress, searchAddress } from '../shared/address.ts';
import { barHeights, sideWidths, type Command, type DownloadCommand, type HiddenElement, type PanelName, parseCommand, parseExtensionAction, parseHistoryRequest, parseImportAction, parseSiteDataAction, type Profile, profileColors, type ProfileCommand, type ShareSource, type SiteDataAction, type Space, type StoredSettings, type TabGroup, type TabState, type Tuning, type Tweak, type UiState, zoomSteps, type PermissionKind } from '../shared/commands.ts';
import { defaultKeys } from '../shared/keys.ts';
import { type MessageKey, messages, type Messages, withName } from '../shared/i18n.ts';
import { glassTints, paletteOf } from '../shared/palette.ts';
import { framesOf, mostPanes } from '../shared/panes.ts';
import { contact, reportAddress, reportText, type reportWays } from '../shared/report.ts';
import { ask } from './ask.ts';
import { contextMenuItems, showContextMenu } from './context-menu.ts';
import { chooseDefaultBrowser, isDefaultBrowser } from './default-browser.ts';
import type { Downloads } from './downloads.ts';
import { storeItem } from './extension-rules.ts';
import type { BrowserHost, Extensions } from './extensions.ts';
import { freePath } from './file-name.ts';
import { enter, groupPlaces, moveGroup, newGroup, rejoin, settle } from './groups.ts';
import type { Guard } from './guard.ts';
import { addHidden, dropHidden, hiddenAt } from './hidden.ts';
import { otherBrowsers, runImport } from './imports.ts';
import type { Library, SavedList } from './library.ts';
import { consented, type Permissions } from './permissions.ts';
import { keepPicture, pictureExtensions, pictureFile } from './picture.ts';
import { keepReportFiles } from './report-files.ts';
import { screenSources } from './screen.ts';
import { uiUrl } from './sessions.ts';
import { readSettings, sitesIn, writeSettings } from './settings-file.ts';
import type { Sync } from './sync.ts';
import { awakeSites, ownEngines, ownWords, sideWidthOf, startPageOf } from './settings.ts';
import { ownerOf, type SiteData } from './site-data.ts';
import { type Action, shortcutFor } from './shortcuts.ts';
import { Splits } from './splits.ts';
import { type Outfit, setStyle, styleAt } from './styles.ts';
import { siteOf } from './filters.ts';
import { isolated, type ReaderLook, Tab, type TabHost } from './tab.ts';
import type { Updates } from './updates.ts';

const smallest = { width: 640, height: 460 };
const pageRadius = { round: 16, soft: 8, square: 0 };
const gutter = 6;
const splitGap = 10;
const glanceFrame = { side: 0.08, border: 6, top: 56, bottom: 18 };
const bookmarksBarHeight = 36;
const findBarHeight = 36;
export const reportFolder = () => path.join(app.getPath('userData'), 'report');
const longestSuggestionText = 200;
const longestAsk = 3_000;
const mostClosedTabs = 25;
const longestPlace = 200;
export const windowIcon = path.join(app.getAppPath(), 'dist', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const canBeGlass = process.platform === 'win32' && Number(os.release().split('.')[2]) >= 22_621;
const system = `${{ win32: 'Windows', darwin: 'macOS' }[process.platform as string] ?? 'Linux'} ${process.getSystemVersion()}`;

let uses = 0;
const manyPages = 15;
const longestPageName = 90;
const tidyEvery = 10 * 60_000;
const day = 86_400_000;
const largestSettings = 1_000_000;
const savingSleep = 5;
const letterCountries = ['US', 'CA', 'MX'];
const note = { width: 480, height: 72, top: 12, time: 5_000 };

type Options = {
  library: Library | null;
  folder: string;
  downloads: Downloads;
  permissions: Permissions;
  holders(origin: string): Tab[];
  updates: Updates;
  uiSession: Electron.Session;
  webSession: Electron.Session;
  guard: Guard;
  unprotected: Set<string>;
  unprotectedChanged: () => void;
  zooms: Map<string, number>;
  zoomsChanged: () => void;
  hidden: HiddenElement[];
  undimmed: Set<string>;
  styles: Map<string, string>;
  looksChanged: () => void;
  siteData: SiteData | null;
  extensions: Extensions | null;
  isFirstStart: () => boolean;
  settings: () => StoredSettings;
  bookmarksChanged: () => void;
  sync: Sync | null;
  changeSettings: (change: Partial<StoredSettings>) => void;
  openPrivateWindow: (urls?: string[]) => void;
  profile: string | null;
  tweaks: readonly Tweak[];
  profiles: () => Profile[];
  runProfile: (command: ProfileCommand, window: MellowWindow) => void;
};

type TabSpace = Space & { tabs: Tab[]; current?: Tab | undefined; isClosing?: boolean };

export class MellowWindow implements BrowserHost {
  readonly base: BaseWindow;
  readonly #options: Options;
  readonly #ui: WebContentsView;
  readonly #tabHost: TabHost;
  readonly #splits = new Splits<Tab>();
  readonly #glances = new Map<Tab, Tab>();
  #spaces: TabSpace[];
  #space: TabSpace;
  #active: Tab;
  #shown: Tab[] = [];
  #stacked = '';
  #updateScheduled = false;
  #painted: string;
  #isGlass = false;
  #sentBookmarks = -1;
  #shaped: Pick<Tuning, 'size' | 'density'> & { sleepAfter: number };
  #recording = false;
  #isCovered = false;
  #isSideOut = false;
  #isAtEdge = false;
  #closed: { tab: Tab; index: number; space: TabSpace }[] = [];
  #lastSearch = '';
  #offered: ShareSource[] = [];
  #isFull = false;
  #isAtBar = false;
  #isPeeking = false;
  #fullScreenOwner: Tab | MellowWindow | null = null;
  #noteTimer: NodeJS.Timeout | undefined;
  #asked: AbortController | undefined;

  constructor(options: Options, startUrl: string | null) {
    this.#options = options;
    this.#painted = this.#colors.bar;
    this.#shaped = options.settings();
    this.base = new BaseWindow({
      width: 1200,
      height: 800,
      minWidth: this.#scaled(smallest.width),
      minHeight: this.#scaled(smallest.height),
      show: false,
      title: app.name,
      icon: windowIcon,
      backgroundColor: this.#painted,
      titleBarStyle: 'hidden',
      titleBarOverlay: this.#titleBar,
    });
    this.#ui = new WebContentsView({
      webPreferences: {
        ...isolated,
        session: options.uiSession,
        preload: path.join(app.getAppPath(), 'dist', 'preload-ui.cjs'),
        zoomMode: 'isolated',
        zoomFactor: options.settings().size / 100,
      },
    });
    this.#ui.setBackgroundColor('#00000000');
    this.base.contentView.addChildView(this.#ui);

    this.#tabHost = {
      session: options.webSession,
      tweaks: options.tweaks,
      changed: () => this.#scheduleUpdate(),
      attached: (contents) => options.extensions?.watch(contents, this.base),
      visited: (url) => options.library?.visit(url),
      named: (url, title) => options.library?.name(url, title),
      iconFound: (url, favicon) => options.library?.setIcon(url, favicon),
      closed: (tab) => this.#remove(tab),
      slept: (tab, view) => {
        if (this.base.isDestroyed()) return;
        this.base.contentView.removeChildView(view);
        if (this.#shown.includes(tab)) tab.wake();
        this.#scheduleUpdate();
      },
      keepsAwake: (contents) => consented.has(contents) || options.downloads.isFrom(contents) || options.settings().awake.includes(ownerOf(URL.parse(contents.getURL())?.hostname ?? '')),
      sleepAfter: () => (this.#isSaving ? savingSleep : options.settings().sleepAfter),
      scrolling: () => (this.#isSaving ? 'normal' : options.settings().scrolling),
      stillsPictures: () => this.#isSaving,
      outfit: (url) => ({ hidden: hiddenAt(options.hidden, url), style: styleAt(options.styles, url) }),
      gestures: () => options.settings().gestures === 'on',
      gestured: (tab, direction) => {
        const history = tab.contents?.navigationHistory;
        const canGo = direction === 'back' ? history?.canGoBack() : history?.canGoForward();
        if (options.settings().gestures === 'off' || !canGo) return false;
        setImmediate(() => tab.contents === undefined || tab.contents.isDestroyed() || (direction === 'back' ? history!.goBack() : history!.goForward()));
        return true;
      },
      dims: (url) => this.#dimsPages && this.#isDimmed(url),
      picked: (tab, found) => {
        if (addHidden(options.hidden, tab.url, found)) options.looksChanged();
        else this.tell(this.#texts.notHidden, this.#texts.notHiddenDetail);
      },
      zoom: (url) => this.#zoomOf(url),
      zoomed: (by) => this.#zoom(by),
      focused: (tab) => {
        const isGoing = this.#active.view && this.#active.contents?.isDestroyed() !== false;
        if (!isGoing && tab !== this.#active && this.#splits.membersOf(this.#active).includes(tab)) this.#activate(tab);
        if (tab === this.#active) this.#showBar(false, false);
      },
      pointed: (tab, isAtTop) => (this.#isFull && this.#shown.includes(tab) ? this.#showBar(this.#isAtBar, isAtTop) : undefined),
      neared: (tab, isAtLeft) => {
        const isAtEdge = process.platform === 'linux' && isAtLeft && tab.view!.getBounds().x <= this.#scaled(gutter);
        if (isAtEdge !== this.#isAtEdge) this.#ui.webContents.send('ui:edge', isAtEdge);
        this.#isAtEdge = isAtEdge;
      },
      trusts: (url, certificate) => options.guard.trusts(url, certificate),
      refuses: (url) => options.guard.refuses(url),
      silenceText: () => this.#texts.silenceSite,
      confirmLeave: (tab) => this.#confirmLeave(tab),
      contextMenu: (tab, params) => {
        const actions = {
          openTab: (url: string) => this.#openBeside(tab, false).navigate(url),
          glance: (url: string) => this.#glance(tab, url),
          search: (text: string) => {
            const results = this.#openBeside(tab, false);
            results.navigate(searchAddress(text, options.settings().engine));
            this.#activate(results);
          },
          save: (url: string) => options.downloads.save(tab.contents!, url),
          hide: (place: { x: number; y: number }) => void tab.hide(this.#readerLook.accent, place),
        };
        const added = options.extensions?.menuItems(tab.contents!, params) ?? [];
        showContextMenu(this.base, [...contextMenuItems(tab.contents!, params, this.#texts, actions), ...(added.length ? [{ type: 'separator' as const }, ...added] : [])]);
      },
      asked: (tab) => {
        this.#update();
        if (tab === this.#active) this.#ui.webContents.focus();
      },
      linked: (opener, url) => this.#openBeside(opener, false).navigate(url),
      glanced: (opener, url) => this.#glance(opener, url),
      dismissed: (tab) => {
        if (!this.#parentOf(tab)) return false;
        tab.close();
        return true;
      },
      key: (event, input, only) => {
        const action = shortcutFor(input, process.platform === 'darwin', options.settings().keys);
        if (!action || (only && action.type !== only)) return;
        event.preventDefault();
        setImmediate(() => {
          if (!this.base.isDestroyed()) this.#run(action);
        });
      },
      opened: (opener, details, contents) => {
        const tab = this.#openBeside(opener, details.disposition !== 'background-tab', contents);
        if (!contents) tab.navigate(details.url, { httpReferrer: details.referrer });
        return tab.contents!;
      },
    };
    const { startup, startPage } = options.settings();
    const firstUrl = startUrl ?? (options.library && startup === 'page' && startPage ? startPage : null);
    const saved = options.library?.savedTabs ?? { tabs: [], active: -1 };
    const spaces = saved.spaces ?? [{ name: '', color: profileColors[0] }];
    this.#spaces = spaces.map(({ name, color, tabs, active = -1 }) => ({ id: randomUUID(), name, color, ...this.#restore(tabs ? { tabs, active } : saved, startup === 'restore') }));
    this.#space = this.#spaces[spaces.findIndex(({ tabs }) => !tabs)]!;
    const restored = firstUrl ? undefined : this.#space.current;
    this.#active = restored ?? new Tab(this.#tabHost);
    if (!restored) this.#tabs.push(this.#active);
    this.#connectUi();

    const paint = () => this.#scheduleUpdate();
    nativeTheme.on('updated', paint);
    this.base.on('resize', () => this.#layout());
    this.base.on('restore', paint);
    this.base.on('app-command', (_event, command) => {
      if (command === 'browser-backward') this.#run({ type: 'back' });
      if (command === 'browser-forward') this.#run({ type: 'forward' });
    });
    const tidying = setInterval(() => this.#closeUnused(), tidyEvery);
    this.base.on('closed', () => {
      clearInterval(tidying);
      nativeTheme.off('updated', paint);
      clearTimeout(this.#noteTimer);
      this.#ui.webContents.close();
      for (const tab of this.#all) tab.destroy();
    });
    this.#layout();
    if (firstUrl) this.#active.navigate(firstUrl);
    this.#settle();
  }

  #restore(saved: SavedList, isWhole: boolean): Pick<TabSpace, 'tabs' | 'current'> {
    const kept = saved.tabs.filter(({ pinned }) => isWhole || pinned);
    const groups = rejoin(kept);
    const tabs = kept.map(({ split, level, ...page }, index) => Object.assign(new Tab(this.#tabHost), page, { group: groups[index] }));
    kept.forEach(({ split, level = 50 }, index) => {
      const [tab, next] = [tabs[index]!, tabs[index + 1]];
      if (split && next) this.#splits.join(tab, next, mostPanes, this.#splits.sharesOf(tab) ?? { share: split, level });
    });
    return { tabs, current: isWhole ? tabs[saved.active] : undefined };
  }

  get #tabs(): Tab[] {
    return this.#space.tabs;
  }

  set #tabs(tabs: Tab[]) {
    this.#space.tabs = tabs;
  }

  get isPrivate(): boolean {
    return this.#options.library === null;
  }

  get #colors() {
    return paletteOf(this.#options.settings().color)[this.isPrivate || nativeTheme.shouldUseDarkColors ? 'dark' : 'light'];
  }

  get #readerLook(): ReaderLook {
    const { light, dark, accent } = paletteOf(this.#options.settings().color);
    const isDark = this.isPrivate || nativeTheme.shouldUseDarkColors;
    return { ...(isDark ? dark : light), accent, isDark };
  }

  get #reachable(): Tab[] {
    return this.#tabs.filter((tab) => !tab.group?.collapsed || this.#panes.includes(tab));
  }

  get #titleBar(): Electron.TitleBarOverlayOptions {
    return { color: this.#isGlass ? '#00000000' : this.#colors.bar, symbolColor: this.#colors.text, height: this.barBottom };
  }

  get #wantsGlass(): boolean {
    return canBeGlass && this.#options.settings().glass === 'on' && !this.#isFull && !this.#active.fullScreen;
  }

  get barBottom(): number {
    return this.#scaled(barHeights[this.#options.settings().density]);
  }

  #scaled(length: number): number {
    return Math.round((length * this.#options.settings().size) / 100);
  }

  get #texts(): Messages {
    return messages[this.#options.settings().language];
  }

  get #all(): Tab[] {
    return [...this.#spaces.flatMap(({ tabs }) => tabs), ...this.#glances.values()];
  }

  #parentOf(tab: Tab): Tab | undefined {
    return [...this.#glances].find(([, glance]) => glance === tab)?.[0];
  }

  get #current(): Tab {
    return this.#parentOf(this.#active) ?? this.#active;
  }

  get #panes(): Tab[] {
    return this.#panesOf(this.#current);
  }

  #panesOf(current: Tab): Tab[] {
    const members = this.#splits.membersOf(current);
    return members.length ? [...members] : [current];
  }

  get openOrigins(): string[] {
    return this.#all.flatMap(({ url, origins }) => [url, ...origins]);
  }

  isUi(frame: Electron.WebFrameMain): boolean {
    return !this.base.isDestroyed() && this.#ui.webContents.mainFrame === frame;
  }

  get source(): Electron.Video {
    return { id: this.base.getMediaSourceId(), name: app.name };
  }

  owns(contents: Electron.WebContents): boolean {
    return this.#all.some((tab) => tab.contents === contents);
  }

  get activeContents(): Electron.WebContents | undefined {
    return this.#active.contents;
  }

  openFor(url: string, active: boolean): Electron.WebContents {
    if (active && !this.#active.url) this.openTab(url);
    else {
      const tab = this.#openBeside(this.#active, false);
      tab.navigate(url);
      if (!active) return tab.contents!;
      this.#activate(tab);
    }
    return this.#active.contents!;
  }

  async pickScreen(contents: Electron.WebContents, host: string, audio: boolean): Promise<Electron.Streams | null> {
    const grant = await this.#all.find((tab) => tab.contents === contents)?.pickScreen(host, audio);
    if (grant) consented.add(contents);
    return grant ?? null;
  }

  showContents(contents: Electron.WebContents): void {
    const tab = this.#all.find((other) => other.contents === contents);
    if (tab && tab !== this.#active) this.#activate(tab);
  }

  closeContents(contents: Electron.WebContents): void {
    const tab = this.#all.find((other) => other.contents === contents);
    if (tab && this.#tabs.length === 1 && this.#tabs[0] === tab) this.openTab(null);
    tab?.close();
  }

  editMenu(window: BaseWindow, contents: Electron.WebContents, params: Electron.ContextMenuParams): void {
    showContextMenu(window, contextMenuItems(contents, params, this.#texts, null));
  }

  tell(message: string, detail: string): void {
    void dialog.showMessageBox(this.base, { type: 'info', message, detail, buttons: [this.#texts.understood], noLink: true });
  }

  async confirmText(message: string, detail: string, button: string): Promise<boolean> {
    const { response } = await dialog.showMessageBox(this.base, {
      type: 'question',
      message,
      detail,
      buttons: [button, this.#texts.cancel],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    return response === 0;
  }

  confirmRepeat(name: string): Promise<boolean> {
    return this.confirmText(withName(this.#texts.repeatTitle, name), this.#texts.repeatDetail, this.#texts.repeat);
  }

  refresh(): void {
    this.#scheduleUpdate();
  }

  focus(): void {
    if (this.base.isMinimized()) this.base.restore();
    this.base.focus();
  }

  openTab(url: string | null): void {
    const isBeside = this.#options.settings().newTabs === 'beside' && this.#tabs.length > 0;
    const tab = url && !this.#active.url ? this.#active : isBeside ? this.#openBeside(this.#active, false) : new Tab(this.#tabHost);
    if (!this.#all.includes(tab)) this.#tabs.push(tab);
    if (url) tab.navigate(url);
    this.#activate(tab);
  }

  openAll(urls: string[]): void {
    let last = this.#current;
    for (const url of urls) {
      if (last.url) last = this.#openBeside(last, false);
      last.navigate(url);
    }
  }

  dropBlank(contents: Electron.WebContents): void {
    const tab = this.#all.find((other) => other.contents === contents);
    if (!tab || contents.getURL()) return;
    const index = this.#tabs.indexOf(tab);
    if (index === 0 && this.#tabs.length === 1) this.openTab(null);
    else if (tab === this.#active && index > 0) this.#activate(this.#tabs[index - 1]);
    setImmediate(() => tab.destroy());
  }

  #zoomOf(url: string): number {
    return this.#options.zooms.get(URL.parse(url)?.hostname ?? '') ?? this.#options.settings().zoom;
  }

  get #isSaving(): boolean {
    const { saving } = this.#options.settings();
    return saving === 'on' || (saving === 'battery' && powerMonitor.isOnBatteryPower());
  }

  get #dimsPages(): boolean {
    return this.#options.settings().dimming === 'on' && nativeTheme.shouldUseDarkColors;
  }

  #isDimmed(url: string): boolean {
    const { protocol = '', hostname = '' } = URL.parse(url) ?? {};
    return /^https?:$/.test(protocol) && !this.#options.undimmed.has(hostname);
  }

  dress(contents: Electron.WebContents): Outfit | null {
    return this.#all.find((tab) => tab.contents === contents)?.wear() ?? null;
  }

  #zoom(by: -1 | 0 | 1): void {
    const { zooms, zoomsChanged, settings } = this.#options;
    const { url, showsPage } = this.#active;
    const host = URL.parse(url)?.hostname;
    if (!showsPage || !host) return;
    const usual = settings().zoom;
    const next = by ? (zoomSteps[zoomSteps.indexOf(this.#zoomOf(url)) + by] ?? this.#zoomOf(url)) : usual;
    zooms.delete(host);
    if (next !== usual) zooms.set(host, next);
    zoomsChanged();
  }

  #print(): void {
    const { contents, showsPage } = this.#active;
    if (!contents || !showsPage) return;
    contents.print({}, (isDone, reason) => {
      if (!isDone && !/cancel/i.test(reason) && !this.base.isDestroyed()) this.tell(this.#texts.printFailed, this.#texts.printFailedDetail);
    });
  }

  async #pageFile({ title, url }: Tab, extension: string): Promise<string> {
    const name = (title || displayAddress(url)).replace(/[\p{C}<>:"/\\|?*]+/gu, ' ').replace(/ +/g, ' ').trim();
    const { filePath } = await dialog.showSaveDialog(this.base, { defaultPath: freePath(this.#options.downloads.folder, `${name.slice(0, longestPageName) || app.name}.${extension}`, []), filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
    return filePath;
  }

  async #saveImage(): Promise<void> {
    const active = this.#active;
    const { contents, showsPage } = active;
    const filePath = contents && showsPage && (await this.#pageFile(active, 'png'));
    if (!filePath) return;
    try {
      const picture = await active.picture();
      if (!picture) return;
      await writeFile(filePath, picture.image);
      if (!picture.isWhole && !this.base.isDestroyed()) this.tell(this.#texts.imageCut, this.#texts.imageCutDetail);
    } catch (error) {
      console.error('The page was not saved as a picture', error);
      if (!this.base.isDestroyed() && !contents.isDestroyed()) this.tell(this.#texts.imageFailed, this.#texts.imageFailedDetail);
    }
  }

  async #savePdf(): Promise<void> {
    const { contents, showsPage } = this.#active;
    if (!contents || !showsPage) return;
    const filePath = await this.#pageFile(this.#active, 'pdf');
    if (!filePath) return;
    try {
      await writeFile(filePath, await contents.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: letterCountries.includes(app.getLocaleCountryCode()) ? 'Letter' : 'A4' }));
    } catch (error) {
      console.error('The page was not saved as PDF', error);
      if (!this.base.isDestroyed()) this.tell(this.#texts.pdfFailed, this.#texts.pdfFailedDetail);
    }
  }

  #openGraphics(): void {
    const report = new BrowserWindow({ parent: this.base, width: 900, height: 700, webPreferences: { ...isolated, session: session.fromPartition('graphics') } });
    const { webContents } = report;
    this.base.once('closed', () => report.isDestroyed() || report.destroy());
    webContents.on('will-navigate', (event) => event.preventDefault());
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    void webContents.loadURL('chrome://gpu').catch(() => undefined);
  }

  confirmStoppingDownloads(): boolean {
    return this.#confirmNow(this.#texts.leaveDownloads, this.#texts.leaveDownloadsDetail, this.#texts.stopDownloads);
  }

  confirmClosing(): boolean {
    const count = this.#spaces.flatMap(({ tabs }) => tabs).length;
    if (this.#options.settings().closing === 'off' || count < 2) return true;
    return this.#confirmNow(withName(this.#texts.closeWindowTitle, String(count)), '', this.#texts.closeWindow);
  }

  #confirmNow(message: string, detail: string, button: string): boolean {
    const answer = dialog.showMessageBoxSync(this.base, {
      type: 'question',
      message,
      detail,
      buttons: [button, this.#texts.stay],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    return answer === 0;
  }

  async ask(text: MessageKey, name: string, detail: string | undefined): Promise<boolean> {
    const { response } = await dialog.showMessageBox(this.base, {
      type: 'question',
      message: withName(this.#texts[text], name),
      detail: detail ?? this.#texts.askUntilRestart,
      buttons: [detail ? this.#texts.open : this.#texts.allow, this.#texts.block],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    return response === 0;
  }

  #connectUi(): void {
    const { webContents } = this.#ui;
    webContents.on('will-navigate', (event) => event.preventDefault());
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    webContents.on('focus', () => this.#showBar(true, this.#isPeeking));
    webContents.on('before-input-event', (event, input) => (this.#recording ? undefined : this.#tabHost.key(event, input)));
    webContents.on('context-menu', (_event, params) => {
      void this.#openFieldMenu(params);
    });
    webContents.ipc.on('ui:ready', () => {
      if (this.base.isDestroyed()) return;
      this.#sentBookmarks = -1;
      this.#recording = false;
      this.#update();
      if (this.#options.isFirstStart()) this.#openPanel('tour');
      else if (!this.#active.url) this.#focusAddress();
    });
    webContents.ipc.on('ui:command', (_event, value: unknown) => {
      const command = parseCommand(value);
      if (command && !this.base.isDestroyed()) this.#runFromUi(command);
    });
    webContents.ipc.handle('ui:suggest', (_event, text: unknown) => {
      return typeof text === 'string' && text.length <= longestSuggestionText ? (this.#options.library?.suggest(text) ?? []) : [];
    });
    webContents.ipc.handle('ui:ask', (_event, text: unknown) => this.#ask(text));
    webContents.ipc.handle('ui:history', (_event, value: unknown) => {
      const { library } = this.#options;
      const request = parseHistoryRequest(value);
      if (!library || !request) return null;
      if (request.forget) {
        library.forget(request.forget);
        this.#forgetPages(request.forget);
      }
      return library.find(request.text, request.most);
    });
    webContents.ipc.handle('ui:site-data', async (_event, value: unknown) => {
      const { siteData, settings } = this.#options;
      if (!siteData) return null;
      const action = parseSiteDataAction(value);
      if (action) await this.#changeSiteData(siteData, action);
      return { forgetting: settings().forgetting, sites: await siteData.list() };
    });
    webContents.ipc.handle('ui:extensions', async (_event, value: unknown) => {
      const { extensions } = this.#options;
      const action = parseExtensionAction(value);
      if (action) await extensions?.run(action, this);
      return extensions?.list() ?? null;
    });
    webContents.ipc.handle('ui:imports', async (_event, value: unknown) => {
      const { library, folder } = this.#options;
      if (!library) return null;
      const action = parseImportAction(value);
      const message = action ? await runImport(action, library, this.base, folder, this.#texts) : '';
      this.#scheduleUpdate();
      return { browsers: (await otherBrowsers()).map(({ id, name }) => ({ id, name })), message };
    });
    webContents.ipc.handle('ui:attach', async (_event, files: unknown) => {
      const isKept = await keepReportFiles(files, reportFolder());
      if (isKept) void shell.openPath(reportFolder());
      return isKept;
    });
    webContents.ipc.handle('ui:is-default', () => isDefaultBrowser());
    webContents.ipc.handle('ui:share-sources', async () => {
      if (!this.#active.share) return null;
      try {
        return (this.#offered = await screenSources());
      } catch (error) {
        console.error('Screens and windows were not listed', error);
        return null;
      }
    });
    webContents.once('did-finish-load', () => {
      if (this.base.isDestroyed()) return;
      this.base.show();
      this.#paint();
    });
    void webContents.loadURL(uiUrl);
  }

  #runFromUi(command: Command): void {
    const { changeSettings, settings } = this.#options;
    switch (command.type) {
      case 'set-theme':
        return changeSettings({ theme: command.theme });
      case 'set-language':
        return changeSettings({ language: command.language });
      case 'set-color':
        return changeSettings({ color: command.color.toUpperCase() });
      case 'set-engine':
        return [...engines, ...settings().engines].some(({ url }) => url === command.engine) ? changeSettings({ engine: command.engine }) : undefined;
      case 'add-engine':
        return changeSettings({ engines: ownEngines([...settings().engines, command]), engine: command.url });
      case 'remove-engine':
        return changeSettings({
          engines: settings().engines.filter(({ url }) => url !== command.url),
          ...(settings().engine === command.url && { engine: engines[0]!.url }),
        });
      case 'add-word':
        return changeSettings({ words: ownWords([...settings().words, command])! });
      case 'remove-word':
        return changeSettings({ words: settings().words.filter(({ name }) => name !== command.name) });
      case 'set-startup':
        return changeSettings({ startup: command.startup });
      case 'set-start-page':
        return changeSettings({ startPage: startPageOf(command.text) });
      case 'set-layout':
        return changeSettings({ layout: command.layout });
      case 'resize-side':
        return changeSettings(command.width < sideWidths.fold ? { sideFolded: true } : { sideFolded: false, sideWidth: sideWidthOf(command.width) });
      case 'fold-side':
        return changeSettings({ sideFolded: command.on });
      case 'set-bar':
        return changeSettings({ bar: command.bar });
      case 'set-buttons':
        return changeSettings({ buttons: command.buttons });
      case 'set-start':
        return changeSettings({ start: command.start });
      case 'set-background':
        if (command.background === 'image' && !settings().image) return void this.#choosePicture();
        return changeSettings({ background: command.background });
      case 'set-tweaks':
        return changeSettings({ tweaks: command.tweaks });
      case 'restart':
        return this.#options.updates.restart();
      case 'open-graphics':
        return this.#openGraphics();
      case 'tune':
        return changeSettings({ [command.name]: command.value });
      case 'add-awake':
        return this.isPrivate ? undefined : changeSettings({ awake: awakeSites(settings().awake, command.text) });
      case 'forget-permission':
        return void this.#forgetPermission(command.origin, command.kind);
      case 'remove-awake':
        return changeSettings({ awake: settings().awake.filter((site) => site !== command.site) });
      case 'set-key':
        if (command.keys && Object.values(settings().keys).includes(command.keys)) return;
        return changeSettings({ keys: { ...settings().keys, [command.name]: command.keys } });
      case 'reset-keys':
        return changeSettings({ keys: defaultKeys });
      case 'set-recording':
        this.#recording = command.on;
        return;
      case 'choose-picture':
        return void this.#choosePicture();
      case 'remove-picture':
        return void this.#removePicture();
      case 'save-settings':
        return void this.#saveSettings();
      case 'load-settings':
        return void this.#loadSettings();
      case 'start-sync':
        return void this.#startSync();
      case 'join-sync':
        return void this.#options.sync?.join(command.text);
      case 'renew-sync':
        return void this.#options.sync?.startAnew();
      case 'sync-settings':
        return void this.#options.sync?.setSettings(command.on);
      case 'copy-sync-code':
        return void clipboard.writeText(this.#options.sync?.info?.code ?? '');
      case 'stop-sync':
        return void this.#stopSync();
      case 'choose-download-folder':
        return void this.#chooseDownloadFolder();
      case 'reset-download-folder':
        return changeSettings({ downloadFolder: '' });
      case 'set-overlay':
        this.#isCovered = command.open;
        return this.#stack();
      case 'open-profile':
      case 'add-profile':
      case 'change-profile':
      case 'remove-profile':
        return this.isPrivate ? undefined : this.#options.runProfile(command, this);
      case 'open-space':
        return this.#enter(this.#spaceOf(command.id));
      case 'add-space':
        this.#spaces.push({ id: randomUUID(), name: command.name, color: command.color, tabs: [] });
        return this.#enter(this.#spaces.at(-1));
      case 'change-space':
        Object.assign(this.#spaceOf(command.id) ?? {}, { name: command.name, color: command.color });
        return this.#scheduleUpdate();
      case 'remove-space':
        return void this.#removeSpace(this.#spaceOf(command.id));
      default:
        return this.#run(command);
    }
  }

  #run(action: Action): void {
    const active = this.#active;
    const index = this.#tabs.indexOf(this.#current);
    const reachable = this.#reachable;
    const history = active.contents?.navigationHistory;
    const { library } = this.#options;
    switch (action.type) {
      case 'new-tab':
        return this.openTab(null);
      case 'new-private-window':
        return this.#options.openPrivateWindow();
      case 'toggle-bookmark':
        if (active.showsPage) library?.toggleBookmark(active);
        return this.#scheduleUpdate();
      case 'toggle-protection': {
        const { unprotected, unprotectedChanged } = this.#options;
        const site = siteOf(active.url);
        if (!site || !active.contents) return;
        if (!unprotected.delete(site)) unprotected.add(site);
        unprotectedChanged();
        return active.reload(false);
      }
      case 'open-extension':
        return this.#options.extensions?.press(action.id, this, this.#scaled(action.right));
      case 'open-beside':
        return library?.isBookmarked(action.url) ? this.#openBeside(active, false).navigate(action.url) : undefined;
      case 'remove-bookmark':
        library?.removeBookmark(action.url);
        return this.#scheduleUpdate();
      case 'change-bookmark':
        library?.changeBookmark(action.url, action.title, action.folder);
        return this.#scheduleUpdate();
      case 'place-bookmark':
        library?.placeBookmark(action.url, action.folder, action.before);
        return this.#scheduleUpdate();
      case 'rename-folder':
        library?.renameFolder(action.folder, action.to);
        return this.#scheduleUpdate();
      case 'remove-folder':
        return void this.#removeFolder(action.folder);
      case 'place-folder':
        library?.placeFolder(action.folder, action.before);
        return this.#scheduleUpdate();
      case 'check-updates':
        return void this.#options.updates.check();
      case 'install-update':
        return this.#options.updates.state.status === 'ready' ? this.#options.updates.restart() : undefined;
      case 'clear-data':
        return void this.#clearData();
      case 'close-tab':
        return this.#find(action.id ?? active.id)?.close();
      case 'select-tab':
        return this.#activate(this.#find(action.id));
      case 'move-tab':
        return this.#move(this.#find(action.id), action.to, action.group === undefined ? undefined : action.group === null ? null : this.#groupOf(action.group));
      case 'move-group':
        return this.#moveGroup(this.#groupOf(action.id), action.to);
      case 'toggle-group': {
        const group = this.#groupOf(action.id);
        if (group) group.collapsed = !group.collapsed;
        return this.#scheduleUpdate();
      }
      case 'group-menu':
        return this.#openGroupMenu(this.#groupOf(action.id), action.x, action.y);
      case 'change-group':
        Object.assign(this.#groupOf(action.id) ?? {}, { name: action.name, color: action.color });
        return this.#scheduleUpdate();
      case 'toggle-float':
        return active.floating ? active.land() : void this.#float(active);
      case 'toggle-reader':
        active.stopHiding();
        return void this.#read(active);
      case 'toggle-hiding':
        return active.hiding ? active.stopHiding() : void active.hide(this.#readerLook.accent);
      case 'undo-hiding':
      case 'show-hidden':
        dropHidden(this.#options.hidden, active.url, action.type === 'undo-hiding');
        return this.#options.looksChanged();
      case 'toggle-dimming': {
        const { undimmed, looksChanged } = this.#options;
        const host = URL.parse(active.url)?.hostname;
        if (!host || !active.showsPage) return;
        if (!undimmed.delete(host)) undimmed.add(host);
        return looksChanged();
      }
      case 'show-side':
        this.#isSideOut = action.on;
        return this.#stack();
      case 'open-switcher':
        return this.#openPanel('switcher');
      case 'report':
        return void this.#report(action.way, action.text);
      case 'mute-tab':
        return this.#find(action.id)?.mute();
      case 'hold-tab':
        return void this.#hold(this.#find(action.id));
      case 'tab-menu':
        return this.#openTabMenu(this.#tabs.find(({ id }) => id === action.id), action.x, action.y);
      case 'split-tab':
        return this.#split(this.#tabs.find(({ id }) => id === action.id), action.place);
      case 'toggle-split':
        if (this.#panes.length === 1) return this.#split(new Tab(this.#tabHost));
        this.#splits.part(this.#current);
        this.#settle();
        return this.#scheduleUpdate();
      case 'resize-split':
        this.#splits.resize(this.#current, action);
        this.#layout();
        return this.#scheduleUpdate();
      case 'close-glance':
        return this.#parentOf(active) && active.close();
      case 'keep-glance':
      case 'split-glance':
        return this.#keepGlance(action.type === 'split-glance');
      case 'bookmark-menu':
        return this.#openBookmarkMenu(action.url, action.x, action.y);
      case 'folder-menu':
        return this.#openFolderMenu(action.folder, action.x, action.y);
      case 'next-space':
        return this.#enter(this.#spaces[(this.#spaces.indexOf(this.#space) + 1) % this.#spaces.length]);
      case 'reopen-tab':
        return this.#reopen();
      case 'open-find':
        if (!active.showsPage) return;
        active.stopHiding();
        if (!active.found) active.find(this.#lastSearch, true, true);
        return this.#openPanel('find');
      case 'find':
        if (!active.found) return;
        this.#lastSearch = action.text;
        return active.find(action.text, action.forward, action.fresh);
      case 'close-find':
        active.stopFinding('keepSelection');
        active.found = null;
        this.#scheduleUpdate();
        return active.showsPage ? active.contents?.focus() : undefined;
      case 'zoom':
        return this.#zoom(action.by);
      case 'print':
        return this.#print();
      case 'save-pdf':
        return void this.#savePdf();
      case 'save-image':
        return void this.#saveImage();
      case 'open-style': {
        const host = URL.parse(active.url)?.hostname;
        return host && active.showsPage ? this.#openPanel('style', JSON.stringify({ host, css: styleAt(this.#options.styles, active.url) })) : undefined;
      }
      case 'set-style':
        return setStyle(this.#options.styles, action.host, action.text) ? this.#options.looksChanged() : undefined;
      case 'toggle-full-screen':
        this.#isFull = !this.#isFull;
        this.#isAtBar = this.#isPeeking = false;
        if (active.showsPage) active.contents?.focus();
        return this.#scheduleUpdate();
      case 'step-tab':
        return this.#activate(reachable.at((reachable.indexOf(this.#current) + action.by) % reachable.length));
      case 'shift-tab':
        return this.#move(this.#current, index + action.by);
      case 'select-position':
        return this.#activate(reachable.at(action.position));
      case 'navigate': {
        const url = resolveAddress(action.text, this.#options.settings().engine, this.#options.settings().words);
        if (!url) return;
        this.#options.downloads.expect(url);
        if (!/^\s*https:/i.test(action.text)) this.#options.guard.typed(url);
        active.navigate(url);
        return active.contents?.focus();
      }
      case 'open-anyway': {
        const url = this.#options.guard.accept(active.url, active.error);
        return url ? active.navigate(url) : undefined;
      }
      case 'leave-page': {
        const other = history?.getAllEntries().findLastIndex(({ url }, place) => place < history.getActiveIndex() && url !== active.url) ?? -1;
        if (other >= 0) return history!.goToIndex(other);
        if (this.#parentOf(active)) return active.close();
        this.#activate(this.#openBeside(active, false));
        return active.close();
      }
      case 'back':
        return history?.goBack();
      case 'forward':
        return history?.goForward();
      case 'reload':
        return active.reload(action.fresh);
      case 'stop':
        return active.stop();
      case 'focus-page':
        return active.showsPage ? active.contents?.focus() : undefined;
      case 'copy-address':
        if (!active.url) return;
        return void clipboard.writeText(active.url).then(() => this.base.isDestroyed() || this.#ui.webContents.send('ui:copied'), (error) => console.error('Address was not copied', error));
      case 'focus-address':
        return this.#focusAddress();
      case 'open-history':
      case 'open-downloads':
        if (action.type === 'open-history' && !library) return;
        return this.#openPanel(action.type === 'open-history' ? 'history' : 'downloads');
      case 'open-download-folder':
        return void shell.openPath(this.#options.downloads.folder);
      case 'cancel-download':
      case 'retry-download':
      case 'open-download':
        return void this.#openDownload(action);
      case 'show-download':
      case 'forget-download':
        return this.#options.downloads.run(action);
      case 'trash-download':
        return void this.#trash(action.id);
      case 'toggle-tools':
        return active.showsPage ? active.contents?.toggleDevTools() : undefined;
      case 'choose-default':
        return chooseDefaultBrowser();
      case 'log-in':
        active.logIn(action.id, action.name, action.password);
        return active.contents?.focus();
      case 'refuse-login':
        active.refuseLogin(action.id);
        return active.contents?.focus();
      case 'share': {
        const source = this.#offered.find(({ id }) => id === action.source);
        const hasAudio = action.audio && source?.isScreen && active.share?.audio;
        active.answerShare(action.id, source ? { video: { id: source.id, name: source.name }, ...(hasAudio && { audio: 'loopback' as const }) } : null);
        return active.contents?.focus();
      }
      case 'refuse-share':
        active.answerShare(action.id, null);
        return active.contents?.focus();
      case 'stop-sharing':
        return void this.#stopSharing();
    }
  }

  #confirm(title: MessageKey, detail: MessageKey, button: MessageKey): Promise<boolean> {
    return this.confirmText(this.#texts[title], this.#texts[detail], this.#texts[button]);
  }

  async #read(tab: Tab): Promise<void> {
    if (tab.reading) return tab.stopReading();
    if (!(await tab.read(this.#readerLook)) && !this.base.isDestroyed()) this.tell(this.#texts.noArticle, this.#texts.noArticleDetail);
  }

  async #ask(text: unknown): Promise<string[]> {
    this.#asked?.abort();
    const { asking, engine, words } = this.#options.settings();
    if (typeof text !== 'string' || this.isPrivate || asking === 'off') return [];
    this.#asked = new AbortController();
    const service = session.fromPartition('mellow-service');
    return ask(text, engine, words, (url, init) => service.fetch(url, init), AbortSignal.any([this.#asked.signal, AbortSignal.timeout(longestAsk)]));
  }

  async #hold(tab: Tab | undefined): Promise<void> {
    if (tab && !(await tab.hold()) && !this.base.isDestroyed()) this.tell(this.#texts.noHold, this.#texts.noHoldDetail);
  }

  async #float(tab: Tab): Promise<void> {
    if (!(await tab.float()) && !this.base.isDestroyed()) this.tell(this.#texts.noVideo, this.#texts.noVideoDetail);
  }

  async #report(way: (typeof reportWays)[number], text: string): Promise<void> {
    const body = reportText(text, app.getVersion(), system);
    if (way === 'copy') return clipboard.writeText(`${contact}\n\n${body}`);
    const { url, fits } = reportAddress(way, body);
    if (!fits) {
      clipboard.writeText(body);
      this.tell(this.#texts.longReport, this.#texts.longReportDetail);
    }
    if (way === 'issue') return this.openTab(url);
    try {
      await shell.openExternal(url);
    } catch {
      clipboard.writeText(`${contact}\n\n${body}`);
      if (!this.base.isDestroyed()) this.tell(this.#texts.mailFailed, withName(this.#texts.mailFailedDetail, contact));
    }
  }

  async #startSync(): Promise<void> {
    const { sync } = this.#options;
    if (!sync || sync.info) return;
    const { filePaths: [folder] } = await dialog.showOpenDialog(this.base, { properties: ['openDirectory', 'createDirectory', 'dontAddToRecent'] });
    if (!folder || sync.info || this.base.isDestroyed()) return;
    try {
      await rmdir(await mkdtemp(path.join(folder, 'mellow-')));
    } catch {
      return this.tell(this.#texts.folderRefused, folder);
    }
    sync.start(folder);
  }

  async #stopSync(): Promise<void> {
    const { sync } = this.#options;
    if (!sync?.info || !(await this.confirmText(this.#texts.syncStopTitle, this.#texts.syncStopDetail, this.#texts.turnOff))) return;
    await sync.stop();
  }

  async #chooseDownloadFolder(): Promise<void> {
    const { downloads, changeSettings } = this.#options;
    const { filePaths: [folder] } = await dialog.showOpenDialog(this.base, { properties: ['openDirectory', 'createDirectory'], defaultPath: downloads.folder });
    if (!folder) return;
    try {
      await rmdir(await mkdtemp(path.join(folder, 'mellow-')));
    } catch {
      return this.tell(this.#texts.folderRefused, folder);
    }
    changeSettings({ downloadFolder: folder });
  }

  async #choosePicture(): Promise<void> {
    const { folder, changeSettings } = this.#options;
    this.#scheduleUpdate();
    if (this.isPrivate) return;
    const { filePaths: [file] } = await dialog.showOpenDialog(this.base, { properties: ['openFile'], filters: [{ name: this.#texts.pictures, extensions: pictureExtensions }] });
    if (!file) return;
    if (!(await keepPicture(file, folder))) return this.tell(this.#texts.pictureRefused, this.#texts.pictureRefusedDetail);
    changeSettings({ background: 'image', image: Date.now() });
  }

  async pickExtension(): Promise<string | undefined> {
    const { filePaths: [file] } = await dialog.showOpenDialog(this.base, { properties: ['openFile', 'dontAddToRecent'], filters: [{ name: this.#texts.extensionFile, extensions: ['zip', 'crx'] }] });
    return this.base.isDestroyed() ? undefined : file;
  }

  async #saveSettings(): Promise<void> {
    if (this.isPrivate) return;
    const { filePath } = await dialog.showSaveDialog(this.base, { defaultPath: 'mellow-settings.json', filters: this.#settingsFiles, properties: ['dontAddToRecent'] });
    if (!filePath) return;
    const isSaved = await writeFile(filePath, writeSettings(this.#options.settings())).then(() => true, (error) => void console.error('Settings were not exported', error));
    if (!this.base.isDestroyed()) this.tell(isSaved ? this.#texts.settingsSaved : this.#texts.fileFailed, isSaved ? this.#texts.settingsSavedDetail : '');
  }

  async #loadSettings(): Promise<void> {
    const { settings, changeSettings } = this.#options;
    if (this.isPrivate) return;
    const { filePaths: [file] } = await dialog.showOpenDialog(this.base, { properties: ['openFile', 'dontAddToRecent'], filters: this.#settingsFiles });
    if (!file) return;
    const text = await stat(file).then(({ size }) => (size > largestSettings ? '' : readFile(file, 'utf8'))).catch(() => '');
    if (this.base.isDestroyed()) return;
    const found = readSettings(text, settings());
    if (!found) return this.tell(this.#texts.settingsRefused, this.#texts.settingsRefusedDetail);
    const sites = sitesIn(found, settings());
    const detail = [this.#texts.loadSettingsDetail, sites.length ? withName(this.#texts.loadSettingsSites, sites.join(', ')) : ''].filter(Boolean).join('\n\n');
    if (!(await this.confirmText(this.#texts.loadSettingsTitle, detail, this.#texts.replace))) return;
    const { theme, language, color, size, tweaks, ...own } = found;
    changeSettings({ theme, language, color, size, tweaks });
    changeSettings(own);
  }

  get #settingsFiles(): Electron.FileFilter[] {
    return [{ name: this.#texts.settingsInFile, extensions: ['json'] }];
  }

  async #removePicture(): Promise<void> {
    const { folder, changeSettings } = this.#options;
    if (this.isPrivate) return;
    await rm(pictureFile(folder), { force: true });
    changeSettings({ background: 'plain', image: 0 });
  }

  async #removeFolder(folder: string[]): Promise<void> {
    const { library } = this.#options;
    const count = library?.pagesIn(folder).length;
    if (!library || !count) return;
    const { response } = await dialog.showMessageBox(this.base, {
      type: 'question',
      message: withName(this.#texts.removeFolderTitle, folder.join(' / ')),
      detail: withName(this.#texts.removeFolderDetail, String(count)),
      buttons: [this.#texts.removeWithBookmarks, this.#texts.keepBookmarks, this.#texts.cancel],
      defaultId: 2,
      cancelId: 2,
      noLink: true,
    });
    if (response === 0) library.removeFolder(folder);
    if (response === 1) library.renameFolder(folder, []);
    this.#scheduleUpdate();
  }

  async #changeSiteData(siteData: SiteData, action: SiteDataAction): Promise<void> {
    const { settings, changeSettings } = this.#options;
    switch (action.type) {
      case 'set-forgetting':
        if (action.on && !(await this.#confirm('forgetTitle', 'forgetDetail', 'turnOn'))) return;
        changeSettings({ forgetting: action.on });
        return siteData.forgetClosed();
      case 'keep':
        return changeSettings({ kept: [...settings().kept.filter((site) => site !== action.site), ...(action.on ? [action.site] : [])] });
      case 'forget':
        return siteData.forget(action.site);
      case 'forget-all':
        if (await this.#confirm('forgetAllTitle', 'forgetAllDetail', 'clear')) return siteData.forget(null);
    }
  }

  async #openDownload(command: DownloadCommand): Promise<void> {
    const { downloads } = this.#options;
    const source = downloads.sourceOfProgram(command.id);
    if (source === null || (await this.ask('openProgram', source.name, withName(this.#texts.openProgramDetail, source.host)))) downloads.run(command);
  }

  async #trash(id: number): Promise<void> {
    const name = await this.#options.downloads.trash(id);
    if (name !== null && !this.base.isDestroyed()) this.tell(withName(this.#texts.trashFailed, name), this.#texts.trashFailedDetail);
  }

  async #stopSharing(): Promise<void> {
    const tab = this.#all.find(({ sharing }) => sharing);
    if (!tab) return;
    this.#activate(tab);
    const host = URL.parse(tab.url)?.host ?? tab.url;
    if (await this.confirmText(this.#texts.stopSharingTitle, withName(this.#texts.stopSharingDetail, host), this.#texts.stopSharing)) tab.reload(false);
  }

  async #forgetPermission(origin: string, kind: PermissionKind): Promise<void> {
    const { permissions } = this.#options;
    const isAllowed = permissions.list().some((each) => each.origin === origin && each.kind === kind && each.allowed);
    const holders = isAllowed ? this.#options.holders(origin) : [];
    if (holders.length && !(await this.confirmText(this.#texts.forgetPermissionTitle, withName(this.#texts.forgetPermissionDetail, displayAddress(origin)), this.#texts.forgetPermissionButton))) return;
    permissions.forget(origin, kind);
    for (const tab of holders) {
      if (tab.contents) consented.delete(tab.contents);
      tab.reload(false);
    }
  }

  holders(origin: string): Tab[] {
    return this.#all.filter((tab) => tab.holds(origin));
  }

  stopFlood(contents: Electron.WebContents | undefined, origin: string): void {
    for (const tab of contents ? this.#all.filter((each) => each.contents === contents) : this.holders(origin)) tab.stopFlood();
  }

  #forgetPages(url: string | null): void {
    for (const tab of [...this.#all, ...this.#closed.map((closed) => closed.tab)]) tab.forget(url);
    this.#scheduleUpdate();
  }

  async #clearData(): Promise<void> {
    const { library, downloads, webSession, extensions, zooms, zoomsChanged } = this.#options;
    if (!library || !(await this.#confirm('clearTitle', 'clearDetail', 'clear'))) return;
    library.clearHistory();
    this.#closed = [];
    this.#forgetPages(null);
    zooms.clear();
    zoomsChanged();
    downloads.clearFinished();
    await Promise.all([webSession.clearData({ excludeOrigins: extensions?.origins ?? [] }), webSession.clearAuthCache()]);
  }

  #find(id: number): Tab | undefined {
    return this.#all.find((tab) => tab.id === id);
  }

  #openBeside(neighbour: Tab, activate: boolean, contents?: Electron.WebContents): Tab {
    const tab = new Tab(this.#tabHost, contents);
    const index = this.#tabs.indexOf(this.#parentOf(neighbour) ?? neighbour);
    tab.group = this.#tabs[index]?.group ?? null;
    this.#place(tab, index < 0 ? this.#tabs.length : index + 1);
    if (activate) this.#activate(tab);
    else {
      tab.rest();
      this.#scheduleUpdate();
    }
    return tab;
  }

  #move(tab: Tab | undefined, to: number, group?: TabGroup | null): void {
    if (!tab || !this.#tabs.includes(tab)) return;
    this.#place(tab, to, group);
    this.#scheduleUpdate();
  }

  #groupOf(id: number): TabGroup | undefined {
    return this.#tabs.find(({ group }) => group?.id === id)?.group ?? undefined;
  }

  readonly #isPair = (left: Tab, right: Tab) => this.#splits.membersOf(left).includes(right);

  #moveGroup(group: TabGroup | undefined, to: number): void {
    if (!group) return;
    this.#tabs = moveGroup(this.#tabs, group, to, this.#isPair);
    this.#scheduleUpdate();
  }

  #unitOf(tab: Tab): Tab[] {
    const members = this.#splits.membersOf(tab);
    return members.length ? [...members] : [tab];
  }

  #group(tab: Tab, group: TabGroup | null): void {
    this.#tabs = enter(this.#tabs, this.#unitOf(tab), group);
    this.#scheduleUpdate();
  }

  #place(tab: Tab, to: number, group?: TabGroup | null): void {
    const others = this.#tabs.filter((other) => other !== tab);
    const pinned = others.filter((other) => other.pinned).length;
    this.#tabs = this.#splits.arrange(others.toSpliced(tab.pinned ? Math.min(Math.max(to, 0), pinned) : Math.max(to, pinned), 0, tab), tab);
    settle(this.#tabs, this.#unitOf(tab), group);
  }

  #split(tab: Tab | undefined, place = mostPanes): void {
    const host = this.#panes.find((pane) => pane !== tab);
    if (!tab || !host || !this.#splits.join(host, tab, place)) return;
    const members = this.#splits.membersOf(tab);
    const pinned = members.some((member) => member.pinned);
    const group = pinned === host.pinned ? host.group : null;
    for (const member of members) Object.assign(member, { pinned, group });
    const rest = (tabs: Tab[]) => tabs.filter((each) => !members.includes(each));
    const others = rest(this.#tabs);
    const lastPinned = others.filter((each) => each.pinned).length;
    const before = rest(this.#tabs.slice(0, this.#tabs.indexOf(host))).length;
    this.#tabs = this.#splits.arrange(others.toSpliced(pinned ? Math.min(before, lastPinned) : Math.max(before, lastPinned), 0, ...members));
    this.#activate(tab);
  }

  #spaceOf(id: string): TabSpace | undefined {
    return this.#spaces.find((space) => space.id === id);
  }

  #leaveFor(space: TabSpace): void {
    if (space === this.#space) return;
    this.#space.current = this.#current;
    this.#space = space;
  }

  #enter(space: TabSpace | undefined): void {
    if (!space || space === this.#space) return;
    if (!space.tabs.length) space.tabs.push(new Tab(this.#tabHost));
    this.#activate(space.tabs.find((tab) => tab === space.current) ?? space.tabs.at(-1));
  }

  #moveToSpace(tab: Tab, space: TabSpace): void {
    const index = this.#tabs.indexOf(tab);
    if (index < 0 || !this.#spaces.includes(space)) return;
    const next = this.#neighbourOf(tab);
    const isCurrent = tab === this.#current;
    this.#splits.leave(tab);
    tab.group = null;
    this.#tabs = this.#splits.arrange(this.#tabs.toSpliced(index, 1));
    space.tabs.splice(tab.pinned ? space.tabs.filter(({ pinned }) => pinned).length : space.tabs.length, 0, tab);
    space.current = tab;
    if (!isCurrent) return this.#scheduleUpdate();
    if (!next) this.#tabs.push(new Tab(this.#tabHost));
    this.#activate(next ?? this.#tabs[0]);
  }

  async #removeSpace(space: TabSpace | undefined): Promise<void> {
    if (!space || this.#spaces.length < 2) return;
    const count = space.tabs.filter(({ url }) => url).length;
    const { response } = count ? await dialog.showMessageBox(this.base, {
      type: 'question',
      message: withName(this.#texts.removeSpaceTitle, space.name || this.#texts.mainSpace),
      detail: withName(this.#texts.removeSpaceDetail, String(count)),
      buttons: [this.#texts.removeWithTabs, this.#texts.keepTabs, this.#texts.cancel],
      defaultId: 2,
      cancelId: 2,
      noLink: true,
    }) : { response: 0 };
    if (response === 2 || this.base.isDestroyed() || !this.#spaces.includes(space) || this.#spaces.length < 2) return;
    if (space === this.#space) this.#enter(this.#besideSpace(space));
    if (response === 1) {
      const both = [...this.#tabs, ...space.tabs.filter(({ url }) => url)];
      space.tabs = space.tabs.filter(({ url }) => !url);
      this.#tabs = [...both.filter(({ pinned }) => pinned), ...both.filter(({ pinned }) => !pinned)];
    }
    space.isClosing = true;
    for (const tab of [...space.tabs]) tab.close();
    if (!space.tabs.length) this.#dropSpace(space);
    this.#scheduleUpdate();
  }

  #besideSpace(space: TabSpace): TabSpace | undefined {
    const index = this.#spaces.indexOf(space);
    return this.#spaces[index - 1] ?? this.#spaces[index + 1];
  }

  #dropSpace(space: TabSpace): void {
    if (space === this.#space) this.#enter(this.#besideSpace(space));
    this.#spaces = this.#spaces.filter((each) => each !== space);
  }

  #neighbourOf(tab: Tab): Tab | undefined {
    const members = this.#splits.membersOf(tab);
    const place = members.indexOf(tab);
    const index = this.#tabs.indexOf(tab);
    return members[place + 1] ?? members[place - 1] ?? this.#tabs[index + 1] ?? this.#tabs[index - 1];
  }

  #glance(opener: Tab, url: string): void {
    if (!this.#shown.includes(opener)) return;
    const parent = this.#parentOf(opener) ?? opener;
    const shown = this.#glances.get(parent);
    const tab = shown ?? new Tab(this.#tabHost);
    this.#glances.set(parent, tab);
    if (shown?.view) shown.follow(url);
    else tab.navigate(url);
    this.#activate(parent);
  }

  #keepGlance(isSplit: boolean): void {
    const tab = this.#active;
    const parent = this.#parentOf(tab);
    if (!parent) return;
    this.#glances.delete(parent);
    tab.group = parent.group;
    this.#place(tab, this.#tabs.indexOf(parent) + 1);
    if (isSplit && this.#panesOf(parent).length < mostPanes) {
      this.#active = parent;
      return this.#split(tab);
    }
    this.#activate(tab);
  }

  #reopen(): void {
    const last = this.#closed.pop();
    if (!last) return;
    if (this.#spaces.includes(last.space)) this.#leaveFor(last.space);
    this.#place(last.tab, last.index);
    this.#activate(last.tab);
  }

  #openTabMenu(tab: Tab | undefined, x: number, y: number): void {
    if (!tab) return;
    const texts = this.#texts;
    const pin = () => {
      tab.pinned = !tab.pinned;
      for (const mate of mates) mate.pinned = tab.pinned;
      this.#move(tab, this.#tabs.indexOf(tab) + (tab.pinned ? this.#tabs.length : 0));
    };
    const { settings, changeSettings } = this.#options;
    const site = ownerOf(URL.parse(tab.url)?.hostname ?? '');
    const isAwake = settings().awake.includes(site);
    const mates = this.#splits.membersOf(tab).filter((member) => member !== tab);
    const hasRoom = this.#panes.length < mostPanes;
    const others = this.#tabs.filter((other) => other !== tab && !mates.includes(other) && !other.pinned);
    const spaces = this.#spaces.filter((space) => space !== this.#space);
    const extend = () => {
      this.#activate(tab);
      this.#split(new Tab(this.#tabHost));
    };
    const part = (isWhole: boolean) => {
      if (isWhole) this.#splits.part(tab);
      else this.#splits.leave(tab);
      this.#tabs = this.#splits.arrange(this.#tabs);
      this.#settle();
      this.#scheduleUpdate();
    };
    const duplicate = () => {
      const copy = Object.assign(new Tab(this.#tabHost), { url: tab.url, title: tab.title, favicon: tab.favicon, group: tab.group, back: [...tab.back], ahead: [...tab.ahead] });
      this.#place(copy, this.#tabs.indexOf(tab) + 1);
      this.#activate(copy);
    };
    const closeOthers = () => {
      this.#activate(tab);
      for (const other of others) other.close();
    };
    const groups = [...new Set(this.#tabs.map(({ group }) => group))].filter((group) => group !== null);
    const canJoin = groups.filter((group) => group !== tab.group && this.#tabs.some((other) => other.group === group && other.pinned === tab.pinned));
    const startGroup = () => {
      const group = newGroup(groups.map(({ color }) => color));
      this.#group(tab, group);
      this.#openPanel('group', String(group.id));
    };
    showContextMenu(this.base, [
      { label: texts.duplicateTab, enabled: tab.url !== '', click: duplicate },
      { label: texts.openInSplit, visible: !mates.length, enabled: tab !== this.#current && hasRoom, click: () => this.#split(tab) },
      { label: texts.addToSplit, visible: mates.length > 0, enabled: mates.length + 1 < mostPanes, click: extend },
      { label: texts.leaveSplit, visible: mates.length > 1, click: () => part(false) },
      { label: texts.endSplit, visible: mates.length > 0, click: () => part(true) },
      { type: 'separator' },
      { label: texts.startGroup, click: startGroup },
      { label: texts.joinGroup, visible: canJoin.length > 0, submenu: canJoin.map((group) => ({ label: (group.name || texts.unnamedGroup).replaceAll('&', '&&'), click: () => this.#group(tab, group) })) },
      { label: texts.leaveGroup, visible: tab.group !== null, click: () => this.#group(tab, null) },
      { label: texts.moveToSpace, visible: spaces.length > 0, submenu: spaces.map((space) => ({ label: (space.name || texts.mainSpace).replaceAll('&', '&&'), click: () => this.#moveToSpace(tab, space) })) },
      { type: 'separator' },
      { label: tab.pinned ? texts.unpinTab : texts.pinTab, enabled: tab.url !== '', click: pin },
      { label: tab.muted ? texts.unmuteTab : texts.muteTab, click: () => tab.mute() },
      {
        label: texts.keepAwake,
        type: 'checkbox',
        checked: isAwake,
        enabled: site !== '',
        visible: !this.isPrivate,
        click: () => changeSettings({ awake: isAwake ? settings().awake.filter((each) => each !== site) : awakeSites(settings().awake, site) }),
      },
      { type: 'separator' },
      { label: texts.closeThisTab, click: () => tab.close() },
      { label: texts.closeOthers, enabled: others.length > 0, click: closeOthers },
      { label: texts.reopenTab, enabled: this.#closed.length > 0, click: () => this.#reopen() },
    ], { x: this.#scaled(x), y: this.#scaled(y) });
  }

  #openGroupMenu(group: TabGroup | undefined, x: number, y: number): void {
    if (!group) return;
    const texts = this.#texts;
    const members = () => this.#tabs.filter((tab) => tab.group === group);
    const update = (change: () => void) => () => {
      change();
      this.#scheduleUpdate();
    };
    const add = () => {
      const tab = Object.assign(new Tab(this.#tabHost), { group, pinned: isPinned });
      this.#place(tab, this.#tabs.indexOf(members().at(-1)!) + 1);
      this.#activate(tab);
    };
    const close = () => {
      const closing = members();
      if (closing.length === this.#tabs.length) this.openTab(null);
      for (const tab of closing) tab.close();
    };
    const isPinned = members().some((tab) => tab.pinned);
    const pin = () => {
      const moving = members();
      const others = this.#tabs.filter((tab) => !moving.includes(tab));
      for (const tab of moving) tab.pinned = !isPinned;
      this.#tabs = others.toSpliced(others.filter((tab) => tab.pinned).length, 0, ...moving);
    };
    const places = groupPlaces(this.#tabs, group, this.#isPair);
    const start = places.indexOf(this.#tabs.findIndex((tab) => tab.group === group));
    showContextMenu(this.base, [
      { label: texts.changeGroup, click: () => this.#openPanel('group', String(group.id)) },
      { label: texts.tabInGroup, click: add },
      { label: isPinned ? texts.unpinGroup : texts.pinGroup, click: update(pin) },
      { label: group.collapsed ? texts.unfoldGroup : texts.foldGroup, click: update(() => (group.collapsed = !group.collapsed)) },
      { type: 'separator' },
      { label: texts.moveGroupBack, enabled: start > 0, click: () => this.#moveGroup(group, places[start - 1]!) },
      { label: texts.moveGroupOn, enabled: start < places.length - 1, click: () => this.#moveGroup(group, places[start + 1]!) },
      { type: 'separator' },
      { label: texts.dissolveGroup, click: update(() => members().forEach((tab) => (tab.group = null))) },
      { label: texts.closeGroup, click: close },
    ], { x: this.#scaled(x), y: this.#scaled(y) });
  }

  async #openFieldMenu(params: Electron.ContextMenuParams): Promise<void> {
    const { webContents } = this.#ui;
    const { engine, words } = this.#options.settings();
    const isAddress = await webContents.executeJavaScript("document.activeElement?.id === 'address'").catch(() => false);
    const text = isAddress ? (await clipboard.readText().catch(() => '')).trim() : '';
    if (this.base.isDestroyed()) return;
    const command = text ? parseCommand({ type: 'navigate', text }) : null;
    const canOpen = command !== null && resolveAddress(text, engine, words) !== null;
    showContextMenu(this.base, [
      ...contextMenuItems(webContents, params, this.#texts, null),
      ...(isAddress ? [{ label: this.#texts.pasteAndOpen, enabled: canOpen, click: () => command && this.#runFromUi(command) }] : []),
    ]);
  }

  #openBookmarkMenu(url: string, x: number, y: number): void {
    const { library, openPrivateWindow } = this.#options;
    const texts = this.#texts;
    if (!library?.isBookmarked(url)) return;
    const remove = () => {
      library.removeBookmark(url);
      this.#scheduleUpdate();
    };
    const split = () => {
      const tab = new Tab(this.#tabHost);
      tab.navigate(url);
      this.#split(tab);
    };
    showContextMenu(this.base, [
      { label: texts.openInTab, click: () => this.#openBeside(this.#active, false).navigate(url) },
      { label: texts.openInSplit, enabled: this.#panes.length < mostPanes, click: split },
      { label: texts.openInPrivate, click: () => openPrivateWindow([url]) },
      { type: 'separator' },
      { label: texts.renameOrMove, click: () => this.#openPanel('bookmark', url) },
      { label: texts.copyAddress, click: () => clipboard.writeText(url) },
      { type: 'separator' },
      { label: texts.removeBookmark, click: remove },
    ], { x: this.#scaled(x), y: this.#scaled(y) });
  }

  #openFolderMenu(folder: string[], x: number, y: number): void {
    const { library, openPrivateWindow } = this.#options;
    const texts = this.#texts;
    const urls = library?.pagesIn(folder).map(({ url }) => url) ?? [];
    if (!urls.length) return;
    const openAll = async (open: (urls: string[]) => void) => {
      if (urls.length <= manyPages || (await this.confirmText(withName(texts.openManyTitle, String(urls.length)), texts.openManyDetail, texts.open))) open(urls);
    };
    showContextMenu(this.base, [
      { label: texts.openAllInTabs, click: () => void openAll((all) => this.openAll(all)) },
      { label: texts.openAllInPrivate, click: () => void openAll(openPrivateWindow) },
      { type: 'separator' },
      { label: texts.renameOrMove, click: () => this.#openPanel('bookmark', JSON.stringify(folder)) },
      { type: 'separator' },
      { label: texts.removeFolder, click: () => void this.#removeFolder(folder) },
    ], { x: this.#scaled(x), y: this.#scaled(y) });
  }

  #settle(): void {
    const shown = [...new Set([...this.#panes, this.#active])];
    for (const tab of new Set([...this.#shown, ...shown])) tab.seen = Date.now();
    for (const tab of this.#shown) if (!shown.includes(tab)) tab.rest();
    this.#shown = shown;
    for (const tab of shown) tab.wake();
  }

  #activate(chosen: Tab | undefined): void {
    if (!chosen) return;
    const tab = this.#glances.get(chosen) ?? chosen;
    const root = this.#parentOf(tab) ?? tab;
    const space = this.#spaces.find(({ tabs }) => tabs.includes(root));
    if (space) this.#leaveFor(space);
    const before = this.#shown;
    this.#active = tab;
    this.#current.used = ++uses;
    this.#settle();
    this.#floatLeft(before);
    this.#update();
    if (tab.isAsking) this.#ui.webContents.focus();
    else if (tab.showsPage) tab.contents?.focus();
    else if (!tab.url) this.#focusAddress();
  }

  #closeUnused(): void {
    const { closeAfter, awake } = this.#options.settings();
    for (const tab of this.#shown) tab.seen = Date.now();
    const oldest = Date.now() - closeAfter * day;
    for (const space of closeAfter ? this.#spaces : []) {
      const current = space === this.#space ? this.#current : (space.tabs.find((tab) => tab === space.current) ?? space.tabs.at(-1));
      const kept = current ? this.#panesOf(current) : [];
      for (const tab of [...space.tabs]) {
        if (tab.seen > oldest || tab.pinned || !tab.url || kept.includes(tab) || awake.includes(ownerOf(URL.parse(tab.url)?.hostname ?? ''))) continue;
        if (tab.asleep) tab.close();
        else tab.tire();
      }
    }
    this.#scheduleUpdate();
  }

  #floatLeft(before: Tab[]): void {
    const isLeft = (tab: Tab) => !this.#shown.includes(tab);
    for (const tab of this.#shown) if (tab.floatsAlone) tab.land();
    if (this.#options.settings().autoVideo === 'off') return;
    for (const tab of before.filter(isLeft)) if (tab.showsPage && !tab.floating) void tab.float(true, () => isLeft(tab));
  }

  #remove(tab: Tab): void {
    const parent = this.#parentOf(tab);
    const space = this.#spaces.find(({ tabs }) => tabs.includes(tab));
    if ((!space && !parent) || this.base.isDestroyed()) return;
    const index = space?.tabs.indexOf(tab) ?? -1;
    const beside = space === this.#space ? this.#neighbourOf(tab) : undefined;
    const glance = this.#glances.get(tab);
    if (tab.view) this.base.contentView.removeChildView(tab.view);
    tab.view = null;
    if (parent) this.#glances.delete(parent);
    else space!.tabs.splice(index, 1, ...(glance ? [glance] : []));
    this.#glances.delete(tab);
    this.#splits.leave(tab);
    if (space && tab.wasClosed && /^https?:/i.test(tab.url)) this.#closed = [...this.#closed, { tab, index, space }].slice(-mostClosedTabs);
    void this.#options.siteData?.forgetClosed([tab.url, ...tab.origins]);
    if (space?.isClosing && !space.tabs.length && this.#spaces.length > 1) {
      this.#dropSpace(space);
      this.#scheduleUpdate();
      return glance?.close();
    }
    const next = parent ?? beside ?? glance ?? this.#tabs[0];
    if (!next && (this.#options.settings().lastTab === 'blank' || this.#spaces.length > 1)) this.openTab(null);
    else if (!next) {
      this.#saveTabs();
      this.base.close();
    } else if (tab === this.#active) this.#activate(next);
    else {
      this.#settle();
      this.#scheduleUpdate();
    }
    glance?.close();
  }

  #confirmLeave(tab: Tab): boolean {
    this.#activate(tab);
    const answer = dialog.showMessageBoxSync(this.base, {
      type: 'question',
      message: withName(this.#texts.leaveTitle, URL.parse(tab.url)?.host ?? tab.url),
      detail: this.#texts.leaveDetail,
      buttons: [this.#texts.leave, this.#texts.stay],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (answer !== 0) delete this.#space.isClosing;
    return answer === 0;
  }

  #paint(): void {
    const isGlass = this.#wantsGlass && this.base.isVisible();
    const isDark = nativeTheme.shouldUseDarkColors;
    const tint = glassTints[isDark ? 'dark' : this.isPrivate ? 'mixed' : 'light'];
    const color = isGlass ? `#${tint}${this.#colors.bar.slice(1)}` : this.#colors.bar;
    if (this.#painted === color) return;
    if (this.#isGlass !== isGlass) this.base.setBackgroundMaterial(isGlass ? 'acrylic' : 'none');
    this.#isGlass = isGlass;
    this.#painted = color;
    this.base.setBackgroundColor(color);
    this.base.setTitleBarOverlay(this.#titleBar);
  }

  #reshape(): void {
    const { size, density, corners } = this.#options.settings();
    const sleepAfter = this.#tabHost.sleepAfter();
    for (const tab of this.#all) tab.shape(pageRadius[corners], this.#zoomOf(tab.url));
    const last = this.#shaped;
    this.#shaped = { size, density, sleepAfter };
    if (last.sleepAfter !== sleepAfter) for (const tab of this.#all) if (!this.#shown.includes(tab)) tab.rest();
    if (last.size !== size || last.density !== density) this.base.setTitleBarOverlay(this.#titleBar);
    if (last.size === size) return;
    this.#ui.webContents.setZoomFactor(size / 100);
    const [minWidth, minHeight] = [this.#scaled(smallest.width), this.#scaled(smallest.height)];
    this.base.setMinimumSize(minWidth, minHeight);
    const [width = 0, height = 0] = this.base.getSize();
    if (width < minWidth || height < minHeight) this.base.setSize(Math.max(width, minWidth), Math.max(height, minHeight));
  }

  #saveTabs(): void {
    const listOf = (tabs: Tab[], current: Tab | undefined): SavedList => ({
      tabs: tabs.map((tab) => {
        const { url, title, pinned, group, back, ahead, seen } = tab;
        const members = this.#splits.membersOf(tab);
        const { share: split = 50, level = 50 } = this.#splits.sharesOf(tab) ?? {};
        return { url, title, pinned, back, ahead, seen, ...(group && { group }), ...(members.indexOf(tab) < members.length - 1 && { split, level }) };
      }),
      active: current ? tabs.indexOf(current) : -1,
    });
    const hasSpaces = this.#spaces.length > 1 || this.#space.name !== '';
    const spaces = this.#spaces.map(({ name, color, tabs, current }) => ({ name, color, ...(tabs !== this.#tabs && listOf(tabs, current)) }));
    this.#options.library?.saveTabs({ ...listOf(this.#tabs, this.#current), ...(hasSpaces && { spaces }) });
  }

  #showBar(isAtBar: boolean, isPeeking: boolean): void {
    if (this.#isAtBar === isAtBar && this.#isPeeking === isPeeking) return;
    this.#isAtBar = isAtBar;
    this.#isPeeking = isPeeking;
    if (this.#isFull) this.#scheduleUpdate();
  }

  #uncover(): void {
    if (!this.#isFull || this.#active.fullScreen) return;
    this.#isAtBar = true;
    this.#update();
  }

  #focusAddress(): void {
    this.#uncover();
    this.#ui.webContents.focus();
    this.#ui.webContents.send('ui:focus-address');
  }

  #scheduleUpdate(): void {
    if (this.#updateScheduled) return;
    this.#updateScheduled = true;
    setImmediate(() => {
      this.#updateScheduled = false;
      if (!this.base.isDestroyed()) this.#update();
    });
  }

  #update(): void {
    const active = this.#active;
    const { contentView } = this.base;
    const shown = active.fullScreen ? [active] : this.#shown;
    for (const tab of shown) tab.repaint(this.#readerLook);
    for (const tab of this.#all) {
      tab.glide();
      tab.still();
      tab.dress();
      tab.dim();
      const { view } = tab;
      if (view?.webContents && !view.webContents.isDestroyed() && !contentView.children.includes(view)) contentView.addChildView(view, this.#stacked === 'plain' ? 1 : 0);
      const isVisible = shown.includes(tab) && tab.showsPage && !tab.isAsking;
      if (tab === active && !isVisible && view?.webContents.isFocused()) this.#ui.webContents.focus();
      view?.setVisible(isVisible);
    }
    const owner = active.fullScreen ? active : this.#isFull ? this : null;
    if (this.base.isFullScreen() !== (owner !== null)) this.base.setFullScreen(owner !== null);
    if (this.#fullScreenOwner !== owner) {
      this.#fullScreenOwner = owner;
      this.#showNote(this.#isPageAlone);
    } else if (this.#noteTimer && !this.#isPageAlone) this.#showNote(false);
    this.#reshape();
    if (this.#stacked !== this.#order) this.#stack();
    this.#layout();
    this.#paint();
    this.#saveTabs();

    const { library, extensions } = this.#options;
    if (active.contents) extensions?.select(active.contents);
    const store = extensions && active.showsPage ? storeItem(active.url) : null;
    const history = active.contents?.navigationHistory;
    const name = (tab: Tab) => tab.title || displayAddress(tab.url);
    const profile = this.isPrivate ? null : this.#options.profile;
    const profiles = this.isPrivate ? [] : this.#options.profiles().map((each) => ({ ...each, name: each.name || this.#texts.mainProfile }));
    const label = this.isPrivate ? this.#texts.privateMode : profiles.length > 1 && profiles.find(({ id }) => id === profile)?.name;
    const windowName = label ? `${app.name}: ${label}` : app.name;
    this.base.setTitle(active.url ? `${name(active)} - ${windowName}` : windowName);
    const site = siteOf(active.url);
    const page = URL.parse(active.url);
    const { zooms, hidden, undimmed, styles, unprotected, forgetting, kept, ...choices } = this.#options.settings();
    const revision = library?.revision ?? 0;
    const sharing = this.#all.find((tab) => tab.sharing);
    const current = this.#current;
    const panes = this.#panes;
    const shares = this.#splits.sharesOf(current);
    const sideOf = (tab: Tab) => {
      const members = this.#splits.membersOf(tab);
      if (!members.length) return null;
      return members[0] === tab ? 'left' as const : members.at(-1) === tab ? 'right' as const : 'middle' as const;
    };
    const describe = (tab: Tab): TabState => ({ id: tab.id, title: name(tab), favicon: tab.favicon, asleep: tab.asleep, pinned: tab.pinned, sound: tab.sound, playing: tab.playing, split: sideOf(tab), group: tab.group, place: displayAddress(tab.url).slice(0, longestPlace), used: tab.used });
    const nameOf = (space: TabSpace) => space.name || this.#texts.mainSpace;
    const state: UiState = {
      ...choices,
      tabs: this.#tabs.map(describe),
      activeId: active.id,
      currentId: current.id,
      split: shares ? { ...shares, place: panes.indexOf(current), others: panes.map((tab) => (tab === current || (tab.showsPage && !tab.isAsking) ? null : name(tab))) } : null,
      glance: active === current ? null : (URL.parse(active.url)?.host || active.url),
      url: active.url,
      error: active.error,
      warning: this.#options.guard.warning(active.url, active.error),
      loading: active.loading,
      login: active.login,
      share: active.share,
      sharing: sharing ? (URL.parse(sharing.url)?.host ?? sharing.url) : null,
      found: active.showsPage ? active.found : null,
      reading: active.reading,
      hiding: active.hiding,
      hiddenHere: active.showsPage ? hiddenAt(this.#options.hidden, active.url).length : 0,
      dimmed: this.#dimsPages && active.showsPage && page?.hostname ? { host: page.hostname, on: this.#isDimmed(active.url) } : null,
      pageZoom: active.showsPage ? this.#zoomOf(active.url) : null,
      fullScreen: active.fullScreen ? (getDomain(active.url, { allowPrivateDomains: true }) ?? URL.parse(active.url)?.host ?? active.url) : this.#noteTimer ? '' : null,
      canGoBack: history?.canGoBack() ?? false,
      canGoForward: history?.canGoForward() ?? false,
      isPrivate: this.isPrivate,
      profiles,
      spaces: this.#spaces.map((space) => ({ id: space.id, name: nameOf(space), color: space.color, count: space.tabs.length })),
      space: this.#space.id,
      elsewhere: this.#spaces.filter((space) => space !== this.#space).flatMap((space) => space.tabs.filter(({ url }) => url).map((tab) => ({ ...describe(tab), space: nameOf(space) }))),
      profile,
      protection: active.showsPage && site ? { host: site, on: !this.#options.unprotected.has(site) } : null,
      bookmarked: library?.isBookmarked(active.url) ?? false,
      bookmarks: revision === this.#sentBookmarks ? null : (library?.bookmarks ?? []),
      barShown: this.#barShown,
      glassShown: canBeGlass ? this.#wantsGlass : null,
      permissions: this.#options.permissions.list(),
      downloads: this.#options.downloads.states,
      extensions: extensions?.buttons(active.contents) ?? [],
      store: store ? { id: store, added: extensions!.has(store) } : null,
      update: this.#options.updates.state,
      sync: this.#options.sync?.info ?? null,
      version: app.getVersion(),
      system,
      restartNeeded: this.#options.settings().tweaks.join() !== this.#options.tweaks.join(),
    };
    if (revision !== this.#sentBookmarks) this.#options.bookmarksChanged();
    this.#sentBookmarks = revision;
    this.#ui.webContents.send('ui:state', state);
  }

  #openPanel(name: PanelName, detail?: string): void {
    this.#update();
    this.#uncover();
    this.#ui.webContents.focus();
    this.#ui.webContents.send('ui:open-panel', name, detail);
  }

  #showNote(on: boolean): void {
    clearTimeout(this.#noteTimer);
    this.#noteTimer = on ? setTimeout(() => {
      this.#showNote(false);
      this.#scheduleUpdate();
    }, note.time) : undefined;
    this.#stack();
    this.#layout();
  }

  get #order(): string {
    if (this.#isCovered || this.#isSideOut || this.#noteTimer) return 'covered';
    return this.#active !== this.#current && this.#active.view ? `glance ${this.#active.contents!.id}` : 'plain';
  }

  #stack(): void {
    const { contentView } = this.base;
    this.#stacked = this.#order;
    contentView.addChildView(this.#ui, this.#stacked === 'plain' ? 0 : undefined);
    if (this.#stacked.startsWith('glance')) contentView.addChildView(this.#active.view!);
  }

  get #isPageAlone(): boolean {
    const { fullScreen, showsPage, isAsking } = this.#active;
    return fullScreen || (this.#isFull && this.#active === this.#current && showsPage && !isAsking && !this.#isAtBar && !this.#isPeeking);
  }

  get #barShown(): boolean {
    const { bar } = this.#options.settings();
    return !this.isPrivate && (bar === 'always' || (bar === 'blank' && !this.#active.url));
  }

  #layout(): void {
    if (this.base.isMinimized()) return;
    const [width = 0, height = 0] = this.base.getContentSize();
    const noteWidth = Math.min(this.#scaled(note.width), width);
    this.#ui.setBounds(this.#noteTimer ? { x: Math.round((width - noteWidth) / 2), y: note.top, width: noteWidth, height: this.#scaled(note.height) } : { x: 0, y: 0, width, height });
    const edge = this.#scaled(gutter);
    const { layout, sideFolded, sideWidth, sideTabs } = this.#options.settings();
    const x = this.#scaled(gutter) + (layout === 'side' && sideTabs === 'shown' ? Math.round(Math.min(this.#scaled(sideFolded ? sideWidths.folded : sideWidth), width / 2)) : 0);
    const y = this.#scaled(barHeights[this.#options.settings().density] + (this.#barShown ? bookmarksBarHeight : 0) + (this.#active.found || this.#active.hiding ? findBarHeight : 0));
    const area = this.#isPageAlone ? { x: 0, y: 0, width, height } : { x, y, width: width - x - edge, height: height - y - edge };
    if (this.#active.fullScreen) return this.#active.view?.setBounds(area);
    const panes = this.#panes;
    const frames = framesOf(panes.length, this.#splits.sharesOf(this.#current) ?? { share: 50, level: 50 }, area, this.#scaled(splitGap));
    panes.forEach((tab, index) => tab.view?.setBounds(frames[index]!));
    if (this.#active === this.#current) return;
    const side = Math.round(area.width * glanceFrame.side) + this.#scaled(glanceFrame.border);
    const top = this.#scaled(glanceFrame.top);
    this.#active.view?.setBounds({ x: area.x + side, y: area.y + top, width: area.width - 2 * side, height: area.height - top - this.#scaled(glanceFrame.bottom) });
  }
}
