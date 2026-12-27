const shortest = 60;

export type Direction = 'back' | 'forward';

export function directionOf(x: number, y: number): Direction | null {
  return Math.abs(x) >= shortest && Math.abs(x) >= 2 * Math.abs(y) ? (x < 0 ? 'back' : 'forward') : null;
}
