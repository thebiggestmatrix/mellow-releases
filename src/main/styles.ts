import { isHost, longestStyle } from '../shared/commands.ts';

export { longestStyle };

export type Outfit = { hidden: string[]; style: string };

const mostStyled = 500;

export function styleAt(styles: ReadonlyMap<string, string>, url: string): string {
  const { protocol = '', hostname = '' } = URL.parse(url) ?? {};
  return /^https?:$/.test(protocol) ? (styles.get(hostname) ?? '') : '';
}

export function setStyle(styles: Map<string, string>, host: string, text: string): boolean {
  if (!isHost(host) || text.length > longestStyle) return false;
  if (!text.trim()) return styles.delete(host) || true;
  if (!styles.has(host) && styles.size >= mostStyled) return false;
  styles.set(host, text);
  return true;
}

export function readStyles(value: unknown): [string, string][] {
  const styles = new Map<string, string>();
  for (const pair of Array.isArray(value) ? value : []) if (Array.isArray(pair) && typeof pair[1] === 'string') setStyle(styles, pair[0], pair[1]);
  return [...styles];
}
