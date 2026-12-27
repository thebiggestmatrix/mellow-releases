import { displayAddress } from '../shared/address.ts';
import type { Suggestion } from '../shared/commands.ts';
import { drawIcons } from './icons.ts';
import { plain } from './settings.ts';

const list = document.querySelector<HTMLUListElement>('#suggestions')!;
const address = document.querySelector<HTMLInputElement>('#address')!;

const pause = 200;
const shortestCommand = 3;
const mostCommands = 3;

let timer = 0;
let typed = '';
let selected = -1;
let shown: Shown[] = [];

type Shown = { text: string; icon: string; title: string; place: string; button?: HTMLElement };

const pageOf = ({ url, title, bookmarked }: Suggestion): Shown => ({ text: url, icon: bookmarked ? 'bookmarked' : 'visited', title, place: displayAddress(url) });
const searchFor = (text: string): Shown => ({ text, icon: 'search', title: text, place: '' });

function commandsFor(text: string): Shown[] {
  const wanted = plain(text.trim());
  const hasNoSpaces = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(wanted);
  if (wanted.length < (hasNoSpaces ? 2 : shortestCommand)) return [];
  const isPrivate = document.body.hasAttribute('data-private');
  return [...document.querySelectorAll<HTMLElement>('#new-tab, #menu .menu-item:not([role="switch"], [aria-disabled="true"]), #toggle-split, #full-screen')]
    .filter((button) => !button.closest('[hidden]') && !(isPrivate && button.matches('.ordinary-only')))
    .map((button) => ({ text, icon: 'command', title: button.ariaLabel || (button.querySelector('span') ?? button).textContent!, place: list.dataset.command!, button }))
    .filter(({ title }) => ` ${plain(title)}`.includes(hasNoSpaces ? wanted : ` ${wanted}`))
    .slice(0, mostCommands);
}

function run(button: HTMLElement): void {
  hideSuggestions();
  address.blur();
  button.click();
}

function createOption({ icon: picture, title, place: where }: Shown): HTMLLIElement {
  const option = document.createElement('li');
  const icon = document.createElement('span');
  const name = document.createElement('span');
  const place = document.createElement('span');
  option.role = 'option';
  option.ariaSelected = 'false';
  icon.dataset.icon = picture;
  name.className = 'title';
  name.textContent = title;
  place.className = 'place';
  place.textContent = where;
  option.append(icon, name, place);
  drawIcons(option);
  return option;
}

function select(index: number): void {
  selected = index;
  [...list.children].forEach((option, position) => { option.ariaSelected = String(position === index); });
  const option = list.children[index] as HTMLElement | undefined;
  const chosen = shown[index];
  address.value = chosen && !chosen.button ? chosen.text : typed;
  if (option) address.setAttribute('aria-activedescendant', option.id);
  else address.removeAttribute('aria-activedescendant');
}

export function hideSuggestions(): void {
  selected = -1;
  shown = [];
  list.hidePopover();
  list.replaceChildren();
  address.ariaExpanded = 'false';
  address.removeAttribute('aria-activedescendant');
}

function add(found: Shown[]): void {
  if (!found.length) return;
  shown.push(...found);
  list.append(...found.map(createOption));
  [...list.children].forEach((option, index) => { option.id = `suggestion-${index}`; });
  list.showPopover({ source: address.form! });
  address.ariaExpanded = 'true';
}

address.addEventListener('input', async () => {
  clearTimeout(timer);
  const text = address.value;
  const isWanted = () => address.value === text && document.activeElement === address;
  timer = window.setTimeout(async () => {
    const found = isWanted() ? await mellow.ask(text) : [];
    if (isWanted()) add(found.map(searchFor));
  }, pause);
  const pages = await mellow.suggest(text);
  if (!isWanted()) return;
  typed = text;
  const found = [...commandsFor(text), ...pages.map(pageOf)];
  if (!found.length) return hideSuggestions();
  selected = -1;
  shown = [];
  address.removeAttribute('aria-activedescendant');
  list.replaceChildren();
  add(found);
});
address.addEventListener('blur', hideSuggestions);
address.addEventListener('keydown', (event) => {
  const { length } = list.children;
  if (!length) return;
  if (event.key === 'ArrowDown') select(selected + 1 === length ? -1 : selected + 1);
  else if (event.key === 'ArrowUp') select(selected === -1 ? length - 1 : selected - 1);
  else if (event.key === 'Escape') {
    select(-1);
    hideSuggestions();
    event.stopImmediatePropagation();
  } else {
    const button = event.key === 'Enter' && shown[selected]?.button;
    if (!button) return;
    run(button);
  }
  event.preventDefault();
});
list.addEventListener('mousedown', (event) => event.preventDefault());
list.addEventListener('click', (event) => {
  const option = (event.target as Element).closest('li');
  const chosen = option && shown[[...list.children].indexOf(option)];
  if (!chosen) return;
  if (chosen.button) return run(chosen.button);
  address.blur();
  mellow.send({ type: 'navigate', text: chosen.text });
});
