"""Photographs detailed trees from all round for the forests: public/models/trees.webp (colour) and trees-n.webp (directions).
Run: Blender -b --factory-startup --python tools/trees.py -- <cell size> <samples> [species]"""
import bpy, math, os, random, sys, time
from mathutils import Vector, Matrix, noise
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); args = sys.argv[sys.argv.index('--') + 1:]; CELL, SPP = int(args[0]), int(args[1]); TMP = args[2]
AZ, EL, BOX = 8, (6, 34), 10.0  # directions, camera heights in degrees, metres across one picture
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene

def skeleton(kind, rnd):
    """branches as (from, to, r0, r1), and the tips that carry leaves as (point, direction)"""
    B, tips = [], []
    def grow(p, d, length, r, level):
        steps = 5; q = p
        for i in range(steps):
            d = (d + Vector((rnd.gauss(0, .13), rnd.gauss(0, .13), rnd.gauss(.05, .08)))).normalized(); n = q + d * length / steps; B.append((q, n, r * (1 - i / steps * .55), r * (1 - (i + 1) / steps * .55))); q = n
            if level and i >= 1:
                for _ in range(2 if level > 1 else 3):
                    side = d.orthogonal().normalized(); side.rotate(Matrix.Rotation(rnd.uniform(0, 6.283), 3, d)); grow(q, (d * rnd.uniform(.35, .8) + side * rnd.uniform(.7, 1.1)).normalized(), length * rnd.uniform(.42, .62), r * .5, level - 1)
            elif not level: tips.append((q.copy(), d.copy()))
        tips.append((q.copy(), d.copy()))
    if kind == 'pine':
        H = 9.2; q = Vector((0, 0, 0))
        for i in range(24): n = Vector((math.sin(i) * .03, math.cos(i * 1.3) * .03, H * (i + 1) / 24)); B.append((q, n, .17 * (1 - i / 25), .17 * (1 - (i + 1) / 25))); q = n
        for i in range(150):
            t = .13 + .86 * (i / 150) ** .92; z = H * t; a = i * 2.39996 + rnd.uniform(-.3, .3); L = (2.15 * (1 - t) ** .8 + .12) * rnd.uniform(.75, 1.1); d = Vector((math.cos(a), math.sin(a), -.18 + .55 * t)); p = Vector((0, 0, z)); e = p + d * L; B.append((p, e, .035 * (1 - t) + .008, .004))
            for k in range(int(5 + L * 11)):
                u = rnd.uniform(.12, 1); w = p + d * L * u; s = Vector((-d.y, d.x, 0)) * rnd.uniform(-1, 1) * .42 * L * (1.1 - u) ; tips.append((w + s + Vector((0, 0, rnd.uniform(-.10, .03))), (d + s * .7 + Vector((0, 0, -.25))).normalized()))
        return B, tips
    if kind == 'poplar':
        grow(Vector((0, 0, 0)), Vector((0, 0, 1)), 3.2, .17, 0); tips.clear()
        for i in range(46): t = i / 46; a = i * 2.4; p = Vector((0, 0, 1.0 + t * 6.4)); grow(p, Vector((math.cos(a) * .42, math.sin(a) * .42, 1)).normalized(), 1.9 * (1 - t * .55) * rnd.uniform(.8, 1.1), .035, 1)
        B.append((Vector((0, 0, 2)), Vector((0, 0, 8)), .13, .03)); return B, tips
    grow(Vector((0, 0, 0)), Vector((0, 0, 1)), 2.5, .24, 0); base = B[-1][1].copy(); tips.clear()
    for i in range(9): a = i * 2.4 + rnd.uniform(-.3, .3); up = rnd.uniform(.35, 1.2) if kind == 'oak' else rnd.uniform(.9, 2.2); grow(base - Vector((0, 0, rnd.uniform(0, .7))), Vector((math.cos(a), math.sin(a), up)).normalized(), rnd.uniform(2.2, 2.75), .13, 2)
    return B, tips

def material(name, kind, normals, leaf):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; N, L = t.nodes, t.links; N.clear(); out = N.new('ShaderNodeOutputMaterial'); em = N.new('ShaderNodeEmission'); L.new(em.outputs[0], out.inputs[0]); g = N.new('ShaderNodeNewGeometry')
    if normals:
        at = N.new('ShaderNodeAttribute'); at.attribute_name = 'puff'; v = N.new('ShaderNodeVectorMath'); v.operation = 'MULTIPLY_ADD'; v.inputs[1].default_value = (.5,) * 3; v.inputs[2].default_value = (.5,) * 3; L.new(at.outputs['Vector'], v.inputs[0]); L.new(v.outputs[0], em.inputs[0]); return m
    ao = N.new('ShaderNodeAmbientOcclusion'); ao.samples = 6; ao.inputs['Distance'].default_value = 1.7 if leaf else .8; at = N.new('ShaderNodeAttribute'); at.attribute_name = 'tone'; L.new(at.outputs['Color'], ao.inputs['Color'])
    p = N.new('ShaderNodeMath'); p.operation = 'POWER'; p.inputs[1].default_value = 1.25; L.new(ao.outputs['AO'], p.inputs[0]); mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs['Factor'].default_value = 1; L.new(at.outputs['Color'], mx.inputs[6]); L.new(p.outputs[0], mx.inputs[7]); L.new(mx.outputs[2], em.inputs[0]); return m

PAL = {'oak': [(.13, .20, .035), (.17, .24, .05), (.09, .15, .03)], 'ash': [(.23, .25, .05), (.30, .27, .06), (.16, .20, .04)], 'poplar': [(.14, .22, .06), (.19, .27, .07), (.10, .17, .05)], 'pine': [(.035, .085, .04), (.05, .11, .045), (.025, .06, .035)]}
def tree(kind, seed):
    rnd = random.Random(seed); B, tips = skeleton(kind, rnd); V, F, P, T = [], [], [], []
    for a, b, r0, r1 in B:
        d = (b - a).normalized(); s = d.orthogonal().normalized(); u = d.cross(s); k0 = len(V); sides = 6 if r0 > .05 else 3
        for q, r in ((a, r0), (b, r1)):
            for i in range(sides): n = s * math.cos(6.283 * i / sides) + u * math.sin(6.283 * i / sides); V.append(q + n * r); P.append(n); T.append((.085, .06, .042) if kind != 'poplar' else (.15, .135, .11))
        F += [(k0 + i, k0 + (i + 1) % sides, k0 + sides + (i + 1) % sides, k0 + sides + i) for i in range(sides)]
    wood = len(F); pts = np.array([t[0] for t in tips]); mid = Vector(pts.mean(0)); rad = np.linalg.norm(pts - np.array(mid), axis=1).max(); per, size = (5, .20) if kind == 'pine' else (12, .15)
    for p, d in tips:
        c = Vector(rnd.choice(PAL[kind])) * rnd.uniform(.75, 1.3)
        for _ in range(per):
            q = p + Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, .8))) * (.07 if kind == 'pine' else .20); e = (d + Vector((rnd.gauss(0, .6), rnd.gauss(0, .6), rnd.gauss(0, .5)))).normalized() if kind == 'pine' else Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, .6))).normalized()
            s = e.orthogonal().normalized(); s.rotate(Matrix.Rotation(rnd.uniform(0, 6.283), 3, e)); w = size * (.16 if kind == 'pine' else .34); h = size * rnd.uniform(.8, 1.35); k = len(V); V += [q, q + e * h * .5 + s * w, q + e * h, q + e * h * .5 - s * w]
            axis = Vector((0, 0, q.z)) if kind in ('pine', 'poplar') else mid; o = (q - axis); o.z += .35 if kind in ('pine', 'poplar') else 0; lump = Vector((noise.noise(q * .9), noise.noise(q * .9 + Vector((7, 0, 0))), noise.noise(q * .9 + Vector((0, 9, 0))))); n = (o.normalized() + lump * .9 + s.cross(e) * rnd.choice((-.35, .35))).normalized()
            P += [n] * 4; j = rnd.uniform(.85, 1.15); T += [tuple(c * j)] * 4; F.append((k, k + 1, k + 2, k + 3))
    me = bpy.data.meshes.new(kind); me.from_pydata(V, [], F); a = me.attributes.new('puff', 'FLOAT_VECTOR', 'POINT'); a.data.foreach_set('vector', np.array(P, dtype=np.float32).ravel()); c = me.color_attributes.new('tone', 'FLOAT_COLOR', 'POINT'); c.data.foreach_set('color', np.array([(*t, 1) for t in T], dtype=np.float32).ravel())
    o = bpy.data.objects.new(kind, me); sc.collection.objects.link(o); print(kind, len(F), 'faces, height', round(max(v.z for v in V), 1), 'reach', round(max(math.hypot(v.x, v.y) for v in V), 1), flush=True); return o

sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.render.threads_mode = 'FIXED'; sc.render.threads = 5; sc.cycles.samples = SPP; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 0; sc.render.film_transparent = True; sc.render.use_persistent_data = True
sc.view_settings.view_transform = 'Raw'; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.resolution_x = sc.render.resolution_y = CELL
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = 0
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.type = 'ORTHO'; cam.data.ortho_scale = BOX; sc.collection.objects.link(cam); sc.camera = cam
kinds = args[3].split(',') if len(args) > 3 else ['oak', 'ash', 'poplar', 'pine']; t0 = time.time()
for k, kind in enumerate(kinds):
    o = tree(kind, {'oak': 5, 'ash': 21, 'poplar': 11, 'pine': 14}[kind])
    for normals in (False, True):
        o.data.materials.clear(); o.data.materials.append(material(kind, kind, normals, True)); sc.cycles.samples = SPP if not normals else max(8, SPP // 2)
        for e, el in enumerate(EL):
            for a in range(AZ):
                az, e_ = 2 * math.pi * a / AZ, math.radians(el); d = Vector((math.cos(az) * math.cos(e_), math.sin(az) * math.cos(e_), math.sin(e_))); mid = Vector((0, 0, BOX / 2 - .3)); cam.location = mid + d * 30; cam.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
                sc.render.filepath = os.path.join(TMP, f"{kind}-{'n' if normals else 'c'}-{e}-{a}.exr"); bpy.ops.render.render(write_still=True)
    print(kind, 'done', round(time.time() - t0), 's', flush=True); bpy.data.objects.remove(o)
