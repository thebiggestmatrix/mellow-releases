import { ipcRenderer } from 'electron';

const needed = 300;
const pause = 300;

let pull = 0;
let isSpent = true;
let last = 0;

function goesSideways(event: WheelEvent): boolean {
  const { scrollingElement, documentElement, body } = document;
  for (const element of event.composedPath()) {
    if (!(element instanceof Element)) continue;
    const isPage = element === scrollingElement;
    const { overflowX, overscrollBehaviorX } = getComputedStyle(element);
    const room = element.scrollWidth - element.clientWidth;
    const scrolls = isPage ? ![documentElement, body].some((each) => each && /hidden|clip/.test(getComputedStyle(each).overflowX)) : /auto|scroll/.test(overflowX);
    if (overscrollBehaviorX !== 'auto') return true;
    if (room <= 0 || !scrolls) continue;
    const place = Math.abs(element.scrollLeft);
    const isBackwards = getComputedStyle(element).direction === 'rtl' ? event.deltaX > 0 : event.deltaX < 0;
    if (isBackwards ? place > 0 : place < room - 1) return true;
  }
  return false;
}

function swipe(event: WheelEvent): void {
  const { deltaX, deltaY, timeStamp } = event;
  if (!event.isTrusted || !deltaX || event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return;
  if (timeStamp - last > pause) {
    pull = 0;
    isSpent = false;
  }
  last = timeStamp;
  if (isSpent) return;
  if (event.defaultPrevented || Math.abs(deltaY) >= Math.abs(deltaX) || goesSideways(event)) return void (isSpent = true);
  pull += deltaX;
  if (Math.abs(pull) < needed) return;
  isSpent = true;
  ipcRenderer.send('page:swipe', Math.sign(pull));
}

function listenLast(): void {
  removeEventListener('wheel', swipe);
  addEventListener('wheel', swipe, { passive: true, once: true });
}

export function watchSwiping(): void {
  addEventListener('wheel', listenLast, { capture: true, passive: true });
}
