import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCall, covers, gapsOf, grantsOf, holds, hostsAfterClick, isNewer, isVersion, type Manifest, mayUse, nameOf, refusalOf, storeItem, trim, trimEvent, widens } from '../../src/main/extension-rules.ts';

const id = 'nngceckbapebfimnlniiiahkandclblb';
const manifest = (change: Partial<Manifest> = {}): Manifest => ({ manifest_version: 3, name: 'Trial', version: '1.0', ...change });

for (const [url, expected] of [
  [`https://chromewebstore.google.com/detail/bitwarden/${id}`, id],
  [`https://chromewebstore.google.com/detail/${id}?hl=pl`, id],
  [`https://chromewebstore.google.com/detail/bitwarden/${id}/reviews`, id],
  [`https://chromewebstore.google.com.evil.example/detail/bitwarden/${id}`, null],
  [`https://evil.example/https://chromewebstore.google.com/detail/bitwarden/${id}`, null],
  [`http://chromewebstore.google.com/detail/bitwarden/${id}`, null],
  [`https://chromewebstore.google.com/detail/bitwarden/${id}a`, null],
  ['https://chromewebstore.google.com/', null],
] as const) test(`store address ${url.slice(0, 90)}`, () => assert.equal(storeItem(url), expected));

test('versions are compared as numbers and unsafe ones are refused', () => {
  assert.ok(isNewer('2026.10.0', '2026.9.9') && isNewer('1.0.0.1', '1') && isNewer('2', '1.9'));
  assert.ok(!isNewer('1.0', '1') && !isNewer('1.0', '1.0.0.1') && !isNewer('1.9', '1.10'));
  for (const version of ['', '../1', '1.0/..', '1.2.3.4.5', '1.0-beta', 1, null]) assert.ok(!isVersion(version), String(version));
});

test('themes, apps, old and damaged extensions are refused with a reason', () => {
  assert.equal(refusalOf(manifest()), null);
  assert.equal(refusalOf(manifest({ manifest_version: 2 })), 'extensionOld');
  assert.equal(refusalOf(manifest({ theme: {} })), 'extensionKind');
  assert.equal(refusalOf(manifest({ version: '../../evil' })), 'extensionDamaged');
  assert.equal(refusalOf(manifest({ name: undefined })), 'extensionDamaged');
});

test('names are translated, cleaned and shortened', () => {
  const texts: Record<string, string> = { '_locales/pl/messages.json': '{"ExtName":{"message":"Menedżer"}}', '_locales/en/messages.json': '{"extName":{"message":"Manager"}}', '_locales/de/messages.json': '{broken' };
  const named = manifest({ name: '__MSG_extName__', default_locale: 'en' });
  const read = (file: string) => texts[file];
  assert.equal(nameOf(named, 'pl', read), 'Menedżer');
  assert.equal(nameOf(named, 'fr', read), 'Manager');
  assert.equal(nameOf(named, 'de', read), 'Manager');
  const asked: string[] = [];
  assert.equal(nameOf({ ...named, default_locale: '../..' }, 'fr', (file) => void asked.push(file)), 'extname');
  assert.deepEqual(asked, ['_locales/fr/messages.json']);
});

test('a name cannot smuggle control characters or fill the screen', () => {
  assert.equal(nameOf(manifest({ name: 'A\u202e\n\nB' }), 'pl', () => undefined), 'A B');
  assert.equal(nameOf(manifest({ name: 'x'.repeat(5_000) }), 'pl', () => undefined).length, 80);
});

test('granted powers are described, all sites swallow single hosts', () => {
  assert.deepEqual(grantsOf(manifest()), []);
  assert.deepEqual(grantsOf(manifest({ host_permissions: ['https://*.bank.pl/*', 'https://a.pl:8080/x'], permissions: ['cookies', 'storage'] })), [{ text: 'grantSites', hosts: '*.bank.pl, a.pl' }, { text: 'grantCookies', hosts: '' }]);
  for (const all of [{ host_permissions: ['<all_urls>'] }, { host_permissions: ['*://*/*'] }, { content_scripts: [{ matches: ['http://*/*', 'https://a.pl/*'] }] }, { permissions: ['https://*/*'] }]) {
    assert.deepEqual(grantsOf(manifest(all)), [{ text: 'grantAllSites', hosts: '' }], JSON.stringify(all));
  }
  assert.deepEqual(gapsOf(manifest({ optional_permissions: ['nativeMessaging'], permissions: ['storage', 'proxy'], chrome_url_overrides: { newtab: 'x' } })), ['gapPrograms', 'gapProxy', 'gapStartPage']);
  assert.deepEqual(gapsOf(manifest({ permissions: ['tabCapture', 'offscreen'] })), []);
  assert.deepEqual(gapsOf(manifest({ permissions: ['sidePanel'] })), ['gapSidePanel']);
  const click = { permissions: ['activeTab', 'scripting'] };
  assert.deepEqual([gapsOf(manifest(click)), grantsOf(manifest(click))], [[], [{ text: 'grantClicked', hosts: '' }]]);
  assert.deepEqual(grantsOf(manifest({ ...click, host_permissions: ['<all_urls>'] })), [{ text: 'grantAllSites', hosts: '' }]);
  assert.deepEqual(gapsOf(manifest({ devtools_page: 'd.html' })), ['gapCapture']);
  assert.deepEqual(gapsOf(manifest({ devtools_page: 'd.html', permissions: ['debugger'] })), ['gapCapture']);
  assert.deepEqual([gapsOf(manifest({ permissions: ['activeTab'] })), gapsOf(manifest({ permissions: ['scripting'] }))], [[], []]);
  assert.deepEqual([widens(manifest(), manifest(click)), widens(manifest({ host_permissions: ['*://*/*'] }), manifest(click)), widens(manifest(click), manifest(click))], [true, false, false]);
  assert.deepEqual(grantsOf(manifest({ permissions: ['tabCapture'] })), [{ text: 'grantCapture', hosts: '' }]);
  assert.ok(widens(manifest({}), manifest({ permissions: ['tabCapture'] })));
  assert.deepEqual([mayUse(manifest({}), 'tabCapture.getMediaStreamId'), mayUse(manifest({ permissions: ['tabCapture'] }), 'tabCapture.getMediaStreamId')], [false, true]);
});

test('an update asks again only when it wants more', () => {
  const before = manifest({ host_permissions: ['https://a.pl/*', 'https://b.pl/*'], permissions: ['storage'] });
  assert.ok(!widens(before, before));
  assert.ok(!widens(before, manifest({ host_permissions: ['https://a.pl/*'], permissions: ['alarms'] })));
  assert.ok(widens(before, manifest({ host_permissions: ['https://c.pl/*'] })));
  assert.ok(widens(before, manifest({ host_permissions: ['<all_urls>'] })));
  assert.ok(widens(before, { ...before, permissions: ['cookies'] }));
  assert.ok(!widens(manifest({ host_permissions: ['<all_urls>'] }), manifest({ host_permissions: ['https://c.pl/*'] })));
});

test('host patterns match only the sites they name', () => {
  const one = manifest({ host_permissions: ['https://*.bank.pl/*', 'http://localhost/*'] });
  for (const url of ['https://bank.pl/', 'https://m.bank.pl/x', 'http://localhost:8080/']) assert.ok(covers(one, url), url);
  for (const url of ['http://bank.pl/', 'https://evilbank.pl/', 'https://bank.pl.evil.pl/', 'file:///C:/', 'chrome-extension://x/', '', undefined, 4]) assert.ok(!covers(one, url), String(url));
});

test('an extension learns exactly which permissions it holds', () => {
  const some = manifest({ host_permissions: ['https://*.bank.pl/*', '*://a.pl/*'], permissions: ['storage'] });
  for (const origins of [['https://bank.pl/*'], ['https://m.bank.pl/x', 'http://a.pl/*'], ['https://*.m.bank.pl/*'], ['*://a.pl/*'], []]) assert.ok(holds(some, { origins, permissions: ['storage'] }), String(origins));
  for (const origins of [['http://bank.pl/*'], ['*://bank.pl/*'], ['https://*/*'], ['<all_urls>'], ['https://a.pl/*', 'https://b.pl/*'], ['file:///*'], ['broken']]) assert.ok(!holds(some, { origins }), String(origins));
  assert.ok(!holds(some, { permissions: ['cookies'] }) && !holds(some, undefined));
  const all = manifest({ host_permissions: ['http://*/*', 'https://*/*'] });
  assert.ok(holds(all, { origins: ['https://account.proton.me/*'] }) && holds(manifest({ host_permissions: ['<all_urls>'] }), { origins: ['*://*/*'] }));
});

test('calls outside the granted powers are refused', () => {
  const plain = manifest({ host_permissions: ['https://a.pl/*'] });
  const cookies = { ...plain, permissions: ['cookies', 'nativeMessaging'] };
  const refused = (target: Manifest, name: string, ...args: unknown[]) => assert.throws(() => checkCall(id, target, name, args), `${name} ${JSON.stringify(args)}`);
  refused(plain, 'cookies.getAll', {});
  refused(cookies, 'cookies.get', { url: 'https://b.pl/', name: 'x' });
  refused(cookies, 'cookies.get', { name: 'x' });
  refused(cookies, 'runtime.connectNative', 'x', 'y');
  refused(cookies, 'runtime.sendNativeMessage', 'x', {});
  for (const url of ['file:///C:/Windows', 'javascript:alert(1)', 'data:text/html,x', 'mellow://app/', 'chrome://settings', `chrome-extension://${'a'.repeat(32)}/x`, 4]) {
    refused(plain, 'tabs.create', { url });
    refused(plain, 'tabs.update', 3, { url });
    refused(plain, 'windows.create', { url: ['https://a.pl', url] });
  }
  checkCall(id, cookies, 'cookies.get', [{ url: 'https://a.pl/', name: 'x' }]);
  checkCall(id, plain, 'tabs.create', [{ url: 'popup/index.html' }]);
  checkCall(id, plain, 'tabs.update', [3, { active: true }]);
  checkCall(id, plain, 'windows.create', [{ url: 'https://b.pl/' }]);
  assert.ok(!mayUse(plain, 'webNavigation.getAllFrames') && mayUse(plain, 'tabs.query'));
});

test('addresses, titles and cookies of other sites are left out', () => {
  const plain = manifest({ host_permissions: ['https://a.pl/*'], permissions: ['cookies'] });
  const mine = { id: 1, url: 'https://a.pl/', title: 'A' };
  const other = { id: 2, url: 'https://b.pl/', title: 'B', favIconUrl: 'x' };
  assert.deepEqual(trim(plain, 'tabs.query', [mine, other]), [mine, { id: 2 }]);
  assert.deepEqual(trim(plain, 'windows.getAll', [{ id: 7, tabs: [other] }]), [{ id: 7, tabs: [{ id: 2 }] }]);
  assert.deepEqual(trim({ ...plain, permissions: ['tabs'] }, 'tabs.query', [other]), [other]);
  const cookie = (domain: string) => ({ domain, name: 'x', secure: true });
  assert.deepEqual(trim(plain, 'cookies.getAll', [cookie('.a.pl'), cookie('b.pl')]), [cookie('.a.pl')]);
  assert.equal(trimEvent(plain, 'cookies.onChanged', [{ cookie: cookie('b.pl') }]), null);
  assert.equal(trimEvent(plain, 'tabs.onUpdated', [2, { title: 'B' }, other]), null);
  assert.deepEqual(trimEvent(plain, 'tabs.onUpdated', [2, { title: 'B', status: 'complete' }, other]), [2, { status: 'complete' }, { id: 2 }]);
  assert.deepEqual(trimEvent(plain, 'tabs.onUpdated', [1, { title: 'A' }, mine]), [1, { title: 'A' }, mine]);
  const page = { url: 'https://a.pl/', frameId: 0 };
  const made = { ...page, documentId: 'not-implemented' };
  assert.deepEqual(trim(plain, 'webNavigation.getFrame', made), page);
  assert.deepEqual(trim(plain, 'webNavigation.getAllFrames', [made]), [page]);
  assert.equal(trimEvent(manifest(), 'webNavigation.onCompleted', [{ url: 'https://b.pl/' }]), null);
});

test('access after a click covers only the clicked sites and the pages it was already allowed on', () => {
  const click = manifest({ permissions: ['activeTab', 'scripting'] });
  assert.deepEqual(hostsAfterClick(click, []), []);
  assert.deepEqual(hostsAfterClick(click, ['https://a.pl', 'http://127.0.0.1:8080']), ['https://a.pl/*', 'http://127.0.0.1:8080/*']);
  assert.deepEqual(hostsAfterClick({ ...click, content_scripts: [{ matches: ['<all_urls>', 'file:///*', 'ftp://a.pl/*', 7] }, { matches: ['*://b.pl/x'] }] }, []), ['*://*/*', '*://b.pl/x']);
  for (const permissions of [['activeTab'], ['scripting'], [], undefined]) assert.deepEqual(hostsAfterClick({ ...click, permissions, content_scripts: [{ matches: ['<all_urls>'] }] }, ['https://a.pl']), []);
});

test('a click shows the address of that tab, but not cookies', () => {
  const plain = manifest({ permissions: ['activeTab', 'cookies'] });
  const [mine, other] = [{ id: 1, url: 'https://a.pl/', title: 'A' }, { id: 2, url: 'https://b.pl/', title: 'B' }];
  assert.deepEqual(trim(plain, 'tabs.query', [mine, other], (tab) => tab === 1), [mine, { id: 2 }]);
  assert.deepEqual(trimEvent(plain, 'tabs.onUpdated', [1, { url: mine.url }, mine], (tab) => tab === 1), [1, { url: mine.url }, mine]);
  assert.deepEqual(trim(plain, 'cookies.getAll', [{ domain: 'a.pl', secure: true }], () => true), []);
});

test('a regional name of an extension is used when there is no general one', () => {
  const named = manifest({ name: '__MSG_name__', default_locale: 'en' });
  const files: Record<string, string> = { '_locales/en/messages.json': 'Reader', '_locales/pt_BR/messages.json': 'Leitor', '_locales/zh_CN/messages.json': '阅读器' };
  const read = (file: string) => files[file] && JSON.stringify({ name: { message: files[file] } });
  assert.deepEqual(['pt', 'zh', 'de'].map((language) => nameOf(named, language, read)), ['Leitor', '阅读器', 'Reader']);
});
