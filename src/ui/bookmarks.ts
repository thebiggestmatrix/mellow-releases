import type { Bookmark, Command } from '../shared/commands.ts';
import { displayAddress } from '../shared/address.ts';
import { type Messages, withName } from '../shared/i18n.ts';
import { openOnClick } from './bookmarks-bar.ts';
import { followEdited, nameOf, openEditor, pathOf, placeBefore } from './bookmark-editor.ts';
import { drawIcons } from './icons.ts';

const start = document.querySelector<HTMLElement>('#start')!;
const list = document.querySelector<HTMLUListElement>('#bookmarks')!;
const folders = document.querySelector<HTMLElement>('#bookmark-folders')!;
const template = document.querySelector<HTMLTemplateElement>('#bookmark-template')!;
const folderTemplate = document.querySelector<HTMLTemplateElement>('#folder-template')!;

let shown: unknown[] = [];
let dragged: HTMLElement | null = null;

function createItem({ url, title, favicon }: Bookmark, texts: Messages): HTMLLIElement {
  const item = document.importNode(template.content, true).querySelector('li')!;
  const name = title || displayAddress(url);
  const button = item.querySelector<HTMLButtonElement>('.tab')!;
  const edit = item.querySelector<HTMLButtonElement>('.edit')!;
  const remove = item.querySelector<HTMLButtonElement>('.close')!;
  const icon = item.querySelector('img')!;
  drawIcons(item);
  item.dataset.url = url;
  icon.hidden = !favicon;
  if (favicon) icon.src = favicon;
  item.querySelector<HTMLElement>('.page-icon')!.hidden = Boolean(favicon);
  item.querySelector('.title')!.textContent = name;
  button.title = `${name}\n${url}`;
  openOnClick(button, url);
  edit.ariaLabel = edit.title = withName(texts.changeNamedBookmark, name);
  edit.addEventListener('click', () => openEditor(item, title));
  remove.ariaLabel = remove.title = withName(texts.removeNamedBookmark, name);
  remove.addEventListener('click', () => mellow.send({ type: 'remove-bookmark', url }));
  return item;
}

function createFolder(key: string, pages: Bookmark[], isOpen: boolean, texts: Messages): HTMLElement {
  const folder = document.importNode(folderTemplate.content, true).querySelector<HTMLElement>('.folder')!;
  const edit = folder.querySelector<HTMLButtonElement>('.edit')!;
  const pagesList = folder.querySelector('ul')!;
  drawIcons(folder);
  folder.dataset.folder = key;
  const name = nameOf(pathOf(folder));
  folder.querySelector('details')!.open = isOpen;
  folder.querySelector('summary')!.textContent = pagesList.ariaLabel = name;
  pagesList.append(...pages.map((page) => createItem(page, texts)));
  edit.ariaLabel = edit.title = withName(texts.changeNamedFolder, name);
  edit.addEventListener('click', () => openEditor(folder, ''));
  const remove = folder.querySelector<HTMLButtonElement>(':scope > .close')!;
  remove.ariaLabel = remove.title = withName(texts.removeNamedFolder, name);
  remove.addEventListener('click', () => mellow.send({ type: 'remove-folder', folder: pathOf(folder) }));
  return folder;
}

export function renderBookmarks(bookmarks: Bookmark[], texts: Messages): void {
  if (shown[0] === bookmarks && shown[1] === texts) return;
  shown = [bookmarks, texts];
  const items = () => [...document.querySelectorAll<HTMLElement>('.bookmarks > li, .folder')].filter((item) => item.checkVisibility());
  const { activeElement } = document;
  const row = activeElement?.closest<HTMLElement>('.bookmarks > li, .folder');
  const focused = row ? items().indexOf(row) : -1;
  const open = new Set([...folders.querySelectorAll<HTMLElement>('.folder:has([open])')].map(({ dataset }) => dataset.folder));
  const groups = Map.groupBy(bookmarks, ({ folder = [] }) => JSON.stringify(folder));
  list.replaceChildren(...(groups.get('[]') ?? []).map((bookmark) => createItem(bookmark, texts)));
  groups.delete('[]');
  folders.replaceChildren(...[...groups].map(([folder, pages]) => createFolder(folder, pages, open.has(folder), texts)));
  followEdited();
  if (focused < 0) return;
  const next = items().find(({ dataset }) => dataset.url !== undefined && dataset.url === row!.dataset.url) ?? items()[Math.min(focused, items().length - 1)];
  const control = activeElement!.classList.contains('close') ? next?.querySelector<HTMLElement>(':scope > .close') : null;
  (control ?? next?.querySelector<HTMLElement>(':scope > .edit') ?? document.querySelector<HTMLElement>('#address')!).focus();
}

function dropAt({ target, clientX, clientY }: DragEvent): { over: HTMLElement; side: string; command: Command } | null {
  if (!dragged) return null;
  const isPage = dragged.dataset.url !== undefined;
  const folder = (target as Element).closest<HTMLElement>('.folder');
  const over = isPage ? (target as Element).closest<HTMLElement>('.bookmarks > li') : folder;
  if (over === dragged) return null;
  if (over) {
    const box = over.getBoundingClientRect();
    const isAfter = isPage ? clientX > box.left + box.width / 2 : clientY > box.top + box.height / 2;
    const next = isAfter ? over.nextElementSibling : over;
    return { over, side: isAfter ? 'after' : 'before', command: placeBefore(dragged, next === dragged ? dragged.nextElementSibling : next, pathOf(over)) };
  }
  return isPage ? { over: folder ?? list, side: 'inside', command: placeBefore(dragged, null, pathOf(folder)) } : null;
}

function markDrop(over?: HTMLElement, side = ''): void {
  for (const marked of start.querySelectorAll<HTMLElement>('[data-drop]')) if (marked !== over) delete marked.dataset.drop;
  if (over) over.dataset.drop = side;
}

function endDrag(): void {
  dragged = null;
  markDrop();
}

start.addEventListener('dragstart', (event) => {
  dragged = (event.target as Element).closest<HTMLElement>('[draggable]');
  event.dataTransfer!.effectAllowed = 'move';
});
start.addEventListener('dragover', (event) => {
  const drop = dropAt(event);
  markDrop(drop?.over, drop?.side);
  if (drop) event.preventDefault();
});
start.addEventListener('drop', (event) => {
  const drop = dropAt(event);
  if (!drop) return;
  event.preventDefault();
  mellow.send(drop.command);
  endDrag();
});
start.addEventListener('dragend', endDrag);
