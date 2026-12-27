import type { UiState } from '../shared/commands.ts';
import { type Messages } from '../shared/i18n.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const bar = find<HTMLFormElement>('#find-bar');
const input = find<HTMLInputElement>('#find-text');
const count = find('#found');

let shownIn: number | null = null;

const look = (forward: boolean, fresh: boolean) => mellow.send({ type: 'find', text: input.value, forward, fresh });
const close = () => mellow.send({ type: 'close-find' });

export function openFind(): void {
  input.focus();
  input.select();
}

export function renderFind({ found, activeId }: UiState, texts: Messages): void {
  bar.hidden = !found;
  if (found && shownIn !== activeId) input.value = found.text;
  shownIn = found && activeId;
  const text = found?.text && found.total !== null ? (found.total ? texts.foundPlace.replace('{current}', String(found.current)).replace('{total}', String(found.total)) : texts.foundNothing) : '';
  if (count.textContent !== text) count.textContent = text;
  for (const id of ['#find-back', '#find-next']) find<HTMLButtonElement>(id).disabled = !found?.total;
}

export function connectFind(): void {
  input.addEventListener('input', () => look(true, true));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
    if (event.key === 'Enter' && event.shiftKey) {
      event.preventDefault();
      look(false, false);
    }
  });
  bar.addEventListener('submit', (event) => {
    event.preventDefault();
    look(true, false);
  });
  find('#find-back').addEventListener('click', () => look(false, false));
  find('#find-next').addEventListener('click', () => look(true, false));
  find('#find-close').addEventListener('click', close);
}
