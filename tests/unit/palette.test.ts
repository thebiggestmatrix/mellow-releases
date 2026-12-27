import assert from 'node:assert/strict';
import { test } from 'node:test';
import { colors, contrast, paletteOf } from '../../src/shared/palette.ts';

test('the default color keeps the exact Mellow look', () => {
  assert.deepEqual(paletteOf(colors.rose), {
    light: { background: '#FFF8F9', bar: '#FBE7EB', text: '#3A2A30' },
    dark: { background: '#1E181A', bar: '#2C2326', text: '#F6E8EB' },
    accent: '#E79AAE',
    onAccent: '#3A2A30',
  });
  assert.deepEqual(paletteOf('#e79aae'), paletteOf(colors.rose));
});

const steps = [0, 51, 102, 153, 204, 255];
const samples = [...Object.values(colors), ...steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${[r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('')}`)))];

test('text is readable on every surface for any color', () => {
  for (const color of samples) {
    const { light, dark, accent, onAccent } = paletteOf(color);
    for (const { background, bar, text } of [light, dark]) {
      assert.ok(contrast(text, background) >= 7, `${color}: text on background`);
      assert.ok(contrast(text, bar) >= 7, `${color}: text on bar`);
    }
    assert.ok(contrast(onAccent, accent) >= 4.5, `${color}: text on accent`);
  }
});

test('the selected tab stands out from both bars for any color', () => {
  for (const color of samples) {
    const { light, dark, accent } = paletteOf(color);
    assert.ok(contrast(accent, light.bar) >= 1.25, `${color}: light`);
    assert.ok(contrast(accent, dark.bar) >= 1.25, `${color}: dark`);
  }
});

test('every value is a plain hex color', () => {
  for (const color of samples) {
    const { light, dark, accent, onAccent } = paletteOf(color);
    for (const value of [...Object.values(light), ...Object.values(dark), accent, onAccent]) assert.match(value, /^#[0-9A-F]{6}$/);
  }
});
