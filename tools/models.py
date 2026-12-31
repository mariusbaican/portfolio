"""Models for the circuit: `pnpm models` writes public/models/car.glb, which tools/pack.mjs turns into car.bin.
Blender axes: x forward, y left, z up, metres. An original single-seater, not a copy of a real one."""
import bpy, math, os
from mathutils import Vector

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'models')
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


def add(name, verts, faces, mat, smooth=True, sub=0, bevel=0.0, parent=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.validate()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    me.materials.append(material(mat))
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    if bevel:
        m = o.modifiers.new('b', 'BEVEL'); m.width = bevel; m.segments = 2; m.limit_method = 'ANGLE'
    if sub:
        m = o.modifiers.new('s', 'SUBSURF'); m.levels = sub
    for p in me.polygons: p.use_smooth = smooth
    o.parent = parent
    return o


def loft(name, stations, mat, sides=16, sub=1, y=0.0, mirror=False, flat=2.6, parent=None):
    """stations: (x, half width, z low, z high[, y centre]) joined into one skin of rounded boxes."""
    v, f = [], []
    for st in stations:
        x, w, lo, hi = st[:4]; cy = st[4] if len(st) > 4 else y
        for k in range(sides):
            a = 2 * math.pi * (k + .5) / sides; c, s = math.cos(a), math.sin(a)
            v.append((x, (cy + w * math.copysign(abs(c) ** (2 / flat), c)) * (-1 if mirror else 1), (lo + hi) / 2 + (hi - lo) / 2 * math.copysign(abs(s) ** (2 / flat), s)))
    n = len(stations)
    for i in range(n - 1):
        for k in range(sides):
            f.append((i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k))
    f.append(tuple(range(sides))); f.append(tuple((n - 1) * sides + k for k in range(sides)))
    return add(name, v, f, mat, sub=sub, parent=parent)


def hull(name, stations, mat, half=True, edge=.012, y=1, parent=None):
    """Flat panels meeting in crisp, slightly bevelled edges. stations: (x, [(y, z), ...]), the same corners each time, joined by smooth
    curves along the car. `half`: the corners run from the middle of the underside up to the middle of the top, and the other side is mirrored."""
    pts = [[(a * y, b) for a, b in c] for _, c in stations]; n = len(pts[0])
    cuts = [max(1, math.ceil(max(math.dist(c[k], c[(k + 1) % n]) for c in pts) / .07)) for k in range(n if not half else n - 1)]  # extra points, for the baked shading
    def ring(c):
        r = [(c[k][0] + (c[(k + 1) % n][0] - c[k][0]) * q / m, c[k][1] + (c[(k + 1) % n][1] - c[k][1]) * q / m) for k, m in enumerate(cuts) for q in range(m)]
        return r + [c[-1]] + [(-a, b) for a, b in reversed(r[1:])] if half else r
    rings = [[(st[0], *q) for q in ring(c)] for st, c in zip(stations, pts)]; v, f = [], []; last = len(rings) - 1
    for i in range(last):
        for q in range(5):
            u = q / 5; near = [rings[max(0, min(last, i + k))] for k in (-1, 0, 1, 2)]
            for a, b, c, d in zip(*near): v.append(tuple(.5 * (2 * b1 + (c1 - a1) * u + (2 * a1 - 5 * b1 + 4 * c1 - d1) * u * u + (3 * b1 - a1 - 3 * c1 + d1) * u ** 3) for a1, b1, c1, d1 in zip(a, b, c, d)))
    v += rings[-1]; m = len(rings[0]); rows = last * 5 + 1
    for i in range(rows - 1):
        for k in range(m): f.append((i * m + k, i * m + (k + 1) % m, (i + 1) * m + (k + 1) % m, (i + 1) * m + k))
    f += [tuple(range(m)), tuple((rows - 1) * m + k for k in range(m))]
    o = add(name, v, f, mat, parent=parent); b = o.modifiers.new('b', 'BEVEL'); b.width = edge; b.segments = 2; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(22)
    return o


def block(name, x0, x1, y0, y1, z0, z1, mat, bevel=.008, parent=None):
    v = [(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
    return add(name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat, bevel=bevel, parent=parent)


def tube(name, pts, r, mat, sides=8, squash=1.0, smooth_path=0, parent=None):
    pts = [Vector(p) for p in pts]
    for _ in range(smooth_path):
        q = [pts[0]]
        for a, b in zip(pts, pts[1:]): q += [a.lerp(b, .25), a.lerp(b, .75)]
        pts = q + [pts[-1]]
    v, f = [], []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = d.cross(Vector((0, 0, 1))); side = side.normalized() if side.length > 1e-4 else Vector((0, 1, 0)); up = side.cross(d)
        for k in range(sides):
            a = 2 * math.pi * k / sides; v.append(p + side * math.cos(a) * r + up * math.sin(a) * r * squash)
    for i in range(len(pts) - 1):
        for k in range(sides): f.append((i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k))
    f += [tuple(range(sides)), tuple((len(pts) - 1) * sides + k for k in range(sides))]
    return add(name, v, f, mat, parent=parent)


def foil(name, stations, mat, parent=None, thick=.11):
    """stations across the span: (y, x of the leading edge, z, chord, angle in degrees), joined by smooth curves."""
    m = 14; xs = [(1 - math.cos(math.pi * k / m)) / 2 for k in range(m + 1)]  # points crowd towards the front and back edges
    half = lambda x: 1.1 * (2.969 * math.sqrt(x) - 1.26 * x - 3.516 * x ** 2 + 2.843 * x ** 3 - 1.015 * x ** 4) / 1.0
    camber = lambda x: .5 * (1 - (2 * x - 1) ** 2)
    prof = [(x, camber(x) + half(x) * .55 + .03) for x in reversed(xs)] + [(x, camber(x) - half(x) * .55 - .03) for x in xs[1:]]
    st = []
    for i in range(len(stations) - 1):
        p = [stations[max(0, min(len(stations) - 1, i + k))] for k in (-1, 0, 1, 2)]
        for q in range(5):
            t = q / 5; st.append(tuple(.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3) for p0, p1, p2, p3 in zip(*p)))
    st.append(tuple(stations[-1]))
    v, f = [], []; n = len(prof)
    for y, x, z, c, a in st:
        a = math.radians(a)
        for px, pz in prof:
            dx, dz = -px * c, -pz * c * thick
            v.append((x + dx * math.cos(a) + dz * math.sin(a) * -1, y, z - dx * math.sin(a) + dz * math.cos(a)))
    for i in range(len(st) - 1):
        for k in range(n): f.append((i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k))
    f += [tuple(range(n)), tuple((len(st) - 1) * n + k for k in range(n))]
    o = add(name, v, f, mat, parent=parent)
    e = o.modifiers.new('e', 'EDGE_SPLIT'); e.split_angle = math.radians(40)  # a crisp back edge: shading must not bend round it
    return o


def plate(name, outline, y, t, mat, parent=None):
    """an upright sheet in the x-z plane"""
    n = len(outline); v = [(x, y - t / 2, z) for x, z in outline] + [(x, y + t / 2, z) for x, z in outline]
    return add(name, v, [tuple(range(n)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], mat, smooth=False, bevel=.006, parent=parent)


def slab(name, outline, z0, z1, mat, parent=None):
    """a flat sheet; outline (x, y[, lift])"""
    n = len(outline); v = [(p[0], p[1], z0 + (p[2] if len(p) > 2 else 0)) for p in outline] + [(p[0], p[1], z1 + (p[2] if len(p) > 2 else 0)) for p in outline]
    return add(name, v, [tuple(range(n)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], mat, smooth=False, bevel=.008, parent=parent)


def lathe(name, profile, mat, seg=48, parent=None):
    """profile (radius, y) spun around the axle"""
    v, f = [], []; n = len(profile)
    for i in range(seg):
        a = 2 * math.pi * i / seg
        v += [(r * math.cos(a), y, r * math.sin(a)) for r, y in profile]
    for i in range(seg):
        j = (i + 1) % seg
        for k in range(n - 1): f.append((i * n + k, i * n + k + 1, j * n + k + 1, j * n + k))
    return add(name, v, f, mat, parent=parent)


def empty(name, at=(0, 0, 0)):
    o = bpy.data.objects.new(name, None); o.location = at; scene.collection.objects.link(o); return o


def car():
    body = empty('body')
    P = dict(parent=body)
    # --- survival cell and nose
    # flat sides, a hard shoulder line and a wedge of a nose
    hull('tub', [(x, [(0, lo), (wb, lo), (ws, zs), (wt, zt), (0, zt + .006)]) for x, wb, lo, ws, zs, wt, zt in (
        (2.80, .050, .200, .082, .228, .066, .262), (2.70, .070, .186, .108, .232, .088, .286), (2.40, .095, .186, .134, .270, .108, .352), (2.0, .120, .190, .164, .345, .132, .446), (1.6, .150, .184, .200, .418, .162, .536),
        (1.2, .190, .165, .248, .468, .204, .606), (.85, .235, .140, .292, .500, .240, .652), (.66, .250, .125, .316, .508, .258, .650), (.3, .280, .110, .336, .500, .292, .600), (-.1, .290, .100, .346, .500, .300, .600), (-.42, .250, .100, .320, .500, .240, .640))], 'paint', **P)
    # cockpit: a dark well with a padded rim
    tube('rim', [(.66, 0, .635), (.60, .19, .632), (.30, .27, .625), (-.12, .265, .67), (-.34, .2, .74)], .035, 'pad', smooth_path=2, **P)
    tube('rim2', [(.66, 0, .635), (.60, -.19, .632), (.30, -.27, .625), (-.12, -.265, .67), (-.34, -.2, .74)], .035, 'pad', smooth_path=2, **P)
    slab('well', [(.62, .16), (.3, .25), (-.3, .23), (-.3, -.23), (.3, -.25), (.62, -.16)], .57, .60, 'dark', **P)
    # --- airbox and engine cover: the sides draw in to a tall flat fin that runs back to the wing
    hull('cover', [(x, [(0, lo), (wb, lo), (wm, zm), (wf, zf), (wt, zt), (0, zt)]) for x, lo, wb, wm, zm, wf, zf, wt, zt in (
        (-.30, .660, .120, .150, .780, .132, .905, .092, .962), (-.42, .580, .165, .186, .780, .144, .905, .078, .992), (-.70, .460, .225, .212, .700, .110, .835, .034, .972), (-1.1, .360, .225, .190, .585, .070, .705, .010, .925),
        (-1.5, .290, .180, .142, .480, .042, .575, .009, .872), (-1.85, .270, .110, .085, .405, .024, .470, .008, .812), (-2.06, .290, .055, .042, .385, .014, .425, .007, .772))], 'paint', edge=.007, **P)
    hull('intake', [(x, [(0, .745), (.098, .745), (.112, .82), (.098, .890), (.066, .930), (0, .930)]) for x in (-.296, -.34)], 'dark', edge=.004, **P)
    block('camera', -.47, -.40, -.13, .13, 1.030, 1.062, 'accent', **P); block('stem', -.46, -.41, -.022, .022, .97, 1.035, 'carbon', **P)
    # --- sidepods: a letterbox inlet, a flat outer panel under a sharp top edge, and a deep cut below it
    for m in (False, True):
        s = -1 if m else 1
        hull('pod', [
            (.46, [(.28, .435), (.62, .435), (.690, .462), (.700, .580), (.655, .612), (.28, .616)]), (.36, [(.27, .345), (.59, .375), (.722, .430), (.736, .592), (.685, .624), (.28, .634)]),
            (.0, [(.25, .140), (.47, .215), (.744, .352), (.756, .568), (.700, .606), (.26, .640)]), (-.45, [(.25, .100), (.47, .125), (.734, .276), (.738, .496), (.672, .540), (.24, .622)]),
            (-.95, [(.20, .100), (.45, .100), (.660, .190), (.656, .374), (.580, .424), (.20, .545)]), (-1.4, [(.12, .100), (.34, .100), (.470, .150), (.462, .264), (.390, .312), (.14, .430)]),
            (-1.75, [(.05, .110), (.19, .110), (.250, .145), (.246, .200), (.200, .240), (.08, .330)])], 'paint', half=False, y=s, edge=.014, **P)
        hull('inlet', [(x, [(.335, .458), (.615, .458), (.662, .476), (.668, .566), (.640, .592), (.335, .596)]) for x in (.468, .40)], 'dark', half=False, y=s, edge=.004, **P)
        # mirrors
        block('mirror', .515, .600, s * .52, s * .70, .700, .775, 'accent', bevel=.014, **P); tube('stalk', [(.55, s * .30, .63), (.56, s * .56, .71)], .009, 'carbon', sides=6, **P)
        # the boards behind the front wheels, upright and slatted
        plate('board', [(1.10, .075), (1.03, .33), (.94, .375), (.60, .355), (.56, .30), (.56, .075)], s * .735, .012, 'carbon', **P)
        for k in range(4): block('slat', .60, 1.0 - k * .02, s * .742, s * .775, .115 + k * .058, .125 + k * .058, 'carbon', bevel=0, **P)
        for k in range(2): plate('vane', [(1.02 - k * .16, .09), (1.08 - k * .16, .40), (.98 - k * .16, .42), (.84 - k * .16, .09)], s * (.42 + k * .13), .008, 'carbon', **P)
    # --- floor, plank and diffuser
    slab('floor', [(1.14, .30), (1.10, .735), (.56, .765), (-1.18, .765), (-1.30, .58), (-1.75, .52), (-1.75, -.52), (-1.30, -.58), (-1.18, -.765), (.56, -.765), (1.10, -.735), (1.14, -.30)], .065, .09, 'carbon', **P)
    for s in (-1, 1): plate('lip', [(.54, .09), (.50, .135), (-1.05, .135), (-1.15, .09)], s * .76, .010, 'carbon', **P)
    slab('diffuser', [(-1.55, .50, 0), (-2.18, .50, .17), (-2.18, -.50, .17), (-1.55, -.50, 0)], .07, .085, 'carbon', **P)
    for y in (-.5, -.25, 0, .25, .5): plate('strake', [(-1.6, .05), (-1.6, .09), (-2.18, .27), (-2.18, .09)], y, .008, 'carbon', **P)
    # --- front wing: three elements that droop to the middle and rise at the tips
    for k in range(3):
        x, z, c, a = 2.92 - k * .150, .085 + k * .052, .172 - k * .010, 5 + k * 10
        st = []
        for y in (-.96, -.8, -.6, -.4, -.2, 0, .2, .4, .6, .8, .96):
            t = abs(y); mid = math.exp(-(t / .24) ** 2); st.append((y, x - .20 * t ** 1.5, z + .03 * t + .02 * mid, c * (1 - .15 * t), a * (1 - .4 * mid)))
        foil(f'fw{k}', st, 'paint' if k else 'carbon', **P)
    for s in (-1, 1):
        plate('fwend', [(2.80, .045), (2.76, .20), (2.67, .285), (2.34, .300), (2.27, .255), (2.27, .045)], s * .955, .014, 'accent', **P); slab('foot', [(2.82, s * .90), (2.74, s * .985), (2.24, s * .995), (2.24, s * .90)], .040, .052, 'carbon', **P)
        tube('pillar', [(2.62, s * .07, .24), (2.70, s * .09, .11)], .018, 'carbon', sides=6, squash=2, **P)
    # --- rear wing, beam wing, pylon
    foil('rw1', [(y, -2.10 - .02 * abs(y), .835 + .05 * abs(y) ** 2 * 2, .27, 10) for y in (-.49, -.3, 0, .3, .49)], 'paint', **P)
    foil('rw2', [(y, -2.33, .885 + .02 * abs(y), .235, 38) for y in (-.49, -.3, 0, .3, .49)], 'accent', **P)
    for s in (-1, 1): plate('rwend', [(-1.98, .56), (-1.95, .90), (-2.01, .985), (-2.55, 1.035), (-2.575, .70), (-2.50, .555), (-2.36, .40), (-2.10, .385)], s * .50, .016, 'paint', **P)
    for s in (-1, 1): plate('pylon', [(-2.02, .34), (-2.12, .84), (-2.24, .84), (-2.18, .34)], s * .085, .012, 'carbon', **P)
    loft('gearbox', [(-1.7, .12, .16, .34), (-2.1, .09, .20, .36), (-2.36, .06, .27, .37)], 'carbon', sub=1, **P)
    loft('rainlight', [(-2.36, .04, .29, .36), (-2.375, .035, .295, .355)], 'light', sub=0, **P)
    tube('exhaust', [(-2.0, 0, .47), (-2.30, 0, .49)], .05, 'metal', sides=16, **P)
    # --- halo and driver
    tube('halo', [(-.30, .315, .70), (-.08, .335, .80), (.25, .27, .865), (.50, .12, .885), (.55, 0, .885), (.50, -.12, .885), (.25, -.27, .865), (-.08, -.335, .80), (-.30, -.315, .70)], .034, 'halo', sides=10, smooth_path=3, **P)
    tube('halopost', [(.55, 0, .88), (.66, 0, .76), (.74, 0, .64)], .024, 'halo', sides=10, squash=1.9, smooth_path=1, **P)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.135, segments=32, ring_count=20, location=(.02, 0, .775)); h = bpy.context.object
    h.scale = (1.14, .92, 1.0); h.name = 'helmet'; h.data.materials.append(material('helmet')); h.parent = body
    for p in h.data.polygons: p.use_smooth = True
    v, f = [], []
    for i in range(4):
        for k in range(13):
            a = math.radians(-78 + 13 * k); e = math.radians(-6 + 11 * i); v.append((.02 + 1.165 * .135 * math.cos(a) * math.cos(e), .94 * .135 * math.sin(a) * math.cos(e), .775 + 1.02 * .135 * math.sin(e)))
    for i in range(3):
        for k in range(12): f.append((i * 13 + k, i * 13 + k + 1, (i + 1) * 13 + k + 1, (i + 1) * 13 + k))
    add('visor', v, f, 'visor', **P)
    loft('shoulders', [(.12, .20, .56, .66), (-.05, .23, .55, .70), (-.22, .2, .55, .70)], 'suit', sub=1, **P)
    tube('wheel_s', [(.42, .13 * math.cos(a * math.pi / 8), .66 + .075 * math.sin(a * math.pi / 8)) for a in range(17)], .014, 'pad', sides=6, **P)
    # --- wheels and suspension
    for front in (True, False):
        for s in (1, -1):
            ax = 1.72 if front else -1.78; w = .29 if front else .375; R = .345; y = s * (.985 - w / 2) if front else s * (.975 - w / 2)
            W = empty('wheel_' + ('F' if front else 'R') + ('L' if s > 0 else 'R'), (ax, y, R)); q = dict(parent=W); h = w / 2
            lathe('tyre', [(.235, -h + .02), (.262, -h), (.31, -h + .006), (.334, -h + .028), (R, -h + .065), (R, 0), (R, h - .065), (.334, h - .028), (.31, h - .006), (.262, h), (.235, h - .02)], 'rubber', **q)
            lathe('band', [(.266, s * (h + .0012)), (.277, s * (h + .0008))], 'band', **q)
            lathe('rim', [(.238, s * (h - .015)), (.228, s * (h - .03)), (.215, s * (h - .05)), (.05, s * (h - .032)), (.042, s * (h - .012)), (.0, s * (h - .008))], 'cover', **q)
            lathe('barrel', [(.236, -s * (h - .02)), (.22, -s * (h - .05)), (.0, -s * (h - .08))], 'dark', **q)
            lathe('nut', [(.03, s * (h - .02)), (.03, s * (h + .004)), (.0, s * (h + .006))], 'accent', seg=6, **q)
            for k in range(10):  # tapered blades, deeper at the hub
                a = 2 * math.pi * k / 10; c, z = math.cos(a), math.sin(a); v = []
                for r, wd, out, deep in ((.036, .017, .012, .05), (.13, .0125, .024, .046), (.226, .021, .036, .055)):
                    v += [(c * r - z * e * wd, s * (h - o), z * r + c * e * wd) for o in (out, deep) for e in (-1, 1)]
                add('spoke', v, [(0, 1, 3, 2), (8, 10, 11, 9)] + [(i + p, i + q, i + 4 + q, i + 4 + p) for i in (0, 4) for p, q in ((0, 1), (1, 3), (3, 2), (2, 0))], 'metal', smooth=False, bevel=.004, **q)
            lathe('lip', [(.240, s * (h - .012)), (.234, s * (h - .004)), (.226, s * (h - .010)), (.222, s * (h - .03))], 'metal', **q)
            inner = y - s * (h - .06); bx = .20 if front else .14
            for dz, dx in ((.13, .22), (.13, -.20), (-.11, .24), (-.11, -.22)):
                tube('arm', [(ax + dx, s * bx, .36 + dz * .8), (ax, inner, R + dz)], .015, 'carbon', sides=6, squash=.6, **P)
            tube('rod', [(ax - .02, s * bx, .50 if front else .22), (ax, inner, R - .09 if front else R + .1)], .011, 'carbon', sides=6, **P)
            # brake drum, stays with the car
            o = lathe('drum', [(.0, 0), (.16, 0), (.17, s * .02), (.17, s * .10)], 'carbon', seg=24, **P); o.location = (ax, inner - s * .02, R)


def export(name):
    for o in list(scene.objects):
        if o.type != 'MESH': continue
        bpy.context.view_layer.objects.active = o
        for m in list(o.modifiers): bpy.ops.object.modifier_apply({'object': o}, modifier=m.name) if bpy.app.version < (4,) else _apply(o, m)
    # one mesh per material and parent keeps the draw calls low
    groups = {}
    for o in scene.objects:
        if o.type == 'MESH' and o.parent: groups.setdefault((o.parent.name, o.data.materials[0].name), []).append(o)
    for (_, mat), objs in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs: o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1: bpy.ops.object.join()
        objs[0].name = mat
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        if mat in ('paint', 'accent', 'carbon'): w = objs[0].modifiers.new('w', 'WEIGHTED_NORMAL'); w.keep_sharp = True; _apply(objs[0], w)  # big panels stay flat; only their bevels bend the light
    shade()
    path = os.path.join(OUT, name)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_texcoords=False, export_vertex_color='ACTIVE', export_materials='EXPORT')
    print('WROTE', name, os.path.getsize(path) // 1024, 'KB', sum(len(o.data.polygons) for o in scene.objects if o.type == 'MESH'), 'faces')


def shade():
    """How much sky each point can see, baked into the vertex colours. The wheels turn, so they are baked by themselves."""
    scene.render.engine = 'CYCLES'; scene.cycles.samples = 64; scene.world = bpy.data.worlds.new('w'); scene.world.light_settings.distance = .7
    bpy.ops.mesh.primitive_plane_add(size=20); ground = bpy.context.object
    meshes = [o for o in scene.objects if o.type == 'MESH' and o.parent]
    for part in {o.parent.name for o in meshes}:
        # the black openings poke through the bodywork and would smudge the shading round them, so they take no part
        for o in meshes: o.hide_render = o.parent.name != part or o.data.materials[0].name == 'dark'
        ground.hide_render = part != 'body'
        for o in meshes:
            if o.parent.name != part: continue
            o.data.color_attributes.active_color = o.data.color_attributes.new('ao', 'BYTE_COLOR', 'POINT')
            if o.hide_render: o.data.attributes['ao'].data.foreach_set('color', [1.0] * 4 * len(o.data.vertices)); continue
            bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
            bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    bpy.data.objects.remove(ground)


def _apply(o, m):
    with bpy.context.temp_override(object=o, active_object=o): bpy.ops.object.modifier_apply(modifier=m.name)


car(); export('car.glb')
