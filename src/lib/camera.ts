/** Where the camera is and what it looks at, for any place on the lap. No drawing here, so it can be tested. */
import { Vector3 } from 'three';
import { LENGTH, PLOTS, STOP_AT, at, curve, height, line } from './track.ts';
import { smooth, type Place } from './timeline.ts';

/** `side`: which way the picture slides to make room for the words. 1 right, -1 left, 0 not at all. */
export type Shot = { eye: Vector3; look: Vector3; fov: number; side: number };
/** The ground at a checkpoint. `inward` points to the inside of the corner, `view` is where Pallow's camera looks. */
export type Site = { x: number; z: number; y: number; view: Vector3; inward: Vector3; ahead: Vector3; cx: number; cz: number };

export const PALLOW = 2, PLACES = [0, ...STOP_AT, LENGTH], BOARD = { h: 17, y: 17 / 2 + 3.2 };
export const SITES: Site[] = STOP_AT.map((s, i) => {
  const p = at(s), right = i === 6 || curve(s) < 0 ? -1 : 1; // -1: a left-hander
  const inward = new Vector3(-p.dz * right, 0, p.dx * right), ahead = new Vector3(p.dx, 0, p.dz);
  return { ...PLOTS[i], view: ahead.clone().multiplyScalar(right), inward, ahead, cx: p.x, cz: p.z };
});

const up = new Vector3(0, 1, 0), mix = (a: number, b: number, t: number) => a + (b - a) * t;
const TAU = Math.PI * 2;

/** Behind the car and a little above it. */
export function chase(s: number, wide: boolean, speed = 0): Shot {
  const back = wide ? 16 : 21, car = line(s), a = line(s - back), c = at(s - back), b = line(s + (wide ? 26 : 16)); // aimed well up the road, for sky and hills rather than asphalt
  return { eye: new Vector3(mix(a.x, c.x, 0.35), car.y + (wide ? 4.6 : 6.8), mix(a.z, c.z, 0.35)), look: new Vector3(b.x, b.y + (wide ? 1.7 : 0.6), b.z), fov: (wide ? 40 : 50) + speed * 9, side: 0 };
}

/** Settled at a stop. On corners: in front of the car on the outside, looking back at it, with the miniature beyond. */
export function rest(i: number, wide: boolean): Shot {
  const car = line(PLACES[i]);
  if (i === 0 || i === PLACES.length - 1)
    return { eye: new Vector3(car.x + (wide ? 8.4 : 10.5), car.y + (wide ? 2.05 : 3.4), car.z + (wide ? 5.2 : 6.4)), look: new Vector3(car.x - 0.1, car.y + 0.62, car.z), fov: wide ? 34 : 44, side: 0.8 };
  const s = SITES[i - 1];
  if (i === PALLOW) { // square on to the board, exactly as far away as fills the screen
    const look = new Vector3(s.x, s.y + BOARD.y, s.z);
    return { eye: look.clone().addScaledVector(s.view, -BOARD.h / 2 / Math.tan((17 * Math.PI) / 180)), look, fov: 34, side: 0 };
  }
  const right = s.view.dot(s.ahead) > 0, far = wide ? 1 : 1.25;
  const look = new Vector3(car.x, car.y + 3.2, car.z).addScaledVector(s.inward, wide ? 13.5 : 13); // between the car and the miniature behind it
  const eye = new Vector3(car.x, 0, car.z).addScaledVector(s.ahead, (wide ? 18.5 : 11) * far).addScaledVector(s.inward, (wide ? -19.5 : -27) * far);
  eye.y = Math.max(car.y, height(eye.x, eye.z)) + (wide ? 8.5 : 12);
  return { eye, look, fov: wide ? 40 : 56, side: right ? -1 : 1 };
}

export function shoot({ s, stop, k, out }: Place, wide: boolean, speed = 0): Shot {
  const a = chase(s, wide, speed), b = rest(stop, wide), shot: Shot = { eye: new Vector3(), look: new Vector3(), fov: mix(a.fov, b.fov, k) - (wide || stop === PALLOW ? 0 : Math.sin(k * Math.PI) * 13) /* a tall screen would be half gravel */, side: b.side * k };
  if (stop === PALLOW && out) { // straight back until the whole board is in the picture, and only then round to the car
    const u = 1 - k, back = b.eye.clone().addScaledVector(SITES[PALLOW - 1].view, -26).addScaledVector(up, 3); shot.eye.copy(b.eye).multiplyScalar((1 - u) ** 2).addScaledVector(back, 2 * u * (1 - u)).addScaledVector(a.eye, u * u);
    shot.eye.y = Math.max(shot.eye.y, height(shot.eye.x, shot.eye.z) + 2.5); shot.look.lerpVectors(b.look, a.look, smooth((u - 0.4) / 0.5)); return shot;
  }
  if (stop === PALLOW) { shot.eye.lerpVectors(a.eye, b.eye, k * (0.45 + 0.55 * k)).addScaledVector(up, Math.sin(k * Math.PI) * 3); shot.look.lerpVectors(a.look, b.look, smooth(k * 1.35)); return shot; } // eyes on the board early, or the car drops away and leaves only grass
  const p = line(s), car = new Vector3(p.x, p.y + 1, p.z);
  if (out && stop) { // like a trackside camera: stay put, turn with the car as it goes by, then give chase
    shot.eye.lerpVectors(a.eye, b.eye, k); shot.look.lerpVectors(car, b.look, smooth((k - 0.8) / 0.2)).lerp(a.look, 1 - smooth(k / 0.6));
    const pass = Math.sin(k * Math.PI), away = SITES[stop - 1]; shot.eye.y = Math.max(shot.eye.y - pass * 3.4, height(shot.eye.x, shot.eye.z) + 2.5); if (away) shot.eye.addScaledVector(away.inward, -pass * 5); return shot;
  }
  // Coming in, and leaving the grid: swing wide round the outside of the car, between behind it and in front of it, always looking at it.
  const site = SITES[stop - 1], right = site ? site.view.dot(site.ahead) > 0 : false, from = a.eye.clone().sub(car), q = line(PLACES[stop]), to = b.eye.clone().sub(new Vector3(q.x, q.y + 1, q.z));
  const t0 = Math.atan2(from.z, from.x), t1 = Math.atan2(to.z, to.x) - Math.atan2(q.dz, q.dx) + Math.atan2(p.dz, p.dx), spin = right ? (((t1 - t0) % TAU) + TAU) % TAU : -((((t0 - t1) % TAU) + TAU) % TAU);
  const turn = t0 + spin * k, reach = mix(Math.hypot(from.x, from.z), Math.hypot(to.x, to.z), k) + Math.sin(k * Math.PI) * 7;
  shot.eye.set(car.x + Math.cos(turn) * reach, car.y + mix(from.y, to.y, k) + Math.sin(k * Math.PI) * 2, car.z + Math.sin(turn) * reach);
  shot.eye.y = Math.max(shot.eye.y, height(shot.eye.x, shot.eye.z) + 2);
  shot.look.lerpVectors(a.look, car, smooth(k / 0.35)).lerp(b.look.clone().sub(new Vector3(q.x, q.y + 1, q.z)).applyAxisAngle(up, Math.atan2(q.dz, q.dx) - Math.atan2(p.dz, p.dx)).add(car), smooth((k - 0.6) / 0.4)); // the resting view, carried along with the car
  return shot;
}

/** On tall screens the picture sits between the menu and the words, however many there are, and moves there as they appear. `top`: where the words begin, as a share of the height. */
export const settle = (k: number) => smooth((k - 0.45) / 0.55);
export const lift = (stop: number, k: number, top: number, menu: number, wide = false) => wide ? (stop === PALLOW ? 0 : -0.11 * Math.sin(k * Math.PI)) /* between stops, more of the view and less of the verge */ : mix(-0.1, stop === PALLOW ? -0.1 : stop === 0 || stop === PLACES.length - 1 ? 0.14 : Math.max(0.05, Math.min(0.27, 0.47 - (menu + top) / 2)), settle(k));

/** Long words leave a low strip for the picture: stand back until the building fits in it. */
export const room = (stop: number, k: number, top: number, menu: number) => mix(1, stop === PALLOW || stop === 0 || stop === PLACES.length - 1 ? 1 : Math.max(1, Math.min(1.35, 0.3 / (top - menu))), settle(k));

/** Squarer windows get a wider lens at the stops, so the miniature isn't cut off at the side. */
export const lens = ({ fov, side }: Shot, aspect: number, back = 1) => { const narrow = aspect > 0.95 && aspect < 1.5 ? mix(1, 1.5 / aspect, Math.abs(side)) : 1; return (Math.atan(Math.tan((fov * Math.PI) / 360) * narrow * back) * 360) / Math.PI; };
