"""The brick-web corner, for the scrolled film. Run: Blender -b --factory-startup --disable-autoexec -P film/scene.py -- <frames> [width] [samples]
<frames> is a list such as 0,150, or a range such as 0-239, which skips frames already in film/out/frames. Needs film/path.mjs and film/fetch.py to have run.
The site's x, height and z become Blender's x, z and -y."""
import bpy, bmesh, json, math, os, random, sys, time
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__)); ASSETS = os.path.join(HERE, 'assets'); OUT = os.path.join(HERE, 'out')
args = sys.argv[sys.argv.index('--') + 1:]; WIDTH = int(args[1]) if len(args) > 1 else 960; SAMPLES = int(args[2]) if len(args) > 2 else 64

# --- the car comes from the site's own model, without its export step
source = open(os.path.join(HERE, '..', 'tools', 'models.py')).read(); cut = source.rindex("car(); export('car.glb')")
kit = {'__file__': os.path.join(HERE, '..', 'tools', 'models.py'), '__name__': 'kit'}; exec(compile(source[:cut], 'models.py', 'exec'), kit)  # also starts from an empty scene
kit['car'](); scene = bpy.context.scene; rng = np.random.default_rng(7); random.seed(7)

D = json.load(open(os.path.join(OUT, 'path.json'))); HALF = D['HALF']; ROAD = np.array(D['road']); LAP = len(ROAD); PLOTS = D['plots']
RED, INK, CREAM = (.62, .018, .004), (.012, .013, .016), (.83, .80, .73)


def height(x, z):
    """height() in src/lib/track.ts"""
    x, z = np.asarray(x, float), np.asarray(z, float)
    far = np.maximum(0, np.hypot(x * .86, z * 1.25) - 300); a = np.arctan2(z, x); ridge = .75 + .45 * np.sin(a * 5 + 1) + .25 * np.sin(a * 11)
    y = 3.4 * np.sin(x / 83 + .6) * np.cos(z / 71) + 1.8 * np.sin((x + z) / 47) + ridge * 62 * (1 - np.exp(-((far / 210) ** 2)))
    for p in PLOTS:
        t = np.clip((19 - np.hypot(x - p['x'], z - p['z'])) / 6, 0, 1); y = y + (p['y'] - y) * t * t * (3 - 2 * t)
    return y


def beside(s, off):
    """A point `off` metres right of the middle of the road, as site x and z."""
    s = np.asarray(s, float) % LAP; i = np.floor(s).astype(int); t = s - i; a, b = ROAD[i], ROAD[(i + 1) % LAP]
    x = a[..., 0] + (b[..., 0] - a[..., 0]) * t; z = a[..., 1] + (b[..., 1] - a[..., 1]) * t
    return x - a[..., 3] * off, z + a[..., 2] * off


def smooth(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)


# --- materials -----------------------------------------------------------------------------------------------------------
class Nodes:
    """A thin hand for wiring materials."""
    def __init__(self, name):
        self.mat = bpy.data.materials.get(name) or bpy.data.materials.new(name); self.mat.use_nodes = True; self.t = self.mat.node_tree; self.t.nodes.clear()
        self.out = self.t.nodes.new('ShaderNodeOutputMaterial'); self.b = self.t.nodes.new('ShaderNodeBsdfPrincipled'); self.t.links.new(self.b.outputs[0], self.out.inputs[0])

    def new(self, kind, _in=None, **props):
        n = self.t.nodes.new('ShaderNode' + kind)
        for k, v in props.items(): setattr(n, k, v)
        for k, v in (_in or {}).items(): self.put(n.inputs[k], v)
        return n

    def put(self, socket, v):
        if isinstance(v, bpy.types.NodeSocket): self.t.links.new(v, socket)
        elif isinstance(v, tuple) and len(v) == 3 and socket.type == 'RGBA': socket.default_value = (*v, 1)
        else: socket.default_value = v

    def set(self, **kw):
        for k, v in kw.items(): self.put(self.b.inputs[k.replace('_', ' ')], v)
        return self

    def math(self, op, a, b=0., c=0.): n = self.new('Math', operation=op); [self.put(n.inputs[i], v) for i, v in enumerate((a, b, c))]; return n.outputs[0]
    def mix(self, f, a, b, mode='MIX'): n = self.new('Mix', data_type='RGBA', blend_type=mode); self.put(n.inputs[0], f); self.put(n.inputs[6], a); self.put(n.inputs[7], b); return n.outputs[2]
    def range(self, v, a, b, c=0., d=1.): n = self.new('MapRange', interpolation_type='SMOOTHSTEP'); [self.put(n.inputs[i], q) for i, q in enumerate((v, a, b, c, d))]; return n.outputs[0]
    def attr(self, name): return self.new('Attribute', attribute_name=name).outputs[2]
    def where(self): return self.new('NewGeometry').outputs['Position']
    def here(self): return self.new('TexCoord').outputs['Object']
    def noise(self, scale, detail=4., at=None): return self.new('TexNoise', {'Vector': at or self.where(), 'Scale': scale, 'Detail': detail}).outputs[0]

    def scan(self, key, size, at=None, bump=.6, depth=.02, tint=None, box=True):
        """A scanned surface, `size` metres to a tile, projected from all sides."""
        at = at or self.where(); m = self.new('Mapping', {0: at, 3: (1 / size,) * 3}).outputs[0]; got = {}
        for part, ext in (('diff', 'jpg'), ('rough', 'exr'), ('disp', 'png')):
            img = bpy.data.images.load(os.path.join(ASSETS, key, 'textures', f'{key}_{part}_2k.{ext}'), check_existing=True)
            if part != 'diff': img.colorspace_settings.name = 'Non-Color'
            got[part] = self.new('TexImage', {0: m}, image=img, projection='BOX' if box else 'FLAT', projection_blend=.15 if box else 0).outputs[0]
        self.set(Roughness=got['rough'], Normal=self.new('Bump', {'Strength': bump, 'Distance': depth, 'Height': got['disp']}).outputs[0])
        c = got['diff'] if tint is None else self.mix(1., got['diff'], tint, 'MULTIPLY'); self.set(Base_Color=c); self.height = got['disp']; return c


def flat(name, colour, rough=.5, metal=0., coat=0., **kw): n = Nodes(name).set(Base_Color=colour, Roughness=rough, Metallic=metal, Coat_Weight=coat, Coat_Roughness=.06, **kw); return n.mat
def grime(name, colour, rough=.5, metal=0., much=.35, scale=1.3):
    """Painted or bare metal that has stood outside for some years."""
    n = Nodes(name); a, b = n.noise(scale, 8.), n.noise(scale * 9, 6.); f = n.range(n.math('ADD', a, n.math('MULTIPLY', b, .35)), .5, .95)
    n.set(Base_Color=n.mix(n.math('MULTIPLY', f, much), colour, tuple(c * .35 + .02 for c in colour)), Roughness=n.math('ADD', rough, n.math('MULTIPLY', f, .25)), Metallic=metal, Normal=n.new('Bump', {'Strength': .12, 'Distance': .01, 'Height': b}).outputs[0]); return n.mat


def materials():
    M = {}
    n = Nodes('asphalt'); c = n.scan('asphalt_track', 3.1, bump=.9, depth=.012); side, line, along = n.attr('side'), n.attr('ideal'), n.attr('along')
    patch = n.range(n.noise(.09, 5.), .35, .7); c = n.mix(1., c, n.mix(patch, (1.8, 1.83, 1.88), (2.6, 2.63, 2.68)), 'MULTIPLY')
    d = n.math('ABSOLUTE', n.math('SUBTRACT', side, line)); streak = n.new('TexNoise', {'Vector': n.new('CombineXYZ', {0: n.math('MULTIPLY', side, 3.), 1: n.math('MULTIPLY', along, .035)}).outputs[0], 'Scale': 1., 'Detail': 6.}).outputs[0]
    groove = n.math('MULTIPLY', n.range(d, 2.3, .25), n.range(streak, .22, .68, .35, 1.)); c = n.mix(n.math('MULTIPLY', groove, .82), c, (.011, .0105, .0105))
    blot = n.range(n.noise(.42, 8.), .52, .78, 0., .42); c = n.mix(blot, c, (.022, .022, .022)); lay = n.math('GREATER_THAN', n.math('PINGPONG', n.math('ADD', along, 11.), 47.), 23.); c = n.mix(1., c, n.mix(lay, (1., 1., 1.), (.80, .80, .81)), 'MULTIPLY')
    seam = n.range(n.math('ABSOLUTE', n.math('SUBTRACT', side, n.math('ADD', .35, n.math('MULTIPLY', n.noise(.6), .05)))), .035, .012); c = n.mix(n.math('MULTIPLY', seam, .55), c, (.01, .01, .01))
    crack = n.range(n.new('TexVoronoi', {'Vector': n.where(), 'Scale': .16}, feature='DISTANCE_TO_EDGE').outputs[0], .012, .003); crack = n.math('MULTIPLY', crack, n.range(n.noise(.05, 2.), .5, .62)); c = n.mix(n.math('MULTIPLY', crack, .6), c, (.008, .008, .008))
    stones, wide = n.range(n.noise(16., 3.), .38, .64), n.range(n.noise(.21, 7.), .36, .66)  # coarse stones, and the uneven fading of old tarmac
    c = n.mix(1., c, n.mix(stones, (.66, .66, .67), (1.42, 1.40, 1.36)), 'MULTIPLY'); c = n.mix(1., c, n.mix(wide, (.74, .75, .78), (1.26, 1.24, 1.2)), 'MULTIPLY')
    rough = n.math('SUBTRACT', n.math('ADD', .74, n.math('MULTIPLY', wide, .16)), n.math('MULTIPLY', groove, .3)); n.set(Base_Color=c, Roughness=rough); n.t.nodes['Bump'].inputs['Strength'].default_value = 1.; M['asphalt'] = n.mat
    n = Nodes('paint_line'); wear = n.range(n.noise(7., 9.), .38, .62); n.set(Base_Color=n.mix(n.math('MULTIPLY', wear, .5), (.72, .71, .67), (.16, .155, .15)), Roughness=.6, Normal=n.new('Bump', {'Strength': .5, 'Distance': .004, 'Height': n.noise(60.)}).outputs[0]); M['line'] = n.mat
    n = Nodes('kerb'); along, across = n.attr('along'), n.attr('side'); odd = n.math('GREATER_THAN', n.math('PINGPONG', along, 2.), 1.); chips = n.range(n.noise(5., 10.), .56, .72); scuff = n.range(n.noise(.8, 6.), .4, .75)
    c = n.mix(odd, (.52, .022, .008), (.74, .72, .67)); c = n.mix(n.math('MULTIPLY', chips, .8), c, (.24, .23, .21)); c = n.mix(n.math('MULTIPLY', n.math('MULTIPLY', scuff, n.range(across, .75, .1)), .72), c, (.025, .024, .024))
    n.set(Base_Color=c, Roughness=.62, Normal=n.new('Bump', {'Strength': .35, 'Distance': .01, 'Height': n.noise(24., 6.)}).outputs[0]); M['kerb'] = n.mat
    n = Nodes('ground'); c = n.scan('grass_ground', 3.7, bump=1., depth=.05); big, mid = n.noise(.03, 5.), n.noise(.35, 6.)
    green = n.mix(n.range(big, .35, .68), (.048, .098, .014), (.088, .135, .022)); green = n.mix(n.range(mid, .5, .78, 0., .55), green, (.135, .125, .042)); c = n.mix(.86, n.mix(1., c, (1., 1.15, .6), 'MULTIPLY'), green)
    n.set(Base_Color=n.mix(n.range(n.height, .25, .6, .25, 0.), c, (.030, .055, .010)), Roughness=.95, Specular_IOR_Level=.15); M['ground'] = n.mat
    n = Nodes('gravel'); c = n.scan('gravel_floor', 2.3, bump=1., depth=.05, tint=(1.25, 1.2, 1.12)); n.set(Base_Color=n.mix(n.range(n.noise(.25, 5.), .45, .75, 0., .4), c, (.16, .135, .10))); M['gravel'] = n.mat
    n = Nodes('brick'); at = n.here(); c = n.scan('red_brick', 2.2, at, 1., .02); z = n.new('SeparateXYZ', {0: at}).outputs[2]; low = n.range(n.math('ADD', z, n.math('MULTIPLY', n.noise(1.1, 6.), 1.)), 1.5, .4); n.set(Base_Color=n.mix(n.math('MULTIPLY', low, .55), n.mix(.25, c, (.33, .085, .04)), (.06, .05, .042)), Roughness=.88); M['brick'] = n.mat
    n = Nodes('plaster'); at = n.here(); c = n.scan('plastered_wall', 2.6, at, .5, .008); z = n.new('SeparateXYZ', {0: at}).outputs[2]; low = n.range(n.math('ADD', z, n.math('MULTIPLY', n.noise(1.3, 6.), .9)), 1.35, .4)
    run = n.new('TexNoise', {'Vector': n.new('Mapping', {0: at, 3: (2.4, 2.4, .12)}).outputs[0], 'Scale': 1.6, 'Detail': 6.}).outputs[0]; c = n.mix(.55, c, (.74, .71, .64)); c = n.mix(n.range(run, .55, .8, 0., .3), c, (.27, .25, .21)); n.set(Base_Color=n.mix(n.math('MULTIPLY', low, .5), c, (.16, .14, .11)), Roughness=.9); M['plaster'] = n.mat
    n = Nodes('concrete'); n.scan('concrete_wall_008', 3., n.here(), .5, .01, (.95, .95, .95)); M['concrete'] = n.mat
    n = Nodes('pavers'); n.scan('concrete_pavers', 2.4, n.here(), 1., .02, (1.25, 1.22, 1.16)); M['pavers'] = n.mat
    n = Nodes('cladding'); at = n.here(); s = n.new('SeparateXYZ', {0: at}); rib = n.math('PINGPONG', n.math('ADD', s.outputs[0], s.outputs[1]), .09); n.set(Base_Color=n.mix(n.range(n.noise(.9, 7.), .45, .8, 0., .3), (.13, .15, .17), (.06, .065, .07)), Metallic=.55, Roughness=.42, Normal=n.new('Bump', {'Strength': 1., 'Distance': .05, 'Height': n.range(rib, .02, .06)}).outputs[0]); M['cladding'] = n.mat
    n = Nodes('timber'); at = n.here(); s = n.new('SeparateXYZ', {0: at}); board = n.math('FLOOR', n.math('DIVIDE', n.math('ADD', s.outputs[0], s.outputs[1]), .14)); gap = n.math('PINGPONG', n.math('ADD', s.outputs[0], s.outputs[1]), .07); grain = n.new('TexNoise', {'Vector': n.new('Mapping', {0: at, 3: (26., 26., 1.1)}).outputs[0], 'Scale': 1., 'Detail': 7.}).outputs[0]
    tone = n.new('TexWhiteNoise', {'W': board}, noise_dimensions='1D').outputs[0]; c = n.mix(tone, (.24, .115, .045), (.36, .19, .08)); c = n.mix(n.range(grain, .4, .7, 0., .6), c, (.10, .045, .018)); n.set(Base_Color=n.mix(n.range(gap, .007, .003), c, (.01, .008, .006)), Roughness=.6, Normal=n.new('Bump', {'Strength': 1., 'Distance': .02, 'Height': n.range(gap, .002, .009)}).outputs[0]); M['timber'] = n.mat
    M['frame'] = grime('frame', (.022, .024, .027), .4, .3, .2); M['roof'] = grime('roof', (.10, .105, .11), .85, 0., .5, .5); M['coping'] = grime('coping', (.42, .43, .44), .4, .8); M['machine'] = grime('machine', (.46, .47, .46), .5, .3)
    M['steel'] = grime('steel', (.50, .52, .54), .38, .9, .3); M['post'] = grime('post', (.30, .31, .32), .5, .85, .4); M['redsteel'] = grime('redsteel', RED, .38, .1, .25); M['white'] = grime('whitepaint', (.78, .77, .73), .5, 0., .25)
    M['foam'] = grime('foam', (.80, .79, .76), .8, 0., .3, 3.); M['number'] = flat('number', (.014, .014, .015), .7); M['tyre'] = grime('tyrewall', (.022, .022, .023), .82, 0., .5, 2.); M['belt'] = grime('belt', (.50, .02, .008), .6, 0., .45, 1.2); M['belt2'] = grime('belt2', (.72, .70, .65), .6, 0., .45, 1.2)
    n = Nodes('glass'); n.set(Base_Color=(.75, .82, .84), Roughness=.03, Metallic=0., Transmission_Weight=.0, Specular_IOR_Level=.8); see = n.new('BsdfTransparent', {0: (.72, .77, .78)}); fres = n.new('Fresnel', {0: 1.75}).outputs[0]; mix = n.new('MixShader', {0: n.range(fres, .0, .45, .10, 1.), 1: see.outputs[0]}); gloss = n.new('BsdfAnisotropic', {'Color': (1, 1, 1), 'Roughness': .015}); n.t.links.new(gloss.outputs[0], mix.inputs[2]); n.t.links.new(mix.outputs[0], n.out.inputs[0]); M['glass'] = n.mat
    M['sign'] = flat('sign', (.82, .80, .75), .4, 0., .4); M['inside'] = flat('inside', (.42, .36, .29), .9); M['furniture'] = flat('furniture', (.09, .055, .03), .7); M['lamp'] = flat('lamp', (1, .8, .55), .5, Emission_Color=(1., .66, .34), Emission_Strength=45.); M['glow'] = flat('glow', (.9, .88, .82), .4, Emission_Color=(1., .92, .8), Emission_Strength=.22); M['ink'] = flat('ink', INK, .4)
    n = Nodes('fence'); s = n.new('SeparateXYZ', {0: n.new('UVMap').outputs[0]}); u, v = s.outputs[0], s.outputs[1]; wires = [n.math('PINGPONG', n.math('ADD' if k else 'SUBTRACT', u, v), .035) for k in (0, 1)]; hit = n.math('MAXIMUM', *[n.math('LESS_THAN', w, .0022) for w in wires]); n.set(Base_Color=(.3, .31, .32), Metallic=.8, Roughness=.45, Alpha=hit); M['fence'] = n.mat
    n = Nodes('advert'); img = bpy.data.images.load(os.path.join(HERE, '..', 'public', 'models', 'adverts.webp'), check_existing=True); c = n.new('TexImage', {0: n.new('UVMap').outputs[0]}, image=img).outputs[0]; dirt = n.range(n.noise(1.7, 8.), .52, .85, 0., .35); n.set(Base_Color=n.mix(dirt, n.mix(1., c, (.86, .86, .86), 'MULTIPLY'), (.14, .12, .09)), Roughness=n.math('ADD', .34, dirt), Normal=n.new('Bump', {'Strength': .08, 'Distance': .02, 'Height': n.noise(1.2)}).outputs[0]); M['advert'] = n.mat
    n = Nodes('soil'); n.set(Base_Color=(.045, .03, .018), Roughness=1.); M['soil'] = n.mat
    seats = Nodes('seat'); pick = seats.attr('tone'); seats.set(Base_Color=seats.mix(pick, (.50, .02, .008), (.70, .68, .62)), Roughness=.45); M['seat'] = seats.mat
    # the car
    n = Nodes('paint'); p = n.new('SeparateXYZ', {0: n.here()}); x, y, z = p.outputs; ay = n.math('ABSOLUTE', y); gt, lt = (lambda a, b: n.math('GREATER_THAN', a, b)), (lambda a, b: n.math('LESS_THAN', a, b)); both = lambda *q: q[0] if len(q) == 1 else n.math('MULTIPLY', q[0], both(*q[1:]))
    lead = n.math('ADD', .60, n.math('MULTIPLY', n.math('ADD', x, .3), .24)); back = n.math('ADD', x, n.math('MULTIPLY', n.math('SUBTRACT', z, .4), .9)); c = n.mix(gt(x, 1.75), CREAM, RED); c = n.mix(both(lt(n.math('ABSOLUTE', n.math('SUBTRACT', x, 1.66)), .035), lt(ay, .4)), c, INK)
    c = n.mix(both(gt(z, lead), lt(back, -.95), lt(ay, .7)), c, RED); c = n.mix(both(gt(z, lead), lt(n.math('ABSOLUTE', n.math('ADD', back, .90)), .022)), c, INK); c = n.mix(both(gt(z, .80), lt(x, -.62), lt(ay, .3)), c, RED); c = n.mix(both(lt(z, .235), lt(ay, .85)), c, INK); n.set(Base_Color=c, Roughness=.32, Coat_Weight=1., Coat_Roughness=.03); 
    flat('accent', RED, .32, 0., 1.); n = Nodes('carbon'); p = n.new('SeparateXYZ', {0: n.here()}); w = n.new('TexChecker', {'Vector': n.new('CombineXYZ', {0: n.math('ADD', p.outputs[0], p.outputs[1]), 1: n.math('ADD', p.outputs[2], p.outputs[1])}).outputs[0], 'Scale': 60.}).outputs[1]; n.set(Base_Color=n.mix(w, (.010, .010, .011), (.024, .024, .026)), Roughness=.38, Coat_Weight=.7, Coat_Roughness=.08)
    n = Nodes('rubber'); n.set(Base_Color=(.016, .016, .017), Roughness=.72, Normal=n.new('Bump', {'Strength': .3, 'Distance': .004, 'Height': n.noise(30., 6., n.here())}).outputs[0]); flat('band', (.75, .36, .004), .55); flat('cover', (.02, .021, .024), .35, .7); flat('metal', (.42, .43, .45), .28, 1.); flat('halo', (.012, .013, .015), .25, 0., 1.); flat('pad', (.014, .014, .016), .9); flat('dark', (.003, .003, .003), .9); flat('helmet', (.85, .42, .004), .25, 0., 1.); flat('visor', (.01, .012, .02), .04, .7, 1.); flat('suit', INK, .9); flat('light', (.2, .004, .001), .4, Emission_Color=(1., .02, 0.), Emission_Strength=1.)
    return M


M = materials()

# --- shapes --------------------------------------------------------------------------------------------------------------
def mesh(name, v, f, mats, uv=None, attrs=None, smooth_=False, slots=None, parent=None):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in v], [], [tuple(q) for q in f])
    for m in (mats if isinstance(mats, (list, tuple)) else [mats]): me.materials.append(m if not isinstance(m, str) else M[m])
    if uv is not None: me.uv_layers.new(name='UVMap').data.foreach_set('uv', np.asarray(uv, np.float32).ravel())
    for k, a in (attrs or {}).items(): me.attributes.new(k, 'FLOAT', 'POINT').data.foreach_set('value', np.asarray(a, np.float32))
    if slots is not None: me.polygons.foreach_set('material_index', np.asarray(slots, np.int32))
    if smooth_: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.update(); o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); o.parent = parent; return o


def sweep(name, s0, s1, off, profile, mat, step=.5, lift=0., closed=False, smooth_=True, floor=None):
    """One unbroken body: a cross-section [(outwards, up)] carried along the road. `off(s)` is metres right of the middle; outwards is away from the road. Follows the ground."""
    s = np.linspace(s0, s1, int(round((s1 - s0) / step)) + 1); o = np.array([off(q) for q in s]) if callable(off) else np.full(len(s), float(off)); sign = np.sign(np.mean(o)) or 1; n = len(profile); v = []; cols = {'along': [], 'side': []}
    bx, bz = beside(s, o); base = height(bx, bz)
    for k, (out, up) in enumerate(profile):
        x, z = beside(s, o + sign * out); y = (height(x, z) if floor is None else base) + up + lift; v.append(np.stack([x, -z, y], 1)); cols['along'].append(s); cols['side'].append(np.full(len(s), (out / (profile[-1][0] or 1)) if floor == 'part' else 0) if floor else o + sign * out)
    v = np.concatenate(v); m = len(s); f = []
    for k in range(n if closed else n - 1):
        j = (k + 1) % n; a = np.arange(m - 1); q = np.stack([k * m + a, k * m + a + 1, j * m + a + 1, j * m + a], 1); f.append(q if sign < 0 else q[:, ::-1])
    f = np.concatenate(f).tolist()
    if closed: f += [[k * m for k in range(n)], [k * m + m - 1 for k in range(n)][::-1]]
    return mesh(name, v, f, mat, attrs={k: np.concatenate(a) for k, a in cols.items()}, smooth_=smooth_)


BOX = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
class Build:
    """Collects boxes by material into one object each. x right, y away from the viewer, z up."""
    def __init__(self, parent=None): self.parts = {}; self.parent = parent
    def box(self, mat, x0, x1, y0, y1, z0, z1): self.parts.setdefault(mat, []).append([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)])
    def done(self, bevel=.012):
        for mat, boxes in self.parts.items():
            o = mesh('b_' + mat, [p for b in boxes for p in b], [[8 * i + k for k in q] for i in range(len(boxes)) for q in BOX], mat, parent=self.parent)
            if bevel and mat not in ('glass', 'inside', 'lamp'): m = o.modifiers.new('b', 'BEVEL'); m.width = bevel; m.segments = 2


def rod(name, a, b, r, mat, parent=None, sides=12, r2=None):
    a, b = Vector(a), Vector(b); d = b - a; bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=r, radius2=r if r2 is None else r2, depth=d.length); me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(M[mat]); me.polygons.foreach_set('use_smooth', [len(p.vertices) == 4 for p in me.polygons])
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); o.matrix_local = Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4(); o.parent = parent; return o


FONT = bpy.data.fonts.load(os.path.join(ASSETS, 'anybody.ttf'))
def words(text, size, at, mat, parent=None, deep=.05, turn=0., width=None):
    """Raised letters facing -y."""
    c = bpy.data.curves.new(text, 'FONT'); c.body = text; c.font = FONT; c.size = size; c.extrude = deep; c.bevel_depth = .003; c.space_character = 1.04; c.align_x = 'CENTER'; c.align_y = 'CENTER'; c.materials.append(M[mat]); o = bpy.data.objects.new(text, c); scene.collection.objects.link(o)
    o.rotation_euler = (math.pi / 2, 0, turn); o.location = at; o.parent = parent; bpy.context.view_layer.update()
    if width and o.dimensions.x > width: o.scale = (width / o.dimensions.x,) * 2 + (1,)
    return o


def scatter(name, kinds, pts, scale, yaw, pick, tilt=None):
    """Thousands of copies, kept in memory once each."""
    col = bpy.data.collections.new(name + '_kinds')
    for i, k in enumerate(kinds):
        for u in list(k.users_collection): u.objects.unlink(k)
        k.name = f'{name}_{i:02d}'; k.location = (0, 0, 0); k.rotation_euler = (0, 0, 0); col.objects.link(k)
    n = len(pts); rot = np.zeros((n, 3), np.float32); rot[:, 2] = yaw
    if tilt is not None: rot[:, :2] = tilt
    me = bpy.data.meshes.new(name); me.vertices.add(n); me.vertices.foreach_set('co', np.asarray(pts, np.float32).ravel()); me.attributes.new('rot', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', rot.ravel())
    me.attributes.new('size', 'FLOAT', 'POINT').data.foreach_set('value', np.asarray(scale, np.float32)); me.attributes.new('pick', 'INT', 'POINT').data.foreach_set('value', np.asarray(pick, np.int32)); o = bpy.data.objects.new(name, me); scene.collection.objects.link(o)
    g = bpy.data.node_groups.new(name, 'GeometryNodeTree'); g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry'); g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry'); N, L = g.nodes, g.links
    i, out, inst, info = N.new('NodeGroupInput'), N.new('NodeGroupOutput'), N.new('GeometryNodeInstanceOnPoints'), N.new('GeometryNodeCollectionInfo'); info.inputs['Collection'].default_value = col; info.inputs['Separate Children'].default_value = True; info.inputs['Reset Children'].default_value = True; inst.inputs['Pick Instance'].default_value = True
    def field(key, kind): a = N.new('GeometryNodeInputNamedAttribute'); a.data_type = kind; a.inputs['Name'].default_value = key; return a.outputs[0]
    L.new(i.outputs[0], inst.inputs['Points']); L.new(info.outputs[0], inst.inputs['Instance']); L.new(field('pick', 'INT'), inst.inputs['Instance Index']); L.new(field('size', 'FLOAT'), inst.inputs['Scale']); L.new(field('rot', 'FLOAT_VECTOR'), inst.inputs['Rotation']); L.new(inst.outputs[0], out.inputs[0]); o.modifiers.new('g', 'NODES').node_group = g; return o


def load(key, *names):
    with bpy.data.libraries.load(os.path.join(ASSETS, key, key + '.blend')) as (src, dst): dst.objects = [n for n in src.objects if n in names]
    got = sorted((o for o in dst.objects if o), key=lambda o: names.index(o.name.split('.')[0])); return got


# --- the ground ----------------------------------------------------------------------------------------------------------
def spread(lo, hi, near0, near1, fine, coarse): return np.unique(np.concatenate([np.arange(lo, near0, coarse), np.arange(near0, near1, fine), np.arange(near1, hi + coarse, coarse)]))
def terrain():
    xs, zs = spread(-900, 1000, 60, 300, 1.5, 12), spread(-900, 900, 0, 240, 1.5, 12); X, Z = np.meshgrid(xs, zs); a, b = X.shape; i = np.arange(a * b).reshape(a, b)
    f = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], -1).reshape(-1, 4)
    mesh('ground', np.stack([X, -Z, height(X, Z) - .02], -1).reshape(-1, 3), f.tolist(), 'ground', smooth_=True)


def to_road(x, z, every=2):
    """Distance from the middle of the road, and the place on the lap it is measured from."""
    r = ROAD[::every, :2]; d = np.empty(len(x)); k = np.empty(len(x), int)
    for i in range(0, len(x), 20000): q = (x[i:i + 20000, None] - r[None, :, 0]) ** 2 + (z[i:i + 20000, None] - r[None, :, 1]) ** 2; k[i:i + 20000] = q.argmin(1); d[i:i + 20000] = np.sqrt(q.min(1))
    s = k * every; side = np.sign(-(x - ROAD[s, 0]) * ROAD[s, 3] + (z - ROAD[s, 1]) * ROAD[s, 2]); return d * side, s


IN = -1 if ROAD[D['stops'][0], 4] < 0 else 1  # the inside of the corner
STOP = D['stops'][0]
def bulge(s, a, b, ease=26): return float(smooth((s - a + ease) / ease) * smooth((b + ease - s) / ease))
def outer(s): return -IN * (HALF + 7.5 + 13.5 * bulge(s, STOP - 14, STOP + 34, 52))   # further away where cars would leave the road
def inner(s): return IN * (HALF + 5.6)
def trap(s): return bulge(s, STOP - 26, STOP + 48, 30)


def circuit():
    lat = np.linspace(-HALF, HALF, 25); s = np.arange(-240, 460.5, .5); S_, L_ = np.meshgrid(s, lat, indexing='ij'); x, z = beside(S_, L_); a, b = S_.shape; i = np.arange(a * b).reshape(a, b); f = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
    ideal = ROAD[S_.astype(int) % LAP, 5]; mesh('road', np.stack([x, -z, height(x, z) + .035 + .03 * (1 - (L_ / HALF) ** 2)], -1).reshape(-1, 3), f[:, ::-1].tolist(), 'asphalt', attrs={'side': L_.ravel(), 'ideal': ideal.ravel(), 'along': S_.ravel()}, smooth_=True)
    for e in (-1, 1): sweep('edge line', -240, 460, e * (HALF - .32), [(0, .046), (.17, .043)], 'line')
    # kerbs: a low ramp that rises away from the road, with a concrete back
    ramp = [(-.02, .03), (.05, .052), (.45, .062), (.9, .088), (1.18, .10), (1.24, .07), (1.26, -.1)]
    for name, side, a0, a1 in (('kerb in', IN, STOP - 34, STOP + 30), ('kerb out', -IN, STOP + 42, STOP + 104), ('kerb entry', -IN, STOP - 108, STOP - 60)):
        def taper(up, q, a0=a0, a1=a1): return up * float(smooth((q - a0) / 3) * smooth((a1 - q) / 3))
        o = sweep(name, a0, a1, side * HALF, ramp, 'kerb', step=.25, floor='part'); s = np.repeat(0, 1); co = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', co); co = co.reshape(-1, 3); al = np.empty(len(co)); o.data.attributes['along'].data.foreach_get('value', al); co[:, 2] -= (1 - smooth((al - a0) / 3) * smooth((a1 - al) / 3)) * .11; o.data.vertices.foreach_set('co', co.ravel())
    # gravel: a raked bed, lower at its edges
    s = np.arange(STOP - 60, STOP + 80, .4); s = s[np.array([trap(q) for q in s]) > .16]; w = np.linspace(0, 1, 46); S_, W_ = np.meshgrid(s, w, indexing='ij'); t = np.array([(trap(q) - .15) / .85 for q in s])[:, None]; near = HALF + 3.1; far = np.array([abs(outer(q)) for q in s])[:, None] - 1.6; wob = .5 * np.sin(S_ * .31) + .35 * np.sin(S_ * .83 + 1)
    o_ = near + (1 - W_) * wob * .5 + W_ * (far - near) * np.maximum(t, .02); x, z = beside(S_, -IN * o_); rake = .012 * np.sin(o_ * 2 * math.pi / .42 + .6 * np.sin(S_ * .2)); edge = np.minimum(W_ * (1 - W_) * 14, 1); a, b = S_.shape; i = np.arange(a * b).reshape(a, b); f = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
    mesh('gravel', np.stack([x, -z, height(x, z) - .03 + edge * (.09 + rake) * np.minimum(1, t * 4)], -1).reshape(-1, 3), (f if IN > 0 else f[:, ::-1]).tolist(), 'gravel', smooth_=True)
    for k in range(6):  # black marks where cars braked too late, starting and ending faintly
        a0 = STOP - 100 + rng.uniform(0, 75); n = rng.uniform(14, 34); c = rng.uniform(-3., 1.5); drift = rng.uniform(-2.2, 2.2); q = Nodes(f'skid{k}'); al = q.attr('along'); q.set(Base_Color=(.008, .008, .008), Roughness=.6, Alpha=q.math('MULTIPLY', q.math('MULTIPLY', q.range(al, a0, a0 + n * .6), q.range(al, a0 + n, a0 + n * .8)), q.math('MULTIPLY', q.range(q.noise(9., 6.), .35, .6, .3, 1.), rng.uniform(.18, .42))))
        for e in (0, 1.55): sweep('skid', a0, a0 + n, lambda s, a0=a0, n=n: c + e + drift * ((s - a0) / n) ** 2 + 20, [(-20, .072), (-19.76, .072)], q.mat)


def barriers():
    """Each of these is one unbroken run, laid along the slope of the ground."""
    wave = [(.055 * math.cos(6 * math.pi * k / 24) - .055, .12 + .9 * k / 24) for k in range(25)]; rail = wave + [(.05, 1.02), (.05, .12)]
    lo, hi = -230, 455; runs = [('in', inner, 118, hi), ('out', outer, lo, hi)]
    for name, off, a, b in runs:
        sweep('rail ' + name, a, b, off, rail, 'steel', closed=True, floor='same', step=.5); s = np.arange(a + .5, b, 2.); o = np.array([off(q) for q in s]); x, z = beside(s, o + np.sign(o) * .13); pole = Build(); pole.box('post', -.06, .06, -.08, .08, -.3, 1.05); pole.done(0); p = bpy.data.objects['b_post']; p.name = 'post'; r = ROAD[s.astype(int) % LAP]; scatter('posts ' + name, [p], np.stack([x, -z, height(x, z)], 1), np.ones(len(s)), np.arctan2(-r[:, 3], r[:, 2]), np.zeros(len(s)))
    # sponsor boards: edge to edge, each as long as its neighbour, all following the ground
    order = [0, 1, 3, 2, 4, 5, 6, 15, 8, 14, 9, 12, 13, 10, 11, 7]; LONG = 7.6
    for name, off, a, b in (('in', inner, 120, hi), ('out', outer, lo, STOP - 44), ('out2', outer, STOP + 62, hi)):
        s = np.arange(a, b, .1); o = np.array([off(q) for q in s]); x, z = beside(s, o - np.sign(o) * .125); run = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(z)))]); count = int(run[-1] // LONG); v, f, uv, back = [], [], [], []
        for k in range(count):
            t = np.linspace(k * LONG + .008, (k + 1) * LONG - .008, 9); px, pz = np.interp(t, run, x), np.interp(t, run, z); ps = np.interp(t, run, s); bx, bz = beside(ps, np.array([off(q) for q in ps]) - np.sign(o[0]) * .075); y = height(px, pz); i = len(v); n = 9; row = order[(k + (5 if name != 'in' else 0)) % len(order)]; u = np.linspace(0, 1, 9); u = u[::-1] if o[0] < 0 else u; u = 1 - u if True else u
            for (qx, qz), up in (((px, pz), .10), ((px, pz), 1.0), ((bx, bz), 1.0), ((bx, bz), .10)): v += list(zip(qx, -qz, y + up))
            for r in range(4):
                for j in range(8):
                    f.append((i + r * n + j, i + r * n + j + 1, i + (r + 1) % 4 * n + j + 1, i + (r + 1) % 4 * n + j)); v0, v1 = 1 - (row + .97) / 17, 1 - (row + .03) / 17; uv += [(u[j], v0), (u[j + 1], v0), (u[j + 1], v1), (u[j], v1)] if r == 0 else [(.01, v0)] * 4
            f += [(i, i + n, i + 2 * n, i + 3 * n), (i + 8, i + 3 * n + 8, i + 2 * n + 8, i + n + 8)]; uv += [(.01, v0)] * 8
        ob = mesh('adverts ' + name, v, f, 'advert', uv); bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()
    # tyres where a car would hit head-on, three rows deep behind a painted conveyor belt
    a, b = STOP - 42, STOP + 60; bm = bmesh.new(); me = bpy.data.meshes.new('tyre'); v, f = [], []; prof = [(.17, .02), (.2, 0), (.27, .0), (.325, .04), (.33, .11), (.325, .18), (.27, .22), (.2, .22), (.17, .2)]
    for i in range(20):
        g = 2 * math.pi * i / 20; v += [(r * math.cos(g), r * math.sin(g), h) for r, h in prof]
    for i in range(20):
        for k in range(8): f.append((i * 9 + k, (i + 1) % 20 * 9 + k, (i + 1) % 20 * 9 + k + 1, i * 9 + k + 1))
    ty = mesh('tyre', v, f, 'tyre', smooth_=True); pts = []
    for row in range(2):
        s = np.arange(a, b, .52); o = np.array([off_ - np.sign(off_) * (.62 + row * .64) for off_ in map(outer, s)]); x, z = beside(s + row * .26, o)
        for lv in range(5): pts.append(np.stack([x + rng.uniform(-.02, .02, len(s)), -z, height(x, z) + lv * .222], 1))
    pts = np.concatenate(pts); scatter('tyres', [ty], pts, np.ones(len(pts)), rng.uniform(0, 6, len(pts)), np.zeros(len(pts)))
    for k, q in enumerate(np.arange(a, b, 3.)): sweep('belt', q, min(q + 2.97, b), lambda s: outer(s) + IN * 1.66, [(-.02, .02), (-.02, 1.08), (.0, 1.08), (0., .02)], 'belt' if k % 2 else 'belt2', closed=True, floor='same', smooth_=False)
    # debris fence behind the outside barrier
    s = np.arange(lo, hi, .5); o = np.array([outer(q) for q in s]) - IN * .9; x, z = beside(s, o); y = height(x, z); n = len(s); run = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(z)))]); v = np.concatenate([np.stack([x, -z, y + .9], 1), np.stack([x, -z, y + 3.4], 1)]); f = [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)]; uv = [q for i in range(n - 1) for q in ((run[i], 0), (run[i + 1], 0), (run[i + 1], 2.5), (run[i], 2.5))]; mesh('fence', v, f, 'fence', uv)
    for up in (.95, 2.1, 3.4): sweep('cable', lo, hi, lambda q: outer(q) - IN * .9, [(.012 * math.cos(t), up + .012 * math.sin(t)) for t in (0, 2.1, 4.2)], 'post', closed=True, floor='same')
    tall = rod('fencepost', (0, 0, -.3), (0, 0, 3.5), .045, 'post'); q = Build(); s = np.arange(lo, hi, 4.); o = np.array([outer(k) for k in s]) - IN * .97; x, z = beside(s, o); tall.data.transform(tall.matrix_local); tall.matrix_local = Matrix(); scatter('fence posts', [tall], np.stack([x, -z, height(x, z)], 1), np.ones(len(s)), np.zeros(len(s)), np.zeros(len(s)))


def markers():
    """Polystyrene boards, 14 cm thick, pushed into the grass on the outside before the corner."""
    for d in (150, 100, 50):
        s = STOP - 34 - d; x, z = beside(s, -IN * (HALF + 2.5)); r = ROAD[int(s) % LAP]; e = bpy.data.objects.new(f'marker {d}', None); scene.collection.objects.link(e); e.location = (x, -z, height(x, z) - .05); e.rotation_euler = (math.radians(rng.uniform(-1.5, 1.5)), math.radians(rng.uniform(-1.5, 1.5)), math.atan2(-r[3], r[2]) - math.pi / 2)
        b = Build(e); b.box('foam', -.55, .55, -.07, .07, 0, 1.25); b.done(.02); words(str(d), .62, (0, -.0705, .78), 'number', e, .001, width=.95)


# --- the brick-web yard ----------------------------------------------------------------------------------------------------
def facade(b, wall, x0, x1, y, z0, z1, holes, thick=.3, frame='frame', bars=(2, 2), lit=True):
    """A wall facing -y with real openings: reveals, frames, glazing bars and glass set back in them."""
    xs = sorted({x0, x1, *[q for h in holes for q in h[:2]]}); zs = sorted({z0, z1, *[q for h in holes for q in h[2:4]]})
    for a, c in zip(zs, zs[1:]):  # join neighbouring pieces, so the wall has as few as possible
        start = None
        for i, (p, q) in enumerate(zip(xs, xs[1:])):
            solid = not any(h[0] <= (p + q) / 2 <= h[1] and h[2] <= (a + c) / 2 <= h[3] for h in holes)
            if solid and start is None: start = p
            if start is not None and (not solid or i == len(xs) - 2): b.box(wall, start, q if solid else p, y, y + thick, a, c); start = None
    for h in holes:
        p, q, a, c = h[:4]; nx, nz = h[4] if len(h) > 4 else bars; g = y + thick * .62; t = .055
        b.box('glass', p, q, g, g + .012, a, c)
        for k in range(nx + 1): m = p + (q - p) * k / nx; b.box(frame, max(p, m - t / 2 if 0 < k < nx else m - (t if k else 0)), min(q, m + t / 2 if 0 < k < nx else m + (0 if k else t)), g - .05, g + .04, a, c)
        for k in range(nz + 1): m = a + (c - a) * k / nz; b.box(frame, p, q, g - .045, g + .035, max(a, m - t / 2 if 0 < k < nz else m - (t if k else 0)), min(c, m + t / 2 if 0 < k < nz else m + (0 if k else t)))
        if a > z0 + .3: b.box('concrete', p - .08, q + .08, y - .07, y + thick * .5, a - .1, a)


def house(e, name, x, y, w, d, h, wall, front, back=None):
    """x, y: middle of the front wall. Hollow, with floors, lights and furniture to be seen through the glass."""
    b = Build(e); x0, x1 = x - w / 2, x + w / 2; T = .3; facade(b, wall, x0, x1, y, 0, h, front)
    for s in (0, 1):  # the sides, with windows as well: built facing -y and turned
        g = bpy.data.objects.new('side', None); scene.collection.objects.link(g); g.parent = e; g.rotation_euler.z = math.pi / 2 if s else -math.pi / 2; g.location = (x1 if s else x0, y + (0 if s else d), 0); q = Build(g); n = max(2, int(d // 2.4)); rows = [z for z in (1., 4.1, 7.0) if z + 1.5 < h - .5]; facade(q, wall, T, d - T, 0, 0, h, [(T + .5 + (d - 2 * T - 1) * (k + .2) / n, T + .5 + (d - 2 * T - 1) * (k + .8) / n, z, z + 1.6) for k in range(n) for z in rows]); q.done()
    g = bpy.data.objects.new('rear', None); scene.collection.objects.link(g); g.parent = e; g.rotation_euler.z = math.pi; g.location = (x, y + d, 0); q = Build(g); m = w / 2 - .7; n = max(2, int(w // 1.9)); rows = [z for z in (.8, 4.0, 6.95) if z + 1.7 < h - .4]
    facade(q, wall, -w / 2, w / 2, 0, 0, h, [(-m + 2 * m * (k + .16) / n, -m + 2 * m * (k + .84) / n, z, z + 1.8, (2, 2)) for k in range(n) for z in rows]); q.done(); b.box('inside', x0 + T, x1 - T, y + T, y + d - T, .02, .1)
    if back: words(back, 1.0, (0, -.06, 3.28), 'ink' if wall == 'plaster' else 'glow', g, .05, width=w - 1.)
    b.box('inside', x0 + T, x1 - T, y + d / 2 - .05, y + d / 2 + .05, .1, h - .2); b.box('inside', x0 + T, x0 + T + .02, y + T, y + d - T, .02, .1);
    for z in ([3.35, 6.3] if h > 7.5 else [3.35] if h > 5.2 else []): b.box('inside', x0 + T, x1 - T, y + T, y + d - T, z, z + .28)
    for z in ([3.3, 6.25, h - .32] if h > 7.5 else [3.3, h - .32] if h > 5.2 else [h - .32]):
        for k in range(3): b.box('lamp', x0 + w * (k + .5) / 3 - .5, x0 + w * (k + .5) / 3 + .5, y + 1.4, y + 1.6, z - .05, z)
    for z in ([.1, 3.63, 6.58] if h > 7.5 else [.1, 3.63] if h > 5.2 else [.1]):
        for k in range(int(w // 1.7)): cx = x0 + 1 + k * 1.7 + rng.uniform(-.2, .2); b.box('furniture', cx, cx + rng.uniform(.5, 1.2), y + rng.uniform(1.2, 2.), y + 2.6, z, z + rng.uniform(.7, 1.9))
    b.box('roof', x0 + .1, x1 - .1, y + .1, y + d - .1, h - .3, h - .05); P = .42
    for q in ((x0, x1, y, y + T), (x0, x1, y + d - T, y + d), (x0, x0 + T, y, y + d), (x1 - T, x1, y, y + d)): b.box(wall, *q, h, h + P); b.box('coping', q[0] - .05, q[1] + .05, q[2] - .05, q[3] + .05, h + P, h + P + .07)
    for k in range(2 if w > 6 else 1): cx = x0 + w * (.3 + .4 * k); cy = y + d * (.45 + .1 * k); b.box('machine', cx - .7, cx + .7, cy - .5, cy + .5, h + .1, h + 1.0); b.box('frame', cx - .55, cx + .55, cy - .515, cy - .5, h + .25, h + .85)
    b.box('steel', x1 - .42, x1 - .32, y - .1, y - .01, 0, h)  # downpipe
    b.done(); return b


def yard():
    p = D['site']; e = bpy.data.objects.new('yard', None); scene.collection.objects.link(e); eye = Vector(D['frames'][150]['eye']); e.location = (p['x'], -p['z'], p['y'] + .12); out = Vector((-p['inward'][0], p['inward'][2])).normalized(); to = Vector((eye.x - p['x'], -(eye.z - p['z']))).normalized(); f = (out * .8 + to * .5).normalized(); e.rotation_euler.z = math.atan2(f.y, f.x) + math.pi / 2
    b = Build(e); b.box('concrete', -14.2, 14.2, -11.2, 12.6, -4.5, -.02); b.box('pavers', -13.9, 13.9, -10.9, 12.3, -.02, .02)
    b.box('concrete', -14.2, 14.2, -11.2, -10.9, -.1, .13); b.done(.02)
    G = lambda x0, x1, n, z0, z1, gap=.35, bars=(2, 2): [(x0 + (x1 - x0) * k / n + gap / 2, x0 + (x1 - x0) * (k + 1) / n - gap / 2, z0, z1, bars) for k in range(n)]
    # CMS: a brick mill with tall steel windows
    house(e, 'CMS', 0, 4.4, 9., 7., 9.6, 'brick', [(-1.3, 1.3, 0, 2.7, (4, 1)), *G(-4.3, -1.5, 2, .7, 2.8, .3, (2, 3)), *G(1.5, 4.3, 2, .7, 2.8, .3, (2, 3)), *G(-4.3, 4.3, 5, 3.9, 6., .4, (3, 3)), *G(-4.3, 4.3, 5, 6.9, 9., .4, (3, 3))], 'brick-web')
    # Site: white, a glazed ground floor under timber
    house(e, 'Site', -9.1, 2.6, 8., 7., 6.6, 'plaster', [(-12.7, -5.5, .05, 2.9, (6, 1)), *G(-12.7, -5.5, 4, 4.1, 5.7, .5, (1, 1))], 'Site'); house(e, 'Parts', 9.1, 2.6, 8., 7., 6., 'cladding', [(6.0, 8.6, .0, 2.9, (4, 1)), *G(9.0, 12.7, 3, .9, 2.7, .3, (1, 2)), *G(5.5, 12.7, 6, 4.2, 5.3, .3, (1, 1))], 'Parts')
    house(e, 'Links', -10.2, -5.6, 5.6, 4.8, 4.3, 'brick', [(-12.6, -10.4, .7, 2.7, (3, 2)), (-9.9, -8.0, .0, 2.7, (2, 1))]); house(e, 'Donate', 10.2, -5.6, 5.6, 4.8, 4.3, 'plaster', [(7.9, 9.8, .0, 2.7, (2, 1)), (10.3, 12.7, .7, 2.7, (3, 2))])
    b = Build(e); b.box('timber', -13.1, -5.1, 2.48, 2.6, 3.05, 3.95); b.box('timber', -12.95, -5.25, .9, 2.55, 2.98, 3.1); b.box('frame', -1.9, 1.9, 3.0, 4.45, 2.95, 3.07); b.box('timber', 7.4, 13., -5.75, -5.6, 2.95, 3.85)
    for x, y, w, mat in ((-10.2, -5.6, 5., 'redsteel'), (10.2, -5.6, 5., 'redsteel')): b.box(mat, x - w / 2, x + w / 2, y - 1.15, y, 2.82, 2.9); b.box(mat, x - w / 2, x + w / 2, y - 1.19, y - 1.13, 2.62, 2.9)
    # the gate: a steel portal
    for s in (-1, 1): b.box('frame', s * 3.7 - .16, s * 3.7 + .16, -10.6, -10.3, 0, 4.6)
    b.box('frame', -4.1, 4.1, -10.62, -10.28, 4.6, 4.86); b.box('redsteel', -3.86, 3.86, -10.58, -10.32, 3.55, 4.6)
    for s in (-1, 1):  # railings either side
        for k in range(38): x = s * (4.05 + k * .26); b.box('frame', x - .011, x + .011, -10.48, -10.44, .1, 1.25)
        b.box('frame', *sorted((s * 3.8, s * 13.8)), -10.5, -10.42, 1.25, 1.31); b.box('frame', *sorted((s * 3.8, s * 13.8)), -10.5, -10.42, .12, .17)
        b.box('machine', s * 1.7 - .22, s * 1.7 + .22, -10.65, -10.25, 0, 1.12); b.box('glow', s * 1.7 - .12, s * 1.7 + .12, -10.665, -10.65, .78, .98)
        b.box('concrete', *sorted((s * 3.0, s * 5.6)), -3.4, -2.2, 0, .5); b.box('soil', *sorted((s * 3.1, s * 5.5)), -3.3, -2.3, .4, .52); b.box('timber', *sorted((s * 3.2, s * 5.4)), -3.85, -3.45, .4, .47)
        for x in (3.4, 5.2): b.box('frame', s * x - .05, s * x + .05, -3.8, -3.5, 0, .4)
    b.done()
    for text, size, at, mat, w in (('BrickBot', .78, (0, -10.6, 4.06), 'glow', 6.8), ('CMS', .85, (0, 4.36, 3.4), 'glow', 3.2), ('Site', .74, (-9.1, -.96, 6.12), 'ink', 4), ('Parts', .62, (9.1, -.94, 5.64), 'glow', 4), ('Links', .6, (-10.2, -5.65, 3.55), 'glow', 4), ('Donate', .56, (10.2, -5.8, 3.4), 'glow', 4.6)): words(text, size, at, mat, e, .04, width=w)
    for x, y in ((-5.4, -7.8), (5.4, -7.8), (-4.9, 1.), (4.9, 1.)): rod('pole', (x, y, 0), (x, y, 4.1), .05, 'frame', e, r2=.035); q = Build(e); q.box('frame', x - .32, x + .32, y - .09, y + .09, 4.1, 4.17); q.box('lamp', x - .28, x + .28, y - .06, y + .06, 4.08, 4.1); q.done(0)
    bpy.context.view_layer.update(); return e


# --- things that grow ----------------------------------------------------------------------------------------------------
def trees_of(m):
    """A material's own nodes and those of the groups inside it, where the scans keep their shading."""
    todo, got = [m.node_tree], []
    while todo:
        t = todo.pop()
        if t in got: continue
        got.append(t); todo += [n.node_tree for n in t.nodes if n.type == 'GROUP' and n.node_tree]
    return got


def greener():
    """The scanned grass is a meadow in late summer, and this lawn is watered; the leaves are lifted a little too."""
    for m in bpy.data.materials:
        tint = next((c for k, c in (('grass_medium', (1.5, 2.0, .85, 1)), ('jacaranda', (1.7, 1.75, 1.2, 1)), ('tree_small', (1.4, 1.5, 1.1, 1)), ('island', (1.4, 1.5, 1.1, 1)), ('fir_tree', (1.35, 1.5, 1.1, 1))) if m.name.startswith(k)), None)
        if not tint or 'trunk' in m.name or 'bark' in m.name: continue
        for t, b in [(t, n) for t in trees_of(m) for n in t.nodes if n.type == 'BSDF_PRINCIPLED' and n.inputs['Base Color'].links]:
            src = b.inputs['Base Color'].links[0].from_socket; k = t.nodes.new('ShaderNodeMix'); k.data_type = 'RGBA'; k.blend_type = 'MULTIPLY'; k.inputs[0].default_value = 1; k.inputs[7].default_value = tint; t.links.new(src, k.inputs[6]); t.links.new(k.outputs[2], b.inputs['Base Color'])


def lawn(kinds, x, z, size, yaw, pick, wild, cell, whole, tiles=64):
    """Two million clumps of grass, most of them planted as square metres of turf: Blender prepares every copy again for every frame, which took longer than drawing them.
    The turf is cut from the lawn itself, and each square gets a piece as dense, tall and wild as what belongs there. Squares cut by an edge keep their separate clumps."""
    pickr = np.random.default_rng(5); order = np.argsort(cell[whole], kind='stable'); i = np.flatnonzero(whole)[order]; ids, first, n = np.unique(cell[i], return_index=True, return_counts=True)
    kind_of = np.stack([np.log(n) * 2, np.add.reduceat(size[i], first) / n * 4, np.add.reduceat(wild[i], first) / n * 4], 1); chosen = [int(pickr.integers(len(ids)))]; gap = np.full(len(ids), 1e9)
    for _ in range(tiles // 2 - 1): gap = np.minimum(gap, ((kind_of - kind_of[chosen[-1]]) ** 2).sum(1)); chosen.append(int(gap.argmax()))  # half of them as different as can be, half as they come
    chosen = np.array(chosen + pickr.choice(len(ids), tiles - len(chosen), replace=False).tolist()); turf = []
    for t in chosen:
        made = []
        for j in i[first[t]:first[t] + n[t]]:
            o = bpy.data.objects.new('clump', kinds[pick[j]].data); scene.collection.objects.link(o); o.location = (x[j] % 1 - .5, .5 - z[j] % 1, 0); o.rotation_euler = (0, 0, yaw[j]); o.scale = (size[j],) * 3; made.append(o)
        made[0].data = made[0].data.copy()
        with bpy.context.temp_override(active_object=made[0], object=made[0], selected_objects=made, selected_editable_objects=made): bpy.ops.object.join()
        o = made[0]; bpy.context.view_layer.update(); o.data.transform(o.matrix_world); o.scale = (1, 1, 1); turf.append(o)
    far = ((kind_of[:, None] - kind_of[chosen][None]) ** 2).sum(2); best = np.argsort(far, 1)[:, :3]; which = best[np.arange(len(ids)), pickr.integers(0, 3, len(ids))]
    cx, cz = np.floor(x[i[first]]) + .5, np.floor(z[i[first]]) + .5; turn = pickr.integers(0, 4, len(ids)) * math.pi / 2; gx, gy = height(cx + .5, cz) - height(cx - .5, cz), height(cx, cz - .5) - height(cx, cz + .5); c, s = np.cos(turn), np.sin(turn)
    scatter('turf', turf, np.stack([cx, -cz, height(cx, cz) - .035], 1), np.ones(len(ids)), turn, which, np.stack([np.arctan(gy * c - gx * s), -np.arctan(gx * c + gy * s)], 1))
    k = ~whole; scatter('grass', kinds, np.stack([x[k], -z[k], height(x[k], z[k]) - .035], 1), size[k], yaw[k], pick[k]); print('turf', len(ids), 'clumps', k.sum(), 'instead of', len(x))


def nature(e):
    eyes = np.array([[q['eye'][0], q['eye'][2]] for q in D['frames'][::12]]); inv = np.array(e.matrix_world.inverted())
    def in_yard(x, z, m=0.): lx = inv[0, 0] * x - inv[0, 1] * z + inv[0, 3]; ly = inv[1, 0] * x - inv[1, 1] * z + inv[1, 3]; return (np.abs(lx) < 14.2 + m) & (ly > -11.2 - m) & (ly < 12.6 + m)
    # grass: thick near the camera's path, thinning out where the ground's own texture takes over
    n = 9200000; x = rng.uniform(75, 300, n).astype(np.float32); z = rng.uniform(20, 215, n).astype(np.float32); d = np.full(n, 1e9, np.float32)
    for q in eyes: d = np.minimum(d, np.hypot(x - q[0], z - q[1]))
    keep = rng.random(n) < np.clip(1.25 - d / 34, .09, 1); x, z, d = x[keep], z[keep], d[keep]; off, s = to_road(x, z); a = np.abs(off); wall = np.where(off * IN < 0, np.abs([outer(q) for q in s]), HALF + 5.6); bed = np.array([(trap(q) - .15) / .85 for q in s]); out = off * IN < 0
    near = HALF + np.where(((~out) & (s > STOP - 35) & (s < STOP + 31)) | (out & (((s > STOP + 41) & (s < STOP + 105)) | ((s > STOP - 109) & (s < STOP - 59)))), 1.3, .12); ok = (a > near) & ~in_yard(x, z) & ~(out & (bed > .0) & (a > HALF + 3.1) & (a < HALF + 3.1 + (wall - 1.6 - HALF - 3.1) * bed)); cell = (np.floor(x) * 1000 + np.floor(z)).astype(np.int64); whole = ~np.isin(cell, cell[~ok]); cell, whole = cell[ok], whole[ok]; x, z, d, a, wall = x[ok], z[ok], d[ok], a[ok], wall[ok]
    wild = smooth((a - wall - .2) / 1.5); lush = .5 + .5 * np.sin(x * .13 + 1.7 * np.sin(z * .09)) * np.cos(z * .11); size = (.72 + .6 * wild) * (.75 + .5 * rng.random(len(x))) * (.85 + .3 * lush) * np.clip(.7 + d / 42, 1, 2.2)
    names = [f'grass_medium_01_{k}_LOD1' for k in ('small_a', 'small_b', 'mid_b', 'mid_c', 'tiny_a', 'tiny_d', 'large_a', 'large_b', 'mid_a', 'tall_a', 'tall_b', 'tall_c')]; kinds = load('grass_medium_01', *names); short = rng.choice([0, 0, 1, 1, 2, 3, 4, 5], len(x)); tall = rng.integers(0, 12, len(x)); yaw = rng.uniform(0, 6.28, len(x)); lawn(kinds, x, z, size, yaw, np.where(rng.random(len(x)) < wild, tall, short), wild, cell, whole)
    m = 2600; x = rng.uniform(100, 290, m); z = rng.uniform(40, 200, m); off, s = to_road(x, z); w = np.where(off * IN < 0, np.abs([outer(q) for q in s]), HALF + 5.6); ok = (np.abs(off) > w + .8) & ~in_yard(x, z, .3); x, z = x[ok], z[ok]; kinds = load('dandelion_01', *[f'dandelion_01_{k}_LOD1' for k in 'abc']) + load('shrub_04', *[f'shrub_04_{k}_LOD1' for k in 'abcd']); scatter('weeds', kinds, np.stack([x, -z, height(x, z)], 1), rng.uniform(1., 2.4, len(x)), rng.uniform(0, 6, len(x)), rng.integers(0, 7, len(x)))
    # shrubs in the planters and along the back of the barriers
    bushes = load('searsia_lucida', *[f'searsia_lucida_{k}_LOD0' for k in 'abcde']); pts, size = [], []
    for sx in (-1, 1):
        for k in range(6): q = e.matrix_world @ Vector((sx * (3.3 + k * .4), -2.8 + rng.uniform(-.2, .2), .5)); pts.append(tuple(q)); size.append(rng.uniform(.45, .7))
        for k in range(7): q = e.matrix_world @ Vector((sx * 14.9, -8 + k * 3, 0)); pts.append((q.x, q.y, float(height(q.x, -q.y)))); size.append(rng.uniform(.6, 1.))
    s = rng.uniform(STOP - 120, STOP + 150, 150); o = np.array([outer(q) for q in s]) - IN * rng.uniform(2.5, 16, 150); x, z = beside(s, o); pts += list(zip(x, -z, height(x, z))); size += list(rng.uniform(.6, 1.7, 150)); scatter('bushes', bushes, pts, size, rng.uniform(0, 6, len(pts)), rng.integers(0, 5, len(pts)))
    # trees: groves round the corner, then forest up the hills
    kinds = [*load('fir_tree_01', 'fir_tree_01_a_LOD1', 'fir_tree_01_b_LOD1', 'fir_tree_01_c_LOD1'), *load('jacaranda_tree', 'jacaranda_tree_LOD1'), *load('tree_small_02', 'tree_small_02_LOD1'), *load('island_tree_01', 'island_tree_01_LOD1')]; base = np.array([1., 1., 1.05, .8, 2.5, 2.2])
    m = 26000; r = 30 + 640 * np.sqrt(rng.random(m)); t = rng.uniform(0, 2 * math.pi, m); x, z = 190 + r * np.cos(t), 110 + r * np.sin(t); off, s = to_road(x, z, 3); a = np.abs(off); y = height(x, z); clump = np.sin(x * .031 + 2 * np.sin(z * .017)) * np.cos(z * .037 + 1.3 * np.sin(x * .021)); hill = y > 9
    eyeline = np.zeros(m, bool); 
    for q in D['frames'][::8]:  # nothing grows between the camera and what it looks at
        ex, ez = q['eye'][0], q['eye'][2]; lx, lz = q['look'][0] - ex, q['look'][2] - ez; ll = math.hypot(lx, lz); al = ((x - ex) * lx + (z - ez) * lz) / ll; ac = np.abs((x - ex) * lz - (z - ez) * lx) / ll; eyeline |= (al > -8) & (al < ll + 22) & (ac < 7 + al * .45)
    ok = (a > HALF + 25) & ~in_yard(x, z, 6) & ~eyeline & np.where(hill, rng.random(m) < .9, (clump > .28) & (rng.random(m) < .42)) & ~((np.abs(z - 128) < 34) & (x < 90) & (x > -120)); x, z, y, hill, clump = x[ok], z[ok], y[ok], hill[ok], clump[ok]; k = len(x); conifer = rng.random(k) < np.where(hill, .5 + .45 * np.sign(np.sin(x * .013) * np.cos(z * .016)), .18); pick = np.where(conifer, rng.integers(0, 3, k), rng.choice([3, 4, 4, 5], k)); size = base[pick] * rng.uniform(.75, 1.25, k); q = [(s_, d_, p_, h_) for s_, d_, p_, h_ in ((-104, 7, 5, 1.1), (-92, 9, 4, 1.), (-80, 14, 3, .95), (-66, 20, 4, 1.4), (-55, 24, 3, 1.1), (-42, 22, 0, 1.1), (-34, 21, 1, 1.1), (-24, 23, 3, 1.05), (-13, 19, 0, 1.15), (-6, 21, 1, 1.), (4, 22, 3, 1.), (18, 16, 2, 1.1))]
    for s_, d_, p_, h_ in q:
        tx, tz = beside(STOP + s_, outer(STOP + s_) - IN * d_); far = np.hypot(eyes[:, 0] - tx, eyes[:, 1] - tz).min()
        if far < 11: print('left out a tree', s_, round(far, 1)); continue
        x, z, y, pick, size = np.append(x, tx), np.append(z, tz), np.append(y, height(tx, tz)), np.append(pick, p_), np.append(size, base[p_] * h_)
    k = len(x); scatter('trees', kinds, np.stack([x, -z, y - .15], 1), size, rng.uniform(0, 6.28, k), pick); print('trees', k)


def grandstand():
    """Seen from far off, down the main straight."""
    for a0, length in ((-70, 46), (-18, 46), (34, 46)):
        s = a0 + length / 2; x, z = beside(s, -(HALF + 9)); r = ROAD[int(s) % LAP]; e = bpy.data.objects.new('stand', None); scene.collection.objects.link(e); e.location = (x, -z, height(x, z)); e.rotation_euler.z = math.atan2(-r[3], r[2]); b = Build(e); L = length / 2; seat = []
        for k in range(14): b.box('concrete', -L, L, k * .9, k * .9 + .95, 0, .8 + k * .52); seat += [(-L + .4 + j * .55, k * .9 + .5, .8 + k * .52) for j in range(int(length / .55) - 1) if 9 != j % 18]
        b.box('white', -L - .4, L + .4, -1.4, 14, 12.0, 12.25); b.box('redsteel', -L - .4, L + .4, -1.55, -1.35, 11.6, 12.4); b.box('concrete', -L, L, 12.6, 13, 0, 9)
        for k in range(6): q = -L + length * k / 5; b.box('post', q - .15, q + .15, 12.9, 13.2, 0, 12); b.box('post', q - .1, q + .1, -1.2, 13, 11.7, 12)
        b.done(0); q = Build(); q.box('seat', -.2, .2, -.2, .2, .32, .38); q.box('seat', -.2, .2, .17, .22, .36, .75); q.done(0); one = bpy.data.objects['b_seat']; one.name = 'chair'; at = [e.matrix_basis @ Vector(p) for p in seat]; scatter('seats', [one], [tuple(p) for p in at], np.ones(len(at)), np.full(len(at), e.rotation_euler.z), np.zeros(len(at)))
    g = D['gates'][0]; x, z = beside(g, 0); r = ROAD[g]; e = bpy.data.objects.new('bridge', None); scene.collection.objects.link(e); e.location = (x, -z, height(x, z)); e.rotation_euler.z = math.atan2(-r[3], r[2]) - math.pi / 2; b = Build(e)
    for s in (-1, 1): b.box('concrete', s * 15 - .5, s * 15 + .5, -1.2, 1.2, -1, 7.4); b.box('post', *sorted((s * 15.2, s * 15.6)), -1.4, 1.4, 7.4, 11)
    b.box('post', -16, 16, -1.5, 1.5, 7.4, 7.75); b.box('redsteel', -16, 16, -1.62, -1.5, 7.3, 9.9); b.box('redsteel', -16, 16, 1.5, 1.62, 7.3, 9.9); b.box('post', -16.2, 16.2, -1.7, 1.7, 9.9, 10.05); b.done(.02); words('Projects', 2.1, (0, -1.64, 8.55), 'sign', e, .05); words('Projects', 2.1, (0, 1.64, 8.55), 'sign', e, .05, math.pi)


# --- light, car, camera ----------------------------------------------------------------------------------------------------
def light():
    w = scene.world or bpy.data.worlds.new('sky'); scene.world = w; w.use_nodes = True; t = w.node_tree; t.nodes.clear(); img = bpy.data.images.load(os.path.join(ASSETS, 'table_mountain_2_puresky', 'table_mountain_2_puresky.exr')); W, H = img.size; px = np.empty(W * H * 4, np.float32); img.pixels.foreach_get(px); lum = px.reshape(H, W, 4)[..., :3].sum(2); small = lum[:H // 8 * 8, :W // 8 * 8].reshape(H // 8, 8, W // 8, 8).mean((1, 3)); j, i = np.unravel_index(small.argmax(), small.shape); az = -(((i + .5) / small.shape[1]) - .5) * 2 * math.pi; el = ((j + .5) / small.shape[0] - .5) * math.pi; print('sun in the sky picture: azimuth', round(math.degrees(az)), 'height', round(math.degrees(el)))
    sun = Vector((.30, -.92, .0)).normalized(); want = math.atan2(sun.y, sun.x); up = math.radians(21); c = t.nodes.new('ShaderNodeTexCoord'); m = t.nodes.new('ShaderNodeMapping'); m.inputs['Rotation'].default_value[2] = az - want; tex = t.nodes.new('ShaderNodeTexEnvironment'); tex.image = img; bg = t.nodes.new('ShaderNodeBackground'); bg.inputs[1].default_value = 1.25; o = t.nodes.new('ShaderNodeOutputWorld')
    t.links.new(c.outputs['Generated'], m.inputs[0]); t.links.new(m.outputs[0], tex.inputs[0]); cap = t.nodes.new('ShaderNodeMix'); cap.data_type = 'RGBA'; cap.blend_type = 'DARKEN'; cap.inputs[0].default_value = 1; cap.inputs[7].default_value = (3, 3, 3, 1); t.links.new(tex.outputs[0], cap.inputs[6]); t.links.new(cap.outputs[2], bg.inputs[0]); t.links.new(bg.outputs[0], o.inputs[0])
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = 9.5; l.angle = math.radians(.6); l.color = (1., .82, .62); s = bpy.data.objects.new('sun', l); scene.collection.objects.link(s); d = Vector((math.cos(want) * math.cos(up), math.sin(want) * math.cos(up), math.sin(up))); s.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()


def haze(done=set()):
    """Distance turns everything a little towards the colour of the sky. Far cheaper than real mist. Put on each surface before it is cut out, or gaps between leaves would fill with it."""
    for m in bpy.data.materials:
        if not m.use_nodes or not m.users: continue
        for t, b in [(t, n) for t in trees_of(m) if t not in done for n in t.nodes if n.type == 'BSDF_PRINCIPLED' and n.outputs[0].links]:
            done.add(t)
            ends = [l.to_socket for l in b.outputs[0].links]; ray, mul, exp, inv, gate, part, vis, em, mix = [t.nodes.new('ShaderNode' + k) for k in ('CameraData', 'Math', 'Math', 'Math', 'Math', 'Math', 'LightPath', 'Emission', 'MixShader')]; L = t.links.new
            mul.operation = part.operation = gate.operation = 'MULTIPLY'; mul.inputs[1].default_value = -1 / 2600; exp.operation = 'EXPONENT'; inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1; em.inputs[0].default_value = (.56, .60, .66, 1); em.inputs[1].default_value = .85
            a = b.inputs['Alpha']; part.inputs[1].default_value = a.default_value
            if a.links: L(a.links[0].from_socket, part.inputs[1])
            L(ray.outputs['View Distance'], mul.inputs[0]); L(mul.outputs[0], exp.inputs[0]); L(exp.outputs[0], inv.inputs[1]); L(inv.outputs[0], gate.inputs[0]); L(vis.outputs['Is Camera Ray'], gate.inputs[1]); L(gate.outputs[0], part.inputs[0]); L(part.outputs[0], mix.inputs[0]); L(b.outputs[0], mix.inputs[1]); L(em.outputs[0], mix.inputs[2])
            for e in ends: L(mix.outputs[0], e)


def action():
    root = bpy.data.objects.new('car', None); scene.collection.objects.link(root); bpy.data.objects['body'].parent = root; hubs = []
    for o in [o for o in bpy.data.objects if o.name.startswith('wheel_') and o.type == 'EMPTY']: h = bpy.data.objects.new('hub', None); scene.collection.objects.link(h); h.parent = root; h.location = o.location; o.location = (0, 0, 0); o.parent = h; hubs.append((h, o))
    cam = bpy.data.objects.new('camera', bpy.data.cameras.new('camera')); scene.collection.objects.link(cam); scene.camera = cam; cam.data.sensor_fit = 'VERTICAL'; cam.data.clip_end = 3000; cam.data.dof.use_dof = False
    for f, q in enumerate(D['frames']):
        x, y, z, dx, dz = q['car']; ahead, behind = [float(height(x + dx * k, z + dz * k)) for k in (1.7, -1.7)]; root.location = (x, -z, y + .05); root.rotation_euler = (0, -math.atan2(ahead - behind, 3.4), math.atan2(-dz, dx)); root.keyframe_insert('location', frame=f); root.keyframe_insert('rotation_euler', frame=f)
        for h, w in hubs: h.rotation_euler.z = -math.atan(3.5 * q['bend'] * 1.6) if w.name[6] == 'F' else 0; h.keyframe_insert('rotation_euler', frame=f); w.rotation_euler = (0, q['s'] / .345, 0); w.keyframe_insert('rotation_euler', frame=f)
        a, b = Vector((q['eye'][0], -q['eye'][2], q['eye'][1])), Vector((q['look'][0], -q['look'][2], q['look'][1])); cam.location = a; cam.rotation_mode = 'QUATERNION'; r = (b - a).to_track_quat('-Z', 'Y')
        if f and r.dot(cam.rotation_quaternion) < 0: r.negate()
        cam.rotation_quaternion = r; cam.data.sensor_height = 24; cam.data.lens = 12 / math.tan(math.radians(q['fov']) / 2); cam.data.shift_x = -.2 * q['side'] * 1.0
        for o, k in ((cam, 'location'), (cam, 'rotation_quaternion'), (cam.data, 'lens'), (cam.data, 'shift_x')): o.keyframe_insert(k, frame=f)


t0 = time.time(); terrain(); circuit(); barriers(); markers(); place = yard(); nature(place); greener(); grandstand(); light(); action(); haze(); print('built in', round(time.time() - t0), 's')

r = scene.render; r.engine = 'CYCLES'; c = scene.cycles; prefs = bpy.context.preferences.addons['cycles'].preferences; prefs.compute_device_type = 'METAL'; prefs.get_devices()
for d in prefs.devices: d.use = d.type == 'METAL'
c.device = 'GPU'; c.samples = SAMPLES; c.use_adaptive_sampling = True; c.adaptive_threshold = .03; c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_use_gpu = True; c.max_bounces = 6; c.diffuse_bounces = 2; c.glossy_bounces = 3; c.transmission_bounces = 4; c.transparent_max_bounces = 48; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 6
r.resolution_x = WIDTH; r.resolution_y = round(WIDTH * 9 / 16); r.use_persistent_data = True; scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Medium High Contrast'; scene.view_settings.exposure = .45
os.makedirs(os.path.join(OUT, 'frames'), exist_ok=True); still = lambda f: f and all(abs(a - b) < 1e-3 for k in ('eye', 'look', 'car') for a, b in zip(D['frames'][f][k], D['frames'][f - 1][k]))
if '-' in args[0]: a, b = map(int, args[0].split('-')); wanted = [f for n, step in enumerate((8, 4, 2, 1)) for f in range(a, b + 1) if f % step == 0 and (n == 0 or f % (step * 2))]  # every eighth first, so it can be judged early
else: wanted = [int(q) for q in args[0].split(',')]
# film/between.py makes the pictures in between, from how far away everything is, which pixels are the car, and where the car and the camera are at each third of a frame
import OpenImageIO as oiio
STEPS = 3; vl = scene.view_layers[0]; vl.use_pass_z = vl.use_pass_object_index = True; im = r.image_settings; car, cam, where = bpy.data.objects['car'], scene.camera, []
for o in car.children_recursive: o.pass_index = 1
for k in range((len(D['frames']) - 1) * STEPS + 1): scene.frame_set(k // STEPS, subframe=k % STEPS / STEPS); where.append(dict(cam=[list(q) for q in cam.matrix_world], car=[list(q) for q in car.matrix_world], lens=cam.data.lens / cam.data.sensor_height, shift=cam.data.shift_x))
json.dump(dict(steps=STEPS, where=where), open(os.path.join(OUT, 'where.json'), 'w'))
for f in wanted:
    path = os.path.join(OUT, 'frames', f'{f:04d}'); t0 = time.time()
    if '-' in args[0] and (os.path.exists(path + '.png') or still(f)): continue  # done before, or the same as the frame before it
    scene.frame_set(f); bpy.ops.render.render(); got = bpy.data.images['Render Result']
    im.media_type = 'MULTI_LAYER_IMAGE'; im.file_format = 'OPEN_EXR_MULTILAYER'; im.color_depth = '32'; got.save_render(path + '.exr'); src = oiio.ImageInput.open(path + '.exr'); part = 0; found = {}
    while src.seek_subimage(part, 0):
        names = src.spec().channelnames; px = src.read_image(part, 0, 0, len(names), 'float')
        for q, n in enumerate(names):
            for key in ('Depth', 'Index'):
                if key in n: found[key] = px[..., q]
        part += 1
    src.close(); np.savez_compressed(path + '.npz', depth=np.minimum(found['Depth'], 5e4).astype(np.float32), car=found['Index'] > .5); os.remove(path + '.exr')
    im.media_type = 'IMAGE'; im.file_format = 'PNG'; im.color_mode = 'RGB'; im.color_depth = '8'; got.save_render(path + '.png'); print('FRAME', f, round(time.time() - t0, 1), 's', flush=True)  # the picture last: it marks the frame as done
