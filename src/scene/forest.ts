/** Thousands of trees in one draw call. Each is a flat card showing photographs of a detailed tree (tools/trees.py)
 *  from whichever side the camera is on, relit by the scene's own sun. */
import * as THREE from 'three';
import { CLOUD, shared } from './look';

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
  const uniforms = { uTime: shared.time, uNoise: shared.noise, uCol: { value: col }, uNor: { value: nor }, uSun: { value: sun }, uHaze: { value: fog.color }, uFog: { value: new THREE.Vector2(fog.near, fog.far) } };
  const mat = new THREE.ShaderMaterial({
    uniforms, alphaToCoverage: true,
    vertexShader: `${CARD} varying vec3 vP; void main() { vec4 p = card( normalize( cameraPosition - spot.xyz - vec3( 0., 4.7 * spot.w, 0. ) ) ); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `${CLOUD.replace('#define CLOUDS', '')} ${PICK} varying vec3 vP; uniform vec3 uSun, uHaze; uniform vec2 uFog; void main() {
      vec4 a = texture2D( uCol, vCell.xy + vUv / 8. ), b = texture2D( uCol, vCell.zw + vUv / 8. ); float m = smoothstep( .3, .7, vMix ), cover = mix( a.a, b.a, m );
      float alpha = clamp( ( cover - .42 ) / max( fwidth( cover ), .06 ) + .5, 0., 1. ); if ( alpha < .04 ) discard;
      vec3 c = mix( a.rgb * a.a, b.rgb * b.a, m ) / max( cover, .01 ); c *= c;
      vec3 n = mix( texture2D( uNor, vCell.xy + vUv / 8. ).xyz, texture2D( uNor, vCell.zw + vUv / 8. ).xyz, m ) * 2. - 1.; n = normalize( vec3( n.x, n.z, -n.y ) ); n = vec3( vTurn.x * n.x + vTurn.y * n.z, n.y, -vTurn.y * n.x + vTurn.x * n.z );
      vec3 eye = normalize( cameraPosition - vP ); float sunny = cloud( vP.xz ), through = pow( max( dot( -eye, uSun ), 0. ), 3. );
      vec3 light = vec3( 1., .82, .56 ) * 3.5 * ( max( dot( n, uSun ) * .8 + .2, 0. ) + through * .55 ) * sunny + mix( vec3( .22, .25, .12 ), vec3( .52, .68, .92 ), n.y * .5 + .5 ) * .95;
      c *= vTint * light; float d = distance( cameraPosition, vP ), f = smoothstep( uFog.x, uFog.y, d ); c = mix( c, uHaze, f );
      gl_FragColor = vec4( c, alpha );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.castShadow = true;
  mesh.customDepthMaterial = new THREE.ShaderMaterial({ uniforms, side: THREE.DoubleSide, vertexShader: `uniform vec3 uSun; ${CARD} void main() { gl_Position = projectionMatrix * viewMatrix * card( uSun ); }`, fragmentShader: `${PICK} void main() { if ( texture2D( uCol, vCell.xy + vUv / 8. ).a < .4 ) discard; gl_FragColor = vec4( 1. ); }` });
  return mesh;
}
