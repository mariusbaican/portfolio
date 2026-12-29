/** The circuit. x runs right and z runs down the map, in metres. */
export type P2 = { x: number; z: number };
export const HALF = 6.2; // half the road's width

// Corners as [x, z, radius]. The lap runs right along the bottom, then anticlockwise.
const CORNERS: [number, number, number][] = [
  [250, 150, 42], [165, 0, 40], [310, -110, 38], [120, -165, 40], [40, -5, 38],
  [-90, -160, 38], [-150, 10, 60], [-268, 62, 36], [-240, 150, 36],
];
const START: P2 = { x: -10, z: 150 };
export const STEP = 1; // metres between samples, near enough

const sub = (a: P2, b: P2) => ({ x: a.x - b.x, z: a.z - b.z });
const unit = (a: P2) => { const l = Math.hypot(a.x, a.z); return { x: a.x / l, z: a.z / l }; };

function resample(pts: P2[]) {
  const at = [0];
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; at.push(at[i] + Math.hypot(q.x - p.x, q.z - p.z)); });
  const total = at[pts.length], n = Math.round(total / STEP), out: P2[] = [];
  for (let i = 0, j = 0; i < n; i++) {
    const s = (total * i) / n;
    while (at[j + 1] < s) j++;
    const t = (s - at[j]) / (at[j + 1] - at[j] || 1), a = pts[j], b = pts[(j + 1) % pts.length];
    out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }
  return out;
}

function layout() {
  const raw: P2[] = [START], apex: P2[] = [];
  CORNERS.forEach(([x, z, r], i) => {
    const before = i ? CORNERS[i - 1] : [START.x, START.z], after = CORNERS[(i + 1) % CORNERS.length], last = i === CORNERS.length - 1;
    const v = { x, z }, a = unit(sub({ x: before[0], z: before[1] }, v)), b = unit(sub(last ? START : { x: after[0], z: after[1] }, v));
    const half = Math.acos(a.x * b.x + a.z * b.z) / 2, reach = r / Math.tan(half), mid = unit({ x: a.x + b.x, z: a.z + b.z });
    const c = { x: x + (mid.x * r) / Math.sin(half), z: z + (mid.z * r) / Math.sin(half) };
    const from = Math.atan2(z + a.z * reach - c.z, x + a.x * reach - c.x), to = Math.atan2(z + b.z * reach - c.z, x + b.x * reach - c.x);
    const turn = Math.atan2(Math.sin(to - from), Math.cos(to - from));
    for (let k = 0; k <= 24; k++) raw.push({ x: c.x + r * Math.cos(from + (turn * k) / 24), z: c.z + r * Math.sin(from + (turn * k) / 24) });
    apex.push({ x: c.x + r * Math.cos(from + turn / 2), z: c.z + r * Math.sin(from + turn / 2) });
  });
  let pts = resample(raw);
  // Ease the bends in and out, so that steering never jumps.
  for (let k = 0; k < 60; k++) pts = pts.map((p, i) => { const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length]; return { x: (a.x + 2 * p.x + b.x) / 4, z: (a.z + 2 * p.z + b.z) / 4 }; });
  return { pts: resample(pts), apex };
}

const { pts, apex } = layout();
export const POINTS = pts;
export const LENGTH = pts.length;
export const wrap = (s: number) => ((s % LENGTH) + LENGTH) % LENGTH;

/** The middle of each checkpoint's plot, where its miniature stands. Filled in below, once the corners are known. */
export const PLOTS: { x: number; z: number; y: number }[] = [];
const hills = (x: number, z: number) => {
  const far = Math.max(0, Math.hypot(x * 0.86, z * 1.25) - 300), ridge = 0.75 + 0.45 * Math.sin(Math.atan2(z, x) * 5 + 1) + 0.25 * Math.sin(Math.atan2(z, x) * 11);
  return 3.4 * Math.sin(x / 83 + 0.6) * Math.cos(z / 71) + 1.8 * Math.sin((x + z) / 47) + ridge * 62 * (1 - Math.exp(-((far / 210) ** 2)));
};
/** Gentle rises, with bigger hills all round the circuit, levelled where a miniature stands. Everything stands on this, the road included. */
export const height = (x: number, z: number) => {
  let y = hills(x, z); for (const p of PLOTS) { const d = Math.hypot(x - p.x, z - p.z); if (d < 19) { const t = Math.min(1, (19 - d) / 6); // stops short of the road
    y += (p.y - y) * t * t * (3 - 2 * t); } } return y;
};

export function at(s: number) {
  s = wrap(s);
  const i = Math.floor(s), t = s - i, a = pts[i], b = pts[(i + 1) % LENGTH], way = (k: number) => unit(sub(pts[(k + 3) % LENGTH], pts[(k + LENGTH - 2) % LENGTH]));
  const u = way(i), v = way(i + 1), dir = unit({ x: u.x + (v.x - u.x) * t, z: u.z + (v.z - u.z) * t }); // turning evenly: a step here throws the car sideways
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: dir.x, dz: dir.z };
}

/** 1/m. Positive bends to the right. */
export function curve(s: number) {
  const a = at(s - 4), b = at(s + 4);
  return Math.asin(Math.max(-1, Math.min(1, a.dx * b.dz - a.dz * b.dx))) / 8;
}

const nearest = (p: P2) => pts.reduce((best, q, i) => (Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(pts[best].x - p.x, pts[best].z - p.z) ? i : best), 0);
/** How far a point is from the middle of the road. Asked tens of thousands of times while building the world, so each
 *  24 m square remembers which points of the road could be the nearest to anything inside it. */
const CELL = 24, squares = new Map<number, P2[]>();
export const distance = (x: number, z: number) => {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), key = (cx + 5000) * 10000 + cz + 5000; let list = squares.get(key);
  if (!list) { const mx = (cx + 0.5) * CELL, mz = (cz + 0.5) * CELL, all = pts.filter((_, i) => i % 3 === 0).map((p) => ({ p, d: Math.hypot(p.x - mx, p.z - mz) })), reach = Math.min(...all.map((q) => q.d)) + CELL * Math.SQRT2; squares.set(key, (list = all.filter((q) => q.d <= reach).map((q) => q.p))); }
  let d = 1e18; for (const p of list) { const a = p.x - x, b = p.z - z, e = a * a + b * b; if (e < d) d = e; } return Math.sqrt(d);
};

/** How far the car's middle may stray from the middle of the road. In corners its outer wheels just reach the kerb;
 *  on the straights, where there is nothing to gain, it keeps over a metre of tarmac between its wheels and the grass. */
const ROOM = (() => {
  const bend = Float64Array.from({ length: LENGTH }, (_, i) => Math.abs(curve(i)));
  let r = bend.map((_, i) => { let m = 0; for (let k = -24; k <= 24; k += 2) m = Math.max(m, bend[wrap(i + k)]); const u = Math.min(1, Math.max(0, (m - 0.003) / 0.01)), grid = Math.min(i, LENGTH - i) < 95; return HALF - 0.85 - (1 - u) * (grid ? 2.3 : 1.6); });
  for (let k = 0; k < 150; k++) r = r.map((v, i) => Math.min(v, (r[(i + LENGTH - 1) % LENGTH] + 2 * v + r[(i + 1) % LENGTH]) / 4 + 0.004));
  return r;
})();

/** The racing line, as metres to the right of the road's middle: the path with the least bending that still fits
 *  on the road. That alone makes it start wide, clip the inside of each corner and run wide again. */
export const LINE = (() => {
  let gap = 64, off = new Float64Array(Math.round(LENGTH / gap));
  for (; gap >= 4; gap /= 2) { // coarse to fine, or long bends would take forever to settle
    const n = Math.round(LENGTH / gap), next = new Float64Array(n), c = Array.from({ length: n }, (_, i) => at((i * LENGTH) / n)), was = off;
    for (let i = 0; i < n; i++) { const u = (i * was.length) / n, j = Math.floor(u); next[i] = was[j] + (was[(j + 1) % was.length] - was[j]) * (u - j); }
    // Plain arrays, kept up to date as the line moves: this runs hundreds of thousands of times before the page can show anything.
    const room = c.map((_, i) => ROOM[Math.round((i * LENGTH) / n) % LENGTH]), nx = Float64Array.from(c, (q) => -q.dz), nz = Float64Array.from(c, (q) => q.dx), x = Float64Array.from(c, (q, i) => q.x + nx[i] * next[i]), z = Float64Array.from(c, (q, i) => q.z + nz[i] * next[i]);
    for (let k = 0; k < 500; k++) for (let i = 0; i < n; i++) {
      const a = i < 2 ? i + n - 2 : i - 2, b = i < 1 ? n - 1 : i - 1, d = i + 1 < n ? i + 1 : 0, e = i + 2 < n ? i + 2 : i + 2 - n;
      const gx = x[a] - 4 * x[b] + 6 * x[i] - 4 * x[d] + x[e], gz = z[a] - 4 * z[b] + 6 * z[i] - 4 * z[d] + z[e];
      const o = Math.max(-room[i], Math.min(room[i], next[i] - (gx * nx[i] + gz * nz[i]) / 6)); next[i] = o; x[i] = c[i].x + nx[i] * o; z[i] = c[i].z + nz[i] * o;
    }
    off = next;
  }
  let fine = Float64Array.from({ length: LENGTH }, (_, i) => { const u = (i * off.length) / LENGTH, j = Math.floor(u); return off[j % off.length] + (off[(j + 1) % off.length] - off[j % off.length]) * (u - j); });
  for (let k = 0; k < 12; k++) fine = fine.map((v, i) => (fine[(i + LENGTH - 1) % LENGTH] + 2 * v + fine[(i + 1) % LENGTH]) / 4);
  return fine;
})();
const offset = (s: number) => { s = wrap(s); const i = Math.floor(s); return LINE[i] + (LINE[(i + 1) % LENGTH] - LINE[i]) * (s - i); };
const spot = (s: number) => { const p = at(s), o = offset(s); return { x: p.x - p.dz * o, z: p.z + p.dx * o }; };

/** Where the car is on the racing line, and which way it points. */
export function line(s: number) {
  const p = spot(s), a = spot(s - 1.5), b = spot(s + 1.5), d = unit(sub(b, a));
  return { ...p, y: height(p.x, p.z), dx: d.x, dz: d.z };
}
/** Bend of the racing line in 1/m. Positive is to the right. */
export function lineCurve(s: number) { const a = line(s - 4), b = line(s + 4); return Math.asin(Math.max(-1, Math.min(1, a.dx * b.dz - a.dz * b.dx))) / Math.hypot(b.x - a.x, b.z - a.z); }

/** The point near `s` where the line comes closest to the inside of the corner. */
const clip = (s: number) => { const side = Math.sign(curve(s)); let best = s; for (let i = s - 30; i <= s + 30; i++) if (LINE[wrap(i)] * side > LINE[wrap(best)] * side + 1e-3) best = i; return best; };
const apexes = apex.map(nearest);
/** Where the car waits at each checkpoint, in lap order. The last corner is a double one. */
export const STOP_AT = [...apexes.slice(0, 6).map(clip), Math.round((apexes[7] + apexes[8]) / 2)];

/** Where each sector begins: a footbridge over the road between two checkpoints. Projects, Experience, Education. */
export const GATES = [Math.round(STOP_AT[0] * 0.5), Math.round((STOP_AT[3] + STOP_AT[4]) / 2), Math.round((STOP_AT[5] + STOP_AT[6]) / 2)];
export const sectorAt = (s: number) => (s < GATES[1] ? 0 : s < GATES[2] ? 1 : 2);

/** The wall on the right of the main straight, from the middle of the road. Beside the grid it swings out, because the camera flies through there. */
export const pitWall = (i: number) => { const d = ((((i + LENGTH / 2) % LENGTH) + LENGTH) % LENGTH) - LENGTH / 2, ease = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); }; return HALF + 4 + 21 * ease((75 - d) / 35); };

STOP_AT.forEach((s, i) => { // on the inside of the corner; the last one further back, beside a faster bend
  const p = at(s), last = i === STOP_AT.length - 1, right = last || curve(s) < 0 ? -1 : 1, deep = last ? 38 : 28, back = last ? 9 : 0;
  const x = p.x - p.dz * right * deep - p.dx * back, z = p.z + p.dx * right * deep - p.dz * back; PLOTS.push({ x, z, y: hills(x, z) });
});
