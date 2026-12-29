/** The highway: continuous banked ribbon with real shoulders, scanned asphalt at two scales, baked damage atlas, paint, rubber and damp. */
import * as THREE from 'three';
import { Geo, SHOULDER } from './gen'; import { RouteInfo } from '../game/sim'; import { patch, glNoise, glNoiseT, noiseTex } from '../render/chunks';
/** 9.6 m x 32 m of cracks (R), repair patches (G), tar seams (B), stains (A). */
export function bakeDamage(r: THREE.WebGLRenderer, hi: boolean) {
  const W = hi ? 1024 : 512, H = W * 4, rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.RepeatWrapping });
  const m = new THREE.ShaderMaterial({ depthTest: false, vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: /* glsl */`precision highp float; varying vec2 u; ${glNoise}
    vec2 P(vec2 p,float n){ return vec2(p.x,mod(p.y,n)); } // periodic along the road
    float pn(vec2 p,float n){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(P(i,n)),h21(P(i+vec2(1,0),n)),f.x),mix(h21(P(i+vec2(0,1),n)),h21(P(i+vec2(1,1),n)),f.x),f.y); }
    float pf(vec2 p,float n){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*pn(p+float(i)*17.,n); p*=2.; n*=2.; a*=.5; } return s; }
    float vor(vec2 p,float n){ vec2 i=floor(p),f=fract(p),mr,mg; float md=9.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y),o=h22(P(i+g,n)),r=g+o-f; float d=dot(r,r); if(d<md){ md=d; mr=r; mg=g; } } md=9.; for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ vec2 g=mg+vec2(x,y),o=h22(P(i+g,n)),r=g+o-f; if(dot(mr-r,mr-r)>1e-4) md=min(md,dot(.5*(mr+r),normalize(r-mr))); } return md; }
    float ln(float d,float w){ return smoothstep(w,w*.25,abs(d)); }
    void main(){ vec2 p=vec2((u.x-.5)*9.6,u.y*32.); float c=0.,g=0.,t=0.,st=0.; vec2 w=vec2(pf(p*2.,64.),pf(p*2.+31.,64.))-.5; float fine=pf(p*vec2(24.,16.),512.)-.5;
      // long wandering longitudinal cracks
      for(int i=0;i<4;i++){ float f=float(i),x0=-3.1+f*2.1+(h21(vec2(f,3.))-.5)*1.2, y0=h21(vec2(f,8.))*32.,len=5.+9.*h21(vec2(f,5.)); float dy=mod(p.y-y0+16.,32.)-16.; float x=x0+(pf(vec2(3.+f*9.,p.y*.5),16.)-.5)*1.9+(pf(vec2(f*5.,p.y*4.),128.)-.5)*.16+fine*.05; float e=smoothstep(len,len*.75,abs(dy)); float wd=.006+.017*pn(vec2(f*3.,p.y*3.),96.); c=max(c,ln(p.x-x,wd*e+1e-4)*e); }
      // transverse shrinkage cracks
      for(int i=0;i<5;i++){ float f=float(i),y=f*6.4+h21(vec2(f,1.))*3.; float dy=mod(p.y-y-(pf(vec2(p.x*.9+f*7.,f),64.)-.5)*1.1-fine*.06+16.,32.)-16.; float a=smoothstep(.2,.5,pn(vec2(p.x*.5+f*4.,2.),8.)); float l=ln(dy,.008*a+1e-4)*a; if(i==1||i==3) t=max(t,smoothstep(.055,.035,abs(dy+.02*sin(p.x*9.)))*step(.3,a)); else c=max(c,l); }
      // alligator cracking where the base has failed
      float reg=smoothstep(.64,.80,pn(p*vec2(.4,.25)+vec2(5.,0.),8.)*.7+pf(p*.5,16.)*.45); float v=vor(p*vec2(5.,4.)+w*1.3,128.); c=max(c,smoothstep(.030,.006,v)*reg*.75); float v2=vor(p*vec2(1.25,1.)+w*.9,32.); c=max(c,smoothstep(.010,.002,v2)*smoothstep(.52,.70,pf(p*.5+9.,16.))*.8);
      // utility cuts and pothole repairs
      for(int i=0;i<5;i++){ float f=float(i); vec2 o=vec2(-2.9+5.6*h21(vec2(f,21.)),f*6.4+3.*h21(vec2(f,22.))),b=vec2(.35+.85*h21(vec2(f,23.)),.5+1.8*h21(vec2(f,24.))); vec2 q=vec2(p.x-o.x,mod(p.y-o.y+16.,32.)-16.); q+=w*.22+fine*.07; vec2 dd=abs(q)-b; float sd=length(max(dd,0.))+min(max(dd.x,dd.y),0.)-.05; g=max(g,smoothstep(.012,-.012,sd)); float ed=smoothstep(.035,.0,abs(sd+.004))*(.4+.6*pn(p*9.,288.)); c=max(c,ed*.75); }
      c=max(c,smoothstep(.02,.0,vor(p*vec2(7.,6.)+w,192.))*smoothstep(3.1,3.9,abs(p.x)+w.x*1.8)*.8);
      st=smoothstep(.5,.8,pf(p*vec2(1.,.25),8.))*.7+smoothstep(.72,.8,pn(p*vec2(2.,1.5),48.))*.5;
      gl_FragColor=vec4(c,g,t,st); }` });
  const s = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; s.add(q); r.setRenderTarget(rt); r.render(s, new THREE.Camera()); r.setRenderTarget(null); m.dispose(); return rt.texture;
}
export const checkpoints = (len: number) => [6, .2 * len, .4 * len, .6 * len, .8 * len, len - 45].map(Math.round);
export function buildRoad(geo: Geo, info: RouteInfo, mat: THREE.Material) {
  const g = new THREE.Group(), L = 96, ext = 30; // the ribbon carries on past the finish
  for (let s0 = -ext; s0 < geo.length + ext; s0 += L) { const s1 = Math.min(s0 + L, geo.length + ext), P: number[] = [], N: number[] = [], A: number[] = [], B: number[] = [], I: number[] = []; const f: any = {}; let rows = 0, M = 0; const o = geo.at(clampS(geo, s0)); const ox = o.x, oy = o.y, oz = o.z;
    for (let s = s0; s <= s1 + 1e-6; s += 1) { geo.at(s, f); const j = clampS(geo, s) | 0, e = f.hw + SHOULDER, st = [-e - 1.1, -e - .25, -f.hw - .7, -f.hw - .12, -f.hw, -f.hw * .5, 0, f.hw * .5, f.hw, f.hw + .12, f.hw + .7, e + .25, e + 1.1]; M = st.length; const cx = Math.cos(f.th), sz = Math.sin(f.th);
      const ys = st.map((l, k) => f.y + geo.camber(j, l) - (k === 0 || k === M - 1 ? .75 : k === 1 || k === M - 2 ? .10 : k === 2 || k === M - 3 ? .035 : k === 3 || k === M - 4 ? .022 : 0));
      for (let k = 0; k < M; k++) { const l = st[k]; P.push(f.x - sz * l - ox, ys[k] - oy, f.z + cx * l - oz); const a = Math.max(0, k - 1), b = Math.min(M - 1, k + 1), dl = (ys[b] - ys[a]) / (st[b] - st[a]), nx = cx * f.g + sz * dl, nz = sz * f.g - cx * dl, q = 1 / Math.hypot(nx, 1, nz); N.push(nx * q, q, nz * q); A.push(l, s, f.hw, info.line[j]); B.push(info.wet[j], f.k, f.bank, cx, sz); } rows++; }
    for (let r = 0; r < rows - 1; r++) for (let k = 0; k < M - 1; k++) { const a = r * M + k, b = a + 1, c = a + M, d = c + 1; I.push(a, b, c, b, d, c); }
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); G.setAttribute('rd', new THREE.Float32BufferAttribute(A, 4)); const ib = new THREE.InterleavedBuffer(new Float32Array(B), 5); G.setAttribute('rk', new THREE.InterleavedBufferAttribute(ib, 3, 0)); G.setAttribute('rt', new THREE.InterleavedBufferAttribute(ib, 2, 3)); G.setIndex(I);
    const m = new THREE.Mesh(G, mat); m.position.set(ox, oy, oz); m.receiveShadow = true; m.castShadow = false; g.add(m); }
  return g;
}
const clampS = (g: Geo, s: number) => Math.max(0, Math.min(g.length - 1, s));
export function roadMaterial(t: { d: THREE.Texture; n: THREE.Texture; d2: THREE.Texture; n2: THREE.Texture; gd: THREE.Texture; gn: THREE.Texture; dmg: THREE.Texture }, cps: { value: number[] }) {
  const m = new THREE.MeshStandardMaterial({ roughness: .8, metalness: 0 });
  return patch(m, 'road', s => { Object.assign(s.uniforms, { rD: { value: t.d }, rN: { value: t.n }, rD2: { value: t.d2 }, gD: { value: t.gd }, gN_: { value: t.gn }, dmg: { value: t.dmg }, tNz: { value: noiseTex() }, cps });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 rd; attribute vec3 rk; attribute vec2 rt; varying vec4 vR; varying vec3 vK; varying vec2 vT; varying vec3 vW; varying vec3 vWN;').replace('#include <project_vertex>', '#include <project_vertex>\nvR=rd; vK=rk; vT=rt; vW=(modelMatrix*vec4(transformed,1.)).xyz; vWN=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D rD,rN,rD2,gD,gN_,dmg; uniform float cps[6]; varying vec4 vR; varying vec3 vK; varying vec2 vT; varying vec3 vW; varying vec3 vWN; vec3 gN; float gR; float gAO; float gWet; ${glNoiseT}`)
      .replace('#include <map_fragment>', /* glsl */`{
        float lat=vR.x,S=vR.y,hw=vR.z,dist=distance(vW,cameraPosition); vec2 p=vec2(lat,S); float aw=fwidth(lat)+fwidth(S)*.25; float near=smoothstep(9.,1.5,dist);
        float n1=vn(p*.35),n2=fbm2(p*vec2(.9,.22)+40.),n3=vn(p*3.1);
        // scanned aggregate: two rotated placements cross-faded by noise, plus a finer octave under the lens
        vec2 u1=p*.43,u2=mat2(.8,-.6,.6,.8)*p*.39+.37; float bl=smoothstep(.40,.60,vn(p*.8)+.3*(n3-.5)); vec4 a=texture2D(rD,u1),b=texture2D(rD,u2); vec3 c=mix(a.rgb,b.rgb,bl); vec3 q=mix(texture2D(rN,u1).xyz,texture2D(rN,u2).xyz,bl); vec2 nn=(q.xy*2.-1.)*1.25; float rough=q.z;
        if(near>.01){ vec3 fc=texture2D(rD2,p*2.3).rgb; vec3 fn=texture2D(rN,p*1.63+.2).xyz; c*=mix(vec3(1.),fc*3.4,near*.45); nn+=(fn.xy*2.-1.)*near*.9; }
        float stone=smoothstep(.16,.34,dot(c,vec3(.333))); c=mix(vec3(dot(c,vec3(.33))),c,.6)*vec3(.98,.96,.95)*.92; c*=.72+.5*n2; // sun-bleached and traffic-worn zones
        float seg=floor(S/32.); float fl=h21(vec2(seg,4.)); vec2 du=vec2(lat/9.6*(fl>.5?-1.:1.)+.5,S/32.+floor(h21(vec2(seg,9.))*0.)); vec4 D=texture2D(dmg,du); if(abs(lat)>4.7) D=vec4(0);
        // fresh patch: darker, tighter mix with little polished stone
        vec3 pc=texture2D(rD2,p*.9).rgb*vec3(.20,.20,.205); c=mix(c,pc,D.g*.86); rough=mix(rough,.74,D.g*.6); c=mix(c,vec3(.012),D.b*.9); rough=mix(rough,.34,D.b*.8);
        float cr=D.r*smoothstep(90.,8.,dist)+D.r*.35; c*=1.-.90*clamp(cr,0.,1.); gAO=1.-.85*clamp(D.r,0.,1.);
        if(dist<30.){ vec2 e=vec2(1./1024.,1./4096.)*1.2; float fx=(fl>.5?-1.:1.); nn+=vec2((texture2D(dmg,du+vec2(e.x,0)).r-D.r)*fx,texture2D(dmg,du+vec2(0,e.y)).r-D.r)*-1.2*smoothstep(30.,6.,dist); }
        // polished wheel tracks + oil line
        float track=exp(-pow((abs(abs(lat)-hw*.5)-.75)*2.2,2.)); rough-=.07*track; c*=1.-.10*track; c*=1.-.16*exp(-pow((abs(lat)-hw*.5)*2.4,2.))*n2;
        // rubber: paired arcs laid down along the racing line and into bends
        float sk=0.; for(int i=0;i<3;i++){ float L=43.+float(i)*21., id=floor(S/L+float(i)*.37),f=S/L+float(i)*.37-id; float hh=h21(vec2(id,float(i)*7.)); if(hh<.34+.5*smoothstep(.008,.03,abs(vK.y))){ float side=(h21(vec2(id,2.+float(i)))-.5)*2.; float x=mix(side*hw*.55,vR.w,.55)+sin(f*3.1+hh*6.)*.7*side+(f-.5)*side*1.3; float env=smoothstep(.05+.2*hh,.25+.2*hh,f)*smoothstep(.95,.7,f); float d=abs(abs(lat-x)-(.12+.6*step(.6,hh))); sk+=env*smoothstep(.12+aw,.03,d)*(.55+.45*smoothstep(.3,.7,vn(vec2(lat*38.,S*.35))))*(.45+.55*hh); } }
        sk=clamp(sk,0.,1.)*(.6+.4*stone); c=mix(c,vec3(.014,.013,.013),sk*.72); rough=mix(rough,.55,sk*.5);
        // thermoplastic paint, chipped where the aggregate stands proud and along cracks
        float wear=smoothstep(.44,.70,fbm2(p*vec2(5.5,3.2))*.62+stone*.24+n1*.16); float aa=max(aw,.004);
        float eL=smoothstep(.065+aa,.065-aa*.2,abs(abs(lat)-(hw-.28))); float dy=smoothstep(.055+aa,.055-aa*.2,abs(abs(lat)-.115));
        float edgeN=(vn(p*vec2(30.,14.))-.5)*.02; eL*=1.-.86*wear*smoothstep(.0,.3,1.); dy*=1.-.72*wear; eL*=1.-D.g*.92; dy*=1.-D.g*.92; float k2=1.-clamp(D.r*1.4,0.,1.); eL*=k2; dy*=k2; eL*=1.-sk*.55;dy*=1.-sk*.55;
        float cp=0.; for(int i=0;i<6;i++){ float d=S-cps[i]; if(abs(d)<1.){ if(i==0||i==5) cp=max(cp,step(abs(d),.6)*step(.5,fract(floor(lat/.3)*.5+floor((d+.6)/.3)*.5))); else cp=max(cp,smoothstep(.2,.19,abs(d))*.8); } } cp*=step(abs(lat),hw-.4)*(1.-.7*wear);
        vec3 pw=vec3(.60,.575,.53)*(.75+.35*n2),py=vec3(.62,.36,.045)*(.75+.35*n2); c=mix(c,pw,max(eL,cp)*.93); c=mix(c,py,dy*.93); float pn=max(max(eL,dy),cp); rough=mix(rough,.55,pn*.7); nn*=1.-.45*pn;
        // broken edge -> gravel shoulder
        float ed=abs(lat)-hw+(vn(p*vec2(2.,1.3))-.5)*.34+(n3-.5)*.12; float gr=smoothstep(-.03,.05,ed); float sc=smoothstep(.62,.8,vn(p*vec2(6.,5.))+.45*smoothstep(-1.1,0.,ed))*smoothstep(-1.2,-.05,ed)*.75; gr=max(gr,sc);
        if(gr>.01){ vec3 g=texture2D(gD,p*.62).rgb*mix(vec3(.40,.39,.38),vec3(.29,.27,.245),n1); vec3 gq=texture2D(gN_,p*.62).xyz; g*=.55+.9*vn(p*1.7); g=mix(g,vec3(dot(g,vec3(.33))),.45); c=mix(c,g,gr); nn=mix(nn,(gq.xy*2.-1.)*1.5,gr); rough=mix(rough,.95,gr); gAO=mix(gAO,1.,gr); }
        // damp: fills the low spots first
        float w=vK.x; float wet=smoothstep(.0,.35,w-(1.-w)*.5-stone*.22+(fbm2(p*.55)-.5)*1.5*step(.02,w))*step(.02,w); c*=mix(1.,.42,wet); rough=mix(rough,.09+.16*(1.-w)+.12*stone,wet*(1.-gr*.5)); nn*=1.-.70*wet;
        float far=smoothstep(20.,160.,dist); nn*=1.-.75*far; gWet=wet; rough=clamp(rough*.80+.035+.05*far,.06,1.);
        vec3 N0=normalize(vWN); vec3 T=normalize(vec3(-vT.y,0.,vT.x)),Bt=vec3(vT.x,0.,vT.y); gN=normalize(N0+T*nn.x*.75+Bt*nn.y*.75); diffuseColor.rgb=c; gR=rough; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gR;').replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);').replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=gAO; reflectedLight.indirectSpecular*=gAO*mix(.75,.42,gWet);'); });
}
