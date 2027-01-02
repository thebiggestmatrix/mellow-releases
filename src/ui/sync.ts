import type { SyncInfo } from '../shared/commands.ts';
import { type MessageKey, type Messages, withName } from '../shared/i18n.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const part = find('#sync');
const start = find('#start-sync');
const details = find('#sync-details');
const problem = find('#sync-problem');
const last = find('#sync-last');
const codeRow = find('#sync-code-row');
const copied = find('#sync-copied');
const joinForm = find<HTMLFormElement>('#join-sync');
const code = find<HTMLInputElement>('#sync-other-code');
const copy = find('#copy-sync-code');

const problems: Record<Exclude<SyncInfo['problem'], ''>, MessageKey> = { folder: 'syncFolderGone', failed: 'syncFailed', other: 'syncOther', wrong: 'syncWrong' };

export function renderSync(sync: SyncInfo | null, texts: Messages, language: string): void {
  const needsCode = sync?.problem === 'other' || sync?.problem === 'wrong';
  const hadFocus = part.contains(document.activeElement);
  start.hidden = sync !== null;
  details.hidden = sync === null;
  joinForm.hidden = !needsCode;
  codeRow.hidden = needsCode;
  const text = sync?.problem ? texts[problems[sync.problem]] : '';
  if (problem.textContent !== text) problem.textContent = text;
  last.hidden = text !== '';
  last.textContent = sync?.last ? withName(texts.syncLast, new Date(sync.last).toLocaleTimeString(language, { timeStyle: 'short' })) : texts.syncWaiting;
  if (!sync) {
    copied.textContent = '';
    joinForm.reset();
  } else {
    find('#sync-folder').textContent = sync.folder;
    find('#sync-code').textContent = sync.code;
    for (const input of part.querySelectorAll<HTMLInputElement>('[name=syncSettings]')) input.checked = (input.value === 'on') === sync.withSettings;
  }
  const focused = document.activeElement;
  if (hadFocus && !(part.contains(focused) && focused!.checkVisibility())) (sync ? (needsCode ? code : copy) : start).focus();
}

export function connectSync(texts: () => Messages): void {
  for (const type of ['start-sync', 'stop-sync', 'renew-sync', 'copy-sync-code'] as const) find(`#${type}`).addEventListener('click', () => mellow.send({ type }));
  copy.addEventListener('click', () => (copied.textContent = texts().codeCopied));
  copy.addEventListener('blur', () => (copied.textContent = ''));
  joinForm.addEventListener('submit', (event) => {
    event.preventDefault();
    mellow.send({ type: 'join-sync', text: code.value });
  });
  part.addEventListener('change', (event) => {
    event.stopPropagation();
    const { name, value } = event.target as HTMLInputElement;
    if (name === 'syncSettings') mellow.send({ type: 'sync-settings', on: value === 'on' });
  });
}
