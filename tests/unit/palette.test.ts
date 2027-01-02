import assert from 'node:assert/strict';
import { test } from 'node:test';
import { colors, contrast, glassTints, paletteOf } from '../../src/shared/palette.ts';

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

test('text on the glass bar is readable over anything behind the window, for any color', () => {
  const windowsGlass = { light: { white: 227, black: 135 }, dark: { white: 146, black: 54 } };
  const over = (top: string, alpha: string, under: number) => {
    const share = Number.parseInt(alpha, 16) / 255;
    return `#${[1, 3, 5].map((start) => Math.round(Number.parseInt(top.slice(start, start + 2), 16) * share + under * (1 - share)).toString(16).padStart(2, '0')).join('')}`;
  };
  const kinds = [['light', 'light', glassTints.light], ['dark', 'dark', glassTints.dark], ['dark', 'light', glassTints.mixed]] as const;
  for (const color of samples) {
    for (const [look, system, tint] of kinds) {
      const { bar, background, text } = paletteOf(color)[look];
      for (const [behind, level] of Object.entries(windowsGlass[system])) {
        const glass = over(bar, tint, level);
        assert.ok(contrast(text, glass) >= 4.5, `${color}: ${look} on ${system} glass over ${behind}`);
        assert.ok(contrast(text, over(background, '73', Number.parseInt(glass.slice(3, 5), 16))) >= 4.5, `${color}: ${look} hover over ${behind}`);
      }
    }
  }
});
