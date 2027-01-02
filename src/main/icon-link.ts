const entities: Record<string, string> = { '&amp;': '&', '&#38;': '&', '&quot;': '"' };

const read = (tag: string, name: string) => {
  const found = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'));
  return (found?.[1] ?? found?.[2] ?? found?.[3] ?? '').replace(/&(?:amp|#38|quot);/g, (entity) => entities[entity]!).trim();
};

export function iconIn(html: string, page: string): string {
  const links = (html.match(/<link\s[^<>]{1,4000}>/gi) ?? []).map((tag) => ({ rel: read(tag, 'rel').toLowerCase().split(/\s+/), href: read(tag, 'href') }));
  const link = ['icon', 'apple-touch-icon'].map((rel) => links.find((each) => each.href && each.rel.includes(rel))).find(Boolean);
  return link ? (URL.parse(link.href, page)?.href ?? '') : '';
}
