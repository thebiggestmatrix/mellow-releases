import { displayAddress } from '../shared/address.ts';
import type { Bookmark } from '../shared/commands.ts';
import type { Messages } from '../shared/i18n.ts';
import { nameOf } from './bookmark-editor.ts';
import { drawIcons } from './icons.ts';

const bar = document.querySelector<HTMLElement>('#bookmarks-bar')!;
const list = bar.querySelector('ul')!;
const panel = document.querySelector<HTMLElement>('#bar-folder')!;
const template = document.querySelector<HTMLTemplateElement>('#bar-template')!;

let shown: Bookmark[] | null = null;
let opened: HTMLElement | null = null;

export function openOnClick(button: HTMLElement, url: string): void {
  button.addEventListener('click', ({ ctrlKey, metaKey }) => mellow.send(ctrlKey || metaKey ? { type: 'open-beside', url } : { type: 'navigate', text: url }));
  button.addEventListener('auxclick', ({ button: pressed }) => {
    if (pressed === 1) mellow.send({ type: 'open-beside', url });
  });
}

function createItem(name: string, icon: 'folder' | 'page', favicon = ''): [HTMLLIElement, HTMLButtonElement] {
  const item = document.importNode(template.content, true).querySelector('li')!;
  const button = item.querySelector('button')!;
  const image = item.querySelector('img')!;
  const drawn = item.querySelector<HTMLElement>('[data-icon]')!;
  drawn.dataset.icon = icon;
  drawn.hidden = Boolean(favicon);
  image.hidden = !favicon;
  if (favicon) image.src = favicon;
  item.querySelector('.title')!.textContent = button.title = name;
  drawIcons(item);
  return [item, button];
}

function createPage({ url, title, favicon }: Bookmark): HTMLLIElement {
  const [item, button] = createItem(title || displayAddress(url), 'page', favicon);
  button.title += `\n${url}`;
  item.dataset.page = url;
  openOnClick(button, url);
  return item;
}

function createFolder(path: string[], pages: Bookmark[]): HTMLLIElement {
  const [item, button] = createItem(nameOf(path), 'folder');
  item.dataset.pages = JSON.stringify(path);
  button.setAttribute('popovertarget', panel.id);
  button.addEventListener('click', () => {
    if (panel.matches(':popover-open')) {
      if (opened === button) return;
      panel.hidePopover();
    }
    opened = button;
    panel.ariaLabel = nameOf(path);
    panel.querySelector('ul')!.replaceChildren(...pages.map(createPage));
  });
  return item;
}

export function renderBar(bookmarks: Bookmark[], isShown: boolean, texts: Messages): void {
  bar.hidden = !isShown;
  if (!isShown) return;
  bar.querySelector('p')!.hidden = bookmarks.length > 0;
  bar.querySelector('p')!.textContent = texts.bookmarksEmpty;
  if (bookmarks === shown) return;
  shown = bookmarks;
  if (panel.matches(':popover-open')) panel.hidePopover();
  const groups = Map.groupBy(bookmarks, ({ folder = [] }) => JSON.stringify(folder));
  const loose = groups.get('[]') ?? [];
  groups.delete('[]');
  list.replaceChildren(...[...groups].map(([folder, pages]) => createFolder(JSON.parse(folder), pages)), ...loose.map(createPage));
}

export function connectBookmarkMenus(): void {
  document.addEventListener('contextmenu', ({ target, clientX, clientY }) => {
    const item = (target as Element).closest<HTMLElement>('.bookmarks > li, .folder, [data-page], [data-pages]');
    if (!item) return;
    const { url = item.dataset.page, folder = item.dataset.pages } = item.dataset;
    const at = { x: Math.max(0, Math.round(clientX)), y: Math.max(0, Math.round(clientY)) };
    if (panel.matches(':popover-open')) panel.hidePopover();
    mellow.send(url === undefined ? { type: 'folder-menu', folder: JSON.parse(folder!), ...at } : { type: 'bookmark-menu', url, ...at });
  });
}

panel.addEventListener('click', (event) => (event.target as Element).closest('button') && panel.hidePopover());
panel.addEventListener('toggle', (event) => event.newState === 'open' && panel.querySelector('button')!.focus());
list.addEventListener('wheel', (event) => void (list.scrollLeft += event.deltaY + event.deltaX), { passive: true });
