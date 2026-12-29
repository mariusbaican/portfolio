import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LENGTH, PACE, STOP_AT, at, height, wrap } from '../lib/track';
import { place, type Stop } from '../lib/timeline';
import { dome, shared, sky } from './look';
import { SITES, buildWorld } from './world';
import { Car, MINE, RIVALS, Rival, Smoke } from './car';
import { Room } from './pallow';

const $ = <T extends Element>(s: string) => document.querySelector<T>(s)!;
const root = document.documentElement, calm = matchMedia('(prefers-reduced-motion: reduce)').matches, mix = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;
const PALLOW = 2; // its place among the stops

async function run() {
  const canvas = $<HTMLCanvasElement>('#scene'), small = Math.min(innerWidth, innerHeight) < 700;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  let ratio = Math.min(devicePixelRatio, small ? 1.75 : 2);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  const lights = [...document.querySelectorAll('.lights i')], step = (n: number) => lights.forEach((l, i) => l.classList.toggle('on', i < n));
  step(1);
  const load = new GLTFLoader(), [carModel, treeModel] = await Promise.all([load.loadAsync('/models/car.glb'), load.loadAsync('/models/trees.glb'), document.fonts.load('900 40px "Anybody Variable"'), document.fonts.load('800 40px Gabarito')]);
  step(2); await new Promise((r) => setTimeout(r));

  const scene = new THREE.Scene(), haze = new THREE.Color(0xb9bda6), camera = new THREE.PerspectiveCamera(36, 1, 0.5, 900), sunDir = new THREE.Vector3(-0.52, 0.6, 0.62).normalize();
  const air = dome(haze); scene.add(air); scene.fog = new THREE.Fog(haze, 130, 620);
  scene.environment = sky(renderer, sunDir); scene.environmentIntensity = 0.62;
  const sun = new THREE.DirectionalLight(0xffdcae, 4.4), reach = small ? 62 : 95; sun.castShadow = true; sun.shadow.mapSize.setScalar(small ? 2048 : 4096); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.05; sun.shadow.radius = 2.2;
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 420 }); scene.add(sun, sun.target);
  const world = buildWorld(treeModel.scene, small); scene.add(world.group); step(3); await new Promise((r) => setTimeout(r));
  const me = new Car(carModel.scene, MINE, true), smoke = new Smoke(); me.lane = 2.7; scene.add(me.root, smoke.points);
  const rivals = (calm ? [] : RIVALS.slice(0, small ? 2 : 3)).map((l, i) => { const r = new Rival(carModel.scene, l, false); r.s = 330 + i * 470; scene.add(r.root); return r; });
  const room = new Room($('#pallow-room'), calm); await room.ready(); world.board.material.map = room.texture; world.board.material.needsUpdate = true; step(4);

  // --- how big things are on this screen
  const sections = [...document.querySelectorAll<HTMLElement>('[data-stop]')], places = [0, ...STOP_AT, LENGTH]; let stops: Stop[] = [], W = 0, H = 0, wide = true;
  const boardH = 17, frameBits: THREE.Mesh[] = [];
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.5, metalness: 0.5 });
  const measure = () => {
    W = innerWidth; H = innerHeight; wide = W / H > 0.95; renderer.setPixelRatio(ratio); renderer.setSize(W, H, false); camera.aspect = W / H; (smoke.points.material as THREE.ShaderMaterial).uniforms.px.value = H * ratio * 0.9;
    stops = sections.map((el, i) => { const top = el.getBoundingClientRect().top + scrollY; return { s: places[i], from: i ? top : 0, to: top + el.offsetHeight - H }; });
    room.measure();
    const bw = boardH * (room.el.offsetWidth / room.el.offsetHeight), y = boardH / 2 + 3.2; world.board.scale.set(bw, boardH, 1); world.board.position.set(0, y, 0);
    frameBits.splice(0).forEach((m) => { m.geometry.dispose(); m.removeFromParent(); });
    const bar = (w: number, h: number, d: number, x: number, yy: number, z: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMat); m.position.set(x, yy, z); m.castShadow = m.receiveShadow = true; world.frame.add(m); frameBits.push(m); };
    bar(bw + 0.8, boardH + 0.8, 0.7, 0, y, -0.4); for (const x of bw > 14 ? [-bw * 0.36, 0, bw * 0.36] : [-bw * 0.3, bw * 0.3]) { bar(0.6, 6, 0.6, x, 1, -0.6); bar(0.4, y + 2, 0.4, x, y / 2, -4.5); } for (const yy of [y - 5, y + 4]) bar(bw * 0.8, 0.25, 4, 0, yy, -2.5);
  };
  measure(); let lastW = innerWidth; addEventListener('resize', () => { if (innerWidth === lastW && small) return; lastW = innerWidth; measure(); jump(); });

  // --- where the camera wants to be
  type View = { eye: THREE.Vector3; look: THREE.Vector3; fov: number; shift: number }; const V3 = () => new THREE.Vector3();
  const chase: View = { eye: V3(), look: V3(), fov: 36, shift: 0 }, rest: View = { eye: V3(), look: V3(), fov: 36, shift: 1 }, now: View = { eye: V3(), look: V3(), fov: 36, shift: 1 };
  const follow = (s: number, speed: number) => {
    const back = wide ? 15.5 : 19, a = at(s - back), b = at(s + 11), c = at(s), lane = me.lane * 0.6;
    chase.eye.set(a.x - a.dz * lane, height(c.x, c.z) + (wide ? 7.6 : 10), a.z + a.dx * lane); chase.look.set(b.x - b.dz * lane, height(b.x, b.z) + 0.6, b.z + b.dx * lane); chase.fov = (wide ? 38 : 48) + speed * 9;
  };
  const settle = (i: number) => {
    rest.shift = i === 0 || i === places.length - 1 ? 0.8 : 1; rest.fov = wide ? 34 : 44;
    if (i === 0 || i === places.length - 1) { // on the grid, close to the car
      const p = me.root.position; rest.eye.set(p.x + (wide ? 8.4 : 10.5), p.y + (wide ? 2.15 : 3.6), p.z + (wide ? 5.2 : 6.4)); rest.look.set(p.x - 0.1, p.y + 0.55, p.z); return;
    }
    const s = SITES[i - 1];
    if (i === PALLOW) { // square on to the board, exactly as far away as fills the screen
      rest.shift = 0; rest.fov = 34; world.board.getWorldPosition(rest.look); rest.eye.copy(rest.look).addScaledVector(s.view, -boardH / 2 / Math.tan(THREE.MathUtils.degToRad(17))); return;
    }
    rest.look.set(s.cx, s.y + 1.5, s.cz).addScaledVector(s.inward, wide ? 12 : 9).addScaledVector(s.view, -1); rest.eye.copy(rest.look).addScaledVector(s.view, wide ? -46 : -54).addScaledVector(s.inward, wide ? -42 : -46); rest.eye.y += wide ? 33 : 40;
  };

  // --- scrolling
  let y = scrollY, place_ = place(stops, y), pointer = { x: 0, y: 0 }, look = { x: 0, y: 0 }, time = 0, last = 0, burn = 0, slow = 0, frames = 0, lap: { s: number; t: number; v: number } | null = null;
  const veil = $<HTMLElement>('.veil'), jump = () => { y = scrollY; me.s = place(stops, y).s; };
  const cut = (go: () => void) => { veil.classList.add('on'); setTimeout(() => { go(); jump(); veil.classList.remove('on'); }, 220); };
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') pointer = { x: e.clientX / W - 0.5, y: e.clientY / H - 0.5 }; }, { passive: true });
  document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
    const to = sections.findIndex((x) => x.id === a.hash.slice(1)); if (to < 0) return; e.preventDefault(); endLap(false); history.pushState(null, '', a.hash);
    cut(() => { scrollTo({ top: stops[to].from + 2, behavior: 'instant' }); sections[to].querySelector<HTMLElement>('h2,h1')?.focus({ preventScroll: true }); });
  }));

  // --- things to play with
  const ray = new THREE.Raycaster(), hit = (e: PointerEvent | MouseEvent) => { ray.setFromCamera(new THREE.Vector2((e.clientX / W) * 2 - 1, 1 - (e.clientY / H) * 2), camera); return ray.ray.distanceToPoint(me.root.position) < 2.4; };
  const rev = () => { burn = 1.5; me.shake = 1; shared.cheer.value = 1; };
  document.addEventListener('click', (e) => { if (!room.shown && !(e.target as Element).closest('a,button') && hit(e)) rev(); });
  document.addEventListener('pointermove', (e) => { document.body.style.cursor = !room.shown && e.pointerType === 'mouse' && hit(e) ? 'pointer' : ''; }, { passive: true });
  $('.rev').addEventListener('click', rev);
  const timer = $<HTMLElement>('.lap-time');
  const endLap = (back = true) => { if (!lap) return; lap = null; root.classList.remove('lapping'); if (back) cut(() => scrollTo({ top: 0, behavior: 'instant' })); };
  $('.again').addEventListener('click', () => { if (calm) return cut(() => scrollTo({ top: 0, behavior: 'instant' })); lap = { s: 0, t: 0, v: 0 }; me.s = 0; burn = 0.8; root.classList.add('lapping'); });
  for (const type of ['wheel', 'touchmove', 'keydown'] as const) addEventListener(type, () => { if (lap && lap.t > 0.6) endLap(); }, { passive: true });

  // --- the little map
  const dot = $<SVGCircleElement>('.map .dot'), done = [...document.querySelectorAll<SVGPathElement>('.map .done')], bounds = [0, STOP_AT[3] + 70, STOP_AT[5] + 90, LENGTH];
  const navLinks = [...document.querySelectorAll<HTMLAnchorElement>('.nav a[data-sector]')];
  let shownStop = -1;
  const chart = (s: number) => {
    const p = at(s); dot.setAttribute('cx', p.x.toFixed(1)); dot.setAttribute('cy', p.z.toFixed(1));
    done.forEach((d, i) => { d.style.strokeDashoffset = String(1 - clamp((s - bounds[i]) / (bounds[i + 1] - bounds[i]), 0, 1)); });
  };

  const eye = V3(), aim = V3(), focus = V3(), tmp = V3();
  const frame = (ms: number) => {
    requestAnimationFrame(frame); if (document.hidden) { last = ms; return; }
    const dt = Math.min((ms - last) / 1000, 0.05); last = ms; if (dt <= 0) return; if (!calm) time += dt; shared.time.value = time;
    // Drop some sharpness rather than smoothness when a computer can't keep up.
    if (++frames > 40) { slow = mix(slow, dt, 0.04); if (slow > 0.024 && ratio > 1) { ratio = Math.max(1, ratio - 0.25); slow = 0.012; frames = 0; renderer.setPixelRatio(ratio); renderer.setSize(W, H, false); } }
    let k: number, s: number;
    if (lap) {
      lap.t += dt; const want = PACE[Math.floor(wrap(lap.s))]; lap.v = Math.min(want, lap.v + (lap.t < 0.5 ? 6 : 26) * dt); lap.s += lap.v * dt; s = lap.s; k = Math.max(0, 1 - lap.t / 1.6, (lap.s - LENGTH + 40) / 40); k = clamp(k * k * (3 - 2 * k), 0, 1);
      place_ = { s, stop: lap.s > 200 ? places.length - 1 : 0, k }; timer.textContent = `0:${lap.t.toFixed(3).padStart(6, '0')}`;
      if (lap.s >= LENGTH) { shared.cheer.value = 1; lap = null; root.classList.remove('lapping'); scrollTo({ top: 0, behavior: 'instant' }); y = 0; me.s -= LENGTH; $('.best').textContent = `Lap time ${timer.textContent}`; s = 0; }
    } else {
      if (calm) { const i = stops.findIndex((q, j) => j === stops.length - 1 || scrollY < (q.to + stops[j + 1].from) / 2); if (i !== place_.stop) me.s = stops[i].s; place_ = { s: stops[i].s, stop: i, k: 1 }; }
      else { const d = scrollY - y; y = Math.abs(d) > 9000 ? scrollY : y + d * (1 - Math.exp(-dt * 5.5)); place_ = place(stops, y); }
      ({ s, k } = place_);
    }
    burn = Math.max(0, burn - dt); shared.cheer.value *= Math.exp(-dt * 0.7);
    me.update(s, dt, time, burn > 0 ? 38 : 0); rivals.forEach((r) => r.drive(dt, time));
    const braking = me.v > 22 && k > 0.02 && k < 0.6 && me.pitch < -0.004;
    if ((burn > 0 || braking || (lap && lap.t < 1.2)) && !calm) for (const w of me.wheels) if (!w.front || braking) { w.hub.getWorldPosition(tmp); tmp.y -= 0.3; smoke.puff(tmp, focus.set(0, 0, 0)); }
    smoke.update(dt);

    follow(s, clamp(Math.abs(me.v) / 90, 0, 1)); settle(place_.stop);
    now.eye.lerpVectors(chase.eye, rest.eye, k); now.look.lerpVectors(chase.look, rest.look, k); now.eye.y += Math.sin(k * Math.PI) * 4; now.fov = mix(chase.fov, rest.fov, k); now.shift = mix(0, rest.shift, k);
    look.x += (pointer.x - look.x) * (1 - Math.exp(-dt * 4)); look.y += (pointer.y - look.y) * (1 - Math.exp(-dt * 4));
    const flat = place_.stop === PALLOW ? k : 0, sway = calm ? 0 : 1 - flat; eye.copy(now.eye).sub(now.look);
    const far = eye.length(); eye.applyAxisAngle(THREE.Object3D.DEFAULT_UP, (-look.x * 0.22 + Math.sin(time * 0.23) * 0.02 * k) * sway); eye.y += (look.y * far * 0.09 + Math.sin(time * 0.31) * far * 0.006) * sway;
    camera.position.copy(now.look).add(eye); const buzz = (Math.abs(me.v) / 90) * 0.022 * (1 - k); camera.position.y += Math.sin(time * 37) * buzz; camera.position.y = Math.max(camera.position.y, height(camera.position.x, camera.position.z) + 1); camera.lookAt(now.look); camera.fov = now.fov;
    // Slide the picture aside to leave room for the words: right on wide screens, up on tall ones.
    camera.setViewOffset(W, H, wide ? -W * 0.235 * now.shift : 0, wide ? 0 : H * 0.23 * now.shift, W, H); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); air.position.copy(camera.position);
    aim.lerpVectors(me.root.position, now.look, k * 0.8); const texel = (reach * 2) / sun.shadow.mapSize.x * 8; aim.set(Math.round(aim.x / texel) * texel, Math.round(aim.y), Math.round(aim.z / texel) * texel); sun.target.position.copy(aim); sun.position.copy(aim).addScaledVector(sunDir, 200);

    room.align(camera, world.board, clamp((flat - 0.72) / 0.12, 0, 1)); room.step(dt); chart(s); root.style.setProperty('--k', k.toFixed(3)); root.classList.toggle('on-paper', flat > 0.8);
    const current = k > 0.55 ? place_.stop : -1;
    if (current !== shownStop) { shownStop = current; sections.forEach((el, i) => el.classList.toggle('here', i === current)); const sector = sections[place_.stop].dataset.sector ?? ''; navLinks.forEach((a) => (a.dataset.sector === sector ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'))); if (current === PALLOW) setTimeout(() => room.hop(), 350); }
    if (!room.covers) renderer.render(scene, camera);
  };
  if (location.hash) { const i = sections.findIndex((x) => x.id === location.hash.slice(1)); if (i > 0) scrollTo({ top: stops[i].from + 2, behavior: 'instant' }); }
  jump(); me.s = place(stops, y).s; await renderer.compileAsync(scene, camera); step(5);
  requestAnimationFrame((t) => { last = t - 16; frame(t); setTimeout(() => root.classList.add('ready'), 250); });
  if (import.meta.env.DEV) Object.assign(window, { debug: { renderer, me, room, scene, camera, stops, get slow() { return slow; }, get ratio() { return ratio; }, get stop() { return place_; }, get lap() { return lap; } } });
}

root.classList.add('three');
run().catch((e) => { console.error(e); root.classList.remove('three'); root.classList.add('ready', 'plain'); }); // no 3D: the page still reads as a page
