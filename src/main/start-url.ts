export function urlFromArguments(argv: readonly string[]): string | null {
  for (const argument of argv.toReversed()) {
    const url = URL.parse(argument);
    if (url?.protocol === 'https:' || url?.protocol === 'http:') return url.href;
  }
  return null;
}
