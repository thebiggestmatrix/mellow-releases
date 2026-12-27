import type { TabState, UiState } from '../shared/commands.ts';
import type { Messages } from '../shared/i18n.ts';
import { drawIcons } from './icons.ts';
import { plain } from './settings.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const panel = find('#switcher');
const search = find<HTMLInputElement>('#switcher-search');
const list = find('#switcher-tabs');
const template = find<HTMLTemplateElement>('#switcher-template');

let tabs: (TabState & { space?: string })[] = [];
let texts: Messages;
let chosen = 0;

function mark(): void {
  [...list.children].forEach((option, index) => { option.ariaSelected = String(index === chosen); });
  const option = list.children[chosen];
  search.setAttribute('aria-activedescendant', option?.id ?? '');
  option?.scrollIntoView({ block: 'nearest' });
}

function draw(): void {
  const words = plain(search.value).split(/\s+/).filter(Boolean);
  const found = tabs.filter(({ title, place, group, space }) => {
    const text = plain(`${title || texts.newTab} ${place} ${group?.name ?? ''} ${space ?? ''}`);
    return words.every((word) => text.includes(word));
  });
  list.replaceChildren(...found.map(({ id, title, favicon, place, space }) => {
    const option = document.importNode(template.content, true).querySelector('li')!;
    drawIcons(option);
    option.id = `switch-${id}`;
    option.dataset.id = String(id);
    option.querySelector('.title')!.textContent = title || texts.newTab;
    option.querySelector('.place')!.textContent = [space, place].filter(Boolean).join(', ');
    showIcon(option, favicon);
    return option;
  }));
  find('#switcher-empty').hidden = found.length > 0;
  chosen = 0;
  mark();
}

function choose(id: string | undefined): void {
  if (!id) return;
  panel.hidePopover();
  mellow.send({ type: 'select-tab', id: Number(id) });
}

export function showIcon(item: HTMLElement, icon: string): void {
  const image = item.querySelector('img')!;
  image.hidden = !icon;
  if (icon) image.src = icon;
  item.querySelector<HTMLElement>('.page-icon')!.hidden = icon !== '';
}

export function openSwitcher(state: UiState, language: Messages): void {
  if (panel.matches(':popover-open')) return search.select();
  texts = language;
  const { currentId } = state;
  const nameOf = state.spaces.length > 1 ? state.spaces.find(({ id }) => id === state.space)?.name : undefined;
  tabs = [...state.tabs.map((tab) => ({ ...tab, ...(nameOf && { space: nameOf }) })), ...state.elsewhere].toSorted((one, other) => Number(one.id === currentId) - Number(other.id === currentId) || other.used - one.used);
  search.value = '';
  draw();
  find('#menu').hidePopover();
  panel.showPopover({ source: find('#menu-button') });
  list.scrollTop = 0;
  search.focus();
}

export function connectSwitcher(): void {
  search.addEventListener('input', draw);
  search.addEventListener('keydown', (event) => {
    const { length } = list.children;
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (by && length) chosen = (chosen + by + length) % length;
    else if (event.key === 'Enter') choose((list.children[chosen] as HTMLElement | undefined)?.dataset.id);
    else return;
    event.preventDefault();
    if (by) mark();
  });
  list.addEventListener('mousedown', (event) => event.preventDefault());
  list.addEventListener('click', (event) => choose((event.target as Element).closest('li')?.dataset.id));
}
