import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF, LENGTH, LINE, STOP_AT, at, curve, distance, height } from '../lib/track';
import { PALLOW, PLACES, SITES, shoot } from '../lib/camera';
import { place } from '../lib/timeline';
import { grain, live, seeded } from './look';

const std = (color: number, roughness = 0.8, extra: THREE.MeshStandardMaterialParameters = {}) => live(new THREE.MeshStandardMaterial({ color, roughness, ...extra }));
const up = new THREE.Vector3(0, 1, 0);

/** A strip that follows the road between two distances from its centre. */
function strip(from: number, to: number, lift: number, mat: THREE.Material, on: (i: number) => boolean = () => true, rise = 0, tile = 6) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], nor: number[] = [];
  for (let i = 0; i <= LENGTH; i++) {
    const p = at(i), wall = from === to;
    for (const [k, w] of [from, to].entries()) {
      const x = p.x - p.dz * w, z = p.z + p.dx * w;
      pos.push(x, height(x, z) + lift + (k ? rise : 0), z); uv.push(wall ? i / tile : k, wall ? k : i / tile);
      if (wall) nor.push(p.dz * Math.sign(from), 0, -p.dx * Math.sign(from)); else nor.push(0, 1, 0);
    }
    if (i < LENGTH && on(i)) { const a = 2 * i, q = to > from ? [a, a + 1, a + 2, a + 1, a + 3, a + 2] : [a, a + 2, a + 1, a + 1, a + 2, a + 3]; idx.push(...q); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = rise > 0; m.frustumCulled = false;
  return m;
}

const canvas = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => {
  const el = document.createElement('canvas'); el.width = w; el.height = h; draw(el.getContext('2d')!);
  const t = new THREE.CanvasTexture(el); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
};

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0, ry = 0, r = 0.12) => {
  const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)); g.rotateY(ry); g.translate(x, y + h / 2, z); return g;
};
const rod = (a: number[], b: number[], r = 0.12) => {
  const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), g = new THREE.CylinderGeometry(r, r, p.distanceTo(q), 10);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, q.clone().sub(p).normalize())); g.translate(...p.add(q).multiplyScalar(0.5).toArray()); return g;
};
const plain = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; };
const solid = (parts: THREE.BufferGeometry[], mat: THREE.Material) => { const m = new THREE.Mesh(mergeGeometries(parts.map(plain)), mat); m.castShadow = m.receiveShadow = true; return m; };

/** Stand-ins until each corner gets its finished miniature: plain white card, like an architect's model. */
function massing(i: number): THREE.BufferGeometry[] {
  if (i === 0) return [ // a paddock: one gate, five buildings
    box(9, 7, 8, -9, 0, -8), box(8, 5, 7, 2, 0, -10), box(8, 9, 8, 12, 0, -6), box(7, 4.5, 7, -11, 0, 5), box(8, 6, 6, 11, 0, 6),
    box(1, 5, 1, -3, 0, 9), box(1, 5, 1, 3, 0, 9), box(7, 1, 1.2, 0, 5, 9), ...[-11, -5, 5, 11].map((x) => rod([0, 0.5, 4], [x, 0.5, x % 2 ? -4 : 2], 0.25))];
  if (i === 2) return [ // a workshop with a saw-tooth roof
    box(24, 6, 13), ...[-9, -3, 3, 9].map((x) => { const g = new THREE.CylinderGeometry(3.4, 3.4, 13, 3); g.rotateX(Math.PI / 2); g.rotateZ(Math.PI / 6); g.scale(1, 0.8, 1); g.translate(x, 7.2, 0); return g; }), box(7, 0.8, 5, 0, 0, 11), box(5, 2.2, 3, 0, 0.8, 11)];
  if (i === 3) return [ // pit garages and a gantry
    ...[-10.5, -3.5, 3.5, 10.5].flatMap((x) => [box(0.6, 5, 9, x - 3.3, 0, -4), box(6.4, 5, 0.6, x, 0, -8.2)]), box(28.6, 1, 11, 0, 5, -3), box(0.6, 5, 9, 14, 0, -4), box(28, 0.25, 9, 0, 0, 6),
    ...[-4, 4].map((x) => box(0.5, 4.2, 0.5, x, 0, 6)), box(9, 0.5, 0.8, 0, 4.2, 6)];
  if (i === 4) return [ // a TV compound: van, dish, camera tower
    box(13, 5.5, 4.6, -5, 1, 0, 0.12), box(3.4, 3.6, 4.4, 4, 1, 1, 0.12), ...[-9, -1, 4].flatMap((x) => [-1.9, 2.2].map((z) => { const g = new THREE.CylinderGeometry(1, 1, 0.8, 24); g.rotateX(Math.PI / 2); g.translate(x, 1, z + (x > 2 ? 0.7 : 0)); return g; })),
    (() => { const g = new THREE.SphereGeometry(3.2, 32, 12, 0, Math.PI * 2, 0, 0.95); g.rotateX(2.2); g.translate(-7, 11.4, 1.6); return g; })(), rod([-7, 6.4, 0], [-7, 9, 0], 0.3),
    rod([11, 0, -5], [12.4, 10, -6.4]), rod([14, 0, -5], [12.6, 10, -6.4]), rod([11, 0, -8], [12.4, 10, -6.6]), rod([14, 0, -8], [12.6, 10, -6.6]), box(4, 0.4, 4, 12.5, 10, -6.5), box(1.4, 1.4, 2.6, 12.5, 11.2, -6)];
  if (i === 5) return [ // a leaderboard and a podium
    box(12, 22, 1.6, 0, 0, -4), ...Array.from({ length: 10 }, (_, k) => box(10.6, 1.5, 0.6, 0, 19.6 - k * 2, -3)), box(4.4, 3, 4, 0, 0, 5), box(4.4, 2.1, 4, -4.5, 0, 5), box(4.4, 1.5, 4, 4.5, 0, 5)];
  return [ // a small campus around a hall
    box(18, 8, 9, 0, 0, -6), box(7, 6, 16, -12, 0, 2), box(7, 6, 16, 12, 0, 2), box(20, 1, 11, 0, 8, -6), ...[-6, -3.6, -1.2, 1.2, 3.6, 6].map((x) => rod([x, 0, 0], [x, 7, 0], 0.45)), box(15, 1, 3, 0, 7, -0.4), box(4, 7, 4, 0, 9, -6), box(5, 0.8, 5, 0, 16, -6),
    ...[0, 1, 2].map((k) => box(15 - k, 0.4, 3.6 - k, 0, k * 0.4, 1.4))];
}

export type World = { group: THREE.Group; board: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; frame: THREE.Group };

export function buildWorld(trees: THREE.Group, small: boolean, wide: boolean): World {
  const group = new THREE.Group(), rnd = seeded(11);
  const [speckle, speckleN] = grain(512, [[256, 0.5], [128, 0.3], [32, 0.2]], 3, 1.7), [turf, turfN] = grain(512, [[256, 0.45], [96, 0.35], [24, 0.2]], 8, 5);

  // --- ground, darkened where things stand on it
  const SPAN = 1100, CELLS = 220, ground = new THREE.PlaneGeometry(SPAN, SPAN, CELLS, CELLS); ground.rotateX(-Math.PI / 2);
  const gp = ground.attributes.position;
  for (let i = 0; i < gp.count; i++) gp.setY(i, height(gp.getX(i), gp.getZ(i)));
  ground.computeVertexNormals();
  const shade = document.createElement('canvas'); shade.width = shade.height = 2048; const sc = shade.getContext('2d')!; sc.fillStyle = '#fff'; sc.fillRect(0, 0, 2048, 2048);
  const AREA = 700, dab = (x: number, z: number, r: number, a: number) => { const k = 2048 / AREA, g = sc.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.55, `rgba(0,0,0,${a * 0.55})`); g.addColorStop(1, 'rgba(0,0,0,0)'); sc.setTransform(r * k, 0, 0, r * k, (x / AREA + 0.5) * 2048, (z / AREA + 0.5) * 2048); sc.fillStyle = g; sc.fillRect(-1, -1, 2, 2); };
  const shadeTex = new THREE.CanvasTexture(shade); shadeTex.flipY = false; shadeTex.anisotropy = 4;
  const grass = live(new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.55 }), {
    uniforms: { uTurf: { value: turf }, uShade: { value: shadeTex }, uTurfN: { value: turfN } },
    vertexHead: 'varying vec3 vW;', vertex: 'vW = position;', fragmentHead: 'varying vec3 vW; uniform sampler2D uTurf; uniform sampler2D uShade;',
    colour: `{ vec2 p = vW.xz; float fine = texture2D( uTurf, p / 5.3 ).r, mid = texture2D( uTurf, p.yx / 23. + .3 ).r, big = vn( p / 38. ) * .65 + vn( p / 13. + 9. ) * .35;
      float mow = smoothstep( -.12, .12, sin( ( p.x * .8 + p.y * .6 ) * .42 ) );
      vec3 c = mix( vec3( .026, .070, .016 ), vec3( .060, .125, .026 ), big ); c = mix( c, vec3( .125, .125, .04 ), smoothstep( .62, .86, vn( p / 27. + 40. ) ) * .55 );
      c *= mix( .84, 1.12, mow ); c *= .45 + 1.1 * fine * .75 + .35 * mid;
      c *= texture2D( uShade, p / ${AREA}. + .5 ).r; diffuseColor.rgb = c; }`,
  });
  grass.normalMap = turfN; ground.attributes.uv.array.forEach((v, i, a) => { a[i] = v * (SPAN / 5.3); });
  const lawn = new THREE.Mesh(ground, grass); lawn.receiveShadow = true; group.add(lawn);

  // --- the road
  const road = live(new THREE.MeshStandardMaterial({ roughness: 0.82, normalMap: speckleN, normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 0.7 }), {
    uniforms: { uGrit: { value: speckle } }, vertexHead: 'attribute float ideal; varying float vI; varying vec2 vR; varying vec3 vW;', vertex: 'vI = ideal; vR = uv; vW = position;',
    fragmentHead: `#define HALF ${HALF.toFixed(3)}\n#define LAP ${LENGTH.toFixed(1)}\n#define POLE ${LINE[0].toFixed(3)}\n` + 'varying float vI; varying vec2 vR; varying vec3 vW; uniform sampler2D uGrit; float wear; float within( float v, float a, float b, float w ) { return smoothstep( a - w, a + w, v ) * ( 1. - smoothstep( b - w, b + w, v ) ); }',
    colour: `{ float g = texture2D( uGrit, vW.xz / 2.6 ).r, x = vR.x * 2. - 1., along = vR.y * 6.; float line = vI;
      wear = exp( -pow( ( abs( x - line ) - .12 ) * 9., 2. ) ) * .8 + exp( -pow( ( x - line ) * 2.6, 2. ) ) * .5; wear *= .75 + .5 * vn( vec2( x * 9., along / 14. ) );
      vec3 c = vec3( .074, .070, .064 ) * ( .62 + .78 * g ) * ( .88 + .28 * vn( vW.xz / 9. ) ); c *= 1. - .42 * wear; c *= .93 + .07 * step( .5, fract( along / 96. ) ); 
      float side = x * HALF, ws = fwidth( side ), wl = fwidth( along ), paint = within( abs( side ), HALF - .32, HALF - .1, ws );                      // edge lines
      float lap = along > LAP * .5 ? along - LAP : along;                                              // the grid, painted on
      for ( int i = 0; i < 7; i ++ ) { float f = 3.1 - float( i ) * 9., q = i == 0 ? POLE : ( i % 2 == 0 ? -2.7 : 2.7 ); if ( i > 0 && POLE < 0. ) q = -q;
        paint = max( paint, max( within( lap, f - .16, f, wl ) * within( abs( side - q ), -1., 1.35, ws ), within( lap, f - 1.5, f, wl ) * within( abs( side - q ), 1.2, 1.35, ws ) ) ); }
      c = mix( c, vec3( .74, .72, .67 ) * ( .8 + .3 * g ), paint * .92 );
      vec2 sq = vec2( ( lap - 4.2 ) / .72, ( side + HALF ) / .72 ); float chq = within( lap, 4.2, 5.64, wl ) * step( abs( side ), HALF - .1 ), odd = mod( floor( sq.x ) + floor( sq.y ), 2. );
      c = mix( c, mix( vec3( .012 ), vec3( .78, .76, .71 ), odd ) * ( .8 + .3 * g ), chq ); wear *= 1. - chq;
      diffuseColor.rgb = c; }`,
    rough: 'roughnessFactor -= .1 * wear;',
  });
  const roadMesh = strip(-HALF, HALF, 0.07, road);
  roadMesh.geometry.setAttribute('ideal', new THREE.Float32BufferAttribute(Array.from({ length: (LENGTH + 1) * 2 }, (_, i) => LINE[(i >> 1) % LENGTH] / HALF), 1)); speckleN.repeat.set(5, 2.4); group.add(roadMesh);

  const bend = (i: number, reach: number) => { let m = 0; for (let k = -reach; k <= reach; k += 3) { const c = curve(i + k); if (Math.abs(c) > Math.abs(m)) m = c; } return m; };
  const tight = Array.from({ length: LENGTH }, (_, i) => bend(i, 12)), near = Array.from({ length: LENGTH }, (_, i) => bend(i, 30));
  const quiet = (i: number) => STOP_AT.every((s, k) => k === 1 || Math.abs(i - s) > (k === 6 ? 95 : 62)); // nothing busy behind the words
  const white = std(0xe9e6dd, 0.55), red = std(0xd0260f, 0.5), gravel = live(new THREE.MeshStandardMaterial({ color: 0xc3a57a, roughness: 1, map: speckle, normalMap: turfN }));
  const apron = live(new THREE.MeshStandardMaterial({ color: 0x5b5c60, roughness: 0.9, map: speckle }));
  // Kerbs go where cars use them: inside each corner, and outside where the racing line runs wide.
  const used = [-1, 1].map((side) => LINE.map((o) => (o * side > HALF - 1.6 ? 1 : 0))), beside = (side: number, i: number, reach: number) => { for (let k = -reach; k <= reach; k++) if (used[side < 0 ? 0 : 1][(i + k + LENGTH) % LENGTH]) return true; return false; };
  const kerbed = (side: number, i: number) => beside(side, i, 7) && Math.abs(near[i % LENGTH]) > 0.0075, apronAt = (side: number, i: number) => beside(side, i, 20) && Math.abs(near[i % LENGTH]) > 0.004;
  for (const side of [-1, 1]) {
    for (const [k, m] of [red, white].entries()) group.add(strip(side * (HALF - 0.05), side * (HALF + 1.15), 0.1, m, (i) => kerbed(side, i) && (i >> 1) % 2 === k));
    group.add(strip(side * (HALF - 0.1), side * (HALF + 2.6), 0.045, apron, (i) => apronAt(side, i)));
    const outside = (i: number) => quiet(i) && Math.sign(near[i]) === -side && Math.abs(near[i]) > 0.012;
    group.add(strip(side * (HALF + 2.6), side * (HALF + 10), 0.035, gravel, outside, 0, 7));
  }
  // --- crash barriers on the outside of the corners and along the main straight
  const rail = live(new THREE.MeshStandardMaterial({ roughness: 0.45, side: THREE.DoubleSide, map: canvas(512, 64, (c) => { c.fillStyle = '#f0ece2'; c.fillRect(0, 0, 512, 64); c.fillStyle = '#e8401c'; c.fillRect(0, 0, 256, 64); c.fillStyle = 'rgba(0,0,0,.16)'; c.fillRect(0, 30, 512, 3); c.fillRect(0, 60, 512, 4); for (let x = 0; x < 512; x += 64) c.fillRect(x, 0, 2, 64); }) }));
  const straight = (i: number) => i < 150 || i > LENGTH - 95;
  for (const side of [-1, 1]) group.add(strip(side * (HALF + 11), side * (HALF + 11), 0, rail, (i) => !straight(i) && quiet(i) && Math.sign(near[i]) === -side && Math.abs(near[i]) > 0.012, 1.15, 8));

  // --- main straight: pit wall, start line, gantry, grandstand
  const steel = std(0x2a2d33, 0.4, { metalness: 0.6 }), concrete = std(0xb9b5ab, 0.85), bright = std(0xe8401c, 0.45);
  group.add(strip(HALF + 4, HALF + 4, 0, std(0xd8d4c9, 0.8, { side: THREE.DoubleSide }), straight, 1.1), strip(-HALF - 4, -HALF - 4, 0, std(0xd8d4c9, 0.8, { side: THREE.DoubleSide }), straight, 1.1));
  const line = at(0), y0 = height(line.x, line.z), start = new THREE.Group(); start.position.set(line.x, y0, line.z); group.add(start);
  start.add(solid([box(0.5, 8, 0.5, 9, 0, -9.4), box(0.5, 8, 0.5, 10.6, 0, -9.4), box(2.4, 1.6, 17, 9.8, 7.4, -1.6), rod([9.8, 13, -9.4], [9.8, 9, 4], 0.09), box(0.5, 5, 0.5, 9.8, 8, -9.4)], steel));
  const lamps = solid([-3.2, -1.6, 0, 1.6, 3.2].flatMap((z) => [0, 1].map((k) => { const g = new THREE.CylinderGeometry(0.3, 0.3, 0.12, 20); g.rotateZ(Math.PI / 2); g.translate(8.55, 7.8 + k * 0.75, z); return g; })), live(new THREE.MeshStandardMaterial({ color: 0x300500, emissive: 0xff2200, emissiveIntensity: 2.4 }))); start.add(lamps);
  const stand = (length: number) => {
    const g: THREE.BufferGeometry[] = [], rows = 11;
    for (let r = 0; r < rows; r++) g.push(box(length, 0.6 + r * 0.62, 1.05, 0, 0, -r * 1.05, 0, 0.04));
    const o = new THREE.Group(); o.add(solid(g, concrete), solid([box(length + 1, 0.35, 14, 0, 11.4, -6), box(length + 1, 9.2, 0.4, 0, 0, -12.2)], std(0xf1ede3, 0.6)), solid([...Array.from({ length: Math.ceil(length / 9) + 1 }, (_, k) => rod([-length / 2 + k * (length / Math.ceil(length / 9)), 0, -11.8], [-length / 2 + k * (length / Math.ceil(length / 9)), 11.4, -11.8], 0.18)), box(length + 1, 1, 0.3, 0, 10.6, 1)], bright));
    const person = new THREE.CapsuleGeometry(0.19, 0.34, 2, 6); person.scale(1, 1, 0.72); person.translate(0, 0.4, 0); const head = new THREE.SphereGeometry(0.125, 6, 4); head.translate(0, 0.9, 0);
    const seats = Math.floor(length / 0.62), crowd = new THREE.InstancedMesh(mergeGeometries([plain(person), plain(head)]), live(new THREE.MeshStandardMaterial({ roughness: 0.8 }), { vertex: 'float who = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 3.1; transformed.y += abs( sin( uTime * 5.5 + who ) ) * ( .05 + .42 * uCheer * fract( who * 7.7 ) ) + .5 * smoothstep( .93, 1., sin( instanceMatrix[3].x * .16 - uTime * 1.5 ) );' }), seats * rows);
    const m = new THREE.Matrix4(), c = new THREE.Color(), tones = [0xf4efe2, 0xe8401c, 0x20304f, 0xf5b82e, 0x6d8fb5, 0x2c2c30, 0xb9462c, 0xd9d2c2]; let n = 0;
    for (let r = 0; r < rows; r++) for (let k = 0; k < seats; k++) { if (rnd() < 0.16) continue; m.makeScale(1, 0.9 + rnd() * 0.25, 1).setPosition(-length / 2 + 0.4 + k * 0.62 + rnd() * 0.12, 0.6 + r * 0.62, -r * 1.05); crowd.setMatrixAt(n, m); crowd.setColorAt(n++, c.set(tones[(rnd() * tones.length) | 0])); }
    crowd.count = n; crowd.receiveShadow = true; o.add(crowd); return o;
  };
  for (const x of [-46, 14, 74]) { const s = stand(52), px = line.x + x, pz = line.z - 17; s.position.set(px, height(px, pz) - 0.4, pz); group.add(s); }
  // flags on the grandstand roofs
  const cloth = new THREE.PlaneGeometry(2.6, 1.7, 14, 6); cloth.translate(1.3, 0, 0);
  const wave = 'float w = position.x / 2.6; transformed.z += sin( position.x * 2.4 - uTime * 6. + instanceMatrix[3].x ) * .28 * w; transformed.y -= .25 * w * w;';
  const flags = new THREE.InstancedMesh(cloth, live(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 }), { vertex: wave }), 26), poles: THREE.BufferGeometry[] = [], fm = new THREE.Matrix4();
  for (let k = 0; k < 26; k++) { const x = line.x - 68 + k * 6.6, z = line.z - 22, y = height(line.x - 46 + Math.round((x - line.x + 46) / 60) * 60, line.z - 17) + 11.2; poles.push(rod([x, y, z], [x, y + 4.4, z], 0.05)); flags.setMatrixAt(k, fm.makeRotationY(-0.35).setPosition(x, y + 3.4, z)); flags.setColorAt(k, new THREE.Color([0xe8401c, 0xf4efe2, 0xf5b82e][k % 3])); }
  flags.castShadow = true; group.add(flags, solid(poles, steel));

  // --- checkpoints
  const card = std(0xe9e4d8, 0.9);
  SITES.forEach((s, i) => {
    if (i === 1) return;
    const m = solid(massing(i), card); m.position.set(s.x, s.y - 0.25, s.z); const eye = shoot({ s: STOP_AT[i], stop: i + 1, k: 1, out: false }, wide).eye; m.rotation.y = Math.atan2(eye.x - s.x, eye.z - s.z) + (s.view.dot(s.ahead) > 0 ? 0.45 : -0.45); m.scale.setScalar(0.84); group.add(m); dab(s.x, s.z, 23, 0.55);
    const base = new THREE.Mesh(new RoundedBoxGeometry(28.5, 1.4, 25, 3, 0.3), concrete); base.position.copy(m.position).y -= 0.55; base.rotation.y = m.rotation.y; base.receiveShadow = base.castShadow = true; group.add(base);
  });
  // --- Pallow's billboard. Its size depends on the screen, so main.ts sets the scale.
  const frame = new THREE.Group(), b = SITES[1]; frame.position.set(b.x, b.y, b.z); frame.lookAt(b.x - b.view.x, b.y, b.z - b.view.z); group.add(frame);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false })); frame.add(board); dab(b.x, b.z, 16, 0.5);

  // --- trees, kept off the road, the miniatures and the ground that text sits on
  const kept = new Set<number>(), cell = (x: number, z: number) => Math.floor(x / 4 + 500) * 1000 + Math.floor(z / 4 + 500), keep = (x: number, z: number, r: number) => { for (let a = -r; a <= r; a += 4) for (let b = -r; b <= r; b += 4) if (a * a + b * b <= r * r) kept.add(cell(x + a, z + b)); };
  const way = PLACES.map((s, i) => ({ s, from: i * 2760, to: i * 2760 + 690 })), dir = new THREE.Vector3();
  for (let y = 0; y < way[way.length - 1].from; y += 30) { const p = place(way, y), v = shoot(p, wide), reach = v.eye.distanceTo(v.look) * (p.stop === PALLOW ? 1 : 0.9); dir.subVectors(v.look, v.eye).normalize(); for (let d = 0; d < reach; d += 8) keep(v.eye.x + dir.x * d, v.eye.z + dir.z * d, 8 + d * 0.12); }
  const clearOf = (x: number, z: number) => !kept.has(cell(x, z)) && distance(x, z) > 21 && !(Math.abs(z - line.z) < 42 && x > -110 && x < 130) && SITES.every((s) => Math.hypot(x - s.x, z - s.z) > 27);
  const kinds = ['tree0', 'tree1', 'tree2', 'tree3', 'far0', 'far1', 'far2', 'far3'].map((name) => trees.getObjectByName(name)!).map((t) => { const part = (name: string) => t.children.find((c) => c.name.startsWith(name)) as THREE.Mesh; return { leaves: part('leaves'), trunk: part('trunk') }; });
  const spots: { x: number; z: number; r: number; kind: number }[] = [], want = small ? 420 : 900;
  for (let tries = 0; spots.length < want && tries < 30000; tries++) {
    const x = (rnd() - 0.5) * 900, z = (rnd() - 0.5) * 640; if (Math.sin(x / 31) + Math.sin(z / 27 + 2) + Math.sin((x - z) / 53) < 0.15 || !clearOf(x, z)) continue;
    const r = 0.95 + rnd() * 0.85; if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 3.1 * r)) continue;
    spots.push({ x, z, r, kind: Math.sin(x / 60 + z / 45) > 0.45 ? 3 : (rnd() * 3) | 0 }); if (distance(x, z) > 48) spots[spots.length - 1].kind += 4; dab(x, z, 4.6 * r, 0.62);
  }
  shadeTex.needsUpdate = true;
  const foliage = live(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, envMapIntensity: 0.5 }), {
    vertex: 'float gust = sin( uTime * 1.3 + instanceMatrix[3].x * .09 ) * .5 + sin( uTime * 2.7 + instanceMatrix[3].z * .2 + position.y ) * .2; transformed.x += gust * .018 * position.y * position.y; transformed.z += gust * .010 * position.y * position.y;',
  }), bark = std(0x4a3626, 0.95), tint = new THREE.Color(), q = new THREE.Quaternion(), cells = new Map<string, typeof spots>();
  spots.forEach((s) => { const key = `${s.kind}|${Math.floor(s.x / 130)}|${Math.floor(s.z / 130)}`; cells.set(key, [...(cells.get(key) ?? []), s]); });
  for (const list of cells.values()) {
    const kind = kinds[list[0].kind], leaves = new THREE.InstancedMesh(kind.leaves.geometry, foliage, list.length), trunks = new THREE.InstancedMesh(kind.trunk.geometry, bark, list.length), m = new THREE.Matrix4();
    list.forEach((s, i) => {
      m.compose(new THREE.Vector3(s.x, height(s.x, s.z), s.z), q.setFromAxisAngle(up, rnd() * 6.28), new THREE.Vector3(s.r, s.r * (0.9 + rnd() * 0.3), s.r));
      leaves.setMatrixAt(i, m); trunks.setMatrixAt(i, m); leaves.setColorAt(i, s.kind % 4 === 3 ? tint.setHSL(0.36 + rnd() * 0.04, 0.45, 0.17 + rnd() * 0.05) : tint.setHSL(0.17 + rnd() * 0.1, 0.62, 0.23 + rnd() * 0.1));
    });
    leaves.castShadow = leaves.receiveShadow = true; group.add(leaves, trunks);
  }
  return { group, board, frame };
}
export { box, rod, solid, std };
