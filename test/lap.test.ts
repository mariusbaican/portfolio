import test from 'node:test';
import assert from 'node:assert/strict';
import { LENGTH, POINTS, STOP_AT, HALF, PACE, at, curve } from '../src/lib/track.ts';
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
  assert.ok(Math.min(...PACE) > 15 && Math.max(...PACE) > 60);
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
  stops.forEach((q, i) => assert.deepEqual(place(stops, q.from + 300), { s: q.s, stop: i, k: 1 }));
  const a = at(0), b = at(LENGTH);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-6);
});
