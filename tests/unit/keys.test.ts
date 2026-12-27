import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comboOf, defaultKeys, isCombo, keyNames, keysOf, showKeys } from '../../src/shared/keys.ts';

const press = (key: string, code: string, modifiers = '') => ({
  key, code, control: modifiers.includes('C'), shift: modifiers.includes('S'), alt: modifiers.includes('A'), meta: modifiers.includes('M'),
});

for (const [input, expected] of [
  [press('t', 'KeyT', 'C'), 'Ctrl+T'],
  [press('T', 'KeyT', 'CS'), 'Ctrl+Shift+T'],
  [press('е', 'KeyT', 'C'), 'Ctrl+T'],
  [press('l', 'KeyP', 'C'), 'Ctrl+L'],
  [press('ArrowLeft', 'ArrowLeft', 'A'), 'Alt+ArrowLeft'],
  [press('F8', 'F8'), 'F8'],
  [press('ł', 'KeyL', 'CA'), null],
  [press('t', 'KeyT', 'CM'), null],
  [press('Control', 'ControlLeft', 'C'), null],
  [press('1', 'Digit1', 'C'), null],
] as const) {
  test(`a press of ${input.key} becomes ${expected}`, () => assert.equal(comboOf(input, false), expected));
}

test('on macOS Cmd takes the place of Ctrl', () => {
  assert.equal(comboOf(press('t', 'KeyT', 'M'), true), 'Ctrl+T');
  assert.equal(comboOf(press('t', 'KeyT', 'C'), true), null);
});

test('only combinations that do not break typing, editing or the system are allowed', () => {
  for (const combo of ['Ctrl+K', 'Ctrl+Shift+K', 'Alt+K', 'Alt+ArrowUp', 'F1', 'F12', 'Ctrl+F8', 'Shift+F8', 'Alt+Shift+F2']) assert.ok(isCombo(combo), combo);
  for (const combo of ['', 'K', 'Shift+K', 'Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+A', 'Ctrl+Z', 'Ctrl+Y', 'Ctrl+Shift+V', 'Ctrl+Shift+Z', 'Alt+F4', 'F5', 'Ctrl+F5', 'Ctrl+Alt+L', 'Ctrl+ArrowLeft', 'ArrowLeft', 'F0', 'F11', 'F13', 'Ctrl+1', 'ctrl+k', 'Ctrl+K\n', 'Shift+Ctrl+K', null, 7, ['Ctrl+K'], {}]) assert.ok(!isCombo(combo), String(combo));
});

test('every default is allowed and used once', () => {
  assert.ok(Object.values(defaultKeys).every(isCombo));
  assert.equal(new Set(Object.values(defaultKeys)).size, keyNames.length);
});

test('saved shortcuts are read back, an empty one stays switched off', () => {
  const keys = { ...defaultKeys, newTab: 'Ctrl+K', history: '' };
  assert.deepEqual(keysOf(keys), keys);
  assert.deepEqual(keysOf({ ...defaultKeys, newTab: 'Ctrl+W', closeTab: 'Ctrl+T' }), { ...defaultKeys, newTab: 'Ctrl+W', closeTab: 'Ctrl+T' });
});

test('junk falls back to defaults and one combination never does two things', () => {
  for (const junk of [undefined, null, 7, 'Ctrl+K', [], { newTab: 'Ctrl+C' }, { newTab: 5 }, { toString: 'Ctrl+K' }]) assert.deepEqual(keysOf(junk), defaultKeys);
  assert.deepEqual(keysOf({ newTab: 'Ctrl+K', history: 'Ctrl+K' }), defaultKeys);
});

test('a shortcut added later gives way to one the user already chose', () => {
  const { find, print, reopenTab, ...older } = defaultKeys;
  assert.deepEqual([find, print, reopenTab], ['Ctrl+F', 'Ctrl+P', 'Ctrl+Shift+T']);
  assert.deepEqual(keysOf({ ...older, history: 'Ctrl+F' }), { ...defaultKeys, history: 'Ctrl+F', find: '' });
  assert.deepEqual(keysOf(older), defaultKeys);
});

test('arrows are shown as arrows', () => {
  assert.equal(showKeys('Alt+ArrowLeft'), 'Alt+←');
  assert.equal(showKeys('Ctrl+Shift+N'), 'Ctrl+Shift+N');
  assert.equal(showKeys(''), '');
});
