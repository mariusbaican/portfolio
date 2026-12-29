/** Turns a scroll position into a place on the lap. */
export type Stop = { s: number; from: number; to: number }; // waits at s between scroll positions from and to
/** `k` runs from 0, following the car, to 1, settled at the stop. `out` is true while driving away from it. */
export type Place = { s: number; stop: number; k: number; out: boolean };

export const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * t * (t * (6 * t - 15) + 10); };

const soft = (t: number) => t * t * (3 - 2 * t);

/** Pulls away, holds a steady speed, brakes. */
export const ride = (u: number, a = 0.3) => {
  const v = 1 / (1 - a);
  return u < a ? (v * u * u) / (2 * a) : u > 1 - a ? 1 - (v * (1 - u) ** 2) / (2 * a) : v * (u - a / 2);
};

export function place(stops: Stop[], y: number): Place {
  const last = stops.length - 1;
  if (y <= stops[0].to) return { s: stops[0].s, stop: 0, k: 1, out: true };
  if (y >= stops[last].from) return { s: stops[last].s, stop: last, k: 1, out: false };
  let i = 0;
  while (y > stops[i + 1].to) i++;
  const a = stops[i], b = stops[i + 1];
  if (y >= b.from) return { s: b.s, stop: i + 1, k: 1, out: y > (b.from + b.to) / 2 };
  const u = (y - a.to) / (b.from - a.to), out = u < 0.4;
  return { s: a.s + (b.s - a.s) * ride(u), stop: out ? i : i + 1, k: out ? 1 - soft(u / 0.4) : soft((u - 0.4) / 0.6), out };
}
