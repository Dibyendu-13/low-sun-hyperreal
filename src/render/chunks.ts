/** Global shader overrides: one sun, three shadow cascades, foliage/skin transmission. Imported before any material compiles. */
import * as THREE from 'three';
const C = THREE.ShaderChunk as any;
const start = C.lights_fragment_begin.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
const end = C.lights_fragment_begin.indexOf('#pragma unroll_loop_end', start); const end2 = C.lights_fragment_begin.indexOf('#endif', end) + 6;
if (start < 0) throw new Error('three.js lighting chunk changed');
const sun = /* glsl */`
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	directLight.color = directionalLights[ 0 ].color; directLight.direction = directionalLights[ 0 ].direction; directLight.visible = true;
	float sunVis = 1.0;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	if ( receiveShadow ) {
		float left = 1.0; sunVis = 0.0; vec3 sc; float inside; vec2 eb;
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
			sc = vDirectionalShadowCoord[ i ].xyz; eb = min( sc.xy, 1.0 - sc.xy );
			inside = left * smoothstep( 0.0, 0.05, min( eb.x, eb.y ) ) * step( sc.z, 0.999 ) * step( 0.0, sc.z );
			if ( inside > 0.0 ) { sunVis += inside * getShadow( directionalShadowMap[ i ], directionalLightShadows[ i ].shadowMapSize, 1.0, directionalLightShadows[ i ].shadowBias, directionalLightShadows[ i ].shadowRadius, vDirectionalShadowCoord[ i ] ); left -= inside; }
		}
		#pragma unroll_loop_end
		sunVis += max( left, 0.0 );
	}
	#endif
	#ifdef SUN_OCCLUSION
	sunVis *= SUN_OCCLUSION;
	#endif
	directLight.color *= sunVis;
	#ifdef FOLIAGE
	{
		float nl = dot( geometryNormal, directLight.direction ), wrapNL = saturate( nl * 0.7 + 0.3 );
		float thru = pow( saturate( dot( - geometryViewDir, directLight.direction ) ), 3.0 );
		reflectedLight.directDiffuse += directLight.color * BRDF_Lambert( material.diffuseColor ) * ( wrapNL + FOLIAGE * ( saturate( - nl ) * 0.5 + thru * 1.15 ) * vec3( 1.2, 0.95, 0.42 ) );
	}
	#else
	RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	#endif
#endif
`;
C.lights_fragment_begin = C.lights_fragment_begin.slice(0, start) + sun + C.lights_fragment_begin.slice(end2);

export const glNoise = /* glsl */`
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm2(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; a*=.5; } return s; }
`;
export const patch = (m: THREE.Material, key: string, fn: (s: THREE.WebGLProgramParametersWithUniforms) => void) => { m.onBeforeCompile = fn as any; m.customProgramCacheKey = () => key; return m; };
/** Marks pixels that move with the camera (alpha 0) so motion blur leaves them sharp. */
export const RIDER_MASK = '#include <dithering_fragment>\n gl_FragColor.a = 0.0;';

/** Pre-computed value noise (r) and 4-octave fbm (g), 64 cells per tile. One fetch instead of 4-16 hashes, and mipmaps anti-alias it for free. */
let nz: THREE.DataTexture | null = null;
export function noiseTex() {
  if (nz) return nz; const N = 512, C = 64, d = new Uint8Array(N * N * 4), f = Math.fround; void f; const h = (x: number, y: number, s: number) => { let k = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177); k = Math.imul(k ^ (k >>> 13), 1274126177); return ((k ^ (k >>> 16)) >>> 0) / 4294967296; };
  const oct = (n: number, s: number) => { const g = new Float32Array(n * n); for (let i = 0; i < n * n; i++) g[i] = h(i % n, (i / n) | 0, s); const o = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N * n, v = y / N * n, i = u | 0, j = v | 0; let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); const i2 = (i + 1) % n, j2 = (j + 1) % n; const p = g[j * n + i], q = g[j * n + i2], r = g[j2 * n + i], t = g[j2 * n + i2]; o[y * N + x] = (p + (q - p) * a) * (1 - b) + (r + (t - r) * a) * b; } return o; };
  const a = oct(C, 1), o1 = oct(C, 2), o2 = oct(C * 2, 3), o3 = oct(C * 4, 4), o4 = oct(N, 5); for (let i = 0; i < N * N; i++) { d[i * 4] = a[i] * 255; d[i * 4 + 1] = (o1[i] * .5 + o2[i] * .25 + o3[i] * .125 + o4[i] * .0625) * 255; d[i * 4 + 3] = 255; }
  nz = new THREE.DataTexture(d, N, N); nz.wrapS = nz.wrapT = THREE.RepeatWrapping; nz.minFilter = THREE.LinearMipmapLinearFilter; nz.magFilter = THREE.LinearFilter; nz.generateMipmaps = true; nz.needsUpdate = true; return nz;
}
export const glNoiseT = /* glsl */`
uniform sampler2D tNz;
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ return texture2D(tNz,p/64.).r; }
float fbm2(vec2 p){ return texture2D(tNz,p/64.).g; }
`;

/** Ambient cube distilled from the baked sky. Rough surfaces use this instead of ten-plus environment-map fetches per pixel. */
export const AMB = { aUp: { value: new THREE.Vector3(1, 1, 1) }, aDn: { value: new THREE.Vector3(.2, .2, .2) }, aSun: { value: new THREE.Vector3(1, 1, 1) }, aBack: { value: new THREE.Vector3(1, 1, 1) }, aDir: { value: new THREE.Vector2(1, 0) } };
export const cheapAmbient = (s: any, k = 1) => { Object.assign(s.uniforms, AMB); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 aUp,aDn,aSun,aBack; uniform vec2 aDir;').replace('#include <lights_fragment_maps>', `{ vec3 wn=(vec4(geometryNormal,0.)*viewMatrix).xyz, w2=wn*wn; irradiance+=PI*${k.toFixed(2)}*((wn.y>0.?aUp:aDn)*w2.y+mix(aBack,aSun,dot(wn.xz,aDir)*.5+.5)*(w2.x+w2.z)); }`); };
