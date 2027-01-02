import * as THREE from 'three';

/** Where the sun stands. The sky photograph is turned to match. */
export const SUN = new THREE.Vector3(-0.62, 0.56, 0.56).normalize();
const SUNWARD = `vec3( ${SUN.toArray().map((n) => n.toFixed(4)).join(', ')} )`;
/** Values every material shares. `rush`: how fast the car goes, 0 to 1. */
export const shared = { time: { value: 0 }, cheer: { value: 0 }, noise: { value: null as THREE.Texture | null }, clouds: { value: null as THREE.Texture | null }, night: { value: 0 }, rush: { value: 0 }, lamps: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) } };
/** For leaves and mesh with soft edges. The canvas keeps its own opacity, or the page behind shines through as a bright outline round every leaf. */
export const COVER = { alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;
/** Where the floodlights hang. After dark, the six nearest what you look at light everything; each fades out before another takes its place. */
export const floods: THREE.Vector3[] = [];
export const nearestFloods = (to: THREE.Vector3) => { const near = floods.map((p) => ({ p, d: p.distanceTo(to) })).sort((a, b) => a.d - b.d); shared.lamps.value.forEach((v, i) => { const q = near[i]; if (q) v.set(q.p.x, q.p.y, q.p.z, THREE.MathUtils.clamp(((near[6]?.d ?? 1e3) - q.d) / 40, 0, 1)); }); };
{ // random values the shaders blend between: one lookup instead of four sums, and it is used many times per pixel
  let a = 7; const d = Uint8Array.from({ length: 256 * 256 }, () => { a = (Math.imul(a, 1664525) + 1013904223) | 0; return a >>> 24; }), tile = (d: Uint8Array<ArrayBuffer>, n: number) => { const t = new THREE.DataTexture(d, n, n, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }; shared.noise.value = tile(d, 256);
  // The clouds' shade, worked out once as a tile that repeats every 16 noise cells (about 1.5 km), instead of three sums for every pixel of every material.
  const vn = (x: number, y: number, wrap: number) => { const i = Math.floor(x), j = Math.floor(y), s = (t: number) => t * t * (3 - 2 * t), u = s(x - i), v = s(y - j), g = (p: number, q: number) => d[(q % wrap) * 256 + (p % wrap)] / 255; return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; };
  shared.clouds.value = tile(Uint8Array.from({ length: 256 * 256 }, (_, k) => { const x = (k % 256) / 16, y = (k >> 8) / 16; return 255 * (1 - 0.5 * THREE.MathUtils.smoothstep(vn(x, y, 16) * 0.62 + vn(x * 2, y * 2, 32) * 0.27 + vn(x * 5, y * 5, 80) * 0.11, 0.56, 0.74)); }), 256);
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

const patch = (chunk: keyof typeof THREE.ShaderChunk, from: string | RegExp, to: string) => { const was = THREE.ShaderChunk[chunk], now = was.replace(from, () => to); if (now === was) throw new Error(`three changed ${chunk}: update look.ts`); (THREE.ShaderChunk as Record<string, string>)[chunk] = now; };
// Shadows: four fixed taps, each already blended by the chip. Three's own turns five taps at random for every pixel, which costs more and leaves grain.
patch('shadowmap_pars_fragment', /float phi = interleavedGradientNoise[\s\S]*?\) \* 0\.2;/, `vec2 a = vec2( .4, .9 ) * radius, b = vec2( .9, -.4 ) * radius;
				shadow = ( texture( shadowMap, vec3( shadowCoord.xy + a, shadowCoord.z ) ) + texture( shadowMap, vec3( shadowCoord.xy - a, shadowCoord.z ) ) + texture( shadowMap, vec3( shadowCoord.xy + b, shadowCoord.z ) ) + texture( shadowMap, vec3( shadowCoord.xy - b, shadowCoord.z ) ) ) * .25;`);
/** The air between you and far things: blue away from the sun, pale and warm towards it. `ray`: from the eye, in metres. */
export const AIR = `vec3 glowing( vec3 haze, vec3 way ) { float s = max( dot( way, ${SUNWARD} ), 0. ); return haze * mix( vec3( .90, .98, 1.10 ), vec3( 1.55, 1.34, 1.10 ), s * s * s ); }
vec3 air( vec3 c, vec3 haze, float reach, vec3 ray ) { float d = length( ray ); return mix( c, glowing( haze, ray / d ), 1. - exp( - pow( d / reach, 1.35 ) ) ); }
`;
patch('fog_pars_vertex', 'varying float vFogDepth;', 'varying vec3 vFogRay;'); patch('fog_vertex', /vFogDepth = .*;/, 'vFogRay = mvPosition.xyz * mat3( viewMatrix );');
patch('fog_pars_fragment', 'varying float vFogDepth;', `varying vec3 vFogRay;\n${AIR}`); patch('fog_fragment', /#ifdef FOG_EXP2[\s\S]*fogFactor \);/, 'gl_FragColor.rgb = air( gl_FragColor.rgb, fogColor, fogFar, vFogRay );');
// The film: AgX, which lets bright colours pale and dark ones keep their detail as a camera does, with a little more contrast and colour than it comes with.
{ const chunk = THREE.ShaderChunk.tonemapping_pars_fragment, from = chunk.indexOf('vec3 AgXToneMapping'), body = chunk.slice(chunk.indexOf('{', from), chunk.indexOf('\n}', from) + 2).replace('color = agxDefaultContrastApprox( color );', 'color = agxDefaultContrastApprox( color ); color = pow( color, vec3( 1.22 ) ); color = max( mix( vec3( dot( color, vec3( .2126, .7152, .0722 ) ) ), color, 1.28 ), 0. );');
  if (!body.includes('1.28')) throw new Error('three changed its tone mapping: update look.ts'); patch('tonemapping_pars_fragment', /vec3 CustomToneMapping\( vec3 color \) \{[^}]*\}/, `vec3 CustomToneMapping( vec3 color ) ${body}`); }
export const CLOUD = `#define CLOUDS
uniform float uTime; uniform float uNight; uniform sampler2D uNoise; uniform sampler2D uClouds;
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); return texture2D( uNoise, ( i + f * f * ( 3. - 2. * f ) + .5 ) / 256. ).r; }
float cloud( vec2 p ) { return texture2D( uClouds, ( p / 95. + uTime * vec2( .045, .02 ) ) / 16. ).r; }
`;

const FLOODS = `
#ifndef FLOOD_AO
#define FLOOD_AO 1.
#endif
if ( uNight > .01 ) { float fd = FLOOD_AO; // after dark the car's own shadow map looks straight down, and stands in for the floodlights' shadows
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
  if ( receiveShadow ) fd *= mix( 1., getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, 1., directionalLightShadows[ 1 ].shadowBias, 5., vDirectionalShadowCoord[ 1 ] ), .85 * uNight );
  #endif
  vec3 fp = cameraPosition - vViewPosition * mat3( viewMatrix ), fn = inverseTransformDirection( normal, viewMatrix ), fv = normalize( cameraPosition - fp ), fe = vec3( 0. ); float fs = 0.;
  for ( int i = 0; i < 6; i ++ ) { vec3 l = uLamps[ i ].xyz - fp; float d = dot( l, l ), w = uLamps[ i ].w * 2100. / ( ( d + 160. ) * ( 1. + d * .0007 ) ); l *= inversesqrt( d ); fe += w * max( dot( fn, l ), 0. ); fs += w * pow( max( dot( fn, normalize( l + fv ) ), 0. ), 8. + 500. * pow( 1. - roughnessFactor, 2. ) ); }
  reflectedLight.directDiffuse += fd * diffuseColor.rgb * fe * vec3( 1., .93, .80 ) * .8 * uNight; reflectedLight.directSpecular += fd * fd * fs * vec3( 1., .95, .86 ) * pow( 1. - roughnessFactor, 2. ) * .6 * uNight; }`;

const DENT = 'vec3 dent( vec3 n, vec3 p, float h ) { vec3 a = dFdx( p ), b = dFdy( p ), u = cross( b, n ), v = cross( n, a ); float d = dot( a, u ); return normalize( abs( d ) * n - sign( d ) * ( dFdx( h ) * u + dFdy( h ) * v ) ); }\n'; // bends n as if the surface at p were h metres higher

type Extra = { vertexHead?: string; vertex?: string; fragmentHead?: string; colour?: string; rough?: string; bumps?: string; light?: string; /** Nothing to reflect: lit by the sky, but without its mirror image. */ matte?: boolean; uniforms?: Record<string, THREE.IUniform> };

/** Adds the clouds, and any extra lines, to one of three's materials. */
export function live<T extends THREE.MeshStandardMaterial>(mat: T, x: Extra = {}): T {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: shared.time, uCheer: shared.cheer, uNoise: shared.noise, uClouds: shared.clouds, uNight: shared.night, uLamps: shared.lamps }, x.uniforms);
    s.fragmentShader = CLOUD + DENT + 'uniform vec4 uLamps[ 6 ];\n' + (x.fragmentHead ?? '') + '\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${x.colour ?? ''}`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${x.rough ?? ''}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${x.bumps ?? ''}`).replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${x.light ?? ''}\n${FLOODS}`); if (x.matte) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_maps>', 'iblIrradiance += getIBLIrradiance( geometryNormal );');
    s.vertexShader = `uniform float uTime; uniform float uCheer;\n${x.vertexHead ?? ''}\n` + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${x.vertex ?? ''}`);
  };
  mat.customProgramCacheKey = () => JSON.stringify([x.vertexHead, x.vertex, x.fragmentHead, x.colour, x.rough, x.bumps, x.light, x.matte]);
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
  renderer.setRenderTarget(null); renderer.setClearColor(0, 1); renderer.shadowMap.enabled = shadows; renderer.autoClear = clear; shade.map.value = target.texture;
}

export const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** The photograph of a sky (tools/sky.py), looked up by direction. Its sun is in the middle. */
const PHOTO = `uniform sampler2D uSky; vec3 photo( vec3 d ) { float turn = atan( d.z, d.x ) - ( ${Math.atan2(SUN.z, SUN.x).toFixed(5)} ); vec3 c = texture2D( uSky, vec2( fract( turn / 6.2831853 + .5 ), clamp( asin( clamp( d.y, 0., 1. ) ) / 1.5707963, .004, .996 ) ) ).rgb; return c * c * 4.; }`;

/** What shiny things reflect, and what lights the shade: the same sky, over grass and tarmac. */
export function sky(renderer: THREE.WebGLRenderer, photo: THREE.Texture) {
  const scene = new THREE.Scene(), ball = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: { uSky: { value: photo } },
    vertexShader: 'varying vec3 p; void main() { p = normalize( position ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }',
    fragmentShader: `${PHOTO} varying vec3 p; void main() { vec3 d = normalize( p ); gl_FragColor = vec4( mix( photo( d ), vec3( .27, .26, .19 ), smoothstep( .01, -.04, d.y ) ), 1. ); }`,
  })); scene.add(ball);
  const pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(scene, 0, 0.1, 100).texture; pm.dispose(); ball.geometry.dispose(); ball.material.dispose();
  return t;
}

/** The sky you see. Drawn after everything solid, so the chip only works on the part that shows. */
export function dome(haze: THREE.Color, photo: THREE.Texture) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1300, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { haze: { value: haze }, uSky: { value: photo }, uNight: shared.night },
    vertexShader: 'varying vec3 p; void main() { p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); gl_Position.z = gl_Position.w * .99999; }',
    fragmentShader: `${AIR} ${PHOTO} uniform float uNight; varying vec3 p; uniform vec3 haze; void main() { vec3 d = normalize( p ), c = photo( d ); float y = max( d.y, 0. ), a = max( dot( d, ${SUNWARD} ), 0. );
      if ( uNight > 0. ) { float cloudy = smoothstep( .45, 1.1, c.r / max( c.b, .01 ) ); // clouds are grey, the sky behind them blue
        vec3 dusk = mix( haze, vec3( .012, .022, .062 ), smoothstep( -.01, .34, y ) ) + vec3( .75, .22, .07 ) * pow( a, 5. ) * .5 * ( 1. - smoothstep( .0, .5, y ) ) + vec3( .085, .05, .055 ) * cloudy * smoothstep( .0, .2, y ) * ( .25 + a ); c = mix( c, dusk, uNight ); }
      c = mix( glowing( haze, d ), c, mix( smoothstep( -.02, .11, d.y ), 1., uNight ) ); c *= 1. + ( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) ) - .5 ) * .02; /* or the blue shows steps */ gl_FragColor = vec4( c, 1. );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  })); m.renderOrder = 1; m.frustumCulled = false; return m;
}

/** The sun, as two lights: see the note on shadow maps above. */
export function sunlight(dir: THREE.Vector3, small: boolean) {
  const sun = new THREE.DirectionalLight(0xffe6c8, 6.4), spot = new THREE.DirectionalLight(0xffffff, 0);
  // Fit the big map tightly round the circuit, as the sun sees it.
  const view = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)).invert(), v = new THREE.Vector3(), box = new THREE.Box3();
  for (const x of [-315, 335]) for (const z of [-205, 195]) for (const y of [-4, 14]) box.expandByPoint(v.set(x, y, z).applyMatrix4(view));
  sun.position.copy(dir).multiplyScalar(400); sun.castShadow = spot.castShadow = true;
  const wide = small ? 2560 : 4096, tall = (wide * (box.max.y - box.min.y)) / (box.max.x - box.min.x);
  Object.assign(sun.shadow.camera, { left: box.min.x, right: box.max.x, bottom: box.min.y, top: box.max.y, near: 1, far: 900 }); sun.shadow.mapSize.set(wide, Math.round(tall)); sun.shadow.autoUpdate = false; sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.14; sun.shadow.radius = 1.4;
  Object.assign(spot.shadow.camera, { left: -4, right: 4, bottom: -4, top: 4, near: 1, far: 60 }); spot.shadow.mapSize.setScalar(1024); spot.shadow.bias = -0.0004; spot.shadow.normalBias = 0.012; spot.shadow.radius = 1.6;
  return { sun, spot };
}
