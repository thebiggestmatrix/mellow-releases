import type { UiState } from '../shared/commands.ts';
import { type Messages, withName } from '../shared/i18n.ts';
import { attachTaken, connectCapture, dropTaken } from './capture.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const panel = find('#report');
const form = panel.querySelector('form')!;
const text = find<HTMLTextAreaElement>('#report-text');
const missing = find('#report-missing');
const note = find('#report-note');

export function renderReport({ version, system }: UiState, texts: Messages): void {
  const added = withName(texts.reportAdded, `Mellow ${version}, ${system}`);
  const place = find('#report-added');
  if (place.textContent !== added) place.textContent = added;
}

export function connectReport(texts: () => Messages): void {
  const send = async (way: 'email' | 'issue' | 'copy') => {
    missing.textContent = note.textContent = '';
    if (!text.value.trim()) {
      missing.textContent = texts().reportMissing;
      text.focus();
      return false;
    }
    if (!(await attachTaken(texts()))) return false;
    mellow.send({ type: 'report', way, text: text.value });
    return true;
  };
  connectCapture(texts);
  find('#open-report').addEventListener('click', () => {
    find('#menu').hidePopover();
    missing.textContent = note.textContent = '';
    panel.showPopover({ source: find('#menu-button') });
    text.focus();
  });
  text.addEventListener('input', () => { missing.textContent = note.textContent = ''; });
  form.noValidate = true;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!(await send(new FormData(form).get('way') as 'email' | 'issue'))) return;
    panel.hidePopover();
    form.reset();
    dropTaken(texts());
  });
  find('#copy-report').addEventListener('click', async () => {
    if (await send('copy')) note.textContent = texts().reportCopied;
  });
}
