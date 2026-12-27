import type { SavedPage } from '../shared/commands.ts';

export type FiledPage = SavedPage & { folder: string[] };
type Branch = { pages: SavedPage[]; folders: Map<string, Branch> };

const tokens = /<h3\b([^<>]*)>([^<]*)|<a\b([^<>]*)>([^<]*)|<(\/?)dl\b/gi;
const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const decode = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (whole, decimal?: string, hex?: string, name?: string) => {
    if (name) return entities[name.toLowerCase()]!;
    const code = decimal ? Number(decimal) : parseInt(hex!, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
const encode = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function parseBookmarks(file: string): FiledPage[] {
  const found: FiledPage[] = [];
  const open: string[] = [];
  let next = '';
  for (const [, folderDetails, folderName, pageDetails, pageName, closing] of file.matchAll(tokens)) {
    if (folderDetails !== undefined) next = /personal_toolbar_folder="true"/i.test(folderDetails) ? '' : decode(folderName!).trim();
    else if (pageDetails !== undefined) {
      const url = pageDetails.match(/\bhref="([^"]*)"/i)?.[1];
      if (url) found.push({ url: decode(url), title: decode(pageName!).trim(), folder: open.filter(Boolean) });
    } else if (closing) open.pop();
    else {
      open.push(next);
      next = '';
    }
  }
  return found;
}

function writeBranch({ pages, folders }: Branch): string {
  const links = pages.map(({ url, title }) => `<DT><A HREF="${encode(url)}">${encode(title)}</A>\n`);
  const nested = [...folders].map(([name, branch]) => `<DT><H3>${encode(name)}</H3>\n${writeBranch(branch)}`);
  return `<DL><p>\n${[...links, ...nested].join('')}</DL><p>\n`;
}

export function writeBookmarks(bookmarks: (SavedPage & { folder?: string[] })[]): string {
  const root: Branch = { pages: [], folders: new Map() };
  for (const { url, title, folder = [] } of bookmarks) {
    let branch = root;
    for (const name of folder) {
      if (!branch.folders.has(name)) branch.folders.set(name, { pages: [], folders: new Map() });
      branch = branch.folders.get(name)!;
    }
    branch.pages.push({ url, title });
  }
  return `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n${writeBranch(root)}`;
}
