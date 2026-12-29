from common import *
import sys
b=open(f'{OUT}/{sys.argv[1]}','rb').read();n=np.frombuffer(b[:4],np.uint32)[0];D=json.loads(b[4:4+n]);B=b[4+n:]
def get(e):
    a=lambda k,t:np.frombuffer(B,t,e[k][1],e[k][0])
    P=a('p',np.uint16).reshape(-1,3)/65535*np.array(e['sz'])+np.array(e['lo']);N=a('n',np.int8).reshape(-1,3)/127.
    return P.astype(np.float32),N.astype(np.float32),a('i',np.uint32 if e['big'] else np.uint16).reshape(-1,3).astype(np.uint32),(a('c',np.uint8).reshape(-1,4)/255. if 'c' in e else None)
def view(names,ang,W,H,c,s):
    col=np.zeros((H,W,3),np.float32);nr=np.zeros((H,W,3),np.float32);z=np.full((H,W),-1e9,np.float32);t=np.ones((1,1,3),np.uint8)
    for k,nm in enumerate(names):
        P,N,I,C=get(D[nm]);a=np.radians(ang);r=np.array([np.cos(a),0,-np.sin(a)]);f=np.array([np.sin(a),0,np.cos(a)])
        S=np.stack([(P-c)@r*s+W/2,H/2-(P[:,1]-c[1])*s,(P-c)@f],1).astype(np.float32)
        uv=np.zeros((len(P),2),np.float32);tx=np.full((1,1,3),200,np.uint8);tx[0,0]=[(200,200,200),(170,180,200),(60,60,70)][k%3]
        if C is not None: N=N*(1-.55*C[:,:1].astype(np.float32))
        raster(S,uv,N.astype(np.float32),I,tx,np.full((1,1),255,np.uint8),W,H,col,nr,z)
    L=np.array([np.sin(np.radians(ang+45))*.7,.6,np.cos(np.radians(ang+45))*.7]);sh=np.clip(nr@L,0,1)[...,None]*.85+.12
    return np.where(z[...,None]>-1e8,col*sh,90)
if __name__=='__main__':
    names=sys.argv[3].split(',');c=np.array([float(x) for x in sys.argv[4].split(',')]);s=float(sys.argv[5]);W,H=int(sys.argv[6]),int(sys.argv[7])
    Image.fromarray(np.concatenate([view(names,a,W,H,c,s) for a in (0,50,90,180)],1).clip(0,255).astype(np.uint8)).save(sys.argv[2])
