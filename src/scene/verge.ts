/** The ground beside the road: which parts are mown, bare or built on, the grass blades near the camera, and trackside furniture. */
import * as THREE from 'three';
import { GATES, HALF, LENGTH, STOP_AT, at, curve, height } from '../lib/track';
import { live, seeded, floods } from './look';

export const AREA = 700;
export const SECTOR_COLOURS = [0xd21f04, 0x1f5fc4, 0xf2a900], SECTORS = ['Projects', 'Experience', 'Education'];
/** The boards in public/models/adverts.webp, top to bottom. */
export const BRANDS = ['Supabase', 'Cloudflare', 'Tailwind CSS', 'Stripe', 'TypeScript', 'Astro', 'React', 'React Native', 'Next.js', 'Expo', 'SQLite', 'MDX', 'Kotlin', 'Java', 'Pallow', 'BrickBot', 'POLITEHNICA', 'BrickDocs'];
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
type Edge = { clear: (x: number, z: number, tall: number) => boolean; straight: (i: number) => boolean; loose: (side: number, i: number) => number; wallAt: (side: number, i: number) => number; small: boolean; adverts: THREE.Texture };
/** Barriers, tyres, fences, adverts, braking boards, light masts and the sector bridges.
 *  As on real circuits: tyres only where a car would hit head-on, adverts on the barriers with one theme per corner,
 *  and braking boards only where there is a straight long enough to need them. */
export function furniture({ clear, straight, loose, wallAt, small, adverts }: Edge) {
  const out = new THREE.Group(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  const pt = (i: number, off: number) => { const p = at(i); return { x: p.x - p.dz * off, z: p.z + p.dx * off }; };
  /** A place beside the road; z points at the road. */
  const spot = (i: number, off: (i: number) => number): Place => { const p = pt(i, off(i)), a = pt(i - 2, off(i - 2)), b = pt(i + 2, off(i + 2)); return { ...p, y: height(p.x, p.z), yaw: Math.atan2(-(b.z - a.z), b.x - a.x) + (off(i) < 0 ? 0 : Math.PI) }; };
  const many = (g: THREE.BufferGeometry, mat: THREE.Material, list: Place[], shadow = true) => { const t = new THREE.InstancedMesh(g, mat, list.length); list.forEach((p, i) => t.setMatrixAt(i, m.compose(v.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), one))); t.castShadow = shadow; t.receiveShadow = true; t.frustumCulled = false; out.add(t); return t; };
  const paint = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => { const el = document.createElement('canvas'); el.width = w; el.height = h; const c = el.getContext('2d')!; c.textAlign = 'center'; c.textBaseline = 'middle'; draw(c); const t = new THREE.CanvasTexture(el); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const steel = live(new THREE.MeshStandardMaterial({ color: 0x5b6067, roughness: 0.42, metalness: 0.7 }));

  // One unbroken barrier on each side, all the way round. Everything on it is drawn along the barrier itself, so it bends and climbs with the ground.
  type Line = { x: Float64Array; y: Float64Array; z: Float64Array; far: Float64Array; side: number };
  const rails = [-1, 1].map((side): Line => { const n = LENGTH + 1, r = { x: new Float64Array(n), y: new Float64Array(n), z: new Float64Array(n), far: new Float64Array(n), side }; for (let i = 0; i < n; i++) { const p = pt(i, side * wallAt(side, i)); r.x[i] = p.x; r.z[i] = p.z; r.y[i] = height(p.x, p.z); if (i) r.far[i] = r.far[i - 1] + Math.hypot(p.x - r.x[i - 1], p.z - r.z[i - 1]); } return r; });
  /** The barrier `u` metres of road from the line: where it stands, and which way the road is from it. */
  const along = (r: Line, u: number) => { const w = ((u % LENGTH) + LENGTH) % LENGTH, i = Math.floor(w), t = w - i, a = (i + LENGTH - 1) % LENGTH, b = (i + 2) % LENGTH, dx = r.x[b] - r.x[a], dz = r.z[b] - r.z[a], l = Math.hypot(dx, dz) || 1, f = (k: Float64Array) => k[i] + (k[i + 1] - k[i]) * t; return { x: f(r.x), y: f(r.y), z: f(r.z), nx: (dz / l) * r.side, nz: (-dx / l) * r.side, far: f(r.far), yaw: Math.atan2(-dz * -r.side, dx * -r.side) }; };
  /** Draws a cross-section along part of a barrier. Its points are [towards the road, up]; `uv` gets metres along it and the point's number. */
  const sweep = (r: Line, stops: number[], shape: [number, number][], uv: (far: number, k: number) => [number, number], to: { pos: number[]; uv: number[]; idx: number[] }) => {
    stops.forEach((u, n) => { const p = along(r, u), base = to.pos.length / 3; shape.forEach(([out, h], k) => { to.pos.push(p.x + p.nx * out, p.y + h, p.z + p.nz * out); to.uv.push(...uv(p.far, k)); if (n && k) { const a = base + k, b = a - 1, c = a - shape.length, d = c - 1; if (r.side > 0) to.idx.push(a, b, c, b, d, c); else to.idx.push(a, c, b, b, c, d); } }); });
  };
  const empty = () => ({ pos: [] as number[], uv: [] as number[], idx: [] as number[] }), skin = (d: ReturnType<typeof empty>, mat: THREE.Material, shadow = true) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2)); g.setIndex(d.idx); g.computeVertexNormals(); const k = new THREE.Mesh(g, mat); k.castShadow = shadow; k.receiveShadow = true; k.frustumCulled = false; out.add(k); return k; };
  /** The unbroken stretches of the lap where something is true, each as its places a metre or so apart. */
  const stretches = (on: (i: number) => boolean, step = 1) => { const got: number[][] = [], first = Array.from({ length: LENGTH }, (_, i) => i).find((i) => !on(i)); if (first === undefined) return [Array.from({ length: Math.ceil(LENGTH / step) + 1 }, (_, k) => Math.min(LENGTH - 1e-6, k * step))]; for (let k = 1, from = -1; k <= LENGTH; k++) { const i = first + k, yes = on(i % LENGTH); if (yes && from < 0) from = i; if (!yes && from >= 0) { const n = Math.max(1, Math.round((i - 1 - from) / step)); if (i - 1 > from) got.push(Array.from({ length: n + 1 }, (_, q) => from + ((i - 1 - from) * q) / n)); from = -1; } } return got; };

  const themes = [['Supabase', 'Cloudflare', 'Stripe', 'Tailwind CSS'], ['Pallow', 'Expo', 'React Native', 'SQLite'], ['BrickDocs', 'Astro', 'MDX', 'TypeScript'], ['Kotlin', 'Java'], ['React', 'Next.js'], ['BrickBot'], ['POLITEHNICA']].map((t) => t.map((n) => BRANDS.indexOf(n)));
  const corner = (i: number) => { let best = 0; STOP_AT.forEach((s, k) => { if (Math.abs(s - i) < Math.abs(STOP_AT[best] - i)) best = k; }); return best; };
  const beam = empty(), cap = empty(), concrete = empty(), belt = empty(), mesh = empty(), ads = empty(), posts: Place[] = [], poles: Place[] = [], tyres: Place[] = [], metres = (far: number, k: number): [number, number] => [far, k];
  const armco: [number, number][] = []; for (const y0 of [0.13, 0.46, 0.79]) for (const [o, h] of [[0.02, 0], [0.1, 0.05], [0.1, 0.1], [0.03, 0.155], [0.1, 0.21], [0.1, 0.26], [0.02, 0.31]]) armco.push([o, y0 + h]);
  for (const r of rails) {
    const k = r.side, soft = (i: number) => !straight(i) && loose(k, i) > 0.72, metal = (i: number) => !straight(i), caged = (i: number) => (k < 0 && straight(i)) || (!straight(i) && loose(k, i) > 0.3), hung = (i: number) => !soft(i) && (straight(i) || Math.abs(i - STOP_AT[corner(i)]) < 96), at_ = (u: number, o = 0): Place => { const p = along(r, u); return { x: p.x + p.nx * o, y: p.y, z: p.z + p.nz * o, yaw: p.yaw }; };
    for (const run of stretches(metal, 2)) { sweep(r, run, armco, metres, beam); for (const u of run) posts.push(at_(u, -0.06)); }
    for (const run of stretches(straight, 2)) sweep(r, run, [[0.16, 0], [0.12, 1.08], [-0.12, 1.08], [-0.16, 0]], (far, q) => [far / 3, q * 0.4], concrete);
    for (const run of stretches(caged, 2)) { sweep(r, run, [[-0.9, 1.0], [-0.9, 3.9], [-0.35, 4.5]], (far, q) => [far * 3, [0, 8.7, 11.1][q]], mesh); run.forEach((u, n) => { if (n % 2 === 0) poles.push(at_(u, -0.95)); }); for (const h of [3.9]) sweep(r, run, [[-0.88, h], [-0.88, h + 0.05], [-0.95, h + 0.05]], metres, cap); }
    for (const run of stretches(soft)) { // tyres stacked against the rail, held by a painted belt
      let next = along(r, run[0]).far; const end = along(r, run[run.length - 1]).far; for (let u = run[0]; u < run[run.length - 1] && next < end; u += 0.05) { if (((along(r, u).far - next) % r.far[LENGTH] + r.far[LENGTH]) % r.far[LENGTH] > 5) continue; tyres.push(at_(u, 0.5), at_(u, 1.16)); next = along(r, u).far + 0.68; }
      sweep(r, run, [[1.5, 0.16], [1.54, 0.2], [1.54, 0.92], [1.5, 0.96]], metres, belt);
    }
    // Boards edge to edge: each stretch is divided into boards of nearly the same length.
    let turn = r.side > 0 ? 0 : 2;
    for (const run of stretches(hung, 0.5)) {
      const total = run.slice(1).reduce((a, u, n) => { const p = along(r, run[n]), q = along(r, u); return a + Math.hypot(p.x - q.x, p.z - q.z); }, 0), n = Math.max(1, Math.round(total / 7.8)), each = total / n; let done = 0, from = 0;
      for (let b = 0; b < n; b++) { const list = [run[from]], share = [0]; while (from < run.length - 1 && (done < each * (b + 1) - 0.01 || list.length < 2)) { const p = along(r, run[from]), q = along(r, run[++from]); done += Math.hypot(p.x - q.x, p.z - q.z); list.push(run[from]); share.push(Math.min(1, done / each - b)); } if (list.length < 2) break; share[share.length - 1] = 1; // left to right as seen from the road
        const here = Math.round(list[list.length >> 1]) % LENGTH, theme = straight(here) ? null : themes[corner(here)], pick = theme ? theme[b % theme.length] : (turn += 5) % 14; let c = 0; const lap = list.length; sweep(r, list, [[0.2, 0.1], [0.2, 1.02]], (_, q) => { const f = share[Math.floor(c++ / 2) % lap]; return [r.side > 0 ? 1 - f : f, 1 - (pick + (1 - q) * 0.998 + 0.001) / BRANDS.length]; }, ads); }
    }
  }
  const galvanised = live(new THREE.MeshStandardMaterial({ color: 0xaeb4ba, roughness: 0.42, metalness: 0.6, side: THREE.DoubleSide }), { vertexHead: 'varying vec2 vB;', vertex: 'vB = uv;', fragmentHead: 'varying vec2 vB;', colour: '{ float dirt = vn( vec2( vB.x * .35, vB.y * .7 ) ) * .6 + vn( vec2( vB.x * 2.3, vB.y ) ) * .4; diffuseColor.rgb *= .62 + .5 * dirt; diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .12, .085, .06 ), smoothstep( .62, .9, dirt ) * .35 ); diffuseColor.rgb *= 1. - .5 * smoothstep( .47, .5, abs( fract( vB.x / 4. ) - .5 ) ); }' });
  skin(beam, galvanised); skin(cap, steel, false); skin(concrete, live(new THREE.MeshStandardMaterial({ color: 0x8f8b83, roughness: 0.92, side: THREE.DoubleSide }), { vertexHead: 'varying vec2 vB;', vertex: 'vB = uv;', fragmentHead: 'varying vec2 vB;', colour: 'diffuseColor.rgb *= .72 + .42 * vn( vB * vec2( 5., 3. ) ) - .3 * smoothstep( .47, .5, abs( fract( vB.x ) - .5 ) );' }));
  skin(belt, live(new THREE.MeshStandardMaterial({ roughness: 0.62, side: THREE.DoubleSide }), { vertexHead: 'varying vec2 vB;', vertex: 'vB = uv;', fragmentHead: 'varying vec2 vB;', colour: '{ float w = fwidth( vB.x ) + .001, f = fract( vB.x / 6. ) * 6.; vec3 red = vec3( .50, .022, .010 ), white = vec3( .66, .64, .58 ); diffuseColor.rgb = mix( red, white, smoothstep( 3. - w, 3. + w, f ) * ( 1. - smoothstep( 6. - w, 6., f ) ) ) * ( .7 + .4 * vn( vB * vec2( .8, 2. ) ) ); }' }));
  const post = new THREE.BoxGeometry(0.1, 1.12, 0.14); post.translate(0, 0.5, -0.04); many(post, steel, posts, false);
  const stack = new THREE.CylinderGeometry(0.34, 0.34, 1.1, 10, 1); stack.translate(0, 0.55, 0);
  many(stack, live(new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.85 }), { vertexHead: 'varying float vH; varying vec2 vC;', vertex: 'vH = position.y; vC = position.xz;', fragmentHead: 'varying float vH; varying vec2 vC;', colour: 'if ( vH > 1.09 ) diffuseColor.rgb *= smoothstep( .14, .2, length( vC ) ) * .8 + .1; else diffuseColor.rgb *= .25 + .75 * smoothstep( .0, .35, abs( fract( vH / .275 ) - .5 ) * -2. + 1. );' }), tyres);
  // Debris fence behind the barrier where cars could reach it, and in front of the grandstands.
  const net = paint(64, 64, (c) => { c.fillStyle = '#000'; c.fillRect(0, 0, 64, 64); c.strokeStyle = '#fff'; c.lineWidth = 3; for (const s of [-64, 0, 64]) { c.beginPath(); c.moveTo(s, 0); c.lineTo(s + 64, 64); c.moveTo(s + 64, 0); c.lineTo(s, 64); c.stroke(); } }); net.wrapS = net.wrapT = THREE.RepeatWrapping;
  skin(mesh, live(new THREE.MeshStandardMaterial({ color: 0x9aa0a6, alphaMap: net, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, metalness: 0.5, roughness: 0.4 })), false); const pole = new THREE.CylinderGeometry(0.05, 0.05, 4, 6); pole.translate(0, 2, 0); many(pole, steel, poles);
  skin(ads, live(new THREE.MeshStandardMaterial({ map: adverts, roughness: 0.5, side: THREE.DoubleSide }), { colour: 'if ( ! gl_FrontFacing ) diffuseColor.rgb = vec3( .09 );' }), false); // plain from behind, or the names read backwards

  // Braking boards. Measured from where the corner starts, on its outside; how many depends on the straight before it.
  const digits = paint(384, 128, (c) => { c.fillStyle = '#f3efe4'; c.fillRect(0, 0, 384, 128); c.fillStyle = '#14160f'; c.font = '850 62px "Anybody Variable", sans-serif'; ['150', '100', '50'].forEach((t, i) => c.fillText(t, 64 + i * 128, 68, 112)); });
  const marks: Place[][] = [[], [], []];
  for (const s of STOP_AT) { let start = s; while (Math.abs(curve(start)) > 0.008) start--; let run = 0; while (run < 260 && Math.abs(curve(start - run - 3)) < 0.008) run++; const side = curve(s) < 0 ? 1 : -1; [150, 100, 50].forEach((d, k) => { if (run < d + 15 || run < 85) return; const p = spot(Math.round(start - d), () => side * (HALF + 3.1)); p.yaw = Math.atan2(-at(start - d).dx, -at(start - d).dz); if (clear(p.x, p.z, 1.2)) marks[k].push(p); }); }
  // Blocks of foam, as thick as they really are, standing on the grass. Only the faces towards and away from the driver carry the number.
  marks.forEach((list, k) => { if (!list.length) return; const g = new THREE.BoxGeometry(1.1, 1.2, 0.16); g.translate(0, 0.56, 0); const uv = g.attributes.uv, n = g.attributes.normal; for (let i = 0; i < uv.count; i++) if (Math.abs(n.getZ(i)) > 0.5) uv.setX(i, (uv.getX(i) + k) / 3); else uv.setXY(i, 0.01, 0.03); many(g, live(new THREE.MeshStandardMaterial({ map: digits, roughness: 0.9 })), list); });

  // A footbridge where each sector begins, with its name facing the driver.
  GATES.forEach((s, k) => {
    const c = at(s), g = new THREE.Group(), y = height(c.x, c.z); g.position.set(c.x, y, c.z); g.rotation.y = Math.atan2(-c.dx, -c.dz); const colour = SECTOR_COLOURS[k], W = 31;
    const add = (w: number, h: number, d: number, x: number, yy: number, z: number, mat: THREE.Material) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, yy, z); b.castShadow = b.receiveShadow = true; g.add(b); }, body = live(new THREE.MeshStandardMaterial({ color: colour, roughness: 0.5 }));
    for (const e of [-1, 1]) { add(1, 11.5, 2.6, (e * W) / 2, 4.5, 0, steel); add(1.6, 0.8, 3.2, (e * W) / 2, 0.2, 0, steel); } add(W + 2, 0.35, 3, 0, 10.1, 0, steel); add(W + 2, 3.1, 0.25, 0, 11.8, 1.4, body); add(W + 2, 3.1, 0.25, 0, 11.8, -1.4, body); add(W + 2.6, 0.25, 3.4, 0, 13.5, 0, steel);
    const light = k === 2 ? '#14160f' : '#fff', board = (text: string) => new THREE.Mesh(new THREE.PlaneGeometry(W, 2.9), live(new THREE.MeshStandardMaterial({ roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.25, ...((t) => ({ map: t, emissiveMap: t }))(paint(2048, 192, (x) => { x.fillStyle = `#${colour.toString(16).padStart(6, '0')}`; x.fillRect(0, 0, 2048, 192); x.fillStyle = light; x.font = '850 168px "Anybody Variable", sans-serif'; x.fillText(text, 1024, 104, 1900); })) })));
    const front = board(SECTORS[k]); front.position.set(0, 11.8, 1.56); g.add(front); out.add(g);
    // The back stays plain: it is behind the words at the next stop.
  });

  if (!small) { const mast: Place[] = []; for (let i = 30; i < LENGTH; i += 62) for (const side of [-1, 1]) { const p = spot(i, (j) => side * (wallAt(side, j) + 5)); if (!straight(i) && clear(p.x, p.z, 22)) { mast.push(p); break; } } const rod = new THREE.CylinderGeometry(0.1, 0.2, 20, 8); rod.translate(0, 10, 0); const lamp = new THREE.BoxGeometry(3.4, 1.1, 0.35); lamp.rotateX(0.5); lamp.translate(0, 20, 0.3); many(rod, steel, mast); many(lamp, live(new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.5 }), { colour: 'totalEmissiveRadiance += vec3( 1., .94, .82 ) * 9. * uNight;' }), mast); for (const p of mast) floods.push(new THREE.Vector3(p.x, p.y + 20, p.z)); }
  return out;
}
