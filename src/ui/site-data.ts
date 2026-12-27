import type { SiteDataAction, SiteDataState } from '../shared/commands.ts';
import { type Messages, withName } from '../shared/i18n.ts';
import { drawIcons } from './icons.ts';

const menu = document.querySelector<HTMLElement>('#menu')!;
const menuButton = document.querySelector<HTMLButtonElement>('#menu-button')!;
const panel = document.querySelector<HTMLElement>('#site-data')!;
const list = panel.querySelector('ul')!;
const empty = panel.querySelector('p')!;
const forgetClosed = panel.querySelector<HTMLButtonElement>('#forget-closed')!;
const forgetAll = panel.querySelector<HTMLButtonElement>('#forget-all')!;
const template = document.querySelector<HTMLTemplateElement>('#site-template')!;

function createItem({ site, count, kept }: SiteDataState['sites'][number], texts: Messages, change: (action: SiteDataAction) => void): HTMLLIElement {
  const item = document.importNode(template.content, true).querySelector('li')!;
  const [keep, forget] = item.querySelectorAll('button') as unknown as [HTMLButtonElement, HTMLButtonElement];
  drawIcons(item);
  item.dataset.site = site;
  item.querySelector('.title')!.textContent = site;
  item.querySelector<HTMLElement>('.title')!.title = site;
  item.querySelector('.detail')!.textContent = withName(texts.siteCookies, String(count));
  keep.ariaPressed = String(kept);
  keep.ariaLabel = keep.title = withName(texts.keepSite, site);
  forget.ariaLabel = forget.title = withName(texts.forgetSite, site);
  keep.addEventListener('click', () => change({ type: 'keep', site, on: !kept }));
  forget.addEventListener('click', () => change({ type: 'forget', site }));
  return item;
}

export function connectSiteData(texts: () => Messages): void {
  const refresh = async (action?: SiteDataAction) => {
    const state = await mellow.siteData(action);
    if (!state) return;
    const { activeElement } = document;
    const row = activeElement?.closest<HTMLElement>('#site-data li');
    const index = row ? [...list.children].indexOf(row) : -1;
    const isKeep = (activeElement as HTMLElement | null)?.dataset.action === 'keep';
    forgetClosed.ariaChecked = String(state.forgetting);
    panel.classList.toggle('forgetting', state.forgetting);
    empty.hidden = state.sites.length > 0;
    list.hidden = forgetAll.hidden = !state.sites.length;
    list.replaceChildren(...state.sites.map((site) => createItem(site, texts(), (next) => void refresh(next))));
    if (activeElement === forgetAll && forgetAll.hidden) forgetClosed.focus();
    if (index < 0) return;
    const next = list.children[Math.min(index, list.children.length - 1)];
    (next?.querySelector<HTMLElement>(`[data-action='${isKeep ? 'keep' : 'forget'}']`) ?? forgetClosed).focus();
  };
  document.querySelector('#open-site-data')!.addEventListener('click', async () => {
    await refresh();
    menu.hidePopover();
    panel.showPopover({ source: menuButton });
    forgetClosed.focus();
  });
  forgetClosed.addEventListener('click', () => void refresh({ type: 'set-forgetting', on: forgetClosed.ariaChecked !== 'true' }));
  forgetAll.addEventListener('click', () => void refresh({ type: 'forget-all' }));
}
