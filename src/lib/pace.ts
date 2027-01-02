/** Trades sharpness for smoothness while the site runs, and gives it back. No drawing here, so it can be tested. */
export type Step = { ratio: number; light: boolean };
/** From cheapest to best: pixels per point, and whether to do without the solid trees, the blades of grass and the detailed crowd. */
export const STEPS: Step[] = [{ ratio: 0.5, light: true }, { ratio: 0.75, light: true }, { ratio: 1, light: true }, { ratio: 1, light: false }, { ratio: 1.25, light: false }, { ratio: 1.5, light: false }, { ratio: 1.75, light: false }];

export class Pace {
  at: number; private top: number; private gaps: number[] = []; private sum = 0; private good = 0; private since = 99; private raised = false;
  /** Starts one step below the best this screen can show, and climbs when there is room. */
  constructor(dpr: number) { this.top = Math.max(3, STEPS.findLastIndex((s) => s.ratio <= dpr)); this.at = Math.min(this.top, 5); }
  get step() { return { ...STEPS[this.at] }; }
  /** Takes the seconds since the last frame; true when the step has changed. Judged every two seconds by how many frames came late. */
  frame(gap: number): boolean {
    if (gap > 0.3) return false; // another tab, or the computer was asleep
    this.gaps.push(gap); this.sum += gap; if (this.sum < 2) return false;
    const n = this.gaps.length, late = this.gaps.filter((g) => g > 0.025).length / n, mean = this.sum / n; this.gaps = []; this.sum = 0; this.since += 2;
    if (late > 0.15) {
      this.good = 0; if (!this.at) return false;
      if (this.raised && this.since <= 8) this.top = Math.max(3, this.at - 1); // it was the last climb that did it: don't try that one again
      this.at = Math.max(0, this.at - (mean > 0.045 ? 2 : 1)); this.since = 0; this.raised = false; return true;
    }
    this.good = late < 0.04 ? this.good + 2 : 0;
    if (this.good < 6 || this.at >= this.top) return false;
    this.at++; this.good = 0; this.since = 0; this.raised = true; return true;
  }
}
