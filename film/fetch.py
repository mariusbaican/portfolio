"""Downloads the scanned plants, materials and sky for the film from Poly Haven (all CC0) into film/assets: python3 film/fetch.py"""
import concurrent.futures as cf, hashlib, json, os, urllib.request

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'assets')
WANT = {'fir_tree_01': '1k', 'jacaranda_tree': '1k', 'tree_small_02': '1k', 'island_tree_01': '1k', 'searsia_lucida': '1k', 'shrub_04': '1k', 'grass_medium_01': '2k', 'grass_bermuda_01': '2k', 'dandelion_01': '1k',
        'asphalt_track': '2k', 'asphalt_04': '2k', 'grass_ground': '2k', 'red_brick': '2k', 'plastered_wall': '2k', 'concrete_wall_008': '2k', 'concrete_pavers': '2k', 'gravel_floor': '2k', 'table_mountain_2_puresky': '4k'}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'asset-fetch'}), timeout=300) as r: return r.read()


def save(folder, name, info):
    root = os.path.realpath(os.path.join(HERE, folder)); path = os.path.realpath(os.path.join(root, name))
    if not path.startswith(root + os.sep): raise ValueError(f'{name} would land outside {root}')
    if os.path.exists(path) and os.path.getsize(path) == info['size']: return
    data = get(info['url'])
    if hashlib.md5(data).hexdigest() != info['md5']: raise ValueError(f'{name} arrived damaged')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f: f.write(data)


jobs = []
for key, res in WANT.items():
    d = json.loads(get(f'https://api.polyhaven.com/files/{key}'))
    if 'hdri' in d: jobs.append((key, key + '.exr', d['hdri'][res]['exr'])); continue
    b = d['blend'][res]['blend']; jobs.append((key, key + '.blend', b)); jobs += [(key, n, i) for n, i in b['include'].items()]
with cf.ThreadPoolExecutor(6) as ex: list(ex.map(lambda j: save(*j), jobs))
print(len(jobs), 'files,', sum(j[2]['size'] for j in jobs) // 10 ** 6, 'MB')
