import test from 'node:test';
import assert from 'node:assert/strict';
import { distance, LENGTH, LINE, POINTS, STOP_AT, HALF, at, curve, height, line, lineCurve, pitWall } from '../src/lib/track.ts';
import { PerspectiveCamera, Vector3 } from 'three';
import { PALLOW, PLACES, SITES, lens, lift, shoot } from '../src/lib/camera.ts';
import { place, type Stop } from '../src/lib/timeline.ts';

// The page as it is on a 900px tall screen: legs of 230vh, 110vh longer into a new sector.
const LAP: Stop[] = (() => { let y = 0; return PLACES.map((s, i) => { const gate = [1, 5, 7].includes(i); if (i) y += 2070 + (gate ? 990 : 0); const from = y; y += 690; return { s, from, to: y, gate }; }); })();

test('the circuit closes, never crosses itself and has no kinks', () => {
  for (let i = 0; i < LENGTH; i++) {
    const a = POINTS[i], b = POINTS[(i + 1) % LENGTH];
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1.1, `gap at ${i}`);
    assert.ok(Math.abs(curve(i)) < 1 / 25, `too tight at ${i}`);
    for (let j = i + 80; j < LENGTH && j - i < LENGTH - 80; j += 4) assert.ok(Math.hypot(a.x - POINTS[j].x, a.z - POINTS[j].z) > HALF * 4, `${i} runs into ${j}`);
  }
});

test('checkpoints come in lap order, each in a real corner', () => {
  STOP_AT.forEach((s, i) => { assert.ok(i === 0 || s > STOP_AT[i - 1] + 80); });
  STOP_AT.slice(0, 6).forEach((s) => assert.ok(Math.abs(curve(s)) > 1 / 60));
});

test('scrolling moves the car forwards only, without jumps, and waits at every stop', () => {
  const stops: Stop[] = [0, ...STOP_AT, LENGTH].map((s, i) => ({ s, from: i * 2000, to: i * 2000 + 700 }));
  let before = place(stops, 0);
  for (let y = 0; y <= 16700; y += 5) {
    const p = place(stops, y);
    assert.ok(p.s >= before.s && p.s - before.s < 6, `jump at ${y}`);
    assert.ok(Math.abs(p.k - before.k) < 0.05 || p.stop !== before.stop, `camera cut at ${y}`);
    before = p;
  }
  stops.forEach((q, i) => assert.deepEqual(place(stops, q.from + 300), { s: q.s, stop: i, k: 1, out: i === 0 }));
  const a = at(0), b = at(LENGTH);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-6);
});

test('the racing line uses the whole road, clips every apex and bends less than the road', () => {
  const total = (f: (s: number) => number) => Array.from({ length: LENGTH }, (_, i) => f(i) ** 2).reduce((a, b) => a + b);
  assert.ok(LINE.every((o) => Math.abs(o) <= HALF - 0.85));
  assert.ok(total(lineCurve) < total(curve) * 0.9, `${total(lineCurve)} against ${total(curve)}`);
  STOP_AT.slice(0, 6).forEach((s, i) => assert.ok(LINE[s] * Math.sign(curve(s)) > HALF - 1.3, `misses apex ${i + 1}: ${LINE[s]}`));
});

for (const wide of [true, false]) test(`the camera never whips round or stares at the ground (${wide ? 'wide' : 'tall'} screen)`, () => {
  const stops = LAP;
  const dir = (y: number) => { const p = place(stops, y), v = shoot(p, wide); return { d: v.look.clone().sub(v.eye).normalize(), v, p }; };
  let a = dir(0), worst = { turn: 0, y: 0 }, steep = { down: 0, y: 0 };
  for (let y = 8; y <= stops[stops.length - 1].from; y += 8) {
    const b = dir(y), turn = (a.d.angleTo(b.d) * 180) / Math.PI, down = (-Math.asin(b.d.y) * 180) / Math.PI;
    if (turn > worst.turn) worst = { turn, y }; if (down > steep.down) steep = { down, y };
    assert.ok(a.v.eye.distanceTo(b.v.eye) < 4, `camera jumps at ${y}`);
    assert.ok(b.v.eye.y > height(b.v.eye.x, b.v.eye.z) + 1, `under the ground at ${y}`);
    a = b;
  }
  console.log(wide ? 'wide' : 'tall', 'fastest turn', worst, 'steepest', steep);
  assert.ok(worst.turn < 3.3, `turns ${worst.turn} degrees in 8px at ${worst.y}`);
  assert.ok(steep.down < 36, `looks ${steep.down} degrees down at ${steep.y}`);
});

for (const [W, H] of [[1440, 900], [390, 844]]) test(`the car stays in the picture all the way round (${W}x${H})`, () => {
  const wide = W > H, stops: Stop[] = LAP, cam = new PerspectiveCamera(), lost: string[] = [];
  for (let y = 0; y <= stops[stops.length - 1].from; y += 16) {
    const p = place(stops, y), v = shoot(p, wide), c = line(p.s); if (p.stop === PALLOW && p.k > 0.12) continue; // there the billboard is the subject
    cam.fov = lens(v, W / H); cam.aspect = W / H; cam.position.copy(v.eye); cam.lookAt(v.look); cam.setViewOffset(W, H, wide ? -W * 0.2 * v.side : 0, H * lift(p.stop, p.k, 0.45, 0.11, wide), W, H); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const q = new Vector3(c.x, c.y + 0.6, c.z).project(cam); if (Math.abs(q.x) > 0.92 || Math.abs(q.y) > 0.92 || q.z > 1) lost.push(`${y}: stop ${p.stop} k ${p.k.toFixed(2)} at ${q.x.toFixed(2)}, ${q.y.toFixed(2)}`);
  }
  assert.deepEqual(lost, []);
});

test('on the straights the car keeps a metre of tarmac beside it, and more on the grid', () => {
  for (let i = 0; i < LENGTH; i++) { let bend = 0; for (let k = -40; k <= 40; k += 4) bend = Math.max(bend, Math.abs(curve(i + k))); if (bend < 0.003) assert.ok(Math.abs(LINE[i]) <= HALF - 2.1, `${LINE[i]} at ${i}`); }
  assert.ok(Math.abs(LINE[0]) <= HALF - 3);
});

for (const [W, H] of [[1440, 900], [1920, 1080], [1280, 720], [1024, 768], [390, 844]]) test(`every project's building fits in the picture at its stop (${W}x${H})`, () => {
  const wide = W / H > 0.95, cam = new PerspectiveCamera();
  for (const top of wide ? [0] : [0.36, 0.45, 0.6]) STOP_AT.forEach((s, i) => {
    if (i === PALLOW - 1) return; const v = shoot({ s, stop: i + 1, k: 1, out: false }, wide), q = SITES[i];
    cam.fov = lens(v, W / H); cam.aspect = W / H; cam.position.copy(v.eye); cam.lookAt(v.look); cam.setViewOffset(W, H, wide ? -W * 0.2 * v.side : 0, wide ? 0 : H * lift(i + 1, 1, top, 0.11), W, H); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const across = new Vector3().subVectors(v.eye, new Vector3(q.x, v.eye.y, q.z)).normalize().cross(new Vector3(0, 1, 0));
    for (const e of wide ? [-10, 10] : [-6, 6]) { const p = new Vector3(q.x, q.y + 4, q.z).addScaledVector(across, e).project(cam); assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 0.95, `corner ${i + 1}: ${p.x.toFixed(2)}, ${p.y.toFixed(2)}`); if (wide) assert.ok(p.x * v.side > -0.3, `corner ${i + 1} is behind the words: ${p.x.toFixed(2)}`); }
  });
});


for (const wide of [true, false]) test(`the camera stays on the track side of the pit wall (${wide ? 'wide' : 'tall'} screen)`, () => {
  let least = 99; for (let y = 0; y <= LAP[LAP.length - 1].from; y += 10) {
    const p = place(LAP, y); if (p.s > 100 && p.s < LENGTH - 95) continue; const e = shoot(p, wide).eye;
    for (let i = -94; i < 110; i++) { const q = at(i), along = (e.x - q.x) * q.dx + (e.z - q.z) * q.dz; if (Math.abs(along) < 0.6) least = Math.min(least, pitWall(i) - ((e.z - q.z) * q.dx - (e.x - q.x) * q.dz)); }
  }
  assert.ok(least > 0.8, `${least.toFixed(1)} m from the wall`);
});

test('the ground, drawn in coarse squares, never covers the road or its kerbs', () => {
  const C = 1400 / 240, g = (x: number, z: number) => { // as PlaneGeometry splits each square
    const i = Math.floor((x + 700) / C), j = Math.floor((z + 700) / C), u = (x + 700) / C - i, v = (z + 700) / C - j, h = (a: number, b: number) => height(a * C - 700, b * C - 700);
    return u + v < 1 ? h(i, j) + u * (h(i + 1, j) - h(i, j)) + v * (h(i, j + 1) - h(i, j)) : h(i + 1, j + 1) + (1 - u) * (h(i, j + 1) - h(i + 1, j + 1)) + (1 - v) * (h(i + 1, j) - h(i + 1, j + 1));
  };
  let worst = { over: -1, s: 0 }; for (let s = 0; s < LENGTH; s++) { const p = at(s), e = (w: number) => ({ x: p.x - p.dz * w, z: p.z + p.dx * w }), a = e(-HALF), b = e(HALF), ya = height(a.x, a.z), yb = height(b.x, b.z);
    for (let w = -HALF; w <= HALF; w += HALF / 4) { const q = e(w), over = g(q.x, q.z) - (ya + ((w + HALF) / (2 * HALF)) * (yb - ya)); if (over > worst.over) worst = { over, s }; } }
  assert.ok(worst.over < 0.07, `${worst.over.toFixed(3)} m above the road's base at ${worst.s}`);
});

test('the quick distance to the road agrees with measuring every point', () => {
  for (let k = 0; k < 4000; k++) { const x = Math.sin(k * 12.9898) * 700, z = Math.sin(k * 78.233) * 700; let d = 1e9; for (let i = 0; i < LENGTH; i += 3) d = Math.min(d, Math.hypot(POINTS[i].x - x, POINTS[i].z - z)); assert.ok(Math.abs(d - distance(x, z)) < 1e-6, `${x}, ${z}`); }
});

test('the car never jumps from one metre to the next', async () => {
  const { line, LENGTH } = await import('../src/lib/track.ts');
  for (let s = 0; s < LENGTH; s++) { const a = line(s - 1e-6), b = line(s + 1e-6), d = Math.hypot(a.x - b.x, a.z - b.z); assert.ok(d < .001, `${d.toFixed(3)} m at ${s}`); }
});

test('a last stop shorter than the screen still has a place for every scroll position', async () => {
  const { place } = await import('../src/lib/timeline.ts'), stops = [{ s: 0, from: 0, to: 100 }, { s: 50, from: 300, to: 400 }, { s: 90, from: 700, to: 684 }];
  for (let y = 0; y < 800; y++) { const p = place(stops, y); assert.ok(p.s >= 0 && p.s <= 90 && p.k >= 0 && p.k <= 1, `${y}: ${JSON.stringify(p)}`); }
});
