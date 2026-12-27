import { displayAddress, engines, pageAddress } from '../shared/address.ts';
import { type Command, engineOf, mostEngines, type Tuning, tunings, type UiState, wordOf } from '../shared/commands.ts';
import { type MessageKey, type Messages, withName } from '../shared/i18n.ts';
import { comboOf, isCombo, type KeyName, keyNames, type Keys, showKeys } from '../shared/keys.ts';
import { drawIcons } from './icons.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const panel = find('#settings');
const search = find<HTMLInputElement>('#settings-search');
const empty = find('#settings-empty');
const parts = [...panel.querySelectorAll<HTMLElement>('[role=tab]')];
const scroll = panel.querySelector('.scroll')!;
let part = parts[0]!;
const engineList = panel.querySelector<HTMLUListElement>('#engines')!;
const engineTemplate = find<HTMLTemplateElement>('#engine-template');
const addEngine = find('#add-engine');
const engineForm = find<HTMLFormElement>('#engine-form');
const engineName = find<HTMLInputElement>('#engine-name');
const engineUrl = find<HTMLInputElement>('#engine-url');
const startForm = find<HTMLFormElement>('#start-page-form');
const startPage = find<HTMLInputElement>('#start-page');
const awakeForm = find<HTMLFormElement>('#awake-form');
const awakeSite = find<HTMLInputElement>('#awake-site');
const awakeList = find('#awake');
const awakeTemplate = find<HTMLTemplateElement>('#awake-template');
const keyList = find('#keys');
const keysNote = find('#keys-note');
const keyTexts: Record<KeyName, MessageKey> = {
  newTab: 'newTab',
  closeTab: 'closeThisTab',
  address: 'goToAddress',
  copyAddress: 'copyAddress',
  reload: 'reload',
  reloadFresh: 'reloadFresh',
  back: 'back',
  forward: 'forward',
  bookmark: 'bookmark',
  history: 'history',
  downloads: 'downloads',
  newPrivateWindow: 'newPrivateWindow',
  find: 'find',
  print: 'print',
  reopenTab: 'reopenTab',
  tools: 'tools',
  switcher: 'openTabs',
  nextSpace: 'nextSpace',
  reader: 'reader',
};
const resetFolder = find('#reset-download-folder');
const chooseFolder = find('#choose-download-folder');
const permissionList = find('#permissions');
const permissionsEmpty = find('#permissions-empty');
const permissionTexts = { media: 'permissionMedia', notifications: 'permissionNotifications', location: 'permissionLocation', clipboard: 'permissionClipboard', network: 'permissionNetwork' } as const;

let shownEngines = '';
let shownStartPage: string | null = null;
let shownAwake = '';
let shownWords = '';
let shownPermissions = '';
let keys: Keys;
let recorded: KeyName | null = null;

export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('ł', 'l');

function filter(): void {
  const words = plain(search.value).split(/\s+/).filter(Boolean);
  for (const tab of parts) {
    const section = document.getElementById(tab.getAttribute('aria-controls')!)!;
    const groups = [...section.querySelectorAll('fieldset')];
    for (const group of groups) {
      const text = plain(group.textContent!);
      group.hidden = !words.every((word) => text.includes(word));
    }
    section.hidden = false;
    section.hidden = words.length ? !groups.some((group) => group.checkVisibility()) : tab !== part;
    tab.ariaSelected = String(!words.length && tab === part);
    tab.tabIndex = tab === part ? 0 : -1;
  }
  empty.hidden = scroll.querySelector('section:not([hidden])') !== null;
  scroll.scrollTop = 0;
}

function showPart(tab: HTMLElement): void {
  part = tab;
  search.value = '';
  filter();
}

function closeEngineForm(): void {
  engineForm.reset();
  engineForm.hidden = true;
  addEngine.hidden = shownEngines !== '' && engineList.querySelectorAll('[data-action]').length >= mostEngines;
}

function renderEngines(own: UiState['engines'], texts: Messages): void {
  const key = JSON.stringify([texts.removeNamedEngine, own]);
  if (key === shownEngines) return;
  shownEngines = key;
  const hadFocus = engineList.contains(document.activeElement);
  engineList.replaceChildren(...[...engines, ...own].map(({ name, url }) => {
    const item = document.importNode(engineTemplate.content, true).querySelector('li')!;
    const remove = item.querySelector('button')!;
    drawIcons(item);
    item.querySelector('input')!.value = url;
    item.querySelector('.title')!.textContent = name;
    item.querySelector<HTMLElement>('label')!.title = url;
    if (engines.some((engine) => engine.url === url)) remove.remove();
    remove.ariaLabel = remove.title = withName(texts.removeNamedEngine, name);
    remove.addEventListener('click', () => mellow.send({ type: 'remove-engine', url }));
    return item;
  }));
  closeEngineForm();
  if (hadFocus) addEngine.focus();
}

const wordList = find('#words');
const wordTemplate = find<HTMLTemplateElement>('#word-template');
const addWord = find('#add-word');
const wordForm = find<HTMLFormElement>('#word-form');
const wordName = find<HTMLInputElement>('#word-name');
const wordUrl = find<HTMLInputElement>('#word-url');

function showWordForm(isShown: boolean): void {
  wordForm.hidden = !isShown;
  addWord.hidden = isShown || wordList.children.length >= mostEngines;
}

function renderWords(words: UiState['words'], texts: Messages): void {
  const key = JSON.stringify([texts.removeWord, words]);
  if (key === shownWords) return;
  shownWords = key;
  const hadFocus = wordList.contains(document.activeElement);
  wordList.replaceChildren(...words.map(({ name, url }) => {
    const item = document.importNode(wordTemplate.content, true).querySelector('li')!;
    const remove = item.querySelector('button')!;
    drawIcons(item);
    item.title = url;
    item.querySelector('b')!.textContent = name;
    item.querySelector('.place')!.textContent = URL.parse(url)?.host ?? '';
    remove.ariaLabel = remove.title = withName(texts.removeWord, name);
    remove.addEventListener('click', () => mellow.send({ type: 'remove-word', name }));
    return item;
  }));
  showWordForm(!wordForm.hidden);
  if (hadFocus) addWord.focus();
}

function renderPermissions(permissions: UiState['permissions'], texts: Messages): void {
  const key = JSON.stringify([texts.forgetPermission, permissions]);
  if (key === shownPermissions) return;
  shownPermissions = key;
  const index = [...permissionList.children].findIndex((item) => item.contains(document.activeElement));
  permissionsEmpty.hidden = permissions.length > 0;
  permissionList.replaceChildren(...permissions.map(({ origin, kind, allowed }) => {
    const item = document.importNode(wordTemplate.content, true).querySelector('li')!;
    const remove = item.querySelector('button')!;
    const what = `${texts[permissionTexts[kind]]}: ${allowed ? texts.permissionAllowed : texts.permissionBlocked}`;
    drawIcons(item);
    item.querySelector('b')!.textContent = item.title = displayAddress(origin);
    item.querySelector('.place')!.textContent = what;
    remove.ariaLabel = remove.title = withName(texts.forgetPermission, `${displayAddress(origin)}, ${what}`);
    remove.addEventListener('click', () => mellow.send({ type: 'forget-permission', origin, kind }));
    return item;
  }));
  if (index >= 0) (permissionList.children[Math.min(index, permissions.length - 1)]?.querySelector('button') ?? search).focus();
}

function connectWords(texts: () => Messages): void {
  const close = () => {
    wordForm.reset();
    showWordForm(false);
    addWord.focus();
  };
  addWord.addEventListener('click', () => {
    showWordForm(true);
    wordName.focus();
  });
  find('#cancel-word').addEventListener('click', close);
  for (const input of [wordName, wordUrl]) input.addEventListener('input', () => input.setCustomValidity(''));
  wordForm.noValidate = true;
  wordForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const isWord = wordOf({ name: wordName.value, url: 'https://example.com/%s' });
    const word = wordOf({ name: wordName.value, url: wordUrl.value.trim() });
    if (!isWord) wordName.setCustomValidity(texts().wordRefused);
    else if (!word) wordUrl.setCustomValidity(texts().engineRefused);
    if (!word) return void wordForm.reportValidity();
    close();
    mellow.send({ type: 'add-word', ...word });
  });
}

function renderAwake(sites: string[], texts: Messages): void {
  const key = JSON.stringify([texts.removeAwake, sites]);
  if (key === shownAwake) return;
  shownAwake = key;
  const hadFocus = awakeList.contains(document.activeElement);
  awakeList.replaceChildren(...sites.map((site) => {
    const item = document.importNode(awakeTemplate.content, true).querySelector('li')!;
    const remove = item.querySelector('button')!;
    drawIcons(item);
    item.querySelector<HTMLElement>('.title')!.textContent = item.title = site;
    remove.ariaLabel = remove.title = withName(texts.removeAwake, site);
    remove.addEventListener('click', () => mellow.send({ type: 'remove-awake', site }));
    return item;
  }));
  if (hadFocus) awakeSite.focus();
}

function renderKeys(texts: Messages): void {
  for (const button of keyList.querySelectorAll('button')) {
    const name = button.dataset.name as KeyName;
    button.firstElementChild!.textContent = texts[keyTexts[name]];
    button.lastElementChild!.textContent = recorded === name ? texts.pressKeys : showKeys(keys[name]) || texts.noKeys;
    button.classList.toggle('recording', recorded === name);
  }
}

function record(name: KeyName | null, texts: Messages): void {
  if (recorded !== name) mellow.send({ type: 'set-recording', on: name !== null });
  recorded = name;
  keysNote.textContent = '';
  renderKeys(texts);
}

function connectKeys(texts: () => Messages): void {
  for (const name of keyNames) {
    const button = document.createElement('button');
    button.className = 'menu-item';
    button.dataset.name = name;
    button.append(document.createElement('span'), document.createElement('kbd'));
    button.addEventListener('click', () => record(name, texts()));
    button.addEventListener('blur', () => record(null, texts()));
    button.addEventListener('keydown', (event) => {
      const { key, code, ctrlKey: control, shiftKey: shift, altKey: alt, metaKey: meta } = event;
      if (recorded !== name || key === 'Tab') return;
      event.preventDefault();
      if (['Control', 'Shift', 'Alt', 'AltGraph', 'Meta'].includes(key)) return;
      if (key === 'Escape') return record(null, texts());
      const combo = key === 'Backspace' ? '' : comboOf({ key, code, control, shift, alt, meta }, navigator.platform.startsWith('Mac'));
      const owner = combo && keyNames.find((other) => other !== name && keys[other] === combo);
      if (owner) keysNote.textContent = withName(texts().keysTaken, texts()[keyTexts[owner]]);
      else if (combo !== '' && !isCombo(combo)) keysNote.textContent = texts().keysRefused;
      else {
        mellow.send({ type: 'set-key', name, keys: combo });
        record(null, texts());
      }
    });
    const item = document.createElement('li');
    item.append(button);
    keyList.append(item);
  }
  find('#reset-keys').addEventListener('click', () => mellow.send({ type: 'reset-keys' }));
}

export function showChoices(root: HTMLElement, state: UiState): void {
  for (const select of root.querySelectorAll<HTMLSelectElement>('select[name]')) select.value = String(state[select.name as 'zoom' | 'sleepAfter' | 'engine']);
  for (const input of root.querySelectorAll<HTMLInputElement>('[type=radio]')) {
    input.checked = String(state[input.name as 'theme' | 'language' | 'color' | 'engine' | 'startup' | 'layout' | 'bar' | 'background' | 'corners' | 'density' | 'size']) === input.value;
  }
}

export function sendChoice(event: Event): void {
  const { name, value, type } = event.target as HTMLInputElement;
  const checked = () => [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLInputElement>(`[name=${name}]:checked`)].map((input) => input.value);
  if (Object.hasOwn(tunings, name)) mellow.send({ type: 'tune', name: name as keyof Tuning, value: tunings[name as keyof Tuning].find((each) => String(each) === value)! });
  else if (name) mellow.send({ type: `set-${name}`, [name]: type === 'checkbox' ? checked() : value } as Command);
}

export function renderSettings(state: UiState, texts: Messages): void {
  renderEngines(state.engines, texts);
  renderAwake(state.awake, texts);
  renderPermissions(state.permissions, texts);
  renderWords(state.words, texts);
  keys = state.keys;
  renderKeys(texts);
  showChoices(panel, state);
  for (const input of panel.querySelectorAll<HTMLInputElement>('[type=checkbox]')) {
    input.checked = (state[input.name as 'buttons' | 'start' | 'tweaks'] as string[]).includes(input.value);
  }
  find('#side-choice').classList.toggle('off', state.layout !== 'side');
  for (const selector of ['#restart', '#restart-hint']) find(selector).hidden = !state.restartNeeded;
  const pictureButtons = find('#picture-buttons');
  const hasPicture = state.background === 'image';
  if (!hasPicture && pictureButtons.contains(document.activeElement)) panel.querySelector<HTMLElement>('[name=background]:checked')!.focus();
  pictureButtons.hidden = !hasPicture;
  const color = find<HTMLInputElement>('#own-color');
  if (!color.matches(':open')) color.value = state.color;
  color.closest('label')!.classList.toggle('chosen', !panel.querySelector('[name=color]:checked'));
  startForm.hidden = state.startup !== 'page';
  if (state.startPage !== shownStartPage) startPage.value = shownStartPage = state.startPage;
  const { downloadFolder } = state;
  find('#download-folder').textContent = downloadFolder || texts.systemFolder;
  find('#download-folder-hint').hidden = !downloadFolder;
  if (!downloadFolder && document.activeElement === resetFolder) chooseFolder.focus();
  resetFolder.hidden = !downloadFolder;
}

async function showDefault(texts: Messages): Promise<void> {
  const isDefault = await mellow.isDefault();
  find('#default-browser').textContent = texts[isDefault ? 'isDefault' : 'isNotDefault'];
  find('#choose-default').hidden = isDefault;
  find('#default-hint').hidden = isDefault || !navigator.platform.startsWith('Win');
}

export function connectSettings(texts: () => Messages): void {
  const refuse = (input: HTMLInputElement, message: string) => {
    input.setCustomValidity(message);
    input.reportValidity();
  };
  for (const button of ['#open-settings', '#settings-button']) {
    find(button).addEventListener('click', () => {
      search.value = '';
      find('#menu').hidePopover();
      panel.showPopover({ source: find('#menu-button') });
      filter();
      search.focus();
    });
  }
  search.addEventListener('input', filter);
  for (const tab of parts) {
    tab.addEventListener('click', () => showPart(tab));
    tab.addEventListener('keydown', ({ key }) => {
      const index = parts.indexOf(tab);
      const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: -1 }[key];
      if (next === undefined) return;
      showPart(parts.at(next % parts.length)!);
      part.focus();
    });
  }
  panel.addEventListener('toggle', (event) => {
    if (event.newState === 'closed') {
      closeEngineForm();
      wordForm.reset();
      showWordForm(false);
    }
    else void showDefault(texts());
  });
  window.addEventListener('focus', () => (panel.matches(':popover-open') ? void showDefault(texts()) : undefined));
  panel.addEventListener('change', sendChoice);
  connectKeys(texts);
  connectWords(texts);
  addEngine.addEventListener('click', () => {
    engineForm.hidden = false;
    addEngine.hidden = true;
    engineName.focus();
  });
  find('#cancel-engine').addEventListener('click', () => {
    closeEngineForm();
    addEngine.focus();
  });
  for (const input of [engineName, engineUrl, startPage, awakeSite]) input.addEventListener('input', () => input.setCustomValidity(''));
  engineForm.noValidate = startForm.noValidate = awakeForm.noValidate = true;
  engineForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!engineName.value.trim()) return refuse(engineName, texts().engineNameMissing);
    const engine = engineOf({ name: engineName.value, url: engineUrl.value.trim() });
    if (!engine) return refuse(engineUrl, texts().engineRefused);
    closeEngineForm();
    addEngine.focus();
    mellow.send({ type: 'add-engine', ...engine });
  });
  startForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const page = startPage.value.trim() ? pageAddress(startPage.value) : '';
    if (page === null) return refuse(startPage, texts().startPageRefused);
    startPage.value = page;
    mellow.send({ type: 'set-start-page', text: page });
  });
  awakeForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = awakeSite.value;
    if (!pageAddress(text)) return refuse(awakeSite, texts().awakeRefused);
    awakeForm.reset();
    mellow.send({ type: 'add-awake', text });
  });
  find('#reset-tweaks').addEventListener('click', () => mellow.send({ type: 'set-tweaks', tweaks: [] }));
  for (const type of ['choose-picture', 'remove-picture', 'restart', 'open-graphics', 'choose-default', 'save-settings', 'load-settings'] as const) find(`#${type}`).addEventListener('click', () => mellow.send({ type }));
  find('#choose-default').addEventListener('click', () => void showDefault(texts()));
  for (const type of ['choose-download-folder', 'reset-download-folder', 'open-download-folder'] as const) {
    for (const button of document.querySelectorAll(`.${type}`)) button.addEventListener('click', () => mellow.send({ type }));
  }
}
