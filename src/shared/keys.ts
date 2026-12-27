export const defaultKeys = {
  newTab: 'Ctrl+T',
  closeTab: 'Ctrl+W',
  address: 'Ctrl+L',
  copyAddress: 'Ctrl+Shift+C',
  reload: 'Ctrl+R',
  reloadFresh: 'Ctrl+Shift+R',
  back: 'Alt+ArrowLeft',
  forward: 'Alt+ArrowRight',
  bookmark: 'Ctrl+D',
  history: 'Ctrl+H',
  downloads: 'Ctrl+J',
  newPrivateWindow: 'Ctrl+Shift+N',
  find: 'Ctrl+F',
  print: 'Ctrl+P',
  reopenTab: 'Ctrl+Shift+T',
  tools: 'F12',
  switcher: 'Ctrl+Shift+A',
  reader: 'F9',
  nextSpace: 'Ctrl+Shift+E',
};
export type KeyName = keyof typeof defaultKeys;
export type Keys = Record<KeyName, string>;
export const keyNames = Object.keys(defaultKeys) as KeyName[];

const allowed = /^(?:(?:Ctrl|Alt)\+(?:Shift\+)?[A-Z]|Alt\+(?:Shift\+)?Arrow(?:Left|Right|Up|Down)|(?:(?:Ctrl|Alt)\+)?(?:Shift\+)?F(?:[1-46-9]|1[02]))$/;
const taken = new Set(['Ctrl+A', 'Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+Y', 'Ctrl+Z', 'Ctrl+Shift+V', 'Ctrl+Shift+Z', 'Alt+F4']);

export const isCombo = (value: unknown): value is string => typeof value === 'string' && allowed.test(value) && !taken.has(value);

export type Press = { key: string; code: string; control: boolean; shift: boolean; alt: boolean; meta: boolean };

export function comboOf({ key, code, control, shift, alt, meta }: Press, isMac: boolean): string | null {
  const command = isMac ? meta : control;
  const letter = /^[a-z]$/i.test(key) ? key.toUpperCase() : /^Key([A-Z])$/.exec(code)?.[1];
  const name = letter ?? (/^(?:F\d+|Arrow\w+)$/.test(key) ? key : '');
  if (!name || (isMac ? control : meta) || (command && alt)) return null;
  return `${command ? 'Ctrl+' : ''}${alt ? 'Alt+' : ''}${shift ? 'Shift+' : ''}${name}`;
}

export function keysOf(value: unknown): Keys {
  const stored = (value ?? {}) as Record<string, unknown>;
  const own = Object.fromEntries(keyNames.filter((name) => stored[name] === '' || isCombo(stored[name])).map((name) => [name, stored[name]])) as Partial<Keys>;
  const used = Object.values(own).filter(Boolean);
  if (new Set(used).size !== used.length) return { ...defaultKeys };
  return Object.fromEntries(keyNames.map((name) => [name, own[name] ?? (used.includes(defaultKeys[name]) ? '' : defaultKeys[name])])) as Keys;
}

const arrows: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };

export const showKeys = (combo: string): string => combo.replace(/Arrow\w+/, (name) => arrows[name] ?? name);
