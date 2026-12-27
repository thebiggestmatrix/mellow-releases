import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { mostReportFiles } from '../shared/report.ts';
import { pictureType } from './picture.ts';

const largestFile = 40 * 1024 * 1024;

function extensionOf(content: Buffer): string | null {
  if (content.toString('latin1', 4, 8) === 'ftyp') return 'mp4';
  return { 'image/png': 'png', 'image/jpeg': 'jpg' }[pictureType(content) ?? ''] ?? null;
}

export async function keepReportFiles(value: unknown, folder: string): Promise<boolean> {
  if (!Array.isArray(value) || !value.length || value.length > mostReportFiles || !value.every((each) => each instanceof ArrayBuffer && each.byteLength <= largestFile)) return false;
  const files = value.map((each: ArrayBuffer) => Buffer.from(each)).map((content) => ({ content, extension: extensionOf(content) }));
  if (files.some(({ extension }) => !extension)) return false;
  try {
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { recursive: true });
    await Promise.all(files.map(({ content, extension }, index) => writeFile(path.join(folder, `mellow-${index + 1}.${extension}`), content)));
    return true;
  } catch (error) {
    console.error('Report files were not saved', error);
    return false;
  }
}
