import { createHash } from 'node:crypto';
import { getDomain } from 'tldts';

export type HostList = { text: string; checkedByPeople: boolean };

const fewestHosts = 100_000;
const longestList = 64 * 2 ** 20;
const hostName = /^(?=.{4,253}$)[a-z0-9_-]+(\.[a-z0-9_-]+)*\.[a-z][a-z0-9-]+$/;
export const sources = [
  { url: 'https://hole.cert.pl/domains/v2/domains.txt', checkedByPeople: true },
  { url: 'https://raw.githubusercontent.com/phishdestroy/destroylist/main/list.txt', checkedByPeople: false },
];
export const releaseSources = [...sources, { url: 'https://phish.co.za/latest/phishing-domains-ACTIVE.txt', checkedByPeople: false }];

export function fingerprint(host: string): bigint {
  return createHash('sha256').update(host).digest().readBigUInt64LE();
}

export function pack(hosts: Iterable<string>): BigUint64Array {
  return BigUint64Array.from(new Set(Array.from(hosts, fingerprint))).sort();
}

export function read(saved: Uint8Array): BigUint64Array {
  return new BigUint64Array(new Uint8Array(saved.subarray(0, saved.length - (saved.length % 8))).buffer);
}

export function includes(sorted: BigUint64Array, wanted: bigint): boolean {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (sorted[middle]! < wanted) low = middle + 1;
    else high = middle;
  }
  return sorted[low] === wanted;
}

export function isListed(sorted: BigUint64Array, host: string): boolean {
  const name = host.replace(/\.$/, '');
  const owner = getDomain(name, { allowPrivateDomains: true });
  return [name, name.replace(/^www\./, ''), owner].some((each) => each && includes(sorted, fingerprint(each)));
}

export async function downloadHosts(fetch: (url: string) => Promise<Response>, from = sources): Promise<HostList[]> {
  return Promise.all(
    from.map(async ({ url, checkedByPeople }) => {
      const response = await fetch(url);
      const text = await response.text();
      if (!response.ok || text.length > longestList || text.trimStart().startsWith('<')) throw new Error(`Unusable host list: ${url}`);
      return { text, checkedByPeople };
    }),
  );
}

export function buildDangers(lists: HostList[], popular: BigUint64Array, shipped: BigUint64Array = new BigUint64Array()): BigUint64Array {
  const hosts = new Set<string>();
  for (const { text, checkedByPeople } of lists) {
    for (const line of text.split('\n')) {
      const host = line.trim().toLowerCase();
      if (hostName.test(host) && (checkedByPeople || !includes(popular, fingerprint(host.replace(/^www\./, ''))))) hosts.add(host);
    }
  }
  if (hosts.size < fewestHosts) throw new Error(`Only ${hosts.size} dangerous hosts`);
  return BigUint64Array.from(new Set([...shipped, ...pack(hosts)])).sort();
}
