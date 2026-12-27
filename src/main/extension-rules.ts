import { isExtensionId } from '../shared/commands.ts';
import type { MessageKey } from '../shared/i18n.ts';
import { officials } from '../shared/officials.ts';

export const store = 'https://clients2.google.com/service/update2/crx';

export type Manifest = {
  manifest_version?: number;
  name?: string;
  version?: string;
  key?: string;
  default_locale?: string;
  background?: { service_worker?: unknown };
  permissions?: unknown[];
  optional_permissions?: unknown[];
  host_permissions?: unknown[];
  content_scripts?: { matches?: unknown[] }[];
  icons?: Record<string, string>;
  action?: { default_icon?: string | Record<string, string>; default_title?: string };
  options_page?: string;
  options_ui?: { page?: string };
  theme?: unknown;
  app?: unknown;
  devtools_page?: string;
  chrome_url_overrides?: unknown;
};
export type Grant = { text: MessageKey; hosts: string };

const longestName = 80;
const grantTexts: [MessageKey, string[]][] = [
  ['grantTabs', ['tabs', 'webNavigation', 'webRequest']],
  ['grantCookies', ['cookies']],
  ['grantClipboard', ['clipboardRead']],
  ['grantNotifications', ['notifications']],
  ['grantLocation', ['geolocation']],
  ['grantCapture', ['tabCapture']],
];
const gapTexts: [MessageKey, string[]][] = [
  ['gapPrograms', ['nativeMessaging']],
  ['gapBlocking', ['declarativeNetRequest', 'declarativeNetRequestWithHostAccess', 'webRequestBlocking']],
  ['gapAccounts', ['identity']],
  ['gapHistory', ['bookmarks', 'history', 'browsingData', 'readingList', 'sessions']],
  ['gapProxy', ['proxy', 'vpnProvider']],
  ['gapCapture', ['desktopCapture', 'pageCapture', 'debugger']],
  ['gapScripts', ['userScripts']],
  ['gapDownloads', ['downloads']],
  ['gapTabGroups', ['tabGroups']],
  ['gapSidePanel', ['sidePanel']],
];
const clickPermissions = ['activeTab', 'scripting'];
const guardedGroups: Record<string, string> = { contextMenus: 'contextMenus', cookies: 'cookies', notifications: 'notifications', tabCapture: 'tabCapture', webNavigation: 'webNavigation' };
const privateDetails = ['url', 'pendingUrl', 'title', 'favIconUrl'];

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);
const isPattern = (value: string) => value === '<all_urls>' || value.includes('://');
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export const isVersion = (value: unknown): value is string => typeof value === 'string' && /^\d{1,9}(\.\d{1,9}){0,3}$/.test(value);

export function storeItem(url: string): string | null {
  return url.match(/^https:\/\/chromewebstore\.google\.com\/detail\/(?:[^/?#]+\/)?([a-p]{32})(?:[/?#]|$)/)?.[1] ?? null;
}

export const isFromStore = ({ id, fromFile }: { id: string; fromFile?: unknown }) => fromFile !== true && !officials[id]?.package;

export function usesStore(saved: unknown): boolean {
  const { items } = (saved ?? {}) as { items?: unknown };
  return Array.isArray(items) && items.some((item) => isExtensionId(item?.id) && isFromStore(item));
}

export function isNewer(version: string, than: string): boolean {
  const [a, b] = [version, than].map((text) => text.split('.').map(Number)) as [number[], number[]];
  const place = [0, 1, 2, 3].find((index) => (a[index] ?? 0) !== (b[index] ?? 0));
  return place !== undefined && (a[place] ?? 0) > (b[place] ?? 0);
}

export function refusalOf(manifest: Manifest): MessageKey | null {
  if (manifest.theme || manifest.app) return 'extensionKind';
  if (manifest.manifest_version !== 3) return 'extensionOld';
  return isVersion(manifest.version) && typeof manifest.name === 'string' ? null : 'extensionDamaged';
}

const regional: Record<string, string> = { pt: 'pt_BR', zh: 'zh_CN' };

export function nameOf(manifest: Manifest, language: string, readText: (file: string) => string | undefined): string {
  const key = manifest.name?.match(/^__MSG_(\w+)__$/)?.[1]?.toLowerCase();
  const translate = (locale: string | undefined) => {
    if (!locale || !/^\w{2,3}([_-]\w+)?$/.test(locale)) return undefined;
    try {
      const texts = JSON.parse(readText(`_locales/${locale}/messages.json`) ?? '{}') as Record<string, { message?: unknown }>;
      const message = Object.entries(texts).find(([name]) => name.toLowerCase() === key)?.[1].message;
      return typeof message === 'string' ? message : undefined;
    } catch {
      return undefined;
    }
  };
  const name = key ? (translate(language) ?? translate(regional[language]) ?? translate(manifest.default_locale) ?? key) : (manifest.name ?? '');
  return name.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, longestName);
}

const hostsOf = (manifest: Manifest) => [...strings(manifest.permissions).filter(isPattern), ...strings(manifest.host_permissions)];

export function grantsOf(manifest: Manifest): Grant[] {
  const patterns = [...hostsOf(manifest), ...(manifest.content_scripts ?? []).flatMap(({ matches }) => strings(matches))];
  const hosts = [...new Set(patterns.map((pattern) => (pattern === '<all_urls>' ? '*' : pattern.replace(/^[^:]*:\/\//, '').replace(/[/:].*$/, ''))))].filter(Boolean).sort();
  const permissions = new Set(strings(manifest.permissions));
  const isClicked = !hosts.includes('*') && clickPermissions.every((name) => permissions.has(name));
  return [
    ...(hosts.includes('*') ? [{ text: 'grantAllSites' as const, hosts: '' }] : hosts.length ? [{ text: 'grantSites' as const, hosts: hosts.join(', ') }] : []),
    ...(isClicked ? [{ text: 'grantClicked' as const, hosts: '' }] : []),
    ...grantTexts.filter(([, names]) => names.some((name) => permissions.has(name))).map(([text]) => ({ text, hosts: '' })),
  ];
}

export function hostsAfterClick(manifest: Manifest, sites: string[]): string[] {
  const permissions = strings(manifest.permissions);
  if (!clickPermissions.every((name) => permissions.includes(name))) return [];
  const pages = (manifest.content_scripts ?? []).flatMap(({ matches }) => strings(matches)).map((pattern) => (pattern === '<all_urls>' ? '*://*/*' : pattern));
  return [...new Set([...pages.filter((pattern) => /^(\*|https?):\/\//.test(pattern)), ...sites.map((site) => `${site}/*`)])];
}

export function gapsOf(manifest: Manifest): MessageKey[] {
  const permissions = new Set([...strings(manifest.permissions), ...strings(manifest.optional_permissions)]);
  if (manifest.devtools_page) permissions.add('debugger');
  const gaps = gapTexts.filter(([, names]) => names.some((name) => permissions.has(name))).map(([text]) => text);
  return manifest.chrome_url_overrides ? [...gaps, 'gapStartPage'] : gaps;
}

export function widens(before: Manifest, after: Manifest): boolean {
  const had = grantsOf(before);
  const hosts = new Set(had.flatMap((grant) => grant.hosts.split(', ')));
  const seesAll = had.some(({ text }) => text === 'grantAllSites');
  return grantsOf(after).some(({ text, hosts: wanted }) => {
    if (text === 'grantSites') return !seesAll && wanted.split(', ').some((host) => !hosts.has(host));
    return !(text === 'grantClicked' && seesAll) && !had.some((grant) => grant.text === text);
  });
}

function partsOf(pattern: string): [string, string] | null {
  if (pattern === '<all_urls>') return ['*', '*'];
  const [, scheme, host] = pattern.match(/^(\*|https?):\/\/([^/:]+)/) ?? [];
  return scheme && host ? [scheme, host] : null;
}

function reaches(manifest: Manifest, wantedScheme: string, wantedHost: string): boolean {
  return hostsOf(manifest).some((pattern) => {
    const [scheme, host] = partsOf(pattern) ?? [];
    if (!host || (scheme !== '*' && scheme !== wantedScheme)) return false;
    return host === '*' || wantedHost === host || (host.startsWith('*.') && (wantedHost === host.slice(2) || wantedHost.endsWith(host.slice(1))));
  });
}

export function covers(manifest: Manifest, url: unknown): boolean {
  const address = typeof url === 'string' ? URL.parse(url) : null;
  if (!address || !/^https?:$/.test(address.protocol)) return false;
  return reaches(manifest, address.protocol.slice(0, -1), address.hostname);
}

export const asksAboutPage = (query: unknown): boolean => isObject(query) && privateDetails.some((key) => query[key] !== undefined);

export function holds(manifest: Manifest, wanted: unknown): boolean {
  if (!isObject(wanted)) return false;
  const permissions = strings(manifest.permissions);
  return strings(wanted.permissions).every((name) => permissions.includes(name)) && strings(wanted.origins).every((pattern) => {
    const parts = partsOf(pattern);
    return parts !== null && reaches(manifest, ...parts);
  });
}

export function mayOpen(id: string, url: string): boolean {
  return url === 'about:blank' || /^https?:\/\//i.test(url) || url.startsWith(`chrome-extension://${id}/`);
}

export function mayUse(manifest: Manifest, name: string): boolean {
  if (/native/i.test(name) || name === 'tabs.insertCSS') return false;
  const needed = guardedGroups[name.split('.', 1)[0]!];
  return !needed || strings(manifest.permissions).includes(needed);
}

export function checkCall(id: string, manifest: Manifest, name: string, args: unknown[]): void {
  if (!mayUse(manifest, name)) throw new Error(`${name} is not allowed`);
  const details = args.find(isObject);
  if (/^cookies\.(get|set|remove)$/.test(name) && !covers(manifest, details?.url)) throw new Error('No permission for this site');
  if (!/^(tabs|windows)\.(create|update)$/.test(name) || details?.url === undefined) return;
  for (const url of [details.url].flat()) {
    const target = typeof url === 'string' ? URL.parse(url, `chrome-extension://${id}/`) : null;
    if (!target || !mayOpen(id, target.href)) throw new Error('This address cannot be opened');
  }
}

const cookieAddress = ({ domain, secure }: Record<string, unknown>) => `${secure ? 'https' : 'http'}://${String(domain).replace(/^\./, '')}/`;

export function trim(manifest: Manifest, name: string, value: unknown, wasClicked: (tab: unknown) => boolean = () => false): unknown {
  const permissions = strings(manifest.permissions);
  const isTabs = /^(tabs|windows)\./.test(name) && !permissions.includes('tabs');
  const without = (item: Record<string, unknown>) => Object.fromEntries(Object.entries(item).filter(([key]) => !privateDetails.includes(key)));
  const hide = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(hide);
    if (!isObject(item)) return item;
    const shown = 'url' in item && !covers(manifest, item.url) && !(permissions.includes('activeTab') && wasClicked(item.id)) ? without(item) : item;
    return Array.isArray(shown.tabs) ? { ...shown, tabs: hide(shown.tabs) } : shown;
  };
  if (name === 'cookies.getAll') return Array.isArray(value) ? value.filter((cookie) => covers(manifest, cookieAddress(cookie))) : [];
  if (name.startsWith('webNavigation.')) return Array.isArray(value) ? value.map(withoutMadeUpId) : withoutMadeUpId(value);
  return isTabs ? hide(value) : value;
}

function withoutMadeUpId(frame: unknown): unknown {
  if (!isObject(frame)) return frame;
  const { documentId, ...known } = frame;
  return known;
}

export function trimEvent(manifest: Manifest, name: string, args: unknown[], wasClicked?: (tab: unknown) => boolean): unknown[] | null {
  if (!mayUse(manifest, name)) return null;
  if (name === 'cookies.onChanged') return isObject(args[0]) && covers(manifest, cookieAddress(args[0].cookie as Record<string, unknown>)) ? args : null;
  if (name !== 'tabs.onUpdated') return args.map((arg) => trim(manifest, name, arg, wasClicked));
  const [tabId, change, tab] = args as [number, Record<string, unknown>, Record<string, unknown>];
  const shown = trim(manifest, name, tab, wasClicked) as Record<string, unknown>;
  const allowed = Object.entries(change).filter(([key]) => !privateDetails.includes(key) || key in shown);
  return allowed.length ? [tabId, Object.fromEntries(allowed), shown] : null;
}
