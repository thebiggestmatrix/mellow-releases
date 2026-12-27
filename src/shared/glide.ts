export const glides = {
  light: { reach: 1.15, pull: 18 },
  medium: { reach: 1.45, pull: 13 },
  strong: { reach: 1.8, pull: 9 },
};

export type Motion = { place: number; target: number; speed: number };

export function advance({ place, target, speed }: Motion, pull: number, seconds: number): Motion {
  const rest = place - target;
  const push = (speed + pull * rest) * seconds;
  const fade = Math.exp(-pull * seconds);
  return { place: target + (rest + push) * fade, target, speed: (speed - pull * push) * fade };
}

export const isOver = ({ place, target, speed }: Motion) => Math.abs(place - target) < 0.5 && Math.abs(speed) < 20;
