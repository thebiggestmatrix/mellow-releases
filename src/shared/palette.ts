type Color = [lightness: number, chroma: number, hue: number];
type Surfaces = { background: string; bar: string; text: string };
export type Palette = { light: Surfaces; dark: Surfaces; accent: string; onAccent: string };

export const colors = { rose: '#E79AAE', peach: '#EDB08C', honey: '#E3C46E', sage: '#A9C79A', sky: '#93BFDD', lilac: '#BDA9E0', graphite: '#ABABB0' };

const mellow: Palette = {
  light: { background: '#FFF8F9', bar: '#FBE7EB', text: '#3A2A30' },
  dark: { background: '#1E181A', bar: '#2C2326', text: '#F6E8EB' },
  accent: colors.rose,
  onAccent: '#3A2A30',
};

export const glassTints = { light: '40', dark: '66', mixed: 'BF' };

const lightest = 0.84;
const darkest = 0.5;
const readable = 4.5;

const channels = (hex: string) => [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255) as [number, number, number];
const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const encoded = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

function toOklch(hex: string): Color {
  const [r, g, b] = channels(hex).map(linear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const c = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, c), Math.atan2(c, a)];
}

function toHex([lightness, chroma, hue]: Color): string {
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const mixed = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return `#${mixed.map((value) => Math.round(Math.min(1, Math.max(0, encoded(value))) * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map(linear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export function contrast(one: string, other: string): number {
  const [low, high] = [luminance(one), luminance(other)].sort((a, b) => a - b) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

export const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

export function paletteOf(color: string): Palette {
  if (color.toUpperCase() === mellow.accent) return mellow;
  const [lightness, chroma, hue] = toOklch(color);
  const tint = (level: number, most: number) => toHex([level, Math.min(chroma, most), hue]);
  const light = { background: tint(0.985, 0.008), bar: tint(0.943, 0.022), text: tint(0.31, 0.025) };
  const dark = { background: tint(0.215, 0.01), bar: tint(0.265, 0.014), text: tint(0.945, 0.014) };
  const accent = toHex([Math.min(lightest, Math.max(darkest, lightness)), chroma, hue]);
  return { light, dark, accent, onAccent: [light.text, light.background, '#000000'].find((text) => contrast(text, accent) >= readable) ?? '#FFFFFF' };
}
