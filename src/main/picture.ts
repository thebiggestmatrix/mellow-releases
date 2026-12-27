import { copyFile, open, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';

const largestPicture = 20 * 1024 * 1024;

export const pictureExtensions = ['png', 'jpg', 'jpeg', 'webp'];
export const pictureFile = (folder: string) => path.join(folder, 'background.picture');

export function pictureType(content: Buffer): string | null {
  const text = content.toString('latin1', 0, 12);
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  return text.startsWith('RIFF') && text.endsWith('WEBP') ? 'image/webp' : null;
}

export async function keepPicture(source: string, folder: string): Promise<boolean> {
  const temporary = `${pictureFile(folder)}.tmp`;
  try {
    if ((await stat(source)).size > largestPicture) return false;
    await copyFile(source, temporary);
    const file = await open(temporary);
    const { buffer } = await file.read(Buffer.alloc(12), 0, 12).finally(() => file.close());
    if (!pictureType(buffer)) return false;
    await rename(temporary, pictureFile(folder));
    return true;
  } catch {
    return false;
  } finally {
    await rm(temporary, { force: true });
  }
}
