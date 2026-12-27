import type { TabState, UiState } from '../shared/commands.ts';
import { type Messages, withName } from '../shared/i18n.ts';
import { unreadIn } from '../shared/unread.ts';
import { createChip, updateChip } from './groups.ts';
import { drawIcons } from './icons.ts';
import { aimAt, markDropZone } from './split.ts';

const list = document.querySelector<HTMLUListElement>('#tabs')!;
const template = document.querySelector<HTMLTemplateElement>('#tab-template')!;
const dragThreshold = 5;

let cancelDrag = () => {};
let current: TabState[] = [];

const chipOf = (item: HTMLElement | undefined) => item?.dataset.group && Number(item.dataset.group);
const tabOf = (item: HTMLElement | undefined) => current.find(({ id }) => id === Number(item?.dataset.id));

function matesOf(tabs: TabState[], index: number): TabState[] {
  if (!tabs[index]?.split) return [];
  const start = tabs.findLastIndex(({ split }, at) => at <= index && split === 'left');
  const end = tabs.findIndex(({ split }, at) => at >= index && split === 'right');
  return tabs.slice(start, end + 1).filter((_tab, at) => start + at !== index);
}

function placeIn(items: HTMLElement[], to: number, dragged: TabState): { to: number; group: number | null } {
  const [before, after] = [items[to - 1], items[to]];
  const order = current.filter((tab) => tab !== dragged);
  const chip = chipOf(after);
  const next = chip ? current.findIndex(({ group }) => group?.id === chip) : after ? current.indexOf(tabOf(after)!) : current.length;
  const opened = chipOf(before);
  const [left, right] = [tabOf(before)?.group?.id, tabOf(after)?.group?.id];
  const joined = opened ? (current.some(({ group }) => group?.id === opened && !group.collapsed) || right === opened ? opened : null) : left && (left === right || left === dragged.group?.id) ? left : null;
  return { to: Math.min(next > current.indexOf(dragged) ? next - 1 : next, order.length), group: joined };
}

function createItem(id: number): HTMLLIElement {
  const item = document.importNode(template.content, true).querySelector('li')!;
  item.dataset.id = String(id);
  drawIcons(item);
  const close = () => mellow.send({ type: 'close-tab', id });
  item.querySelector('.tab')!.addEventListener('click', () => mellow.send({ type: 'select-tab', id }));
  item.querySelector('.close')!.addEventListener('click', close);
  item.querySelector('.sound')!.addEventListener('click', () => mellow.send({ type: 'mute-tab', id }));
  item.addEventListener('contextmenu', ({ clientX, clientY }) => mellow.send({ type: 'tab-menu', id, x: Math.max(0, Math.round(clientX)), y: Math.max(0, Math.round(clientY)) }));
  item.addEventListener('auxclick', (event) => {
    if (event.button === 1) close();
  });
  item.querySelector<HTMLElement>('.tab')!.addEventListener('pointerdown', (event) => {
    if (event.button === 0) startDrag(item, id, event);
  });
  return item;
}

function startDrag(item: HTMLElement, id: number, down: PointerEvent): void {
  const all = [...list.children] as HTMLElement[];
  const group = chipOf(item);
  const block = group ? all.filter((other) => other === item || tabOf(other)?.group?.id === group) : [item];
  const isVertical = document.body.dataset.layout === 'side';
  const spanOf = (other: HTMLElement) => {
    const { top, left, width, height } = other.getBoundingClientRect();
    return isVertical ? { start: top, end: top + height } : { start: left, end: left + width };
  };
  const items = all.filter(({ hidden }) => !hidden);
  const others = items.filter((other) => !block.includes(other));
  const from = items.indexOf(item);
  const shown = block.filter(({ hidden }) => !hidden);
  const start = spanOf(shown[0]!).start;
  const end = spanOf(shown.at(-1)!).end;
  const middle = (start + end) / 2;
  const centers = others.map((other) => (spanOf(other).start + spanOf(other).end) / 2);
  const step = end - start + parseFloat(getComputedStyle(list).columnGap);
  const listening = new AbortController();
  const staysWhole = Boolean(group) || (item.querySelector('[aria-current]') !== null && !item.matches('.left, .middle, .right'));
  const isJoined = matesOf(current, current.findIndex((tab) => tab.id === id)).some((mate) => mate.id === currentId) || (id === currentId && !group);
  let to = from;
  let moving = false;
  let place: number | null = null;

  const finish = () => {
    listening.abort();
    cancelDrag = () => {};
    markDropZone(null);
    list.classList.remove('dragging');
    for (const other of block) other.classList.remove('dragged');
    for (const other of items) other.style.translate = '';
  };
  cancelDrag = finish;

  const { signal } = listening;
  addEventListener(
    'pointermove',
    (event) => {
      const distance = isVertical ? event.clientY - down.clientY : event.clientX - down.clientX;
      if (!moving && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < dragThreshold) return;
      if (!moving) {
        moving = true;
        item.setPointerCapture(event.pointerId);
        list.classList.add('dragging');
        for (const other of block) other.classList.add('dragged');
      }
      place = staysWhole ? null : aimAt(event.clientX, event.clientY, isJoined);
      const edge = !group ? middle : distance < 0 ? start : end;
      to = place !== null ? from : centers.filter((center) => center < edge + distance).length;
      const push = (other: HTMLElement, shift: number) => (other.style.translate = shift ? `${isVertical ? '0 ' : ''}${shift}px` : '');
      others.forEach((other, index) => push(other, index >= from && index < to ? -step : index < from && index >= to ? step : 0));
      for (const other of block) push(other, distance);
    },
    { signal },
  );
  addEventListener(
    'pointerup',
    () => {
      finish();
      if (!moving) return;
      if (place !== null) return mellow.send({ type: 'split-tab', id, place });
      list.insertBefore(item, others[to] ?? null);
      if (group) {
        item.after(...block.slice(1));
        const rest = current.filter((tab) => tab.group?.id !== group);
        const next = others[to];
        const target = next ? rest.findIndex((tab) => (chipOf(next) ? tab.group?.id === chipOf(next) : tab === tabOf(next))) : rest.length;
        return mellow.send({ type: 'move-group', id, to: target });
      }
      const dragged = current.find((tab) => tab.id === id)!;
      mellow.send({ type: 'move-tab', id, ...placeIn(others, to, dragged) });
      mellow.send({ type: 'select-tab', id });
    },
    { signal },
  );
  addEventListener('pointercancel', finish, { signal });
  addEventListener('keydown', (event) => event.key === 'Escape' && finish(), { signal });
}

let currentId = 0;

function updateItem(item: HTMLElement, tab: TabState, isActive: boolean, mates: TabState[], texts: Messages): void {
  const name = tab.title || texts.newTab;
  const button = item.querySelector<HTMLButtonElement>('.tab')!;
  const close = item.querySelector<HTMLButtonElement>('.close')!;
  const icon = item.querySelector('img')!;
  const source = tab.asleep ? 'logo/sleeping-tab.svg' : tab.favicon || (tab.title ? '' : 'logo/icon-16px.svg');
  const sound = item.querySelector<HTMLButtonElement>('.sound')!;
  item.classList.toggle('asleep', tab.asleep);
  item.classList.toggle('pinned', tab.pinned);
  item.querySelector<HTMLElement>('.pin')!.hidden = !tab.pinned;
  item.querySelector('.unread')!.textContent = tab.pinned && !tab.asleep ? unreadIn(tab.title) : '';
  sound.hidden = !tab.sound;
  sound.classList.toggle('muted', tab.sound === 'muted');
  sound.ariaLabel = withName(tab.sound === 'muted' ? texts.unmuteNamed : texts.muteNamed, name);
  icon.alt = tab.asleep ? texts.asleep : '';
  if (source && icon.getAttribute('src') !== source) icon.setAttribute('src', source);
  icon.hidden = !source;
  item.querySelector<HTMLElement>('.page-icon')!.hidden = Boolean(source);
  item.querySelector('.title')!.textContent = name;
  const notes = [tab.pinned && texts.pinnedNote, mates.length > 0 && withName(texts.splitNote, mates.map(({ title }) => title || texts.newTab).join(', '))].filter(Boolean).join(', ');
  button.title = notes ? `${name} (${notes})` : name;
  button.ariaLabel = notes ? `${icon.alt} ${button.title}`.trim() : null;
  if (tab.group) item.dataset.color = tab.group.color;
  else delete item.dataset.color;
  item.hidden = Boolean(tab.group?.collapsed) && !isActive && !mates.some(({ id }) => id === currentId);
  for (const side of ['left', 'middle', 'right']) item.classList.toggle(side, tab.split === side);
  if (isActive) button.setAttribute('aria-current', 'true');
  else button.removeAttribute('aria-current');
  close.ariaLabel = withName(texts.closeTab, name);
}

let shown = '';

export function renderTabs({ tabs, currentId: shownId }: UiState, texts: Messages): void {
  current = tabs;
  currentId = shownId;
  const order = tabs.map(({ id, group }) => `${id}:${group?.id}:${group?.collapsed}`).join();
  if (order !== shown) cancelDrag();

  const keyOf = (item: HTMLElement) => (item.dataset.group ? `g${item.dataset.group}` : item.dataset.id!);
  const items = new Map(([...list.children] as HTMLElement[]).map((item) => [keyOf(item), item]));
  let place = 0;
  const put = (key: string, create: () => HTMLElement) => {
    const item = items.get(key) ?? create();
    items.delete(key);
    if (list.children[place] !== item) list.insertBefore(item, list.children[place] ?? null);
    place++;
    return item;
  };
  tabs.forEach((tab, index) => {
    const { group } = tab;
    const create = () => {
      const chip = createChip(group!.id);
      chip.addEventListener('pointerdown', (event) => event.button === 0 && startDrag(chip, group!.id, event));
      return chip;
    };
    if (group && tabs[index - 1]?.group?.id !== group.id) updateChip(put(`g${group.id}`, create), group, tab.pinned, tabs.filter((each) => each.group?.id === group.id).length, texts);
    const item = put(String(tab.id), () => createItem(tab.id));
    updateItem(item, tab, tab.id === currentId, matesOf(tabs, index), texts);
  });
  for (const item of items.values()) item.remove();

  const key = `${order} ${currentId}`;
  if (key !== list.dataset.shown) list.querySelector('[aria-current]')?.parentElement?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  list.dataset.shown = key;
  shown = order;
}

list.addEventListener(
  'wheel',
  (event) => {
    list.scrollLeft += event.deltaY + event.deltaX;
  },
  { passive: true },
);
new ResizeObserver(() => list.querySelector('[aria-current]')?.parentElement?.scrollIntoView({ inline: 'nearest', block: 'nearest' })).observe(list);
