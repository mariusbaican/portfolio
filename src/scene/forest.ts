/** The far trees: thousands in one draw call. Each is a flat card showing photographs of a detailed tree (tools/trees.py)
 *  from whichever side the camera is on, relit by the scene's own sun. */
import * as THREE from 'three';
import { CLOUD, live, shared, COVER } from './look';

export type Spot = { x: number; y: number; z: number; r: number; kind: number }; // kind: 0 oak, 1 ash, 2 poplar, 3 pine

const CARD = `attribute vec4 spot; attribute vec4 look; // x y z size; kind, turn, tint, sway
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

export function forest(spots: Spot[], col: THREE.Texture, nor: THREE.Texture, sun: THREE.Vector3, fog: THREE.Fog) {
  for (const t of [col, nor]) { t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.needsUpdate = true; }
  const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1); g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.instanceCount = spots.length;
  const where = new Float32Array(spots.length * 4), look = new Float32Array(spots.length * 4);
  spots.forEach((s, i) => { const n = Math.abs(Math.sin(s.x * 12.9898 + s.z * 78.233) * 43758.5453) % 1; where.set([s.x, s.y, s.z, s.r], i * 4); look.set([s.kind, n * Math.PI * 2, 0.78 + ((n * 7919) % 1) * 0.44, 0], i * 4); });
  g.setAttribute('spot', new THREE.InstancedBufferAttribute(where, 4)); g.setAttribute('look', new THREE.InstancedBufferAttribute(look, 4));
  const uniforms = { uTime: shared.time, uNoise: shared.noise, uNight: shared.night, uCol: { value: col }, uNor: { value: nor }, uSun: { value: sun }, uHaze: { value: fog.color }, uFog: { value: new THREE.Vector2(fog.near, fog.far) } };
  const mat = new THREE.ShaderMaterial({
    uniforms, ...COVER,
    vertexShader: `${CARD} varying vec3 vP; void main() { vec4 p = card( normalize( cameraPosition - spot.xyz - vec3( 0., 4.7 * spot.w, 0. ) ) ); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `${CLOUD.replace('#define CLOUDS', '')} ${PICK} varying vec3 vP; uniform vec3 uSun, uHaze; uniform vec2 uFog; void main() {
      vec4 a = texture2D( uCol, vCell.xy + vUv / 8. ), b = texture2D( uCol, vCell.zw + vUv / 8. ); float m = smoothstep( .3, .7, vMix ), cover = mix( a.a, b.a, m );
      float alpha = clamp( ( cover - .42 ) / max( fwidth( cover ), .06 ) + .5, 0., 1. ); if ( alpha < .04 ) discard;
      vec3 c = mix( a.rgb * a.a, b.rgb * b.a, m ) / max( cover, .01 ); c *= c;
      vec3 n = mix( texture2D( uNor, vCell.xy + vUv / 8. ).xyz, texture2D( uNor, vCell.zw + vUv / 8. ).xyz, m ) * 2. - 1.; n = normalize( vec3( n.x, n.z, -n.y ) ); n = vec3( vTurn.x * n.x + vTurn.y * n.z, n.y, -vTurn.y * n.x + vTurn.x * n.z );
      vec3 eye = normalize( cameraPosition - vP ); float sunny = cloud( vP.xz ), away = smoothstep( 70., 320., distance( cameraPosition, vP ) ), against = away * smoothstep( -.1, .6, dot( -eye, uSun ) ), through = pow( max( dot( -eye, uSun ), 0. ), 3. );
      vec3 light = vec3( 1., .82, .56 ) * 3.5 * ( mix( max( dot( n, uSun ) * .8 + .2, 0. ), .1 + .22 * smoothstep( .3, .9, vUv.y ), against * .68 ) + through * .55 * ( 1. - .85 * away ) ) * sunny + mix( vec3( .22, .25, .12 ), vec3( .52, .68, .92 ), n.y * .5 + .5 ) * .95; light = mix( light, vec3( .10, .125, .20 ) * ( 1. + n.y * .5 ), uNight );
      c *= vTint * light * mix( 1., mix( .5, 1.05, smoothstep( .1, .7, vUv.y ) ), away ); /* far woods are dark between the crowns */ float d = distance( cameraPosition, vP ), f = smoothstep( uFog.x, uFog.y, d ); c = mix( c, uHaze, f );
      gl_FragColor = vec4( c, alpha );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  const mesh: THREE.Mesh<THREE.InstancedBufferGeometry> = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.castShadow = true;
  mesh.customDepthMaterial = new THREE.ShaderMaterial({ uniforms, side: THREE.DoubleSide, vertexShader: `uniform vec3 uSun; ${CARD} void main() { gl_Position = projectionMatrix * viewMatrix * card( uSun ); }`, fragmentShader: `${PICK} void main() { if ( texture2D( uCol, vCell.xy + vUv / 8. ).a < .4 ) discard; gl_FragColor = vec4( 1. ); }` });
  return mesh;
}

/** The near trees: real trunks, limbs and leaf cards you can see round and through (tools/foliage.py), in one mesh per kind and part of the lap. */
export function grove(spots: Spot[], file: ArrayBuffer, leaves: THREE.Texture) {
  leaves.anisotropy = 4; const group = new THREE.Group(), kinds: THREE.BufferGeometry[] = [];
  for (let o = 0; o < file.byteLength;) {
    const [n, m] = new Uint32Array(file, o, 2), g = new THREE.BufferGeometry(); o += 8; const take = <T>(A: new (b: ArrayBuffer, o: number, n: number) => T, each: number, bytes: number) => { const a = new A(file, o, n * each); o += n * bytes; return a; };
    g.setAttribute('position', new THREE.BufferAttribute(take(Int16Array, 4, 8), 4, true)); g.setAttribute('normal', new THREE.BufferAttribute(take(Int8Array, 4, 4), 4, true)); g.setAttribute('color', new THREE.BufferAttribute(take(Uint8Array, 4, 4), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(take(Uint16Array, 2, 4), 2, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(file, o, m), 1)); o += m * 2 + (m % 2) * 2; kinds.push(g);
  }
  // Both colours are stored as square roots; the leaves keep their own direction on both sides, and let the sun through.
  const mat = live(new THREE.MeshStandardMaterial({ map: leaves, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, alphaTest: 0.32, ...COVER }), {
    vertex: 'transformed.x += ( sin( uTime * 1.2 + instanceMatrix[ 3 ].x * .07 ) * .6 + sin( uTime * 2.9 + instanceMatrix[ 3 ].z * .3 + position.z * 9. ) * .25 ) * position.y * position.y * .026;',
    fragmentHead: '#undef DOUBLE_SIDED',
    colour: 'diffuseColor.rgb = sampledDiffuseColor.rgb * sampledDiffuseColor.rgb * 4. * vColor.rgb * vColor.rgb * vec3( .82, 1.1, .8 ) * mix( vec3( 1. ), vec3( .62, .5, .62 ), uNight ); totalEmissiveRadiance += vec3( .004, .006, .011 ) * uNight; { vec2 q = fwidth( vMapUv ) * 1024.; diffuseColor.a *= 1. + .1 * max( log2( max( q.x, q.y ) ), 0. ); } /* or crowns thin out with distance */',
    light: 'reflectedLight.directSpecular *= .12; reflectedLight.indirectSpecular *= .12; if ( vMapUv.x < .5 || vMapUv.y > .5 ) reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[ 0 ].color * RECIPROCAL_PI * .55 * pow( max( dot( - geometryViewDir, directionalLights[ 0 ].direction ), 0. ), 3. );',
  });
  const lots = new Map<number, Spot[]>(); for (const s of spots) { const k = s.kind * 8 + Math.floor((Math.atan2(s.z, s.x) / Math.PI + 1) * 3.999); lots.set(k, [...(lots.get(k) ?? []), s]); }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
  for (const [k, lot] of lots) {
    const mesh = new THREE.InstancedMesh(kinds[k >> 3], mat, lot.length); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
    lot.forEach((s, i) => { const n = Math.abs(Math.sin(s.x * 12.9898 + s.z * 78.233) * 43758.5453) % 1; mesh.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, s.y, s.z), q.setFromAxisAngle(up, n * Math.PI * 2), new THREE.Vector3().setScalar(s.r * 12))); mesh.setColorAt(i, tint.setScalar(0.9 + ((n * 7919) % 1) * 0.22)); });
  }
  return group;
}
