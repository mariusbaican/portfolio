/** Pallow's corner: a flat room on a billboard. The room is ordinary HTML laid exactly over the board,
 *  so it stays sharp and you can grab things; from far away the board shows a drawing of the same room. */
import * as THREE from 'three';

type Body = { el: HTMLElement; img: HTMLImageElement; name: string; tilt: number; hx: number; hy: number; w: number; h: number; x: number; y: number; vx: number; vy: number; a: number; va: number; q: number; vq: number; held: boolean };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const GRAVITY = 3200;

export class Room {
  texture: THREE.CanvasTexture; shown = false;
  private canvas = document.createElement('canvas'); private bodies: Body[] = [];
  private back: HTMLImageElement; private front: HTMLImageElement; private logo: HTMLImageElement; private title: HTMLElement; private wall: HTMLElement;
  /** True while the room covers the whole screen, so nothing behind it can be seen. */
  covers = false; private solid = false;
  private words: { x: number; y: number; w: number; h: number }[] = []; // logo, then each line of the headline
  private w = 0; private h = 0; private sofaQ = 0; private sofaV = 0; private m = new THREE.Matrix4(); private p = new THREE.Matrix4();

  constructor(public el: HTMLElement, private calm: boolean) {
    const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
    this.back = q('.sofa-back'); this.front = q('.sofa-front'); this.logo = q('.pallow-logo'); this.title = q('.pallow-title'); this.wall = q('.wall');
    this.texture = new THREE.CanvasTexture(this.canvas); this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 8;
    el.querySelectorAll<HTMLElement>('.cushion').forEach((c, i) => { const b: Body = { el: c, img: c.querySelector('img')!, name: c.textContent!.trim(), tilt: i % 2 ? 2.5 : -3, hx: 0, hy: 0, w: 0, h: 0, x: 0, y: 0, vx: 0, vy: 0, a: 0, va: 0, q: 0, vq: 0, held: false }; this.bodies.push(b); this.grab(b); });
  }
  async ready() { await Promise.allSettled([...this.el.querySelectorAll('img')].map((i) => i.decode())); this.measure(); }

  measure() {
    const was = this.el.style.transform; this.el.style.transform = 'none'; const o = this.el.getBoundingClientRect();
    this.words = [this.logo, ...this.title.querySelectorAll('span')].map((e) => { const r = e.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }; }); this.el.style.transform = was;
    this.w = this.el.offsetWidth; this.h = this.el.offsetHeight;
    for (const b of this.bodies) { b.w = b.el.offsetWidth; b.h = b.el.offsetHeight; b.hx = b.el.offsetLeft + b.w / 2; b.hy = b.el.offsetTop + b.h / 2; Object.assign(b, { x: b.hx, y: b.hy, vx: 0, vy: 0, a: 0, va: 0, q: 0, vq: 0 }); }
    this.render(); this.paint();
  }
  private get seat() { const w = this.back.offsetWidth, x = this.back.offsetLeft, y = this.back.offsetTop; return { y: y + w * 0.5075, from: x + w * 0.19, to: x + w * 0.81 }; }

  /** Draws the room as it is now onto the board. */
  paint() {
    const k = Math.min(1.5, 2048 / Math.max(this.w, this.h)), c = this.canvas, x = c.getContext('2d')!; const W = Math.round(this.w * k), H = Math.round(this.h * k);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; this.texture.dispose(); }
    x.setTransform(k, 0, 0, k, 0, 0); const floor = this.wall.offsetHeight;
    x.fillStyle = '#F59BAD'; x.fillRect(0, 0, this.w, this.h); x.fillStyle = '#FFD65C'; x.fillRect(0, 0, this.w, floor); x.fillStyle = '#FFE9A8'; x.fillRect(0, floor - 10, this.w, 10);
    const pic = (i: HTMLImageElement) => { if (i.naturalWidth) x.drawImage(i, i.offsetLeft, i.offsetTop, i.offsetWidth, i.offsetHeight); };
    const [l, ...lines] = this.words; if (this.logo.naturalWidth) x.drawImage(this.logo, l.x, l.y, l.w, l.h); const f = getComputedStyle(this.title); x.fillStyle = '#20234F'; x.font = `${f.fontWeight} ${f.fontSize} ${f.fontFamily}`; x.letterSpacing = f.letterSpacing; x.textBaseline = 'middle';
    this.title.querySelectorAll('span').forEach((s, i) => x.fillText(s.textContent!, lines[i].x, lines[i].y + lines[i].h * 0.54));
    pic(this.back);
    const draw = (b: Body) => { x.save(); x.translate(b.x, b.y); x.rotate((b.a * Math.PI) / 180); x.drawImage(b.img, -b.w / 2, -b.h / 2, b.w, b.h); const size = b.w * 0.17; x.rotate((b.tilt * Math.PI) / 180); x.font = `800 ${size}px Gabarito`; x.letterSpacing = '0px'; const t = x.measureText(b.name).width; x.fillStyle = '#fff'; x.beginPath(); x.roundRect(-t / 2 - size * 0.5, b.h * 0.02 - size * 0.82, t + size, size * 1.64, size * 0.45); x.fill(); x.fillStyle = '#20234F'; x.fillText(b.name, -t / 2, b.h * 0.02 + size * 0.02); x.restore(); };
    const s = this.seat; for (const b of this.bodies) if (b.y < s.y) draw(b); pic(this.front); for (const b of this.bodies) if (b.y >= s.y) draw(b);
    this.texture.needsUpdate = true;
  }

  /** Lays the HTML over the board as the camera sees it. */
  align(camera: THREE.PerspectiveCamera, board: THREE.Object3D, show: number) {
    const on = show > 0.001;
    if (on !== this.shown) { this.shown = on; this.el.classList.toggle('away', !on); if (!on) { this.solid = false; this.el.style.opacity = '0'; this.paint(); } }
    if (!on) { this.covers = false; return; }
    if (this.solid && show < 1) this.paint(); this.solid = show >= 1; this.el.style.opacity = String(show); this.el.style.pointerEvents = show > 0.95 ? 'auto' : 'none'; const W = innerWidth, H = this.h;
    this.m.set(W / 2, 0, 0, W / 2, 0, -H / 2, 0, H / 2, 0, 0, 1, 0, 0, 0, 0, 1).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse).multiply(board.matrixWorld).multiply(this.p.set(1 / this.w, 0, 0, -0.5, 0, -1 / this.h, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 1));
    const e = this.m.elements; e[2] = e[6] = e[14] = 0; e[10] = 1; for (const i of [8, 9, 11]) e[i] = 0;
    const flat = show >= 1 && Math.abs(e[0] / e[15] - 1) < 0.004 && Math.abs(e[12] / e[15]) < 2;
    if (this.covers !== flat && !flat) this.paint(); // the board must show the cushions where they were left
    this.covers = flat; this.el.style.transform = flat ? 'none' : `matrix3d(${e.map((v) => v / e[15]).join()})`;
  }

  step(dt: number) {
    if (this.calm || !this.solid) return; // still while it fades, or the cushions show twice
    const s = this.seat, n = Math.ceil(dt / 0.006), d = dt / n;
    for (let i = 0; i < n; i++) {
      this.sofaV += (-300 * this.sofaQ - 14 * this.sofaV) * d; this.sofaQ += this.sofaV * d;
      for (const b of this.bodies) {
        b.vq += (-420 * b.q - 13 * b.vq) * d; b.q = clamp(b.q + b.vq * d, -0.16, 0.34);
        if (b.held) { b.vx *= 0.97; b.va += ((clamp(b.vx * 0.02, -18, 18) - b.a) * 260 - b.va * 20) * d; b.a += b.va * d; continue; }
        const under = b.y + b.h / 2; b.vy += GRAVITY * d; b.x += b.vx * d; b.y += b.vy * d; b.a += b.va * d;
        const foot = b.y + b.h / 2, over = b.x > s.from && b.x < s.to, ground = over && under <= s.y + 6 ? s.y : this.h - 14;
        if (foot > ground) {
          const hit = b.vy; b.y = ground - b.h / 2; b.vy = hit > 160 ? -hit * 0.34 : 0; b.vx *= Math.exp(-d * 7); if (hit > 160) b.vq += Math.min(hit, 1700) * 0.005;
          b.va += (-(((b.a + 180) % 360 + 360) % 360 - 180) * 160 - b.va * 16) * d; b.a = ((b.a + 180) % 360 + 360) % 360 - 180;
          if (ground === s.y && hit > 420) { this.sofaV += hit * 0.0009; for (const o of this.bodies) if (o !== b && !o.held && Math.abs(o.y + o.h / 2 - s.y) < 3) o.vy -= hit * 0.13; }
        }
        const r = b.w * 0.36; if (b.x < r) { b.x = r; b.vx = Math.abs(b.vx) * 0.6; b.vq -= 2; } if (b.x > this.w - r) { b.x = this.w - r; b.vx = -Math.abs(b.vx) * 0.6; b.vq -= 2; }
      }
      for (let i = 0; i < this.bodies.length; i++) for (let j = i + 1; j < this.bodies.length; j++) {
        const a = this.bodies[i], b = this.bodies[j], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1, gap = (a.w + b.w) * 0.36 - l; if (gap <= 0) continue;
        const nx = dx / l, ny = (dy / l) * 0.4, push = gap * 0.12; if (!a.held) { a.x -= nx * push; a.y -= ny * push; } if (!b.held) { b.x += nx * push; b.y += ny * push; }
        const v = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny; if (v < 0) { if (!a.held) { a.vx += v * nx * 0.7; a.vy += v * ny * 0.7; } if (!b.held) { b.vx -= v * nx * 0.7; b.vy -= v * ny * 0.7; } }
      }
    }
    this.render();
  }
  private render() {
    const s = this.seat;
    for (const b of this.bodies) { b.el.style.transform = `translate(${(b.x - b.hx).toFixed(1)}px,${(b.y - b.hy).toFixed(1)}px) rotate(${b.a.toFixed(1)}deg) scale(${(1 + b.q * 0.6).toFixed(3)},${(1 - b.q).toFixed(3)})`; b.el.style.zIndex = b.held || b.y > s.y ? '4' : '2'; }
    for (const i of [this.back, this.front]) i.style.transform = `scaleY(${(1 - this.sofaQ).toFixed(4)})`;
  }
  /** A little hop for everyone: hints that they can be played with. As high as the cushions are big, or on a small sofa they knock each other off their seats. */
  hop() { if (!this.calm) this.bodies.forEach((b, i) => setTimeout(() => { if (!b.held) { b.vy = -(620 + i * 40) * Math.min(1, Math.sqrt(b.w / 170)); b.vq -= 2; } }, i * 90)); }

  private grab(b: Body) {
    if (this.calm) (b.el as HTMLButtonElement).disabled = true;
    let from: { x: number; y: number; bx: number; by: number } | null = null, trail: { t: number; x: number; y: number }[] = [], moved = false;
    b.el.addEventListener('pointerdown', (e) => { if (e.button || this.calm) return; from = { x: e.clientX, y: e.clientY, bx: b.x, by: b.y }; trail = []; moved = false; b.el.setPointerCapture(e.pointerId); b.vq += 1.6; });
    b.el.addEventListener('pointermove', (e) => {
      if (!from) return; const dx = e.clientX - from.x, dy = e.clientY - from.y; if (!moved && Math.hypot(dx, dy) < 6) return; moved = b.held = true;
      b.x = clamp(from.bx + dx, b.w * 0.3, this.w - b.w * 0.3); b.y = Math.min(from.by + dy, this.h - b.h / 2); trail.push({ t: e.timeStamp, x: b.x, y: b.y }); while (trail.length > 2 && e.timeStamp - trail[0].t > 90) trail.shift();
      const f = trail[0], ms = Math.max(e.timeStamp - f.t, 8) / 1000; b.vx = clamp((b.x - f.x) / ms, -2600, 2600); b.vy = clamp((b.y - f.y) / ms, -2600, 2600);
    });
    const drop = (e: PointerEvent) => { if (!from) return; from = null; if (!b.held) return; b.held = false; if (!trail.length || e.timeStamp - trail[trail.length - 1].t > 90) b.vx = b.vy = 0; b.va += clamp(b.vx * 0.25, -500, 500); };
    b.el.addEventListener('pointerup', drop); b.el.addEventListener('pointercancel', drop);
    b.el.addEventListener('click', () => { if (!moved && !this.calm) { b.vy = -900; b.vq -= 2; b.va += 120 * (Math.random() - 0.5); } });
  }
}
