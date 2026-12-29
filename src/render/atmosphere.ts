/**
 * Physically based sky: single-scattering Rayleigh/Mie/ozone plus ray-marched, self-shadowed cloud decks,
 * baked progressively into a panorama that the dome, ocean, haze and image-based lighting all share.
 */
import * as THREE from 'three';
import { AMB, glNoise } from './chunks';
export const SKY_MAP = /* glsl */`
vec2 skyUv(vec3 d){ float e=asin(clamp(d.y,-1.,1.))/1.5707963; e=max(e,-.02); return vec2(atan(d.z,d.x)*.15915494+.5, .04+.96*sqrt(max(e,0.))+min(e,0.)*2.); }`;
const FS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const R0 = 6360, RT = 6420, BR = [5.8e-3, 13.5e-3, 33.1e-3], BM = 6.5e-3, OZ = [.65e-3, 1.88e-3, .085e-3];
/** Sunlight colour after its slanted trip through the atmosphere. */
export function sunTransmittance(el: number, h = .15) {
  const d = [Math.cos(el), Math.sin(el)]; let x = 0, y = R0 + h; const b = y * d[1], L = -b + Math.sqrt(b * b - y * y + RT * RT), n = 60; let r = 0, m = 0, o = 0;
  for (let i = 0; i < n; i++) { const t = (i + .5) / n * L, a = Math.hypot(x + d[0] * t, y + d[1] * t) - R0; r += Math.exp(-a / 8) * L / n; m += Math.exp(-a / 1.2) * L / n; o += Math.max(0, 1 - Math.abs(a - 25) / 15) * L / n; }
  return BR.map((k, i) => Math.exp(-(k * r + BM * [.90, 1.55, 2.75][i] * m * .62 + OZ[i] * o)));
}
export class Atmosphere {
  a: THREE.WebGLRenderTarget; b: THREE.WebGLRenderTarget; mix = 0; slice = 0; slices = 40; dir = new THREE.Vector3(); sunColor = new THREE.Color(); mat: THREE.ShaderMaterial; scene = new THREE.Scene(); cam = new THREE.Camera(); pm: THREE.PMREMGenerator; env: THREE.WebGLRenderTarget | null = null; dome: THREE.Mesh; envScene = new THREE.Scene(); az = 0; el = 0; time = 0; live = true;
  uni = { uSkyA: { value: null as any }, uSkyB: { value: null as any }, uSkyMix: { value: 0 }, uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uSunDisc: { value: 1 } };
  constructor(public r: THREE.WebGLRenderer, w = 2048) { this.slices = w > 2048 ? 96 : 40;
    const mk = () => new THREE.WebGLRenderTarget(w, w / 4, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false, wrapS: THREE.RepeatWrapping });
    this.a = mk(); this.b = mk(); this.pm = new THREE.PMREMGenerator(r);
    this.mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, vertexShader: FS, uniforms: { sun: { value: this.dir }, T: { value: 0 }, cover: { value: .5 } }, fragmentShader: /* glsl */`
      precision highp float; varying vec2 vUv; uniform vec3 sun; uniform float T,cover; ${glNoise}
      const vec3 bR=vec3(5.8e-3,13.5e-3,33.1e-3), bO=vec3(.65e-3,1.88e-3,.085e-3); const float bM=6.5e-3; const vec3 aM=vec3(.90,1.55,2.75);
      float sph(vec3 o,vec3 d,float r){ float b=dot(o,d),c=dot(o,o)-r*r,h=b*b-c; return h<0.?-1.:-b+sqrt(h); }
      vec3 dens(float h){ return vec3(exp(-h/8.),exp(-h/1.2),max(0.,1.-abs(h-25.)/15.)); }
      vec3 od(vec3 p,vec3 d){ float L=sph(p,d,6420.); vec3 s=vec3(0); for(int i=0;i<10;i++){ float t=(float(i)+.5)/10.; t*=t; float w=(2.*(float(i)+.5)/10.)/10.; s+=dens(max(0.,length(p+d*t*L)-6360.))*w*L; } return s; }
      vec3 ext(vec3 o){ return exp(-(bR*o.x+bM*aM*o.y+bO*o.z)); }
      vec3 sky(vec3 d,out vec3 trans){ vec3 p=vec3(0,6360.15,0); float L=sph(p,d,6420.),mu=dot(d,sun),pr=.0597*(1.+mu*mu),g=.78,pm=.1194*(1.-g*g)*(1.+mu*mu)/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5)); vec3 acc=vec3(0),o=vec3(0),amb=vec3(0);
        for(int i=0;i<24;i++){ float a=float(i)/24.,b=float(i+1)/24.; a*=a;b*=b; float ds=(b-a)*L; vec3 q=p+d*(a+b)*.5*L; vec3 dn=dens(max(0.,length(q)-6360.)); o+=dn*ds*.5; vec3 tr=ext(o)*ext(od(q,sun)); vec3 sc=bR*dn.x*pr+bM*dn.y*pm; acc+=tr*sc*ds; amb+=ext(o)*(bR*dn.x+bM*dn.y)*ds*exp(-max(0.,length(q)-6360.)/14.); o+=dn*ds*.5; }
        trans=ext(o); float day=smoothstep(-.1,.3,sun.y); return acc*22.+amb*mix(vec3(.045,.05,.075),vec3(.10,.13,.20),day)*1.15; }
      float n3(vec3 p){ float i=floor(p.y),f=fract(p.y); f=f*f*(3.-2.*f); return mix(vn(p.xz+i*37.7),vn(p.xz+(i+1.)*37.7),f); }
      float fb(vec3 p,int o){ float s=0.,a=.5; for(int i=0;i<6;i++){ if(i>=o)break; s+=a*n3(p); p=p*2.07+vec3(3.1,1.7,5.2); a*=.5; } return s; }
      float cl(vec3 p,int o){ // broken marine stratocumulus, stretched by the wind; p in km
        float h=(p.y-1.5)/.75; vec3 q=vec3(p.x*.32+T*.006,p.y*1.5,p.z*.62+T*.002); float base=fb(q*1.15,o)+(o>4?(fb(q*9.,3)-.44)*.10:0.),cov=fb(vec3(q.x*.23,3.,q.z*.23),3); float lo=mix(.62,.33,smoothstep(.25,.72,cov)*(.5+cover)); lo+=.20*smoothstep(8.5,14.,length(p.xz))*(1.-smoothstep(26.,60.,length(p.xz))*.7);
        return smoothstep(lo,lo+.22,base)*smoothstep(0.,.18,h)*smoothstep(1.,.45,h); }
      void main(){ float az=(vUv.x-.5)*6.2831853, e=(vUv.y-.04)/.96; e=e>0.?e*e:(vUv.y-.04)*.5; e*=1.5707963; vec3 d=vec3(cos(e)*cos(az),sin(e),cos(e)*sin(az)); vec3 d0=d; d.y=max(d.y,.0015); d=normalize(d);
        vec3 tr; vec3 c=sky(d,tr); float mu=dot(d,sun); vec3 sunT=ext(od(vec3(0,6361.8,0),sun)); vec3 up=vec3(0,1,0); float vis=1.; vec3 t2; vec3 amb=(c*.35+vec3(.05,.065,.09)*(.35+sun.y*2.));
        // high cirrus streaks
        { float t=8.5/max(d.y,.03); vec2 q=d.xz*t; float w=fbm2(q*vec2(.05,.16)+T*.002); float ci=smoothstep(.46,.86,fbm2(q*vec2(.10,.42)+w*2.6))*smoothstep(.35,.6,fbm2(q*.045+9.)); ci*=exp(-t*.012); float ph=.35+1.6*pow(max(mu,0.),6.); c=mix(c,c+sunT*ph*1.5+amb*.2,ci*.55); }
        // cloud deck
        { float R=6360.; vec3 o=vec3(0,R+.15,0); float t0=sph(o,d,R+1.5),t1=sph(o,d,R+2.25); float far=exp(-t0*.013)*smoothstep(105.,55.,t0); if(far>.01){ float seg=min((t1-t0),5.),ds=seg/24.,T0=1.,j=h21(gl_FragCoord.xy); vec3 L=vec3(0); vec3 stp=normalize(sun+vec3(0,.02,0));
          float g1=.72,g2=-.2; float ph=mix((1.-g2*g2)/pow(1.+g2*g2-2.*g2*mu,1.5),(1.-g1*g1)/pow(1.+g1*g1-2.*g1*mu,1.5),.62)*.0796;
          for(int i=0;i<24;i++){ vec3 p=o+d*(t0+(float(i)+j)*ds); p.y=length(p)-R; float dn=cl(p,5); if(dn>.004){ float od2=0.; for(int k=0;k<5;k++){ float q=float(k)+.6; vec3 lp=p+stp*q*q*.05; od2+=cl(lp,3)*(q*.1); } float hh=(p.y-1.5)/.75; float s=dn*ds*7.; float shade=exp(-od2*9.)+.38*exp(-od2*2.2)*.6; vec3 e2=sunT*22.*(ph*shade+.018*exp(-od2*1.1))+amb*(.42+.5*hh)*.9; float a=1.-exp(-s); L+=T0*a*e2; T0*=1.-a; if(T0<.02)break; } }
          c=mix(c,L+c*T0,far); vis*=mix(1.,T0,far); } }
        gl_FragColor=vec4(max(c,0.),vis); }` });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); q.frustumCulled = false; this.scene.add(q);
    const domeMat = (envMode: boolean) => new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: !envMode, toneMapped: false, uniforms: this.uni as any, vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; gl_Position.z=p.w*.999999; }', fragmentShader: /* glsl */`
      varying vec3 d; uniform sampler2D uSkyA,uSkyB; uniform float uSkyMix,uSunDisc; uniform vec3 uSun,uSunCol; ${SKY_MAP}
      void main(){ vec3 n=normalize(d); vec2 u=skyUv(n); vec4 cc=mix(textureLod(uSkyA,u,0.),textureLod(uSkyB,u,0.),uSkyMix); vec3 c=cc.rgb;
      ${envMode ? 'c=min(c,vec3(9.)); if(n.y<0.){ float k=smoothstep(0.,-.12,n.y); c=mix(c,c*.22+uSunCol*vec3(.036,.028,.018)*max(uSun.y+.12,.08)*2.2,k); }' : `float m=dot(n,uSun),r=acos(clamp(m,-1.,1.)); float disc=smoothstep(.0078,.0066,r); float veil=.06+.94*cc.a*cc.a; c+=uSunCol*(disc*42.*veil+.9*exp(-r*40.)*(.35+.65*veil)+.10*exp(-r*9.))*uSunDisc;`}
      gl_FragColor=vec4(c,1.); }` });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), domeMat(false)); this.dome.frustumCulled = false; this.dome.renderOrder = 50;
    const ed = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), domeMat(true)); ed.frustumCulled = false; this.envScene.add(ed);
  }
  onLight: () => void = () => { }; private next: [number, number] | null = null;
  /** Moves the sun with the next progressive bake, so there is no hitch. */
  drift(az: number, el: number) { this.next = [az, el]; }
  setSun(azDeg: number, elDeg: number, cover = this.mat.uniforms.cover.value) { this.next = null; this.aim(azDeg, elDeg, cover); this.bakeAll(); }
  private aim(azDeg: number, elDeg: number, cover: number) {
    this.az = azDeg; this.el = elDeg; this.mat.uniforms.cover.value = cover; const a = azDeg * Math.PI / 180, e = elDeg * Math.PI / 180; this.dir.set(Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a));
    const t = sunTransmittance(e); const k = 15; this.sunColor.setRGB(Math.pow(t[0], .8) * k, Math.pow(t[1], .8) * k, Math.pow(t[2], .74) * k); this.uni.uSun.value.copy(this.dir); this.uni.uSunCol.value.copy(this.sunColor);
  }
  private draw(rt: THREE.WebGLRenderTarget, i: number, n: number) {
    const r = this.r, old = r.getRenderTarget(), ac = r.autoClear; r.autoClear = false; const h = rt.height, y0 = Math.floor(i / n * h), y1 = Math.floor((i + 1) / n * h);
    rt.scissorTest = true; rt.scissor.set(0, y0, rt.width, y1 - y0); rt.texture.generateMipmaps = i === n - 1; r.setRenderTarget(rt); r.render(this.scene, this.cam); r.setRenderTarget(old); r.autoClear = ac;
  }
  bakeAll() { this.mat.uniforms.T.value = this.time; this.draw(this.a, 0, 1); this.uni.uSkyA.value = this.a.texture; this.uni.uSkyB.value = this.a.texture; this.uni.uSkyMix.value = 0; this.mix = 0; this.slice = 0; this.updateEnv(); }
  private probe: THREE.WebGLRenderTarget | null = null; private pm2: THREE.ShaderMaterial | null = null;
  /** Reads a 32x16 average of the sky back once per bake and folds it into the ambient cube. */
  private ambient() {
    const W = 32, H = 16, r = this.r, rt = this.probe ??= new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.pm2 ??= new THREE.ShaderMaterial({ depthTest: false, uniforms: { t: this.uni.uSkyA }, vertexShader: FS, fragmentShader: `varying vec2 vUv; uniform sampler2D t; ${SKY_MAP} void main(){ float a=(vUv.x-.5)*6.2831853,y=vUv.y,h=sqrt(max(0.,1.-y*y)); gl_FragColor=min(textureLod(t,skyUv(vec3(cos(a)*h,y,sin(a)*h)),4.),vec4(9.)); }` });
    const q = this.scene.children[0] as THREE.Mesh, m = q.material, old = r.getRenderTarget(); q.material = this.pm2; r.setRenderTarget(rt); r.render(this.scene, this.cam); q.material = m; const d = new Float32Array(W * H * 4); r.readRenderTargetPixels(rt, 0, 0, W, H, d); r.setRenderTarget(old);
    const u = new THREE.Vector3(), s = new THREE.Vector3(), b = new THREE.Vector3(), sx = this.dir.x, sz = this.dir.z, l = Math.hypot(sx, sz) || 1; let wu = 0, ws = 0, wb = 0; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = (j * W + i) * 4, a = ((i + .5) / W - .5) * 6.2831853, y = (j + .5) / H, h = Math.sqrt(1 - y * y), c = (Math.cos(a) * sx + Math.sin(a) * sz) / l * h, add = (v: THREE.Vector3, w: number) => { v.x += d[k] * w; v.y += d[k + 1] * w; v.z += d[k + 2] * w; }; add(u, y); wu += y; if (c > 0) { add(s, c); ws += c; } else { add(b, -c); wb -= c; } } u.divideScalar(wu); s.divideScalar(ws); b.divideScalar(wb);
    const E = Math.max(this.dir.y + .12, .08) * 2.2, g = new THREE.Vector3(this.sunColor.r * .036 * E, this.sunColor.g * .028 * E, this.sunColor.b * .018 * E).addScaledVector(u, .22), I = 1.3; AMB.aUp.value.copy(u).multiplyScalar(I); AMB.aDn.value.copy(g).multiplyScalar(I); AMB.aSun.value.copy(s).add(g).multiplyScalar(.5 * I); AMB.aBack.value.copy(b).add(g).multiplyScalar(.5 * I); AMB.aDir.value.set(sx / l, sz / l);
  }
  updateEnv() { this.ambient(); const o = this.env; this.env = this.pm.fromScene(this.envScene, 0, .1, 100); o?.dispose(); }
  /** Clouds drift: the next panorama is painted a strip per frame, then cross-faded in. */
  private moved = false;
  update(dt: number) {
    if (!this.live) return; this.time += dt;
    if (this.slice < this.slices) { if (this.slice === 0) { this.mat.uniforms.T.value = this.time + 9; if (this.next) { this.aim(this.next[0], this.next[1], this.mat.uniforms.cover.value); this.next = null; this.moved = true; } } this.draw(this.b, this.slice, this.slices); this.slice++; if (this.slice === this.slices) { this.uni.uSkyB.value = this.b.texture; this.mix = 0; } }
    else { this.mix += dt / 8; this.uni.uSkyMix.value = Math.min(1, this.mix); if (this.mix >= 1) { const t = this.a; this.a = this.b; this.b = t; this.uni.uSkyA.value = this.a.texture; this.uni.uSkyB.value = this.a.texture; this.uni.uSkyMix.value = 0; this.slice = 0; if (this.moved) { this.moved = false; this.updateEnv(); this.onLight(); } } }
  }
}
