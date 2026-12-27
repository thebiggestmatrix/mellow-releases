import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatSize } from '../../src/shared/size.ts';

for (const [bytes, pl, en] of [
  [0, '0 B', '0 B'],
  [1023, '1023 B', '1,023 B'],
  [1536, '1,5 kB', '1.5 kB'],
  [10 * 1024 ** 2, '10 MB', '10 MB'],
  [3.25 * 1024 ** 3, '3,3 GB', '3.3 GB'],
  [5000 * 1024 ** 3, '5000 GB', '5,000 GB'],
] as const) {
  test(`${bytes} bytes are readable in both languages`, () => {
    const plain = (text: string) => text.replace(/\s/g, ' ').replace(/ ?(byte|bajtów)$/, ' B');
    assert.equal(plain(formatSize(bytes, 'pl')), pl);
    assert.equal(plain(formatSize(bytes, 'en')), en);
  });
}
