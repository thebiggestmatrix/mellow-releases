export const flood = { most: 10_000, span: 5_000 };

export class Flood {
  readonly #counts = new Map<number | string, number>();
  #since = 0;

  add(key: number | string, now = performance.now()): 'pass' | 'stop' | 'drop' {
    if (now - this.#since >= flood.span) {
      this.#since = now;
      this.#counts.clear();
    }
    const count = (this.#counts.get(key) ?? 0) + 1;
    this.#counts.set(key, count);
    if (count < flood.most) return 'pass';
    return count === flood.most ? 'stop' : 'drop';
  }

  forget(key: number | string): void {
    this.#counts.delete(key);
  }
}
