import { parse } from 'tldts';
import type { Warning } from '../shared/commands.ts';

type Request = { url: string; method: string; resourceType: string };

const blocked = -20;
const unrelated = new Set([blocked, -21, -105, -106, -137]);

const isPublic = (host: string) => {
  const { domain, isIcann } = parse(host);
  return Boolean(domain && isIcann);
};
const isCertificateError = (error: number) => error <= -200 && error > -300;

export class Guard {
  readonly #isDangerous: (host: string) => boolean;
  readonly #acceptedDangers = new Set<string>();
  readonly #acceptedInsecure = new Set<string>();
  readonly #maybeInsecure = new Set<string>();
  readonly #offeredCertificates = new Map<string, string>();
  readonly #acceptedCertificates = new Map<string, string>();

  constructor(isDangerous: (host: string) => boolean) {
    this.#isDangerous = isDangerous;
  }

  check({ url, method, resourceType }: Request): Electron.CallbackResponse | null {
    const address = URL.parse(url);
    if (!address || !/^https?:$/.test(address.protocol)) return null;
    if (this.#isRefused(address)) return { cancel: true };
    if (resourceType !== 'mainFrame' || method !== 'GET' || address.protocol !== 'http:') return null;
    if (!isPublic(address.hostname) || this.#acceptedInsecure.has(address.hostname)) return null;
    this.#maybeInsecure.add(address.hostname);
    return { redirectURL: url.replace(/^http:/i, 'https:') };
  }

  refuses(url: string): boolean {
    const address = URL.parse(url);
    return address !== null && this.#isRefused(address);
  }

  typed(url: string): void {
    const { protocol, hostname } = URL.parse(url) ?? {};
    if (protocol === 'https:') this.#maybeInsecure.add(hostname!);
  }

  trusts(url: string, { fingerprint }: Electron.Certificate): boolean {
    const address = URL.parse(url);
    if (!address || isPublic(address.hostname)) return false;
    this.#offeredCertificates.set(address.host, fingerprint);
    return this.#acceptedCertificates.get(address.host) === fingerprint;
  }

  warning(url: string, error: number | null): Warning | null {
    const address = URL.parse(url);
    if (!address || error === null) return null;
    if (error === blocked && this.#isRefused(address)) return 'dangerous';
    if (address.protocol !== 'https:') return null;
    if (isCertificateError(error) && this.#offeredCertificates.has(address.host)) return 'untrusted';
    return error < 0 && !unrelated.has(error) && isPublic(address.hostname) && this.#maybeInsecure.has(address.hostname) ? 'insecure' : null;
  }

  accept(url: string, error: number | null): string | null {
    const warning = this.warning(url, error);
    if (!warning) return null;
    const { host, hostname } = new URL(url);
    if (warning === 'dangerous') this.#acceptedDangers.add(hostname);
    if (warning === 'untrusted') this.#acceptedCertificates.set(host, this.#offeredCertificates.get(host)!);
    if (warning !== 'insecure') return url;
    this.#acceptedInsecure.add(hostname);
    return url.replace(/^https:/i, 'http:');
  }

  #isRefused({ hostname }: URL): boolean {
    return !this.#acceptedDangers.has(hostname) && this.#isDangerous(hostname);
  }
}
