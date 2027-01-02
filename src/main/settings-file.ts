import { defaultWords, engines } from '../shared/address.ts';
import type { StoredSettings } from '../shared/commands.ts';
import { settingsFrom } from './settings.ts';

const moved = ['theme', 'language', 'color', 'engine', 'engines', 'words', 'startup', 'startPage', 'layout', 'sideWidth', 'sideFolded', 'bar', 'buttons', 'start', 'background', 'corners', 'density', 'size', 'zoom', 'sleepAfter', 'scrolling', 'autoVideo', 'sideTabs', 'dimming', 'closing', 'saveAs', 'newTabs', 'lastTab', 'saving', 'gestures', 'closeAfter', 'addressWidth', 'addressPlace', 'addressText', 'glass', 'keys', 'tweaks'] as const;
export type MovedSettings = Pick<StoredSettings, (typeof moved)[number]>;

const pick = (settings: object) => Object.fromEntries(Object.entries(settings).filter(([name]) => (moved as readonly string[]).includes(name)));

const global: readonly string[] = ['theme', 'language', 'color'];
const ofOneComputer: readonly string[] = ['size', 'sideWidth', 'sideFolded', 'background', 'tweaks'];

export function syncedSettings(settings: StoredSettings, isMain: boolean): Record<string, unknown> {
  return Object.fromEntries(moved.filter((name) => !ofOneComputer.includes(name) && (isMain || !global.includes(name))).map((name) => [name, settings[name]]));
}

export function writeSettings(settings: StoredSettings): string {
  const { background, ...rest } = pick(settings);
  return JSON.stringify({ mellow: 'settings', ...rest, ...(background === 'image' ? {} : { background }) }, null, 2);
}

export function readSettings(text: string, current: StoredSettings): MovedSettings | null {
  let stored: { mellow?: unknown } | null;
  try {
    stored = JSON.parse(text);
  } catch {
    return null;
  }
  return stored?.mellow === 'settings' ? pick(settingsFrom({ ...current, ...pick(stored) }, current.language)) as MovedSettings : null;
}

const addresses = ({ engine, engines, words, startPage }: MovedSettings) => [engine, startPage, ...[...engines, ...words].map(({ url }) => url)];
const sites = (urls: string[]) => urls.map((url) => URL.parse(url)?.host ?? '');

export function sitesIn(found: MovedSettings, current: StoredSettings): string[] {
  const known = new Set(['', ...sites([...addresses(current), ...[...engines, ...defaultWords(found.language)].map(({ url }) => url)])]);
  const own = [...found.engines, ...found.words].map(({ url }) => url);
  return [...new Set(sites([found.engine, ...own, found.startPage]))].filter((site) => !known.has(site));
}
