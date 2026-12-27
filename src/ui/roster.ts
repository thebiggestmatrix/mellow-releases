import type { Profile } from '../shared/commands.ts';
import { type Messages, withName } from '../shared/i18n.ts';
import { drawIcons } from './icons.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const template = find<HTMLTemplateElement>('#profile-template');

type Texts = Record<'named' | 'change' | 'remove' | 'missing', string>;
type Entry = Profile & { detail: string; isFixed: boolean };

const mark = (element: HTMLElement, { name, color }: Profile) => Object.assign(element.dataset, { color, letter: [...name][0]!.toUpperCase() });

export function createRoster(kind: 'profile' | 'space', textsOf: (texts: Messages) => Texts) {
  const panel = find(`#${kind}s`);
  const list = panel.querySelector('ul')!;
  const addButton = find<HTMLButtonElement>(`#add-${kind}`);
  const form = find<HTMLFormElement>(`#${kind}-form`);
  const name = form.querySelector<HTMLInputElement>('[name=name]')!;
  let shown = '';
  let edited = '';

  const closeForm = () => {
    form.hidden = true;
    addButton.hidden = false;
  };

  const openForm = ({ id, name: current, color }: Profile) => {
    edited = id;
    name.value = current;
    name.setCustomValidity('');
    form.querySelector<HTMLInputElement>(`[value=${color}]`)!.checked = true;
    form.hidden = false;
    addButton.hidden = true;
    name.focus();
    name.select();
  };

  const returnFocus = () => (list.querySelector<HTMLElement>(`[data-id='${edited}'] [data-action='change']`) ?? addButton).focus();

  const createItem = (entry: Entry, isCurrent: boolean, texts: Texts) => {
    const item = document.importNode(template.content, true).querySelector('li')!;
    const [open, change, remove] = item.querySelectorAll('button') as unknown as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
    drawIcons(item);
    item.dataset.id = entry.id;
    mark(item.querySelector('.mark')!, entry);
    item.querySelector('.title')!.textContent = entry.name;
    item.querySelector('.detail')!.textContent = entry.detail;
    open.title = entry.name;
    if (isCurrent) open.ariaCurrent = 'true';
    open.addEventListener('click', () => {
      panel.hidePopover();
      mellow.send({ type: `open-${kind}`, id: entry.id });
    });
    change.ariaLabel = change.title = withName(texts.change, entry.name);
    change.addEventListener('click', () => openForm(entry));
    remove.hidden = entry.isFixed;
    remove.ariaLabel = remove.title = withName(texts.remove, entry.name);
    remove.addEventListener('click', () => mellow.send({ type: `remove-${kind}`, id: entry.id }));
    return item;
  };

  const render = (entries: Entry[], currentId: string | null, badge: HTMLElement, messages: Messages): Entry | undefined => {
    const texts = textsOf(messages);
    const key = JSON.stringify([texts, entries, currentId]);
    const current = entries.find(({ id }) => id === currentId);
    if (key === shown) return current;
    shown = key;
    badge.hidden = !current || entries.length < 2;
    if (current) {
      mark(badge.querySelector('.mark')!, current);
      badge.ariaLabel = badge.title = withName(texts.named, current.name);
    }
    const hadFocus = list.contains(document.activeElement);
    list.replaceChildren(...entries.map((each) => createItem(each, each.id === currentId, texts)));
    if (hadFocus) returnFocus();
    if (!form.hidden && edited && !entries.some(({ id }) => id === edited)) closeForm();
    return current;
  };

  const connect = (messages: () => Messages) => {
    find(`#open-${kind}s`).addEventListener('click', () => {
      find('#menu').hidePopover();
      panel.showPopover({ source: find<HTMLButtonElement>('#menu-button') });
      list.querySelector('button')?.focus();
    });
    panel.addEventListener('toggle', (event) => {
      if (event.newState === 'closed') closeForm();
    });
    addButton.addEventListener('click', () => {
      const taken = new Set([...list.querySelectorAll<HTMLElement>('.mark')].map((element) => element.dataset.color));
      const colors = [...form.querySelectorAll<HTMLInputElement>('[name=color]')].map(({ value }) => value as Profile['color']);
      openForm({ id: '', name: '', color: colors.find((color) => !taken.has(color)) ?? colors[0]! });
    });
    find(`#cancel-${kind}`).addEventListener('click', () => {
      closeForm();
      returnFocus();
    });
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.target as HTMLElement).matches('[name=color]')) form.requestSubmit();
    });
    name.addEventListener('input', () => name.setCustomValidity(''));
    form.noValidate = true;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!name.value.trim()) {
        name.setCustomValidity(textsOf(messages()).missing);
        return void name.reportValidity();
      }
      const color = new FormData(form).get('color') as Profile['color'];
      closeForm();
      if (edited) {
        returnFocus();
        return mellow.send({ type: `change-${kind}`, id: edited, name: name.value, color });
      }
      panel.hidePopover();
      mellow.send({ type: `add-${kind}`, name: name.value, color });
    });
  };

  return { render, connect };
}
