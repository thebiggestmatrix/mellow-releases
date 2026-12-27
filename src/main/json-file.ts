import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function readJson(file: string): unknown {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    renameSync(file, `${file}.damaged`);
    return undefined;
  }
}

const pause = new Int32Array(new SharedArrayBuffer(4));

export function replaceFile(from: string, to: string): void {
  for (let tries = 15; ; tries--) {
    try {
      return renameSync(from, to);
    } catch (error) {
      if (!tries || !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
      Atomics.wait(pause, 0, 0, 20);
    }
  }
}

export function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, JSON.stringify(value));
  replaceFile(temporary, file);
}
