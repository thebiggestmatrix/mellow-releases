import type { DownloadCommand, DownloadState, UiState } from '../shared/commands.ts';
import { type MessageKey, type Messages, withName } from '../shared/i18n.ts';
import { formatSize } from '../shared/size.ts';
import { drawIcons } from './icons.ts';

const button = document.querySelector<HTMLButtonElement>('#downloads-button')!;
const panel = document.querySelector<HTMLElement>('#downloads')!;
const list = panel.querySelector('ul')!;
const template = document.querySelector<HTMLTemplateElement>('#download-template')!;
const announcement = document.querySelector<HTMLElement>('#announcement')!;
const announced = new Set<number>();
const trashed = new Map<number, string>();

export function openDownloads(): void {
  if (panel.matches(':popover-open')) return;
  document.querySelector<HTMLElement>('#menu')!.hidePopover();
  panel.showPopover({ source: button.hidden ? document.querySelector<HTMLElement>('#menu-button')! : button });
  panel.querySelector('button')!.focus();
}

function createItem(id: number): HTMLLIElement {
  const item = document.importNode(template.content, true).querySelector('li')!;
  item.dataset.id = String(id);
  drawIcons(item);
  for (const action of item.querySelectorAll<HTMLButtonElement>('button')) {
    action.addEventListener('click', () => {
      if (action.dataset.action === 'trash') trashed.set(id, item.querySelector('.title')!.textContent);
      mellow.send({ type: `${action.dataset.action}-download`, id } as DownloadCommand);
    });
  }
  return item;
}

function updateItem(item: HTMLElement, { name, received, total, status, speed }: DownloadState, language: UiState['language'], texts: Messages): void {
  const size = (bytes: number) => formatSize(bytes, language);
  const progress = item.querySelector('progress')!;
  const details: Record<DownloadState['status'], string> = {
    active: `${total ? `${size(received)} / ${size(total)}` : size(received)}${speed ? `, ${size(speed)}/s` : ''}`,
    done: size(received),
    failed: texts.downloadFailed,
    missing: texts.downloadMissing,
  };
  item.dataset.status = status;
  item.querySelector('.title')!.textContent = name;
  item.querySelector<HTMLElement>('.title')!.title = name;
  item.querySelector('.detail')!.textContent = details[status];
  progress.ariaLabel = name;
  progress.max = total || 1;
  if (total) progress.value = received;
  else progress.removeAttribute('value');
  for (const action of item.querySelectorAll<HTMLButtonElement>('button')) {
    action.ariaLabel = withName(texts[`${action.dataset.action}Download` as MessageKey], name);
    action.title = action.ariaLabel;
  }
}

export function renderDownloads({ downloads, language, buttons }: UiState, texts: Messages): void {
  const items = new Map([...list.children].map((item) => [Number((item as HTMLElement).dataset.id), item as HTMLElement]));
  downloads.forEach((download, index) => {
    const item = items.get(download.id) ?? createItem(download.id);
    items.delete(download.id);
    updateItem(item, download, language, texts);
    if (list.children[index] !== item) list.insertBefore(item, list.children[index] ?? null);
  });
  const hadFocus = [...items.values()].some((item) => item.contains(document.activeElement));
  for (const [id, item] of items) {
    item.remove();
    if (trashed.has(id)) announcement.textContent = withName(texts.trashed, trashed.get(id)!);
  }
  if (hadFocus) [...panel.querySelectorAll('button')].find((each) => each.checkVisibility())?.focus();

  panel.querySelector('p')!.hidden = downloads.length > 0;
  if (items.size && !downloads.length && panel.matches(':popover-open')) panel.hidePopover();
  button.hidden = !downloads.length && !buttons.includes('downloads');
  button.classList.toggle('done', downloads[0]?.status === 'done' && !downloads.some(({ status }) => status === 'active'));

  const finished = downloads.find(({ id, status }) => status === 'done' && !announced.has(id));
  if (!finished) return;
  announced.add(finished.id);
  announcement.textContent = withName(texts.downloadDone, finished.name);
}
