import type { ExtensionAction, ExtensionButton, ExtensionInfo, UiState } from '../shared/commands.ts';
import { type Messages, withName } from '../shared/i18n.ts';
import { type Official, officials } from '../shared/officials.ts';
import { drawIcons } from './icons.ts';

const storeUrl = 'https://chromewebstore.google.com/';
const hint = document.querySelector<HTMLElement>('#store-hint')!;
const menu = document.querySelector<HTMLElement>('#menu')!;
const menuButton = document.querySelector<HTMLButtonElement>('#menu-button')!;
const panel = document.querySelector<HTMLElement>('#extensions')!;
const list = panel.querySelector('ul')!;
const empty = panel.querySelector<HTMLElement>('#extensions-empty')!;
const suggested = panel.querySelector<HTMLElement>('#suggested-extensions')!;
const fromFile = panel.querySelector<HTMLButtonElement>('#add-from-file')!;
const openStore = panel.querySelector<HTMLButtonElement>('#open-store')!;
const template = document.querySelector<HTMLTemplateElement>('#extension-template')!;
const addButton = document.querySelector<HTMLButtonElement>('#add-extension')!;
const buttons = document.querySelector<HTMLUListElement>('#extension-buttons')!;
const buttonTemplate = document.querySelector<HTMLTemplateElement>('#extension-button-template')!;

let adding = '';
let storeId = '';
let shown = '';
let isHinted = false;

function openPage(url: string): void {
  panel.hidePopover();
  mellow.send({ type: 'new-tab' });
  mellow.send({ type: 'navigate', text: url });
}

function createSources(id: string, name: string, texts: Messages, official: Official | undefined, isFromStore: boolean): HTMLButtonElement[] {
  const pages: [string, string][] = [
    ...(official ? [[texts.publisherSite, official.site], [texts.sourceCode, official.code]] as [string, string][] : []),
    ...(official?.package ? [[texts.authorFiles, `${official.code}/releases`]] as [string, string][] : []),
    ...(isFromStore ? [[texts.chromeStore, `${storeUrl}detail/${id}`]] as [string, string][] : []),
  ];
  return pages.map(([title, url]) => {
    const button = Object.assign(document.createElement('button'), { className: 'link', textContent: title, title: url, ariaLabel: `${title}: ${name}` });
    button.addEventListener('click', () => openPage(url));
    return button;
  });
}

function setIcon(root: HTMLElement, icon: string): void {
  const image = root.querySelector('img')!;
  image.hidden = !icon;
  if (icon && image.getAttribute('src') !== icon) image.src = icon;
}

function createItem(extension: ExtensionInfo, texts: Messages, change: (action: ExtensionAction) => void): HTMLLIElement {
  const { id, name, version, on, grants, gaps, waiting, options, note } = extension;
  const item = document.importNode(template.content, true).querySelector('li')!;
  const button = (action: string) => item.querySelector<HTMLButtonElement>(`[data-action='${action}']`)!;
  drawIcons(item);
  item.dataset.id = id;
  setIcon(item, extension.icon);
  item.querySelector('.title')!.textContent = name;
  item.querySelector<HTMLElement>('.title')!.title = name;
  item.querySelector('.detail')!.textContent = waiting ? texts.extensionWaiting : version;
  item.querySelector('.note')!.textContent = note;
  item.querySelector('.gaps')!.textContent = gaps;
  item.querySelector('.sources')!.replaceChildren(...createSources(id, name, texts, officials[id], !officials[id]?.package && note !== texts.extensionByHand));
  item.querySelector('summary')!.textContent = texts.extensionPermissions;
  item.querySelector('details ul')!.replaceChildren(...(grants.length ? grants : [texts.grantNothing]).map((grant) => Object.assign(document.createElement('li'), { textContent: grant })));
  button('options').hidden = !options;
  button('options').ariaLabel = button('options').title = withName(texts.optionsNamedExtension, name);
  button('remove').ariaLabel = button('remove').title = withName(texts.removeNamedExtension, name);
  button('set-enabled').ariaLabel = name;
  button('set-enabled').ariaChecked = String(on);
  button('install').hidden = !waiting;
  button('install').textContent = withName(texts.updateNamedExtension, name);
  button('options').addEventListener('click', () => {
    panel.hidePopover();
    change({ type: 'options', id });
  });
  button('remove').addEventListener('click', () => change({ type: 'remove', id }));
  button('install').addEventListener('click', () => change({ type: 'install', id }));
  button('set-enabled').addEventListener('click', () => change({ type: 'set-enabled', id, on: !on }));
  return item;
}

function createOffer(id: string, official: Official, texts: Messages, add: () => void): HTMLLIElement {
  const item = document.createElement('li');
  const button = Object.assign(document.createElement('button'), { className: 'button' });
  Object.assign(button.dataset, { id, name: official.name });
  button.addEventListener('click', add);
  const about = document.createElement('div');
  about.append(
    Object.assign(document.createElement('span'), { className: 'title', textContent: official.name }),
    Object.assign(document.createElement('span'), { className: 'detail', textContent: withName(texts.publisher, official.publisher) }),
  );
  const sources = Object.assign(document.createElement('p'), { className: 'sources' });
  sources.append(...createSources(id, official.name, texts, official, !official.package));
  item.append(about, button, sources);
  return item;
}

function updateButton(item: HTMLElement, { id, title, name, icon, badge }: ExtensionButton): void {
  const button = item.querySelector('button')!;
  setIcon(item, icon);
  item.querySelector<HTMLElement>('.page-icon')!.hidden = Boolean(icon);
  item.dataset.id = id;
  button.title = title;
  button.ariaLabel = badge ? `${name}, ${badge}` : name;
  item.querySelector('.badge')!.textContent = badge;
}

function showAdding(texts: Messages): void {
  addButton.ariaDisabled = String(adding !== '');
  fromFile.ariaDisabled = String(adding !== '');
  addButton.textContent = adding && adding === storeId ? texts.addingExtension : texts.addExtension;
  for (const button of suggested.querySelectorAll<HTMLButtonElement>('.button')) {
    button.ariaDisabled = String(adding !== '');
    button.textContent = adding === button.dataset.id ? texts.addingExtension : texts.add;
    button.ariaLabel = withName(adding === button.dataset.id ? texts.addingNamedExtension : texts.addNamedExtension, button.dataset.name!);
  }
}

export function renderExtensions({ extensions, store, loading }: UiState, texts: Messages): void {
  const order = extensions.map(({ id }) => id).join();
  if (order !== shown) {
    buttons.replaceChildren(...extensions.map(({ id }) => {
      const item = document.importNode(buttonTemplate.content, true).querySelector('li')!;
      const button = item.querySelector('button')!;
      drawIcons(item);
      button.addEventListener('click', () => mellow.send({ type: 'open-extension', id, right: Math.round(button.getBoundingClientRect().right) }));
      return item;
    }));
    shown = order;
  }
  buttons.hidden = !extensions.length;
  extensions.forEach((extension, index) => updateButton(buttons.children[index] as HTMLElement, extension));
  storeId = store?.id ?? '';
  addButton.hidden = !store || store.added;
  if (addButton.hidden) hint.hidePopover();
  else if (!isHinted && !loading && !extensions.length) {
    isHinted = true;
    hint.showPopover({ source: addButton });
  }
  showAdding(texts);
}

export function connectExtensions(texts: () => Messages): void {
  const refresh = async (action?: ExtensionAction) => {
    const { activeElement } = document;
    const row = activeElement?.closest<HTMLElement>('#extensions > ul > li')?.dataset.id;
    const used = (activeElement as HTMLElement | null)?.dataset.action;
    const extensions = await mellow.extensions(action);
    if (!extensions) return;
    const open = new Set([...list.querySelectorAll('details[open]')].map((details) => details.closest('li')!.dataset.id));
    empty.hidden = extensions.length > 0;
    list.hidden = !extensions.length;
    list.replaceChildren(...extensions.map((extension) => createItem(extension, texts(), (next) => void refresh(next))));
    for (const item of list.children as HTMLCollectionOf<HTMLElement>) item.querySelector('details')!.open = open.has(item.dataset.id);
    const offered = Object.entries(officials).filter(([id]) => !extensions.some((extension) => extension.id === id));
    suggested.hidden = !offered.length;
    suggested.querySelector('ul')!.replaceChildren(...offered.map(([id, official]) => createOffer(id, official, texts(), () => void add(id))));
    showAdding(texts());
    if (!row) return;
    (list.querySelector<HTMLElement>(`[data-id='${row}'] [data-action='${used}']`) ?? fromFile).focus();
  };
  const add = async (id: string, action: ExtensionAction = { type: 'install', id }) => {
    if (adding || !id) return;
    adding = id;
    showAdding(texts());
    try {
      await refresh(action);
    } finally {
      adding = '';
      showAdding(texts());
    }
  };
  document.querySelector('#open-extensions')!.addEventListener('click', async () => {
    await refresh();
    menu.hidePopover();
    panel.showPopover({ source: menuButton });
    fromFile.focus();
  });
  fromFile.addEventListener('click', () => void add('file', { type: 'install-file' }));
  openStore.addEventListener('click', () => openPage(storeUrl));
  addButton.addEventListener('click', () => void add(storeId));
}
