import { app, ipcMain, Menu, nativeTheme, powerMonitor, session } from 'electron';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { defaultWords } from '../shared/address.ts';
import type { HiddenElement, ProfileCommand, StoredSettings, Tweak } from '../shared/commands.ts';
import { languageFor, messages, withName } from '../shared/i18n.ts';
import { BookmarkIcons } from './bookmark-icons.ts';
import { Dangers } from './dangers.ts';
import { Downloads } from './downloads.ts';
import { Extensions } from './extensions.ts';
import { Filters } from './filters.ts';
import { Guard } from './guard.ts';
import { Library } from './library.ts';
import { handlePermissions, type Permissions, type Question } from './permissions.ts';
import { mainProfile, Profiles } from './profiles.ts';
import { ScreenRequests } from './screen.ts';
import { createUiSession, registerSchemes } from './sessions.ts';
import { loadSettings, saveSettings } from './settings.ts';
import { SiteData } from './site-data.ts';
import { Sync } from './sync.ts';
import { urlFromArguments } from './start-url.ts';
import { Updates } from './updates.ts';
import { MellowWindow, reportFolder } from './window.ts';

const longestFarewell = 3_000;
const longestExtensionStart = 2_000;

type Space = {
  profile: string | null;
  webSession: Electron.Session;
  guard: Guard;
  downloads: Downloads;
  permissions: Permissions;
  unprotected: Set<string>;
  unprotectedChanged(): void;
  zooms: Map<string, number>;
  zoomsChanged(): void;
  hidden: HiddenElement[];
  undimmed: Set<string>;
  styles: Map<string, string>;
  looksChanged(): void;
  library: Library | null;
  icons: BookmarkIcons | null;
  sync: Sync | null;
  siteData: SiteData | null;
  extensions: Extensions | null;
  ready: Promise<unknown>;
};

function start(running: readonly Tweak[], isNew: boolean): void {
  const profiles = new Profiles(app.getPath('userData'));
  void rm(reportFolder(), { recursive: true, force: true }).catch(() => undefined);
  const stored = new Map<string, StoredSettings>();
  const settingsFile = (id: string) => path.join(profiles.folder(id), 'settings.json');
  const readSettings = (id: string): StoredSettings => {
    if (!stored.has(id)) stored.set(id, loadSettings(settingsFile(id), id === mainProfile ? (isNew ? 'en' : languageFor(app.getLocale())) : readSettings(mainProfile).language));
    return stored.get(id)!;
  };
  const settingsOf = (id: string | null): StoredSettings => {
    const { theme, language, color, size, tweaks } = readSettings(mainProfile);
    return { ...readSettings(id ?? mainProfile), theme, language, color, size, tweaks };
  };
  nativeTheme.themeSource = settingsOf(null).theme;

  const windows = new Map<MellowWindow, Space>();
  const spaces = new Map<string, Space>();
  const stopping: Promise<void>[] = [];
  const filters = new Filters();
  const dangers = new Dangers();
  const uiSession = createUiSession((id) => (profiles.has(id) ? profiles.folder(id) : null), (frame) => [...windows.keys()].find((window) => window.isUi(frame))?.source ?? null);
  const refresh = () => windows.forEach((_space, window) => window.refresh());
  const updates = new Updates(refresh);
  const ownerOf = (contents: Electron.WebContents) => [...windows.keys()].find((window) => window.owns(contents));
  ipcMain.on('page:outfit', (event) => (event.returnValue = ownerOf(event.sender)?.dress(event.sender) ?? null));
  const windowsOf = (space: Space) => [...windows].filter(([, other]) => other === space).map(([window]) => window);
  const hasOrdinaryWindow = (except?: Space) => [...windows.values()].some((space) => space.profile && space !== except);

  const changeSettings = (id: string | null, change: Partial<StoredSettings>) => {
    const target = id === null || 'theme' in change || 'language' in change || 'color' in change || 'size' in change || 'tweaks' in change ? mainProfile : id;
    const current = readSettings(target);
    const hasUsualWords = isDeepStrictEqual(current.words, defaultWords(current.language));
    const settings = { ...current, ...(change.language && hasUsualWords && { words: defaultWords(change.language) }), ...change };
    stored.set(target, settings);
    nativeTheme.themeSource = settingsOf(null).theme;
    refresh();
    try {
      saveSettings(settingsFile(target), settings);
    } catch (error) {
      console.error('Settings were not saved', error);
    }
    for (const space of spaces.values()) space.sync?.soon();
  };
  if (isNew) changeSettings(null, {});
  powerMonitor.on('on-battery', refresh);
  powerMonitor.on('on-ac', refresh);

  const createSpace = (webSession: Electron.Session, profile: string | null): Space => {
    const ask = async (contents: Electron.WebContents, { text, host, detail }: Question) => ownerOf(contents)?.ask(text, host, detail) ?? false;
    const unprotected = new Set(profile ? settingsOf(profile).unprotected : []);
    const zooms = new Map(profile ? settingsOf(profile).zooms : []);
    const hidden = profile ? [...settingsOf(profile).hidden] : [];
    const undimmed = new Set(profile ? settingsOf(profile).undimmed : []);
    const styles = new Map(profile ? settingsOf(profile).styles : []);
    const guard = new Guard((host) => dangers.has(host));
    filters.protect(webSession, unprotected, guard, (contents, origin) => {
      for (const window of windowsOf(space)) window.stopFlood(contents, origin);
      if (!contents) void webSession.clearStorageData({ origin, storages: ['serviceworkers'] }).catch(() => undefined);
    });
    const screen = new ScreenRequests(webSession, async (contents, host, audio) => ownerOf(contents)?.pickScreen(contents, host, audio) ?? null);
    const refreshSpace = () => windowsOf(space).forEach((window) => window.refresh());
    const permissions = handlePermissions(webSession, ask, (origin, permission, contents) => space.extensions?.allows(origin, permission, contents) ?? false, screen, refreshSpace);
    const downloads = new Downloads(webSession, {
      isPrivate: !profile,
      folder: () => settingsOf(profile).downloadFolder,
      placeTitle: () => (settingsOf(profile).saveAs === 'on' ? messages[settingsOf(null).language].saveFileAs : ''),
      changed: refreshSpace,
      started: (contents) => ownerOf(contents)?.dropBlank(contents),
      ask: (contents, host) => ask(contents, { text: 'askDownloads', host }),
      repeat: async (contents, name) => ownerOf(contents)?.confirmRepeat(name) ?? true,
    });
    const space: Space = {
      profile,
      webSession,
      guard,
      downloads,
      permissions,
      unprotected,
      unprotectedChanged: () => (profile ? changeSettings(profile, { unprotected: [...unprotected] }) : undefined),
      zooms,
      zoomsChanged: () => (profile ? changeSettings(profile, { zooms: [...zooms] }) : refreshSpace()),
      hidden,
      undimmed,
      styles,
      looksChanged: () => (profile ? changeSettings(profile, { hidden: [...hidden], undimmed: [...undimmed], styles: [...styles] }) : refreshSpace()),
      library: null,
      icons: null,
      sync: null,
      siteData: null,
      extensions: null,
      ready: Promise.resolve(),
    };
    if (!profile) return space;
    void rm(path.join(profiles.folder(profile), 'import.tmp'), { recursive: true, force: true });
    const library = (space.library = new Library(profiles.folder(profile)));
    space.icons = new BookmarkIcons(webSession, library, profiles.folder(profile), refreshSpace);
    space.sync = new Sync({
      folder: profiles.folder(profile),
      isMain: profile === mainProfile,
      library,
      settings: () => settingsOf(profile),
      changeSettings: (change) => changeSettings(profile, change),
      changed: refreshSpace,
    });
    space.siteData = new SiteData(webSession, {
      openOrigins: () => windowsOf(space).flatMap((window) => window.openOrigins),
      visitedOrigins: () => library.visited,
      kept: () => settingsOf(profile).kept,
      isForgetting: () => settingsOf(profile).forgetting,
    });
    space.extensions = new Extensions(webSession, {
      folder: profiles.folder(profile),
      windows: () => windowsOf(space),
      language: () => settingsOf(null).language,
      texts: () => messages[settingsOf(null).language],
      mayUseStore: () => settingsOf(profile).webStore === 'on',
      allowStore: () => changeSettings(profile, { webStore: 'on' }),
      changed: refreshSpace,
    });
    const extensionsStarted = space.extensions.start().catch((error) => console.error('Extensions were not started', error));
    space.ready = Promise.race([extensionsStarted, new Promise((resolve) => setTimeout(resolve, longestExtensionStart))]);
    return space;
  };

  let privateSpace: Space | null = null;
  let privateSessions = 0;

  const forgetPrivateSession = () => {
    if (!privateSpace || windowsOf(privateSpace).length) return;
    const { webSession } = privateSpace;
    void webSession.clearData();
    void webSession.clearAuthCache();
    void webSession.closeAllConnections();
    privateSpace = null;
  };

  const openWindow = (space: Space, url: string | null): MellowWindow => {
    const { profile } = space;
    const window = new MellowWindow(
      {
        ...space,
        uiSession,
        updates,
        tweaks: running,
        folder: profile ? profiles.folder(profile) : '',
        isFirstStart: () => {
          const isFirst = isNew;
          isNew = false;
          return isFirst;
        },
        settings: () => settingsOf(profile),
        bookmarksChanged: () => {
          void space.icons?.fill();
          space.sync?.soon();
        },
        holders: (origin) => windowsOf(space).flatMap((window) => window.holders(origin)),
        changeSettings: (change) => changeSettings(profile, change),
        openPrivateWindow: (urls = []) => {
          privateSpace ??= createSpace(session.fromPartition(`private-${++privateSessions}`, { cache: false }), null);
          openWindow(privateSpace, null).openAll(urls);
        },
        profiles: () => profiles.list,
        runProfile: (command, asking) => void runProfile(command, asking),
      },
      url,
    );
    windows.set(window, space);
    if (profile) {
      profiles.use(profile);
      window.base.on('focus', () => {
        profiles.use(profile);
        space.sync?.soon();
      });
    }
    window.base.on('close', (event) => {
      const stops = windowsOf(space).length === 1 && space.downloads.isActive;
      if (stops ? window.confirmStoppingDownloads() : updates.isRestarting || window.confirmClosing()) {
        if (stops) stopping.push(space.downloads.cancelAll());
        return;
      }
      updates.stay();
      event.preventDefault();
    });
    window.base.once('closed', () => {
      windows.delete(window);
      if (!profile) return forgetPrivateSession();
      space.library!.flush();
      if (!windowsOf(space).length) space.extensions!.closePages();
    });
    refresh();
    return window;
  };

  const openProfile = async (id: string, url: string | null = null) => {
    if (!profiles.has(id)) return;
    const space = spaces.get(id) ?? createSpace(session.fromPartition(`persist:${profiles.partition(id)}`), id);
    spaces.set(id, space);
    await space.ready;
    if (!profiles.has(id)) return;
    const [window] = windowsOf(space);
    if (!window) {
      openWindow(space, url);
      return void space.siteData!.forgetClosed([]);
    }
    if (url) window.openTab(url);
    window.focus();
  };

  const removeProfile = async (id: string) => {
    const space = spaces.get(id);
    if (!hasOrdinaryWindow(space)) await openProfile(mainProfile);
    profiles.remove(id);
    spaces.delete(id);
    stored.delete(id);
    if (!space) await profiles.forget(id);
    else {
      space.icons!.close();
      await space.sync!.stop();
      void space.downloads.cancelAll();
      for (const window of windowsOf(space)) window.base.destroy();
      space.extensions!.close();
      await Promise.all([space.webSession.clearData(), space.webSession.clearAuthCache(), space.webSession.closeAllConnections()]);
      await rm(profiles.folder(id), { recursive: true, force: true });
    }
    refresh();
  };

  const runProfile = async (command: ProfileCommand, window: MellowWindow) => {
    const texts = messages[settingsOf(null).language];
    switch (command.type) {
      case 'open-profile':
        return openProfile(command.id);
      case 'add-profile':
        return openProfile(profiles.add(command.name, command.color));
      case 'change-profile':
        profiles.change(command.id, command.id === mainProfile && command.name === texts.mainProfile ? '' : command.name, command.color);
        return refresh();
      case 'remove-profile': {
        const profile = profiles.list.find(({ id }) => id === command.id);
        if (!profile || profile.id === mainProfile) return;
        if (!(await window.confirmText(withName(texts.removeProfileTitle, profile.name), texts.removeProfileDetail, texts.remove)) || !profiles.has(profile.id)) return;
        return removeProfile(profile.id).catch((error) => console.error('Data of a removed profile will be deleted at the next start', error));
      }
    }
  };

  void profiles.forgetRemoved();
  const opened = openProfile(profiles.last, urlFromArguments(process.argv));
  app.on('second-instance', async (_event, argv) => {
    await opened;
    await openProfile(profiles.last, urlFromArguments(argv));
  });
  app.on('window-all-closed', () => {
    const settled = Promise.all([...stopping, ...[...spaces.values()].flatMap(({ siteData, sync }) => [siteData!.settled, sync!.run()])]);
    void Promise.race([settled, new Promise((resolve) => setTimeout(resolve, longestFarewell))]).then(() => {
      if (!windows.size) app.quit();
    });
  });
}

registerSchemes();
app.enableSandbox();
app.setAppUserModelId('app.mellow.browser');
if (!app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', `${app.getPath('userData')} Dev`);
app.userAgentFallback = app.userAgentFallback.replace(/ (?:electron|mellow)\/\S+/gi, '');
Menu.setApplicationMenu(null);
app.on('session-created', (created) => created.setSpellCheckerLanguages([]));
const isNew = !['settings', 'session', 'history', 'bookmarks'].some((name) => existsSync(path.join(app.getPath('userData'), `${name}.json`)));
const { tweaks } = loadSettings(path.join(app.getPath('userData'), 'settings.json'), 'en');
if (tweaks.includes('noAcceleration')) app.disableHardwareAcceleration();
if (tweaks.includes('noSmoothScrolling')) app.commandLine.appendSwitch('disable-smooth-scrolling');
if (tweaks.includes('lessMotion')) app.commandLine.appendSwitch('force-prefers-reduced-motion');
if (tweaks.includes('noQuic')) app.commandLine.appendSwitch('disable-quic');
process.on('uncaughtException', (error) => console.error('Uncaught exception', error));
if (app.requestSingleInstanceLock()) void app.whenReady().then(() => start(tweaks, isNew));
else app.quit();
