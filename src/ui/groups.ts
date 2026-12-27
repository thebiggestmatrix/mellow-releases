import type { TabGroup, UiState } from '../shared/commands.ts';
import { type Messages, withName } from '../shared/i18n.ts';
import { drawIcons } from './icons.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const panel = find('#group-editor');
const form = panel.querySelector('form')!;
const name = find<HTMLInputElement>('#group-name');
const template = find<HTMLTemplateElement>('#group-template');
const at = ({ clientX, clientY }: MouseEvent) => ({ x: Math.max(0, Math.round(clientX)), y: Math.max(0, Math.round(clientY)) });

let edited = 0;

const chipOf = (id: number) => find(`#tabs > [data-group='${id}'] > button`);

export function createChip(id: number): HTMLElement {
  const chip = document.importNode(template.content, true).querySelector('li')!;
  drawIcons(chip);
  chip.dataset.group = String(id);
  chip.querySelector('button')!.addEventListener('click', () => mellow.send({ type: 'toggle-group', id }));
  chip.addEventListener('contextmenu', (event) => mellow.send({ type: 'group-menu', id, ...at(event) }));
  return chip;
}

export function updateChip(chip: HTMLElement, { name, color, collapsed }: TabGroup, isPinned: boolean, count: number, texts: Messages): void {
  const button = chip.querySelector('button')!;
  chip.dataset.color = color;
  chip.querySelector('.title')!.textContent = name;
  chip.querySelector<HTMLElement>('i')!.hidden = !isPinned;
  const shown = collapsed || !name ? ` ${count}` : '';
  chip.querySelector('.count')!.textContent = shown;
  button.ariaExpanded = String(!collapsed);
  button.ariaLabel = button.title = withName(texts.namedGroup, name || texts.unnamedGroup) + shown + (isPinned ? ` (${texts.pinnedNote})` : '');
}

export function editGroup(id: number, { tabs }: UiState): void {
  const group = tabs.find((tab) => tab.group?.id === id)?.group;
  if (!group) return;
  edited = id;
  name.value = group.name;
  form.querySelector<HTMLInputElement>(`[value=${group.color}]`)!.checked = true;
  panel.showPopover({ source: chipOf(id) });
  name.focus();
  name.select();
}

export function connectGroups(): void {
  find('#cancel-group').addEventListener('click', () => panel.hidePopover());
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.target as HTMLElement).matches('[name=color]')) form.requestSubmit();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    panel.hidePopover();
    mellow.send({ type: 'change-group', id: edited, name: name.value.trim(), color: new FormData(form).get('color') as TabGroup['color'] });
    document.querySelector<HTMLElement>(`#tabs > [data-group='${edited}'] > button`)?.focus();
  });
}
