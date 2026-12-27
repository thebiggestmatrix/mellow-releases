import type { Language } from './commands.ts';

const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;

export function formatSize(bytes: number, language: Language): string {
  const power = Math.min(Math.floor(Math.log2(Math.max(bytes, 1)) / 10), units.length - 1);
  return new Intl.NumberFormat(language, { style: 'unit', unit: units[power], maximumFractionDigits: 1 }).format(bytes / 1024 ** power);
}
