/** The ground beside the road: which parts are mown, bare or built on, the grass blades near the camera, and trackside furniture. */
import * as THREE from 'three';
import { GATES, HALF, LENGTH, STOP_AT, at, curve, height, pitWall } from '../lib/track';
import { live, seeded } from './look';

export const AREA = 700;
export const SECTOR_COLOURS = [0xd21f04, 0x1f5fc4, 0xf2a900], SECTORS = ['Projects', 'Experience', 'Education'];
/** The boards in public/models/adverts.webp, top to bottom. */
export const BRANDS = ['Supabase', 'Cloudflare', 'Tailwind CSS', 'Stripe', 'TypeScript', 'Astro', 'React', 'React Native', 'Next.js', 'Expo', 'SQLite', 'MDX', 'Kotlin', 'Java', 'Pallow', 'BrickBot', 'POLITEHNICA'];
/** Red: how close the road is. Green: where no grass grows. */
export function zones(bare: { x: number; z: number; r: number }[], gravel: (side: number, i: number) => boolean, wallAt: (side: number, i: number) => number) {
  const N = 2048, k = N / AREA, el = document.createElement('canvas'); el.width = el.height = N; const c = el.getContext('2d')!; c.fillStyle = '#000'; c.fillRect(0, 0, N, N); c.globalCompositeOperation = 'lighter'; c.lineJoin = c.lineCap = 'round';
  c.setTransform(k, 0, 0, k, N / 2, N / 2);
  const path = (off = 0, on: (i: number) => boolean = () => true) => { c.beginPath(); let pen = false; for (let i = 0; i <= LENGTH; i += 2) { if (!on(i % LENGTH)) { pen = false; continue; } const p = at(i), x = p.x - p.dz * off, z = p.z + p.dx * off; if (pen) c.lineTo(x, z); else c.moveTo(x, z); pen = true; } c.stroke(); };
  c.strokeStyle = 'rgb(26,0,0)'; for (let w = 26; w <= 62; w += 4) { c.lineWidth = w; path(); }
  c.strokeStyle = 'rgb(0,255,0)'; c.lineWidth = (HALF + 2.7) * 2; path(); c.lineCap = 'butt'; c.lineWidth = 2.4; for (const side of [-1, 1]) for (let w = HALF + 4.4; w < 26; w += 2) path(side * w, (i) => gravel(side, i) && w < wallAt(side, i) - 1.5);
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
      float fade = 1. - smoothstep( ${span * 0.3}, ${span * 0.49}, distance( seat, g0 ) ), size = fade * ( 1. - step( .3, zone.g ) ) * mix( 1.6, .42, zone.r ) * ( .7 + spot.z * .7 ); float ca = cos( spot.z * 40. ), sa = sin( spot.z * 40. );
      transformed.xz = mat2( ca, sa, -sa, ca ) * transformed.xz; transformed *= vec3( mix( 1., size, .5 ) * step( .01, size ), size, mix( 1., size, .5 ) * step( .01, size ) ); transformed.x += sin( uTime * 2.1 + seat.x * .6 + seat.y * .3 ) * .05 * tip * size;
      transformed += vec3( seat.x, 3.4 * sin( seat.x / 83. + .6 ) * cos( seat.y / 71. ) + 1.8 * sin( ( seat.x + seat.y ) / 47. ) + .01, seat.y ); vTip = tip; vDry = fract( spot.z * 17. );`, // the height is height() in track.ts, inside its ring of hills
    fragmentHead: 'varying float vTip; varying float vDry;', colour: 'diffuseColor.rgb = mix( vec3( .065, .115, .024 ), mix( vec3( .115, .18, .035 ), vec3( .30, .26, .10 ), step( .97, vDry ) ), vTip );',
  });
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; return m;
}

type Place = { x: number; y: number; z: number; yaw: number };
type Edge = { clear: (x: number, z: number, tall: number) => boolean; walled: (side: number, i: number) => boolean; loose: (side: number, i: number) => number; wallAt: (side: number, i: number) => number; small: boolean; adverts: THREE.Texture };
/** Barriers, tyres, fences, adverts, braking boards, light masts and the sector bridges.
 *  As on real circuits: tyres only where a car would hit head-on, adverts on the barriers with one theme per corner,
 *  and braking boards only where there is a straight long enough to need them. */
export function furniture({ clear, walled, loose, wallAt, small, adverts }: Edge) {
  const out = new THREE.Group(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  const pt = (i: number, off: number) => { const p = at(i); return { x: p.x - p.dz * off, z: p.z + p.dx * off }; };
  /** A place beside the road; z points at the road. */
  const spot = (i: number, off: (i: number) => number): Place => { const p = pt(i, off(i)), a = pt(i - 2, off(i - 2)), b = pt(i + 2, off(i + 2)); return { ...p, y: height(p.x, p.z), yaw: Math.atan2(-(b.z - a.z), b.x - a.x) + (off(i) < 0 ? 0 : Math.PI) }; };
  const many = (g: THREE.BufferGeometry, mat: THREE.Material, list: Place[], shadow = true) => { const t = new THREE.InstancedMesh(g, mat, list.length); list.forEach((p, i) => t.setMatrixAt(i, m.compose(v.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), one))); t.castShadow = shadow; t.receiveShadow = true; t.frustumCulled = false; out.add(t); return t; };
  const paint = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => { const el = document.createElement('canvas'); el.width = w; el.height = h; const c = el.getContext('2d')!; c.textAlign = 'center'; c.textBaseline = 'middle'; draw(c); const t = new THREE.CanvasTexture(el); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const steel = live(new THREE.MeshStandardMaterial({ color: 0x5b6067, roughness: 0.42, metalness: 0.7 }));

  // Steel guardrail: three beams on posts, right round the circuit.
  const beams: Place[] = [], tyres: Place[] = [], panes: Place[] = [], ads: (Place & { n: number })[] = [];
  const themes = [['Supabase', 'Cloudflare', 'Stripe', 'Tailwind CSS'], ['Pallow', 'Expo', 'React Native', 'SQLite'], ['Astro', 'MDX', 'TypeScript'], ['Kotlin', 'Java'], ['React', 'Next.js'], ['BrickBot'], ['POLITEHNICA']].map((t) => t.map((n) => BRANDS.indexOf(n)));
  const corner = (i: number) => { let best = 0; STOP_AT.forEach((s, k) => { if (Math.abs(s - i) < Math.abs(STOP_AT[best] - i)) best = k; }); return best; };
  for (const side of [-1, 1]) {
    const off = (i: number) => side * wallAt(side, i);
    for (let i = 2; i < LENGTH; i += 4) if (walled(side, i - 2) && walled(side, i + 2)) { const p = spot(i, off); if (!clear(p.x, p.z, 1.1)) continue; beams.push(p); if (loose(side, i) > 0.3 && clear(p.x, p.z, 4.6)) panes.push(spot(i, (j) => side * (wallAt(side, j) + 1.1))); }
    for (let i = 0; i < LENGTH; i += 0.8) if (loose(side, Math.round(i)) > 0.72 && walled(side, Math.round(i))) for (const row of [0.75, 1.45]) { const p = spot(Math.round(i), (j) => side * (wallAt(side, j) - row)); const b = at(i), w = side * (wallAt(side, Math.round(i)) - row); p.x = b.x - b.dz * w; p.z = b.z + b.dx * w; if (clear(p.x, p.z, 1.2)) tyres.push(p); }
    // Adverts hang on the barrier in runs, with gaps, on the way in and out of the corners.
    // Spaced along the barrier, not the road: on the inside of a corner the barrier is much shorter.
    let run = 0, gone = 9.3; for (let i = 5; i < LENGTH; i++) { const e = pt(i - 1, off(i - 1)), f = pt(i, off(i)); gone += Math.hypot(e.x - f.x, e.z - f.z); const k = corner(i), far = Math.abs(i - STOP_AT[k]); if (loose(side, i) > 0.7 || far > 92 || !walled(side, i - 4) || !walled(side, i + 4)) { run = 0; continue; } if (gone < 9.3) continue; gone = 0; if (run++ % 5 > 2) continue; const p = spot(i, (j) => side * (wallAt(side, j) - 0.28)); if (clear(p.x, p.z, 1.3)) ads.push({ ...p, n: themes[k][(run - 1) % themes[k].length] }); }
  }
  for (let i = 2; i < 150; i += 4) panes.push(spot(i, () => -(HALF + 4.5))); for (let i = LENGTH - 94; i < LENGTH; i += 4) panes.push(spot(i, () => -(HALF + 4.5)));
  for (const side of [1, -1]) for (let i = side > 0 ? -88 : -88, k = 0; i < 146; i += 12, k++) { const p = spot(i, (j) => (side > 0 ? pitWall(j) - 0.2 : -HALF - 3.8)); ads.push({ ...p, n: (k * 5 + (side < 0 ? 2 : 0)) % 14 }); }
  const beam = new THREE.BoxGeometry(4.15, 1, 0.12, 1, 12); { const a = beam.attributes.position; for (let i = 0; i < a.count; i++) a.setZ(i, a.getZ(i) + 0.05 * Math.cos((a.getY(i) + 0.5) * Math.PI * 6)); beam.computeVertexNormals(); } beam.translate(0, 0.55, 0);
  const post = new THREE.BoxGeometry(0.12, 1.1, 0.16); post.translate(-1.9, 0.5, -0.16); many(beam, live(new THREE.MeshStandardMaterial({ color: 0xaeb4ba, roughness: 0.45, metalness: 0.55 })), beams); many(post, steel, beams, false);
  const stack = new THREE.CylinderGeometry(0.35, 0.35, 1.1, 9, 1); stack.translate(0, 0.55, 0);
  const wall = many(stack, live(new THREE.MeshStandardMaterial({ roughness: 0.85 }), { vertexHead: 'varying float vH;', vertex: 'vH = position.y;', fragmentHead: 'varying float vH;', colour: 'diffuseColor.rgb *= .3 + .7 * smoothstep( .0, .3, abs( fract( vH / .275 ) - .5 ) * 2. );' }), tyres); tyres.forEach((_, i) => wall.setColorAt(i, new THREE.Color(((i / 22) | 0) % 2 ? 0xe4e1d8 : 0x1b1c1f)));
  // Debris fence behind the barrier where cars could reach it, and in front of the grandstands.
  const net = paint(64, 64, (c) => { c.fillStyle = '#000'; c.fillRect(0, 0, 64, 64); c.strokeStyle = '#fff'; c.lineWidth = 3; for (const s of [-64, 0, 64]) { c.beginPath(); c.moveTo(s, 0); c.lineTo(s + 64, 64); c.moveTo(s + 64, 0); c.lineTo(s, 64); c.stroke(); } }); net.wrapS = net.wrapT = THREE.RepeatWrapping; net.repeat.set(12, 9);
  const pane = new THREE.PlaneGeometry(4.1, 3.2); pane.translate(0, 2.7, 0); const pole = new THREE.CylinderGeometry(0.05, 0.05, 4.4, 6); pole.translate(-2, 2.2, 0);
  many(pane, live(new THREE.MeshStandardMaterial({ color: 0x9aa0a6, alphaMap: net, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, metalness: 0.5, roughness: 0.4 })), panes, false); many(pole, steel, panes);
  const panel = new THREE.PlaneGeometry(8.9, 0.95); panel.translate(0, 0.62, 0.02); panel.setAttribute('pick', new THREE.InstancedBufferAttribute(Float32Array.from(ads, (b) => b.n), 1));
  many(panel, live(new THREE.MeshStandardMaterial({ map: adverts, roughness: 0.5, side: THREE.DoubleSide }), { vertexHead: 'attribute float pick;', vertex: `vMapUv = vec2( uv.x, 1. - ( pick + 1. - uv.y ) / ${BRANDS.length}. );`, colour: 'if ( ! gl_FrontFacing ) diffuseColor.rgb = vec3( .09 );' }), ads, false); // plain from behind, or the names read backwards

  // Braking boards. Measured from where the corner starts, on its outside; how many depends on the straight before it.
  const digits = paint(384, 128, (c) => { c.fillStyle = '#f3efe4'; c.fillRect(0, 0, 384, 128); c.fillStyle = '#14160f'; c.font = '850 62px "Anybody Variable", sans-serif'; ['150', '100', '50'].forEach((t, i) => c.fillText(t, 64 + i * 128, 68, 112)); });
  const marks: Place[][] = [[], [], []];
  for (const s of STOP_AT) { let start = s; while (Math.abs(curve(start)) > 0.008) start--; let run = 0; while (run < 260 && Math.abs(curve(start - run - 3)) < 0.008) run++; const side = curve(s) < 0 ? 1 : -1; [150, 100, 50].forEach((d, k) => { if (run < d + 15 || run < 85) return; const p = spot(Math.round(start - d), () => side * (HALF + 3.1)); p.yaw = Math.atan2(-at(start - d).dx, -at(start - d).dz); if (clear(p.x, p.z, 1.9)) marks[k].push(p); }); }
  marks.forEach((list, k) => { if (!list.length) return; const g = new THREE.BoxGeometry(1.15, 1.15, 0.1); g.translate(0, 1.3, 0); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + k) / 3); many(g, live(new THREE.MeshStandardMaterial({ map: digits, roughness: 0.6 })), list); const leg = new THREE.BoxGeometry(0.1, 0.8, 0.08); leg.translate(0, 0.4, 0); many(leg, steel, list); });

  // A footbridge where each sector begins, with its name facing the driver.
  GATES.forEach((s, k) => {
    const c = at(s), g = new THREE.Group(), y = height(c.x, c.z); g.position.set(c.x, y, c.z); g.rotation.y = Math.atan2(-c.dx, -c.dz); const colour = SECTOR_COLOURS[k], W = 31;
    const add = (w: number, h: number, d: number, x: number, yy: number, z: number, mat: THREE.Material) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, yy, z); b.castShadow = b.receiveShadow = true; g.add(b); }, body = live(new THREE.MeshStandardMaterial({ color: colour, roughness: 0.5 }));
    for (const e of [-1, 1]) { add(1, 11.5, 2.6, (e * W) / 2, 4.5, 0, steel); add(1.6, 0.8, 3.2, (e * W) / 2, 0.2, 0, steel); } add(W + 2, 0.35, 3, 0, 10.1, 0, steel); add(W + 2, 3.1, 0.25, 0, 11.8, 1.4, body); add(W + 2, 3.1, 0.25, 0, 11.8, -1.4, body); add(W + 2.6, 0.25, 3.4, 0, 13.5, 0, steel);
    const light = k === 2 ? '#14160f' : '#fff', board = (text: string) => new THREE.Mesh(new THREE.PlaneGeometry(W, 2.9), live(new THREE.MeshStandardMaterial({ roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.25, ...((t) => ({ map: t, emissiveMap: t }))(paint(2048, 192, (x) => { x.fillStyle = `#${colour.toString(16).padStart(6, '0')}`; x.fillRect(0, 0, 2048, 192); x.fillStyle = light; x.font = '850 168px "Anybody Variable", sans-serif'; x.fillText(text, 1024, 104, 1900); })) })));
    const front = board(SECTORS[k]); front.position.set(0, 11.8, 1.56); g.add(front); out.add(g);
    // The back stays plain: it is behind the words at the next stop.
  });

  if (!small) { const mast: Place[] = []; for (let i = 30; i < LENGTH; i += 62) for (const side of [-1, 1]) { const p = spot(i, (j) => side * (wallAt(side, j) + 5)); if (walled(side, i) && clear(p.x, p.z, 22)) { mast.push(p); break; } } const rod = new THREE.CylinderGeometry(0.1, 0.2, 20, 8); rod.translate(0, 10, 0); const lamp = new THREE.BoxGeometry(3.4, 1.1, 0.35); lamp.rotateX(0.5); lamp.translate(0, 20, 0.3); many(rod, steel, mast); many(lamp, steel, mast); }
  return out;
}
