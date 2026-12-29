"""CC0 Poly Haven surface scans -> compact WebP sets: *_d = albedo + height in alpha, *_n = normal xy + roughness + AO."""
import sys
from common import *
T='/tmp/x/tex'
def L(n,k,m,s): 
    p=f'{T}/{n}/{k}.jpg'
    return img(p,s,m) if os.path.exists(p) else np.full((s,s)+((3,) if m=='RGB' else ()),255,np.uint8)
S=dict(asphalt=('asphalt_02',1024),asphalt2=('asphalt_04',1024),rock=('rock_face_03',1024),cliff=('marble_cliff_03',1024),grass=('forrest_ground_01',1024),dry=('withered_grass',1024),dirt=('rocky_trail',1024),gravel=('gravel_floor',512),stonewall=('rock_wall_10',512),wood=('wood_planks_grey',512))
for o,(n,s) in S.items():
    d=L(n,'Diffuse','RGB',s);h=L(n,'Displacement','L',s).astype(np.float32);h=(h-np.percentile(h,1))/max(np.percentile(h,99)-np.percentile(h,1),1)*255
    save_webp(d,o+'_d.webp',80)
    nn=L(n,'nor_gl','RGB',s);r=L(n,'Rough','L',s);print(o,d.mean((0,1)),r.mean())
    save_webp(np.dstack([nn[...,0],nn[...,1],r]),o+'_n.webp',82)
    a=np.clip(h,0,255)*.0+np.clip(h,0,255)
    Image.fromarray(a.astype(np.uint8)).resize((256,256)).save(f'/tmp/x/{o}_h.png')
