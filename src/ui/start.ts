import type { UiState } from '../shared/commands.ts';

const { body, documentElement } = document;
const clock = document.querySelector<HTMLTimeElement>('#clock')!;
const minute = 60_000;

let timer: number | undefined;
let wanted = false;
let bookmarksTab = -1;
let activeTab = -1;

export function showBookmarks(isNewTab: boolean): void {
  if (isNewTab) wanted = true;
  else {
    bookmarksTab = activeTab;
    body.dataset.start += ' bookmarks';
  }
}

function tick(): void {
  const now = new Date();
  clock.textContent = now.toLocaleTimeString([], { timeStyle: 'short' });
  timer = window.setTimeout(tick, minute - (now.getTime() % minute));
}

export function renderStart({ activeId, start, background, image, profile, isPrivate, layout }: UiState): void {
  if (wanted && activeId !== activeTab) {
    wanted = false;
    bookmarksTab = activeId;
  }
  activeTab = activeId;
  body.dataset.layout = layout;
  body.dataset.background = isPrivate ? 'plain' : background;
  body.dataset.start = [...start, ...(bookmarksTab === activeId ? ['bookmarks'] : [])].join(' ');
  if (background === 'image' && !isPrivate) documentElement.style.setProperty('--picture', `url("/background/${profile}?${image}")`);
  const hasClock = start.includes('clock') && !isPrivate;
  if (hasClock && timer === undefined) tick();
  if (hasClock) return;
  clearTimeout(timer);
  timer = undefined;
}
