import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

const directionMarks = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const longestBase = 100;
const longestExtension = 20;

function partsOf(suggested: string): { base: string; extension: string } {
  const { name, ext } = path.parse(path.win32.basename(suggested.replace(directionMarks, '')));
  const base = name.slice(0, longestBase).replace(/[\uD800-\uDBFF]$/, '');
  const extension = ext.slice(0, longestExtension);
  return { base: /[^.\s]/.test(base) ? base : 'file', extension };
}

export function freePath(folder: string, suggested: string, taken: Iterable<string>): string {
  const { base, extension } = partsOf(suggested);
  const reserved = new Set([...taken].map((file) => file.toLowerCase()));
  for (let copy = 0; ; copy++) {
    const file = path.join(folder, `${base}${copy ? ` (${copy})` : ''}${extension}`);
    if (!existsSync(file) && !reserved.has(file.toLowerCase())) return file;
  }
}

export function repeated(folder: string, suggested: string, size: number): string | null {
  const { base, extension } = partsOf(suggested);
  try {
    const file = statSync(path.join(folder, base + extension));
    return size > 0 && file.isFile() && file.size === size ? base + extension : null;
  } catch {
    return null;
  }
}

const programs =
  /\.(appimage|appinstaller|application|appref-ms|appx|appxbundle|bash|bat|chm|cmd|com|cpl|deb|desktop|docm|dll|exe|flatpak|flatpakref|gadget|hta|img|inf|ins|iso|jar|js|jse|lnk|msc|msi|msix|msixbundle|msp|mst|pif|pptm|ps1|psm1|py|pyw|rdp|reg|rpm|run|scf|scr|settingcontent-ms|sh|snap|sys|url|vb|vbe|vbs|vhd|vhdx|website|wsf|wsh|xlam|xll|xlsm)$/i;

export const isProgram = (name: string) => programs.test(name);
