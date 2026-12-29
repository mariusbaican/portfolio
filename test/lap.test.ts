import test from 'node:test';
import assert from 'node:assert/strict';
import { LENGTH, LINE, POINTS, STOP_AT, HALF, at, curve, height, lineCurve } from '../src/lib/track.ts';
import { PLACES, shoot } from '../src/lib/camera.ts';
import { place, type Stop } from '../src/lib/timeline.ts';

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
  const stops: Stop[] = PLACES.map((s, i) => ({ s, from: i * 2760, to: i * 2760 + 690 }));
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
