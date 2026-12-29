import json,subprocess,sys,os
from concurrent.futures import ThreadPoolExecutor
UA='LowSunGame/1.0'
def get(u,o):
    if os.path.exists(o) and os.path.getsize(o)>0:return
    os.makedirs(os.path.dirname(o),exist_ok=True)
    subprocess.run(['curl','-s','-f','--retry','3','-A',UA,'-o',o,u],check=True)
def files(i):return json.loads(subprocess.run(['curl','-s','-A',UA,f'https://api.polyhaven.com/files/{i}'],capture_output=True).stdout)
jobs=[]
for m in sys.argv[2:]:
    j=files(m)
    if sys.argv[1]=='m':
        g=j['gltf']['1k']['gltf'];jobs.append((g['url'],f'src/{m}/{m}.gltf'))
        for k,v in g['include'].items():jobs.append((v['url'],f'src/{m}/{k}'))
        for k in j:
            if 'lpha' in k:
                x=j[k]['1k'];x=x.get('png') or x.get('jpg');jobs.append((x['url'],f'src/{m}/textures/{k}.png'))
    else:
        for k,v in j.items():
            if k in('Diffuse','nor_gl','Rough','AO','Displacement') and '1k' in v and 'jpg' in v['1k']:
                jobs.append((v['1k']['jpg']['url'],f'tex/{m}/{k}.jpg'))
with ThreadPoolExecutor(8) as p:list(p.map(lambda a:get(*a),jobs))
print(len(jobs))
