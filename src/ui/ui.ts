import { displayAddress, isInsecure, resolveAddress } from '../shared/address.ts';
import { barHeights, type Bookmark, type Command, type Look, type UiState } from '../shared/commands.ts';
import { type MessageKey, messages, withName } from '../shared/i18n.ts';
import { type KeyName, showKeys } from '../shared/keys.ts';
import { paletteOf } from '../shared/palette.ts';
import { errorText } from '../shared/page-error.ts';
import { connectEditor, editBookmark, isEditorOpen } from './bookmark-editor.ts';
import { connectBookmarkMenus, renderBar } from './bookmarks-bar.ts';
import { renderBookmarks } from './bookmarks.ts';
import { openDownloads, renderDownloads } from './downloads.ts';
import { connectExtensions, renderExtensions } from './extensions.ts';
import { connectHistory, openHistory } from './history.ts';
import { connectGroups, editGroup } from './groups.ts';
import { drawIcons } from './icons.ts';
import { renderPlaying } from './playing.ts';
import { connectProfiles, renderProfiles } from './profiles.ts';
import { connectQuestions, renderQuestions } from './questions.ts';
import { connectImports } from './imports.ts';
import { connectFind, openFind, renderFind } from './find.ts';
import { connectReport, renderReport } from './report.ts';
import { connectSupport } from './support.ts';
import { connectSwitcher, openSwitcher } from './switcher.ts';
import { connectSide, renderSide } from './side.ts';
import { connectSplit, renderSplit } from './split.ts';
import { hideSuggestions } from './suggestions.ts';
import { connectSettings, renderSettings } from './settings.ts';
import { connectSiteData } from './site-data.ts';
import { connectSync, renderSync } from './sync.ts';
import { renderStart, showBookmarks } from './start.ts';
import { connectStyle, editStyle } from './style-editor.ts';
import { renderTabs } from './tabs.ts';
import { connectTour, openTour, renderTour } from './tour.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const address = find<HTMLInputElement>('#address');
const addressForm = find<HTMLFormElement>('#address-form');
const bookmark = find('#bookmark');
const menu = find('#menu');

let state: UiState;
let bookmarks: Bookmark[] = [];

const copiedTime = 1_500;
const shownAddress = () => displayAddress(state.addressText === 'host' && /^https?:/.test(state.url) ? new URL(state.url).origin : state.url);
const isEditing = () => document.hasFocus() && document.activeElement === address;

const ruler = document.createElement('canvas').getContext('2d')!;

function showHost(): void {
  if (isEditing()) return address.classList.remove('cut');
  const { font, paddingLeft, paddingRight } = getComputedStyle(address);
  ruler.font = font;
  const host = address.value.match(/^(?:blob:)?(?:https?:\/\/)?[^/]*/)![0];
  const hidden = ruler.measureText(host).width - (address.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight));
  address.classList.toggle('cut', hidden > 0);
  address.scrollLeft = Math.max(0, Math.ceil(hidden));
}

function onClick(selector: string, command: () => Command): void {
  find(selector).addEventListener('click', () => mellow.send(command()));
}

onClick('#back', () => ({ type: 'back' }));
onClick('#forward', () => ({ type: 'forward' }));
onClick('#reload', () => ({ type: 'reload', fresh: false }));
onClick('#retry', () => ({ type: 'reload', fresh: false }));
onClick('#stop', () => ({ type: 'stop' }));
onClick('#new-tab', () => ({ type: 'new-tab' }));
onClick('#bookmark', () => ({ type: 'toggle-bookmark' }));
onClick('#protection', () => ({ type: 'toggle-protection' }));
onClick('#dimming', () => ({ type: 'toggle-dimming' }));
onClick('#undo-hiding', () => ({ type: 'undo-hiding' }));
onClick('#show-hidden', () => ({ type: 'show-hidden' }));
onClick('#stop-hiding', () => ({ type: 'toggle-hiding' }));
find('#hide-bar').addEventListener('keydown', ({ key }) => key === 'Escape' && mellow.send({ type: 'toggle-hiding' }));
onClick('#new-private-window', () => {
  menu.hidePopover();
  return { type: 'new-private-window' };
});
onClick('#page-zoom', () => ({ type: 'zoom', by: 0 }));
onClick('#zoom-reset', () => ({ type: 'zoom', by: 0 }));
onClick('#zoom-out', () => ({ type: 'zoom', by: -1 }));
onClick('#zoom-in', () => ({ type: 'zoom', by: 1 }));
for (const [id, type] of [['#toggle-reader', 'toggle-reader'], ['#open-find', 'open-find'], ['#print', 'print'], ['#save-pdf', 'save-pdf'], ['#save-image', 'save-image'], ['#open-style', 'open-style'], ['#full-screen', 'toggle-full-screen'], ['#open-tools', 'toggle-tools'], ['#toggle-float', 'toggle-float'], ['#toggle-hiding', 'toggle-hiding'], ['#toggle-split', 'toggle-split']] as const) {
  onClick(id, () => {
    menu.hidePopover();
    return { type };
  });
}
onClick('#stop-reading', () => ({ type: 'toggle-reader' }));
onClick('#leave-page', () => ({ type: 'leave-page' }));
onClick('#open-anyway', () => ({ type: 'open-anyway' }));
onClick('#check-updates', () => ({ type: 'check-updates' }));
onClick('#install-update', () => {
  menu.hidePopover();
  return { type: 'install-update' };
});
for (const button of document.querySelectorAll<HTMLElement>('.clear-data')) {
  button.addEventListener('click', () => {
    button.closest<HTMLElement>('[popover]')!.hidePopover();
    mellow.send({ type: 'clear-data' });
  });
}
find('#open-bookmarks').addEventListener('click', () => {
  menu.hidePopover();
  showBookmarks(state.url !== '');
  if (state.url) mellow.send({ type: 'new-tab' });
});

for (const panel of document.querySelectorAll<HTMLElement>('[popover], dialog')) {
  panel.addEventListener('beforetoggle', (event) => mellow.send({ type: 'set-overlay', open: event.newState === 'open' }));
}

address.addEventListener('focus', () => {
  if (address.value === shownAddress()) address.value = state.url;
  address.classList.remove('cut');
  address.select();
});
address.addEventListener('blur', () => {
  if (address.value === state.url) address.value = shownAddress();
  requestAnimationFrame(showHost);
});
new ResizeObserver(showHost).observe(address);
address.addEventListener('mousedown', (event) => {
  if (isEditing() || event.button !== 0) return;
  event.preventDefault();
  address.focus();
});
address.addEventListener('input', () => address.setCustomValidity(''));
addEventListener('keydown', (event) => event.isComposing && event.stopImmediatePropagation(), true);
address.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  address.setCustomValidity('');
  address.value = state.url;
  address.select();
  mellow.send({ type: 'focus-page' });
});
addressForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = address.value;
  if (!text.trim()) return;
  if (resolveAddress(text, state.engine)) {
    address.blur();
    mellow.send({ type: 'navigate', text });
  } else {
    address.setCustomValidity(messages[state.language].addressRefused);
    address.reportValidity();
  }
});
addressForm.noValidate = true;

function translate(): void {
  const texts = messages[state.language];
  document.documentElement.lang = state.language === 'zh' ? 'zh-Hans' : state.language;
  for (const element of document.querySelectorAll<HTMLElement>('[data-text]')) {
    element.textContent = texts[element.dataset.text as MessageKey];
  }
  for (const element of document.querySelectorAll<HTMLElement>('[data-label]')) {
    const { label, keys } = element.dataset;
    const text = texts[label as MessageKey];
    const combo = keys && state.keys[keys as KeyName];
    element.ariaLabel = text;
    if (element instanceof HTMLButtonElement || element.id === 'insecure') element.title = combo ? `${text} (${showKeys(combo)})` : text;
  }
  for (const element of document.querySelectorAll<HTMLElement>('[data-combo]')) element.textContent = showKeys(state.keys[element.dataset.combo as KeyName]);
  for (const option of document.querySelectorAll<HTMLOptionElement>('[data-minutes]')) option.textContent = withName(texts.afterMinutes, option.value);
  find<HTMLImageElement>('#private-mark').alt = texts.privateMode;
  address.placeholder = texts.address;
  find('#suggestions').dataset.command = texts.command;
}

function paint(): void {
  const { light, dark, accent, onAccent } = paletteOf(state.color);
  const { style } = document.documentElement;
  for (const name of ['background', 'bar', 'text'] as const) style.setProperty(`--${name}`, `light-dark(${light[name]}, ${dark[name]})`);
  style.setProperty('--accent', accent);
  style.setProperty('--on-accent', onAccent);
}

function shape(): void {
  const { dataset, style } = document.documentElement;
  dataset.corners = state.corners;
  dataset.address = state.addressWidth;
  dataset.place = state.addressPlace;
  dataset.glass = state.glassShown === null ? 'none' : String(state.glassShown);
  const [strip, space] = [find('#tab-strip'), find('#drag-space')];
  if (state.addressPlace === 'end') {
    if (space.nextElementSibling !== addressForm) space.after(addressForm);
  } else if (strip.previousElementSibling !== addressForm) strip.before(addressForm);
  style.setProperty('--bar-height', `${barHeights[state.density]}px`);
  style.setProperty('--window-controls', `${(138 * 100) / state.size}px`);
}

function render(next: UiState): void {
  const previous: UiState | undefined = state;
  state = next;
  const texts = messages[state.language];
  if (previous?.language !== state.language || JSON.stringify(previous.keys) !== JSON.stringify(state.keys)) translate();
  shape();

  if (previous?.color !== state.color) paint();
  const installUpdate = find('#install-update');
  const { status, version } = state.update;
  installUpdate.hidden = status !== 'ready';
  installUpdate.textContent = withName(texts.installUpdate, version);
  const checkUpdates = find<HTMLButtonElement>('#check-updates');
  const updateTexts = { off: texts.updateOff, idle: texts.updateIdle, checking: texts.updateChecking, current: texts.updateCurrent, downloading: texts.updateDownloading, ready: texts.updateOff, failed: texts.updateFailed };
  const updateText = withName(updateTexts[status], version);
  checkUpdates.ariaDisabled = String(['off', 'checking', 'downloading', 'ready'].includes(status));
  if (checkUpdates.firstElementChild!.textContent !== updateText) checkUpdates.firstElementChild!.textContent = updateText;
  checkUpdates.lastElementChild!.textContent = state.version;
  const protection = find('#protection');
  protection.hidden = !state.protection;
  protection.ariaChecked = String(state.protection?.on ?? false);
  protection.firstElementChild!.textContent = withName(texts.blockAdsOn, state.protection?.host ?? '');
  const dimming = find('#dimming');
  dimming.hidden = !state.dimmed;
  dimming.ariaChecked = String(state.dimmed?.on ?? false);
  dimming.firstElementChild!.textContent = withName(texts.dimSite, state.dimmed?.host ?? '');
  find('#hide-bar').hidden = !state.hiding;
  const hiddenHere = state.hiddenHere ? withName(texts.hiddenHere, String(state.hiddenHere)) : '';
  if (find('#hidden-here').textContent !== hiddenHere) find('#hidden-here').textContent = hiddenHere;
  for (const id of ['#undo-hiding', '#show-hidden']) find<HTMLButtonElement>(id).disabled = !state.hiddenHere;
  renderTabs(state, texts);
  renderSide(state, texts);
  renderSplit(state, texts);
  renderFind(state, texts);
  renderStart(state);
  bookmarks = state.bookmarks ?? bookmarks;
  if (!state.url || isEditorOpen()) renderBookmarks(bookmarks, texts);
  find('#bookmarks-empty').hidden = bookmarks.length > 0 || state.barShown;
  renderBar(bookmarks, state.barShown, texts);
  for (const button of document.querySelectorAll<HTMLElement>('[data-button]')) {
    button.classList.toggle('off', !state.buttons.includes(button.dataset.button as Look['buttons'][number]));
  }
  renderDownloads(state, texts);
  renderExtensions(state, texts);
  renderProfiles(state, texts);
  renderPlaying(state, texts);
  renderSettings(state, texts);
  renderSync(state.sync, texts, state.language);
  renderTour(state, texts);
  renderReport(state, texts);
  find('#stop-reading').hidden = !state.reading;
  find('#toggle-reader').firstElementChild!.textContent = texts[state.reading ? 'stopReading' : 'reader'];
  if (previous?.activeId !== state.activeId) hideSuggestions();

  if (!isEditing() || previous?.activeId !== state.activeId) {
    address.value = isEditing() ? state.url : shownAddress();
    address.setCustomValidity('');
  }
  addressForm.classList.toggle('loading', state.loading);
  for (const element of document.querySelectorAll<HTMLElement>('.page-only')) element.hidden = state.pageZoom === null;
  const pageZoom = find('#page-zoom');
  const zoomText = `${state.pageZoom ?? state.zoom}%`;
  pageZoom.hidden = state.pageZoom === null || state.pageZoom === state.zoom;
  pageZoom.textContent = find('#zoom-reset').textContent = zoomText;
  pageZoom.title = pageZoom.ariaLabel = find('#zoom-reset').ariaLabel = withName(texts.zoomReset, zoomText);
  find('#insecure').hidden = !isInsecure(state.url);
  bookmark.hidden = state.isPrivate || !state.url || state.error !== null;
  bookmark.classList.toggle('on', state.bookmarked);
  bookmark.ariaLabel = texts[state.bookmarked ? 'removeBookmark' : 'addBookmark'];
  bookmark.title = state.keys.bookmark ? `${bookmark.ariaLabel} (${showKeys(state.keys.bookmark)})` : bookmark.ariaLabel;
  find<HTMLButtonElement>('#back').disabled = !state.canGoBack;
  find<HTMLButtonElement>('#forward').disabled = !state.canGoForward;
  find<HTMLButtonElement>('#reload').disabled = !state.url;
  find('#reload').hidden = state.loading;
  find('#stop').hidden = !state.loading;

  const isAsking = Boolean(state.login ?? state.share);
  find('main').hidden = state.url !== '' && state.error === null && !isAsking;
  find('#start').hidden = state.url !== '' || isAsking;
  find('#error').hidden = state.error === null || isAsking;
  renderQuestions(state, texts);
  if (state.error !== null) {
    const host = URL.parse(state.url)?.host || state.url;
    const { warning } = state;
    find('#error-title').textContent = texts[warning ? `${warning}Title` as const : 'errorTitle'];
    find('#error-text').textContent = withName(texts[warning ? `${warning}Text` as const : errorText(state.error)], host);
    find('#retry').hidden = warning !== null;
    find('#leave-page').hidden = find('#open-anyway').hidden = warning === null;
  }
  showHost();
  document.body.toggleAttribute('data-full-screen', state.fullScreen !== null);
  find('#fullscreen-note').textContent = state.fullScreen === null ? '' : state.fullScreen ? withName(texts.fullScreenNote, state.fullScreen) : texts.windowFullNote;
  document.body.toggleAttribute('data-private', state.isPrivate);
  document.body.dataset.ready = '';
}

drawIcons(document);
connectEditor(() => messages[state.language]);
connectHistory(() => messages[state.language]);
connectSettings(() => messages[state.language]);
connectSync(() => messages[state.language]);
connectSiteData(() => messages[state.language]);
connectExtensions(() => messages[state.language]);
connectProfiles(() => messages[state.language]);
connectImports(() => messages[state.language]);
connectFind();
connectGroups();
connectReport(() => messages[state.language]);
connectSupport();
connectSwitcher();
connectStyle(() => messages[state.language]);
find('#open-switcher').addEventListener('click', () => openSwitcher(state, messages[state.language]));
connectSide();
connectSplit();
connectBookmarkMenus();
connectQuestions();
connectTour(() => messages[state.language]);
let copiedTimer = 0;
mellow.onCopied(() => {
  const copied = find('#copied');
  clearTimeout(copiedTimer);
  copied.textContent = find('#announcement').textContent = messages[state.language].copied;
  copiedTimer = window.setTimeout(() => (copied.textContent = ''), copiedTime);
});
mellow.onFocusAddress(() => {
  address.focus();
  address.select();
});
find('#open-downloads').addEventListener('click', openDownloads);
mellow.onOpenPanel((name, detail) => {
  if (name === 'history') void openHistory();
  else if (name === 'downloads') openDownloads();
  else if (name === 'find') openFind();
  else if (name === 'switcher') openSwitcher(state, messages[state.language]);
  else if (name === 'group') editGroup(Number(detail), state);
  else if (name === 'style') editStyle(detail!, messages[state.language]);
  else if (name === 'bookmark') {
    renderBookmarks(bookmarks, messages[state.language]);
    editBookmark(detail!, bookmarks);
  }
  else openTour(messages[state.language]);
});
mellow.onState(render);
