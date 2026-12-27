import { BlockList, isIP } from 'node:net';

type Network = Pick<Electron.Session, 'resolveHost' | 'resolveProxy'>;

const local = new BlockList();
for (const [start, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]] as const) local.addSubnet(start, prefix, 'ipv4');
for (const [start, prefix] of [['::', 127], ['fc00::', 7], ['fe80::', 10]] as const) local.addSubnet(start, prefix, 'ipv6');

const isLocalAddress = (address: string) => local.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');

export async function isLocal(network: Network, url: string): Promise<boolean> {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return isLocalAddress(host);
  if (!(await network.resolveProxy(url)).startsWith('DIRECT')) return false;
  const { endpoints } = await network.resolveHost(host);
  return endpoints.some(({ address }) => isLocalAddress(address));
}
