"""Final web pass over src/assets: normals and foliage tolerate stronger compression; unused maps are dropped."""
from PIL import Image
import glob, os
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'assets')
for f in ('wood_n', 'stone_d'):
    p = f'{D}/{f}.webp'
    if os.path.exists(p): os.remove(p)
tot = [0, 0]
for p in glob.glob(D + '/*.webp'):
    n = os.path.basename(p); a = os.path.getsize(p); im = Image.open(p); im.load()
    q, aq = (52, 70) if n.endswith('_leaf.webp') else (66, 80) if n.endswith('_n.webp') else (70, 85)
    if n.startswith(('asphalt_', 'impostor')): q += 8
    im.save(p + '.t', 'WEBP', quality=q, method=6, exact=False, alpha_quality=aq)
    if os.path.getsize(p + '.t') < a * .93: os.replace(p + '.t', p)
    else: os.remove(p + '.t')
    tot[0] += a; tot[1] += os.path.getsize(p)
print([x // 1024 for x in tot])
