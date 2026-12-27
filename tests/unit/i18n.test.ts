import assert from 'node:assert/strict';
import { test } from 'node:test';
import { languages } from '../../src/shared/commands.ts';
import { languageFor, messages } from '../../src/shared/i18n.ts';

const holes = (text: string) => (text.match(/\{\w+\}|%s/g) ?? []).sort();
const lines = (text: string) => text.split('\n').length;

test('the most common languages are available', () => {
  assert.deepEqual([...languages].sort(), ['de', 'en', 'es', 'fr', 'it', 'ja', 'pl', 'pt', 'ru', 'zh']);
  assert.deepEqual(Object.keys(messages).sort(), [...languages].sort());
});

for (const language of languages) {
  test(`${language} defines every text with the same places to fill in`, () => {
    const texts = messages[language];
    assert.deepEqual(Object.keys(texts), Object.keys(messages.en));
    for (const [key, original] of Object.entries(messages.en)) {
      const text = texts[key as keyof typeof texts];
      assert.ok(text.trim() && text === text.trim(), `${language}.${key}`);
      assert.deepEqual(holes(text), holes(original), `${language}.${key}`);
      assert.equal(lines(text), lines(original), `${language}.${key}`);
      assert.doesNotMatch(text, /[\u2013\u2014]|<|\p{C}(?<!\n)/u, `${language}.${key}`);
    }
  });
}

test('no language is left in English or in the wrong script', () => {
  const same = (language: keyof typeof messages) => Object.entries(messages[language]).filter(([key, text]) => text.length > 24 && text === messages.en[key as keyof typeof messages.en]).map(([key]) => key);
  for (const language of languages) if (language !== 'en') assert.deepEqual(same(language), [], language);
  const scripts = { ru: /\p{Script=Cyrillic}/u, ja: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u, zh: /\p{Script=Han}/u } as const;
  const latin = new Set(['partEngine', 'email', 'extensionId']);
  for (const [language, script] of Object.entries(scripts)) {
    for (const [key, text] of Object.entries(messages[language as keyof typeof scripts])) assert.ok(script.test(text) || latin.has(key), `${language}.${key}: ${text}`);
  }
  for (const [key, text] of Object.entries(messages.zh)) assert.doesNotMatch(text, /[\p{Script=Hiragana}\p{Script=Katakana}]/u, `zh.${key}`);
});

for (const [locale, expected] of [
  ['pl', 'pl'],
  ['pl-PL', 'pl'],
  ['PL', 'pl'],
  ['en-GB', 'en'],
  ['de-DE', 'de'],
  ['es-419', 'es'],
  ['pt-BR', 'pt'],
  ['zh-CN', 'zh'],
  ['ja', 'ja'],
  ['nl', 'en'],
  ['constructor', 'en'],
  ['', 'en'],
  ['plt', 'en'],
] as const) {
  test(`system locale "${locale}" gives ${expected}`, () => assert.equal(languageFor(locale), expected));
}
