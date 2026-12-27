import { ipcRenderer } from 'electron';
import type { Tuning } from '../shared/commands.ts';
import { advance, glides, isOver, type Motion } from '../shared/glide.ts';

const notch = 120;
const longestFrame = 0.05;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let glide: { box: Element; reach: number; pull: number; motion: Motion; shown: number; time: number } | null = null;
let chosen: (typeof glides)[keyof typeof glides] | null = null;

function boxUnder(event: WheelEvent): Element | null {
  const { documentElement, scrollingElement, body, fullscreenElement } = document;
  if (fullscreenElement) return null;
  const pageOverflow = getComputedStyle(documentElement).overflowY;
  for (const element of event.composedPath()) {
    if (!(element instanceof Element)) continue;
    if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement) return null;
    const isPage = element === scrollingElement;
    if (!isPage && (element === documentElement || (element === body && pageOverflow === 'visible'))) continue;
    const { overflowY, scrollSnapType, overscrollBehaviorY } = getComputedStyle(element);
    const overflow = isPage && pageOverflow === 'visible' && body ? getComputedStyle(body).overflowY : isPage ? pageOverflow : overflowY;
    const room = element.scrollHeight - element.clientHeight;
    if (room <= 0 || !(isPage ? !/hidden|clip/.test(overflow) : /auto|scroll/.test(overflow))) continue;
    if (scrollSnapType !== 'none') return null;
    if (event.deltaY < 0 ? element.scrollTop > 0 : element.scrollTop < room - 1) return element;
    if (overscrollBehaviorY !== 'auto') return null;
  }
  return null;
}

function move(now: number): void {
  if (!glide) return;
  const { box, pull, motion, shown, time } = glide;
  if (!box.isConnected || Math.abs(box.scrollTop - shown) > 2) return void (glide = null);
  glide.motion = advance(motion, pull, Math.min(Math.max(now - time, 0) / 1000, longestFrame));
  glide.time = now;
  const isDone = isOver(glide.motion);
  box.scrollTo({ top: isDone ? motion.target : glide.motion.place, behavior: 'instant' });
  glide.shown = box.scrollTop;
  if (isDone) glide = null;
  else requestAnimationFrame(move);
}

function turn(event: WheelEvent): void {
  const { wheelDeltaY } = event as WheelEvent & { wheelDeltaY: number };
  if (!chosen || !event.isTrusted || event.defaultPrevented || !event.cancelable || event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return;
  if (!event.deltaY || event.deltaX || wheelDeltaY % notch || wheelDeltaY === -3 * event.deltaY || calm.matches) return;
  const isMoving = glide && event.composedPath().includes(glide.box);
  const box = isMoving ? glide!.box : boxUnder(event);
  if (!box) return;
  event.preventDefault();
  if (!isMoving) {
    const isIdle = !glide;
    const place = box.scrollTop;
    glide = { box, ...chosen, motion: { place, target: place, speed: 0 }, shown: place, time: performance.now() };
    if (isIdle) requestAnimationFrame(move);
  }
  const { motion, reach } = glide!;
  motion.target = Math.min(Math.max(motion.target + event.deltaY * reach, 0), box.scrollHeight - box.clientHeight);
}

function listenLast(): void {
  removeEventListener('wheel', turn);
  addEventListener('wheel', turn, { passive: false, once: true });
}

function choose(name: Tuning['scrolling'] | undefined): void {
  chosen = name && name !== 'normal' ? glides[name] : null;
  removeEventListener('wheel', listenLast, { capture: true });
  if (chosen) addEventListener('wheel', listenLast, { capture: true, passive: false });
  else glide = null;
}

export function watchScrolling(): void {
  ipcRenderer.on('page:scrolling', (_event, name: Tuning['scrolling']) => choose(name));
  ipcRenderer.invoke('page:scrolling').then(choose, () => undefined);
}
