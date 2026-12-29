/** The ground beside the road: which parts are mown, bare or built on, the grass blades near the camera, and trackside furniture. */
import * as THREE from 'three';
import { HALF, LENGTH, at, height } from '../lib/track';
import { live, seeded } from './look';

export const AREA = 700;
/** Red: how close the road is. Green: where no grass grows. */
export function zones(bare: { x: number; z: number; r: number }[], gravel: (side: number, i: number) => boolean) {
  const N = 2048, k = N / AREA, el = document.createElement('canvas'); el.width = el.height = N; const c = el.getContext('2d')!; c.fillStyle = '#000'; c.fillRect(0, 0, N, N); c.globalCompositeOperation = 'lighter'; c.lineJoin = c.lineCap = 'round';
  c.setTransform(k, 0, 0, k, N / 2, N / 2);
  const path = (off = 0, on: (i: number) => boolean = () => true) => { c.beginPath(); let pen = false; for (let i = 0; i <= LENGTH; i += 2) { if (!on(i % LENGTH)) { pen = false; continue; } const p = at(i), x = p.x - p.dz * off, z = p.z + p.dx * off; if (pen) c.lineTo(x, z); else c.moveTo(x, z); pen = true; } c.stroke(); };
  c.strokeStyle = 'rgb(26,0,0)'; for (let w = 26; w <= 62; w += 4) { c.lineWidth = w; path(); }
  c.strokeStyle = 'rgb(0,255,0)'; c.lineWidth = (HALF + 2.7) * 2; path(); c.lineCap = 'butt'; c.lineWidth = 8; for (const side of [-1, 1]) path(side * (HALF + 6.4), (i) => gravel(side, i));
  c.fillStyle = 'rgb(0,255,0)'; for (const b of bare) { c.beginPath(); c.arc(b.x, b.z, b.r, 0, 7); c.fill(); }
  const t = new THREE.CanvasTexture(el); t.flipY = false; t.anisotropy = 4; return t;
}

/** Blades of grass in a square that moves with the camera, so there are only ever a few thousand. */
export function blades(map: THREE.Texture, n: number, span = 46) {
  const pos: number[] = [], tip: number[] = [], rnd = seeded(5);
  for (let b = 0; b < 7; b++) { const a = rnd() * 6.28, r = rnd() * 0.2, x = Math.cos(a) * r, z = Math.sin(a) * r, t = rnd() * 6.28, w = 0.014 + rnd() * 0.01, h = 0.1 + rnd() * 0.13, lean = 0.07; pos.push(x - Math.cos(t) * w, 0, z - Math.sin(t) * w, x + Math.cos(t) * w, 0, z + Math.sin(t) * w, x + Math.sin(t) * lean, h, z - Math.cos(t) * lean); tip.push(0, 0, 1); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setAttribute('tip', new THREE.Float32BufferAttribute(tip, 1));
  g.setAttribute('spot', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n * 3 }, rnd), 3)); g.instanceCount = n;
  const mat = live(new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide, envMapIntensity: 0.6 }), {
    uniforms: { uZones: { value: map } }, vertexHead: 'attribute vec3 spot; attribute float tip; varying float vTip; varying float vDry; uniform sampler2D uZones;',
    vertex: `vec2 seat = ( spot.xy - .5 ) * ${span}. , g0 = cameraPosition.xz; seat = g0 + mod( seat - g0 + ${span / 2}., ${span}. ) - ${span / 2}.; vec4 zone = texture2D( uZones, seat / ${AREA}. + .5 );
      float fade = 1. - smoothstep( ${span * 0.3}, ${span * 0.49}, distance( seat, g0 ) ), size = fade * ( 1. - step( .3, zone.g ) ) * mix( 1.75, .62, zone.r ) * ( .7 + spot.z * .7 ); float ca = cos( spot.z * 40. ), sa = sin( spot.z * 40. );
      transformed.xz = mat2( ca, sa, -sa, ca ) * transformed.xz; transformed *= vec3( mix( 1., size, .5 ) * step( .01, size ), size, mix( 1., size, .5 ) * step( .01, size ) ); transformed.x += sin( uTime * 2.1 + seat.x * .6 + seat.y * .3 ) * .05 * tip * size;
      transformed += vec3( seat.x, 3.4 * sin( seat.x / 83. + .6 ) * cos( seat.y / 71. ) + 1.8 * sin( ( seat.x + seat.y ) / 47. ) + .01, seat.y ); vTip = tip; vDry = fract( spot.z * 17. );`, // the height is height() in track.ts, inside its ring of hills
    fragmentHead: 'varying float vTip; varying float vDry;', colour: 'diffuseColor.rgb = mix( vec3( .03, .062, .012 ), mix( vec3( .115, .18, .035 ), vec3( .30, .26, .10 ), step( .86, vDry ) ), vTip );',
  });
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; return m;
}

type Put = (x: number, z: number, tall: number) => boolean;
/** Boards, fences, tyres, masts and distance markers. `clear` says whether something this tall would get in the camera's way. */
export function furniture(clear: Put, quiet: (i: number) => boolean, bend: (i: number) => number, stops: number[], small: boolean) {
  const out = new THREE.Group(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  const spot = (i: number, off: number) => { const p = at(i), x = p.x - p.dz * off, z = p.z + p.dx * off; return { x, z, y: height(x, z), yaw: Math.atan2(-p.dz, p.dx) }; };
  const many = (g: THREE.BufferGeometry, mat: THREE.Material, list: { x: number; y: number; z: number; yaw: number }[], shadow = true) => { const t = new THREE.InstancedMesh(g, mat, list.length); list.forEach((p, i) => t.setMatrixAt(i, m.compose(v.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), one))); t.castShadow = shadow; t.receiveShadow = true; t.frustumCulled = false; out.add(t); return t; };
  // Trackside boards carry the tools named on the page.
  const names = ['TypeScript', 'Astro', 'React', 'Next.js', 'Supabase', 'Cloudflare', 'Tailwind CSS', 'Kotlin', 'Java', 'Expo', 'SQLite', 'Stripe'], looks = [['#f3efe4', '#e5330f'], ['#e5330f', '#f3efe4'], ['#20304f', '#f3efe4'], ['#ffc21a', '#14160f']];
  const sheet = document.createElement('canvas'); sheet.width = 1024; sheet.height = 1536; const c = sheet.getContext('2d')!; c.textAlign = 'center'; c.textBaseline = 'middle';
  names.forEach((n, i) => { const [bg, fg] = looks[(i + ((i / 4) | 0)) % 4]; c.fillStyle = bg; c.fillRect(0, i * 128, 1024, 128); c.fillStyle = fg; c.font = '850 92px "Anybody Variable", sans-serif'; c.fillText(n, 512, i * 128 + 68, 960); });
  const map = new THREE.CanvasTexture(sheet); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const panel = new THREE.PlaneGeometry(9.6, 1.2), box = new THREE.BoxGeometry(9.7, 1.3, 0.16); panel.translate(0, 0.75, 0.1); box.translate(0, 0.75, 0);
  const boards: (ReturnType<typeof spot> & { n: number })[] = []; let n = 0;
  for (let i = 0; i < LENGTH; i += 11) for (const side of [-1, 1]) {
    if (!quiet(i) || Math.sin(i / 37 + side) < -0.25 || (i < 165 || i > LENGTH - 100) && side < 0) continue; const k = bend(i), wide = Math.sign(k) === -side && Math.abs(k) > 0.012 ? 13.4 : i < 150 || i > LENGTH - 95 ? 0 : 6.2; if (!wide) continue;
    const p = spot(i, side * (HALF + wide)); if (clear(p.x, p.z, 1.6)) boards.push({ ...p, yaw: p.yaw + (side < 0 ? 0 : Math.PI), n: n++ % names.length });
  }
  const face = live(new THREE.MeshStandardMaterial({ map, roughness: 0.55 }), { vertexHead: 'attribute float pick;', vertex: 'vMapUv = vec2( uv.x, 1. - ( pick + 1. - uv.y ) / 12. );' });
  panel.setAttribute('pick', new THREE.InstancedBufferAttribute(Float32Array.from(boards, (b) => b.n), 1)); many(panel, face, boards, false); many(box, live(new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.6 })), boards);
  // Tyre walls in front of the barriers.
  const tyres: ReturnType<typeof spot>[] = []; for (let i = 0; i < LENGTH; i++) { const k = bend(i), side = -Math.sign(k); if (quiet(i) && Math.abs(k) > 0.014) { const p = spot(i, side * (HALF + 10.35)); if (clear(p.x, p.z, 1.4)) tyres.push(p); } }
  const stack = new THREE.CylinderGeometry(0.36, 0.36, 1.1, 10, 1); stack.translate(0, 0.55, 0);
  const wall = many(stack, live(new THREE.MeshStandardMaterial({ roughness: 0.85 }), { vertexHead: 'varying float vH;', vertex: 'vH = position.y;', fragmentHead: 'varying float vH;', colour: 'diffuseColor.rgb *= .35 + .65 * smoothstep( .0, .22, abs( fract( vH / .275 ) - .5 ) * 2. * .5 );' }), tyres); tyres.forEach((_, i) => wall.setColorAt(i, new THREE.Color(((i / 5) | 0) % 3 === 0 ? 0xe9e6dd : ((i / 5) | 0) % 3 === 1 ? 0x1a1b1e : 0xd0260f)));
  // Catch fencing behind them.
  const mesh = document.createElement('canvas'); mesh.width = mesh.height = 64; const f = mesh.getContext('2d')!; f.strokeStyle = '#fff'; f.lineWidth = 3; for (const s of [-64, 0, 64]) { f.beginPath(); f.moveTo(s, 0); f.lineTo(s + 64, 64); f.moveTo(s + 64, 0); f.lineTo(s, 64); f.stroke(); }
  const net = new THREE.CanvasTexture(mesh); net.wrapS = net.wrapT = THREE.RepeatWrapping; net.repeat.set(12, 9); net.anisotropy = 8;
  const fence: ReturnType<typeof spot>[] = []; for (let i = 0; i < LENGTH; i += 4) { const k = bend(i), side = i < 150 || i > LENGTH - 95 ? -1 : -Math.sign(k); const run = i < 150 || i > LENGTH - 95; if (run || (quiet(i) && Math.abs(k) > 0.012)) { const p = spot(i + 2, side * (HALF + (run ? 4.6 : 12))); if (clear(p.x, p.z, 4.6)) fence.push(p); } }
  const pane = new THREE.PlaneGeometry(4.1, 3.2); pane.translate(0, 2.7, 0); const post = new THREE.CylinderGeometry(0.05, 0.05, 4.4, 6); post.translate(-2, 2.2, 0);
  many(pane, live(new THREE.MeshStandardMaterial({ color: 0x9aa0a6, alphaMap: net, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, metalness: 0.5, roughness: 0.4 })), fence, false); many(post, live(new THREE.MeshStandardMaterial({ color: 0x4a4e55, roughness: 0.4, metalness: 0.7 })), fence);
  // Braking markers before each corner, and lighting masts.
  const digits = document.createElement('canvas'); digits.width = 384; digits.height = 128; const d = digits.getContext('2d')!; d.fillStyle = '#f3efe4'; d.fillRect(0, 0, 384, 128); d.fillStyle = '#14160f'; d.font = '850 62px "Anybody Variable", sans-serif'; d.textAlign = 'center'; d.textBaseline = 'middle'; ['100', '75', '50'].forEach((t, i) => d.fillText(t, 64 + i * 128, 68, 118));
  const dm = new THREE.CanvasTexture(digits); dm.colorSpace = THREE.SRGBColorSpace; dm.anisotropy = 8;
  [100, 75, 50].forEach((far, k) => { const list = stops.map((s, i) => ({ s, i })).filter(({ i }) => i !== 1).map(({ s }) => { const side = -Math.sign(bend(s)) || 1; const p = spot(s - far, side * (HALF + 3.6)); return { ...p, yaw: p.yaw - Math.PI / 2 }; }).filter((p) => clear(p.x, p.z, 1.9)); if (!list.length) return; const g = new THREE.BoxGeometry(1.15, 1.15, 0.1); g.translate(0, 1.25, 0); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + k) / 3); many(g, live(new THREE.MeshStandardMaterial({ map: dm, roughness: 0.6 })), list); });
  if (!small) { const mast: ReturnType<typeof spot>[] = []; for (let i = 30; i < LENGTH; i += 62) for (const side of [-1, 1]) { const p = spot(i, side * (HALF + 19)); if (clear(p.x, p.z, 22)) { mast.push({ ...p, yaw: p.yaw + (side < 0 ? 0 : Math.PI) }); break; } } const pole = new THREE.CylinderGeometry(0.1, 0.2, 20, 8); pole.translate(0, 10, 0); const lamp = new THREE.BoxGeometry(3.4, 1.1, 0.35); lamp.rotateX(0.5); lamp.translate(0, 20, 0.3); const steel = live(new THREE.MeshStandardMaterial({ color: 0x6b7077, roughness: 0.4, metalness: 0.7 })); many(pole, steel, mast); many(lamp, steel, mast); }
  return out;
}
