"""The solid trees that stand near the track: public/models/foliage.webp (leafy twigs, a fir branch and bark, photographed from Poly Haven's CC0 scans) and near-trees.bin (trunks, branches and leaf cards).
They grow from the same skeletons as the far trees in tools/trees.py, so both have the same shape. Needs the scans in film/assets (fetched by film/fetch.py on the "film" branch).
Run: Blender -b --factory-startup --disable-autoexec --python tools/foliage.py -- <folder for the picture>  then  node tools/foliage.mjs <that folder>"""
import bpy, gzip, math, os, random, struct, sys
import numpy as np
from mathutils import Vector, Matrix, noise
HERE = os.path.dirname(os.path.abspath(__file__)); TMP = sys.argv[sys.argv.index('--') + 1]; SCANS = os.path.join(HERE, '..', 'film', 'assets')
source = open(os.path.join(HERE, 'trees.py')).read(); sys.argv = ['x', '--', '64', '1', TMP]; exec(source[:source.index("sc.render.engine = 'CYCLES'")])  # skeleton() and PAL; also starts from an empty scene

# --- the picture: four squares, each lit evenly, with a see-through background
CELLS = 512; r = sc.render; r.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 0; sc.cycles.transparent_max_bounces = 64; r.film_transparent = True; r.resolution_x = r.resolution_y = CELLS
sc.view_settings.view_transform = 'Raw'; r.image_settings.file_format = 'OPEN_EXR'; r.image_settings.color_mode = 'RGBA'
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.type = 'ORTHO'; cam.location = (0, 0, 20); sc.collection.objects.link(cam); sc.camera = cam
def scan(key, *names):
    with bpy.data.libraries.load(os.path.join(SCANS, key, key + '.blend')) as (src, dst): dst.objects = [n for n in src.objects if n in names]
    return sorted(dst.objects, key=lambda o: names.index(o.name.split('.')[0]))
def flat(key, diff, alpha):
    """Only the scan's own colour, darker the deeper it lies in the bunch."""
    m = bpy.data.materials.new(diff); m.use_nodes = True; t = m.node_tree; N, L = t.nodes, t.links; N.clear(); tex = lambda f, c: (lambda n: (setattr(n, 'image', bpy.data.images.load(os.path.join(SCANS, key, 'textures', f))), setattr(n.image.colorspace_settings, 'name', c), n)[2])(N.new('ShaderNodeTexImage'))
    a, em, mixer, clear, out, info, mul = tex(diff, 'sRGB'), N.new('ShaderNodeEmission'), N.new('ShaderNodeMixShader'), N.new('ShaderNodeBsdfTransparent'), N.new('ShaderNodeOutputMaterial'), N.new('ShaderNodeObjectInfo'), N.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = 1
    L.new(a.outputs[0], mul.inputs[6]); L.new(info.outputs['Color'], mul.inputs[7]); L.new(mul.outputs[2], em.inputs[0]); L.new(clear.outputs[0], mixer.inputs[1]); L.new(em.outputs[0], mixer.inputs[2]); L.new(mixer.outputs[0], out.inputs[0])
    if alpha: L.new(tex(alpha, 'Non-Color').outputs[0], mixer.inputs[0])
    else: mixer.inputs[0].default_value = 1
    return m
def shoot(n, width): cam.data.ortho_scale = width; r.filepath = os.path.join(TMP, f'leaf-{n}.exr'); bpy.ops.render.render(write_still=True); [bpy.data.objects.remove(o) for o in list(sc.collection.objects) if o is not cam]
def bunch(n, key, kinds, mats, count, seed, wide):
    rnd = random.Random(seed); src = scan(key, *kinds)
    for o in src:
        for i, s in enumerate(o.material_slots): o.data.materials[i] = next((m for k, m in mats.items() if k in s.name), list(mats.values())[0])
    for i in range(count):
        o = bpy.data.objects.new('leaf', rnd.choice(src).data); a = i * 2.39996; d = .23 * wide * math.sqrt((i + .5) / count) * rnd.uniform(.8, 1.12) - .14; k = 1 - i / count; o.location = (math.cos(a) * d, math.sin(a) * d, k * 3); sc.collection.objects.link(o)  # the middle lies on top
        o.rotation_euler = (rnd.uniform(-.6, .6), rnd.uniform(-.6, .6), a - math.pi / 2 + rnd.uniform(-.7, .7)); o.scale = (rnd.uniform(.95, 1.25),) * 3; v = (.38 + .62 * k ** .8) * rnd.uniform(.85, 1.15); o.color = (v, v, v, 1)
    shoot(n, wide)
small = {'leaves': flat('tree_small_02', 'tree_small_02_leaves_diff_1k.png', 'tree_small_02_leaves_alpha_1k.png')}; names = [f'tree_small_02_leaves_{k}_LOD1' for k in 'abc']
bunch(0, 'tree_small_02', names, small, 46, 3, 1.25); bunch(1, 'tree_small_02', names, small, 34, 8, 1.35)
fir = scan('fir_tree_01', 'fir_tree_01_twig_main_a_LOD1'); o = fir[0]; o.data.materials[0] = flat('fir_tree_01', 'fir_tree_01_twig_diff_1k.png', 'fir_tree_01_twig_alpha_1k.png'); sc.collection.objects.link(o); o.location = o.rotation_euler = (0, 0, 0); o.color = (1, 1, 1, 1)
bpy.context.view_layer.update(); box = [o.matrix_world @ Vector(c) for c in o.bound_box]; lo, hi = [Vector([f(v[i] for v in box) for i in range(3)]) for f in (min, max)]; o.location = -(lo + hi) / 2; span = max(hi.x - lo.x, hi.y - lo.y); print('fir branch', [round(v, 2) for v in (*lo, *hi)]); shoot(2, span * 1.03)
me = bpy.data.meshes.new('bark'); me.from_pydata([(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)], [], [(0, 1, 2, 3)]); uv = me.uv_layers.new(); [setattr(uv.data[i], 'uv', q) for i, q in enumerate(((0, 0), (1, 0), (1, 1), (0, 1)))]; o = bpy.data.objects.new('bark', me); me.materials.append(flat('fir_tree_01', 'fir_tree_01_bark_diff_1k.png', None)); sc.collection.objects.link(o); shoot(3, 2)

# --- the trees
WOOD = {'oak': (.115, .088, .064), 'ash': (.14, .115, .088), 'poplar': (.17, .155, .13), 'pine': (.10, .068, .048)}; CARDS = {'oak': 820, 'ash': 760, 'poplar': 420}; out = []
for kind, seed in (('oak', 5), ('ash', 21), ('poplar', 11), ('pine', 14)):
    rnd = random.Random(seed); B, tips = skeleton(kind, rnd); rnd = random.Random(seed + 100); V, N_, U, T, F = [], [], [], [], []
    def quad(ps, ns, cell, tone, uv=((0, 0), (1, 0), (1, 1), (0, 1))):
        k = len(V); V.extend(ps); N_.extend(ns); U.extend([((cell % 2 + .01 + .98 * a) / 2, (cell // 2 + .01 + .98 * b) / 2) for a, b in uv]); T.extend(tone if isinstance(tone[0], tuple) else [tone] * 4); F.extend([(k, k + 1, k + 2), (k, k + 2, k + 3)])
    for a, b, r0, r1 in B:  # wood; twigs too thin to see are left to the leaf cards
        if r0 < .042: continue
        d = (b - a).normalized(); s = d.orthogonal().normalized(); u = d.cross(s); n = 7 if r0 > .1 else 4 if r0 > .05 else 3
        for i in range(n):
            c0, c1 = [s * math.cos(math.tau * (i + j) / n) + u * math.sin(math.tau * (i + j) / n) for j in (0, 1)]; dark = .55 + .45 * min(1, a.z / 2.5) if a.z < 2.5 else .72; quad([a + c0 * r0, a + c1 * r0, b + c1 * r1, b + c0 * r1], [c0, c1, c1, c0], 3, tuple(c * dark for c in WOOD[kind]), ((i / n, 0), ((i + 1) / n, 0), ((i + 1) / n, 1), (i / n, 1)))
    if kind == 'pine':
        for i, (p, e, *_ ) in enumerate(B[24:]):
            d = (e - p); L_ = d.length; d.normalize(); side = Vector((-d.y, d.x, 0)).normalized(); base = Vector(PAL[kind][i % 3]) * rnd.uniform(.8, 1.25)
            for turn in ((rnd.uniform(-.35, .1)), (rnd.uniform(.75, 1.1) * rnd.choice((-1, 1)))):
                s = (Matrix.Rotation(turn, 3, d) @ side); w = max(.42, L_ * .62); q, z = p + d * L_ * .02, e + d * .32 - Vector((0, 0, .10 * L_)); up = Vector((d.x * .75, d.y * .75, .75)).normalized(); inner, outer_ = tuple(base * .42), tuple(base * 1.12)
                quad([q - s * w, q + s * w, z + s * w, z - s * w], [up, up, (up + d * .5).normalized(), (up + d * .5).normalized()], 2, [inner, inner, outer_, outer_])
        quad([Vector((-.3, 0, 8.5)), Vector((.3, 0, 8.5)), Vector((.3, 0, 9.7)), Vector((-.3, 0, 9.7))], [Vector((0, 0, 1))] * 4, 2, tuple(PAL[kind][1])); quad([Vector((0, -.3, 8.5)), Vector((0, .3, 8.5)), Vector((0, .3, 9.7)), Vector((0, -.3, 9.7))], [Vector((0, 0, 1))] * 4, 2, tuple(PAL[kind][1]))
    else:
        pts = [t[0] for t in tips]; mid = sum(pts, Vector()) / len(pts); rad = max((p - mid).length for p in pts); order = list(range(len(pts))); rnd.shuffle(order); chosen, gap = [], .5
        while len(chosen) < min(CARDS[kind], len(pts)) and gap > .05:  # spread evenly through the crown
            for i in order:
                if len(chosen) >= CARDS[kind]: break
                if all((pts[i] - pts[j]).length > gap for j in chosen): chosen.append(i)
            gap *= .82
        for i in chosen:
            p = pts[i]; heart = Vector((0, 0, p.z - .3)) if kind == 'poplar' else mid - Vector((0, 0, .6)); o_ = p - heart; deep = min(1, o_.length / (rad * (.32 if kind == 'poplar' else .95))); o_ = o_.normalized() if o_.length > .01 else Vector((0, 0, 1))
            f = (o_ + Vector([rnd.gauss(0, .55) for _ in range(3)]) + Vector((0, 0, .25))).normalized(); s = f.orthogonal().normalized(); s.rotate(Matrix.Rotation(rnd.uniform(0, math.tau), 3, f)); u = f.cross(s); w = rnd.uniform(.42, .64) * (.7 if kind == 'poplar' else 1); shade = (.30 + .70 * deep ** 1.6) * (.72 + .28 * min(1, max(0, (p.z - mid.z + rad * .6) / rad)))
            base = sum((Vector(c) for c in PAL[kind]), Vector()).lerp(Vector(rnd.choice(PAL[kind])) * 3, .3) / 3 * rnd.uniform(.9, 1.12) * shade; ps = [p - s * w - u * w, p + s * w - u * w, p + s * w + u * w, p - s * w + u * w]; quad([q + o_ * rnd.uniform(-.12, .12) for q in ps], [((q - heart).normalized() + f * .12).normalized() for q in ps], rnd.choice((0, 1)), tuple(base))
    V, N_, U, T, F = np.array(V, np.float32), np.array(N_, np.float32), np.array(U, np.float32), np.array(T, np.float32), np.array(F, np.uint16)
    V, N_ = V[:, [0, 2, 1]] * (1, 1, -1), N_[:, [0, 2, 1]] * (1, 1, -1); print(kind, len(V), 'corners,', len(F), 'triangles, height', V[:, 1].max().round(1))  # three's y is up
    n = len(V); out.append(struct.pack('<II', n, F.size) + (np.concatenate([V, np.zeros((n, 1))], 1) / 12 * 32767).round().astype('<i2').tobytes() + (np.concatenate([N_, np.zeros((n, 1))], 1) * 127).round().astype('i1').tobytes() + (np.concatenate([np.sqrt(T.clip(0, 1)), np.ones((n, 1))], 1) * 255).round().astype('u1').tobytes() + (U * 65535).round().astype('<u2').tobytes() + F.astype('<u2').tobytes() + (b'\0\0' if F.size % 2 else b''))
open(os.path.join(HERE, '..', 'public', 'models', 'near-trees.bin'), 'wb').write(gzip.compress(b''.join(out), 9, mtime=0))  # packed here, as few hosts would do it for a .bin

# --- one picture from the four, each evened out to the same middle grey so the trees' own colours decide
sheet = np.zeros((CELLS * 2, CELLS * 2, 4), np.float32)
for i in range(4):
    im = bpy.data.images.load(os.path.join(TMP, f'leaf-{i}.exr')); im.colorspace_settings.name = 'Non-Color'; p = np.empty(CELLS * CELLS * 4, np.float32); im.pixels.foreach_get(p); p = p.reshape(CELLS, CELLS, 4); a = p[..., 3:]; c = np.where(a > .02, p[..., :3] / np.maximum(a, .02), 0); w = (a > .02).astype(np.float32)
    for s in (1, 2, 4, 8, 16, 32, 64):  # carry colour past the edges, or they get dark rims when shrunk
        cc, ww = c * w, w.copy()
        for dy, dx in ((s, 0), (-s, 0), (0, s), (0, -s)): cc += np.roll(c * w, (dy, dx), (0, 1)); ww += np.roll(w, (dy, dx), (0, 1))
        c = np.where(w > 0, c, cc / np.maximum(ww, 1e-6)); w = np.maximum(w, (ww > 0).astype(np.float32))
    mean = (c * a).sum((0, 1)) / a.sum(); print('square', i, 'covered', a.mean().round(2), 'colour', mean.round(3)); sheet[(i // 2) * CELLS:(i // 2 + 1) * CELLS, (i % 2) * CELLS:(i % 2 + 1) * CELLS] = np.concatenate([np.sqrt(np.clip(c / mean * .25, 0, 1)), a], -1)
(np.clip(sheet[::-1], 0, 1) * 255).round().astype(np.uint8).tofile(os.path.join(TMP, 'foliage.rgba'))
