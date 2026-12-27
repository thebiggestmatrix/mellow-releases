import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unreadIn } from '../../src/shared/unread.ts';

for (const [title, count] of [
  ['(3) WhatsApp', '3'], ['(12) Discord | #general', '12'], ['(1) cat - YouTube', '1'], ['[4] Mail', '4'], ['(99+) Facebook', '99+'], ['(100) X', '99+'],
  ['Inbox (3) - jan@example.com - Gmail', '3'], ['Inbox (1,234) - jan@example.com', '99+'], ['Inbox (1\u00a0234) \u2013 Mail', '99+'], ['Mailbox (7) | Mail', '7'], ['Inbox (2)', '2'],
] as const) test(`counts ${title}`, () => assert.equal(unreadIn(title), count));

for (const title of ['', 'WhatsApp', '(0) WhatsApp', 'Dune (2021) - Filmweb', 'Film (1999) | Database', 'Inbox (0) - Gmail', '(abc) X', '() X', '(3', 'Function f(3) and on', 'List (3) of things to do', '('.repeat(5000), `${'a'.repeat(100_000)} (3) - x`]) {
  test(`finds nothing in ${title.slice(0, 40)}`, () => assert.equal(unreadIn(title), ''));
}
