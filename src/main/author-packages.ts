import type { AuthorPackage } from '../shared/officials.ts';
import { isNewer, isVersion } from './extension-rules.ts';

export type Offer = { version: string; url: string; hash: string };
type Release = { tag_name?: unknown; draft?: unknown; prerelease?: unknown; assets?: unknown };
type Asset = { name?: unknown; digest?: unknown; browser_download_url?: unknown };

const listed = <Each>(value: unknown): Each[] => (Array.isArray(value) ? value.filter((each) => typeof each === 'object' && each !== null) : []);
const text = (value: unknown) => (typeof value === 'string' ? value : '');

export const releasesOf = ({ repo }: AuthorPackage) => `https://api.github.com/repos/${repo}/releases?per_page=50`;

export function newestOffer(releases: unknown, { repo, file }: AuthorPackage): Offer | null {
  const offers = listed<Release>(releases).flatMap(({ tag_name, draft, prerelease, assets }) => {
    const version = text(tag_name).match(/(?:^|v)(\d+(?:\.\d+){1,3})$/)?.[1];
    if (!isVersion(version) || draft !== false || prerelease !== false) return [];
    return listed<Asset>(assets).filter(({ name }) => file.test(text(name))).flatMap(({ digest, browser_download_url }) => {
      const hash = text(digest).match(/^sha256:([0-9a-f]{64})$/)?.[1];
      const url = URL.parse(text(browser_download_url))?.href;
      return hash && url?.startsWith(`https://github.com/${repo}/releases/download/`) ? [{ version, url, hash }] : [];
    });
  });
  return offers.reduce<Offer | null>((best, offer) => (!best || isNewer(offer.version, best.version) ? offer : best), null);
}
