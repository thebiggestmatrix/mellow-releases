import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCommand, parseHistoryRequest, parseImportAction } from '../../src/shared/commands.ts';

const valid = [
  { type: 'set-theme', theme: 'dark' },
  { type: 'set-theme', theme: 'system' },
  { type: 'set-language', language: 'en' },
  { type: 'set-overlay', open: true },
  { type: 'new-tab' },
  { type: 'close-tab', id: 3 },
  { type: 'select-tab', id: 1 },
  { type: 'move-tab', id: 2, to: 0 },
  { type: 'move-tab', id: 2, to: 0, group: 3 },
  { type: 'move-tab', id: 2, to: 0, group: null },
  { type: 'toggle-group', id: 3 },
  { type: 'group-menu', id: 3, x: 1, y: 2 },
  { type: 'move-group', id: 3, to: 0 },
  { type: 'resize-side', width: 212.5 },
  { type: 'fold-side', on: true },
  { type: 'toggle-float' },
  { type: 'tune', name: 'scrolling', value: 'strong' },
  { type: 'tune', name: 'autoVideo', value: 'on' },
  { type: 'change-group', id: 3, name: 'Work', color: 'sky' },
  { type: 'change-group', id: 3, name: '', color: 'sky' },
  { type: 'toggle-reader' },
  { type: 'add-word', name: 'shop', url: 'https://a.test/?q=%s' },
  { type: 'remove-word', name: 'yt' },
  { type: 'report', way: 'email', text: 'Does not work' },
  { type: 'report', way: 'issue', text: 'Does not work' },
  { type: 'report', way: 'copy', text: 'x'.repeat(4_000) },
  { type: 'navigate', text: 'example.com' },
  { type: 'back' },
  { type: 'forward' },
  { type: 'reload', fresh: false },
  { type: 'stop' },
  { type: 'focus-page' },
  { type: 'new-private-window' },
  { type: 'toggle-bookmark' },
  { type: 'clear-data' },
  { type: 'remove-bookmark', url: 'https://a.pl/' },
  { type: 'change-bookmark', url: 'https://a.pl/', title: 'A', folder: ['X', 'Y'] },
  { type: 'place-bookmark', url: 'https://a.pl/', folder: [], before: '' },
  { type: 'rename-folder', folder: ['X'], to: [] },
  { type: 'place-folder', folder: ['X'], before: ['Y'] },
  { type: 'remove-folder', folder: ['X'] },
  { type: 'set-color', color: '#12aBf0' },
  { type: 'set-engine', engine: 'https://a.test/?q=%s' },
  { type: 'add-engine', name: 'Mine', url: 'https://a.test/?q=%s' },
  { type: 'add-engine', name: 'Local', url: 'http://localhost:8080/?q=%s' },
  { type: 'remove-engine', url: 'https://a.test/?q=%s' },
  { type: 'set-startup', startup: 'page' },
  { type: 'set-layout', layout: 'side' },
  { type: 'set-bar', bar: 'blank' },
  { type: 'set-buttons', buttons: ['back', 'history'] },
  { type: 'set-buttons', buttons: [] },
  { type: 'set-start', start: ['logo', 'clock'] },
  { type: 'set-tweaks', tweaks: ['noAcceleration', 'experimental'] },
  { type: 'set-tweaks', tweaks: [] },
  { type: 'tune', name: 'dimming', value: 'on' },
  { type: 'tune', name: 'sideTabs', value: 'hidden' },
  { type: 'tune', name: 'closing', value: 'on' },
  { type: 'tune', name: 'saveAs', value: 'on' },
  { type: 'tune', name: 'asking', value: 'on' },
  { type: 'hold-tab', id: 3 },
  { type: 'tune', name: 'newTabs', value: 'beside' },
  { type: 'tune', name: 'lastTab', value: 'blank' },
  { type: 'tune', name: 'saving', value: 'battery' },
  { type: 'tune', name: 'gestures', value: 'on' },
  { type: 'tune', name: 'closeAfter', value: 7 },
  { type: 'tune', name: 'addressWidth', value: 'wide' },
  { type: 'forget-permission', origin: 'https://example.com', kind: 'media' },
  { type: 'forget-permission', origin: 'http://127.0.0.1:8080', kind: 'network' },
  { type: 'tune', name: 'addressPlace', value: 'center' },
  { type: 'tune', name: 'addressText', value: 'host' },
  { type: 'tune', name: 'glass', value: 'on' },
  { type: 'tune', name: 'webStore', value: 'on' },
  { type: 'open-style' },
  { type: 'save-image' },
  { type: 'set-style', host: 'example.com', text: 'p { color: red }' },
  { type: 'set-style', host: '127.0.0.1', text: '' },
  { type: 'set-tweaks', tweaks: ['lessMotion'] },
  { type: 'save-settings' },
  { type: 'load-settings' },
  { type: 'show-side', on: true },
  { type: 'toggle-hiding' },
  { type: 'undo-hiding' },
  { type: 'show-hidden' },
  { type: 'toggle-dimming' },
  { type: 'restart' },
  { type: 'open-graphics' },
  { type: 'set-background', background: 'image' },
  { type: 'choose-picture' },
  { type: 'remove-picture' },
  { type: 'open-beside', url: 'https://a.test/' },
  { type: 'set-start-page', text: 'wp.pl' },
  { type: 'choose-download-folder' },
  { type: 'reset-download-folder' },
  { type: 'open-download-folder' },
  { type: 'cancel-download', id: 1 },
  { type: 'check-updates' },
  { type: 'open-anyway' },
  { type: 'leave-page' },
  { type: 'install-update' },
  { type: 'open-profile', id: 'main' },
  { type: 'remove-profile', id: '0b7c6f7e-2f43-4b0e-9d0b-0f6f5e1b2a3c' },
  { type: 'add-profile', name: 'Work', color: 'sky' },
  { type: 'change-profile', id: 'main', name: 'Yellow house', color: 'rose' },
  { type: 'open-space', id: '0b7c6f7e-2f43-4b0e-9d0b-0f6f5e1b2a3c' },
  { type: 'remove-space', id: '0b7c6f7e-2f43-4b0e-9d0b-0f6f5e1b2a3c' },
  { type: 'add-space', name: 'School', color: 'sage' },
  { type: 'change-space', id: '0b7c6f7e-2f43-4b0e-9d0b-0f6f5e1b2a3c', name: 'Home', color: 'rose' },
  { type: 'retry-download', id: 1 },
  { type: 'open-download', id: 1 },
  { type: 'show-download', id: 1 },
];
for (const command of valid) {
  test(`accepts ${JSON.stringify(command)}`, () => assert.deepEqual(parseCommand(command), command));
}

test('drops fields that are not part of the command', () => {
  assert.deepEqual(parseCommand({ type: 'set-theme', theme: 'dark', path: 'C:/x' }), { type: 'set-theme', theme: 'dark' });
});

test('names of profiles are trimmed and lose characters that are not visible', () => {
  assert.deepEqual(parseCommand({ type: 'add-profile', name: '  Wo\u202erk\n1 ', color: 'sky' }), { type: 'add-profile', name: 'Work1', color: 'sky' });
});

const invalid: unknown[] = [
  undefined,
  null,
  0,
  '',
  'set-theme',
  [],
  {},
  { type: 'quit' },
  { type: 'constructor' },
  { type: '__proto__' },
  { type: 'set-theme' },
  { type: 'set-theme', theme: 'pink' },
  { type: 'set-theme', theme: ['dark'] },
  { type: 'set-language', language: 'nl' },
  { type: 'set-language', language: null },
  { type: 'set-overlay', open: 'true' },
  { type: 'open-profile' },
  { type: 'open-profile', id: '../main' },
  { type: 'open-space', id: 1 },
  { type: 'remove-space' },
  { type: 'add-space', name: ' ', color: 'sky' },
  { type: 'add-space', name: 'Home', color: 'black' },
  { type: 'change-space', id: 'x', name: 'Home', color: 'sky' },
  { type: 'remove-profile', id: ['main'] },
  { type: 'add-profile', name: 'Work' },
  { type: 'add-profile', name: '', color: 'sky' },
  { type: 'add-profile', name: ' \n\u200b ', color: 'sky' },
  { type: 'add-profile', name: 'x'.repeat(41), color: 'sky' },
  { type: 'add-profile', name: 7, color: 'sky' },
  { type: 'add-profile', name: 'Work', color: 'black' },
  { type: 'change-profile', name: 'Work', color: 'sky' },
  { type: 'close-tab' },
  { type: 'close-tab', id: null },
  { type: 'close-tab', id: '3' },
  { type: 'close-tab', id: 1.5 },
  { type: 'close-tab', id: -1 },
  { type: 'select-tab', id: Number.NaN },
  { type: 'move-tab', id: 2 },
  { type: 'move-tab', id: 2, to: 0, group: '3' },
  { type: 'move-tab', id: 2, to: 0, group: -1 },
  { type: 'toggle-group' },
  { type: 'toggle-group', id: '3' },
  { type: 'group-menu', id: 3 },
  { type: 'move-group', id: 3 },
  { type: 'move-group', id: 3, to: -1 },
  { type: 'resize-side', width: '200' },
  { type: 'resize-side', width: Infinity },
  { type: 'fold-side' },
  { type: 'tune', name: 'scrolling', value: 'x' },
  { type: 'tune', name: 'autoVideo', value: true },
  { type: 'change-group', id: 3, name: 'Work', color: 'black' },
  { type: 'change-group', id: 3, name: 'x'.repeat(41), color: 'sky' },
  { type: 'change-group', id: 3, name: 7, color: 'sky' },
  { type: 'change-group', name: 'Work', color: 'sky' },
  { type: 'add-word', name: 'two words', url: 'https://a.test/?q=%s' },
  { type: 'add-word', name: 'a.pl', url: 'https://a.test/?q=%s' },
  { type: 'add-word', name: 'evil', url: 'javascript:alert(%s)' },
  { type: 'remove-word', name: 7 },
  { type: 'report', way: 'issue' },
  { type: 'report', way: 'https://evil.test/', text: 'a' },
  { type: 'report', way: 'email', text: '  ' },
  { type: 'report', way: 'email', text: 'x'.repeat(4_001) },
  { type: 'move-tab', id: 2, to: -1 },
  { type: 'move-tab', id: 2, to: Number.POSITIVE_INFINITY },
  { type: 'navigate' },
  { type: 'navigate', text: ['example.com'] },
  { type: 'navigate', text: 'x'.repeat(40_000) },
  { type: 'reload' },
  { type: 'step-tab', by: 1 },
  { type: 'remove-folder' },
  { type: 'remove-folder', folder: 'X' },
  { type: 'set-color', color: 'red' },
  { type: 'set-color', color: '#12345' },
  { type: 'set-color', color: '#123456;x' },
  { type: 'set-color', color: ['#123456'] },
  { type: 'set-engine', engine: 7 },
  { type: 'add-engine', name: '', url: 'https://a.test/?q=%s' },
  { type: 'add-engine', name: 'x'.repeat(41), url: 'https://a.test/?q=%s' },
  { type: 'add-engine', name: 'A', url: 'https://a.test/' },
  { type: 'add-engine', name: 'A', url: 'http://a.test/?q=%s' },
  { type: 'add-engine', name: 'A', url: 'javascript:alert(%s)' },
  { type: 'add-engine', name: 'A', url: 'file:///%s' },
  { type: 'add-engine', name: 'A', url: 'https://%s.test/' },
  { type: 'add-engine', name: 'A', url: 'https://%s@a.test/' },
  { type: 'add-engine', name: 'A', url: 'https://a.test:%s/' },
  { type: 'add-engine', name: 'A', url: `https://a.test/?q=%s${'x'.repeat(2_000)}` },
  { type: 'add-engine', name: 'A', url: { includes: 1 } },
  { type: 'remove-engine' },
  { type: 'set-startup', startup: 'x' },
  { type: 'set-layout', layout: 'constructor' },
  { type: 'set-bar', bar: true },
  { type: 'set-buttons', buttons: 'back' },
  { type: 'set-start' },
  { type: 'set-tweaks' },
  { type: 'set-tweaks', tweaks: 'noQuic' },
  { type: 'show-side' },
  { type: 'show-side', on: 1 },
  { type: 'tune', name: 'sideTabs', value: true },
  { type: 'tune', name: 'closing', value: 'ask' },
  { type: 'tune', name: 'saving', value: true },
  { type: 'tune', name: 'gestures', value: true },
  { type: 'tune', name: 'closeAfter', value: 2 },
  { type: 'tune', name: 'addressWidth', value: 'huge' },
  { type: 'forget-permission', origin: 'https://example.com/a', kind: 'media' },
  { type: 'forget-permission', origin: 'null', kind: 'media' },
  { type: 'forget-permission', origin: 'https://example.com', kind: 'everything' },
  { type: 'tune', name: 'glass', value: true },
  { type: 'tune', name: 'webStore', value: true },
  { type: 'set-style', host: 'A.pl', text: '' },
  { type: 'set-style', host: 'a.pl' },
  { type: 'set-style', host: 'a.pl', text: 5 },
  { type: 'set-style', host: 'a.pl', text: 'x'.repeat(50_001) },
  { type: 'tune', name: 'lastTab', value: 'quit' },
  { type: 'tune', name: 'asking', value: 'always' },
  { type: 'hold-tab', id: '3' },
  { type: 'hold-tab', id: -1 },
  { type: 'set-start', start: { length: 1, 0: 'logo' } },
  { type: 'set-background', background: 'url(x)' },
  { type: 'open-beside', url: 7 },
  { type: 'set-start-page', text: 'x'.repeat(40_000) },
];
for (const value of invalid) {
  test(`rejects ${JSON.stringify(value)?.slice(0, 60)}`, () => assert.equal(parseCommand(value), null));
}

test('import requests accept only complete choices', () => {
  const good = [{ type: 'from-browser', id: 'x', bookmarks: true, history: false }, { type: 'from-file' }, { type: 'to-file' }];
  for (const action of good) assert.deepEqual(parseImportAction({ ...action, extra: 1 }), action);
  for (const action of [undefined, null, 5, 'to-file', {}, { type: 'from-browser' }, { type: 'from-browser', id: 5, bookmarks: true, history: true }, { type: 'from-browser', id: 'x', bookmarks: 1, history: true }, { type: 'other' }]) assert.equal(parseImportAction(action), null);
});

test('bookmark changes with broken folders or missing fields are refused', () => {
  const url = 'https://a.pl/';
  const bad = [
    { type: 'change-bookmark', url, title: 'A' },
    { type: 'change-bookmark', url, title: 5, folder: [] },
    { type: 'change-bookmark', url: 5, title: 'A', folder: [] },
    { type: 'change-bookmark', url, title: 'A', folder: 'X' },
    { type: 'change-bookmark', url, title: 'A', folder: ['X', 5] },
    { type: 'change-bookmark', url, title: 'A', folder: Array(200).fill('X') },
    { type: 'place-bookmark', url, folder: [], before: null },
    { type: 'place-bookmark', url, folder: { length: 0 }, before: '' },
    { type: 'rename-folder', folder: ['X'] },
    { type: 'rename-folder', to: ['X'] },
    { type: 'place-folder', folder: ['X'], before: 'Y' },
  ];
  for (const command of bad) assert.equal(parseCommand(command), null, JSON.stringify(command));
});

test('history requests accept only text, a sensible amount and one page to forget', () => {
  assert.deepEqual(parseHistoryRequest({ text: 'cat', most: 100, extra: 1 }), { text: 'cat', most: 100, forget: '' });
  assert.deepEqual(parseHistoryRequest({ text: '', most: 5000, forget: 'https://a.pl/' }), { text: '', most: 5000, forget: 'https://a.pl/' });
  for (const value of [undefined, null, 'x', {}, { text: 5, most: 5 }, { text: 'x'.repeat(99_999), most: 5 }, { text: '' }, { text: '', most: -1 }, { text: '', most: 5001 }, { text: '', most: Infinity }, { text: '', most: 5, forget: {} }]) assert.equal(parseHistoryRequest(value), null, JSON.stringify(value));
});

test('lists of buttons and start page parts keep only known names, once and in a fixed order', () => {
  assert.deepEqual(parseCommand({ type: 'set-buttons', buttons: ['settings', 'x', 'back', 'back', null, '__proto__'] }), { type: 'set-buttons', buttons: ['back', 'settings'] });
  assert.deepEqual(parseCommand({ type: 'set-start', start: ['bookmarks', 'logo', 7] }), { type: 'set-start', start: ['logo', 'bookmarks'] });
  assert.deepEqual(parseCommand({ type: 'set-tweaks', tweaks: ['noQuic', 'no-sandbox', '--disable-web-security', 'noAcceleration', 'noQuic'] }), { type: 'set-tweaks', tweaks: ['noAcceleration', 'noQuic'] });
});

test('sizes, sleeping sites and shortcuts are accepted only from the known lists', () => {
  for (const command of [
    { type: 'tune', name: 'corners', value: 'soft' },
    { type: 'tune', name: 'density', value: 'roomy' },
    { type: 'tune', name: 'size', value: 115 },
    { type: 'tune', name: 'zoom', value: 200 },
    { type: 'tune', name: 'sleepAfter', value: 0 },
    { type: 'add-awake', text: 'youtube.com' },
    { type: 'remove-awake', site: 'youtube.com' },
    { type: 'set-key', name: 'newTab', keys: 'Ctrl+K' },
    { type: 'set-key', name: 'newTab', keys: '' },
    { type: 'reset-keys' },
    { type: 'set-recording', on: true },
  ]) assert.deepEqual(parseCommand({ ...command, extra: 1 }), command);
  for (const command of [
    { type: 'tune', name: 'theme', value: 'dark' },
    { type: 'tune', name: 'constructor', value: 'soft' },
    { type: 'tune', name: '__proto__', value: undefined },
    { type: 'tune', name: 'corners' },
    { type: 'tune', name: 'size', value: '115' },
    { type: 'tune', name: 'zoom', value: 1e9 },
    { type: 'add-awake', text: 'x'.repeat(100_000) },
    { type: 'add-awake', text: 5 },
    { type: 'remove-awake', site: 'https://a.test' },
    { type: 'set-key', name: 'newTab', keys: 'Ctrl+C' },
    { type: 'set-key', name: 'newTab' },
    { type: 'set-key', name: 'toString', keys: 'Ctrl+K' },
    { type: 'set-recording', on: 1 },
  ]) assert.equal(parseCommand(command), null, JSON.stringify(command).slice(0, 80));
});

test('finding, zoom, tab menu and page commands are read exactly', () => {
  for (const command of [
    { type: 'find', text: 'cat <b> %s', forward: false, fresh: true }, { type: 'zoom', by: -1 }, { type: 'zoom', by: 0 }, { type: 'tab-menu', id: 1, x: 0, y: 12 }, { type: 'mute-tab', id: 3 },
    { type: 'open-find' }, { type: 'close-find' }, { type: 'print' }, { type: 'save-pdf' }, { type: 'reopen-tab' }, { type: 'toggle-full-screen' }, { type: 'toggle-tools' }, { type: 'choose-default' }, { type: 'stop-sharing' },
    { type: 'trash-download', id: 2 }, { type: 'forget-download', id: 2 }, { type: 'log-in', id: 1, name: 'ann', password: '' }, { type: 'refuse-login', id: 1 }, { type: 'share', id: 1, source: 'screen:0:0', audio: true }, { type: 'share', id: 1, source: 'window:131902:1', audio: false }, { type: 'refuse-share', id: 1 },
  ]) assert.deepEqual(parseCommand({ ...command, path: 'C:/x' }), command);
  for (const command of [
    { type: 'find', text: 'x'.repeat(1_001), forward: true, fresh: true }, { type: 'find', text: 5, forward: true, fresh: true }, { type: 'find', text: 'a', forward: 1, fresh: true }, { type: 'find', text: 'a', forward: true },
    { type: 'zoom', by: 2 }, { type: 'zoom', by: '1' }, { type: 'zoom' }, { type: 'zoom', by: NaN }, { type: 'tab-menu', id: 1, x: -1, y: 0 }, { type: 'tab-menu', id: 1, x: 0.5, y: 0 }, { type: 'tab-menu', id: 1 }, { type: 'mute-tab', id: -1 },
    { type: 'log-in', id: 1, name: 'ann' }, { type: 'log-in', id: 1, name: 'a'.repeat(1_001), password: 'b' }, { type: 'log-in', id: 'x', name: 'a', password: 'b' }, { type: 'share', id: 1, source: 'tab:1', audio: false }, { type: 'share', id: 1, source: 'screen:0:0' }, { type: 'share', id: 1, source: 'screen:0:0\n', audio: false }, { type: 'refuse-share' }, { type: 'trash-download', id: 'C:/file' },
  ]) assert.equal(parseCommand(command), null, JSON.stringify(command).slice(0, 80));
});

test('split view, glance and bookmark menu commands are read exactly', () => {
  for (const command of [
    { type: 'toggle-split' }, { type: 'split-tab', id: 2, place: 0 }, { type: 'split-tab', id: 2, place: 3 }, { type: 'resize-split', share: 33.5, level: 60 },
    { type: 'close-glance' }, { type: 'keep-glance' }, { type: 'split-glance' },
    { type: 'bookmark-menu', url: 'https://a.pl/', x: 1, y: 2 }, { type: 'folder-menu', folder: ['A', 'B'], x: 0, y: 0 },
  ]) assert.deepEqual(parseCommand({ ...command, extra: 1 }), command);
  for (const command of [
    { type: 'split-tab', id: 2 }, { type: 'split-tab', id: 2, place: -1 }, { type: 'split-tab', id: 2, place: 4 }, { type: 'split-tab', id: 2, place: 0.5 }, { type: 'split-tab', id: '2', place: 0 }, { type: 'resize-split', share: '50', level: 50 }, { type: 'resize-split', share: NaN, level: 50 }, { type: 'resize-split', share: 50, level: Infinity }, { type: 'resize-split', share: 50 }, { type: 'resize-split' },
    { type: 'bookmark-menu', url: 5, x: 1, y: 2 }, { type: 'bookmark-menu', url: 'https://a.pl/', x: -1, y: 2 }, { type: 'folder-menu', folder: 'A', x: 0, y: 0 }, { type: 'folder-menu', folder: ['A'], x: 0 },
  ]) assert.equal(parseCommand(command), null, JSON.stringify(command));
});
