import type { TabState, UiState } from '../shared/commands.ts';
import { type Messages, withName } from '../shared/i18n.ts';
import { drawIcons } from './icons.ts';
import { showIcon } from './switcher.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const panel = find('#playing');
const list = panel.querySelector('ul')!;
const button = find('#playing-button');
const template = find<HTMLTemplateElement>('#playing-template');

let isElsewhere = false;

const showButton = () => { button.hidden = !isElsewhere && !panel.matches(':popover-open'); };

function createItem(id: number): HTMLLIElement {
  const item = document.importNode(template.content, true).querySelector('li')!;
  drawIcons(item);
  item.dataset.id = String(id);
  item.querySelector('.open')!.addEventListener('click', () => {
    panel.hidePopover();
    mellow.send({ type: 'select-tab', id });
  });
  item.querySelector('[data-action=hold]')!.addEventListener('click', () => mellow.send({ type: 'hold-tab', id }));
  item.querySelector('[data-action=mute]')!.addEventListener('click', () => mellow.send({ type: 'mute-tab', id }));
  return item;
}

function updateItem(item: HTMLElement, tab: TabState & { space?: string }, texts: Messages): void {
  const name = tab.title || texts.newTab;
  const [hold, mute] = item.querySelectorAll<HTMLButtonElement>('[data-action]') as unknown as [HTMLButtonElement, HTMLButtonElement];
  showIcon(item, tab.favicon);
  item.querySelector('.title')!.textContent = name;
  item.querySelector('.place')!.textContent = [tab.space, tab.place].filter(Boolean).join(', ');
  item.querySelector<HTMLElement>('.open')!.title = name;
  hold.classList.toggle('on', tab.playing === 'held');
  hold.ariaLabel = hold.title = withName(tab.playing === 'held' ? texts.resumeNamed : texts.holdNamed, name);
  mute.classList.toggle('on', tab.sound === 'muted');
  mute.ariaLabel = mute.title = withName(tab.sound === 'muted' ? texts.unmuteNamed : texts.muteNamed, name);
}

export function renderPlaying({ tabs, elsewhere, spaces, space, currentId }: UiState, texts: Messages): void {
  const here = spaces.length > 1 ? spaces.find(({ id }) => id === space)?.name : undefined;
  const playing = [...tabs.map((tab) => ({ ...tab, ...(here && { space: here }) })), ...elsewhere].filter((tab) => tab.playing);
  const items = new Map(([...list.children] as HTMLElement[]).map((item) => [Number(item.dataset.id), item]));
  playing.forEach((tab, place) => {
    const item = items.get(tab.id) ?? createItem(tab.id);
    items.delete(tab.id);
    if (list.children[place] !== item) list.insertBefore(item, list.children[place] ?? null);
    updateItem(item, tab, texts);
  });
  for (const item of items.values()) item.remove();
  const empty = panel.querySelector('p')!;
  const note = playing.length ? '' : texts.nothingPlays;
  if (empty.textContent !== note) empty.textContent = note;
  isElsewhere = playing.some(({ id }) => id !== currentId);
  showButton();
}

panel.addEventListener('toggle', showButton);
