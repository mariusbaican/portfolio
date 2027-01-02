import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GATES, LENGTH, height, line, sectorAt } from '../lib/track';
import { place, type Stop } from '../lib/timeline';
import { Pace } from '../lib/pace';
import { BOARD, PALLOW, PLACES, lens, lift, room as standBack, shoot } from '../lib/camera';
import { SUN, dome, photographSites, shared, sky, sunlight, nearestFloods } from './look';
import { buildWorld } from './world';
import { Car, Smoke } from './car';
import { Room } from './pallow';
import { dress } from './sites';
import { Sound } from './sound';

const $ = <T extends Element>(s: string) => document.querySelector<T>(s)!;
const root = document.documentElement, calm = matchMedia('(prefers-reduced-motion: reduce)').matches, mix = THREE.MathUtils.lerp, glide = (t: number) => t * t * t * (t * (6 * t - 15) + 10), clamp = THREE.MathUtils.clamp;

async function run() {
  const canvas = $<HTMLCanvasElement>('#scene'), small = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 700; // a phone, not a short window on a laptop
  // Without a graphics chip the browser draws in software, at about one frame a second. The page with the still picture is better.
  // Some browsers refuse by themselves when asked; the others give it away in the name.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true }), gl = renderer.getContext();
  if (/swiftshader|llvmpipe|softpipe|basic render/i.test(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))) throw new Error('no graphics chip');
  const pace = new Pace(devicePixelRatio); let ratio = pace.step.ratio;
  renderer.debug.checkShaderErrors = import.meta.env.DEV; // checking makes the browser wait for every shader
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.CustomToneMapping; renderer.toneMappingExposure = 1.2; renderer.setClearColor(0, 1); /* leaves keep the canvas' own opacity, and the sky comes after them */
  // The five start lights show how far loading has got. They come on one at a time, then all go out and the lap is yours.
  const sound = new Sound($('.sound'), calm), panel = $<HTMLElement>('.start-lights'), lamps = [...panel.querySelectorAll('i')]; let lit = 0, due = 0, allOn = () => {}; const full = new Promise<void>((r) => { allOn = r; });
  const step = (n: number) => { due = n; }, tock = setInterval(() => { if (lit >= due) return; lamps[lit++].classList.add('on'); panel.setAttribute('aria-valuenow', String(lit)); sound.beep(); if (lit === 5) { clearInterval(tock); setTimeout(allOn, 260); } }, 90);
  step(1);
  const load = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), again = <T>(get: () => Promise<T>) => get().catch(() => new Promise((r) => setTimeout(r, 500)).then(get));
  // A picture that won't load leaves a plain colour behind; only the car is essential.
  // Unpacked away from the main thread, so the page doesn't freeze while it happens.
  // Not started any earlier, from the page's head: on a slow line that holds up this code, and nothing can be built without it.
  const file = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r; };
  const unpacked = async (url: string) => createImageBitmap(await (await file(url)).blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const packed = async (url: string) => new Response((await file(url)).body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  // The textures are handed out empty, so the world can be built while their pictures are still on the way.
  const arriving: Promise<unknown>[] = [], picture = (url: string, ...instead: number[]) => { const t = new THREE.Texture(); t.flipY = false; arriving.push(again(() => unpacked(url)).catch(() => new ImageData(new Uint8ClampedArray(instead), 1, 1)).then((i) => { t.image = i; t.needsUpdate = true; })); return t; }, font = (f: string) => document.fonts.load(f).catch(() => []);
  // What the first view can do without comes after it: until then the ground is smooth and every tree a flat one.
  const later: (() => Promise<unknown>)[] = [], better = (t: THREE.Texture, url: string) => later.push(async () => { const i = await again(() => unpacked(url)).catch(() => null); if (i) { t.dispose(); t.image = i; t.needsUpdate = true; } }), bump = (url: string) => { const t = new THREE.Texture<ImageData | ImageBitmap>(new ImageData(new Uint8ClampedArray([128, 128, 255, 255]), 1, 1)); t.flipY = false; t.needsUpdate = true; better(t, url); return t; };
  const treeCol = picture('/models/trees-s.webp', 0, 0, 0, 0), treeNor = picture('/models/trees-n-s.webp', 128, 128, 255, 255), adverts = picture('/models/adverts.webp', 32, 48, 79, 255), livery = picture('/models/livery.webp', 0, 0, 0, 255), car = again(() => packed('/models/car.bin').then((b) => load.parseAsync(b, ''))); car.catch(() => {}); // awaited below
  const scan = (name: string, grey: number) => { const map = picture(`/surfaces/${name}.webp`, grey, grey, grey, 255), bumps = bump(`/surfaces/${name}-n.webp`); map.colorSpace = THREE.SRGBColorSpace; for (const t of [map, bumps]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; } return { map, bumps }; };
  const surface = { asphalt: scan('asphalt', 33), grass: scan('grass', 96), gravel: scan('gravel', 133) };
  livery.anisotropy = 8; adverts.colorSpace = THREE.SRGBColorSpace; adverts.anisotropy = 8; await Promise.all([font('900 40px "Anybody Variable"'), font('800 40px Gabarito')]); step(2); await new Promise((r) => setTimeout(r));

  const scene = new THREE.Scene(), haze = new THREE.Color(0xb3bfca), camera = new THREE.PerspectiveCamera(36, 1, 0.5, 1500), sunDir = SUN;
  const heavens = picture('/surfaces/sky.webp', 90, 105, 125, 255); heavens.minFilter = THREE.LinearFilter; heavens.generateMipmaps = false; heavens.wrapS = THREE.RepeatWrapping; const air = dome(haze, heavens); scene.add(air); scene.fog = new THREE.Fog(haze, 0, 1000);
  scene.environmentIntensity = 0.95;
  const { sun, spot } = sunlight(sunDir, small); scene.add(sun, sun.target, spot, spot.target);
  const world = buildWorld(surface, treeCol, treeNor, adverts, sunDir, scene.fog as THREE.Fog, small, innerWidth / innerHeight > 0.95); scene.add(world.group);
  later.push(async () => { const [a, b] = await Promise.all(['cladding', 'cladding-n'].map((n) => again(async () => createImageBitmap(await (await file(`/surfaces/${n}.webp`)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })))); dress(a, b); });
  if (!small) later.push(async () => { // if this fails, the flat trees stay
    const [f, i] = await Promise.all([again(() => packed('/models/near-trees.bin')), again(() => unpacked('/models/foliage.webp'))]);
    const leaves = new THREE.Texture(i); leaves.flipY = false; leaves.needsUpdate = true; if (await world.plant(f, leaves, (o) => renderer.compileAsync(o, camera, scene))) drawShadows();
  }); if (!small) { better(treeCol, '/models/trees.webp'); better(treeNor, '/models/trees-n.webp'); } step(3); await new Promise((r) => setTimeout(r));
  const model = (await car).scene; world.sites[3]?.guest?.(new Car(model.clone(true), livery, { base: 0xf4d200, flash: 0x0d0e11, dark: 0x0d0e11, helmet: 0xe6e3da, ink: 0x0d0e11, trim: 0x0d0e11 })); const me = new Car(model, livery), smoke = new Smoke(); scene.add(me.root, smoke.points);
  const room = new Room($('#pallow-room'), calm); await room.ready(); world.board.material.map = room.texture; world.board.material.needsUpdate = true; step(4);

  // --- how big things are on this screen
  const sections = [...document.querySelectorAll<HTMLElement>('[data-stop]')]; let stops: Stop[] = [], tops: number[] = [], W = 0, H = 0, wide = true; // tops: where the words begin, from the top of the screen
  const boardH = BOARD.h, frameBits: THREE.Mesh[] = [];
  const backArt = document.createElement('canvas'); backArt.width = 1024; backArt.height = 512; { const c = backArt.getContext('2d')!; c.fillStyle = '#FFD65C'; c.fillRect(0, 0, 1024, 512); c.fillStyle = '#20234f'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '800 110px Gabarito, sans-serif'; c.fillText('Pallow', 512, 262, 940); }
  const backTex = new THREE.CanvasTexture(backArt); backTex.colorSpace = THREE.SRGBColorSpace; backTex.anisotropy = 8; const backMat = new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.7 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x6f5a44, roughness: 0.85 });
  const measure = () => {
    W = innerWidth; H = innerHeight; wide = W / H > 0.95; renderer.setPixelRatio(ratio); renderer.setSize(W, H, false); camera.aspect = W / H; (smoke.points.material as THREE.ShaderMaterial).uniforms.px.value = H * ratio * 0.9;
    stops = sections.map((el, i) => { const top = el.getBoundingClientRect().top + scrollY; return { s: PLACES[i], from: i ? top : 0, to: top + el.offsetHeight - H * (calm || i === sections.length - 1 ? 1 : 1.6) /* the words stay pinned 60vh longer than this, to fade where they are */, gate: el.classList.contains('opens') }; });
    room.measure(); tops = sections.map((el) => { const w = el.querySelector('.words'); return w ? w.getBoundingClientRect().top - w.parentElement!.getBoundingClientRect().top : H; });
    const bw = boardH * (room.el.offsetWidth / room.el.offsetHeight), y = BOARD.y; world.board.scale.set(bw, boardH, 1); world.board.position.set(0, y, 0);
    frameBits.splice(0).forEach((m) => { m.geometry.dispose(); m.removeFromParent(); });
    const bar = (w: number, h: number, d: number, x: number, yy: number, z: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMat); m.position.set(x, yy, z); m.castShadow = m.receiveShadow = true; world.frame.add(m); frameBits.push(m); };
    const w2 = Math.min(bw, boardH * 2), rear = new THREE.Mesh(new THREE.PlaneGeometry(w2, w2 / 2), backMat); rear.rotation.y = Math.PI; rear.position.set(0, y, -0.77); world.frame.add(rear); frameBits.push(rear);
    bar(bw + 0.8, boardH + 0.8, 0.7, 0, y, -0.4); for (const x of bw > 14 ? [-bw * 0.36, 0, bw * 0.36] : [-bw * 0.3, bw * 0.3]) { bar(0.6, 6, 0.6, x, 1, -0.6); bar(0.4, y + 2, 0.4, x, y / 2, -4.5); } for (const yy of [y - 5, y + 4]) bar(bw * 0.8, 0.25, 4, 0, yy, -2.5);
  };
  const drawShadows = () => { // everything but the car, once
    const fixed: THREE.Object3D[] = []; world.group.traverse((o) => { if (o.userData.casts ??= o.castShadow) { o.castShadow = true; fixed.push(o); } }); me.root.visible = false; world.thin();
    sun.shadow.needsUpdate = true; renderer.render(scene, camera); me.root.visible = true; for (const o of fixed) o.castShadow = false;
  };
  measure(); void document.fonts.ready.then(() => { measure(); }); let lastW = innerWidth; addEventListener('resize', () => { if (innerWidth === lastW && small) return; lastW = innerWidth;
    measure(); back(kept); jump(); drawShadows(); }); // stay at the same place on the lap
  // A place on the lap as a stop and how far on from it, which holds for any window size.
  const next = (j: number) => stops[j + 1]?.from ?? stops[j].from + 1, where = () => { const i = Math.max(0, stops.findLastIndex((q) => scrollY >= q.from)); return i + Math.min(0.999, (scrollY - stops[i].from) / (next(i) - stops[i].from)); };
  let kept = 0; // the last place seen before a resize: the browser may have moved the page by the time it tells us
  const back = (at: number) => { const i = clamp(Math.floor(at), 0, stops.length - 1); scrollTo({ top: stops[i].from + (at - i) * (next(i) - stops[i].from), behavior: 'instant' }); };
  addEventListener('pagehide', () => { try { sessionStorage.lap = scrollY > 40 ? where() : ''; } catch { /* private mode */ } });

  // --- scrolling
  let y = scrollY, place_ = place(stops, y), pointer = { x: 0, y: 0 }, look = { x: 0, y: 0 }, time = 0, last = 0, burn = 0, still = 0; const shown = { side: 0.8, lift: 0 };
  const jump = () => { y = scrollY; me.s = place(stops, y).s; };
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') pointer = { x: e.clientX / W - 0.5, y: e.clientY / H - 0.5 }; }, { passive: true });
  // Menu links fly there: up over the circuit, across, and down behind the car, so you see where you went.
  let flight: { t: number; time: number; rise: number; eye: THREE.Vector3; yaw: number; pitch: number; fov: number; side: number; lift: number; s: number; turn: number; tilt: number; v: THREE.Vector3 } | null = null; const seen = new THREE.Vector3(), speed = new THREE.Vector3();
  const veil = $<HTMLElement>('.veil'), heading = new THREE.Euler(0, 0, 0, 'YXZ');
  const go = (to: number, focus = true) => {
    const land = () => { scrollTo({ top: to ? stops[to].from + 2 : 0, behavior: 'instant' }); if (focus) sections[to].querySelector<HTMLElement>('h2,h1')?.focus({ preventScroll: true }); };
    if (to === place_.stop && place_.k > 0.98) return land();
    if (calm) { veil.classList.add('on'); setTimeout(() => { land(); jump(); veil.classList.remove('on'); }, 220); return; }
    heading.setFromQuaternion(camera.quaternion); const far = camera.position.distanceTo(shoot({ s: PLACES[to], stop: to, k: 1, out: false }, wide).eye);
    flight = { t: 0, time: clamp(1.1 + far / 330, 1.3, 2.4), rise: Math.min(far * 0.3, 95), tilt: Math.min(far / 100, 1) * (flight ? 0.1 : 0.22), turn: 0, v: flight ? speed.clone() : new THREE.Vector3(), eye: camera.position.clone(), yaw: heading.y, pitch: heading.x, fov: camera.fov, side: shown.side, lift: shown.lift, s: me.s + Math.round((PLACES[to] - me.s) / LENGTH) * LENGTH }; /* the short way round */ land(); y = scrollY;
  };
  document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
    const to = sections.findIndex((x) => x.id === a.hash.slice(1)); if (to < 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault(); if (location.hash !== a.hash) history.pushState(null, '', a.hash); go(to);
  }));
  document.addEventListener('focusin', (e) => { const el = e.target as HTMLElement, to = sections.findIndex((x) => x.contains(el)); if (to >= 0 && to !== place_.stop && el.matches('a:focus-visible, button:focus-visible')) go(to, false); }); // tabbing drives there too
  addEventListener('popstate', () => { const to = sections.findIndex((x) => x.id === location.hash.slice(1)); go(Math.max(0, to)); });
  history.scrollRestoration = 'manual';

  const V3 = () => new THREE.Vector3(), eye = V3(), focus = V3(), tmp = V3();
  // --- things to play with
  const ray = new THREE.Raycaster(), hit = (e: PointerEvent | MouseEvent) => { ray.setFromCamera(new THREE.Vector2((e.clientX / W) * 2 - 1, 1 - (e.clientY / H) * 2), camera); return ray.ray.distanceToPoint(me.root.position) < 2.4; };
  const rev = () => { burn = 2.6; sound.wake(); me.shake = 1; shared.cheer.value = 1; };
  // On the grid it is a proper start: five lights, then all out, then wheelspin.
  let starting = false, cues: ReturnType<typeof setTimeout>[] = [];
  const abort = () => { cues.forEach(clearTimeout); starting = false; panel.classList.add('out'); };
  const start = () => {
    if (starting || lit < 5) return; if (place_.stop || calm) return rev(); starting = true; sound.wake(); lamps.forEach((l) => l.classList.remove('on')); panel.classList.add('again'); panel.classList.remove('out');
    cues = lamps.map((l, i) => setTimeout(() => { l.classList.add('on'); sound.beep(); }, 350 + i * 420)); cues.push(setTimeout(() => { panel.classList.add('out'); sound.go(); rev(); starting = false; }, 2900));
  };
  document.addEventListener('click', (e) => { if (!room.shown && !(e.target as Element).closest('a,button') && hit(e)) start(); });
  document.addEventListener('pointermove', (e) => { document.body.style.cursor = !room.shown && e.pointerType === 'mouse' && (hit(e) || over(e)) ? (over(e)?.turn && !hit(e) ? (pull === null ? 'grab' : 'grabbing') : 'pointer') : ''; }, { passive: true });
  // Each corner's miniature: hover to aim, click to run it, drag sideways to turn the gears.
  const aim = new THREE.Vector3(); let aimed = false, pull: number | null = null;
  const mini = () => (!flight && place_.stop && place_.k > 0.75 ? world.sites[place_.stop - 1] : null) ?? null;
  const over = (e: PointerEvent | MouseEvent) => { const m = mini(); if (!m || (e.target as Element).closest('a,button')) return null; hit(e); return ray.ray.distanceToPoint(tmp.copy(m.group.position).setY(m.group.position.y + 5)) < 11 ? m : null; };
  document.addEventListener('pointerdown', (e) => { if (over(e)?.turn) pull = e.clientX; }); addEventListener('pointerup', () => { pull = null; }); addEventListener('pointercancel', () => { pull = null; });
  document.addEventListener('pointermove', (e) => { aimed = !!mini() && e.pointerType === 'mouse'; if (aimed) { hit(e); ray.ray.at(45, aim); } if (pull !== null) { mini()?.turn?.(e.clientX - pull); pull = e.clientX; } }, { passive: true });
  // Evening falls over the last sector; the button there turns it back. At Euronews the button cuts to the camera on the tower.
  let wish: boolean | null = null, live = false; const EURONEWS = 4, EVENING = 6, badge = $<HTMLElement>('.live'), say = (i: number, words: string) => { sections[i + 1].querySelector('.play')!.textContent = words; }, dark = () => !calm && (wish ?? place_.stop > EVENING);
  const onAir = (on: boolean) => { live = on; badge.classList.toggle('on', on); say(EURONEWS, on ? 'Cut the feed' : 'Go live'); };
  const play = (i: number, pressed = false) => {
    if (i === EVENING) { if (pressed) wish = !dark(); world.sites[i]!.play(dark()); return say(i, dark() ? 'Bring back the day' : 'Turn on the lights'); }
    if (i === EURONEWS && pressed) { onAir(!live); if (live) rev(); }
    const next = world.sites[i]?.play(); if (next) say(i, next);
  };
  const dayHaze = haze.clone(), dayFog = haze.clone(), duskHaze = new THREE.Color(0x3a3444), daySun = sun.color.clone(), moon = new THREE.Color(0x8c9cff); let dusk = -1; const overhead = new THREE.Vector3(-0.22, 1, 0.16).normalize();
  const evening = (n: number) => { if (n === dusk) return; dusk = shared.night.value = n; haze.copy(dayHaze).lerp(duskHaze, n); scene.fog!.color.copy(dayFog).lerp(duskHaze, n); sun.color.copy(daySun).lerp(moon, n); sun.intensity = mix(6.4, 0.35, n); scene.environmentIntensity = mix(0.95, 0.09, n); };
  document.addEventListener('click', (e) => { const m = !hit(e) && over(e); if (m) play(world.sites.indexOf(m), true); });
  sections.forEach((el, i) => el.querySelector('.play')?.addEventListener('click', () => play(i - 1, true)));
  $('.rev').addEventListener('click', start); if (calm) $('.go').textContent = 'Scroll to explore';

  // --- the little map
  const dot = $<SVGCircleElement>('.map .dot'), done = [...document.querySelectorAll<SVGPathElement>('.map .done')], bounds = [0, GATES[1], GATES[2], LENGTH], cards = [...document.querySelectorAll<HTMLElement>('.card')];
  const bars = [...document.querySelectorAll<HTMLElement>('.bars b')], speedo = $<HTMLElement>('.dash b');
  const navLinks = [...document.querySelectorAll<HTMLAnchorElement>('.nav a[data-sector]')];
  let shownStop = -1, shownCard = -1, shownSector = '-';
  const chart = (s: number) => {
    const p = line(s); dot.setAttribute('cx', p.x.toFixed(1)); dot.setAttribute('cy', p.z.toFixed(1));
    done.forEach((d, i) => { d.style.strokeDashoffset = String(1 - clamp((s - bounds[i]) / (bounds[i + 1] - bounds[i]), 0, 1)); });
    bars.forEach((b, i) => { b.style.transform = `scaleX(${clamp((s - PLACES[i]) / (PLACES[i + 1] - PLACES[i]), 0, 1).toFixed(3)})`; }); // one bar for each stop
    // the car covers the lap faster than a real one would, so its top speed reads as 336 km/h
    const v = String(Math.round(Math.abs(me.v) * 2.4)); if (v !== speedo.textContent) speedo.textContent = v;
  };

  let now = shoot(place_, wide);
  const frame = (ms: number) => {
    requestAnimationFrame(frame); if (document.hidden) { last = ms; return; }
    const gap = (ms - last) / 1000, dt = Math.min(gap, 0.05); last = ms; if (dt <= 0) return; if (!calm) time += dt; shared.time.value = time;
    if (innerWidth === W) kept = where();
    if (pace.frame(gap)) { const { ratio: r, light } = pace.step; world.lighten(light); if (r !== ratio) { ratio = r; renderer.setPixelRatio(ratio); renderer.setSize(W, H, false); (smoke.points.material as THREE.ShaderMaterial).uniforms.px.value = H * ratio * 0.9; } }
    if (calm) { const i = stops.findIndex((q, j) => j === stops.length - 1 || scrollY < (q.to + stops[j + 1].from) / 2); if (i !== place_.stop) me.s = stops[i].s; place_ = { s: stops[i].s, stop: i, k: 1, out: false }; }
    else { y += (scrollY - y) * (1 - Math.exp(-dt * 5.5)); place_ = place(stops, y); }
    const { s, k } = place_; let fly = 1; // 1 once landed
    if (flight) { flight.t += dt / flight.time; if (flight.t >= 1) { flight = null; me.s = s; } else fly = flight.t; }
    if (starting && (flight || place_.stop || k < 0.97)) abort();
    burn = Math.max(0, burn - dt); shared.cheer.value *= Math.exp(-dt * 0.7);
    me.update(flight ? mix(flight.s, s, glide(clamp(fly * 1.25, 0, 1))) : s, dt, time, burn > 0 ? 38 : 0);
    if (me.v > 6 && me.s > LENGTH - 75 && me.s < LENGTH - 1) shared.cheer.value = Math.min(1, shared.cheer.value + dt * 3); // the stands rise as the lap is finished
    const braking = !flight && me.v > 22 && k > 0.02 && k < 0.6 && me.pitch < -0.004;
    if ((burn > 0 || braking) && !calm) for (const w of me.wheels) if (!w.front || braking) { w.hub.getWorldPosition(tmp); tmp.y -= 0.3; for (let j = 0; j < (burn > 0 ? 4 : 2); j++) { const back = Math.random() * me.v * dt, p = line(me.s); smoke.puff(focus.set(tmp.x - p.dx * back, tmp.y, tmp.z - p.dz * back), burn > 0 ? 9 : 0, p.dx, p.dz); } }
    smoke.update(dt); sound.update(burn > 0);

    shared.rush.value = clamp((Math.abs(me.v) - 12) / 60, 0, 1);
    now = shoot(place_, wide, clamp(Math.abs(me.v) / 90, 0, 1));
    look.x += (pointer.x - look.x) * (1 - Math.exp(-dt * 4)); look.y += (pointer.y - look.y) * (1 - Math.exp(-dt * 4));
    const flat = place_.stop === PALLOW ? k * clamp((fly - 0.9) / 0.1, 0, 1) : 0, sway = calm ? 0 : 1 - flat; eye.copy(now.eye).sub(now.look);
    const far = eye.length(); eye.applyAxisAngle(THREE.Object3D.DEFAULT_UP, (-look.x * 0.22 + Math.sin(time * 0.23) * 0.02 * k) * sway); eye.y += (look.y * far * 0.09 + Math.sin(time * 0.31) * far * 0.006) * sway;
    camera.position.copy(now.look).add(eye); const buzz = (Math.abs(me.v) / 90) * 0.022 * (1 - k); camera.position.y += Math.sin(time * 37) * buzz; camera.position.y = Math.max(camera.position.y, height(camera.position.x, camera.position.z) + 1); camera.lookAt(now.look); camera.fov = lens(now, W / H, wide ? 1 : standBack(place_.stop, place_.k, tops[place_.stop] / H, (calm ? 113 : 92) / H)); shown.side = now.side; shown.lift = lift(place_.stop, place_.k, tops[place_.stop] / H, (calm ? 113 : 92) / H, wide);
    if (flight) {
      const e = glide(fly), arc = Math.sin(e * Math.PI); heading.setFromQuaternion(camera.quaternion); const raw = heading.y - flight.yaw - flight.turn, turn = (flight.turn += Math.atan2(Math.sin(raw), Math.cos(raw))); // keeps turning the way it began, even past half a circle
      heading.set(mix(flight.pitch, heading.x, e) - arc * flight.tilt, flight.yaw + turn * e, 0); camera.quaternion.setFromEuler(heading);
      camera.position.lerpVectors(flight.eye, camera.position, e).y += arc * flight.rise; camera.position.addScaledVector(flight.v, flight.time * fly * (1 - fly) ** 3); /* carries on from a flight it interrupts */ camera.fov = mix(flight.fov, camera.fov, e) + arc * 8; shown.side = mix(flight.side, now.side, e); shown.lift = mix(flight.lift, shown.lift, e);
    }
    if (live && (flight || place_.stop !== EURONEWS + 1 || k < 0.9)) onAir(false);
    if (live) { world.sites[EURONEWS]!.lens!(camera.position); camera.lookAt(tmp.copy(me.root.position).setY(me.root.position.y + 0.6)); camera.translateZ(-2.4); camera.rotateY(-look.x * 0.2); camera.rotateX(-look.y * 0.14); camera.fov = wide ? 25 : 34; }
    if (place_.stop <= EVENING) wish = null; { const to = dark() ? 1 : 0, n = shared.night.value; evening(Math.abs(to - n) < 0.004 ? to : n + (to - n) * (1 - Math.exp(-dt * 1.1))); if (n > 0) nearestFloods(tmp.copy(camera.position).lerp(now.look, 0.7)); }
    // Slide the picture aside to leave room for the words: right on wide screens, up on tall ones.
    camera.setViewOffset(W, H, wide ? -W * 0.2 * shown.side : 0, H * shown.lift, W, H); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); air.position.copy(camera.position);
    spot.target.position.copy(me.root.position); spot.position.copy(me.root.position).addScaledVector(tmp.copy(sunDir).lerp(overhead, shared.night.value).normalize(), 30);
    still = Math.abs(me.v) < 0.02 && burn <= 0 && !flight ? still + 1 : 0; spot.shadow.autoUpdate = still < 40 || (shared.night.value > 0 && shared.night.value < 1); // a parked car's shadow doesn't change

    room.align(camera, world.board, clamp((flat - 0.72) / 0.12, 0, 1)); room.step(dt); chart(me.s); const words = k * clamp((fly - 0.7) / 0.3, 0, 1); root.classList.toggle('on-paper', flat > 0.92);
    const current = words > (place_.out ? 0.985 : 0.55) ? place_.stop : -1;
    if (current !== shownStop) { shownStop = current; sections.forEach((el, i) => el.classList.toggle('here', i === current)); if (current >= 0) history.replaceState(null, '', current ? `#${sections[current].id}` : location.pathname); if (!calm && current > 0) play(current - 1); if (current === PALLOW) setTimeout(() => room.hop(), 350); }
    // The sector's title, while the car goes under its bridge. Backing up brings back the sector before.
    const gate = flight || calm || k > 0.6 ? -1 : GATES.findIndex((g) => me.s > g - 58 && me.s < g + 34), name = gate < 0 ? -1 : me.v < -4 || (shownCard === gate - 1 && me.v < 1) ? gate - 1 : gate; if (name !== shownCard) { shownCard = name; cards.forEach((c, i) => c.classList.toggle('on', i === name)); }
    root.dataset.lap = String(sectorAt(me.s));
    const sector = sections[place_.stop].dataset.sector ?? ''; if (sector !== shownSector) { shownSector = sector; navLinks.forEach((a) => (a.dataset.sector === sector ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'))); }
    const m = world.sites[place_.stop - 1]; if (m && !calm) m.tick(dt, time, place_.stop === 5 ? (aimed && !live ? aim : me.root.position) : null);
    speed.subVectors(camera.position, seen).divideScalar(dt); seen.copy(camera.position);
    if (!room.covers) { world.thin(camera); world.follow(camera); renderer.render(scene, camera); }
  };
  let left = 0; try { if ((performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming)?.type !== 'navigate') left = Number(sessionStorage.lap) || 0; } catch { /* private mode */ }
  if (left) back(left); else if (location.hash) { const i = sections.findIndex((x) => x.id === location.hash.slice(1)); if (i > 0) scrollTo({ top: stops[i].from + 2, behavior: 'instant' }); }
  await Promise.all(arriving); scene.environment = sky(renderer, heavens); world.bake(renderer); jump(); me.s = place(stops, y).s; photographSites(renderer, world.sites.flatMap((m) => (m ? [m.group] : []))); await renderer.compileAsync(scene, camera); drawShadows(); step(5);
  void later.reduce((before, get) => before.then(get).catch(() => {}), Promise.resolve<unknown>(null)); // one at a time, so no frame has to take in two
  requestAnimationFrame((t) => { last = t - 16; frame(t); root.classList.add('ready'); });
  void full.then(() => { panel.classList.add('out'); sound.go(); panel.removeAttribute('role'); panel.setAttribute('aria-hidden', 'true'); }); // the lights go out over the live picture
  if (import.meta.env.DEV) Object.assign(window, { debug: { sound, world, renderer, me, room, scene, camera, stops, pace, get ratio() { return ratio; }, get stop() { return place_; }, get flight() { return flight; } } });
}

root.classList.add('three');
run().catch((e) => { console.error(e); root.classList.remove('three'); root.classList.add('ready', 'plain'); }); // no 3D: the page still reads as a page
