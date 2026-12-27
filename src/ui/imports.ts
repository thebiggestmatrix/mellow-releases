import type { ImportAction, ImportState } from '../shared/commands.ts';
import type { Messages } from '../shared/i18n.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const panel = find('#imports');
const form = find<HTMLFormElement>('#import-form');
const browsers = find('#import-browsers');
const start = form.querySelector<HTMLButtonElement>('.button')!;
const result = find('#import-result');

let isBusy = false;

function createChoice({ id, name }: ImportState['browsers'][number], isChosen: boolean): HTMLLabelElement {
  const label = document.createElement('label');
  label.append(Object.assign(document.createElement('input'), { type: 'radio', name: 'browser', value: id, checked: isChosen }), name);
  return label;
}

export function connectImports(texts: () => Messages): void {
  const chosen = () => new FormData(form);
  const showStart = () => {
    const data = chosen();
    start.ariaDisabled = String(isBusy || !(data.has('bookmarks') || data.has('history')));
    start.textContent = texts()[isBusy ? 'importing' : 'importNow'];
  };
  const refresh = async (action?: ImportAction) => {
    if (isBusy) return;
    isBusy = action !== undefined;
    result.textContent = '';
    showStart();
    const state = await mellow.imports(action).finally(() => { isBusy = false; });
    if (state) {
      const before = chosen().get('browser');
      const current = state.browsers.some(({ id }) => id === before) ? before : state.browsers[0]?.id;
      if (!action) browsers.replaceChildren(browsers.firstElementChild!, ...state.browsers.map((browser) => createChoice(browser, browser.id === current)));
      form.hidden = !state.browsers.length;
      find('#import-empty').hidden = state.browsers.length > 0;
      result.textContent = state.message;
    }
    showStart();
  };
  find('#open-imports').addEventListener('click', async () => {
    await refresh();
    find('#menu').hidePopover();
    panel.showPopover({ source: find('#menu-button') });
    panel.querySelector<HTMLElement>(form.hidden ? '#from-file' : 'input:checked')!.focus();
  });
  form.addEventListener('change', showStart);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = chosen();
    if (start.ariaDisabled === 'true') return;
    void refresh({ type: 'from-browser', id: String(data.get('browser')), bookmarks: data.has('bookmarks'), history: data.has('history') });
  });
  find('#from-file').addEventListener('click', () => void refresh({ type: 'from-file' }));
  find('#to-file').addEventListener('click', () => void refresh({ type: 'to-file' }));
}
