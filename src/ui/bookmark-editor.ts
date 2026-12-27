import type { Bookmark, Command } from '../shared/commands.ts';
import type { Messages } from '../shared/i18n.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const panel = find('#bookmark-editor');
const form = panel.querySelector('form')!;
const name = find<HTMLInputElement>('#bookmark-name');
const folder = find<HTMLInputElement>('#bookmark-folder');
const earlier = find<HTMLButtonElement>('#place-earlier');
const later = find<HTMLButtonElement>('#place-later');
const separator = ' / ';

let edited = '';

export const pathOf = (element: Element | null): string[] => JSON.parse(element?.closest<HTMLElement>('.folder')?.dataset.folder ?? '[]');
export const nameOf = (path: string[]) => path.join(separator);
const keyOf = ({ dataset }: HTMLElement) => dataset.url ?? dataset.folder!;
const items = () => [...document.querySelectorAll<HTMLElement>('.bookmarks > li, .folder')];
const current = () => items().find((item) => keyOf(item) === edited);

export function placeBefore(item: HTMLElement, next: Element | null, folder: string[]): Command {
  const { url } = item.dataset;
  if (url === undefined) return { type: 'place-folder', folder: pathOf(item), before: pathOf(next) };
  return { type: 'place-bookmark', url, folder, before: (next as HTMLElement | null)?.dataset.url ?? '' };
}

export function followEdited(): void {
  const item = current();
  for (const other of items()) other.classList.toggle('edited', other === item);
  if (!item) return void (panel.matches(':popover-open') && panel.hidePopover());
  earlier.ariaDisabled = String(!item.previousElementSibling);
  later.ariaDisabled = String(!item.nextElementSibling);
}

export const isEditorOpen = () => panel.matches(':popover-open');

export function editBookmark(key: string, bookmarks: Bookmark[]): void {
  const item = items().find((other) => keyOf(other) === key);
  if (item) openEditor(item, bookmarks.find(({ url }) => url === key)?.title ?? '');
}

export function openEditor(item: HTMLElement, title: string): void {
  edited = keyOf(item);
  const isFolder = item.dataset.url === undefined;
  panel.classList.toggle('for-folder', isFolder);
  panel.classList.toggle('middle', !item.checkVisibility());
  name.value = title;
  folder.value = nameOf(pathOf(item));
  folder.setCustomValidity('');
  find('#folder-names').replaceChildren(...(isFolder ? [] : [...document.querySelectorAll('.folder')].map((other) => new Option('', nameOf(pathOf(other))))));
  followEdited();
  panel.showPopover();
  const first = isFolder ? folder : name;
  first.focus();
  first.select();
}

export function connectEditor(texts: () => Messages): void {
  const save = (command: Command) => {
    panel.hidePopover();
    mellow.send(command);
  };
  const place = (button: HTMLButtonElement, neighbour: (item: HTMLElement) => Element | null) =>
    button.addEventListener('click', () => {
      const item = current();
      if (item && button.ariaDisabled !== 'true') mellow.send(placeBefore(item, neighbour(item), pathOf(item)));
    });
  place(earlier, (item) => item.previousElementSibling);
  place(later, (item) => item.nextElementSibling!.nextElementSibling);
  find('#cancel-bookmark').addEventListener('click', () => panel.hidePopover());
  find('#dissolve-folder').addEventListener('click', () => save({ type: 'rename-folder', folder: pathOf(current()!), to: [] }));
  panel.addEventListener('toggle', (event) => {
    const { activeElement, body } = document;
    if (event.newState === 'closed' && (activeElement === body || panel.contains(activeElement))) current()?.querySelector<HTMLElement>(':scope > .edit')!.focus();
  });
  folder.addEventListener('input', () => folder.setCustomValidity(''));
  form.noValidate = true;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const item = current();
    if (!item) return;
    const path = folder.value.split(separator).map((part) => part.trim()).filter(Boolean);
    const { url } = item.dataset;
    if (url !== undefined) return save({ type: 'change-bookmark', url, title: name.value, folder: path });
    if (path.length) return save({ type: 'rename-folder', folder: pathOf(item), to: path });
    folder.setCustomValidity(texts().folderNameMissing);
    folder.reportValidity();
  });
}
