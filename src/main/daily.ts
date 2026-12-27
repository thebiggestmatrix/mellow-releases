import { statSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';

const maxAge = 24 * 3600_000;
const firstCheck = 5_000;
const checkInterval = 3600_000;

export function refreshDaily(file: string, download: () => Promise<Uint8Array>): void {
  const refresh = async () => {
    const age = Date.now() - (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0);
    if (age < maxAge) return;
    try {
      const fresh = await download();
      await writeFile(`${file}.tmp`, fresh);
      await rename(`${file}.tmp`, file);
    } catch (error) {
      console.error('Lists were not refreshed', error);
    }
  };
  setTimeout(refresh, firstCheck);
  setInterval(refresh, checkInterval);
}
