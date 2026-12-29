// Writes film/out/path.json: the road, racing line and camera of the brick-web corner, straight from the site's own code. Run: node film/path.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { HALF, LENGTH, LINE, PLOTS, STOP_AT, GATES, at, curve, line, lineCurve } from '../src/lib/track.ts';
import { SITES, lens, shoot } from '../src/lib/camera.ts';
import { place } from '../src/lib/timeline.ts';

const FRAMES = 240, stops = [{ s: 0, from: 0, to: 0 }, { s: STOP_AT[0], from: 1000, to: 1060, gate: true }, { s: STOP_AT[1], from: 2060, to: 2100 }];
const from = 560, to = 1250; // scroll positions: under the Projects bridge, into the corner, and away again
const road = Array.from({ length: LENGTH }, (_, i) => { const p = at(i); return [p.x, p.z, p.dx, p.dz, curve(i), LINE[i]]; });
const frames = Array.from({ length: FRAMES }, (_, f) => {
  const p = place(stops, from + ((to - from) * f) / (FRAMES - 1)), v = shoot(p, true), c = line(p.s);
  return { s: p.s, k: p.k, out: p.out, eye: v.eye.toArray(), look: v.look.toArray(), fov: lens(v, 16 / 9), side: v.side, car: [c.x, c.y, c.z, c.dx, c.dz], bend: lineCurve(p.s) };
});
mkdirSync(new URL('./out', import.meta.url), { recursive: true });
writeFileSync(new URL('./out/path.json', import.meta.url), JSON.stringify({ HALF, road, plots: PLOTS, stops: STOP_AT, gates: GATES, site: { ...SITES[0], view: SITES[0].view.toArray(), inward: SITES[0].inward.toArray() }, frames }));
const show = (f) => { const q = frames[f]; return `${f}: s ${q.s.toFixed(1)} k ${q.k.toFixed(2)} eye ${q.eye.map((v) => v.toFixed(1))} look ${q.look.map((v) => v.toFixed(1))} fov ${q.fov.toFixed(1)} side ${q.side.toFixed(2)}`; };
console.log('lap', LENGTH, 'stops', STOP_AT, 'gates', GATES, '\nsite', JSON.stringify(SITES[0])); for (const f of [0, 40, 80, 120, 150, 170, 200, 239]) console.log(show(f));
