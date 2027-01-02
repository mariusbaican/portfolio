/** The ground's colour, worked out once by the graphics chip, the blades of grass that stand on it, and the wear on the road. */
import * as THREE from 'three';
import { HALF, LENGTH, LINE, STOP_AT, curve, height, wrap } from '../lib/track';
import { CLOUD, live, seeded, shared } from './look';

/** How far the ground reaches, and the squares it is drawn in. */
export const SPAN = 1400, CELLS = 240;
const AREA = 700; // what the two canvases cover

/** Metres. 200 took the graphics chip just as long, with more draw calls. */
export const CELL = 350;
/** Cuts a long mesh into squares of ground, so that the ones behind you aren't drawn. They share their points. */
export function cells(mesh: THREE.Mesh, size = CELL): THREE.Object3D {
  const g = mesh.geometry, p = g.attributes.position, index = g.index!, lots = new Map<string, { idx: number[]; box: THREE.Box3 }>(), v = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) { const a = index.getX(i), key = `${Math.floor(p.getX(a) / size)},${Math.floor(p.getZ(a) / size)}`; let lot = lots.get(key); if (!lot) lots.set(key, (lot = { idx: [], box: new THREE.Box3() })); for (let k = 0; k < 3; k++) { const j = index.getX(i + k); lot.idx.push(j); lot.box.expandByPoint(v.fromBufferAttribute(p, j)); } }
  const out = new THREE.Group(); for (const { idx, box } of lots.values()) { const part = new THREE.BufferGeometry(); for (const [name, a] of Object.entries(g.attributes)) part.setAttribute(name, a); part.setIndex(idx); part.boundingBox = box; part.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); const m = new THREE.Mesh(part, mesh.material); m.castShadow = mesh.castShadow; m.receiveShadow = mesh.receiveShadow; m.matrixAutoUpdate = false; out.add(m); }
  out.matrixAutoUpdate = false;
  if (import.meta.env.DEV) console.assert(out.children.reduce((n, m) => n + (m as THREE.Mesh).geometry.index!.count, 0) === index.count, 'cells lost triangles');
  return out;
}

/** Drops the triangles that face `away`, where nobody ever stands to see them. */
export function trim(g: THREE.BufferGeometry, away: (x: number, y: number, z: number) => boolean) {
  const n = g.index ? g.toNonIndexed() : g, p = n.attributes.position, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), keep: number[] = [];
  for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c).normalize(); if (!away(b.x, b.y, b.z)) keep.push(i, i + 1, i + 2); }
  const out = new THREE.BufferGeometry(); for (const [name, q] of Object.entries(n.attributes)) { const d = new Float32Array(keep.length * q.itemSize); keep.forEach((i, k) => { for (let j = 0; j < q.itemSize; j++) d[k * q.itemSize + j] = q.getComponent(i, j); }); out.setAttribute(name, new THREE.BufferAttribute(d, q.itemSize)); } return out;
}

/** Red, green, blue: the ground's colour as a square root. Alpha: how much grass stands there. */
export const groundMap = new THREE.WebGLRenderTarget(2048, 2048, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
export function bakeGround(renderer: THREE.WebGLRenderer, shade: THREE.Texture, zones: THREE.Texture) {
  const mat = new THREE.ShaderMaterial({ depthTest: false, uniforms: { uNoise: shared.noise, uClouds: shared.clouds, uTime: shared.time, uNight: shared.night, uShade: { value: shade }, uZones: { value: zones }, uHigh: { value: heights() } }, vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4( position.xy, 0., 1. ); }',
    fragmentShader: `${CLOUD} varying vec2 vP; uniform sampler2D uShade, uZones, uHigh; void main() { vec2 p = vP * ${SPAN / 2}., q = p / ${AREA}. + .5; bool in_ = max( abs( p.x ), abs( p.y ) ) < ${AREA / 2}.; vec4 zone = in_ ? texture2D( uZones, q ) : vec4( 0. ); float high = texture2D( uHigh, vP * .5 + .5 ).r, big = vn( p / 38. ) * .65 + vn( p / 13. + 9. ) * .35, small = vn( p / 3.1 ) * .6 + vn( p / 1.3 + 20. ) * .4;
      float mow = smoothstep( -.12, .12, sin( ( p.x * .8 + p.y * .6 ) * .42 ) ), lawn = smoothstep( .25, .75, zone.r );
      vec3 c = mix( vec3( .062, .100, .026 ), vec3( .098, .142, .038 ), big ) * mix( .86, 1.12, mow ); c = mix( c, vec3( .160, .158, .066 ), smoothstep( .58, .9, vn( p / 27. + 40. ) * .6 + small * .4 ) * .5 );
      vec3 wild = mix( vec3( .060, .088, .026 ), vec3( .170, .165, .070 ), smoothstep( .3, .8, vn( p / 11. + 3. ) * .55 + small * .45 ) ); wild = mix( wild, vec3( .15, .115, .075 ), smoothstep( .66, .84, vn( p / 7. + 70. ) * .6 + small * .4 ) * .55 );
      c = mix( wild, c, lawn ); c = mix( c, vec3( .165, .142, .098 ), .8 * zone.b * smoothstep( .35, .8, small + zone.b * .3 ) ); // dust thrown up beside the road
      float woods = smoothstep( 7., 20., high ); c = mix( c, mix( vec3( .014, .022, .008 ), vec3( .026, .038, .012 ), vn( p / 5. ) ), .9 * woods ); if ( in_ ) c *= texture2D( uShade, q ).r;
      gl_FragColor = vec4( sqrt( c ), ( 1. - zone.g ) * ( 1. - woods ) * ( 1. - .8 * zone.b * small ) ); }` });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), scene = new THREE.Scene(); quad.frustumCulled = false; scene.add(quad); renderer.setRenderTarget(groundMap); renderer.render(scene, new THREE.Camera()); renderer.setRenderTarget(null); mat.dispose(); quad.geometry.dispose();
  for (const t of [shade, zones]) { t.dispose(); (t.image as HTMLCanvasElement).width = 1; } // 40 MB that nothing needs any more
}
let high: THREE.DataTexture | null = null;
/** The height of the ground at each corner of its squares, for the shaders. */
function heights() {
  if (high) return high; const n = CELLS + 1, d = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) d[j * n + i] = height((i / CELLS - 0.5) * SPAN, (j / CELLS - 0.5) * SPAN);
  high = new THREE.DataTexture(d, n, n, THREE.RedFormat, THREE.FloatType); high.needsUpdate = true; return high;
}

/** Blades of grass round whatever the camera looks at. They stay where they grow: as the view moves on, those left behind are planted again ahead. */
export function blades(count: number) {
  const PER = 9, L = 30, rnd = seeded(5), pos: number[] = [], idx: number[] = [], g = new THREE.InstancedBufferGeometry();
  for (let b = 0; b < PER; b++) { const a = (b / PER) * 6.283 + rnd() * 0.7, r = 0.03 + rnd() * 0.17, turn = rnd() * 6.283, tall = 0.6 + rnd() * 0.6; for (const [s, h] of [[-1, 0], [1, 0], [0.12, 1]]) pos.push(Math.cos(a) * r, h * tall, Math.sin(a) * r, s, Math.cos(turn), Math.sin(turn)); idx.push(b * 3, b * 3 + 1, b * 3 + 2); }
  const both = new THREE.InterleavedBuffer(new Float32Array(pos), 6); g.setAttribute('position', new THREE.InterleavedBufferAttribute(both, 3, 0)); g.setAttribute('blade', new THREE.InterleavedBufferAttribute(both, 3, 3)); g.setIndex(idx);
  const root = new Float32Array(count * 4); for (let i = 0; i < count; i++) root.set([rnd() * L, rnd() * L, rnd() * 6.283, rnd()], i * 4); g.setAttribute('root', new THREE.InstancedBufferAttribute(root, 4)); g.instanceCount = count;
  const centre = { value: new THREE.Vector2() }, mat = live(new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), { matte: true, uniforms: { uCentre: centre, uGround: { value: groundMap.texture }, uHigh: { value: heights() } },
    vertexHead: `attribute vec3 blade; attribute vec4 root; uniform vec2 uCentre; uniform sampler2D uGround, uHigh; varying vec3 vHue; varying float vTip;
      float land( vec2 p ) { vec2 q = ( p / ${SPAN}. + .5 ) * ${CELLS}., f = fract( q ); ivec2 i = ivec2( q ); float a = texelFetch( uHigh, i, 0 ).r, b = texelFetch( uHigh, i + ivec2( 1, 0 ), 0 ).r, c = texelFetch( uHigh, i + ivec2( 0, 1 ), 0 ).r, d = texelFetch( uHigh, i + 1, 0 ).r; return f.x + f.y < 1. ? a + f.x * ( b - a ) + f.y * ( c - a ) : d + ( 1. - f.x ) * ( c - d ) + ( 1. - f.y ) * ( b - d ); }`, // split into triangles as the ground is
    vertex: `{ vec2 at2 = root.xy + ${L}. * floor( ( uCentre - root.xy ) / ${L}. + .5 ); vec4 soil = textureLod( uGround, at2 / ${SPAN}. + .5, 0. ); float away = distance( cameraPosition, vec3( at2.x, cameraPosition.y, at2.y ) ), edge = 1. - smoothstep( ${(L * 0.38).toFixed(1)}, ${(L * 0.5).toFixed(1)}, max( abs( at2.x - uCentre.x ), abs( at2.y - uCentre.y ) ) ), size = smoothstep( .2, .7, soil.a - .3 * root.w ) * edge;
      if ( size < .05 ) transformed = vec3( 0., -1e4, 0. ); else { float c = cos( root.z ), s = sin( root.z ), wide = max( .006, away * .0011 ), tall = ( .07 + .13 * root.w * root.w ) * size; vec2 o = position.xz + blade.yz * blade.x * wide * ( 1. - .85 * step( .01, position.y ) ), lean = vec2( cos( root.w * 40. + position.x * 50. ), sin( root.w * 40. + position.x * 50. ) ) * .55 + vec2( .35, .15 ) * sin( uTime * 1.7 + at2.x * .35 + at2.y * .2 );
        o = vec2( c * o.x - s * o.y, s * o.x + c * o.y ); transformed = vec3( at2.x + o.x + lean.x * position.y * tall, land( at2 + o ) + position.y * tall, at2.y + o.y + lean.y * position.y * tall ); }
      vHue = soil.rgb * soil.rgb * ( .8 + .5 * fract( root.w * 17. + position.x * 9. ) ); vTip = position.y; }`,
    fragmentHead: 'varying vec3 vHue; varying float vTip;', colour: 'diffuseColor.rgb = vHue * mix( .42, 1.75, vTip ) * mix( vec3( 1. ), vec3( 1.2, 1.1, .75 ), vTip * vTip ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( dot( diffuseColor.rgb, vec3( .3, .6, .1 ) ) ) * vec3( .72, .80, .74 ), .62 * uNight );', bumps: 'normal = normalize( mat3( viewMatrix ) * vec3( 0., 1., 0. ) );' });
  // Every blade points up for the lighting, and its shadow is looked up where it stands.
  const before = mat.onBeforeCompile; mat.onBeforeCompile = (s, r) => { before(s, r); s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3( 0., 1., 0. );'); };
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.receiveShadow = true; const way = new THREE.Vector3();
  return { mesh, follow: (camera: THREE.Camera) => { camera.getWorldDirection(way); const flat = Math.hypot(way.x, way.z) || 1; centre.value.set(camera.position.x + (way.x / flat) * L * 0.3, camera.position.z + (way.z / flat) * L * 0.34); } };
}

/** The road's wear, unrolled: along the lap from left to right, across the road from top to bottom. Red: rubber. Green: dust and marbles. Blue: newer tarmac. */
export function wear() {
  const W = 4096, H = 256, el = document.createElement('canvas'), rnd = seeded(23); el.width = W; el.height = H; const c = el.getContext('2d')!; c.fillStyle = '#000'; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'lighter'; c.lineJoin = 'round'; c.lineCap = 'butt';
  const kx = W / LENGTH, ky = H / (2 * HALF), y = (side: number) => (side + HALF) * ky, gauss = () => rnd() + rnd() + rnd() - 1.5;
  /** One tyre's path: `off` metres from the racing line, drifting by `drift` over its length. */
  const track = (from: number, long: number, off: number, wide: number, colour: string, drift = 0) => { c.strokeStyle = colour; c.lineWidth = wide * ky; const lap0 = Math.floor(from / LENGTH); for (const lap of [lap0, lap0 + 1]) { c.beginPath(); for (let d = 0; d <= long; d += 3) { const s = from + d, t = d / long, px = (s - lap * LENGTH) * kx, py = y(LINE[Math.floor(wrap(s))] + off + drift * t * t); if (d) c.lineTo(px, py); else c.moveTo(px, py); } c.stroke(); } };
  for (let k = 0; k < 90; k++) { const off = gauss() * 1.1, from = rnd() * LENGTH, long = 250 + rnd() * 900; for (const e of [-0.8, 0.8]) track(from, long, off + e, 0.34, 'rgb(13,0,0)'); } // the groove: many cars, never quite in the same place
  for (const s of STOP_AT) { let start = s; while (Math.abs(curve(start)) > 0.008) start--; // locked wheels into each corner, wheelspin out of it
    for (let k = 0; k < 9; k++) { const off = gauss() * 1.9, from = start - 75 + rnd() * 60, long = 14 + rnd() * 42, dark = 30 + rnd() * 60, drift = gauss() * 1.2, both = rnd() < 0.6; for (const [a, b] of [[0, 1], [0.12, 0.8], [0.3, 0.45]]) track(from + long * a, long * b, off - 0.8 + drift * a * a, 0.26, `rgb(${(dark * 0.45) | 0},0,0)`, drift * b); if (both) track(from + 2, long * 0.9, off + 0.8, 0.26, `rgb(${(dark * 0.8) | 0},0,0)`, drift); }
    for (let k = 0; k < 5; k++) { const off = gauss() * 0.9, from = s + 6 + rnd() * 30, long = 12 + rnd() * 30, dark = 25 + rnd() * 40; for (const e of [-0.78, 0.78]) track(from, long, off + e, 0.34, `rgb(${dark | 0},0,0)`, gauss() * 0.6); } }
  for (let i = 1; i < 7; i++) for (const e of [-0.78, 0.78]) { const q = (i % 2 ? 2.7 : -2.7) * (LINE[0] < 0 ? -1 : 1), s = LENGTH - 2.2 - i * 9; c.strokeStyle = 'rgb(70,0,0)'; c.lineWidth = 0.36 * ky; c.beginPath(); c.moveTo(s * kx, y(-q + e)); c.lineTo((s + 11) * kx, y(-q * 0.96 + e)); c.stroke(); } // the grid's getaways
  for (let k = 0; k < 2600; k++) { const s = rnd() * LENGTH, side = rnd() < 0.5 ? -1 : 1, deep = rnd() * rnd() * 1.5, busy = LINE[Math.floor(s)] * side > HALF - 2.6; if (busy) continue; c.fillStyle = `rgb(0,${(10 + rnd() * 30) | 0},0)`; const w = (2 + rnd() * 12) * kx, h = (0.1 + rnd() * 0.45) * ky, yy = y(side * (HALF - 0.1 - deep)); c.beginPath(); c.ellipse(s * kx, yy, w / 2, h / 2, 0, 0, 7); c.fill(); } // dust where nobody drives
  for (let k = 0; k < 15; k++) { const s = 170 + rnd() * (LENGTH - 300), long = 8 + rnd() * 46, lane = rnd() < 0.45, a = lane ? -HALF + 0.5 : rnd() * 7 - 5, w = lane ? HALF - 0.5 : 1.6 + rnd() * 2.6; c.fillStyle = `rgb(0,0,${(60 + rnd() * 90) | 0})`; c.fillRect(s * kx, y(a), long * kx, w * ky); } // repairs
  const t = new THREE.CanvasTexture(el); t.flipY = false; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
