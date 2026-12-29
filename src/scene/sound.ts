/** Everything you hear is made here, so there is nothing to download. Browsers allow sound only after a click, tap or key,
 *  so it starts then, unless it was switched off. */

export class Sound {
  private ctx?: AudioContext; private out!: GainNode; private tyre!: GainNode; private crowd!: GainNode; private on: boolean; private button: HTMLButtonElement;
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
    const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const hiss = c.createBufferSource(); hiss.buffer = noise; hiss.loop = true; hiss.start();
    this.tyre = gain(0, this.out); hiss.connect(filter('bandpass', 950, 7, this.tyre)); hiss.connect(filter('bandpass', 2100, 9, gain(0.45, this.tyre)));
    this.crowd = gain(0, this.out); hiss.connect(filter('bandpass', 750, 0.7, this.crowd)); hiss.connect(filter('bandpass', 1500, 1.4, gain(0.5, this.crowd)));
  }
  private note(f: number, length: number) {
    const c = this.ctx; if (!c || c.state !== 'running') return; const o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.34, t + 0.008); g.gain.setValueAtTime(0.34, t + length); g.gain.linearRampToValueAtTime(0, t + length + 0.05); o.connect(g).connect(this.out); o.start(t); o.stop(t + length + 0.06);
  }
  beep() { this.note(520, 0.11); }
  go() { this.note(1040, 0.45); }

  /** Nothing here follows the scrolling: people scroll in fits and starts, and a sound tied to that is only noise. */
  update(burnout: boolean, cheer: number) {
    const c = this.ctx; if (!c || c.state !== 'running') return; const t = c.currentTime;
    this.tyre.gain.setTargetAtTime(burnout ? 0.16 : 0, t, 0.07); this.crowd.gain.setTargetAtTime(cheer * 0.3, t, 0.15);
  }
}
