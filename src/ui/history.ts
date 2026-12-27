import { displayAddress } from '../shared/address.ts';
import type { HistoryPages } from '../shared/commands.ts';
import { type Messages, withName } from '../shared/i18n.ts';
import { drawIcons } from './icons.ts';
import { showIcon } from './switcher.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const panel = find('#history');
const search = find<HTMLInputElement>('#history-search');
const found = find('#history-pages');
const empty = find('#history-empty');
const showMore = find('#more-history');
const template = find<HTMLTemplateElement>('#history-template');
const portion = 100;
const day = 86_400_000;

export let openHistory: () => Promise<void>;

let most = portion;
let latest = 0;

function dayName(date: Date, texts: Messages): string {
  const { lang } = document.documentElement;
  if (!date.getTime()) return texts.unknownDate;
  const daysAgo = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / day);
  const name = daysAgo === 0 || daysAgo === 1 ? new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-daysAgo, 'day') : date.toLocaleDateString(lang, { dateStyle: 'full' });
  return name[0]!.toUpperCase() + name.slice(1);
}

function createItem({ url, title, last }: HistoryPages['pages'][number], icon: string, texts: Messages, forget: () => void): HTMLLIElement {
  const item = document.importNode(template.content, true).querySelector('li')!;
  const [open, remove] = item.querySelectorAll('button') as unknown as [HTMLButtonElement, HTMLButtonElement];
  const place = displayAddress(url);
  drawIcons(item);
  showIcon(item, icon);
  item.querySelector('.title')!.textContent = title || place;
  item.querySelector('.place')!.textContent = place;
  item.querySelector('time')!.textContent = last ? new Date(last).toLocaleTimeString(document.documentElement.lang, { timeStyle: 'short' }) : '';
  open.title = url;
  open.addEventListener('click', () => {
    panel.hidePopover();
    mellow.send({ type: 'navigate', text: url });
  });
  remove.ariaLabel = remove.title = withName(texts.forgetPage, title || place);
  remove.addEventListener('click', forget);
  return item;
}

export function connectHistory(texts: () => Messages): void {
  const refresh = async (forget?: string) => {
    const request = ++latest;
    const result = await mellow.history({ text: search.value, most, forget });
    if (!result || request !== latest) return;
    const removers = () => [...found.querySelectorAll<HTMLElement>('[data-action]')];
    const focused = removers().indexOf(document.activeElement as HTMLElement);
    const days = Map.groupBy(result.pages, ({ last }) => dayName(new Date(last), texts()));
    found.replaceChildren(...[...days].flatMap(([name, pages]) => {
      const pagesList = Object.assign(document.createElement('ul'), { ariaLabel: name });
      pagesList.append(...pages.map((page) => createItem(page, result.icons[URL.parse(page.url)?.host ?? ''] ?? '', texts(), () => void refresh(page.url))));
      return [Object.assign(document.createElement('h3'), { textContent: name }), pagesList];
    }));
    empty.hidden = result.pages.length > 0;
    empty.textContent = texts()[search.value.trim() ? 'historyNotFound' : 'historyEmpty'];
    showMore.hidden = !result.more;
    if (focused >= 0) (removers()[Math.min(focused, removers().length - 1)] ?? search).focus();
  };
  openHistory = async () => {
    if (panel.matches(':popover-open')) return search.select();
    search.value = '';
    most = portion;
    await refresh();
    find('#menu').hidePopover();
    panel.showPopover({ source: find('#menu-button') });
    found.parentElement!.scrollTop = 0;
    search.focus();
  };
  for (const button of ['#open-history', '#history-button']) find(button).addEventListener('click', () => void openHistory());
  search.addEventListener('input', () => {
    most = portion;
    found.parentElement!.scrollTop = 0;
    void refresh();
  });
  showMore.addEventListener('click', async () => {
    const before = found.querySelectorAll('li').length;
    most += portion;
    await refresh();
    found.querySelectorAll<HTMLElement>('li .menu-item')[before]?.focus();
  });
}
