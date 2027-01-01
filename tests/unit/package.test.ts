import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { translated, translatedPage, translatedPolicy } from '../../scripts/site.ts';

test('the icon holds every size Windows asks for, each a readable PNG', { skip: !existsSync('dist/icon.ico') }, () => {
  const icon = readFileSync('dist/icon.ico');
  const entries = Array.from({ length: icon.readUInt16LE(4) }, (_, index) => icon.subarray(6 + index * 16, 22 + index * 16));
  assert.deepEqual(entries.map((entry) => entry[0]), [16, 32, 48, 64, 128, 0]);
  for (const entry of entries) {
    const image = icon.subarray(entry.readUInt32LE(12), entry.readUInt32LE(12) + entry.readUInt32LE(8));
    assert.equal(image.toString('latin1', 1, 4), 'PNG');
    assert.equal(image.readUInt32BE(16), entry[0] || 256);
    assert.equal(image.toString('latin1', image.length - 8, image.length - 4), 'IEND');
  }
});

test('every bundled library and filter list is credited with its licence', { skip: !existsSync('dist/licenses.txt') }, () => {
  const text = readFileSync('dist/licenses.txt', 'utf8');
  for (const name of ['https://github.com/thebiggestmatrix/Mellow', 'CC BY-SA 4.0', 'adblock 0', 'regex 1', '@phosphor-icons/core', '@fontsource-variable/quicksand', 'EasyList', 'uBlock Origin', 'Brave Unbreak', 'CERT Polska', 'Phishing.Database', 'PhishDestroy', 'Majestic Million']) assert.ok(text.includes(name), name);
  for (const licence of ['Mozilla Public License Version 2.0', 'SIL OPEN FONT LICENSE', 'Permission is hereby granted, free of charge', 'GNU GENERAL PUBLIC LICENSE']) assert.ok(text.includes(licence), licence);
});

test('the landing page offers the installer of the current version', () => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  const english = readFileSync('landing/index.html', 'utf8');
  const policy = readFileSync('landing/privacy.html', 'utf8');
  for (const language of translated) {
    assert.equal(readFileSync(`landing/${language}/index.html`, 'utf8'), translatedPage(english, language, version), `run node scripts/site.ts: ${language}`);
    assert.equal(readFileSync(`landing/${language}/privacy.html`, 'utf8'), translatedPolicy(policy, language), `run node scripts/site.ts: ${language}`);
  }
  for (const page of ['landing/index.html', 'landing/pl/index.html', ...translated.map((language) => `landing/${language}/index.html`)]) {
    const installers = readFileSync(page, 'utf8').match(/[^/"]+\.exe/g);
    assert.deepEqual(installers, [`Mellow-Setup-${version}.exe`], page);
  }
});
