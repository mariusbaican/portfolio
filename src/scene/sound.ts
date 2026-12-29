/** Everything you hear is made here, so there is nothing to download. Browsers allow sound only after a click, tap or key,
 *  so it starts then, unless it was switched off. */
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Engine speed, 0 to 1, for a road speed in m/s: climbs through eight gears. */
export const revs = (v: number) => { const g = clamp(v / 88, 0, 0.999) * 8, k = g % 1; return g < 1 ? 0.12 + k * 0.78 : 0.5 + k * 0.42; };

export class Sound {
  private ctx?: AudioContext; private out!: GainNode; private saws: OscillatorNode[] = []; private engine!: GainNode; private tone!: BiquadFilterNode; private tyre!: GainNode; private squeal!: BiquadFilterNode; private crowd!: GainNode; private on: boolean; private button: HTMLButtonElement;
  constructor(button: HTMLButtonElement, calm: boolean) {
    this.button = button;    let saved: string | null = null; try { saved = localStorage.getItem('sound'); } catch { /* private mode */ } this.on = saved ? saved === 'on' : !calm; this.show();
    button.addEventListener('click', () => { this.on = !this.playing; try { localStorage.setItem('sound', this.on ? 'on' : 'off'); } catch { /* not remembered */ } this.show(); if (this.on) this.wake(); else if (this.ctx) this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03); });
    const first = (e: Event) => { if (!(e.target as Element).closest?.('.sound')) this.wake(); }; for (const t of ['pointerup', 'keydown']) addEventListener(t, first, { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) void this.ctx?.suspend(); else if (this.on) void this.ctx?.resume(); });
    if (this.on && (navigator as { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive) this.wake();
  }
  /** The button shows what you hear, not what is wished for: until the browser lets sound start, it reads as off. */
  private get playing() { return this.on && this.ctx?.state === 'running'; }
  private show() { this.button.setAttribute('aria-pressed', String(this.playing)); this.button.title = this.playing ? 'Turn sound off' : 'Turn sound on'; }

  wake() {
    if (!this.on) return; if (!this.ctx) this.build(); const c = this.ctx!; void c.resume(); this.out.gain.setTargetAtTime(0.5, c.currentTime, 0.08);
  }
  private build() {
    const c = (this.ctx = new AudioContext()); c.onstatechange = () => this.show(); const gain = (v: number, to: AudioNode) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; }, filter = (type: BiquadFilterType, f: number, q: number, to: AudioNode) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
    const squash = c.createDynamicsCompressor(); squash.connect(c.destination); this.out = gain(0, squash);
    this.engine = gain(0, this.out); this.tone = filter('lowpass', 900, 0.8, this.engine); const drive = c.createWaveShaper(); drive.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 2.6)); drive.connect(this.tone);
    for (const [type, level] of [['sawtooth', 0.42], ['sawtooth', 0.3], ['square', 0.2], ['triangle', 0.35]] as const) { const o = c.createOscillator(); o.type = type; o.connect(gain(level, drive)); o.start(); this.saws.push(o); }
    const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const hiss = c.createBufferSource(); hiss.buffer = noise; hiss.loop = true; hiss.start();
    this.tyre = gain(0, this.out); this.squeal = filter('bandpass', 950, 7, this.tyre); hiss.connect(this.squeal); hiss.connect(filter('bandpass', 2100, 9, gain(0.45, this.tyre)));
    this.crowd = gain(0, this.out); hiss.connect(filter('bandpass', 750, 0.7, this.crowd)); hiss.connect(filter('bandpass', 1500, 1.4, gain(0.5, this.crowd)));
  }
  private note(f: number, length: number) {
    const c = this.ctx; if (!c || c.state !== 'running') return; const o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.34, t + 0.008); g.gain.setValueAtTime(0.34, t + length); g.gain.linearRampToValueAtTime(0, t + length + 0.05); o.connect(g).connect(this.out); o.start(t); o.stop(t + length + 0.06);
  }
  beep() { this.note(520, 0.11); }
  go() { this.note(1040, 0.45); }

  /** `bend` is the curve of the car's path in 1/m; `inside` is true in Pallow's room, where the race is only a murmur. */
  update(v: number, bend: number, braking: boolean, rev: boolean, cheer: number, inside: boolean) {
    const c = this.ctx; if (!c || c.state !== 'running') return; const t = c.currentTime, speed = Math.abs(v), r = rev ? 0.95 : revs(speed), f = 48 + r * 330;
    [1, 1.007, 0.5, 2].forEach((k, i) => this.saws[i].frequency.setTargetAtTime(f * k, t, rev ? 0.16 : 0.05)); this.tone.frequency.setTargetAtTime(350 + r * (braking ? 1100 : 3000), t, 0.06);
    this.engine.gain.setTargetAtTime((rev ? 0.2 : speed < 0.5 ? 0.022 : 0.05 + Math.min(speed / 80, 1) * 0.11) * (inside ? 0.12 : 1), t, 0.09);
    const slide = clamp((v * v * Math.abs(bend) - 22) / 45, 0, 1) + (braking ? 0.7 : 0) + (rev ? 0.8 : 0); this.tyre.gain.setTargetAtTime(Math.min(slide, 1) * 0.2, t, 0.07); this.squeal.frequency.setTargetAtTime(820 + slide * 260, t, 0.1);
    this.crowd.gain.setTargetAtTime(cheer * 0.3, t, 0.15);
  }
}
