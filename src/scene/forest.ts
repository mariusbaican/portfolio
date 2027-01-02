/** The far trees: thousands in one draw call. Each is a flat card showing photographs of a detailed tree (tools/trees.py)
 *  from whichever side the camera is on, relit by the scene's own sun. */
import * as THREE from 'three';
import { AIR, CLOUD, live, shared, COVER } from './look';

export type Spot = { x: number; y: number; z: number; r: number; kind: number }; // kind: 0 oak, 1 ash, 2 poplar, 3 pine

/** Trees nearer than this are solid, if they can be; further off, a photograph. Each fades out only once the other is in. */
const NEAR = 78, FADE = 'smoothstep( 62., 70., away )';

const CARD = `attribute vec4 spot; attribute vec4 look; // x y z size; kind, turn, tint, and 1 if there is a solid one too
varying vec2 vUv; varying vec4 vCell; varying float vMix; varying vec2 vTurn; varying float vTint;
uniform float uTime;
vec4 card( vec3 toCam ) {
  float el = asin( clamp( toCam.y, -1., 1. ) ), c = cos( look.y ), s = sin( look.y );
  vec2 d = vec2( c * toCam.x - s * toCam.z, s * toCam.x + c * toCam.z ); // into the tree's own directions
  float az = fract( atan( -d.y, d.x ) / 6.2831853 + 1. ) * 8., a = floor( az ), row = 7. - ( look.x * 2. + step( .35, el ) );
  vMix = az - a; vCell = vec4( a, row, mod( a + 1., 8. ), row ) / 8.; vTurn = vec2( c, s ); vTint = look.z;
  vUv = ( position.xy + .5 ) * .992 + .004;
  vec3 right = normalize( vec3( toCam.z, 0., -toCam.x ) ), up = cross( toCam, right );
  vec3 p = spot.xyz + ( vec3( 0., 4.7, 0. ) + ( right * position.x + up * position.y ) * 10. ) * spot.w;
  float h = max( position.y + .4, 0. ); p.x += ( sin( uTime * 1.2 + spot.x * .07 ) * .6 + sin( uTime * 2.9 + spot.z * .3 ) * .25 ) * h * h * .32 * spot.w;
  return vec4( p, 1. );
}`;
const PICK = `varying vec2 vUv; varying vec4 vCell; varying float vMix; varying vec2 vTurn; varying float vTint; uniform sampler2D uCol, uNor;`;

/** `solid`: the first tree that also has a solid version. */
export function forest(spots: Spot[], solid: number, col: THREE.Texture, nor: THREE.Texture, sun: THREE.Vector3, fog: THREE.Fog) {
  for (const t of [col, nor]) { t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.needsUpdate = true; }
  const uniforms = { uTime: shared.time, uNoise: shared.noise, uClouds: shared.clouds, uNight: shared.night, uCol: { value: col }, uNor: { value: nor }, uSun: { value: sun }, uHaze: { value: fog.color }, uFog: { value: fog.far }, uSolid: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, ...COVER,
    vertexShader: `${CARD} uniform float uSolid; varying float vShow; varying vec3 vP; void main() { float away = distance( cameraPosition, spot.xyz ); vShow = look.w * uSolid > .5 ? ${FADE} : 1.; if ( vShow <= 0. ) { gl_Position = vec4( 2., 2., 2., 1. ); return; } vec4 p = card( normalize( cameraPosition - spot.xyz - vec3( 0., 4.7 * spot.w, 0. ) ) ); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `${CLOUD.replace('#define CLOUDS', '')} ${PICK} varying float vShow; varying vec3 vP; uniform vec3 uSun, uHaze; uniform float uFog; ${AIR} void main() {
      vec4 a = texture2D( uCol, vCell.xy + vUv / 8. ), b = texture2D( uCol, vCell.zw + vUv / 8. ); float m = smoothstep( .3, .7, vMix ), cover = mix( a.a, b.a, m );
      float alpha = clamp( ( cover - .42 ) / max( fwidth( cover ), .06 ) + .5, 0., 1. ) * vShow; if ( alpha < .04 ) discard;
      vec3 c = mix( a.rgb * a.a, b.rgb * b.a, m ) / max( cover, .01 ); c *= c;
      vec3 n = mix( texture2D( uNor, vCell.xy + vUv / 8. ).xyz, texture2D( uNor, vCell.zw + vUv / 8. ).xyz, m ) * 2. - 1.; n = normalize( vec3( n.x, n.z, -n.y ) ); n = vec3( vTurn.x * n.x + vTurn.y * n.z, n.y, -vTurn.y * n.x + vTurn.x * n.z );
      vec3 eye = normalize( cameraPosition - vP ); float sunny = cloud( vP.xz ), away = smoothstep( 70., 320., distance( cameraPosition, vP ) ), against = away * smoothstep( -.1, .6, dot( -eye, uSun ) ), through = pow( max( dot( -eye, uSun ), 0. ), 3. );
      vec3 light = vec3( 1., .90, .76 ) * 3. * ( mix( max( dot( n, uSun ) * .8 + .2, 0. ), .1 + .22 * smoothstep( .3, .9, vUv.y ), against * .68 ) + through * .55 * ( 1. - .85 * away ) ) * sunny + mix( vec3( .22, .25, .12 ), vec3( .52, .68, .92 ), n.y * .5 + .5 ) * .95; light = mix( light, vec3( .10, .125, .20 ) * ( 1. + n.y * .5 ), uNight );
      c *= vTint * light * mix( 1., mix( .5, 1.05, smoothstep( .1, .7, vUv.y ) ), away ); /* far woods are dark between the crowns */ c = air( c, uHaze, uFog, vP - cameraPosition );
      gl_FragColor = vec4( c, alpha );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  const depth = new THREE.ShaderMaterial({ uniforms, side: THREE.DoubleSide, vertexShader: `uniform vec3 uSun; uniform float uSolid; ${CARD} void main() { if ( look.w * uSolid > .5 ) { gl_Position = vec4( 2., 2., 2., 1. ); return; } gl_Position = projectionMatrix * viewMatrix * card( uSun ); }`, fragmentShader: `${PICK} void main() { if ( texture2D( uCol, vCell.xy + vUv / 8. ).a < .4 ) discard; gl_FragColor = vec4( 1. ); }` });
  // One lot for each square of ground: those out of view are skipped, and the nearest are drawn first, so the chip works out few trees that others hide.
  const group = new THREE.Group(), quad = new THREE.PlaneGeometry(1, 1), lots = new Map<string, number[]>(); spots.forEach((s, i) => { const key = `${Math.floor(s.x / 90)},${Math.floor(s.z / 90)}`; lots.set(key, [...(lots.get(key) ?? []), i]); });
  for (const lot of lots.values()) {
    const g = new THREE.InstancedBufferGeometry(), where = new Float32Array(lot.length * 4), look = new Float32Array(lot.length * 4), box = new THREE.Box3(), v = new THREE.Vector3(); g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.instanceCount = lot.length;
    lot.forEach((i, k) => { const s = spots[i], n = Math.abs(Math.sin(s.x * 12.9898 + s.z * 78.233) * 43758.5453) % 1; where.set([s.x, s.y, s.z, s.r], k * 4); look.set([s.kind, n * Math.PI * 2, 0.78 + ((n * 7919) % 1) * 0.44, i < solid ? 0 : 1], k * 4); box.expandByPoint(v.set(s.x, s.y, s.z)).expandByPoint(v.set(s.x, s.y + 11 * s.r, s.z)); });
    g.setAttribute('spot', new THREE.InstancedBufferAttribute(where, 4)); g.setAttribute('look', new THREE.InstancedBufferAttribute(look, 4)); g.boundingBox = box.expandByScalar(7); g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const mesh: THREE.Mesh = new THREE.Mesh(g, mat); mesh.castShadow = true; mesh.customDepthMaterial = depth; mesh.matrixAutoUpdate = false; group.add(mesh);
  }
  return { group, solid: uniforms.uSolid };
}

/** The near trees: real trunks, limbs and leaf cards you can see round and through (tools/foliage.py), in one mesh per kind. Only those near the camera are drawn. */
export function grove(spots: Spot[], file: ArrayBuffer, leaves: THREE.Texture) {
  leaves.anisotropy = 4; const group = new THREE.Group(), kinds: THREE.BufferGeometry[] = [];
  for (let o = 0; o < file.byteLength;) {
    const [n, m] = new Uint32Array(file, o, 2), g = new THREE.BufferGeometry(); o += 8; const take = <T>(A: new (b: ArrayBuffer, o: number, n: number) => T, each: number, bytes: number) => { const a = new A(file, o, n * each); o += n * bytes; return a; };
    g.setAttribute('position', new THREE.BufferAttribute(take(Int16Array, 4, 8), 4, true)); g.setAttribute('normal', new THREE.BufferAttribute(take(Int8Array, 4, 4), 4, true)); g.setAttribute('color', new THREE.BufferAttribute(take(Uint8Array, 4, 4), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(take(Uint16Array, 2, 4), 2, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(file, o, m), 1)); o += m * 2 + (m % 2) * 2; kinds.push(g);
  }
  // Both colours are stored as square roots; the leaves keep their own direction on both sides, and let the sun through.
  const mat = live(new THREE.MeshStandardMaterial({ map: leaves, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, alphaTest: 0.32, ...COVER }), {
    vertex: 'transformed.x += ( sin( uTime * 1.2 + instanceMatrix[ 3 ].x * .07 ) * .6 + sin( uTime * 2.9 + instanceMatrix[ 3 ].z * .3 + position.z * 9. ) * .25 ) * position.y * position.y * .026; { float away = distance( cameraPosition, instanceMatrix[ 3 ].xyz ); vShow = 1. - smoothstep( 70., 78., away ); }',
    vertexHead: 'varying float vShow;', fragmentHead: '#undef DOUBLE_SIDED\nvarying float vShow;',
    colour: 'diffuseColor.rgb = sampledDiffuseColor.rgb * sampledDiffuseColor.rgb * 4. * vColor.rgb * vColor.rgb * vec3( .82, 1.1, .8 ) * mix( vec3( 1. ), vec3( .62, .5, .62 ), uNight ); totalEmissiveRadiance += vec3( .004, .006, .011 ) * uNight; { vec2 q = fwidth( vMapUv ) * 1024.; diffuseColor.a *= 1. + .1 * max( log2( max( q.x, q.y ) ), 0. ); } /* or crowns thin out with distance */',
    light: 'diffuseColor.a *= vShow; reflectedLight.directSpecular *= .12; reflectedLight.indirectSpecular *= .12; if ( vMapUv.x < .5 || vMapUv.y > .5 ) reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[ 0 ].color * RECIPROCAL_PI * .55 * pow( max( dot( - geometryViewDir, directionalLights[ 0 ].direction ), 0. ), 3. );',
  });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color(), frustum = new THREE.Frustum(), ball = new THREE.Sphere();
  const lots = kinds.map((g, kind) => {
    const list = spots.filter((s) => s.kind === kind), mesh = new THREE.InstancedMesh(g, mat, Math.max(1, list.length)); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; group.add(mesh);
    const all = list.map((s) => { const n = Math.abs(Math.sin(s.x * 12.9898 + s.z * 78.233) * 43758.5453) % 1; return { s, m: new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y, s.z), q.setFromAxisAngle(up, n * Math.PI * 2), new THREE.Vector3().setScalar(s.r * 12)), t: 0.9 + ((n * 7919) % 1) * 0.22 }; });
    mesh.setColorAt(0, tint); return { mesh, all, shown: '' };
  });
  const thin = (camera?: THREE.Camera) => {
    if (camera) frustum.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const lot of lots) {
      const pick: number[] = []; lot.all.forEach(({ s }, i) => { ball.center.set(s.x, s.y + 5 * s.r, s.z); ball.radius = 8 * s.r; if (!camera || (Math.hypot(camera.position.x - s.x, camera.position.y - s.y, camera.position.z - s.z) < NEAR && frustum.intersectsSphere(ball))) pick.push(i); });
      const shown = pick.join(); if (shown === lot.shown) continue; lot.shown = shown; lot.mesh.count = pick.length; lot.mesh.visible = pick.length > 0;
      pick.forEach((i, n) => { lot.mesh.setMatrixAt(n, lot.all[i].m); lot.mesh.setColorAt(n, tint.setScalar(lot.all[i].t)); }); lot.mesh.instanceMatrix.needsUpdate = true; lot.mesh.instanceColor!.needsUpdate = true;
    }
  };
  thin(); return { group, thin };
}
