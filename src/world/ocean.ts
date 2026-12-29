/** Pacific-style swell: Gerstner geometry near the camera, spectral normals, Fresnel sky reflection, sun glitter, surf that knows the seabed. */
import * as THREE from 'three';
import { Geo } from './gen'; import { SKY_MAP } from '../render/atmosphere'; import { glNoiseT, noiseTex } from '../render/chunks'; import { rng } from './noise';
function spectrum(size = 256) { // tileable slope map from a random directional sea
  const r = rng(99), w: number[][] = []; for (let i = 0; i < 70; i++) { const k = Math.pow(r(), 1.6) * 26 + 1.5, a = (r() + r() + r() - 1.5) * 1.25; let kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k); if (!kx && !ky) kx = 1; const l = Math.hypot(kx, ky); w.push([kx, ky, .055 / Math.pow(l, .42), r() * 6.28]); }
  const S = new Float32Array(size * size * 2), d = new Uint8Array(size * size * 4); let m = 0; for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { let sx = 0, sy = 0; for (const [kx, ky, a, p] of w) { const c = Math.cos((kx * x + ky * y) / size * 6.283185 + p) * a, l = Math.hypot(kx, ky); sx += c * kx / l; sy += c * ky / l; } const i = (y * size + x) * 2; S[i] = sx; S[i + 1] = sy; m = Math.max(m, Math.abs(sx), Math.abs(sy)); }
  for (let i = 0; i < size * size; i++) { d[i * 4] = 127.5 + S[i * 2] / m * 127; d[i * 4 + 1] = 127.5 + S[i * 2 + 1] / m * 127; d[i * 4 + 2] = 255; d[i * 4 + 3] = 255; } const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t; }
export class Ocean {
  mesh: THREE.Mesh; u: any; bed!: THREE.DataTexture; line!: THREE.DataTexture;
  constructor(sky: any, time: any) {
    const P: number[] = [], I: number[] = [], R = 150, S = 200; for (let r = 0; r <= R; r++) { const d = r === 0 ? 0 : 1.2 * Math.pow(26000 / 1.2, (r - 1) / (R - 1)); for (let a = 0; a < S; a++) { const t = a / S * 6.2831853; P.push(Math.cos(t) * d, 0, Math.sin(t) * d); } } for (let r = 0; r < R; r++) for (let a = 0; a < S; a++) { const b = (a + 1) % S, p = r * S; I.push(p + a, p + b, p + S + a, p + b, p + S + b, p + S + a); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I);
    this.u = { ...sky, uT: time, wN: { value: spectrum() }, bed: { value: null }, cl: { value: null }, zr: { value: new THREE.Vector2() }, sunI: { value: 1 }, tNz: { value: noiseTex() } };
    const m = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: true, toneMapped: false, vertexShader: /* glsl */`
      uniform float uT; varying vec3 w; varying float cr; uniform sampler2D bed,cl; uniform vec2 zr;
      void G(vec2 d,float L,float A,float s,vec2 p,float f,inout vec3 o,inout float c){ float k=6.2831853/L,ph=k*dot(d,p)-sqrt(9.81*k)*uT+s; float a=A*f; o.xz+=-d*a*.75*sin(ph)*.9; o.y+=a*cos(ph); c+=a*cos(ph); }
      void main(){ vec3 p=(modelMatrix*vec4(position,1.)).xyz; float d=length(position.xz),v=(p.z-zr.x)/zr.y; float off=texture2D(cl,vec2(v,.5)).r-p.x; float h=texture2D(bed,vec2((off+240.)/280.,v)).r; float dep=clamp(-h/9.,0.05,1.); dep=off<-235.?1.:dep;
        vec3 o=vec3(0); cr=0.; float f1=smoothstep(850.,190.,d)*dep,f2=smoothstep(280.,60.,d)*dep,f3=smoothstep(110.,22.,d)*dep;
        G(normalize(vec2(-1.,.22)),88.,.62,0.,p.xz,f1,o,cr); G(normalize(vec2(-.93,-.36)),57.,.40,1.7,p.xz,f1,o,cr); G(normalize(vec2(-.80,.6)),31.,.22,4.1,p.xz,f2,o,cr); G(normalize(vec2(-.97,.1)),19.,.13,2.2,p.xz,f2,o,cr); G(normalize(vec2(-.5,-.86)),11.,.07,5.2,p.xz,f3,o,cr); G(normalize(vec2(-.9,.45)),7.,.045,.7,p.xz,f3,o,cr);
        p+=o; w=p; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`, fragmentShader: /* glsl */`
      precision highp float; varying vec3 w; varying float cr; uniform float uT,uSkyMix,sunI; uniform sampler2D uSkyA,uSkyB,wN,bed,cl; uniform vec2 zr; uniform vec3 uSun,uSunCol; ${SKY_MAP} ${glNoiseT}
      vec3 skyc(vec3 d,float l){ vec2 u=skyUv(d); return mix(textureLod(uSkyA,u,l).rgb,textureLod(uSkyB,u,l).rgb,uSkyMix); }
      vec2 S(vec2 p,float L,vec2 v){ return texture2D(wN,p/L+v*uT/L).xy*2.-1.; }
      vec2 gs(vec2 d,float L,float A,float s,vec2 p){ float k=6.2831853/L; return -d*k*A*sin(k*dot(d,p)-sqrt(9.81*k)*uT+s); }
      float lace(vec2 p){ vec2 q=p+vec2(fbm2(p*.7+uT*.05),fbm2(p*.7+9.-uT*.04))*1.6; float a=abs(vn(q*1.3)-.5)*2.,b=abs(vn(q*3.1+4.)-.5)*2.,c=vn(q*9.); return clamp(1.-(a*.55+b*.45)*1.25+(c-.5)*.35,0.,1.); }
      void main(){ vec3 V=cameraPosition-w; float D=length(V); V/=D; vec2 p=w.xz; float v=(p.y-zr.x)/zr.y,off=texture2D(cl,vec2(v,.5)).r-p.x; float h=(off<-238.||v<0.||v>1.)?-60.:texture2D(bed,vec2((off+240.)/280.,v)).r; float dep=max(w.y-h,0.); if(off>38.) discard;
        float cat=.75+.5*fbm2(p*.004+uT*.004); // wind lanes
        vec2 n=S(p,9.,vec2(1.1,.3))*.20*smoothstep(160.,20.,D)+S(p.yx,27.,vec2(-.4,1.9))*.20*smoothstep(700.,60.,D)+S(p,83.,vec2(3.1,-.7))*.17*smoothstep(2600.,250.,D)+S(p.yx,310.,vec2(.8,4.6))*.10*smoothstep(9000.,1200.,D);
        n*=cat; float sh=clamp(dep/7.,.12,1.); n+=(gs(normalize(vec2(-1.,.22)),88.,.62,0.,p)+gs(normalize(vec2(-.93,-.36)),57.,.4,1.7,p)+gs(normalize(vec2(-.8,.6)),31.,.22,4.1,p)+gs(normalize(vec2(-.97,.1)),19.,.13,2.2,p))*sh*smoothstep(7000.,1500.,D)*.9;
        float un=smoothstep(60.,4000.,D); vec3 N=normalize(vec3(-n.x,1.,-n.y)); float nv=clamp(dot(N,V),.02,1.);
        // unresolved slopes widen the highlight and lift the reflected ray
        float sig=mix(.0045,.030,sqrt(un))*cat; float F=.02+.98*pow(1.-nv,5.)/(1.+22.*sig); 
        vec3 R=reflect(-V,N); R.y=abs(R.y)+sig*3.2+.012; R=normalize(R); vec3 refl=skyc(R,1.+un*3.5);
        // Cook-Torrance sun on a Beckmann sea
        vec3 H=normalize(uSun+V); vec3 Hn=H; float ch=max(dot(N,Hn),1e-3),t2=(1.-ch*ch)/(ch*ch); float a2=sig*2.; float Dn=exp(-t2/a2)/(3.14159*a2*ch*ch*ch*ch); float fh=.02+.98*pow(1.-clamp(dot(V,H),0.,1.),5.); float nl=max(dot(N,uSun),0.0)+.02; float sp=Dn*fh/(4.*max(nv,.09)+.12)*smoothstep(-.02,.05,dot(N,uSun)+.05); 
        float spk=mix(.35+1.9*pow(vn(p*1.7+uT*1.3)*vn(p*2.9-uT*1.1),1.5)*2.,1.,smoothstep(60.,900.,D)); vec3 sun=uSunCol*min(sp*spk,55.)*.34*sunI;
        vec3 E=uSunCol*max(uSun.y,.04)*.55+skyc(vec3(0,1,0),6.)*1.1+skyc(normalize(vec3(uSun.x,.35,uSun.z)),6.)*.5; vec3 deep=vec3(.0035,.017,.024),shal=vec3(.030,.100,.090),sandc=vec3(.20,.16,.11);
        vec3 body=mix(deep,shal,exp(-dep*.17)); body=mix(body,sandc*exp(-dep*vec3(.9,.5,.45)),exp(-dep*.9)); float sss=pow(max(dot(V,-vec3(uSun.x,-.1,uSun.z)),0.),3.)*max(cr,0.); body+=vec3(.012,.055,.045)*sss*1.2; vec3 col=body*E*.42*(1.-F)+refl*F;
        // surf: sets roll in over the shelf, break, then drain back as lace
        float t=uT*.55, wob=fbm2(p*.035)*3.2+fbm2(p*.11)*1.1; float ph=dep*.62+wob; float br=0.; for(int i=0;i<2;i++){ float q=fract((ph+t+float(i)*.5)/ (3.1+float(i)*.7)); float wv=smoothstep(.0,.12,q)*smoothstep(.62,.12,q); br=max(br,wv*(.75+.25*float(i))); } float zone=smoothstep(9.5,2.,dep)*smoothstep(-45.,-5.,off+30.); zone=smoothstep(12.,2.2,dep);
        float set=.55+.45*vn(vec2(p.y*.018,uT*.05)); float L1=lace(p*.42+vec2(uT*.12,0.)),L2=lace(p*.13); float foam=smoothstep(.72,.34,1.-br*zone*set*1.45+ (1.-L1)*.42-.15); foam=max(foam,smoothstep(1.9,.1,dep+(1.-L1)*1.6)); foam=max(foam,zone*smoothstep(.55,.85,L1)*.55*set); foam=max(foam,smoothstep(16.,5.,dep)*smoothstep(.72,.95,L2)*.35);
        float wc=smoothstep(.70,.80,vn(p*vec2(.035,.075)+vec2(uT*.09,0.)))*smoothstep(.55,.95,cr*.6+.45)*smoothstep(.6,.86,lace(p*.5))*cat*step(9.,dep)*smoothstep(2500.,300.,D); foam=clamp(max(foam,wc*.75),0.,1.);
        vec3 fc=vec3(.80,.80,.78)*(uSunCol*(max(uSun.y,0.)*.55+.055)*.75/3.14159*2.+skyc(vec3(0,1,0),6.)*.55)*(.72+.4*L1); col=mix(col+sun*(1.-foam),fc,foam*.93);
        float al=smoothstep(.02,.55,dep+foam*.35); gl_FragColor=vec4(col,al); }` });
    m.blending = THREE.CustomBlending; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 60;
  }
  init(geo: Geo) {
    let z0 = 1e9, z1 = -1e9; for (let i = 0; i < geo.n; i += 10) { z0 = Math.min(z0, geo.z[i]); z1 = Math.max(z1, geo.z[i]); } z0 -= 2600; z1 += 2600; const H = 2048, W = 140, zr = z1 - z0, a = new Uint16Array(W * H), c = new Float32Array(H), F = THREE.DataUtils.toHalfFloat;
    for (let j = 0; j < H; j++) { const z = z0 + (j + .5) / H * zr, x = geo.coast(z); c[j] = x; for (let i = 0; i < W; i++) a[j * W + i] = F(geo.natural(x - (-240 + (i + .5) * 2), z, 1)); }
    this.bed?.dispose(); this.line?.dispose(); this.bed = new THREE.DataTexture(a, W, H, THREE.RedFormat, THREE.HalfFloatType); this.bed.minFilter = this.bed.magFilter = THREE.LinearFilter; this.bed.needsUpdate = true; const hf = new Uint16Array(H); for (let j = 0; j < H; j++) hf[j] = F(c[j]); this.line = new THREE.DataTexture(hf, H, 1, THREE.RedFormat, THREE.HalfFloatType); this.line.minFilter = this.line.magFilter = THREE.LinearFilter; this.line.needsUpdate = true;
    this.u.bed.value = this.bed; this.u.cl.value = this.line; this.u.zr.value.set(z0, zr);
  }
  update(p: THREE.Vector3) { this.mesh.position.set(p.x, 0, p.z); }
}
