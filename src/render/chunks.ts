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
