import * as THREE from 'three';

/** Values every material shares: the clock, and how windy it is. */
export const shared = { time: { value: 0 }, cheer: { value: 0 }, noise: { value: null as THREE.Texture | null } };
{ // random values the shaders blend between: one lookup instead of four sums, and it is used many times per pixel
  let a = 7; const d = Uint8Array.from({ length: 256 * 256 }, () => { a = (Math.imul(a, 1664525) + 1013904223) | 0; return a >>> 24; }), t = new THREE.DataTexture(d, 256, 256, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; shared.noise.value = t;
}

// Clouds drift over the sun. Patched into three's own lighting so that every material gets the same shadow.
const lighting = THREE.ShaderChunk.lights_fragment_begin.replace(
  'getDirectionalLightInfo( directionalLight, directLight );',
  `getDirectionalLightInfo( directionalLight, directLight );
  #ifdef CLOUDS
  { vec3 wp = cameraPosition + ( - vViewPosition ) * mat3( viewMatrix ); directLight.color *= cloud( wp.xz ); }
  #endif`,
);
// Two shadow maps for one sun: light 0 holds the world's, drawn once; light 1 gives no light and holds the car's, drawn every frame.
const CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );', spot = lighting.indexOf(CALL, lighting.indexOf('directionalShadowMap[ i ]'));
if (spot < 0 || lighting === THREE.ShaderChunk.lights_fragment_begin) throw new Error('three changed its lighting code: update look.ts');
THREE.ShaderChunk.lights_fragment_begin = `${lighting.slice(0, spot)}
#if UNROLLED_LOOP_INDEX == 0
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
  if ( receiveShadow ) directLight.color *= getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowIntensity, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] );
  #endif
  ${CALL}
#endif
${lighting.slice(spot + CALL.length)}`;
export const CLOUD = `#define CLOUDS
uniform float uTime; uniform sampler2D uNoise;
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); return texture2D( uNoise, ( i + f * f * ( 3. - 2. * f ) + .5 ) / 256. ).r; }
float cloud( vec2 p ) { p = p / 95. + uTime * vec2( .045, .02 ); float n = vn( p ) * .62 + vn( p * 2.3 + 7. ) * .27 + vn( p * 5.1 ) * .11; return 1. - .62 * smoothstep( .52, .74, n ); }
`;

type Extra = { vertexHead?: string; vertex?: string; fragmentHead?: string; colour?: string; rough?: string; bumps?: string; light?: string; uniforms?: Record<string, THREE.IUniform> };

/** Adds the clouds, and any extra lines, to one of three's materials. */
export function live<T extends THREE.MeshStandardMaterial>(mat: T, x: Extra = {}): T {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: shared.time, uCheer: shared.cheer, uNoise: shared.noise }, x.uniforms);
    s.fragmentShader = CLOUD + (x.fragmentHead ?? '') + '\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${x.colour ?? ''}`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${x.rough ?? ''}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${x.bumps ?? ''}`).replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${x.light ?? ''}`);
    s.vertexShader = `uniform float uTime; uniform float uCheer;\n${x.vertexHead ?? ''}\n` + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${x.vertex ?? ''}`);
  };
  mat.customProgramCacheKey = () => JSON.stringify([x.vertexHead, x.vertex, x.fragmentHead, x.colour, x.rough, x.bumps, x.light]);
  return mat;
}

const ACROSS = 40, PX = 160, COLS = 4; // each site's height picture: metres across, pixels across, and how many sit side by side
const shade = { map: { value: null as THREE.Texture | null }, at: { value: Array.from({ length: 8 }, () => new THREE.Vector3(1e6, 0, 1e6)) } };
/** Like live(), for things that stand on a site: dims the sky's light in corners, under roofs and where walls meet the ground. */
export const grounded = <T extends THREE.MeshStandardMaterial>(mat: T, x: Extra = {}) => live(mat, { ...x, uniforms: { ...x.uniforms, uShade: shade.map, uShadeAt: shade.at },
  vertexHead: `uniform vec3 uShadeAt[8]; varying vec3 vSw; varying vec3 vSn; flat varying vec4 vSite; ${x.vertexHead ?? ''}`,
  vertex: `${x.vertex ?? ''} vSw = ( modelMatrix * vec4( transformed, 1. ) ).xyz; vSn = mat3( modelMatrix ) * normal; { vec3 o = modelMatrix[ 3 ].xyz; float best = 1e9; for ( int i = 0; i < 8; i ++ ) { float d = distance( o.xz, uShadeAt[ i ].xz ); if ( d < best ) { best = d; vSite = vec4( uShadeAt[ i ], float( i ) ); } } }`,
  fragmentHead: `varying vec3 vSw; varying vec3 vSn; flat varying vec4 vSite; uniform sampler2D uShade; ${x.fragmentHead ?? ''}
    float open() { vec3 n = normalize( vSn ), q = vSw + n * .4 - vSite.xyz; q.y += 5.; float shut = 0.; bool wall = abs( n.y ) < .7; vec2 cell = vec2( mod( vSite.w, ${COLS}. ), floor( vSite.w / ${COLS}. ) );
      for ( int i = 0; i < 14; i ++ ) { float a = float( i ) * 2.39996, r = .35 + 4.2 * pow( ( float( i ) + .5 ) / 14., 1.5 ); vec2 d = vec2( cos( a ), sin( a ) ); if ( wall && dot( d, n.xz ) < 0. ) d = - d;
        vec2 uv = clamp( ( q.xz + d * r ) / ${ACROSS}. + .5, .004, .996 ); float rise = max( texture2D( uShade, ( cell + uv ) / vec2( ${COLS}., 2. ) ).r - q.y, 0. ); shut += rise / sqrt( rise * rise + r * r ); }
      return 1. - .92 * shut / 14.; }`,
  light: 'float sky = open(); reflectedLight.indirectDiffuse *= sky; reflectedLight.indirectSpecular *= sky; reflectedLight.directDiffuse *= .7 + .3 * sky;' });

/** Photographs each site's heights from above, once, for grounded(). */
export function photographSites(renderer: THREE.WebGLRenderer, groups: THREE.Object3D[]) {
  const target = new THREE.WebGLRenderTarget(PX * COLS, PX * 2, { type: THREE.HalfFloatType }), cam = new THREE.OrthographicCamera(ACROSS / 2, -ACROSS / 2, ACROSS / 2, -ACROSS / 2, 1, 80), scene = new THREE.Scene(), y0 = { value: 0 };
  cam.up.set(0, 0, 1); // the picture's up is +z and, with left and right swapped above, its right is +x
  scene.overrideMaterial = new THREE.ShaderMaterial({ uniforms: { y0 }, side: THREE.DoubleSide, vertexShader: 'varying float y; void main() { vec4 p = modelMatrix * vec4( position, 1. ); y = p.y; gl_Position = projectionMatrix * viewMatrix * p; }', fragmentShader: 'uniform float y0; varying float y; void main() { gl_FragColor = vec4( y - y0 + 5., 0., 0., 1. ); }' });
  const shadows = renderer.shadowMap.enabled, clear = renderer.autoClear; renderer.shadowMap.enabled = false; renderer.autoClear = false; renderer.setRenderTarget(target); renderer.setClearColor(0, 0); renderer.clear();
  groups.forEach((g, i) => {
    const home = g.parent!, o = g.position; shade.at.value[i].copy(o); y0.value = o.y; scene.add(g); target.viewport.set((i % COLS) * PX, Math.floor(i / COLS) * PX, PX, PX); renderer.setRenderTarget(target);
    cam.position.set(o.x, o.y + 50, o.z); cam.lookAt(o.x, o.y, o.z); renderer.render(scene, cam); home.add(g);
  });
  renderer.setRenderTarget(null); renderer.shadowMap.enabled = shadows; renderer.autoClear = clear; shade.map.value = target.texture;
}

export const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** Repeating noise as a pair of textures: brightness, and the bumps that go with it. */
export function grain(size: number, octaves: [number, number][], seed: number, bump: number) {
  const rnd = seeded(seed), h = new Float32Array(size * size);
  for (const [cells, amount] of octaves) {
    const g = Float32Array.from({ length: cells * cells }, rnd);
    const lo = new Uint16Array(size), hi = new Uint16Array(size), mix = new Float32Array(size); for (let x = 0; x < size; x++) { const u = (x / size) * cells, f = u % 1; lo[x] = u; hi[x] = (lo[x] + 1) % cells; mix[x] = f * f * (3 - 2 * f); } // the same for rows and columns
    for (let y = 0; y < size; y++) { const a = lo[y] * cells, b = hi[y] * cells, k = mix[y], row = y * size; for (let x = 0; x < size; x++) { const i = lo[x], j = hi[x], f = mix[x], top = g[a + i] + (g[a + j] - g[a + i]) * f; h[row + x] += amount * (top + (g[b + i] + (g[b + j] - g[b + i]) * f - top) * k); } }
  }
  const c = new Uint8Array(size * size * 4), n = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const p = y * size + x, dx = (h[y * size + ((x + 1) % size)] - h[p]) * bump, dy = (h[((y + 1) % size) * size + x] - h[p]) * bump, l = Math.sqrt(dx * dx + dy * dy + 1), q = p * 4;
    c[q] = c[q + 1] = c[q + 2] = h[p] * 255; n[q] = 127.5 - (dx / l) * 127; n[q + 1] = 127.5 - (dy / l) * 127; n[q + 2] = 127.5 + 127 / l; c[q + 3] = n[q + 3] = 255;
  }
  return [c, n].map((d) => {
    const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t;
  });
}

/** What shiny things reflect: a late-afternoon sky with a bright band and a few soft lights. */
export function sky(renderer: THREE.WebGLRenderer, sun: THREE.Vector3) {
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: { sun: { value: sun } },
    vertexShader: 'varying vec3 p; void main() { p = normalize( position ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }',
    fragmentShader: `varying vec3 p; uniform vec3 sun; void main() { vec3 d = normalize( p ); float y = d.y;
      vec3 c = mix( vec3( 1.35, .86, .50 ), vec3( .24, .44, .92 ), smoothstep( .0, .5, y ) );
      c = mix( c, vec3( .05, .075, .035 ), smoothstep( .02, -.06, y ) );
      float a = max( dot( d, sun ), 0. ); c += vec3( 1., .72, .4 ) * ( pow( a, 12. ) * 1.2 + pow( a, 400. ) * 30. );
      c += vec3( 1.6 ) * smoothstep( .1, .0, abs( y - .62 ) ) * smoothstep( .2, .9, sin( atan( d.z, d.x ) * 3. ) );
      gl_FragColor = vec4( c, 1. ); }`,
  })));
  const pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(scene, 0, 0.1, 100).texture; pm.dispose();
  return t;
}

/** The sky you see: hazy at the edge of the world, deeper blue above, with slow streaks of cloud. */
export function dome(haze: THREE.Color, sun: THREE.Vector3) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1300, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { haze: { value: haze }, sun: { value: sun }, uTime: shared.time, uNoise: shared.noise },
    vertexShader: 'varying vec3 p; void main() { p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }',
    fragmentShader: CLOUD + `varying vec3 p; uniform vec3 haze, sun; void main() { vec3 d = normalize( p ); float y = max( d.y, 0. );
      float a = max( dot( d, sun ), 0. ); vec3 c = mix( haze, vec3( .10, .25, .52 ), smoothstep( -.01, .26, y ) ); c += vec3( 1., .55, .2 ) * ( pow( a, 6. ) * .35 + pow( a, 60. ) * .5 ) + vec3( 1., .8, .5 ) * smoothstep( .9994, .9998, a ) * 6.; vec2 q = d.xz / ( y + .16 ) * 1.4 + uTime * .006; float n = vn( q * vec2( 1., 2.4 ) ) * .55 + vn( q * 2.7 ) * .3 + vn( q * 6. ) * .15;
      c = mix( c, vec3( 1.05, .86, .68 ), smoothstep( .5, .85, n ) * smoothstep( .03, .2, y ) * .7 ); gl_FragColor = vec4( c, 1. );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  })); m.renderOrder = -1; m.frustumCulled = false; return m;
}

/** The sun, as two lights: see the note on shadow maps above. */
export function sunlight(dir: THREE.Vector3, small: boolean) {
  const sun = new THREE.DirectionalLight(0xffd2a0, 7), spot = new THREE.DirectionalLight(0xffffff, 0);
  // Fit the big map tightly round the circuit, as the sun sees it.
  const view = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)).invert(), v = new THREE.Vector3(), box = new THREE.Box3();
  for (const x of [-315, 335]) for (const z of [-205, 195]) for (const y of [-4, 14]) box.expandByPoint(v.set(x, y, z).applyMatrix4(view));
  sun.position.copy(dir).multiplyScalar(400); sun.castShadow = spot.castShadow = true;
  const wide = small ? 2560 : 4096, tall = (wide * (box.max.y - box.min.y)) / (box.max.x - box.min.x);
  Object.assign(sun.shadow.camera, { left: box.min.x, right: box.max.x, bottom: box.min.y, top: box.max.y, near: 1, far: 900 }); sun.shadow.mapSize.set(wide, Math.round(tall)); sun.shadow.autoUpdate = false; sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.14; sun.shadow.radius = 1.4;
  Object.assign(spot.shadow.camera, { left: -4, right: 4, bottom: -4, top: 4, near: 1, far: 60 }); spot.shadow.mapSize.setScalar(1024); spot.shadow.bias = -0.0004; spot.shadow.normalBias = 0.012; spot.shadow.radius = 1.6;
  return { sun, spot };
}
