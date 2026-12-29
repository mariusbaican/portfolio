import * as THREE from 'three';
import { HALF, PACE, at, curve, height, wrap } from '../lib/track';
import { live } from './look';

type Livery = { base: number; flash: number; dark: number; helmet: number };
export const MINE: Livery = { base: 0xf3efe4, flash: 0xe5330f, dark: 0x101216, helmet: 0xffc21a };
export const RIVALS: Livery[] = [{ base: 0x12325e, flash: 0xf2c230, dark: 0x0c0d10, helmet: 0xf4efe2 }, { base: 0x0f5a49, flash: 0xe9e4d8, dark: 0x0c0d10, helmet: 0xe5330f }, { base: 0x1b1c20, flash: 0xb9c0c8, dark: 0x0c0d10, helmet: 0x58a6d6 }];

const letters = () => {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d')!;
  x.fillStyle = '#fff'; x.font = 'italic 900 190px "Anybody Variable", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('MB', 256, 138);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
};
let mark: THREE.Texture;
const weave = (() => { const d = new Uint8Array(16 * 4); for (let i = 0; i < 16; i++) { const v = ((i % 4) + (i >> 2)) % 4 < 2 ? 255 : 120; d.set([v, v, v, 255], i * 4); } return d; })();

export class Car {
  root = new THREE.Group();
  body: THREE.Object3D;
  wheels: { hub: THREE.Object3D; spin: THREE.Object3D; front: boolean }[] = [];
  s = 0; v = 0; lane = 0; roll = 0; pitch = 0; steer = 0; shake = 0;
  private turn = 0;
  private lamp: THREE.MeshStandardMaterial;

  constructor(model: THREE.Group, livery: Livery, own: boolean) {
    mark ??= letters();
    const carbonMap = new THREE.DataTexture(weave, 4, 4); carbonMap.wrapS = carbonMap.wrapT = THREE.RepeatWrapping; carbonMap.needsUpdate = true;
    const paint = live(new THREE.MeshPhysicalMaterial({ roughness: 0.38, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.1 }), {
      uniforms: { uBase: { value: new THREE.Color(livery.base) }, uFlash: { value: new THREE.Color(livery.flash) }, uDark: { value: new THREE.Color(livery.dark) }, uMark: { value: mark }, uOwn: { value: own ? 1 : 0 } },
      vertexHead: 'varying vec3 vO; varying vec3 vNo;', vertex: 'vO = position; vNo = normal;',
      fragmentHead: 'varying vec3 vO; varying vec3 vNo; uniform vec3 uBase, uFlash, uDark; uniform sampler2D uMark; uniform float uOwn; float edge( float d ) { return clamp( .5 - d / max( fwidth( d ), 1e-5 ), 0., 1. ); }',
      colour: `{ float x = vO.x, y = vO.y, z = abs( vO.z ); vec3 c = uBase;
        c = mix( c, uFlash, edge( 1.75 - x ) );                                  // nose
        c = mix( c, uDark, edge( abs( x - 1.66 ) - .035 ) * edge( z - .4 ) );
        c = mix( c, uFlash, edge( y - .60 - ( x + .3 ) * .24 ) * edge( x + .95 + ( y - .4 ) * .9 ) * edge( z - .7 ) ); // tail
        c = mix( c, uDark, edge( abs( x + .90 + ( y - .4 ) * .9 ) - .022 ) * edge( y - .60 - ( x + .3 ) * .24 ) );
        c = mix( c, uFlash, edge( .80 - y ) * edge( -.62 - x ) * edge( z - .3 ) );
        c = mix( c, uDark, edge( y - .235 + ( x - .4 ) * .02 ) * edge( z - .85 ) );
        if ( z > .52 && x < .35 && x > -.75 ) { vec2 uv = vec2( ( vO.z > 0. ? 1. : -1. ) * ( x + .20 ) / .62 + .5, ( y - .27 ) / .31 ); float m = texture2D( uMark, uv ).a; if ( uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1. ) c = mix( c, uDark, m * uOwn ); }
        diffuseColor.rgb = c; }`,
    });
    const M: Record<string, THREE.MeshStandardMaterial> = {
      paint, accent: live(new THREE.MeshPhysicalMaterial({ color: livery.flash, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 })),
      carbon: live(new THREE.MeshPhysicalMaterial({ color: 0x111215, roughness: 0.5, clearcoat: 0.4, clearcoatRoughness: 0.15 }), { uniforms: { uWeave: { value: carbonMap } }, vertexHead: 'varying vec3 vO;', vertex: 'vO = position;', fragmentHead: 'varying vec3 vO; uniform sampler2D uWeave;', colour: 'diffuseColor.rgb *= .55 + .7 * texture2D( uWeave, vec2( vO.x + vO.y, vO.z + vO.y ) * 9. ).r;' }),
      rubber: live(new THREE.MeshStandardMaterial({ color: 0x17171a, roughness: 0.78 })), band: live(new THREE.MeshStandardMaterial({ color: 0xffc21a, roughness: 0.6, side: THREE.DoubleSide })),
      cover: live(new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.35, metalness: 0.7, side: THREE.DoubleSide })), metal: live(new THREE.MeshStandardMaterial({ color: 0x8d9199, roughness: 0.3, metalness: 0.9 })),
      halo: live(new THREE.MeshPhysicalMaterial({ color: 0x15171b, roughness: 0.3, clearcoat: 1 })), pad: live(new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.9 })), dark: live(new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.9, side: THREE.DoubleSide })),
      helmet: live(new THREE.MeshPhysicalMaterial({ color: livery.helmet, roughness: 0.25, clearcoat: 1 })), visor: live(new THREE.MeshPhysicalMaterial({ color: 0x0b0d14, roughness: 0.05, metalness: 0.6, clearcoat: 1, side: THREE.DoubleSide })), suit: live(new THREE.MeshStandardMaterial({ color: livery.dark, roughness: 0.9 })),
      light: live(new THREE.MeshStandardMaterial({ color: 0x400500, emissive: 0xff1800, emissiveIntensity: 0.4 })),
    };
    this.lamp = M.light;
    const m = model.clone(true);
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
    const p = at(s), x = p.x - p.dz * this.lane, z = p.z + p.dx * this.lane, k = curve(s + 3), ease = 1 - Math.exp(-dt * 9);
    this.steer += (THREE.MathUtils.clamp(-Math.atan(3.5 * k * 1.6), -0.4, 0.4) - this.steer) * ease;
    this.roll += (THREE.MathUtils.clamp(k * v * v * 0.0011, -0.035, 0.035) - this.roll) * ease;
    this.pitch += (THREE.MathUtils.clamp(a * 0.0007, -0.028, 0.02) - this.pitch) * ease;
    this.lamp.emissiveIntensity = a < -8 ? 6 : 0.5;
    const yaw = -Math.atan2(p.dz, p.dx), y = height(x, z) + 0.075, ahead = height(x + p.dx * 1.7, z + p.dz * 1.7), behind = height(x - p.dx * 1.7, z - p.dz * 1.7);
    this.root.position.set(x, y, z); this.root.rotation.set(0, yaw, Math.atan2(ahead - behind, 3.4), 'YXZ');
    this.shake *= Math.exp(-dt * 3);
    const buzz = 0.0016 + Math.min(Math.abs(v) / 74, 1) * 0.005 + this.shake * 0.012;
    this.body.rotation.set(this.roll + Math.sin(time * 61) * buzz * 0.35, 0, this.pitch + Math.sin(time * 47) * buzz * 0.25); this.body.position.y = Math.sin(time * 53) * buzz;
    this.turn -= (ds + spin * dt) / 0.345;
    for (const w of this.wheels) { w.spin.rotation.z = w.front ? this.turn + (spin * time) / 0.345 : this.turn; if (w.front) w.hub.rotation.y = this.steer; }
    if (spin) for (const w of this.wheels) if (w.front) w.spin.rotation.z = -s / 0.345;
  }
}

/** The other cars: they lap by themselves on the far side of the road, so something always moves. */
export class Rival extends Car {
  drive(dt: number, time: number) { const s = this.s; this.lane = -HALF * 0.48; this.update(s + PACE[Math.floor(wrap(s))] * dt, dt, time); if (this.s > PACE.length) this.s -= PACE.length; }
}

/** Tyre smoke: soft puffs that grow, drift and fade. */
export class Smoke {
  points: THREE.Points; private n = 160; private i = 0; private life = new Float32Array(this.n); private vel = new Float32Array(this.n * 3); private pos = new Float32Array(this.n * 3);
  constructor() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('life', new THREE.BufferAttribute(this.life, 1));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { px: { value: 900 } },
      vertexShader: 'attribute float life; varying float l; uniform float px; void main() { l = life; vec4 p = modelViewMatrix * vec4( position, 1. ); gl_Position = projectionMatrix * p; gl_PointSize = l > 0. ? px * ( .5 + ( 1. - l ) * 2.6 ) / -p.z : 0.; }',
      fragmentShader: 'varying float l; void main() { float d = length( gl_PointCoord - .5 ) * 2.; gl_FragColor = vec4( .92, .90, .86, smoothstep( 1., .1, d ) * l * l * .34 ); }' }));
    this.points.frustumCulled = false;
  }
  puff(at: THREE.Vector3, push: THREE.Vector3) {
    const i = (this.i = (this.i + 1) % this.n); this.life[i] = 1;
    this.pos.set([at.x + (Math.random() - 0.5) * 0.4, at.y + 0.15, at.z + (Math.random() - 0.5) * 0.4], i * 3); this.vel.set([push.x + (Math.random() - 0.5) * 1.4, 0.9 + Math.random(), push.z + (Math.random() - 0.5) * 1.4], i * 3);
  }
  update(dt: number) {
    for (let i = 0; i < this.n; i++) if (this.life[i] > 0) { this.life[i] = Math.max(0, this.life[i] - dt * 0.75); for (let k = 0; k < 3; k++) this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt; }
    this.points.geometry.attributes.position.needsUpdate = this.points.geometry.attributes.life.needsUpdate = true;
  }
}
