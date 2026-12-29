/** Quadtree terrain (1 m cells by the road, kilometres of coast behind it) streamed from workers + scanned-surface splatting. */
import * as THREE from 'three';
import { Geo } from './gen'; import { Pool } from './pool'; import { cheapAmbient, patch, glNoiseT, noiseTex } from '../render/chunks';
const N = 32; interface Node { x: number; z: number; s: number; mesh: THREE.Mesh | null; state: 0 | 1 | 2; kids: Node[] | null; lo: number; hi: number; road: boolean; used: number }
let IDX: THREE.BufferAttribute;
function indices() { const I: number[] = [], w = N + 1; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * w + i, b = a + 1, c = a + w, d = c + 1; if ((i + j) & 1) I.push(a, c, b, b, c, d); else I.push(a, c, d, a, d, b); }
  const b = w * w, sk = (o: number, edge: (i: number) => number, f: boolean) => { for (let i = 0; i < N; i++) { const a = edge(i), c = edge(i + 1), p = o + i, q = o + i + 1; f ? I.push(a, c, p, c, q, p) : I.push(a, p, c, c, p, q); } };
  sk(b, i => i, true); sk(b + w, i => N * w + i, false); sk(b + 2 * w, i => i * w, false); sk(b + 3 * w, i => i * w + N, true); return new THREE.BufferAttribute(new Uint16Array(I), 1); }
export class Terrain {
  group = new THREE.Group(); roots: Node[] = []; geo!: Geo; quality = 1; frame = 0; visible: Node[] = []; mat: THREE.MeshStandardMaterial;
  constructor(public pool: Pool, albedo: THREE.DataArrayTexture, normal: THREE.DataArrayTexture, public shared: any) {
    IDX = indices(); this.mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 1 });
    patch(this.mat, 'terrain', s => { cheapAmbient(s); Object.assign(s.uniforms, { tA: { value: albedo }, tN: { value: normal }, uT: shared.time, tNz: { value: noiseTex() } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aux; varying vec4 vAux; varying vec3 vW; varying vec3 vWN;').replace('#include <project_vertex>', '#include <project_vertex>\nvAux=aux; vW=(modelMatrix*vec4(transformed,1.)).xyz; vWN=normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
        precision highp sampler2DArray; uniform sampler2DArray tA,tN; uniform float uT; varying vec4 vAux; varying vec3 vW; varying vec3 vWN; ${glNoiseT}
        vec3 gN; float gR; float gAO; float gWet;
        vec2 gdx,gdy; // explicit gradients so layers can be skipped inside branches
        void lay(vec2 uv,float s,float l,out vec3 c,out vec3 n){ c=textureGrad(tA,vec3(uv,l),gdx*s,gdy*s).rgb; n=textureGrad(tN,vec3(uv,l),gdx*s,gdy*s).xyz; }
        vec3 layc(vec2 uv,float s,float l){ return textureGrad(tA,vec3(uv,l),gdx*s,gdy*s).rgb; }`)
        .replace('#include <map_fragment>', /* glsl */`
        { vec3 N0=normalize(vWN); float dist=distance(vW,cameraPosition), slope=1.-N0.y, rd=vAux.x*32.;
          float m1=fbm2(vW.xz*.021), m2=vn(vW.xz*.13+vW.y*.09), m3=fbm2(vW.xz*.0043+11.); vec2 uv=vW.xz; float far=smoothstep(25.,190.,dist);
          vec3 c=vec3(.3),n=vec3(.5,.5,.9),c2,n2; vec3 grs=vec3(.1),grn=vec3(.5,.5,.9); gdx=dFdx(uv); gdy=dFdy(uv); // green chaparral floor, dry grass, stony dirt
          float cut=vAux.y; float rk=smoothstep(.30,.46,slope+cut*.34+(m2-.5)*.24+(m1-.5)*.18+smoothstep(6.,1.,vW.y)*.5*smoothstep(-6.,0.,vW.y)); float kt=0.;
          if(rk<.985){ float kd=smoothstep(.36,.62,m1+.20*(m2-.5)-vAux.z*.16); kt=smoothstep(.55,.72,m2*.6+slope*1.1+smoothstep(8.5,5.2,rd)*.35)*.9; kt=max(kt,smoothstep(6.6,5.3,rd+m2*.8)); bool nearG=dist<150.; float mx2=mix(.35,.8,far);
          if(kt<.985){ if(kd<.985){ if(nearG){ lay(uv*.36,.36,0.,c,n); } c2=layc(uv*.061+.3,.061,0.); grs=(nearG?mix(c,c2,mx2):c2)*vec3(.56,.55,.37); grn=n; }
            if(kd>.015){ if(nearG){ lay(uv*.41+17.3,.41,1.,c,n); } c2=layc(uv*.07+5.7,.07,1.); vec3 dry=(nearG?mix(c,c2,mx2):c2)*vec3(.62,.53,.36); grs=mix(grs,dry,kd); grn=mix(grn,n,kd); } }
          if(kt>.015){ lay(uv*.33+.5,.33,2.,c,n); vec3 drt=mix(c,vec3(dot(c,vec3(.33))),.35)*vec3(.62,.56,.49); grs=mix(grs,drt,kt); grn=mix(grn,n,kt); } }
          float und=vAux.z; grs*=mix(1.,.62,und*.7*smoothstep(.2,.8,m2+.2)); // litter under trees
          // bedrock: biplanar scan, weathered in bands that dip with the strata
          vec3 a=abs(N0); a=pow(a,vec3(5.)); a/=(a.x+a.y+a.z); vec3 rc=vec3(0),rn=vec3(0); vec3 rw=vec3(0);
          if(rk>.01){ float sc=.155; vec2 wob=vec2(m2,m1)*.5; float lyr=smoothstep(.42,.60,m3+.25*(m1-.5)); vec3 t1,t2,q1,q2;
            vec2 uX=vec2(vW.z,vW.y+vW.z*.12)*sc+wob*.2,uZ=vec2(vW.x,vW.y-vW.x*.10)*sc+wob*.2,uY=vW.xz*sc;
            vec2 U=a.x>a.z?uX:uZ; float wy=smoothstep(.25,.7,a.y); vec2 sx=gdx,sy=gdy; float yx=dFdx(vW.y),yy=dFdy(vW.y); gdx=a.x>a.z?vec2(sx.y,yx):vec2(sx.x,yx); gdy=a.x>a.z?vec2(sy.y,yy):vec2(sy.x,yy); t1=vec3(0.); q1=vec3(0.); if(lyr<.985){ lay(U,sc,3.,t1,q1); } if(lyr>.015){ lay(U*.83+.4,sc*.83,4.,t2,q2); t1=mix(t1,t2,lyr); q1=mix(q1,q2,lyr); } if(wy>.05){ gdx=sx; gdy=sy; lay(uY,sc,3.,t2,q2); t1=mix(t1,t2,wy); q1=mix(q1,q2,wy); }
            vec3 big,bn; lay(U*.17+.21,sc*.17,mix(4.,3.,step(.5,lyr)),big,bn); t1*=mix(vec3(1.),big*2.1,.62); q1.xy=mix(q1.xy,bn.xy,.45);
            float band=vn(vec2(vW.y*.45+m1*5.+vW.x*.03,3.)); t1*=mix(.62,1.15,band); t1=mix(t1,vec3(dot(t1,vec3(.33)))*vec3(1.04,1.,.93),.78); t1=mix(t1,t1*t1*2.6,.45)*vec3(1.08,1.02,.94)*1.12;
            float moss=smoothstep(.52,.75,m2+N0.y*.35-cut*.12)*.55; t1=mix(t1,t1*vec3(.62,.70,.40),moss);
            float stain=smoothstep(.6,.85,vn(vec2((vW.x+vW.z)*.9,vW.y*.07)))*.35; t1*=1.-stain; rc=t1; rn=q1; }
          float tide=smoothstep(4.5,1.2,vW.y+m2*1.5); 
          vec3 sand=vec3(.36,.29,.205)*(.85+.3*m2); float ks=smoothstep(5.2,3.4,vW.y+m2*1.2)*smoothstep(.26,.12,slope); grs=mix(grs,sand,ks); grn=mix(grn,vec3(.5,.5,.9),ks);
          vec3 col=mix(grs,rc,rk),nn=mix(grn,rn,rk);
          // distant canopy tone where individual trees are no longer drawn
          float cf=smoothstep(700.,1500.,dist)*smoothstep(.1,.55,vAux.z+(m1-.5)*.5)*(1.-rk*.7); col=mix(col,vec3(.045,.052,.026)*(.7+.6*m2),cf*.8); col=mix(col,col*vec3(.78,.82,.70),smoothstep(300.,1200.,dist)*(1.-rk)*.5);
          float wet=max(tide*step(-8.,vW.y),vAux.w*.7*smoothstep(.35,.7,m2+.25)); col*=mix(1.,.42,wet); gR=mix(clamp(nn.z,.55,1.),.32,wet);
          { float tf=smoothstep(.40,.66,vn(vW.xz*.95)*.55+vn(vW.xz*2.3)*.45); col*=mix(1.,mix(1.12,.40,tf),smoothstep(18.,70.,dist)*(1.-rk)*(1.-kt*.5)); float lm=fbm2(vW.xz*.31+vW.y*.2); col*=mix(1.,.55+.95*lm,.75*(1.-rk*.5)); col=mix(col,col*vec3(.55,.60,.42),smoothstep(.48,.66,fbm2(vW.xz*.085+7.))*(1.-rk)*.7); } diffuseColor.rgb=col; vec2 nx=(nn.xy*2.-1.)*mix(1.25,.5,far); nx*=mix(.9,2.0,rk); float bump=1.; 
          vec3 T=normalize(cross(vec3(0,0,1),N0)+vec3(1e-4,0,0)); vec3 B=cross(N0,T); if(rk>.5&&a.y<.5){ T=normalize(cross(vec3(0,1,0),N0)); B=cross(N0,T); }
          vec3 W=normalize(N0+T*nx.x*.9+B*nx.y*.9); if(dist>150.){ float e=6.; float h0=fbm2(vW.xz*.05); vec2 g=vec2(fbm2((vW.xz+vec2(e,0))*.05)-h0,fbm2((vW.xz+vec2(0,e))*.05)-h0); W=normalize(W-vec3(g.x,0,g.y)*2.2*smoothstep(150.,700.,dist)); }
          { vec3 Vw=normalize(cameraPosition-vW); W=normalize(W+Vw*max(0.,.12-dot(W,Vw))); } gN=W; gWet=wet; gAO=mix(1.,.55,und*.6)*mix(1.,.7,cut); }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gR;').replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=gAO; reflectedLight.indirectSpecular*=gAO*mix(.16,.8,gWet); reflectedLight.directSpecular*=mix(.45,1.,gWet);'); });
  }
  init(geo: Geo) { this.dispose(); this.geo = geo; const mid = geo.at(geo.length / 2), S = 4096, cx = Math.round(mid.x / 512) * 512, cz = Math.round(mid.z / 512) * 512; for (let a = -2; a < 2; a++) for (let b = -2; b < 2; b++) this.roots.push(this.node(cx + a * S, cz + b * S, S)); }
  private node(x: number, z: number, s: number): Node { return { x, z, s, mesh: null, state: 0, kids: null, lo: -60, hi: 900, road: s <= 512 && this.geo.legs(x + s / 2, z + s / 2, Math.min(s * .72 + 12, 420), []).length > 0, used: 0 }; }
  private load(n: Node, pri: number) { if (n.state) return; n.state = 1; this.pool.job({ t: 'tile', x: n.x, z: n.z, s: n.s }, () => pri, o => { const g = new THREE.BufferGeometry(); g.setIndex(IDX); g.setAttribute('position', new THREE.BufferAttribute(o.P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(o.Q, 4, true)); g.setAttribute('aux', new THREE.BufferAttribute(o.C, 4, true)); n.lo = o.lo; n.hi = o.hi; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(n.s / 2, (n.lo + n.hi) / 2, n.s / 2), Math.hypot(n.s * .71, (n.hi - n.lo) / 2)); g.boundingBox = new THREE.Box3(new THREE.Vector3(0, n.lo, 0), new THREE.Vector3(n.s, n.hi, n.s)); const m = new THREE.Mesh(g, this.mat); m.position.set(n.x, 0, n.z); m.receiveShadow = true; m.castShadow = n.s <= 256; m.matrixAutoUpdate = false; m.updateMatrix(); m.visible = false; this.group.add(m); n.mesh = m; n.state = 2; }); }
  private free(n: Node) { if (n.kids) { n.kids.forEach(k => this.free(k)); n.kids = null; } if (n.mesh) { this.group.remove(n.mesh); n.mesh.geometry.index = null; n.mesh.geometry.dispose(); n.mesh = null; } n.state = 0; }
  dispose() { this.roots.forEach(r => this.free(r)); this.roots = []; this.visible = []; }
  /** Returns true when everything wanted this frame is resident. */
  /** Keeps the start line resident at full detail without drawing it, so dropping in never waits for terrain. */
  pin: THREE.Vector3 | null = null; pinned = false;
  private keep(n: Node, p: THREE.Vector3): boolean {
    n.used = this.frame; if (n.state !== 2) { this.load(n, 600 - n.s); return false; } const d = Math.hypot(Math.max(n.x - p.x, 0, p.x - n.x - n.s), Math.max(n.z - p.z, 0, p.z - n.z - n.s), Math.max(n.lo - p.y, 0, p.y - n.hi)), k = (n.s <= 32 ? 0 : n.road && n.s >= 64 ? (n.s <= 64 ? 1.9 : 3.4) : 1.35) * this.quality;
    if (n.s <= 32 || n.hi < -14 || d >= n.s * k) return true; if (!n.kids) { const h = n.s / 2; n.kids = [this.node(n.x, n.z, h), this.node(n.x + h, n.z, h), this.node(n.x, n.z + h, h), this.node(n.x + h, n.z + h, h)]; } let ok = true; for (const c of n.kids) ok = this.keep(c, p) && ok; return ok;
  }
  update(p: THREE.Vector3) {
    this.frame++; for (const v of this.visible) if (v.mesh) v.mesh.visible = false; this.visible = []; let ready = true;
    const go = (n: Node): boolean => { const dx = Math.max(n.x - p.x, 0, p.x - n.x - n.s), dz = Math.max(n.z - p.z, 0, p.z - n.z - n.s), dy = Math.max(n.lo - p.y, 0, p.y - n.hi), d = Math.hypot(dx, dz, dy); n.used = this.frame;
      const k = (n.s <= 32 ? 0 : n.road && n.s >= 64 ? (n.s <= 64 ? 1.9 : 3.4) : 1.35) * this.quality, deep = n.state === 2 && n.hi < -14;
      if (n.s > 32 && !deep && d < n.s * k) { if (!n.kids) { const h = n.s / 2; n.kids = [this.node(n.x, n.z, h), this.node(n.x + h, n.z, h), this.node(n.x, n.z + h, h), this.node(n.x + h, n.z + h, h)]; } let ok = true; for (const c of n.kids) if (c.state !== 2) { this.load(c, d - c.s); ok = false; } if (ok) { for (const c of n.kids) go(c); return true; } ready = false; }
      if (n.state !== 2) { this.load(n, d - n.s * 4); ready = false; return false; } if (!deep) { n.mesh!.visible = true; this.visible.push(n); } if (n.kids && n.kids.every(c => this.frame - c.used > 240)) { n.kids.forEach(c => this.free(c)); n.kids = null; } return true; };
    for (const r of this.roots) go(r); if (this.pin && (this.frame % 10 === 0 || !this.pinned)) { let ok = true; for (const r of this.roots) ok = this.keep(r, this.pin) && ok; this.pinned = ok; } this.pool.pump(); return ready;
  }
}
