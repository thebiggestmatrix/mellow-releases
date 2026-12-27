import type { Messages } from '../shared/i18n.ts';
import { withName } from '../shared/i18n.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const panel = find('#style-editor');
const form = panel.querySelector('form')!;
const text = find<HTMLTextAreaElement>('#style-text');
const refused = find('#style-refused');
let host = '';

function isStyle(css: string): boolean {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  return sheet.cssRules.length > 0;
}

export function editStyle(detail: string, texts: Messages): void {
  const { host: site, css } = JSON.parse(detail) as { host: string; css: string };
  host = site;
  form.querySelector('label')!.textContent = withName(texts.styleFor, host);
  text.value = css;
  refused.textContent = '';
  find('#remove-style').hidden = !css;
  panel.showPopover({ source: find('#menu-button') });
  text.focus();
}

export function connectStyle(texts: () => Messages): void {
  const save = (css: string) => {
    panel.hidePopover();
    mellow.send({ type: 'set-style', host, text: css });
  };
  text.addEventListener('input', () => (refused.textContent = ''));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!text.value.trim() || isStyle(text.value)) return save(text.value);
    refused.textContent = texts().styleRefused;
    text.focus();
  });
  find('#remove-style').addEventListener('click', () => save(''));
}
