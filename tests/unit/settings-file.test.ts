import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSettings, sitesIn, writeSettings } from '../../src/main/settings-file.ts';
import { settingsFrom } from '../../src/main/settings.ts';
import { defaultWords, engines } from '../../src/shared/address.ts';

const usual = settingsFrom({}, 'pl');
const own = { name: 'Mine', url: 'https://search.test/?q=%s' };
const changed = settingsFrom({
  ...usual, theme: 'dark', language: 'en', color: '#12AB34', layout: 'side', size: 115, tweaks: ['noQuic'], closing: 'on', saveAs: 'on', asking: 'on', newTabs: 'beside', lastTab: 'blank', saving: 'battery', engines: [own], engine: own.url, words: [{ name: 'cat', url: 'https://cats.test/%s' }],
  startup: 'page', startPage: 'https://start.test/', keys: { ...usual.keys, newTab: 'Ctrl+K' },
  unprotected: ['confidential1.test'], kept: ['confidential2.test'], zooms: [['confidential3.test', 150]], undimmed: ['confidential4.test'], styles: [['confidential9.test', 'p{}']], awake: ['confidential5.test'], hidden: [{ host: 'confidential6.test', path: '', selector: '#a' }],
  forgetting: true, downloadFolder: 'C:\\Users\\someone\\Downloads', image: 5, background: 'image',
}, 'pl');

test('a written file brings the same look and behaviour to another profile', () => {
  const read = readSettings(writeSettings(changed), usual)!;
  assert.deepEqual({ ...changed, ...read }, { ...changed, background: 'plain' });
  assert.equal(Object.hasOwn(read, 'asking'), false);
  assert.equal(read.engine, own.url);
  assert.equal(read.closing, 'on');
  assert.deepEqual([read.saveAs, read.newTabs, read.lastTab, read.saving], ['on', 'beside', 'blank', 'battery']);
});

test('the file names no visited sites, folders or pictures and does not switch cookie clearing', () => {
  const text = writeSettings(changed);
  assert.doesNotMatch(text, /confidential|Downloads|someone|forgetting|image/);
  const read = readSettings(text, usual)!;
  for (const name of ['styles', 'unprotected', 'kept', 'zooms', 'undimmed', 'awake', 'hidden', 'forgetting', 'downloadFolder', 'image']) assert.equal(Object.hasOwn(read, name), false, name);
});

test('a file that asks for the forbidden cannot get it', () => {
  const read = readSettings(JSON.stringify({ mellow: 'settings', forgetting: true, downloadFolder: 'C:\\Windows', image: 7, background: 'image', awake: ['a.test'], engine: 'javascript:alert(%s)', engines: [{ name: 'x', url: 'file:///C:/%s' }], words: [{ name: 'a b', url: 'x' }], startPage: 'file:///C:/', tweaks: ['no-sandbox', 'noQuic'], keys: { newTab: 'Ctrl+C' }, theme: 'constructor', size: 9999, __proto__: { bar: 'always' } }), usual)!;
  assert.deepEqual({ ...usual, ...read }, { ...usual, words: [], tweaks: ['noQuic'] });
});

test('what the file leaves out stays as it was', () => {
  const read = readSettings('{"mellow":"settings","corners":"soft"}', changed)!;
  assert.deepEqual({ ...changed, ...read }, { ...changed, corners: 'soft' });
});

for (const text of ['', '{', 'null', '7', '"settings"', '[]', '{}', '{"mellow":true}', '<html></html>', '{"theme":"dark"}']) {
  test(`this is not a settings file: ${text || 'empty'}`, () => assert.equal(readSettings(text, usual), null));
}

test('only sites unknown so far are pointed out', () => {
  assert.deepEqual(sitesIn(readSettings(writeSettings(changed), usual)!, usual), ['search.test', 'cats.test', 'start.test']);
  assert.deepEqual(sitesIn(readSettings(writeSettings(changed), changed)!, changed), []);
  assert.deepEqual(sitesIn(readSettings(writeSettings({ ...usual, engine: engines[2]!.url, language: 'en', words: defaultWords('en') }), usual)!, usual), []);
  assert.deepEqual(sitesIn({ ...changed, words: [{ name: 'yt', url: 'https://www.youtube.com.evil.test/%s' }] }, changed), ['www.youtube.com.evil.test']);
});
