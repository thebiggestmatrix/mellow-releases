import { profileColors, type TabGroup } from '../shared/commands.ts';

type Member = { group: TabGroup | null };
type Placed = Member & { pinned: boolean };

let nextId = 1;

export function newGroup(taken: readonly TabGroup['color'][]): TabGroup {
  return { id: nextId++, name: '', color: profileColors.find((color) => !taken.includes(color)) ?? profileColors[0], collapsed: false };
}

export function enter<T extends Member>(tabs: readonly T[], unit: readonly T[], group: TabGroup | null): T[] {
  const old = unit[0]!.group;
  const others = tabs.filter((tab) => !unit.includes(tab));
  const lastOf = (wanted: TabGroup | null) => (wanted ? others.findLastIndex((tab) => tab.group === wanted) : -1);
  const place = [lastOf(group), lastOf(old)].find((index) => index >= 0);
  for (const tab of unit) tab.group = group;
  return others.toSpliced(place === undefined ? tabs.indexOf(unit[0]!) : place + 1, 0, ...unit);
}

export function settle<T extends Placed>(tabs: readonly T[], unit: readonly T[], wanted?: TabGroup | null): void {
  const places = unit.map((tab) => tabs.indexOf(tab));
  const { group: own, pinned } = unit[0]!;
  const beside = (tab: T | undefined) => (tab?.pinned === pinned ? tab.group : null);
  const left = beside(tabs[Math.min(...places) - 1]);
  const right = beside(tabs[Math.max(...places) + 1]);
  const isElsewhere = (group: TabGroup) => tabs.some((tab) => tab.group === group && !unit.includes(tab));
  const asked = wanted === undefined ? own : wanted;
  const fits = asked && (asked === left || asked === right || !isElsewhere(asked));
  const group = left && left === right ? left : fits ? asked : null;
  for (const tab of unit) tab.group = group;
}

export function groupPlaces<T extends Placed>(tabs: readonly T[], group: TabGroup, isPair: (left: T, right: T) => boolean): number[] {
  const others = tabs.filter((tab) => tab.group !== group);
  const isPinned = tabs.some((tab) => tab.group === group && tab.pinned);
  const isOpen = (place: number) => {
    const [left, right] = [others[place - 1], others[place]];
    if (isPinned ? left && !left.pinned : right?.pinned) return false;
    return !right || (left?.pinned !== right.pinned || !(left && ((left.group && left.group === right.group) || isPair(left, right))));
  };
  return [...others.keys(), others.length].filter(isOpen);
}

export function moveGroup<T extends Placed>(tabs: readonly T[], group: TabGroup, to: number, isPair: (left: T, right: T) => boolean): T[] {
  const unit = tabs.filter((tab) => tab.group === group);
  const nearest = groupPlaces(tabs, group, isPair).reduce((best, each) => (Math.abs(each - to) < Math.abs(best - to) ? each : best));
  return tabs.filter((tab) => tab.group !== group).toSpliced(nearest, 0, ...unit);
}

export function rejoin(saved: readonly { group?: TabGroup; pinned?: boolean }[]): (TabGroup | null)[] {
  let last: TabGroup | null = null;
  return saved.map(({ group, pinned }, index) => (last = !group ? null : last && saved[index - 1]?.group?.id === group.id && saved[index - 1]?.pinned === pinned ? last : { ...group, id: nextId++ }));
}
