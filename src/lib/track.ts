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

/** Gentle hills. Everything stands on this, the road included. */
export const height = (x: number, z: number) =>
  3.4 * Math.sin(x / 83 + 0.6) * Math.cos(z / 71) + 1.8 * Math.sin((x + z) / 47) + 0.05 * Math.max(0, Math.hypot(x, z * 1.3) - 330);

export function at(s: number) {
  s = wrap(s);
  const i = Math.floor(s), t = s - i, a = pts[i], b = pts[(i + 1) % LENGTH], c = pts[(i + LENGTH - 2) % LENGTH], d = pts[(i + 3) % LENGTH];
  const dir = unit(sub(d, c));
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: dir.x, dz: dir.z };
}

/** 1/m. Positive bends to the right. */
export function curve(s: number) {
  const a = at(s - 4), b = at(s + 4);
  return Math.asin(Math.max(-1, Math.min(1, a.dx * b.dz - a.dz * b.dx))) / 8;
}

const nearest = (p: P2) => pts.reduce((best, q, i) => (Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(pts[best].x - p.x, pts[best].z - p.z) ? i : best), 0);
export const distance = (x: number, z: number) => { let d = 1e9; for (let i = 0; i < LENGTH; i += 3) d = Math.min(d, (pts[i].x - x) ** 2 + (pts[i].z - z) ** 2); return Math.sqrt(d); };

const apexes = apex.map(nearest);
/** Where the car waits at each checkpoint, in lap order. The last corner is a double one. */
export const STOP_AT = [...apexes.slice(0, 6), Math.round((apexes[7] + apexes[8]) / 2)];

/** Speed in m/s for the cars that lap on their own: fast on straights, braking before bends. */
export const PACE = (() => {
  const v = pts.map((_, i) => Math.min(74, Math.sqrt(17 / Math.max(Math.abs(curve(i)), 1e-4))));
  for (let lap = 0; lap < 2; lap++) {
    for (let i = 0; i < LENGTH; i++) v[i] = Math.min(v[i], Math.sqrt(v[(i + LENGTH - 1) % LENGTH] ** 2 + 2 * 13));
    for (let i = LENGTH - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[(i + 1) % LENGTH] ** 2 + 2 * 26));
  }
  return v;
})();
