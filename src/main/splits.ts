import { clampShare } from '../shared/commands.ts';
import { mostPanes, type Shares } from '../shared/panes.ts';

type Split<T> = Shares & { members: T[] };

const clampShares = ({ share, level }: Shares): Shares => ({ share: clampShare(share), level: clampShare(level) });

export class Splits<T> {
  #all: Split<T>[] = [];

  membersOf(tab: T): readonly T[] {
    return this.#splitOf(tab)?.members ?? [];
  }

  sharesOf(tab: T): Shares | undefined {
    const split = this.#splitOf(tab);
    return split && { share: split.share, level: split.level };
  }

  join(host: T, tab: T, place: number, shares = this.sharesOf(host) ?? { share: 50, level: 50 }): boolean {
    const members = this.membersOf(host);
    if (host === tab || (members.length >= mostPanes && !members.includes(tab))) return false;
    this.leave(tab);
    const split = this.#splitOf(host);
    if (split) split.members.splice(place, 0, tab);
    else this.#all.push({ members: [host].toSpliced(place, 0, tab), ...clampShares(shares) });
    return true;
  }

  leave(tab: T): void {
    const split = this.#splitOf(tab);
    if (!split) return;
    split.members = split.members.filter((member) => member !== tab);
    if (split.members.length < 2) this.#all = this.#all.filter((each) => each !== split);
  }

  part(tab: T): void {
    this.#all = this.#all.filter(({ members }) => !members.includes(tab));
  }

  resize(tab: T, shares: Shares): void {
    const split = this.#splitOf(tab);
    if (split) Object.assign(split, clampShares(shares));
  }

  arrange(tabs: readonly T[], moved?: T): T[] {
    return this.#all.reduce((all, split) => {
      const { members } = split;
      if (!members.every((member) => all.includes(member))) return all;
      const placed = all.filter((tab) => members.includes(tab));
      if (all.indexOf(placed.at(-1)!) - all.indexOf(placed[0]!) === members.length - 1) {
        split.members = placed;
        return all;
      }
      const anchor = members.find((member) => member === moved) ?? members[0]!;
      const rest = all.filter((tab) => tab === anchor || !members.includes(tab));
      return rest.toSpliced(rest.indexOf(anchor), 1, ...members);
    }, [...tabs]);
  }

  #splitOf(tab: T): Split<T> | undefined {
    return this.#all.find(({ members }) => members.includes(tab));
  }
}
