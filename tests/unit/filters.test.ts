import assert from 'node:assert/strict';
import { test } from 'node:test';
import { downloadLists } from '../../src/main/filter-lists.ts';

const respond = (body: string, status = 200) => async () => new Response(body, { status });
const long = '! list\n' + '||advert.test^\n'.repeat(100);

test('downloads every list and joins them', async () => {
  const asked: string[] = [];
  const lists = await downloadLists(async (url) => { asked.push(String(url)); return new Response(long); });
  assert.deepEqual([...new Set(asked.map((url) => new URL(url).host))], ['easylist.to', 'ublockorigin.github.io', 'raw.githubusercontent.com'], 'straight from the authors');
  assert.ok(asked.every((url) => url.startsWith('https://') && url.endsWith('.txt')), 'only text lists, never scripts');
  assert.deepEqual(lists.map(({ text }) => text), asked.map(() => long));
  assert.deepEqual(asked.filter((_url, index) => !lists[index]!.trusted).map((url) => new URL(url).host), ['easylist.to', 'easylist.to'], 'EasyList may not use trusted scripts');
});

test('one failed list rejects the whole update', async () => {
  let count = 0;
  await assert.rejects(downloadLists(async () => new Response(long, { status: ++count === 3 ? 404 : 200 })));
});
test('an empty or suspiciously short list rejects the update', async () => {
  await assert.rejects(downloadLists(respond('')));
  await assert.rejects(downloadLists(respond('||a.test^')));
});
test('an HTML page instead of a list rejects the update', async () => {
  await assert.rejects(downloadLists(respond('<!doctype html>' + 'x'.repeat(5000))));
});
test('a network error rejects the update', async () => {
  await assert.rejects(downloadLists(async () => { throw new Error('offline'); }));
});
