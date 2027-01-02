import { type Engine, isInsecure, maxAddressLength } from './address.ts';
import { isCombo, type KeyName, keyNames, type Keys } from './keys.ts';
import { isColor } from './palette.ts';
import { mostPanes, type Shares } from './panes.ts';
import { longestReport, reportWays } from './report.ts';

export const themes = ['system', 'light', 'dark'] as const;
export const languages = ['en', 'de', 'es', 'fr', 'it', 'pl', 'pt', 'ru', 'ja', 'zh'] as const;
export const startups = ['restore', 'blank', 'page'] as const;
export const layouts = ['top', 'side'] as const;
export const bars = ['always', 'blank', 'never'] as const;
export const barButtons = ['back', 'forward', 'reload', 'bookmark', 'newTab', 'extensions', 'history', 'downloads', 'settings'] as const;
export const startParts = ['logo', 'clock', 'bookmarks'] as const;
export const backgrounds = ['plain', 'tint', 'image'] as const;

export const tunings = {
  corners: ['round', 'soft', 'square'],
  density: ['compact', 'normal', 'roomy'],
  size: [90, 100, 115, 130],
  zoom: [75, 90, 100, 110, 125, 150, 175, 200],
  sleepAfter: [0, 5, 15, 30, 60, 120],
  scrolling: ['normal', 'light', 'medium', 'strong'],
  autoVideo: ['off', 'on'],
  sideTabs: ['shown', 'hidden'],
  dimming: ['off', 'on'],
  closing: ['off', 'on'],
  saveAs: ['off', 'on'],
  asking: ['off', 'on'],
  newTabs: ['end', 'beside'],
  lastTab: ['close', 'blank'],
  saving: ['off', 'battery', 'on'],
  gestures: ['off', 'on'],
  closeAfter: [0, 1, 7, 30],
  addressWidth: ['narrow', 'normal', 'wide'],
  addressPlace: ['start', 'center', 'end'],
  addressText: ['full', 'host'],
  glass: ['off', 'on'],
  webStore: ['off', 'on'],
} as const;
export const tweaks = ['noAcceleration', 'noSmoothScrolling', 'lessMotion', 'noQuic', 'noAutoplay', 'strictWebrtc', 'experimental'] as const;
export const zoomSteps = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];
export const narrowestShare = 20;
export const sideWidths = { folded: 48, fold: 84, narrowest: 120, usual: 200, widest: 360 };
export const barHeights = { compact: 36, normal: 44, roomy: 52 };

export const profileColors = ['rose', 'peach', 'honey', 'sage', 'sky', 'lilac'] as const;
export const mainProfile = 'main';

export type Theme = (typeof themes)[number];
export type Language = (typeof languages)[number];
export type Startup = (typeof startups)[number];
export type Look = {
  layout: (typeof layouts)[number];
  bar: (typeof bars)[number];
  buttons: (typeof barButtons)[number][];
  start: (typeof startParts)[number][];
  background: (typeof backgrounds)[number];
  image: number;
};
export type Tuning = { [Name in keyof typeof tunings]: (typeof tunings)[Name][number] };
export type Tweak = (typeof tweaks)[number];
export type Settings = { theme: Theme; language: Language; color: string; size: Tuning['size']; tweaks: Tweak[] };
export const permissionKinds = ['media', 'notifications', 'location', 'clipboard', 'network'] as const;
export type PermissionKind = (typeof permissionKinds)[number];
export type SitePermission = { origin: string; kind: PermissionKind; allowed: boolean };
export type Choices = Look & Omit<Tuning, 'size'> & { sideWidth: number; sideFolded: boolean; awake: string[]; keys: Keys; engine: string; engines: Engine[]; words: Engine[]; startup: Startup; startPage: string; downloadFolder: string };
export type HiddenElement = { host: string; path: string; selector: string };
export type StoredSettings = Settings & Choices & { zooms: [string, number][]; hidden: HiddenElement[]; undimmed: string[]; styles: [string, string][]; unprotected: string[]; forgetting: boolean; kept: string[] };
export type Profile = { id: string; name: string; color: (typeof profileColors)[number] };
export type TabGroup = { id: number; name: string; color: Profile['color']; collapsed: boolean };
export type ProfileCommand =
  | { type: 'open-profile'; id: string }
  | { type: 'remove-profile'; id: string }
  | { type: 'add-profile'; name: string; color: Profile['color'] }
  | { type: 'change-profile'; id: string; name: string; color: Profile['color'] };
export type Space = Profile;
export type SpaceCommand =
  | { type: 'open-space'; id: string }
  | { type: 'remove-space'; id: string }
  | { type: 'add-space'; name: string; color: Space['color'] }
  | { type: 'change-space'; id: string; name: string; color: Space['color'] };
export type SiteCookies = { site: string; count: number; kept: boolean };
export type SiteDataState = { forgetting: boolean; sites: SiteCookies[] };
export type SiteDataAction = { type: 'set-forgetting'; on: boolean } | { type: 'keep'; site: string; on: boolean } | { type: 'forget'; site: string } | { type: 'forget-all' };

export type ImportAction = { type: 'from-browser'; id: string; bookmarks: boolean; history: boolean } | { type: 'from-file' } | { type: 'to-file' };
export type ImportState = { browsers: { id: string; name: string }[]; message: string };

export type ExtensionButton = { id: string; name: string; title: string; icon: string; badge: string };
export type ExtensionInfo = { id: string; name: string; version: string; icon: string; on: boolean; grants: string[]; gaps: string; waiting: boolean; options: boolean; note: string };
export type ExtensionAction = { type: 'install-file' } | { type: 'install' | 'remove' | 'options'; id: string } | { type: 'set-enabled'; id: string; on: boolean };

export type SavedPage = { url: string; title: string };
export type Bookmark = SavedPage & { favicon: string; folder?: string[] };
export type HistoryPages = { pages: (SavedPage & { last: number })[]; more: boolean; icons: Record<string, string> };
export type HistoryRequest = { text: string; most: number; forget?: string };
export type Suggestion = SavedPage & { bookmarked: boolean };

export type Warning = 'dangerous' | 'insecure' | 'untrusted';
export type TabState = { id: number; title: string; favicon: string; asleep: boolean; pinned: boolean; sound: 'on' | 'muted' | null; playing: 'on' | 'held' | null; split: 'left' | 'middle' | 'right' | null; group: TabGroup | null; place: string; used: number };
export type Found = { text: string; current: number; total: number | null };
export type DownloadState = { id: number; name: string; received: number; total: number; status: 'active' | 'done' | 'failed' | 'missing'; speed: number };
export type DownloadCommand = { type: 'cancel-download' | 'retry-download' | 'open-download' | 'show-download' | 'trash-download' | 'forget-download'; id: number };
export type Login = { id: number; host: string; isProxy: boolean; isWrong: boolean; isOpen: boolean };
export type Share = { id: number; host: string; audio: boolean };
export type ShareSource = { id: string; name: string; isScreen: boolean; picture: string };
export type UiState = Settings & Choices & {
  tabs: TabState[];
  activeId: number;
  currentId: number;
  split: (Shares & { place: number; others: (string | null)[] }) | null;
  glance: string | null;
  url: string;
  error: number | null;
  warning: Warning | null;
  loading: boolean;
  login: Login | null;
  share: Share | null;
  sharing: string | null;
  found: Found | null;
  pageZoom: number | null;
  reading: boolean;
  fullScreen: string | null;
  canGoBack: boolean;
  canGoForward: boolean;
  isPrivate: boolean;
  profiles: Profile[];
  profile: string | null;
  spaces: (Space & { count: number })[];
  space: string;
  elsewhere: (TabState & { space: string })[];
  protection: { host: string; on: boolean } | null;
  dimmed: { host: string; on: boolean } | null;
  hiding: boolean;
  hiddenHere: number;
  bookmarked: boolean;
  bookmarks: Bookmark[] | null;
  barShown: boolean;
  glassShown: boolean | null;
  permissions: SitePermission[];
  downloads: DownloadState[];
  extensions: ExtensionButton[];
  store: { id: string; added: boolean } | null;
  update: UpdateState;
  sync: SyncInfo | null;
  version: string;
  system: string;
  restartNeeded: boolean;
};

export type SyncInfo = { folder: string; code: string; withSettings: boolean; last: number; problem: '' | 'folder' | 'failed' | 'other' | 'wrong' };
export type UpdateState = { status: 'off' | 'idle' | 'checking' | 'current' | 'downloading' | 'ready' | 'failed'; version: string };

export type Command =
  | DownloadCommand
  | ProfileCommand
  | SpaceCommand
  | { type: 'set-theme'; theme: Theme }
  | { type: 'set-language'; language: Language }
  | { type: 'set-color'; color: string }
  | { type: 'set-engine'; engine: string }
  | { type: 'add-engine'; name: string; url: string }
  | { type: 'remove-engine'; url: string }
  | { type: 'add-word'; name: string; url: string }
  | { type: 'remove-word'; name: string }
  | { type: 'set-startup'; startup: Startup }
  | { type: 'set-start-page'; text: string }
  | { type: 'set-layout'; layout: Look['layout'] }
  | { type: 'resize-side'; width: number }
  | { type: 'fold-side' | 'show-side'; on: boolean }
  | { type: 'set-bar'; bar: Look['bar'] }
  | { type: 'set-buttons'; buttons: Look['buttons'] }
  | { type: 'set-start'; start: Look['start'] }
  | { type: 'set-background'; background: Look['background'] }
  | { type: 'set-tweaks'; tweaks: Tweak[] }
  | { type: 'tune'; name: keyof Tuning; value: Tuning[keyof Tuning] }
  | { type: 'add-awake'; text: string }
  | { type: 'remove-awake'; site: string }
  | { type: 'forget-permission'; origin: string; kind: PermissionKind }
  | { type: 'set-key'; name: KeyName; keys: string }
  | { type: 'set-recording' | 'sync-settings'; on: boolean }
  | { type: 'join-sync'; text: string }
  | { type: 'set-style'; host: string; text: string }
  | { type: 'open-beside'; url: string }
  | { type: 'set-overlay'; open: boolean }
  | { type: 'navigate'; text: string }
  | { type: 'reload'; fresh: boolean }
  | { type: 'close-tab' | 'select-tab' | 'mute-tab' | 'hold-tab'; id: number }
  | { type: 'tab-menu'; id: number; x: number; y: number }
  | { type: 'split-tab'; id: number; place: number }
  | ({ type: 'resize-split' } & Shares)
  | { type: 'bookmark-menu'; url: string; x: number; y: number }
  | { type: 'folder-menu'; folder: string[]; x: number; y: number }
  | { type: 'log-in'; id: number; name: string; password: string }
  | { type: 'share'; id: number; source: string; audio: boolean }
  | { type: 'refuse-login' | 'refuse-share'; id: number }
  | { type: 'find'; text: string; forward: boolean; fresh: boolean }
  | { type: 'zoom'; by: -1 | 0 | 1 }
  | { type: 'move-tab'; id: number; to: number; group?: number | null }
  | { type: 'move-group'; id: number; to: number }
  | { type: 'toggle-group'; id: number }
  | { type: 'group-menu'; id: number; x: number; y: number }
  | { type: 'change-group'; id: number; name: string; color: TabGroup['color'] }
  | { type: 'report'; way: (typeof reportWays)[number]; text: string }
  | { type: 'remove-bookmark'; url: string }
  | { type: 'change-bookmark'; url: string; title: string; folder: string[] }
  | { type: 'place-bookmark'; url: string; folder: string[]; before: string }
  | { type: 'rename-folder'; folder: string[]; to: string[] }
  | { type: 'remove-folder'; folder: string[] }
  | { type: 'place-folder'; folder: string[]; before: string[] }
  | { type: 'open-extension'; id: string; right: number }
  | { type: 'toggle-split' | 'close-glance' | 'keep-glance' | 'split-glance' }
  | { type: 'new-tab' | 'back' | 'forward' | 'stop' | 'focus-page' | 'new-private-window' | 'toggle-bookmark' | 'toggle-protection' | 'clear-data' | 'check-updates' | 'install-update' | 'open-anyway' | 'leave-page' | 'choose-picture' | 'remove-picture' | 'choose-download-folder' | 'reset-download-folder' | 'open-download-folder' | 'reset-keys' | 'restart' | 'open-graphics' | 'open-find' | 'close-find' | 'print' | 'save-pdf' | 'save-image' | 'open-style' | 'reopen-tab' | 'toggle-full-screen' | 'toggle-tools' | 'choose-default' | 'stop-sharing' | 'toggle-reader' | 'toggle-float' | 'toggle-hiding' | 'undo-hiding' | 'show-hidden' | 'toggle-dimming' | 'save-settings' | 'load-settings' | 'start-sync' | 'stop-sync' | 'renew-sync' | 'copy-sync-code' };

export type PanelName = 'history' | 'downloads' | 'tour' | 'find' | 'bookmark' | 'group' | 'switcher' | 'style';
export const mostEngines = 50;
export const longestStyle = 50_000;

export type Bridge = {
  send(command: Command): void;
  onState(listener: (state: UiState) => void): void;
  onFocusAddress(listener: () => void): void;
  onEdge(listener: (isAtEdge: boolean) => void): void;
  onCopied(listener: () => void): void;
  onOpenPanel(listener: (name: PanelName, detail?: string) => void): void;
  suggest(text: string): Promise<Suggestion[]>;
  ask(text: string): Promise<string[]>;
  history(request: HistoryRequest): Promise<HistoryPages | null>;
  siteData(action?: SiteDataAction): Promise<SiteDataState | null>;
  extensions(action?: ExtensionAction): Promise<ExtensionInfo[] | null>;
  imports(action?: ImportAction): Promise<ImportState | null>;
  shareSources(): Promise<ShareSource[] | null>;
  isDefault(): Promise<boolean>;
  attach(files: ArrayBuffer[]): Promise<boolean>;
};

export function oneOf<T>(allowed: readonly T[], value: unknown): T | undefined {
  return allowed.find((item) => item === value);
}

export function knownOf<T>(allowed: readonly T[], value: unknown): T[] | undefined {
  return Array.isArray(value) ? allowed.filter((item) => value.includes(item)) : undefined;
}

const deepestInput = 100;
const mostHistory = 5_000;
const longestSearch = 1_000;
const longestSecret = 1_000;

export const clampShare = (share: number) => Math.min(Math.max(share, narrowestShare), 100 - narrowestShare);

export const isShare = (value: unknown): value is number => Number.isFinite(value) && clampShare(value as number) === value;

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

const isFolder = (value: unknown): value is string[] => Array.isArray(value) && value.length <= deepestInput && value.every((name) => typeof name === 'string');

export const isHost = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9.:[\]_-]{1,253}$/.test(value);

export const isExtensionId = (value: unknown): value is string => typeof value === 'string' && /^[a-p]{32}$/.test(value);

export const isProfileId = (value: unknown): value is string => value === mainProfile || (typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value));

const longestProfileName = 40;

export function profileNameOf(value: unknown): string {
  const name = typeof value === 'string' ? value.replace(/\p{C}/gu, '').trim() : '';
  return name.length <= longestProfileName ? name : '';
}

const longestEngine = 2_000;

export function engineOf(value: unknown): Engine | null {
  const { name: given, url } = (value ?? {}) as Record<string, unknown>;
  const name = profileNameOf(given);
  if (!name || typeof url !== 'string' || url.length > longestEngine || !url.includes('%s')) return null;
  const [one, other] = ['1', '2'].map((text) => URL.parse(url.replaceAll('%s', text)));
  if (!one || one.host !== other?.host || one.username || one.password) return null;
  return one.protocol === 'https:' || (one.protocol === 'http:' && !isInsecure(one.href)) ? { name, url } : null;
}

export function wordOf(value: unknown): Engine | null {
  const engine = engineOf(value);
  const name = engine?.name.toLowerCase() ?? '';
  return engine && /^[^\s/.:?#]{1,20}$/.test(name) ? { name, url: engine.url } : null;
}

export function groupOf(value: unknown): TabGroup | null {
  const { id, name, color: given, collapsed } = (value ?? {}) as Record<string, unknown>;
  const color = oneOf(profileColors, given);
  return isCount(id) && typeof name === 'string' && color ? { id, name: profileNameOf(name), color, collapsed: collapsed === true } : null;
}

export function parseExtensionAction(value: unknown): ExtensionAction | null {
  if (typeof value !== 'object' || value === null) return null;
  const { type, id, on } = value as Record<string, unknown>;
  if (type === 'install-file') return { type };
  if (!isExtensionId(id)) return null;
  if (type === 'set-enabled') return typeof on === 'boolean' ? { type, id, on } : null;
  return type === 'install' || type === 'remove' || type === 'options' ? { type, id } : null;
}

export function parseImportAction(value: unknown): ImportAction | null {
  if (typeof value !== 'object' || value === null) return null;
  const { type, id, bookmarks, history } = value as Record<string, unknown>;
  if (type === 'from-browser' && typeof id === 'string' && typeof bookmarks === 'boolean' && typeof history === 'boolean') return { type, id, bookmarks, history };
  return type === 'from-file' || type === 'to-file' ? { type } : null;
}

export function parseHistoryRequest(value: unknown): Required<HistoryRequest> | null {
  if (typeof value !== 'object' || value === null) return null;
  const { text, most, forget = '' } = value as Record<string, unknown>;
  if (typeof text !== 'string' || text.length > maxAddressLength || !isCount(most) || most > mostHistory || typeof forget !== 'string') return null;
  return { text, most, forget };
}

export function parseSiteDataAction(value: unknown): SiteDataAction | null {
  if (typeof value !== 'object' || value === null) return null;
  const { type, on, site } = value as Record<string, unknown>;
  if (type === 'set-forgetting' && typeof on === 'boolean') return { type, on };
  if (type === 'keep' && typeof on === 'boolean' && isHost(site)) return { type, on, site };
  if (type === 'forget' && isHost(site)) return { type, site };
  return type === 'forget-all' ? { type } : null;
}

export function parseCommand(value: unknown): Command | null {
  if (typeof value !== 'object' || value === null) return null;
  const input = value as Record<string, unknown>;
  switch (input.type) {
    case 'set-theme': {
      const theme = oneOf(themes, input.theme);
      return theme ? { type: 'set-theme', theme } : null;
    }
    case 'set-language': {
      const language = oneOf(languages, input.language);
      return language ? { type: 'set-language', language } : null;
    }
    case 'set-color':
      return isColor(input.color) ? { type: 'set-color', color: input.color } : null;
    case 'set-engine':
      return typeof input.engine === 'string' ? { type: 'set-engine', engine: input.engine } : null;
    case 'add-engine': {
      const engine = engineOf(input);
      return engine ? { type: 'add-engine', ...engine } : null;
    }
    case 'add-word': {
      const word = wordOf(input);
      return word ? { type: 'add-word', ...word } : null;
    }
    case 'remove-word':
      return typeof input.name === 'string' ? { type: 'remove-word', name: input.name } : null;
    case 'set-startup': {
      const startup = oneOf(startups, input.startup);
      return startup ? { type: 'set-startup', startup } : null;
    }
    case 'set-layout': {
      const layout = oneOf(layouts, input.layout);
      return layout ? { type: 'set-layout', layout } : null;
    }
    case 'resize-side':
      return Number.isFinite(input.width) ? { type: 'resize-side', width: input.width as number } : null;
    case 'fold-side':
    case 'show-side':
      return typeof input.on === 'boolean' ? { type: input.type, on: input.on } : null;
    case 'set-bar': {
      const bar = oneOf(bars, input.bar);
      return bar ? { type: 'set-bar', bar } : null;
    }
    case 'set-buttons': {
      const buttons = knownOf(barButtons, input.buttons);
      return buttons ? { type: 'set-buttons', buttons } : null;
    }
    case 'set-start': {
      const start = knownOf(startParts, input.start);
      return start ? { type: 'set-start', start } : null;
    }
    case 'set-background': {
      const background = oneOf(backgrounds, input.background);
      return background ? { type: 'set-background', background } : null;
    }
    case 'set-tweaks': {
      const known = knownOf(tweaks, input.tweaks);
      return known ? { type: 'set-tweaks', tweaks: known } : null;
    }
    case 'tune': {
      const name = oneOf(Object.keys(tunings) as (keyof Tuning)[], input.name);
      const value = name && oneOf<Tuning[keyof Tuning]>(tunings[name], input.value);
      return name && value !== undefined ? { type: 'tune', name, value } : null;
    }
    case 'set-key': {
      const name = oneOf(keyNames, input.name);
      return name && (input.keys === '' || isCombo(input.keys)) ? { type: 'set-key', name, keys: input.keys } : null;
    }
    case 'set-recording':
    case 'sync-settings':
      return typeof input.on === 'boolean' ? { type: input.type, on: input.on } : null;
    case 'join-sync':
      return typeof input.text === 'string' && input.text.length <= longestSearch ? { type: 'join-sync', text: input.text } : null;
    case 'set-style':
      return isHost(input.host) && typeof input.text === 'string' && input.text.length <= longestStyle ? { type: 'set-style', host: input.host, text: input.text } : null;
    case 'forget-permission': {
      const kind = permissionKinds.find((each) => each === input.kind);
      const { origin } = input;
      return kind && typeof origin === 'string' && origin !== 'null' && URL.parse(origin)?.origin === origin ? { type: 'forget-permission', origin, kind } : null;
    }
    case 'remove-awake':
      return isHost(input.site) ? { type: 'remove-awake', site: input.site } : null;
    case 'add-awake':
    case 'set-start-page':
      return typeof input.text === 'string' && input.text.length <= maxAddressLength ? { type: input.type, text: input.text } : null;
    case 'set-overlay':
      return typeof input.open === 'boolean' ? { type: 'set-overlay', open: input.open } : null;
    case 'navigate':
      return typeof input.text === 'string' && input.text.length <= maxAddressLength ? { type: 'navigate', text: input.text } : null;
    case 'reload':
      return typeof input.fresh === 'boolean' ? { type: 'reload', fresh: input.fresh } : null;
    case 'close-tab':
    case 'select-tab':
    case 'mute-tab':
    case 'hold-tab':
    case 'cancel-download':
    case 'retry-download':
    case 'open-download':
    case 'show-download':
    case 'trash-download':
    case 'forget-download':
    case 'refuse-login':
    case 'refuse-share':
    case 'toggle-group':
      return isCount(input.id) ? { type: input.type, id: input.id } : null;
    case 'log-in': {
      const { type, id, name, password } = input;
      const isShort = (value: unknown): value is string => typeof value === 'string' && value.length <= longestSecret;
      return isCount(id) && isShort(name) && isShort(password) ? { type, id, name, password } : null;
    }
    case 'share': {
      const { type, id, source, audio } = input;
      return isCount(id) && typeof source === 'string' && /^(?:screen|window):\d{1,20}:\d{1,20}$/.test(source) && typeof audio === 'boolean' ? { type, id, source, audio } : null;
    }
    case 'tab-menu':
    case 'group-menu':
      return isCount(input.id) && isCount(input.x) && isCount(input.y) ? { type: input.type, id: input.id, x: input.x, y: input.y } : null;
    case 'split-tab':
      return isCount(input.id) && isCount(input.place) && input.place < mostPanes ? { type: 'split-tab', id: input.id, place: input.place } : null;
    case 'resize-split':
      return Number.isFinite(input.share) && Number.isFinite(input.level) ? { type: 'resize-split', share: input.share as number, level: input.level as number } : null;
    case 'bookmark-menu':
      return typeof input.url === 'string' && isCount(input.x) && isCount(input.y) ? { type: 'bookmark-menu', url: input.url, x: input.x, y: input.y } : null;
    case 'folder-menu':
      return isFolder(input.folder) && isCount(input.x) && isCount(input.y) ? { type: 'folder-menu', folder: input.folder, x: input.x, y: input.y } : null;
    case 'toggle-split':
    case 'close-glance':
    case 'keep-glance':
    case 'split-glance':
      return { type: input.type };
    case 'find': {
      const { type, text, forward, fresh } = input;
      return typeof text === 'string' && text.length <= longestSearch && typeof forward === 'boolean' && typeof fresh === 'boolean' ? { type, text, forward, fresh } : null;
    }
    case 'zoom': {
      const by = oneOf([-1, 0, 1] as const, input.by);
      return by === undefined ? null : { type: 'zoom', by };
    }
    case 'move-tab': {
      const { id, to, group } = input;
      if (!isCount(id) || !isCount(to)) return null;
      if (group === undefined) return { type: 'move-tab', id, to };
      return group === null || isCount(group) ? { type: 'move-tab', id, to, group } : null;
    }
    case 'move-group':
      return isCount(input.id) && isCount(input.to) ? { type: 'move-group', id: input.id, to: input.to } : null;
    case 'change-group': {
      const group = groupOf(input);
      return group && (group.name || input.name === '') ? { type: 'change-group', id: group.id, name: group.name, color: group.color } : null;
    }
    case 'report': {
      const way = oneOf(reportWays, input.way);
      const { text } = input;
      return way && typeof text === 'string' && text.trim() && text.length <= longestReport ? { type: 'report', way, text } : null;
    }
    case 'open-profile':
    case 'remove-profile':
    case 'open-space':
    case 'remove-space':
      return isProfileId(input.id) ? { type: input.type, id: input.id } : null;
    case 'add-profile':
    case 'change-profile':
    case 'add-space':
    case 'change-space': {
      const name = profileNameOf(input.name);
      const color = oneOf(profileColors, input.color);
      if (!name || !color) return null;
      if (input.type === 'add-profile' || input.type === 'add-space') return { type: input.type, name, color };
      return isProfileId(input.id) ? { type: input.type, id: input.id, name, color } : null;
    }
    case 'open-extension':
      return isExtensionId(input.id) && isCount(input.right) ? { type: 'open-extension', id: input.id, right: input.right } : null;
    case 'open-beside':
    case 'remove-engine':
    case 'remove-bookmark':
      return typeof input.url === 'string' ? { type: input.type, url: input.url } : null;
    case 'change-bookmark': {
      const { type, url, title, folder } = input;
      return typeof url === 'string' && typeof title === 'string' && isFolder(folder) ? { type, url, title, folder } : null;
    }
    case 'place-bookmark': {
      const { type, url, folder, before } = input;
      return typeof url === 'string' && isFolder(folder) && typeof before === 'string' ? { type, url, folder, before } : null;
    }
    case 'rename-folder':
      return isFolder(input.folder) && isFolder(input.to) ? { type: 'rename-folder', folder: input.folder, to: input.to } : null;
    case 'remove-folder':
      return isFolder(input.folder) ? { type: 'remove-folder', folder: input.folder } : null;
    case 'place-folder':
      return isFolder(input.folder) && isFolder(input.before) ? { type: 'place-folder', folder: input.folder, before: input.before } : null;
    case 'new-tab':
    case 'back':
    case 'forward':
    case 'stop':
    case 'focus-page':
    case 'new-private-window':
    case 'toggle-bookmark':
    case 'toggle-protection':
    case 'clear-data':
    case 'check-updates':
    case 'install-update':
    case 'open-anyway':
    case 'leave-page':
    case 'choose-picture':
    case 'save-settings':
    case 'load-settings':
    case 'start-sync':
    case 'stop-sync':
    case 'renew-sync':
    case 'copy-sync-code':
    case 'remove-picture':
    case 'choose-download-folder':
    case 'reset-download-folder':
    case 'open-download-folder':
    case 'reset-keys':
    case 'restart':
    case 'open-graphics':
    case 'open-find':
    case 'close-find':
    case 'print':
    case 'save-pdf':
    case 'save-image':
    case 'open-style':
    case 'reopen-tab':
    case 'toggle-full-screen':
    case 'toggle-tools':
    case 'choose-default':
    case 'stop-sharing':
    case 'toggle-float':
    case 'toggle-hiding':
    case 'undo-hiding':
    case 'show-hidden':
    case 'toggle-dimming':
    case 'toggle-reader':
      return { type: input.type };
    default:
      return null;
  }
}
