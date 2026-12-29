"""Blender's python: packs the photographs from trees.py into two small pictures."""
import bpy, os, sys, numpy as np
src, cell, out = sys.argv[sys.argv.index('--') + 1:]; cell = int(cell); K = ['oak', 'ash', 'poplar', 'pine']; AZ, EL = 8, 2
W, H = AZ * cell, len(K) * EL * cell; sheets = {n: np.zeros((H, W, 4), np.float32) for n in 'cn'}
for n in 'cn':
    for k, kind in enumerate(K):
        for e in range(EL):
            for a in range(AZ):
                im = bpy.data.images.load(f'{src}/{kind}-{n}-{e}-{a}.exr'); im.colorspace_settings.name = 'Non-Color'; p = np.empty(cell * cell * 4, np.float32); im.pixels.foreach_get(p); p = p.reshape(cell, cell, 4)[::-1]; y = (k * EL + e) * cell; sheets[n][y:y + cell, a * cell:(a + 1) * cell] = p; bpy.data.images.remove(im)
def bleed(x, a):  # carry colour past the edges, or they get dark rims when shrunk
    c = np.where(a > .02, x / np.maximum(a, .02), 0); w = (a > .02).astype(np.float32)
    for s in (1, 2, 4, 8, 16):
        cc, ww = c * w, w.copy()
        for dy, dx in ((s, 0), (-s, 0), (0, s), (0, -s)): cc += np.roll(c * w, (dy, dx), (0, 1)); ww += np.roll(w, (dy, dx), (0, 1))
        c = np.where(w > 0, c, cc / np.maximum(ww, 1e-6)); w = np.maximum(w, (ww > 0).astype(np.float32))
    return c
a = sheets['c'][..., 3:]; col = np.clip(bleed(sheets['c'][..., :3], a), 0, 1); col = np.sqrt(col); nor = bleed(sheets['n'][..., :3], sheets['n'][..., 3:])
np.savez_compressed(out, col=(np.concatenate([col, a], -1) * 255).round().astype(np.uint8), nor=(np.clip(nor, 0, 1) * 255).round().astype(np.uint8))
