import test from 'node:test';
import assert from 'node:assert/strict';
import { Pace } from '../src/lib/pace.ts';

const run = (p: Pace, seconds: number, gap: (at: number, i: number) => number) => { let changes = 0; for (let t = 0, i = 0; t < seconds; i++) { const g = gap(p.at, i); t += g; if (p.frame(g)) changes++; } return changes; };

test('a hiccup lowers the sharpness, and it comes back afterwards', () => {
  const p = new Pace(2); run(p, 20, () => 1 / 60); assert.equal(p.at, 6);
  run(p, 4.3, () => 0.055); assert.ok(p.at <= 3); run(p, 60, () => 1 / 60); assert.equal(p.at, 6);
});
test('stutter counts even when the typical frame is fine', () => { const p = new Pace(2); run(p, 2.2, (_, i) => (i % 3 ? 1 / 60 : 1 / 30)); assert.equal(p.at, 4); });
test('it settles instead of swinging between two steps', () => { const p = new Pace(2); run(p, 60, (at) => (at > 4 ? 0.034 : 1 / 60)); assert.equal(p.at, 4); assert.equal(run(p, 120, (at) => (at > 4 ? 0.034 : 1 / 60)), 0); });
test('it never asks for more than the screen can show', () => { const p = new Pace(1); run(p, 60, () => 1 / 120); assert.equal(p.step.ratio, 1); assert.equal(p.step.light, false); });
