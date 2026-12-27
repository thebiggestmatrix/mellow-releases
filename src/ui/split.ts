import { clampShare, narrowestShare, type UiState } from '../shared/commands.ts';
import type { Messages } from '../shared/i18n.ts';
import { type Cell, cellsOf, placeOf, type Shares } from '../shared/panes.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const stage = find('#stage');
const main = find('main');
const split = find('#split');
const template = find<HTMLTemplateElement>('#pane-template');
const dropZone = find('#drop-zone');
const glance = find('#glance');
const dividers = { share: find('#divider'), level: find('#divider-rows') };
const step = 5;

let shares: Shares = { share: 50, level: 50 };
let count = 1;

const cover = (open: boolean) => mellow.send({ type: 'set-overlay', open });

const put = (element: HTMLElement, cell: Cell | undefined) => Object.assign(element.dataset, cell ?? { column: 'whole', row: 'whole' });

export function markDropZone(cell: Cell | null): void {
  if (dropZone.hidden !== (cell === null)) cover(cell !== null);
  dropZone.hidden = cell === null;
  if (cell) put(dropZone, cell);
}

export function aimAt(x: number, y: number, isJoined: boolean): number | null {
  const { left, top, right, bottom, width, height } = stage.getBoundingClientRect();
  const total = isJoined ? count : count + 1;
  const isInside = x >= left && x <= right && y >= top && y <= bottom;
  const place = isInside ? placeOf(total, x < left + (width * shares.share) / 100 ? 'left' : 'right', y < top + (height * shares.level) / 100 ? 'top' : 'bottom') : -1;
  markDropZone(cellsOf(total)[place] ?? null);
  return place < 0 ? null : place;
}

function resize(change: Partial<Shares>): void {
  const next = { ...shares, ...change };
  shares = { share: clampShare(next.share), level: clampShare(next.level) };
  mellow.send({ type: 'resize-split', ...shares });
}

export function renderSplit(state: UiState, texts: Messages): void {
  const toggle = find('#toggle-split');
  toggle.title = toggle.ariaLabel = state.split ? texts.endSplit : texts.splitView;
  toggle.classList.toggle('on', state.split !== null);
  split.hidden = !state.split || state.glance !== null;
  if (glance.hidden && state.glance !== null) (document.activeElement as HTMLElement).blur();
  glance.hidden = state.glance === null;
  document.body.dataset.pane = state.glance === null ? 'plain' : 'glance';
  glance.querySelector('.title')!.textContent = state.glance;
  count = state.split?.others.length ?? 1;
  shares = state.split ?? { share: 50, level: 50 };
  const cells = cellsOf(count);
  find('#split-glance').hidden = cellsOf(count + 1).length === 0;
  for (const name of ['share', 'level'] as const) {
    stage.style.setProperty(`--${name}`, String(shares[name]));
    dividers[name].ariaValueNow = String(Math.round(shares[name]));
  }
  dividers.level.hidden = count < 3;
  put(dividers.level, { column: count === 3 ? 'right' : 'whole', row: 'whole' });
  const { place = 0, others = [] } = state.split ?? {};
  put(main, state.glance === null ? cells[place] : undefined);
  const first = state.tabs.findIndex(({ id }) => id === state.currentId) - place;
  const covered = [...others.keys()].filter((index) => others[index] !== null);
  const panes = split.getElementsByClassName('other-pane');
  while (panes.length > covered.length) panes[0]!.remove();
  while (panes.length < covered.length) split.prepend(template.content.cloneNode(true));
  covered.forEach((index, at) => {
    const pane = panes[at] as HTMLElement;
    put(pane, cells[index]);
    pane.dataset.tab = String(state.tabs[first + index]?.id);
    pane.querySelector('.title')!.textContent = others[index] || texts.newTab;
    pane.querySelector('.go')!.textContent = texts.goToPane;
  });
}

function connectDivider(name: keyof Shares, lessKey: string, moreKey: string): void {
  const divider = dividers[name];
  const isLevel = name === 'level';
  divider.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const area = stage.getBoundingClientRect();
    const own = divider.getBoundingClientRect();
    const [start, length, gap, grip] = isLevel ? [area.top, area.height, own.height, event.clientY - own.top] : [area.left, area.width, own.width, event.clientX - own.left];
    const listening = new AbortController();
    const { signal } = listening;
    const finish = () => {
      listening.abort();
      cover(false);
    };
    divider.setPointerCapture(event.pointerId);
    cover(true);
    divider.addEventListener('pointermove', ({ clientX, clientY }) => resize({ [name]: (((isLevel ? clientY : clientX) - grip - start) / (length - gap)) * 100 }), { signal });
    divider.addEventListener('lostpointercapture', finish, { signal });
  });
  divider.addEventListener('dblclick', () => resize({ [name]: 50 }));
  divider.addEventListener('keydown', (event) => {
    const next = { [lessKey]: shares[name] - step, [moreKey]: shares[name] + step, Home: narrowestShare, End: 100 - narrowestShare }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    resize({ [name]: next });
  });
}

export function connectSplit(): void {
  connectDivider('share', 'ArrowLeft', 'ArrowRight');
  connectDivider('level', 'ArrowUp', 'ArrowDown');
  split.addEventListener('click', ({ target }) => {
    const pane = (target as Element).closest<HTMLElement>('.other-pane');
    if (pane) mellow.send({ type: 'select-tab', id: Number(pane.dataset.tab) });
  });
  glance.addEventListener('click', ({ target }) => target === glance && mellow.send({ type: 'close-glance' }));
  for (const type of ['keep-glance', 'split-glance', 'close-glance'] as const) find(`#${type}`).addEventListener('click', () => mellow.send({ type }));
  addEventListener('keydown', ({ key, target }) => {
    if (key === 'Escape' && !glance.hidden && !(target as Element).closest('header, #find-bar, [popover], dialog')) mellow.send({ type: 'close-glance' });
  });
}
