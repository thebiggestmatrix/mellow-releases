import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseBookmarks, writeBookmarks } from '../../src/main/bookmark-file.ts';

test('a file exported by another browser keeps folders, order and special characters', () => {
  const file = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<TITLE>Bookmarks</TITLE><H1>Menu</H1>
<DL><p>
    <DT><H3 ADD_DATE="1" PERSONAL_TOOLBAR_FOLDER="true">Bar</H3>
    <DL><p>
        <DT><A HREF="https://a.pl/?x=1&amp;y=2" ADD_DATE="1" ICON="data:image/png;base64,AA">Cat &amp; dog &lt;3 &#39;ok&#x27;</A>
        <DT><H3>Recipes</H3>
        <DL><p>
            <DT><H3>Cakes</H3>
            <DL><p><DT><A HREF="https://b.pl/">Cheesecake</A></DL><p>
            <DT><A HREF="https://c.pl/">Soup</A>
        </DL><p>
    </DL><p>
    <DT><a href="https://d.pl/">Loose</a>
</DL>`;
  assert.deepEqual(parseBookmarks(file), [
    { url: 'https://a.pl/?x=1&y=2', title: "Cat & dog <3 'ok'", folder: [] },
    { url: 'https://b.pl/', title: 'Cheesecake', folder: ['Recipes', 'Cakes'] },
    { url: 'https://c.pl/', title: 'Soup', folder: ['Recipes'] },
    { url: 'https://d.pl/', title: 'Loose', folder: [] },
  ]);
});

test('saved bookmarks read back the same and names stay plain text', () => {
  const bookmarks = [
    { url: 'https://a.pl/?q="><script>alert(1)</script>&b=1', title: '</A><script>alert(1)</script>', folder: [] },
    { url: 'https://b.pl/', title: 'B', folder: ['<b>"x" & y</b>', 'Deeper'] },
    { url: 'https://c.pl/', title: '', folder: ['<b>"x" & y</b>'] },
  ];
  const file = writeBookmarks(bookmarks);
  assert.match(file, /^<!DOCTYPE NETSCAPE-Bookmark-file-1>/);
  assert.doesNotMatch(file, /<script/i);
  const again = parseBookmarks(file);
  assert.deepEqual(again.toSorted((a, b) => a.url.localeCompare(b.url)), bookmarks);
  assert.deepEqual(parseBookmarks(writeBookmarks([])), []);
});

test('broken and hostile files end quickly and never throw', () => {
  for (const file of ['', 'ordinary text', '<DL><DL></DL></DL></DL></DL><A HREF="https://a.pl/">x</A>', '<A>without an address</A>', '<H3>endless', '&#99999999999;', '<A HREF="https://a.pl/">&#99999999999;&#xffffffff;</A>']) assert.doesNotThrow(() => parseBookmarks(file));
  const started = performance.now();
  for (const part of ['<a ', '<a href="', '<h3>', '<dl>', '&#', '<a href="x">']) parseBookmarks(part.repeat(1_000_000));
  assert.ok(performance.now() - started < 3_000);
});
