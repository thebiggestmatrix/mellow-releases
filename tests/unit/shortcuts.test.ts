import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type KeyInput, shortcutFor } from '../../src/main/shortcuts.ts';
import { defaultKeys } from '../../src/shared/keys.ts';

const press = (key: string, code: string, modifiers = '', more: Partial<KeyInput> = {}): KeyInput => ({
  type: 'keyDown',
  key,
  code,
  isAutoRepeat: false,
  control: modifiers.includes('C'),
  shift: modifiers.includes('S'),
  alt: modifiers.includes('A'),
  meta: modifiers.includes('M'),
  ...more,
});

const windows: [string, KeyInput, object | null][] = [
  ['Ctrl+T', press('t', 'KeyT', 'C'), { type: 'new-tab' }],
  ['Ctrl+T with Caps Lock', press('T', 'KeyT', 'C'), { type: 'new-tab' }],
  ['Ctrl+W', press('w', 'KeyW', 'C'), { type: 'close-tab', id: null }],
  ['Ctrl+L', press('l', 'KeyL', 'C'), { type: 'focus-address' }],
  ['Ctrl+R', press('r', 'KeyR', 'C'), { type: 'reload', fresh: false }],
  ['Ctrl+Shift+R', press('R', 'KeyR', 'CS'), { type: 'reload', fresh: true }],
  ['F5', press('F5', 'F5'), { type: 'reload', fresh: false }],
  ['Ctrl+F5', press('F5', 'F5', 'C'), { type: 'reload', fresh: true }],
  ['Alt+Left', press('ArrowLeft', 'ArrowLeft', 'A'), { type: 'back' }],
  ['Alt+Right', press('ArrowRight', 'ArrowRight', 'A'), { type: 'forward' }],
  ['Ctrl+Tab', press('Tab', 'Tab', 'C'), { type: 'step-tab', by: 1 }],
  ['Ctrl+Shift+Tab', press('Tab', 'Tab', 'CS'), { type: 'step-tab', by: -1 }],
  ['Ctrl+Tab held', press('Tab', 'Tab', 'C', { isAutoRepeat: true }), { type: 'step-tab', by: 1 }],
  ['Ctrl+Shift+PageDown', press('PageDown', 'PageDown', 'CS'), { type: 'shift-tab', by: 1 }],
  ['Ctrl+Shift+PageUp', press('PageUp', 'PageUp', 'CS'), { type: 'shift-tab', by: -1 }],
  ['Ctrl+1', press('1', 'Digit1', 'C'), { type: 'select-position', position: 0 }],
  ['Ctrl+8', press('8', 'Digit8', 'C'), { type: 'select-position', position: 7 }],
  ['Ctrl+9', press('9', 'Digit9', 'C'), { type: 'select-position', position: -1 }],
  ['Ctrl+T on a Cyrillic layout', press('е', 'KeyT', 'C'), { type: 'new-tab' }],
  ['Ctrl+L on Dvorak uses the printed letter', press('l', 'KeyP', 'C'), { type: 'focus-address' }],
  ['Ctrl+Shift+N', press('N', 'KeyN', 'CS'), { type: 'new-private-window' }],
  ['Ctrl+D', press('d', 'KeyD', 'C'), { type: 'toggle-bookmark' }],
  ['Ctrl+H', press('h', 'KeyH', 'C'), { type: 'open-history' }],
  ['Ctrl+J', press('j', 'KeyJ', 'C'), { type: 'open-downloads' }],
  ['Ctrl+, stays with the page', press(',', 'Comma', 'C'), null],
  ['Ctrl+N', press('n', 'KeyN', 'C'), null],
  ['AltGr+L types ł', press('ł', 'KeyL', 'CA'), null],
  ['Ctrl+Alt+T', press('t', 'KeyT', 'CA'), null],
  ['Ctrl+Win+T', press('t', 'KeyT', 'CM'), null],
  ['plain T', press('t', 'KeyT'), null],
  ['Shift+T', press('T', 'KeyT', 'S'), null],
  ['Ctrl+Shift+W', press('W', 'KeyW', 'CS'), null],
  ['Ctrl+Shift+L', press('L', 'KeyL', 'CS'), null],
  ['Win+L', press('l', 'KeyL', 'M'), null],
  ['Ctrl+C', press('c', 'KeyC', 'C'), null],
  ['Ctrl+0', press('0', 'Digit0', 'C'), { type: 'zoom', by: 0 }],
  ['Ctrl+0 on the number pad', press('0', 'Numpad0', 'C'), { type: 'zoom', by: 0 }],
  ['Ctrl+=', press('=', 'Equal', 'C'), { type: 'zoom', by: 1 }],
  ['Ctrl+Shift+=', press('+', 'Equal', 'CS'), { type: 'zoom', by: 1 }],
  ['Ctrl++ on the number pad', press('+', 'NumpadAdd', 'C'), { type: 'zoom', by: 1 }],
  ['Ctrl+-', press('-', 'Minus', 'C'), { type: 'zoom', by: -1 }],
  ['Ctrl+Shift+-', press('_', 'Minus', 'CS'), { type: 'zoom', by: -1 }],
  ['Ctrl+Alt+=', press('=', 'Equal', 'CA'), null],
  ['plain +', press('+', 'Equal', 'S'), null],
  ['F11', press('F11', 'F11'), { type: 'toggle-full-screen' }],
  ['Ctrl+F11', press('F11', 'F11', 'C'), null],
  ['F11 held', press('F11', 'F11', '', { isAutoRepeat: true }), null],
  ['Ctrl+F', press('f', 'KeyF', 'C'), { type: 'open-find' }],
  ['Ctrl+P', press('p', 'KeyP', 'C'), { type: 'print' }],
  ['Ctrl+Shift+T', press('T', 'KeyT', 'CS'), { type: 'reopen-tab' }],
  ['Ctrl+W held closes one tab only', press('w', 'KeyW', 'C', { isAutoRepeat: true }), null],
  ['Ctrl+T released', press('t', 'KeyT', 'C', { type: 'keyUp' }), null],
];
for (const [name, input, expected] of windows) {
  test(`Windows: ${name}`, () => assert.deepEqual(shortcutFor(input, false, defaultKeys), expected));
}

test('macOS uses Cmd, but Ctrl for switching tabs', () => {
  assert.deepEqual(shortcutFor(press('t', 'KeyT', 'M'), true, defaultKeys), { type: 'new-tab' });
  assert.deepEqual(shortcutFor(press('Tab', 'Tab', 'C'), true, defaultKeys), { type: 'step-tab', by: 1 });
  assert.equal(shortcutFor(press('t', 'KeyT', 'C'), true, defaultKeys), null);
});

test('a changed shortcut works in place of the old one, the fixed ones always work', () => {
  const keys = { ...defaultKeys, newTab: 'F8', history: '', back: 'Alt+B' };
  assert.deepEqual(shortcutFor(press('F8', 'F8'), false, keys), { type: 'new-tab' });
  assert.deepEqual(shortcutFor(press('b', 'KeyB', 'A'), false, keys), { type: 'back' });
  for (const input of [press('t', 'KeyT', 'C'), press('h', 'KeyH', 'C'), press('ArrowLeft', 'ArrowLeft', 'A'), press('Control', 'ControlLeft', 'C')]) assert.equal(shortcutFor(input, false, keys), null);
  assert.deepEqual(shortcutFor(press('F5', 'F5'), false, keys), { type: 'reload', fresh: false });
  assert.deepEqual(shortcutFor(press('Tab', 'Tab', 'C'), false, keys), { type: 'step-tab', by: 1 });
});

test('open tabs and reading mode have shortcuts', () => {
  assert.deepEqual(shortcutFor(press('A', 'KeyA', 'CS'), false, defaultKeys), { type: 'open-switcher' });
  assert.deepEqual(shortcutFor(press('F9', 'F9', ''), false, defaultKeys), { type: 'toggle-reader' });
  assert.deepEqual(shortcutFor(press('E', 'KeyE', 'CS'), false, defaultKeys), { type: 'next-space' });
});
