"""The sky: the upper half of a photograph of a real one (kloofendal_48d_partly_cloudy_puresky, Poly Haven, CC0), turned so its sun is in the middle.
The disc of the sun is taken out, since the scene has its own; brightness is stored as a square root, 4 times white at most.
Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/sky.py"""
import bpy, json, os, urllib.request
import numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); KEY = 'kloofendal_48d_partly_cloudy_puresky'; W, H = 3072, 1536
src = os.path.join(ROOT, 'film/assets', KEY, KEY + '.hdr')
def get(url): return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'asset-fetch'}), timeout=300).read()
if not os.path.exists(src):
    os.makedirs(os.path.dirname(src), exist_ok=True); open(src, 'wb').write(get(json.loads(get(f'https://api.polyhaven.com/files/{KEY}'))['hdri']['4k']['hdr']['url']))
i = bpy.data.images.load(src); i.scale(W, H); a = np.array(i.pixels[:], dtype=np.float32).reshape(H, W, 4)[..., :3]
y, x = np.unravel_index(a.mean(2).argmax(), (H, W)); print('sun at', (y / H - .5) * 180, 'degrees up'); a = np.roll(a, W // 2 - x, 1)[H // 2:]
print('average', a.mean((0, 1)), 'low', a[8:60].mean((0, 1)), 'clipped', (a.max(2) > 4).mean())
out = np.ones((H // 2, W, 4), np.float32); out[..., :3] = np.sqrt(np.clip(a / 4, 0, 1))
o = bpy.data.images.new('sky', W, H // 2); o.colorspace_settings.name = 'Non-Color'; o.pixels = out.ravel().tolist(); o.filepath_raw = os.path.join(ROOT, 'public/surfaces/sky.webp'); o.file_format = 'WEBP'
bpy.context.scene.render.image_settings.file_format = 'WEBP'; o.save(quality=90); print(os.path.getsize(o.filepath_raw) // 1024, 'KB')
