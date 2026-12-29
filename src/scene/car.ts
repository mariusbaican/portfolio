import * as THREE from 'three';
import { height, line, lineCurve } from '../lib/track';
import { live, shared } from './look';

/** Muted royal blue with muted gold; `ink` and `trim` are what the sponsors and the number are painted in. */
export const PAINT = { base: 0x34487a, flash: 0xa98a4c, dark: 0x0c1430, helmet: 0xa98a4c, ink: 0xece6d6, trim: 0xcdab62 };

/** Dims the light from the sky, never the sun, where the shading baked by tools/models.py says little of it gets in. */
const shaded = <T extends THREE.MeshStandardMaterial>(mat: T, x: Parameters<typeof live>[1] = {}) => live(mat, { ...x, vertexHead: `attribute float ao; varying float vAo; ${x.vertexHead ?? ''}`, vertex: `vAo = ao; ${x.vertex ?? ''}`, fragmentHead: `#define FLOOD_AO vAo\nvarying float vAo; ${x.fragmentHead ?? ''}`,
  light: 'reflectedLight.indirectDiffuse *= vAo; reflectedLight.indirectSpecular *= vAo;\n#ifdef USE_CLEARCOAT\nclearcoatSpecularIndirect *= vAo;\n#endif' });
const weave = (() => { const d = new Uint8Array(16 * 4); for (let i = 0; i < 16; i++) { const v = ((i % 4) + (i >> 2)) % 4 < 2 ? 255 : 120; d.set([v, v, v, 255], i * 4); } return d; })();

export class Car {
  root = new THREE.Group();
  body: THREE.Object3D;
  wheels: { hub: THREE.Object3D; spin: THREE.Object3D; front: boolean }[] = [];
  s = 0; v = 0; roll = 0; pitch = 0; steer = 0; shake = 0;
  private turn = 0;
  private lamp: THREE.MeshStandardMaterial;

  constructor(m: THREE.Group, sponsors: THREE.Texture, livery = PAINT) {
    const carbonMap = new THREE.DataTexture(weave, 4, 4); carbonMap.wrapS = carbonMap.wrapT = THREE.RepeatWrapping; carbonMap.needsUpdate = true;
    // One paint for the body and the trim. tools/livery.mjs draws the sponsors; here each part of that sheet is laid on the side, top or rear flap it was drawn for.
    const coat = (trim: boolean) => shaded(new THREE.MeshPhysicalMaterial({ roughness: 0.36, metalness: trim ? 0.45 : 0.12, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.1 }), {
      uniforms: { uBase: { value: new THREE.Color(trim ? livery.flash : livery.base) }, uFlash: { value: new THREE.Color(livery.flash) }, uDark: { value: new THREE.Color(livery.dark) }, uInk: { value: new THREE.Color(livery.ink) }, uTrim: { value: new THREE.Color(livery.trim) }, uSheet: { value: sponsors } },
      vertexHead: 'varying vec3 vO; varying vec3 vNo;', vertex: 'vO = position; vNo = normal;',
      fragmentHead: 'varying vec3 vO; varying vec3 vNo; uniform vec3 uBase, uFlash, uDark, uInk, uTrim; uniform sampler2D uSheet; float edge( float d ) { return clamp( .5 - d / max( fwidth( d ), 1e-5 ), 0., 1. ); }',
      colour: `{ float x = vO.x, y = vO.y, z = abs( vO.z ); vec3 c = uBase, n = normalize( vNo );
        ${trim ? '' : `float tip = 2.12 - x, tail = x + 1.02 + ( y - .4 ) * .9, low = y - .60 - ( x + .3 ) * .24;
        c = mix( c, uFlash, edge( tip ) * edge( z - .17 ) ); c = mix( c, uInk, edge( abs( tip - .05 ) - .012 ) * edge( z - .17 ) );  // nose
        c = mix( c, uFlash, edge( low ) * edge( tail ) * edge( z - .7 ) ); c = mix( c, uInk, edge( abs( tail - .05 ) - .012 ) * edge( low ) ); // tail
        float fin = x + 1.62 + ( y - .7 ) * .7, high = edge( .4 - y ) * edge( z - .12 ) * edge( x + 1.2 ) * edge( - 2.08 - x ); c = mix( c, uFlash, edge( fin ) * high ); c = mix( c, uInk, edge( abs( fin - .05 ) - .012 ) * high ); // back of the fin
        c = mix( c, uDark, edge( y - .235 + ( x - .4 ) * .02 ) * edge( z - .85 ) );
        c = mix( c, uFlash, edge( abs( y - .25 + ( x - .4 ) * .02 ) - .008 ) * edge( z - .85 ) * edge( .3 - z ) * edge( x - 2. ) );`}
        vec2 u = vec2( 0. ); float side = n.z > 0. ? 1. : -1.; // by the way it faces, so the insides of the wing's ends read right too
        if ( y > .86 && x < -2.24 && z < .487 && abs( n.z ) < .5 ) u = vec2( ( n.x < 0. ? vO.z : - vO.z ) + .5, 1327. + 470. * clamp( ( 1.035 - y ) / .155, 0., 1. ) );
        else if ( abs( n.z ) > .5 ) u = z > .2 && x > 2.25 && ${trim ? 'false' : 'true'} ? vec2( 0. ) : vec2( side > 0. ? ( x + 2.6 ) / 5.4 : ( 2.8 - x ) / 5.4, ( side > 0. ? 0. : 398. ) + ( 1.05 - y ) * 379.26 );
        else if ( n.y > .6 && ( x < 2. || z < .2 ) ) u = vec2( ( x + 2.6 ) / 5.4, 796. + ( vO.z + .7 ) * 379.26 );
        vec3 s = u.y > 0. ? texture2D( uSheet, vec2( u.x, 1. - u.y / 1797. ) ).rgb : vec3( 0. ); c = mix( mix( mix( c, uInk, s.r ), uTrim, s.g ), uDark, s.b );
        diffuseColor.rgb = c; }`,
    });
    const M: Record<string, THREE.MeshStandardMaterial> = {
      paint: coat(false), accent: coat(true),
      carbon: shaded(new THREE.MeshPhysicalMaterial({ color: 0x111215, roughness: 0.5, clearcoat: 0.4, clearcoatRoughness: 0.15 }), { uniforms: { uWeave: { value: carbonMap } }, vertexHead: 'varying vec3 vO;', vertex: 'vO = position;', fragmentHead: 'varying vec3 vO; uniform sampler2D uWeave;', colour: 'diffuseColor.rgb *= .55 + .7 * texture2D( uWeave, vec2( vO.x + vO.y, vO.z + vO.y ) * 9. ).r;' }),
      rubber: shaded(new THREE.MeshStandardMaterial({ color: 0x17171a, roughness: 0.78 })), band: shaded(new THREE.MeshStandardMaterial({ color: livery.flash, roughness: 0.6, side: THREE.DoubleSide })),
      cover: shaded(new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.35, metalness: 0.7, side: THREE.DoubleSide })), metal: shaded(new THREE.MeshStandardMaterial({ color: 0x8d9199, roughness: 0.3, metalness: 0.9 })),
      halo: shaded(new THREE.MeshPhysicalMaterial({ color: 0x15171b, roughness: 0.3, clearcoat: 1 })), pad: shaded(new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.9 })), dark: shaded(new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.9, side: THREE.DoubleSide })),
      helmet: shaded(new THREE.MeshPhysicalMaterial({ color: livery.helmet, roughness: 0.25, clearcoat: 1 })), visor: shaded(new THREE.MeshPhysicalMaterial({ color: 0x0b0d14, roughness: 0.05, metalness: 0.6, clearcoat: 1, side: THREE.DoubleSide })), suit: shaded(new THREE.MeshStandardMaterial({ color: livery.dark, roughness: 0.9 })),
      light: shaded(new THREE.MeshStandardMaterial({ color: 0x400500, emissive: 0xff1800, emissiveIntensity: 0.4 })),
    };
    m.traverse((o) => { // the file stores packed coordinates; the paint is drawn in metres
      if (!(o instanceof THREE.Mesh)) return; const g = o.geometry = o.geometry.clone(); g.setAttribute('ao', g.attributes.color); g.deleteAttribute('color');
      for (const n of ['position', 'normal']) { const a = g.attributes[n], f = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) f.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3); g.setAttribute(n, new THREE.BufferAttribute(f, 3)); }
      if (o.children.length) return; o.updateMatrix(); g.applyMatrix4(o.matrix); o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1);
    });
    this.lamp = M.light;
    m.traverse((o) => { if (o instanceof THREE.Mesh) { o.material = M[(o.material as THREE.Material).name] ?? M.carbon; o.castShadow = true; o.receiveShadow = true; } });
    this.body = m.getObjectByName('body')!;
    for (const n of ['FL', 'FR', 'RL', 'RR']) {
      const spin = m.getObjectByName(`wheel_${n}`)!, hub = new THREE.Group(); hub.position.copy(spin.position); spin.position.set(0, 0, 0); hub.add(spin); this.root.add(hub); this.wheels.push({ hub, spin, front: n[0] === 'F' });
    }
    this.root.add(this.body);
  }

  /** Puts the car at `s`, moving at `v` m/s, and lets the body lean the way a stiff car does. */
  update(s: number, dt: number, time: number, spin = 0) {
    const ds = s - this.s; this.s = s;
    const v = dt > 0 ? THREE.MathUtils.clamp(ds / dt, -140, 140) : 0, a = dt > 0 ? THREE.MathUtils.clamp((v - this.v) / dt, -60, 40) : 0; this.v = v;
    const p = line(s), { x, z } = p, k = lineCurve(s + 3), ease = 1 - Math.exp(-dt * 9);
    this.steer += (THREE.MathUtils.clamp(-Math.atan(3.5 * k * 1.6), -0.4, 0.4) - this.steer) * ease;
    this.roll += (THREE.MathUtils.clamp(k * v * v * 0.0011, -0.035, 0.035) - this.roll) * ease;
    this.pitch += (THREE.MathUtils.clamp(a * 0.0007, -0.028, 0.02) - this.pitch) * ease;
    this.lamp.emissiveIntensity = a < -8 ? 6 : 0.5;
    const yaw = -Math.atan2(p.dz, p.dx), y = height(x, z) + 0.075, ahead = height(x + p.dx * 1.7, z + p.dz * 1.7), behind = height(x - p.dx * 1.7, z - p.dz * 1.7), left = height(x + p.dz * 0.82, z - p.dx * 0.82), right = height(x - p.dz * 0.82, z + p.dx * 0.82);
    this.root.position.set(x, y, z); this.root.rotation.set(Math.atan2(left - right, 1.64), yaw, Math.atan2(ahead - behind, 3.4), 'YXZ'); // all four tyres on the road
    this.shake *= Math.exp(-dt * 3);
    const buzz = 0.0016 + Math.min(Math.abs(v) / 74, 1) * 0.005 + this.shake * 0.012;
    this.body.rotation.set(this.roll + Math.sin(time * 61) * buzz * 0.35, 0, this.pitch + Math.sin(time * 47) * buzz * 0.25); this.body.position.y = Math.sin(time * 53) * buzz;
    if (spin) this.root.rotation.y += Math.sin(time * 7) * 0.035 + Math.sin(time * 17) * 0.012; // the tail steps out in a burnout
    this.turn -= (ds + spin * dt) / 0.345;
    for (const w of this.wheels) { w.spin.rotation.z = w.front ? this.turn + (spin * time) / 0.345 : this.turn; if (w.front) w.hub.rotation.y = this.steer; }
    if (spin) for (const w of this.wheels) if (w.front) w.spin.rotation.z = -s / 0.345;
  }
}

/** Tyre smoke: soft puffs that grow, drift and fade. */
export class Smoke {
  points: THREE.Points; private n = 640; private i = 0; private life = new Float32Array(this.n); private vel = new Float32Array(this.n * 3); private pos = new Float32Array(this.n * 3);
  constructor() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('life', new THREE.BufferAttribute(this.life, 1));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { px: { value: 900 }, uNoise: shared.noise, uNight: shared.night },
      vertexShader: 'attribute float life; attribute float seed; varying float l; varying float vS; uniform float px; void main() { l = life; vS = seed; vec4 p = modelViewMatrix * vec4( position, 1. ); gl_Position = projectionMatrix * p; float age = 1. - l; gl_PointSize = l > 0. ? px * ( .5 + sqrt( age ) * ( 2.6 + 2.6 * seed ) ) / -p.z : 0.; }',
      // Torn edges from the noise, turning slowly, and thin enough that no single puff can be picked out.
      fragmentShader: `varying float l; varying float vS; uniform float uNight; uniform sampler2D uNoise; void main() { vec2 q = gl_PointCoord - .5; float a = vS * 6.28 + ( 1. - l ) * ( vS - .5 ) * 2., c = cos( a ), s = sin( a ); q = vec2( c * q.x - s * q.y, s * q.x + c * q.y );
        float n = texture2D( uNoise, q * .022 + vS ).r * .6 + texture2D( uNoise, q * .055 + vS * 3. ).r * .4, d = length( q ) * 2. + ( n - .5 ) * 1.5; n = smoothstep( .3, .7, n );
        float body = 1. - smoothstep( .15, .95, d ); gl_FragColor = vec4( mix( vec3( .50, .45, .39 ), vec3( .92, .85, .76 ), n ) * ( 1. - .55 * uNight ), body * body * ( .35 + .9 * n ) * l * l * smoothstep( 1., .86, l ) * .55 * step( length( gl_PointCoord - .5 ), .5 ) ); }` }));
    g.setAttribute('seed', new THREE.BufferAttribute(Float32Array.from({ length: this.n }, Math.random), 1));
    this.points.frustumCulled = false;
  }
  puff(at: THREE.Vector3, back = 0, dx = 0, dz = 0) { // `back`: thrown backwards at this speed
    back *= 0.4 + Math.random();
    const i = (this.i = (this.i + 1) % this.n); this.life[i] = 1;
    this.pos.set([at.x + (Math.random() - 0.5) * 0.4, at.y + 0.15, at.z + (Math.random() - 0.5) * 0.4], i * 3); this.vel.set([-dx * back + (Math.random() - 0.5) * 2.6, 0.25 + Math.random() * 0.7, -dz * back + (Math.random() - 0.5) * 2.6], i * 3);
  }
  update(dt: number) {
    for (let i = 0; i < this.n; i++) if (this.life[i] > 0) { this.life[i] = Math.max(0, this.life[i] - dt * 0.75); for (let k = 0; k < 3; k++) this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt; }
    this.points.geometry.attributes.position.needsUpdate = this.points.geometry.attributes.life.needsUpdate = true;
  }
}
