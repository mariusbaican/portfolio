import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF, LENGTH, LINE, STOP_AT, at, curve, height, sectorAt, pitWall } from '../lib/track';
import { PALLOW, PLACES, SITES, shoot } from '../lib/camera';
import { place } from '../lib/timeline';
import { forest, grove, type Spot } from './forest';
import { minis, type Mini } from './sites';
import { live, seeded, floods, shared, NEUTRAL } from './look';
import { AREA, SECTOR_COLOURS, furniture, zones } from './verge';

const std = (color: number, roughness = 0.8, extra: THREE.MeshStandardMaterialParameters = {}) => live(new THREE.MeshStandardMaterial({ color, roughness, ...extra }));
const up = new THREE.Vector3(0, 1, 0);

/** A strip that follows the road between two distances from its centre. */
type Off = number | ((i: number) => number);
function strip(from: Off, to: Off, lift: number, mat: THREE.Material, on: (i: number) => boolean = () => true, rise = 0, tile = 6) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], nor: number[] = [];
  for (let i = 0; i <= LENGTH; i++) {
    const p = at(i), wall = from === to, a0 = typeof from === 'number' ? from : from(i % LENGTH), b0 = typeof to === 'number' ? to : to(i % LENGTH);
    for (const [k, w] of [a0, b0].entries()) {
      const x = p.x - p.dz * w, z = p.z + p.dx * w;
      pos.push(x, height(x, z) + lift + (k ? rise : 0), z); uv.push(wall ? i / tile : k, wall ? k : i / tile);
      if (wall) nor.push(p.dz * Math.sign(a0), 0, -p.dx * Math.sign(a0)); else nor.push(0, 1, 0);
    }
    if (i < LENGTH && on(i)) { const a = 2 * i, q = b0 > a0 ? [a, a + 1, a + 2, a + 1, a + 3, a + 2] : [a, a + 2, a + 1, a + 1, a + 2, a + 3]; idx.push(...q); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = rise > 0; m.frustumCulled = false;
  return m;
}

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0, ry = 0, r = 0.12) => {
  const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)); g.rotateY(ry); g.translate(x, y + h / 2, z); return g;
};
const rod = (a: number[], b: number[], r = 0.12) => {
  const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), g = new THREE.CylinderGeometry(r, r, p.distanceTo(q), 10);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, q.clone().sub(p).normalize())); g.translate(...p.add(q).multiplyScalar(0.5).toArray()); return g;
};
const plain = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; };
const solid = (parts: THREE.BufferGeometry[], mat: THREE.Material) => { const m = new THREE.Mesh(mergeGeometries(parts.map(plain)), mat); m.castShadow = m.receiveShadow = true; return m; };

export type World = { group: THREE.Group; board: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; frame: THREE.Group; sites: (Mini | null)[]; /** Swaps the flat trees nearest the road for solid ones. */ plant: (file: ArrayBuffer, leaves: THREE.Texture, prepare: (o: THREE.Object3D) => Promise<unknown>) => Promise<boolean>; /** Picks the trees to draw solid; without a camera, all of them, for the shadows. */ thin: (camera?: THREE.Camera) => void; /** For slow graphics chips: flat trees, and the simple crowd at any distance. */ lighten: (on: boolean) => void };

/** Scanned surfaces, colour and bumps, from tools/surfaces.mjs. */
export type Surfaces = Record<'asphalt' | 'grass' | 'gravel', { map: THREE.Texture; bumps: THREE.Texture }>;

export function buildWorld(surface: Surfaces, treeCol: THREE.Texture, treeNor: THREE.Texture, adverts: THREE.Texture, sun: THREE.Vector3, fog: THREE.Fog, small: boolean, wide: boolean): World {
  const group = new THREE.Group(), rnd = seeded(11);

  // --- ground, darkened where things stand on it
  const SPAN = 1400, CELLS = 240, ground = new THREE.PlaneGeometry(SPAN, SPAN, CELLS, CELLS); ground.rotateX(-Math.PI / 2);
  const gp = ground.attributes.position;
  for (let i = 0; i < gp.count; i++) gp.setY(i, height(gp.getX(i), gp.getZ(i)));
  ground.computeVertexNormals();
  const shade = document.createElement('canvas'); shade.width = shade.height = 2048; const sc = shade.getContext('2d')!; sc.fillStyle = '#fff'; sc.fillRect(0, 0, 2048, 2048);
  const dab = (x: number, z: number, r: number, a: number) => { const k = 2048 / AREA, g = sc.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.55, `rgba(0,0,0,${a * 0.55})`); g.addColorStop(1, 'rgba(0,0,0,0)'); sc.setTransform(r * k, 0, 0, r * k, (x / AREA + 0.5) * 2048, (z / AREA + 0.5) * 2048); sc.fillStyle = g; sc.fillRect(-1, -1, 2, 2); };
  const shadeTex = new THREE.CanvasTexture(shade); shadeTex.flipY = false; shadeTex.anisotropy = 4;
  const zoneTex: { value: THREE.Texture | null } = { value: null };
  const grass = live(new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.55 }), {
    uniforms: { uTurf: { value: surface.grass.map }, uShade: { value: shadeTex }, uZones: zoneTex },
    vertexHead: 'varying vec3 vW;', vertex: 'vW = position; vNormalMapUv = position.xz / 3.7;', fragmentHead: 'varying vec3 vW; uniform sampler2D uTurf; uniform sampler2D uShade; uniform sampler2D uZones;',
    colour: `{ vec2 p = vW.xz; float far = distance( cameraPosition, vW ); vec3 near3 = texture2D( uTurf, p / 3.7 ).rgb / vec3( .153, .117, .047 ), wide3 = texture2D( uTurf, mat2( .8, .6, -.6, .8 ) * p / 19. ).rgb / vec3( .153, .117, .047 ); float big = vn( p / 38. ) * .65 + vn( p / 13. + 9. ) * .35;
      vec4 zone = texture2D( uZones, p / ${AREA}. + .5 ); if ( max( abs( p.x ), abs( p.y ) ) > ${AREA / 2}. ) zone = vec4( 0. );
      float mow = smoothstep( -.12, .12, sin( ( p.x * .8 + p.y * .6 ) * .42 ) );
      vec3 c = mix( vec3( .038, .070, .017 ), vec3( .068, .108, .026 ), big ); c = mix( c, vec3( .125, .115, .045 ), smoothstep( .62, .86, vn( p / 27. + 40. ) ) * .55 );
      vec3 wild = mix( vec3( .042, .066, .018 ), vec3( .125, .125, .042 ), smoothstep( .35, .75, vn( p / 11. + 3. ) * .6 + vn( p / 3.1 ) * .4 ) ); wild = mix( wild, vec3( .10, .075, .045 ), smoothstep( .7, .82, vn( p / 7. + 70. ) ) * .6 );
      c = mix( wild, c * mix( .84, 1.12, mow ), smoothstep( .25, .75, zone.r ) ); c *= mix( vec3( 1. ), near3 * near3, .75 * ( 1. - smoothstep( 20., 120., far ) ) ) * mix( vec3( 1. ), wide3 * wide3, .7 );
      c = mix( c, mix( vec3( .022, .036, .010 ), vec3( .040, .062, .016 ), vn( p / 5. ) ), .92 * smoothstep( 7., 20., vW.y ) ); /* the floor of the woods on the hills */ c *= texture2D( uShade, p / ${AREA}. + .5 ).r; c = mix( c, vec3( dot( c, vec3( .3, .6, .1 ) ) ) * vec3( .72, .80, .74 ), .62 * uNight ); /* floodlit grass is greyer */ diffuseColor.rgb = c; }`,
  });
  grass.normalMap = surface.grass.bumps; grass.normalScale.set(0.9, 0.9);
  const lawn = new THREE.Mesh(ground, grass); lawn.receiveShadow = true; group.add(lawn);

  // --- the road
  const road = live(new THREE.MeshStandardMaterial({ roughness: 0.92, normalMap: surface.asphalt.bumps, normalScale: new THREE.Vector2(0.28, 0.28), envMapIntensity: 0.7 }), {
    light: NEUTRAL, uniforms: { uGrit: { value: surface.asphalt.map }, uRush: shared.rush }, vertexHead: 'attribute float ideal; varying float vI; varying vec2 vR; varying vec3 vW;', vertex: 'vI = ideal; vR = uv; vW = position; vNormalMapUv = position.xz / 3.1;',
    fragmentHead: `#define HALF ${HALF.toFixed(3)}\n#define LAP ${LENGTH.toFixed(1)}\n#define POLE ${LINE[0].toFixed(3)}\n` + 'varying float vI; varying vec2 vR; varying vec3 vW; uniform sampler2D uGrit; uniform float uRush; float wear; float coat; float within( float v, float a, float b, float w ) { return smoothstep( a - w, a + w, v ) * ( 1. - smoothstep( b - w, b + w, v ) ); }',
    colour: `{ vec3 grit = texture2D( uGrit, vW.xz / 3.1 ).ggg / .0123; grit = mix( grit, texture2D( uGrit, vec2( vR.x * HALF * 2. / 3.1, vR.y * 6. / 40. ) ).ggg / .0123, .85 * uRush ); /* at speed the stones become streaks */ vec3 broad = texture2D( uGrit, mat2( .8, .6, -.6, .8 ) * vW.xz / 13. ).ggg / .0123; float g = clamp( grit.g * .6, 0., 1.2 ), x = vR.x * 2. - 1., along = vR.y * 6.; float line = vI;
      wear = exp( -pow( ( abs( x - line ) - .12 ) * 9., 2. ) ) * .8 + exp( -pow( ( x - line ) * 2.6, 2. ) ) * .5; wear *= .75 + .5 * vn( vec2( x * 9., along / 14. ) );
      float age = vn( vec2( along / 31., x * 1.3 + 5. ) ), lane = step( .5, fract( along / 94. + .12 ) );
      vec3 c = mix( vec3( .066, .063, .060 ), vec3( .098, .094, .088 ), age ) * mix( vec3( 1. ), grit, .85 ) * mix( vec3( 1. ), broad, .55 ); c *= mix( .84, 1.04, lane ); // laid in lengths of different ages
      c *= 1. - .55 * wear; c *= 1. - .30 * smoothstep( .55, .8, vn( vW.xz / 4.3 + 17. ) * .7 + vn( vW.xz / 1.1 ) * .3 );
      { float seam = abs( x * HALF - .4 - .06 * vn( vec2( along * .7, 3. ) ) ), sw = fwidth( x * HALF ); c *= 1. - .55 * ( 1. - smoothstep( .015, .03 + sw, seam ) ) * ( .02 / ( .02 + sw * .4 ) ); }
      float side = x * HALF, ws = fwidth( side ), wl = fwidth( along ), paint = within( abs( side ), HALF - .32, HALF - .1, ws );                      // edge lines
      float lap = along > LAP * .5 ? along - LAP : along;                                              // the grid, painted on
      for ( int i = 0; i < 7; i ++ ) { float f = 3.1 - float( i ) * 9., q = i == 0 ? POLE : ( i % 2 == 0 ? -2.7 : 2.7 ); if ( i > 0 && POLE < 0. ) q = -q;
        paint = max( paint, max( within( lap, f - .16, f, wl ) * within( abs( side - q ), -1., 1.35, ws ), within( lap, f - 1.5, f, wl ) * within( abs( side - q ), 1.2, 1.35, ws ) ) ); }
      c = mix( c, vec3( .74, .72, .67 ) * ( .8 + .3 * g ), paint * .92 );
      vec2 sq = vec2( ( lap - 4.2 ) / .72, ( side + HALF ) / .72 ); float chq = within( lap, 4.2, 5.64, wl ) * step( abs( side ), HALF - .1 ), odd = mod( floor( sq.x ) + floor( sq.y ), 2. );
      c = mix( c, mix( vec3( .012 ), vec3( .78, .76, .71 ), odd ) * ( .8 + .3 * g ), chq ); wear *= 1. - chq;
      coat = max( paint, chq ); diffuseColor.rgb = c; }`,
    bumps: 'normal = normalize( mix( normal, nonPerturbedNormal, .9 * max( coat, uRush * .7 ) ) );', // paint fills the pits
    rough: 'roughnessFactor -= .03 * wear;',
  });
  const roadMesh = strip(-HALF, HALF, 0.07, road);
  roadMesh.geometry.setAttribute('ideal', new THREE.Float32BufferAttribute(Array.from({ length: (LENGTH + 1) * 2 }, (_, i) => LINE[(i >> 1) % LENGTH] / HALF), 1)); group.add(roadMesh);

  const bend = (i: number, reach: number) => { let m = 0; for (let k = -reach; k <= reach; k += 3) { const c = curve(i + k); if (Math.abs(c) > Math.abs(m)) m = c; } return m; };
  const near = Array.from({ length: LENGTH }, (_, i) => bend(i, 30));
  // Laid by hand on grass: the grain follows the ground, not the strip, and the edges are ragged.
  const patch = (mat: THREE.MeshStandardMaterial, size: number, width: number) => live(mat, { light: NEUTRAL, vertexHead: 'varying vec2 vG; varying float vE;', vertex: `vG = position.xz; vE = uv.x; vMapUv = position.xz / ${size.toFixed(1)};${mat.normalMap ? ' vNormalMapUv = vMapUv;' : ''}`, fragmentHead: 'varying vec2 vG; varying float vE;',
    colour: `{ diffuseColor.rgb = diffuseColor.ggg; float d = ( 1. - vE ) * ${width.toFixed(1)}; d -= 1.1 * vn( vG * .22 ) + .12 * vn( vG * 2.1 ) - .1; if ( d < 0. ) discard; diffuseColor.rgb *= .62 + .38 * smoothstep( 0., .4, d ); diffuseColor.rgb *= .8 + .32 * vn( vG / 3.7 ); }` });
  const gravel = live(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, map: surface.gravel.map, normalMap: surface.gravel.bumps, normalScale: new THREE.Vector2(0.3, 0.3) }), { // raked along the track, with stones kicked out over the grass and the odd set of tyre marks
    vertexHead: 'attribute vec2 lane; varying vec2 vG; varying vec3 vL;', vertex: 'vG = position.xz; vL = vec3( lane, uv.y * 7. ); vMapUv = position.xz / 2.3; vNormalMapUv = vMapUv;', fragmentHead: 'varying vec2 vG; varying vec3 vL; float bed;',
    colour: `{ float x = vL.x, fine = fwidth( vG.x ) + fwidth( vG.y ), close = 1. - smoothstep( .04, .3, fine ), stones = vn( vG * 7. ), d = min( x, vL.y - x ) - .7 * vn( vG * .13 ) - .25 * vn( vG * .9 ); if ( d + ( stones - .62 ) * 1.1 < 0. ) discard;
      vec3 a = diffuseColor.rgb, b = texture2D( map, mat2( .8, .6, -.6, .8 ) * vMapUv * .31 ).rgb; float l = dot( sqrt( a * b ), vec3( .3, .59, .11 ) ) * 1.02;
      float ph = x / .3 + 1.6 * vn( vG * .3 ) + .5 * vn( vG * 1.4 ), rake = sin( ph * 6.2832 ) * ( 1. - smoothstep( .12, .45, fwidth( ph ) ) ) * ( .3 + .7 * vn( vG * .45 + 3. ) ) * smoothstep( .2, 1.2, d );
      float u = mod( vL.z, 97. ), off = abs( x - 1.2 - u * .17 ) - .8, tyre = exp( -off * off * 26. ) * step( u, 70. ) * smoothstep( .1, .8, d );
      l *= 1. + .07 * rake * ( 1. - tyre ) - .34 * tyre; l *= .72 + .56 * vn( vG * 1.3 + 8. ) * .5 + .28 * vn( vG / 6. ); l *= 1. + close * ( .7 * smoothstep( .72, .86, vn( vG * 9. + 5. ) ) - .5 * smoothstep( .74, .88, vn( vG * 11. + 50. ) ) ); l *= .55 + .45 * smoothstep( -.1, .5, d );
      bed = .006 * rake * ( 1. - tyre ) - .02 * tyre + .03 * smoothstep( 0., .5, d ); diffuseColor.rgb = l * vec3( 1.05, .97, .82 ); }`,
    bumps: 'normal = dent( normal, - vViewPosition, bed );', light: 'reflectedLight.directDiffuse *= mix( vec3( .95, 1.04, 1.15 ), vec3( 1. ), uNight );' });
  const apron = patch(new THREE.MeshStandardMaterial({ color: new THREE.Color().setScalar(5.2), roughness: 0.92, map: surface.asphalt.map, normalMap: surface.asphalt.bumps, normalScale: new THREE.Vector2(0.28, 0.28) }), 3.1, 2.7) /* the scan is far darker than the road, which evens it out itself */;
  // Kerbs go where cars use them: inside each corner, and outside where the racing line runs wide.
  const used = [-1, 1].map((side) => LINE.map((o) => (o * side > HALF - 1.6 ? 1 : 0))), beside = (side: number, i: number, reach: number) => { for (let k = -reach; k <= reach; k++) if (used[side < 0 ? 0 : 1][(i + k + LENGTH) % LENGTH]) return true; return false; };
  const kerbed = (side: number, i: number) => beside(side, i, 7) && Math.abs(near[i % LENGTH]) > 0.0075, apronAt = (side: number, i: number) => beside(side, i, 20) && Math.abs(near[i % LENGTH]) > 0.004;
  // Every sector has its own kerb colour.
  const straight = (i: number) => i < 150 || i > LENGTH - 95;
  // A sloped slab with ridges across it, painted in two-metre blocks, worn where cars run over it. Low and narrow at its ends.
  const ridged = live(new THREE.MeshStandardMaterial({ roughness: 0.8 }), { light: NEUTRAL, vertexHead: 'attribute vec3 tone; attribute float worn; varying vec3 vTone; varying float vWorn; varying vec2 vK;', vertex: 'vTone = tone; vWorn = worn; vK = uv;', fragmentHead: 'varying vec3 vTone; varying float vWorn; varying vec2 vK; float ridge;',
    colour: `{ float a = vK.y, w = fwidth( a ), r = fract( a / .5 ), seen = 1. - smoothstep( .08, .3, w ); ridge = smoothstep( 0., .2, r ) * ( 1. - smoothstep( .7, 1., r ) ) * seen * smoothstep( .15, .4, vK.x );
      vec3 c = mix( vec3( .47, .455, .42 ), vTone * .62, smoothstep( -w, w, 1. - abs( fract( a / 4. ) - .25 ) * 4. ) );
      c *= .66 + .5 * vn( vec2( a * .9, vK.x * 3. ) ) * ( .6 + .4 * vn( vec2( a * 5., vK.x * 9. ) ) ) + .1; float grime = smoothstep( .55, .8, vn( vec2( a * 1.3, vK.x * 5. ) + 30. ) ); c = mix( c, vec3( .11, .10, .085 ), .35 * grime + .4 * smoothstep( 1., 1.3, vK.x ) );
      float rubber = vWorn * ( 1. - smoothstep( .35, .95, vK.x ) ) * ( .5 + .7 * vn( vec2( a * .3, vK.x * 13. ) ) ); c = mix( c, vec3( .028 ), clamp( rubber, 0., .82 ) ); diffuseColor.rgb = c * ( 1. - .3 * seen * ( 1. - smoothstep( 0., .14, min( r, 1. - r ) ) ) ); }`,
    bumps: 'normal = dent( normal, - vViewPosition, .028 * ridge );' });
  const kerb = (side: number, on: (i: number) => boolean, tone: number[]) => {
    const across = [-0.05, 0.25, 0.95, 1.3], rise = [0.003, 0.022, 0.085, -0.05], pos: number[] = [], uv: number[] = [], tones: number[] = [], worn: number[] = [], idx: number[] = [], colour = new THREE.Color();
    for (let i = 0; i <= LENGTH; i++) {
      let deep = 0; while (deep < 6 && on((i - deep - 1 + LENGTH) % LENGTH) && on((i + deep) % LENGTH)) deep++;
      const p = at(i), t = THREE.MathUtils.smoothstep(deep / 6, 0, 1), rub = THREE.MathUtils.smoothstep(LINE[i % LENGTH] * side, HALF - 2.4, HALF - 1.1); colour.set(SECTOR_COLOURS[tone[i % LENGTH] ?? tone[(i + LENGTH - 1) % LENGTH] ?? 0]);
      across.forEach((o, k) => { const w = side * (HALF + o * (0.35 + 0.65 * t)), x = p.x - p.dz * w, z = p.z + p.dx * w; pos.push(x, height(x, z) + 0.075 + rise[k] * (rise[k] < 0 ? 1 : t), z); uv.push(o, i); tones.push(colour.r, colour.g, colour.b); worn.push(rub); });
      if (i < LENGTH && on(i)) for (let k = 0; k < 3; k++) { const a = i * 4 + k; idx.push(...(side > 0 ? [a, a + 1, a + 4, a + 1, a + 5, a + 4] : [a, a + 4, a + 1, a + 1, a + 4, a + 5])); }
    }
    const g = new THREE.BufferGeometry(); for (const [name, list, n] of [['position', pos, 3], ['uv', uv, 2], ['tone', tones, 3], ['worn', worn, 1]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list, n)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, ridged); m.receiveShadow = true; m.frustumCulled = false; return m;
  };
  for (const side of [-1, 1]) {
    // One colour for each unbroken kerb: that of the corner nearest its middle.
    const tone: number[] = []; for (let i = 0; i < LENGTH; i++) { if (!kerbed(side, i)) continue; let e = i; while (e < LENGTH && kerbed(side, e)) e++; const mid = (i + e) / 2; for (let j = i; j < e; j++) tone[j] = sectorAt(STOP_AT.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a))); i = e; }
    group.add(kerb(side, (i) => kerbed(side, i), tone));
    group.add(strip(side * (HALF - 0.1), (i) => { let n = 0; for (let k = -7; k <= 7; k++) n += +apronAt(side, (i + k + LENGTH) % LENGTH); return side * (HALF - 0.05 + 2.65 * THREE.MathUtils.smoothstep(n / 15, 0.45, 1)); }, 0.045, apron, (i) => apronAt(side, i)));
  }
  // --- run-off, as on an old-school circuit: a strip of grass, gravel where cars would leave the road, then the barrier
  const edge = [-1, 1].map((side) => { let o = Float64Array.from(near, (n) => THREE.MathUtils.clamp((-side * n - 0.007) / 0.01, 0, 1)); for (let k = 0; k < 160; k++) o = o.map((v, i) => (o[(i + LENGTH - 1) % LENGTH] + 2 * v + o[(i + 1) % LENGTH]) / 4); return o; });
  const loose = (side: number, i: number) => edge[side < 0 ? 0 : 1][(i + LENGTH) % LENGTH];
  // How far the barrier stands from the middle of the road, all the way round: close on the main straight, nearer the road in front of a miniature, further out where there is gravel.
  const barrier = [-1, 1].map((side) => { let o = Array.from({ length: LENGTH }, (_, i) => { if (straight(i)) return side < 0 ? HALF + 4 : pitWall(i); const p = at(i), w = side * (HALF + 7.5), x = p.x - p.dz * w, z = p.z + p.dx * w; return HALF + 7.5 + loose(side, i) * 13 - (SITES.some((q) => Math.hypot(q.x - x, q.z - z) < 24) ? 1.7 : 0); }); for (let k = 0; k < 40; k++) o = o.map((v, i) => (o[(i + LENGTH - 1) % LENGTH] + 2 * v + o[(i + 1) % LENGTH]) / 4); return o; });
  const wallAt = (side: number, i: number) => barrier[side < 0 ? 0 : 1][((i % LENGTH) + LENGTH) % LENGTH], bed = (side: number, i: number) => !straight((i + LENGTH) % LENGTH) && loose(side, i) > 0.12;
  for (const side of [-1, 1]) {
    const reach = (i: number) => THREE.MathUtils.lerp(HALF + 3.45, wallAt(side, i) - 1.8, THREE.MathUtils.smoothstep(loose(side, i), 0.12, 0.42)), m = strip(side * (HALF + 3.4), (i) => side * reach(i), 0.035, gravel, (i) => bed(side, i), 0, 7);
    m.geometry.setAttribute('lane', new THREE.Float32BufferAttribute(Array.from({ length: LENGTH + 1 }, (_, i) => { const w = reach(i % LENGTH) - HALF - 3.4; return [0, w, w, w]; }).flat(), 2)); group.add(m); // metres in from the road's side, and how wide it is there
  }
  // --- main straight: pit wall, start line, gantry, grandstand
  const steel = std(0x2a2d33, 0.4, { metalness: 0.6 }), concrete = std(0xb9b5ab, 0.85), bright = std(0xe8401c, 0.45);
  const line = at(0), y0 = height(line.x, line.z), start = new THREE.Group(); start.position.set(line.x, y0, line.z); group.add(start);
  const gantry = new THREE.Group(); gantry.position.x = 17; start.add(gantry); // well past the car, clear of a camera landing on the grid
  gantry.add(solid([box(0.5, 11, 0.5, 9, -3, -9.4), box(0.5, 11, 0.5, 10.6, -3, -9.4), box(2.4, 1.6, 17, 9.8, 7.4, -1.6), rod([9.8, 13, -9.4], [9.8, 9, 4], 0.09), box(0.5, 5, 0.5, 9.8, 8, -9.4)], steel));
  const lamps = solid([-3.2, -1.6, 0, 1.6, 3.2].flatMap((z) => [0, 1].map((k) => { const g = new THREE.CylinderGeometry(0.3, 0.3, 0.12, 20); g.rotateZ(Math.PI / 2); g.translate(8.55, 7.8 + k * 0.75, z); return g; })), live(new THREE.MeshStandardMaterial({ color: 0x300500, emissive: 0xff2200, emissiveIntensity: 2.4 }))); gantry.add(lamps);
  const crowds: THREE.LOD[] = [];
  const stand = (length: number) => {
    const g: THREE.BufferGeometry[] = [], rows = 11;
    for (let r = 0; r < rows; r++) g.push(box(length, 0.6 + r * 0.62, 1.05, 0, 0, -r * 1.05, 0, 0.04));
    const o = new THREE.Group(); o.add(solid(g, concrete), solid([box(length + 1, 0.35, 14, 0, 11.4, -6), box(length + 1, 9.2, 0.4, 0, 0, -12.2)], live(new THREE.MeshStandardMaterial({ color: 0xf1ede3, roughness: 0.6 }), { colour: 'diffuseColor.rgb *= 1. - .82 * uNight;' })), solid([...Array.from({ length: Math.ceil(length / 9) + 1 }, (_, k) => rod([-length / 2 + k * (length / Math.ceil(length / 9)), 0, -11.8], [-length / 2 + k * (length / Math.ceil(length / 9)), 11.4, -11.8], 0.18)), box(length + 1, 1, 0.3, 0, 10.6, 1)], bright));
    // folding seats, stairs between the blocks, and the frame and cladding you see from behind
    const chairs: THREE.BufferGeometry[] = [], frame: THREE.BufferGeometry[] = [], bays = Math.ceil(length / 6.5);
    for (let r = 0; r < rows; r++) chairs.push(box(length - 0.4, 0.42, 0.07, 0, 0.92 + r * 0.62, -r * 1.05 - 0.34), box(length - 0.4, 0.07, 0.36, 0, 0.9 + r * 0.62, -r * 1.05 - 0.16));
    for (let k = 0; k <= bays; k++) { const x = -length / 2 + (k * length) / bays; frame.push(box(0.26, 9.4, 0.3, x, 0, -12.5)); if (k < bays) { const w = length / bays; frame.push(rod([x, 0.3, -12.6], [x + w, 4.5, -12.6], 0.07), rod([x + w, 0.3, -12.6], [x, 4.5, -12.6], 0.07)); } } for (const y of [0.1, 4.5, 9]) frame.push(box(length + 1, 0.26, 0.24, 0, y, -12.5));
    o.add(solid(chairs, std(0x22365f, 0.55)), solid(frame, steel));
    const part = (g: THREE.BufferGeometry, k: number) => { const n = plain(g); n.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count).fill(k), 1)); return n; };
    const torso = new THREE.CylinderGeometry(0.19, 0.14, 0.44, 7, 1, false); torso.scale(1, 1, 0.66); torso.translate(0, 0.52, 0); const block = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z), legs = block(0.27, 0.34, 0.2, 0, 0.17, 0.02), head = new THREE.SphereGeometry(0.115, 7, 5); head.scale(0.92, 1.1, 1); head.translate(0, 0.87, 0.01);
    const hair = new THREE.SphereGeometry(0.128, 7, 3, 0, Math.PI * 2, 0, Math.PI * 0.52); hair.translate(0, 0.885, -0.018); const arm = (x: number) => block(0.085, 0.4, 0.1, x, 0.51, 0); // plain boxes: thousands of these are drawn
    const seats = Math.floor(length / 0.62), crowd = new THREE.InstancedMesh(mergeGeometries([part(legs, 0), part(torso, 1), part(arm(-0.22), 2), part(arm(0.22), 2), part(head, 3), part(hair, 4)]), live(new THREE.MeshStandardMaterial({ roughness: 0.85 }), {
      vertexHead: 'attribute float part; varying float vPart; varying float vWho; varying float vUp;',
      vertex: `vPart = part; vUp = position.y; float who = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 3.1; vWho = fract( who * 7.7 ); float wave = smoothstep( .9, 1., sin( instanceMatrix[3].x * .16 - uTime * 1.5 ) ), lift = max( max( wave, uCheer * step( .25, vWho ) ), step( .93, vWho ) );
        if ( part > 1.5 && part < 2.5 ) { float s = sign( transformed.x ), a = s * lift * ( 2.55 + .3 * sin( uTime * 9. + who ) ); vec2 j = vec2( s * .2, .69 ), q = transformed.xy - j; transformed.xy = j + vec2( cos( a ) * q.x - sin( a ) * q.y, sin( a ) * q.x + cos( a ) * q.y ); }
        transformed.y += abs( sin( uTime * 5.5 + who ) ) * ( .02 + .3 * uCheer * vWho ) + .22 * wave;`,
      fragmentHead: 'varying float vPart; varying float vWho; varying float vUp;',
      colour: `vec3 shirt = diffuseColor.rgb; if ( vPart > 3.5 ) diffuseColor.rgb = fract( vWho * 41. ) < .34 ? mix( shirt, vec3( .03, .05, .13 ), step( .5, fract( vWho * 97. ) ) ) : mix( vec3( .035, .022, .016 ), vec3( .3, .17, .07 ), pow( fract( vWho * 13.3 ), 3. ) ); /* a third wear caps */ else if ( vPart > 2.5 ) diffuseColor.rgb = mix( vec3( .2, .095, .05 ), vec3( .68, .4, .27 ), sqrt( fract( vWho * 5.3 ) ) ); else if ( vPart < .5 ) diffuseColor.rgb = mix( vec3( .02, .025, .04 ), vec3( .09, .11, .17 ), fract( vWho * 29. ) );
        else { float cut = fract( vWho * 61. ); if ( vPart > 1.5 && cut < .55 && vUp < .52 ) diffuseColor.rgb = mix( vec3( .2, .095, .05 ), vec3( .68, .4, .27 ), sqrt( fract( vWho * 5.3 ) ) ); /* short sleeves */ else if ( cut > .8 ) diffuseColor.rgb *= mix( .45, 1., step( .5, fract( vUp * 9. ) ) ); else if ( cut > .66 ) diffuseColor.rgb = mix( shirt, vec3( .75, .72, .66 ), step( abs( vUp - .56 ), .045 ) ); }
        diffuseColor.rgb *= mix( .28, 1., smoothstep( .05, .72, vUp ) ); // the row in front keeps the light off`,
    }), seats * rows);
    const m = new THREE.Matrix4(), c = new THREE.Color(), q = new THREE.Quaternion(), e = new THREE.Euler(), at3 = new THREE.Vector3(), size = new THREE.Vector3(), tones = [0xcfcabf, 0xcfcabf, 0x24428f, 0x24428f, 0xa98a4c, 0x1b1d22, 0x1b1d22, 0x2b3448, 0x5b6f8c, 0x8d2f22, 0x6e7468, 0x3f4a3a, 0xa8a196]; let n = 0;
    for (let r = 0; r < rows; r++) for (let k = 0; k < seats; k++) { if (rnd() < 0.16) continue; const tall = 0.98 + rnd() * 0.24, sits = rnd() < 0.45 ? 0.2 : 0; m.compose(at3.set(-length / 2 + 0.4 + k * 0.62 + rnd() * 0.16, 0.6 + r * 0.62 - sits, -r * 1.05 + 0.12 - rnd() * 0.12), q.setFromEuler(e.set(0, (rnd() - 0.5) * 1.1, (rnd() - 0.5) * 0.09)), size.set(0.98 + rnd() * 0.3, tall, 1.05 + rnd() * 0.25)); crowd.setMatrixAt(n, m); crowd.setColorAt(n++, c.set(tones[(rnd() * tones.length) | 0])); }
    crowd.count = n; crowd.receiveShadow = true;
    // From far off nobody can tell a person from a few boxes, and the boxes are a third of the work.
    const far = new THREE.InstancedMesh(mergeGeometries([part(legs, 0), part(block(0.34, 0.44, 0.22, 0, 0.52, 0), 1), part(arm(-0.22), 2), part(arm(0.22), 2), part(block(0.2, 0.2, 0.2, 0, 0.85, 0.01), 3), part(block(0.22, 0.09, 0.22, 0, 0.97, -0.01), 4)]), crowd.material, n);
    far.instanceMatrix = crowd.instanceMatrix; far.instanceColor = crowd.instanceColor; far.receiveShadow = true; const people = new THREE.LOD(); people.addLevel(crowd, 0); people.addLevel(far, 110); crowds.push(people); o.add(people); return o;
  };
  for (const x of [-46, 14, 74]) { const s = stand(52), px = line.x + x, pz = line.z - 17; s.position.set(px, height(px, pz) - 0.4, pz); group.add(s); }
  // flags on the grandstand roofs
  const cloth = new THREE.PlaneGeometry(2.6, 1.7, 14, 6); cloth.translate(1.3, 0, 0);
  const wave = 'float w = position.x / 2.6; transformed.z += sin( position.x * 2.4 - uTime * 6. + instanceMatrix[3].x ) * .28 * w; transformed.y -= .25 * w * w;';
  const flags = new THREE.InstancedMesh(cloth, live(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 }), { vertex: wave }), 26), poles: THREE.BufferGeometry[] = [], fm = new THREE.Matrix4();
  for (let k = 0; k < 26; k++) { const x = line.x - 68 + k * 6.6, z = line.z - 22, y = height(line.x - 46 + Math.round((x - line.x + 46) / 60) * 60, line.z - 17) + 11.2; poles.push(rod([x, y, z], [x, y + 4.4, z], 0.05)); flags.setMatrixAt(k, fm.makeRotationY(-0.35).setPosition(x, y + 3.4, z)); flags.setColorAt(k, new THREE.Color([0xe8401c, 0xf4efe2, 0xf5b82e][k % 3])); }
  flags.castShadow = true; group.add(flags, solid(poles, steel));

  // the main straight is lit from the stand's roof
  for (let i = -60; i <= 90; i += 30) { const p = at(i); floods.push(new THREE.Vector3(p.x + p.dz * 13, height(p.x, p.z) + 15, p.z - p.dx * 13)); }

  // --- checkpoints
  const sites = minis();
  SITES.forEach((s, i) => {
    const m = sites[i]?.group; if (!m) return;
    const eye = shoot({ s: STOP_AT[i], stop: i + 1, k: 1, out: false }, wide).eye; m.rotation.y = Math.atan2(eye.x - s.x, eye.z - s.z) + (s.view.dot(s.ahead) > 0 ? 0.12 : -0.12); m.scale.setScalar(0.84); // level with the highest ground under it, so the paving never sinks into the slope
    let top = s.y; for (let a = -1; a <= 1; a += 0.5) for (let b = -1; b <= 1; b += 0.5) { const v = new THREE.Vector3(a * 12, 0, b * 10.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), m.rotation.y); top = Math.max(top, height(s.x + v.x, s.z + v.z)); }
    m.position.set(s.x, top + 0.05, s.z); group.add(m); dab(s.x, s.z, 23, 0.55);
  });
  // --- Pallow's billboard. Its size depends on the screen, so main.ts sets the scale.
  const frame = new THREE.Group(), b = SITES[1]; frame.position.set(b.x, b.y, b.z); frame.lookAt(b.x - b.view.x, b.y, b.z - b.view.z); group.add(frame);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false })); frame.add(board); dab(b.x, b.z, 16, 0.5);

  // --- trees, kept off the road, the miniatures and the ground that text sits on
  const kept = new Set<number>(), cell = (x: number, z: number) => Math.floor(x / 4 + 500) * 1000 + Math.floor(z / 4 + 500), keep = (x: number, z: number, r: number) => { for (let a = -r; a <= r; a += 4) for (let b = -r; b <= r; b += 4) if (a * a + b * b <= r * r) kept.add(cell(x + a, z + b)); };
  const way = PLACES.map((s, i) => ({ s, from: i * 2760, to: i * 2760 + 690 })), dir = new THREE.Vector3();
  for (let y = 0; y < way[way.length - 1].from; y += 30) { const p = place(way, y), v = shoot(p, wide), reach = v.eye.distanceTo(v.look) * (p.stop === PALLOW ? 1 : 0.9); dir.subVectors(v.look, v.eye).normalize(); for (let d = 0; d < reach; d += 8) keep(v.eye.x + dir.x * d, v.eye.z + dir.z * d, 8 + d * 0.12); }
  for (let i = 0; i < LENGTH; i += 4) { const p = at(i); keep(p.x, p.z, 20); for (const side of [-1, 1]) { const w = side * wallAt(side, i); keep(p.x - p.dz * w, p.z + p.dx * w, 5); } }
  SITES.forEach((q) => keep(q.x, q.z, 26)); for (let x = -120; x <= 130; x += 8) for (let z = -44; z <= 24; z += 8) kept.add(cell(line.x + x, line.z + z)), keep(line.x + x, line.z + z, 8);
  const spots: Spot[] = [], step = small ? 8.2 : 6.2, wood = (x: number, z: number) => Math.sin(x / 41) + Math.sin(z / 37 + 2) + Math.sin((x - z) / 67) + 0.5 * Math.sin((x + 2 * z) / 23);
  const lap = Array.from({ length: Math.floor(LENGTH / 8) }, (_, i) => at(i * 8)), off = (s: { x: number; z: number }) => lap.reduce((d, p) => Math.min(d, Math.hypot(p.x - s.x, p.z - s.z)), 1e9);
  for (let gx = -600; gx < 600; gx += step) for (let gz = -520; gz < 520; gz += step) {
    const x = gx + rnd() * step, z = gz + rnd() * step, chance = rnd(), out = Math.hypot(x * 0.86, z * 1.25), w = wood(x, z);
    if (kept.has(cell(x, z)) || (out < 290 ? w < (off({ x, z }) < 42 ? -0.5 : 0.35) + chance * 1.2 : chance > 0.95 || w < -1.75)) continue;
    const r = 0.8 + rnd() * 0.55, belt = Math.sin(x / 71 + z / 53) + Math.sin((x - 2 * z) / 97) * 0.7; spots.push({ x, y: height(x, z) - 0.15, z, r, kind: belt > 0.55 ? 3 : belt < -0.95 ? 2 : rnd() < 0.34 ? 1 : 0 });
    if (out < 330) dab(x, z, 4.2 * r, 0.5);
  }
  // --- trackside furniture
  const lens: THREE.Vector3[] = []; for (let y = 0; y < way[way.length - 1].from; y += 24) lens.push(shoot(place(way, y), wide).eye);
  const clear = (x: number, z: number, tall: number) => { const top = height(x, z) + tall + 1.2; return !lens.some((e) => e.y < top && Math.hypot(e.x - x, e.z - z) < 7) && !SITES.some((q) => Math.hypot(q.x - x, q.z - z) < 21); };
  group.add(furniture({ clear, straight, loose, wallAt, adverts }));
  zoneTex.value = zones([...SITES.map((q) => ({ x: q.x, z: q.z, r: 19 })), ...Array.from({ length: 34 }, (_, k) => ({ x: line.x - 76 + k * 5.4, z: line.z - 21, r: 9 }))], bed, wallAt);
  shadeTex.needsUpdate = true;
  const closest = small ? [] : spots.map((s) => ({ s, d: off(s) })).filter((q) => q.d < 70).sort((a, b) => a.d - b.d).slice(0, 220).map((q) => q.s), close = new Set(closest), cards = forest([...spots.filter((s) => !close.has(s)), ...closest], spots.length - closest.length, treeCol, treeNor, sun, fog); let trunks: ReturnType<typeof grove> | null = null, light = false; group.add(cards.mesh);
  const swap = () => { const on = !!trunks && !light; if (trunks) trunks.group.visible = on; cards.solid.value = on ? 1 : 0; };
  return { group, board, frame, sites, thin: (camera) => { if (trunks && !light) trunks.thin(camera); },
    plant: async (file, leaves, prepare) => { const o = grove(closest, file, leaves); await prepare(o.group); trunks = o; group.add(o.group); swap(); return !light; },
    lighten: (on) => { light = on; swap(); for (const c of crowds) c.levels[1].distance = on ? 0 : 110; } };
}
