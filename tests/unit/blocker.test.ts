import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { Blocker } from '../../src/main/blocker.ts';
import { assertUsable, buildFilters, type FilterList } from '../../src/main/filter-lists.ts';

const module = new WebAssembly.Module(readFileSync('engine/blocker.wasm'));
const resources = readFileSync('filters/resources.json', 'utf8');
const shipped = JSON.parse(readFileSync('filters/lists.json', 'utf8')) as FilterList[];
const page = 'https://page.test/';
const from = (...rules: string[]) => {
  const blocker = new Blocker(module);
  blocker.parse([{ text: rules.join('\n'), trusted: true }]);
  blocker.useResources(resources);
  return blocker;
};
const blocks = (blocker: Blocker, url: string, type = 'script', source = page) => blocker.request({ url, type, source, method: 'GET' })?.block;

const brokenRule = String.raw`/^https:\/\/[0-9a-z]{6,12}\.(?:com|de|in)(?:\/[a-z]{2,10}){1,3}(?:\?id=\d+)?$/$script,xhr,3p,match-case,from=~edu|~gov,to=com|de|in,ipaddress=/^64\.120\.116\.15[34]$/`;

test('a rule that needs an unknown condition is dropped instead of blocking everything', () => {
  const blocker = from(brokenRule, '||advert.test^');
  for (const url of ['https://facebook.com/assets/app', 'https://youtube.com/jsbin/player', 'https://discord.com/assets/web']) assert.equal(blocks(blocker, url), false, url);
  assert.equal(blocks(blocker, 'https://advert.test/a.js'), true);
});

let engine: Blocker;
before(() => {
  engine = new Blocker(module);
  assert.equal(engine.load(buildFilters(module, shipped)), true);
  engine.useResources(resources);
});

for (const [name, source, requests] of [
  ['YouTube', 'https://www.youtube.com/', [['https://www.youtube.com/s/desktop/1a2b/jsbin/desktop_polymer.vflset/desktop_polymer.js', 'script'], ['https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', 'xhr'], ['https://i.ytimg.com/vi/abc/hq720.jpg', 'image'], ['https://rr1---sn-abc.googlevideo.com/videoplayback?expire=1', 'xhr']]],
  ['Facebook', 'https://www.facebook.com/', [['https://static.xx.fbcdn.net/rsrc.php/v4/yP/r/abc.js', 'script'], ['https://www.facebook.com/api/graphql/', 'xhr']]],
  ['Discord', 'https://discord.com/login', [['https://discord.com/assets/web.1a2b3c.js', 'script'], ['https://gateway.discord.gg/?v=9', 'webSocket']]],
  ['GitHub', 'https://github.com/', [['https://github.githubassets.com/assets/environment.js', 'script'], ['https://avatars.githubusercontent.com/u/1', 'image']]],
  ['Reddit', 'https://www.reddit.com/', [['https://www.redditstatic.com/shreddit/en-US/app.js', 'script'], ['https://preview.redd.it/a.png', 'image']]],
  ['Google', 'https://www.google.com/', [['https://www.gstatic.com/recaptcha/releases/abc/recaptcha__en.js', 'script'], ['https://accounts.google.com/gsi/client', 'script'], ['https://maps.googleapis.com/maps/api/js', 'script']]],
  ['Onet', 'https://www.onet.pl/', [['https://ocdn.eu/pulscms/MDA_/app.js', 'script'], ['https://ocdn.eu/pulscms-transforms/1/a.jpg', 'image']]],
  ['payments', 'https://shop.example/', [['https://js.stripe.com/v3/', 'script'], ['https://www.paypal.com/sdk/js?client-id=a', 'script'], ['https://cdn.jsdelivr.net/npm/vue@3', 'script']]],
] as [string, string, [string, string][]][]) {
  test(`the shipped filters leave ordinary requests alone: ${name}`, () => {
    for (const [url, type] of requests) assert.equal(blocks(engine, url, type, source), false, url);
  });
}

test('the shipped filters stop known trackers and ads', () => {
  for (const url of ['https://www.google-analytics.com/analytics.js', 'https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'https://connect.facebook.net/en_US/fbevents.js', 'https://static.hotjar.com/c/hotjar-1.js', 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js']) assert.equal(blocks(engine, url), true, url);
});

test('request types, exceptions, parties and importance are honoured', () => {
  const blocker = from('||kind.test^$image', '||foreign.test^$third-party', '||exception.test^', '@@||exception.test/ok', '||socket.test^$websocket', '||frame.test^$subdocument');
  assert.equal(blocks(blocker, 'https://kind.test/a', 'image'), true);
  assert.equal(blocks(blocker, 'https://kind.test/a', 'script'), false);
  assert.equal(blocks(blocker, 'https://foreign.test/a'), true);
  assert.equal(blocks(blocker, 'https://foreign.test/a', 'script', 'https://www.foreign.test'), false);
  assert.equal(blocks(blocker, 'https://exception.test/ok.js'), false);
  assert.equal(blocks(blocker, 'wss://socket.test/', 'webSocket'), true);
  assert.equal(blocks(blocker, 'https://frame.test/', 'subFrame'), true);
});

test('a stand-in comes back as data and parameters can be stripped', () => {
  const blocker = from('||ga.test^$script,redirect=google-analytics_analytics.js', '||clean.test^$removeparam=utm_source');
  const verdict = blocker.request({ url: 'https://ga.test/a.js', type: 'script', source: page, method: 'GET' })!;
  assert.match(verdict.redirect!, /^data:application\/javascript;base64,/);
  assert.equal(blocker.request({ url: 'https://clean.test/?utm_source=a&b=1', type: 'xhr', source: page, method: 'GET' })!.rewritten, 'https://clean.test/?b=1');
});

test('page rules carry selectors, scripts and only trusted lists may use trusted scripts', () => {
  const text = 'page.test##.banner\npage.test##+js(trusted-set-cookie, a, b)\npage.test##+js(set-constant, detected, true)\n##.advert-general';
  const read = (trusted: boolean) => {
    const blocker = new Blocker(module);
    blocker.parse([{ text, trusted }]);
    blocker.useResources(resources);
    return blocker.page(page)!;
  };
  assert.ok(read(true).hide.includes('.banner'));
  assert.match(read(true).script, /trustedSetCookie/);
  assert.doesNotMatch(read(false).script, /trustedSetCookie/);
  assert.match(read(false).script, /setConstant/);
  const blocker = from('##.advert-general', '###advert-id', 'page.test#@#.free');
  assert.deepEqual(blocker.names(['advert-general', 'content'], ['advert-id'], []).sort(), ['#advert-id', '.advert-general']);
});

test('damaged or foreign data is refused and the engine keeps working', () => {
  const blocker = from('||advert.test^');
  for (const junk of ['', 'x', 'damaged'.repeat(500)]) assert.equal(blocker.load(Buffer.from(junk)), false);
  const saved = blocker.parse([{ text: '||advert.test^', trusted: false }]);
  assert.equal(blocker.load(saved.subarray(0, saved.length / 2)), false);
  const twisted = Buffer.from(saved);
  twisted[twisted.length >> 1]! ^= 0xff;
  assert.equal(blocker.load(twisted), false);
  assert.equal(blocks(blocker, 'https://advert.test/a.js'), true);
  assert.equal(blocker.useResources('{'), false);
});

test('strange addresses never throw', () => {
  for (const url of ['', 'x', 'https://', 'https://[::1]/', 'data:text/html,a', 'blob:https://a.test/1', `https://a.test/${'a'.repeat(200_000)}`, 'https://münchen.test/é?\u{1f600}', 'https://a.test/\ud800', 'https://a.test/%00%ff', 'javascript:1']) {
    assert.doesNotThrow(() => engine.request({ url, type: 'script', source: url, method: 'GET' }), url.slice(0, 40));
    assert.doesNotThrow(() => engine.page(url));
    assert.doesNotThrow(() => engine.policy({ url, type: 'mainFrame', source: url, method: 'GET' }));
  }
});

test('filters that would break ordinary pages or stop nothing are refused', () => {
  const lists = (extra: string): FilterList[] => [...shipped, { text: extra, trusted: false }];
  assert.throws(() => buildFilters(module, lists('*$script,important')), /break/);
  assert.throws(() => buildFilters(module, lists('||fbcdn.net^$important')), /break/);
  assert.throws(() => buildFilters(module, [{ text: '||nothing.test^', trusted: false }]), /miss/);
  assert.doesNotThrow(() => assertUsable(engine));
});

test('the consent page of Google may finish, everyone else is still kept from the same log', () => {
  const real = new Blocker(module);
  real.load(buildFilters(module, shipped));
  const log = (source: string) => real.request({ url: 'https://play.google.com/log?format=json&hasfast=true&authuser=0', type: 'xhr', method: 'POST', source })?.block ?? false;
  for (const source of ['https://consent.google.com/', 'https://consent.youtube.com/']) assert.equal(log(source), false);
  for (const source of ['https://example.com/', 'https://www.google.com/', 'https://consent.google.com.evil.example/']) assert.equal(log(source), true);
});
