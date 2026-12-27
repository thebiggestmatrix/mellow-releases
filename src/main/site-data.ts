import { getDomain } from 'tldts';
import type { SiteCookies } from '../shared/commands.ts';

type Host = {
  openOrigins(): string[];
  visitedOrigins(): string[];
  kept(): string[];
  isForgetting(): boolean;
};

const stored = ['backgroundFetch', 'cookies', 'fileSystems', 'indexedDB', 'localStorage', 'serviceWorkers', 'webSQL'] as const;

export function ownerOf(host: string): string {
  const name = host.replace(/^\./, '');
  return getDomain(name, { allowPrivateDomains: true }) ?? name;
}

export function originsOf(hosts: string[], origins: string[], isDoomed: (site: string) => boolean): string[] {
  const all = [...hosts.flatMap((host) => ['https', 'http'].map((scheme) => `${scheme}://${host.replace(/^\./, '')}`)), ...origins];
  return [...new Set(all)].filter((origin) => {
    const { protocol, hostname } = URL.parse(origin) ?? {};
    return /^https?:$/.test(protocol ?? '') && isDoomed(ownerOf(hostname!));
  });
}

export class SiteData {
  readonly #session: Electron.Session;
  readonly #host: Host;
  #work = Promise.resolve();

  constructor(session: Electron.Session, host: Host) {
    this.#session = session;
    this.#host = host;
  }

  get settled(): Promise<void> {
    return this.#work;
  }

  async list(): Promise<SiteCookies[]> {
    const counts = new Map(this.#host.kept().map((site) => [site, 0]));
    for (const { domain } of await this.#session.cookies.get({})) {
      const site = ownerOf(domain ?? '');
      counts.set(site, (counts.get(site) ?? 0) + 1);
    }
    const kept = new Set(this.#host.kept());
    return [...counts].map(([site, count]) => ({ site, count, kept: kept.has(site) })).sort((a, b) => a.site.localeCompare(b.site));
  }

  forget(site: string | null): Promise<void> {
    return this.#clear(this.#host.visitedOrigins(), () => (each) => site === null || each === site);
  }

  forgetClosed(origins: string[] = this.#host.visitedOrigins()): Promise<void> {
    if (!this.#host.isForgetting()) return this.#work;
    return this.#clear(origins, () => {
      const spared = new Set([...this.#host.kept(), ...this.#host.openOrigins().map((origin) => ownerOf(URL.parse(origin)?.hostname ?? ''))]);
      return (site) => !spared.has(site);
    });
  }

  #clear(visited: string[], choose: () => (site: string) => boolean): Promise<void> {
    this.#work = this.#work.then(async () => {
      const cookies = await this.#session.cookies.get({});
      const origins = originsOf(cookies.map(({ domain }) => domain ?? ''), visited, choose());
      if (!origins.length) return;
      await this.#session.clearData({ origins, dataTypes: [...stored] });
      await this.#session.cookies.flushStore();
    }).catch((error) => console.error('Site data was not cleared', error));
    return this.#work;
  }
}
