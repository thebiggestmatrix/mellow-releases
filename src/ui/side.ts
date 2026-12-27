import { sideWidths, type UiState } from '../shared/commands.ts';
import type { Messages } from '../shared/i18n.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const handle = find('#tabs-width');
const fold = find('#fold-tabs');
const { body } = document;
const strip = find('#tab-strip');
const step = 20;
const edge = 6;
const slack = 24;
const dwell = 120;
const farewell = 300;

let width = sideWidths.usual;
let isFolded = false;
let isDragging = false;
let canHide = false;
let isOut = false;
let timer = 0;

function preview(next: number): void {
  const folds = next < sideWidths.fold;
  body.classList.toggle('folded', folds);
  body.style.setProperty('--side-width', `${folds ? sideWidths.folded : Math.min(Math.max(next, sideWidths.narrowest), sideWidths.widest)}px`);
}

function slide(out: boolean): void {
  clearTimeout(timer);
  timer = 0;
  if (isOut === out) return;
  isOut = out;
  body.classList.toggle('side-out', out);
  mellow.send({ type: 'show-side', on: out });
}

function connectSliding(): void {
  const isInUse = () => strip.contains(document.activeElement) && document.hasFocus() && document.activeElement!.matches(':focus-visible');
  const approach = (isAtEdge: boolean) => {
    if (!isAtEdge) clearTimeout(timer);
    if (!isAtEdge) timer = 0;
    else timer ||= window.setTimeout(() => slide(true), dwell);
  };
  mellow.onEdge((isAtEdge) => canHide && !isOut && approach(isAtEdge));
  document.addEventListener('pointermove', ({ clientX, clientY, buttons }) => {
    if (!canHide || buttons) return;
    if (!isOut) approach(clientX < edge && clientY > strip.getBoundingClientRect().top);
    else if (clientX > strip.getBoundingClientRect().right + slack && !isInUse()) slide(false);
    else {
      clearTimeout(timer);
      timer = 0;
    }
  });
  document.documentElement.addEventListener('pointerleave', () => {
    clearTimeout(timer);
    timer = isOut && !isInUse() ? window.setTimeout(() => slide(false), farewell) : 0;
  });
  strip.addEventListener('focusin', () => canHide && isInUse() && slide(true));
  strip.addEventListener('focusout', () => requestAnimationFrame(() => {
    if (isOut && !isInUse() && !strip.matches(':hover')) slide(false);
  }));
}

export function renderSide({ sideWidth, sideFolded, layout, sideTabs }: UiState, texts: Messages): void {
  canHide = layout === 'side' && sideTabs === 'hidden';
  body.classList.toggle('side-hidden', canHide);
  if (!canHide) slide(false);
  width = sideWidth;
  isFolded = sideFolded;
  if (!isDragging) preview(isFolded ? sideWidths.folded : width);
  handle.ariaValueNow = String(isFolded ? sideWidths.folded : width);
  fold.ariaLabel = fold.title = isFolded ? texts.unfoldTabs : texts.foldTabs;
}

export function connectSide(): void {
  connectSliding();
  const resize = (next: number) => mellow.send({ type: 'resize-side', width: next });
  fold.addEventListener('click', () => mellow.send({ type: 'fold-side', on: !isFolded }));
  handle.addEventListener('dblclick', () => resize(sideWidths.usual));
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const grip = event.clientX - handle.getBoundingClientRect().left;
    const listening = new AbortController();
    const { signal } = listening;
    let next: number | null = null;
    const finish = () => {
      listening.abort();
      isDragging = false;
      mellow.send({ type: 'set-overlay', open: false });
      if (next === null) preview(isFolded ? sideWidths.folded : width);
      else resize(next);
    };
    isDragging = true;
    handle.setPointerCapture(event.pointerId);
    mellow.send({ type: 'set-overlay', open: true });
    handle.addEventListener('pointermove', ({ clientX }) => {
      next = Math.max(0, clientX - grip);
      preview(next);
    }, { signal });
    handle.addEventListener('lostpointercapture', finish, { signal });
    addEventListener('keydown', ({ key }) => {
      if (key !== 'Escape') return;
      next = null;
      finish();
    }, { signal });
  });
  handle.addEventListener('keydown', ({ key }) => {
    const { folded, narrowest, widest } = sideWidths;
    const next = { ArrowLeft: width <= narrowest ? folded : width - step, ArrowRight: isFolded ? narrowest : width + step, Home: folded, End: widest }[key];
    if (next !== undefined && !(key === 'ArrowLeft' && isFolded)) resize(next === folded ? next : Math.max(next, narrowest));
  });
}
