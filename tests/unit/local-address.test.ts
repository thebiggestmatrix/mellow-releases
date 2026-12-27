import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLocal } from '../../src/main/local-address.ts';

const network = (addresses: string[], proxy = 'DIRECT') => ({
  resolveProxy: async () => proxy,
  resolveHost: async () => ({ endpoints: addresses.map((address) => ({ address, family: address.includes(':') ? 'ipv6' : 'ipv4' })) }) as Electron.ResolvedHost,
});
const nothing = { resolveProxy: async () => assert.fail('asked'), resolveHost: async () => assert.fail('asked') };

for (const host of ['127.0.0.1', '127.1', '2130706433', '0x7f.1', '0.0.0.0', '10.0.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '[::1]', '[::]', '[fd00::1]', '[fe80::1]', '[::ffff:192.168.1.1]', '[::ffff:7f00:1]']) {
  test(`${host} is local without asking anybody`, async () => assert.equal(await isLocal(nothing, `http://${host}/`), true));
}

for (const host of ['8.8.8.8', '172.15.0.1', '172.32.0.1', '192.169.0.1', '100.128.0.1', '11.0.0.1', '[2606:4700::1]', '[::ffff:8.8.8.8]']) {
  test(`${host} is public`, async () => assert.equal(await isLocal(nothing, `http://${host}/`), false));
}

test('a name is as local as any of its addresses', async () => {
  assert.equal(await isLocal(network(['93.184.216.34']), 'https://example.com/'), false);
  assert.equal(await isLocal(network(['93.184.216.34', '192.168.1.1']), 'https://example.com/'), true);
  assert.equal(await isLocal(network(['::1']), 'https://example.com/'), true);
});

test('a name behind a proxy is not looked up outside of it', async () => {
  assert.equal(await isLocal({ ...nothing, resolveProxy: async () => 'PROXY proxy:8080; DIRECT' }, 'https://example.com/'), false);
});
