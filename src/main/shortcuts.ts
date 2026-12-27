import type { Command, PanelName, ProfileCommand, SpaceCommand } from '../shared/commands.ts';
import { comboOf, type KeyName, type Keys, keyNames } from '../shared/keys.ts';

export type Action =
  | Exclude<Command, { type: 'set-theme' | 'set-language' | 'set-color' | 'set-engine' | 'add-engine' | 'remove-engine' | 'add-word' | 'remove-word' | 'set-startup' | 'set-start-page' | 'resize-side' | 'fold-side' | 'choose-download-folder' | 'reset-download-folder' | 'tune' | 'add-awake' | 'remove-awake' | 'set-key' | 'reset-keys' | 'set-recording' | 'set-overlay' | 'close-tab' | ProfileCommand['type'] | SpaceCommand['type'] }>
  | { type: 'close-tab'; id: number | null }
  | { type: 'step-tab' | 'shift-tab'; by: 1 | -1 }
  | { type: 'select-position'; position: number }
  | { type: 'focus-address' | 'copy-address' | 'next-space' | `open-${PanelName}` };

export type KeyInput = Pick<Electron.Input, 'type' | 'key' | 'code' | 'isAutoRepeat' | 'control' | 'shift' | 'alt' | 'meta'>;

const actions: Record<KeyName, Action> = {
  newTab: { type: 'new-tab' },
  closeTab: { type: 'close-tab', id: null },
  address: { type: 'focus-address' },
  copyAddress: { type: 'copy-address' },
  reload: { type: 'reload', fresh: false },
  reloadFresh: { type: 'reload', fresh: true },
  back: { type: 'back' },
  forward: { type: 'forward' },
  bookmark: { type: 'toggle-bookmark' },
  history: { type: 'open-history' },
  downloads: { type: 'open-downloads' },
  newPrivateWindow: { type: 'new-private-window' },
  find: { type: 'open-find' },
  print: { type: 'print' },
  reopenTab: { type: 'reopen-tab' },
  tools: { type: 'toggle-tools' },
  switcher: { type: 'open-switcher' },
  reader: { type: 'toggle-reader' },
  nextSpace: { type: 'next-space' },
};

export function shortcutFor(input: KeyInput, isMac: boolean, keys: Keys): Action | null {
  const { type, key, code, control, shift, alt, meta } = input;
  if (type !== 'keyDown') return null;

  if (control && !alt && !meta) {
    const by = { Tab: shift ? -1 : 1, PageDown: 1, PageUp: -1 }[key] as 1 | -1 | undefined;
    if (by) return { type: shift && key !== 'Tab' ? 'shift-tab' : 'step-tab', by };
  }
  if (input.isAutoRepeat) return null;
  if (key === 'F5' && !alt && !meta && !shift) return { type: 'reload', fresh: control };

  if (key === 'F11' && !control && !alt && !meta && !shift) return { type: 'toggle-full-screen' };

  const isCommand = !alt && (isMac ? meta && !control : control && !meta);
  const by = { '+': 1, '=': 1, '-': -1, _: -1, 0: 0 }[key] as -1 | 0 | 1 | undefined;
  if (isCommand && by !== undefined) return { type: 'zoom', by };

  const digit = Number(/^(?:Digit|Numpad)([1-9])$/.exec(code)?.[1] ?? 0);
  if (digit && !shift && isCommand) return { type: 'select-position', position: digit === 9 ? -1 : digit - 1 };

  const combo = comboOf(input, isMac);
  const name = combo && keyNames.find((each) => keys[each] === combo);
  return name ? actions[name] : null;
}
