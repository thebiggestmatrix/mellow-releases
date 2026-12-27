import path from 'node:path';
import { defaultWords, engines, pageAddress } from '../shared/address.ts';
import { backgrounds, barButtons, bars, engineOf, isHost, knownOf, type Language, languages, layouts, mostEngines, oneOf, sideWidths, startParts, startups, type StoredSettings, themes, type Tuning, tunings, tweaks, wordOf, zoomSteps } from '../shared/commands.ts';
import { keysOf } from '../shared/keys.ts';
import { colors, isColor } from '../shared/palette.ts';
import { usesStore } from './extension-rules.ts';
import { readHidden } from './hidden.ts';
import { readJson, writeJson } from './json-file.ts';
import { ownerOf } from './site-data.ts';
import { readStyles } from './styles.ts';

const mostSites = 5_000;
const readHosts = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter(isHost))].slice(0, mostSites) : []);

function readZooms(value: unknown): StoredSettings['zooms'] {
  const pairs = (Array.isArray(value) ? value : []).filter((pair): pair is [string, number] => Array.isArray(pair) && isHost(pair[0]) && zoomSteps.includes(pair[1]));
  return [...new Map(pairs.map(([host, zoom]) => [host, zoom]))].slice(-mostSites);
}

export const sideWidthOf = (value: unknown) => (Number.isFinite(value) ? Math.round(Math.min(Math.max(value as number, sideWidths.narrowest), sideWidths.widest)) : sideWidths.usual);

export function startPageOf(value: unknown): string {
  const url = URL.parse((typeof value === 'string' && pageAddress(value)) || '');
  return url && !url.username && !url.password ? url.href : '';
}

export function awakeSites(sites: string[], text: string): string[] {
  return readHosts([...sites, ownerOf(URL.parse(pageAddress(text) ?? '')?.hostname ?? '')]);
}

export function ownEngines(value: unknown): StoredSettings['engines'] {
  const own = new Map((Array.isArray(value) ? value : []).map(engineOf).flatMap((engine) => (engine ? [[engine.url, engine]] : [])));
  for (const { url } of engines) own.delete(url);
  return [...own.values()].slice(0, mostEngines);
}

export function ownWords(value: unknown): StoredSettings['words'] | null {
  if (!Array.isArray(value)) return null;
  return [...new Map(value.map(wordOf).flatMap((word) => (word ? [[word.name, word]] : []))).values()].slice(0, mostEngines);
}

export function loadSettings(file: string, fallbackLanguage: Language): StoredSettings {
  const webStore = usesStore(readJson(path.join(path.dirname(file), 'extensions.json'))) ? 'on' : 'off';
  return settingsFrom({ webStore, ...(readJson(file) as object | undefined) }, fallbackLanguage);
}

export function settingsFrom(stored: Record<string, unknown>, fallbackLanguage: Language): StoredSettings {
  const own = ownEngines(stored.engines);
  const folder = stored.downloadFolder;
  const tuned = <Name extends keyof Tuning>(name: Name, fallback: Tuning[Name]) => oneOf((tunings as { [Each in keyof Tuning]: readonly Tuning[Each][] })[name], stored[name]) ?? fallback;
  const image = Number.isSafeInteger(stored.image) ? Math.max(stored.image as number, 0) : 0;
  const background = oneOf(backgrounds, stored.background) ?? 'plain';
  const language = oneOf(languages, stored.language) ?? fallbackLanguage;
  return {
    theme: oneOf(themes, stored.theme) ?? 'system',
    language,
    color: isColor(stored.color) ? stored.color : colors.rose,
    unprotected: readHosts(stored.unprotected),
    forgetting: stored.forgetting === true,
    kept: readHosts(stored.kept),
    engine: ([...engines, ...own].find(({ url }) => url === stored.engine) ?? engines[0]!).url,
    engines: own,
    words: ownWords(stored.words) ?? defaultWords(language),
    startup: oneOf(startups, stored.startup) ?? 'restore',
    startPage: startPageOf(stored.startPage),
    downloadFolder: typeof folder === 'string' && path.isAbsolute(folder) ? folder : '',
    layout: oneOf(layouts, stored.layout) ?? 'top',
    sideWidth: sideWidthOf(stored.sideWidth),
    sideFolded: stored.sideFolded === true,
    bar: oneOf(bars, stored.bar) ?? 'never',
    buttons: knownOf(barButtons, stored.buttons) ?? ['back', 'forward', 'reload', 'bookmark', 'newTab', 'extensions'],
    start: knownOf(startParts, stored.start) ?? ['logo', 'bookmarks'],
    background: background === 'image' && !image ? 'plain' : background,
    image,
    corners: tuned('corners', 'round'),
    density: tuned('density', 'normal'),
    size: tuned('size', 100),
    zoom: tuned('zoom', 100),
    sleepAfter: tuned('sleepAfter', 30),
    scrolling: tuned('scrolling', 'normal'),
    autoVideo: tuned('autoVideo', 'off'),
    sideTabs: tuned('sideTabs', 'shown'),
    dimming: tuned('dimming', 'off'),
    closing: tuned('closing', 'off'),
    saveAs: tuned('saveAs', 'off'),
    asking: tuned('asking', 'off'),
    newTabs: tuned('newTabs', 'end'),
    lastTab: tuned('lastTab', 'close'),
    saving: tuned('saving', 'off'),
    gestures: tuned('gestures', 'off'),
    closeAfter: tuned('closeAfter', 0),
    addressWidth: tuned('addressWidth', 'normal'),
    addressPlace: tuned('addressPlace', 'start'),
    addressText: tuned('addressText', 'full'),
    glass: tuned('glass', 'off'),
    webStore: tuned('webStore', 'off'),
    awake: readHosts(stored.awake),
    zooms: readZooms(stored.zooms),
    hidden: readHidden(stored.hidden),
    undimmed: readHosts(stored.undimmed),
    styles: readStyles(stored.styles),
    keys: keysOf(stored.keys),
    tweaks: knownOf(tweaks, stored.tweaks) ?? [],
  };
}

export function saveSettings(file: string, settings: StoredSettings): void {
  writeJson(file, settings);
}
