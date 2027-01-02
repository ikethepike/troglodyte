import * as THREE from 'three';
import { WORLD } from '../world/worldconst.js';
import { SLICK_GLSL } from '../world/slick.js';
import { ROCK_GLSL } from './rockface.js';
import { MASK_U, MASK_PARS, MASK_OUT } from './post.js';

// Global shader uniforms shared by every patched material.
export const G = {
  uTime: { value: 0 },
  uWash: { value: new THREE.DataTexture(new Uint8Array([0, 0]), 1, 1, THREE.RGFormat) }, // (country just fixed in your head: game/navigation.js; drawn by post.js)
  uWashK: { value: new THREE.Vector3(1 / WORLD, 1, 0) }, // (world to its texture, blocks a side, anything in it now)
  tHgt: { value: new THREE.DataTexture(new Uint16Array([0]), 1, 1, THREE.RedFormat, THREE.HalfFloatType) }, // (how high the bare ground stands, 8 m: farland.js; post.js draws contours by it)
  tWake: { value: new THREE.DataTexture(new Uint8Array([0, 128, 128, 0]), 1, 1, THREE.RGBAFormat) }, // (where rocks trouble the river: world/rockwakes.js)
  uWake: { value: new THREE.Vector4(0, 0, 1, 0) }, // (that map's corner, one over its width, whether there is anything in it)
  uWind: { value: new THREE.Vector2(0.3, 0.1) },
  uWindOff: { value: new THREE.Vector2(0, 0) },
  uIce: { value: 0 },          // ice on still water (cm / 10)
  uIceHole: { value: new THREE.Vector4(0, 0, 0, 0) }, // the hole chopped or broken through it: x, z, how wide, how open (1, to 0 as it skins over)
  uFarR: { value: 1e6 },       // where the far range has fully taken over from the chunks (farland.js)
  uSunUp: { value: 0 },        // the sun's own strength on what it reaches, 0 at night
  uImpBare: { value: 0 },      // winter: the far trees' pictures are the bare ones
  uBare: { value: 0 },         // leaf-off: the far woods as grey twigs
  uAutumn: { value: 0 },       // fall colour: species palette across the canopy
  uGlaze: { value: 0 }, uLoad: { value: 0 }, uHail: { value: 0 }, // (the weight of the ice; hail lying on the ground)
  uFrost: { value: 0 },
  uDrought: { value: 0 },      // baseflow failing: small creeks drop in a dry spell        // hoarfrost after a clear, cold night        // freezing-rain glaze on everything out of doors          // ice on still water, 0..1 (≈ thickness / 10 cm) // wind integrated over time (drift of particles)
  uPopDist: { value: 40 },
  uLod: { value: new THREE.Vector4(48, 8, 120, 18) }, // where a tree's full model gives way to the light one, and that to its picture (distance, width of the crossing; twice): world/florapool.js
  uStrike: { value: new THREE.Vector2(1, 0) }, // the way the folds run (geology.js strike), for the rock's joints
  tNoise: { value: null },     // the hash lattice the shaders' value noise reads (post.js InkPost draws it)
  uHideR: { value: 0 }, // (film camera: plants standing within this many metres of it are left out)
  uFlood: { value: 0 },
  tLoc: { value: null },       // how each stream itself stands against the range's flood (localwater.js; worldgen riseAt)
  uFlash: { value: 0 },
  uFlashB: { value: 0 },      // the flash off bare ground (burned over, slid): game/runoff.js
  uSkyCol: { value: new THREE.Color(0.4, 0.4, 0.42) }, // the sky's colour, as still water reflects it
  uAmb: { value: 1 },          // the light about, 0 (a cave, a black night) .. ~1 (noon): for unlit shaders
  uTorchP: { value: new THREE.Vector4() }, // the torch: where (xyz) and whether lit (w)
  uSnow: { value: 0 },        // the deepest snow cover anywhere, 0..1 (0: none to draw)
  tSnow: { value: null },     // where it lies, over the whole range (snowfield.js)
  uSnowOut: { value: new THREE.Vector2() }, // and beyond the range's edge: (mean cover, the middle height)
  uMelt: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) }, // where it is melted or trodden out (x, z, how far, how much: game/snowground.js)
  uPlaster: { value: new THREE.Vector3() }, // blown onto what faces the wind (the way it comes from, xz; how much)
  uCrust: { value: 0 },       // snow frozen hard enough to skid on
  uWet: { value: 0 },         // surfaces darkened by rain
  uLeafTint: { value: new THREE.Vector3(1, 1, 1) }, // seasonal colour of foliage
  uPlayer: { value: new THREE.Vector3(0, -999, 0) },
  uBloom: { value: new THREE.Vector2(0, 0) },  // (spring bloomers, summer bloomers) in flower
  // the sun on the land (light.js): a map of the whole range (r: direct light reaching the ground past the
  // ridges, g: canopy overhead), the light's direction, the clouds (xy: their drift in metres, z: cover,
  // w: how much of the sun a cloud takes), their height, the eye, and the real shadows near it (x: reach in
  // metres, y: 1 when they are drawn)
  tSunMap: { value: null },
  uSunDirW: { value: new THREE.Vector3(0.3, 0.8, 0.3) },
  uCloudK: { value: new THREE.Vector4(0, 0, 0.2, 0.8) },
  uCloudAlt: { value: 1500 },
  uWorldK: { value: 1 / WORLD },
  uEye: { value: new THREE.Vector3() },
  uShadowK: { value: new THREE.Vector3(60, 0, 1) },
};
G.uBow = G.uLoad; // (limbs bow by the weight on them)

const NOISE_GLSL = /* glsl */`
float h21(vec2 p){ p = fract(mod(p, 289.0)*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
uniform sampler2D tNoise; // (the same lattice drawn once: one filtered look-up for four hashes; post.js vnt)
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return texture2D(tNoise, (mod(i, 289.0) + f + 0.5) / 289.0).r; }
`;

// The clouds are one field over the whole range, in metres at their own height: the sky draws it, and the
// ground under a cloud is in its shadow (the same field, looked up along the sun's ray).
export const CLOUD_GLSL = /* glsl */`
#ifdef CLOUD_TEX
uniform sampler2D tNoise;
float hsN(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return texture2D(tNoise, (mod(i, 289.0) + f + 0.5) / 289.0).r; }
#else
float hsH(vec2 p){ p = fract(mod(p, 289.0)*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float hsN(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hsH(i),hsH(i+vec2(1,0)),f.x), mix(hsH(i+vec2(0,1)),hsH(i+vec2(1,1)),f.x), f.y); }
#endif
float hCloud(vec2 p){ p *= 0.0006; return hsN(p) * 0.5 + hsN(p * 2.3 + 11.0) * 0.28 + hsN(p * 5.1 + 3.0) * 0.14 + hsN(p * 11.3 + 7.0) * 0.08; }
float hCover(float n, float c){ return smoothstep(0.66 - c * 0.5, 0.9 - c * 0.42, n); }
`;
// How much of the sun (or the moon) reaches a point: the ridges between it and the light (the range's own
// shadow, light.js SunField), and the clouds. Worked out at the vertices: both are broad.
const SUN_VERT = '#define CLOUD_TEX\n' + CLOUD_GLSL + /* glsl */`
uniform sampler2D tSunMap; uniform vec3 uSunDirW; uniform vec4 uCloudK; uniform float uCloudAlt, uWorldK;
varying vec3 vSun; // (the sun reaching here now, the canopy overhead, the sun this place gets in a day)
vec3 hSunAt(vec3 wp){
  vec4 m = texture2D(tSunMap, wp.xz * uWorldK + 0.5);
  vec2 cp = wp.xz + uSunDirW.xz * ((uCloudAlt - wp.y) / max(uSunDirW.y, 0.12)) + uCloudK.xy;
  return vec3(m.r * (1.0 - hCover(hCloud(cp), uCloudK.z) * uCloudK.w), m.g, m.a);
}
`;
const SUN_FRAG = /* glsl */`
varying vec3 vSun; uniform vec3 uEye; uniform vec3 uShadowK;
`;
// three's own directional-light loop, with the sun taken down by vSun, and the shadow map's shadows (cast by
// the trees, rocks and buildings near you) faded at their reach into HFAR: for the ground, the shade of the
// canopy that stands over it; for everything else, none
const LIGHTS_BEGIN = THREE.ShaderChunk.lights_fragment_begin.replace(
  /getDirectionalLightInfo\( directionalLight, directLight \);[\s\S]*?#endif/,
  `getDirectionalLightInfo( directionalLight, directLight );
		directLight.color *= vSun.x;
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		directLight.color *= hFade > 0.0 ? mix( hFar, ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity * HSHADE, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0, hFade ) : hFar; // (past the map's reach, and at night, no taps: they would be weighed at 0)
		#else
		directLight.color *= hFar;
		#endif`);
if (!LIGHTS_BEGIN.includes('hFar')) console.error('materials: three\'s directional light loop has changed; the sun patch did not apply');
// ground: canopy shade beyond the shadows' reach, and less of the sky under the trees; leaf: foliage takes
// its own shadows lightly (a leaf card shadowing its neighbour is noise, not form)
export function sunPatch(sh, { ground = false, leaf = false } = {}) {
  for (const k of ['tSunMap', 'uSunDirW', 'uCloudK', 'uCloudAlt', 'uWorldK', 'uEye', 'uShadowK', 'tNoise']) sh.uniforms[k] = G[k];
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\n' + SUN_VERT)
    .replace('#include <worldpos_vertex>', `
      #if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
        vec4 worldPosition = vec4(vWPos, 1.0); // (as drawn: the instance's packed matrix row left out, the wind's lean in)
      #endif
      vSun = hSunAt(vWPos);`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\n' + SUN_FRAG + `#define HSHADE ${leaf ? '0.7' : '1.0'}\n`)
    .replace('#include <lights_fragment_begin>', `
      float hFade = uShadowK.y * (1.0 - smoothstep(uShadowK.x * 0.72, uShadowK.x, distance(vWPos.xz, uEye.xz)));
      float hFar = ${ground ? '1.0 - vSun.y * uShadowK.z * (0.62 + 0.2 * vn(vWPos.xz * 0.35) - 0.12 * step(0.62, vn(vWPos.xz * 0.9 + 3.0)))' : '1.0'};
      ` + LIGHTS_BEGIN)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      ${ground ? 'reflectedLight.indirectDiffuse *= 1.0 - vSun.y * uShadowK.z * 0.3;' : ''}`);
}

// how much snow lies at a place, 0..1 (snowfield.js: 1 there is 40 cm, the map's white 1.6)
export const SNOW_GLSL = /* glsl */`
uniform sampler2D tSnow;
float snowLies(vec3 p) { return uSnow > 0.0 ? min(1.0, texture2D(tSnow, p.xz * 0.000244140625 + 0.5).r * 1.6) : 0.0; }
`;
// how high it stands over the ground, m (game/snowground.js top, the same sum)
export const SNOW_RISE = /* glsl */`
uniform float uSnow; uniform sampler2D tSnow; uniform vec4 uMelt[12];
float snowRise(vec2 p) {
  if (uSnow <= 0.0) return 0.0;
  float d = texture2D(tSnow, p * 0.000244140625 + 0.5).r * 1.6; if (d <= 0.0) return 0.0;
  d *= 0.34 * (0.84 + 0.16 * sin(p.x * 0.41 + 1.7 * sin(p.y * 0.23)) * sin(p.y * 0.37 + 1.3 * sin(p.x * 0.19)));
  for (int i = 0; i < 12; i++) if (uMelt[i].w > 0.0) d *= 1.0 - uMelt[i].w * (1.0 - smoothstep(uMelt[i].z, uMelt[i].z + 1.8, distance(p, uMelt[i].xy)));
  return d;
}
`;
const snowRiseU = (sh) => { sh.uniforms.uSnow = G.uSnow; sh.uniforms.tSnow = G.tSnow; sh.uniforms.uMelt = G.uMelt; };
// snow settles on up-facing surfaces where it lies (snowfield.js); rain darkens everything
const SNOW_PARS = /* glsl */`
uniform float uSnow; uniform float uWet; uniform float uGlaze; uniform float uLoad; uniform float uHail; uniform float uFrost; uniform float uSunUp; uniform vec3 uPlaster;
varying vec3 vWPos;
${SNOW_GLSL}`;
// (each part only when it is there at all: a summer's day doesn't pay for the snow's noise on every leaf;
// with its amount at 0 each mix below leaves the colour exactly as it was)
const SNOW_FRAG = /* glsl */`
{
  vec3 wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  if (uSnow > 0.0) {
    float nz = vn(vWPos.xz * 0.9) * 0.6 + vn(vWPos.xz * 0.13) * 0.4;
    float lie = snowLies(vWPos); lie = clamp(lie + (nz - 0.5) * 0.5 * lie * (1.0 - lie) * 2.0, 0.0, 1.0); // (ragged where it thins)
    float s = lie * smoothstep(0.25 + nz * 0.25, 0.75, wn.y + lie * 0.25) * SKYK;
    // the sun is to the south: as the snow goes, south-facing slopes melt out first and the
    // north-facing coves hold it longest (world +z is south)
    s *= 1.0 - clamp(wn.z * smoothstep(0.0, 1.0, wn.y * 2.0) * (1.15 - lie) * 1.2, 0.0, 0.95);
    // (and by the sun each place really gets in a day, behind its ridges: thin snow is gone first from the
    // open sunny ground and lies on in the hollows the winter sun never reaches)
    s *= 1.0 - clamp((vSun.z - 0.42) * (1.05 - lie) * 1.2, 0.0, 0.9);
    // (a blizzard plasters whatever faces it: one side of every trunk and wall, in ragged patches)
    if (uPlaster.z > 0.0) s = max(s, uPlaster.z * SKYK * min(1.0, lie * 2.0) * smoothstep(0.35, 0.8, dot(wn.xz, uPlaster.xy) + (vn(vec2(vWPos.x + vWPos.z, vWPos.y) * 2.3) - 0.5) * 0.9));
    if (TRAILK > 0.0) s *= 1.0 - TRAILK * 0.6 * (1.0 - 0.8 * smoothstep(0.45, 1.1, texture2D(tSnow, vWPos.xz * 0.000244140625 + 0.5).r * 1.6)); // (till a real fall covers them)
    //  trodden into packed, darker tracks where trails and roads run
    diffuseColor.rgb *= 1.0 - uWet * 0.28 * smoothstep(0.0, 0.6, wn.y) * SKYK;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.83, 0.92, 1.04) * (0.9 + nz * 0.15), clamp(s * 1.25, 0.0, 1.0));
  } else diffuseColor.rgb *= 1.0 - uWet * 0.28 * smoothstep(0.0, 0.6, wn.y) * SKYK;
  // hoarfrost: feathery white on everything facing the open sky, gone once the sun gets on it
  // (it goes first where the morning sun reaches, and lies on in the ridge's shadow and the north coves)
  if (uFrost > 0.0) {
    float fr = SKYK * uFrost * smoothstep(0.2, 0.8, wn.y) * (0.55 + 0.45 * vn(vWPos.xz * 3.7)) * (1.0 - 0.9 * vSun.x * uSunUp);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.87, 0.86), clamp(fr * 0.75, 0.0, 0.75));
  }
  // freezing rain: a clear glassy rind on every twig and stone, catching the light
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.75 + vec3(0.32, 0.36, 0.38), uGlaze * 0.7 * SKYK);
  // (and with an inch of it on, the whole wood is glass: paler, and where the sun gets at it, points of white fire that go as you move)
  if (uLoad > 0.05) {
    float lk = min(1.0, uLoad) * SKYK, dC = distance(vWPos, cameraPosition);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.70, 0.76), lk * 0.3);
    float gs = 64.0 * exp2(-floor(log2(max(dC, 2.0) * 0.5))); vec3 gp = vWPos * gs, gv = floor(gp), ev = normalize(cameraPosition - vWPos); float gl = h21(gv.xy + gv.z * 7.3), ga = fract(gl * 17.0 + dot(ev, vec3(5.0, 3.0, 7.0)));
    diffuseColor.rgb += vec3(2.2, 2.3, 2.5) * lk * (1.0 - 0.95 * smoothstep(0.6, 0.9, wn.y)) * step(0.93, gl) * smoothstep(0.86, 1.0, ga) * (1.0 - smoothstep(0.3, 0.6, length(gp - gv - 0.5))) * (0.12 + vSun.x * uSunUp) * (1.0 - smoothstep(25.0, 70.0, dC));
  }
  // hail lying: stones, one by one near by, a grey white further off; only on what lies level
  if (uHail > 0.01) {
    float dC = distance(vWPos, cameraPosition), up = smoothstep(0.72, 0.92, wn.y) * SKYK, far = smoothstep(4.0, 13.0, dC), patchy = 0.55 + 0.45 * vn(vWPos.xz * 0.5);
    float st = 0.0; // (three scatterings, each turned and of its own size, or they lie in rows)
    for (int i = 0; i < 3; i++) {
      float fi = float(i), an = 0.4 + fi * 1.1; vec2 hq = mat2(cos(an), sin(an), -sin(an), cos(an)) * vWPos.xz * (15.0 + fi * 6.0) + fi * 7.7, hc = floor(hq), hf = fract(hq) - 0.5; float hr = h21(hc + fi * 31.0), hz = 0.17 + 0.14 * h21(hc + 5.3);
      st = max(st, step(hr, uHail * patchy * 0.85) * (1.0 - smoothstep(hz, hz + 0.1, length(hf - (vec2(h21(hc + 3.1), h21(hc + 9.7)) - 0.5) * 0.5))));
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.92, 0.96), up * mix(st, uHail * patchy * 0.42, far));
  }
}
`;
function addSnowFrag(sh, trail = false, cover = false) {
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + (trail ? 'varying float vTrail;\n#define TRAILK vTrail' : '#define TRAILK 0.0') + (cover ? '\nvarying float vCover;\n#define SKYK (1.0 - vCover)' : '\n#define SKYK 1.0'));
  sh.uniforms.tNoise = G.tNoise; sh.uniforms.uStrike = G.uStrike; sh.uniforms.uSnow = G.uSnow; sh.uniforms.tSnow = G.tSnow; sh.uniforms.uWet = G.uWet; sh.uniforms.uGlaze = G.uGlaze; sh.uniforms.uLoad = G.uLoad; sh.uniforms.uHail = G.uHail; sh.uniforms.uFrost = G.uFrost; sh.uniforms.uSunUp = G.uSunUp; sh.uniforms.uPlaster = G.uPlaster;
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\n' + SNOW_PARS + NOISE_GLSL)
    .replace('#include <lights_lambert_fragment>', SNOW_FRAG + '\n#include <lights_lambert_fragment>');
}

const HEAD_NOISE = /* glsl */`
float h21v(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vnv(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21v(i),h21v(i+vec2(1,0)),f.x), mix(h21v(i+vec2(0,1)),h21v(i+vec2(1,1)),f.x), f.y); }
`;
const HEAD = HEAD_NOISE + `
#ifdef LIFT
${SNOW_RISE}
#endif
` + /* glsl */`
uniform vec2 uWindOff;
uniform float uTime; uniform vec2 uWind; uniform float uSwayK; uniform float uPopDist; uniform vec3 uPlayer; uniform float uPushK; uniform vec2 uBloom; uniform float uHideR; uniform float uBow;
uniform vec3 uEye; // (the eye, not whichever camera is drawing: the shadow pass draws from the sun)
uniform vec4 uLod;
varying float vBurn, vCharH; varying float vIRand; varying float vBloom; varying vec2 vBand; // (which of the stipple's dots it is drawn through: from, to)
varying vec3 vWPos;
#ifdef FLEX
attribute vec4 aLimb1, aLimb2; attribute vec2 aSwing; // (the joints a corner hangs from, how far it turns about each, and where each is in its swing: world/flora.js hang)
// turned about a joint toward the push F: nothing end-on to it, most across it, and never stretched
vec3 hinge(vec3 p, vec4 L, vec3 F){
  vec3 o = L.xyz * 40.0, v = p - o, r = cross(v, F) * (L.w / max(length(v), 1e-4)); float a2 = dot(r, r);
  return o + v * (1.0 - a2 * 0.5) + cross(r, v) * (1.0 - a2 / 6.0); // (sine and cosine of a small turn)
}
#endif
float easeBack(float x){ float c1=1.70158; float c3=c1+1.0; float y=x-1.0; return 1.0 + c3*y*y*y + c1*y*y; }
`;

const BEGIN = /* glsl */`
#include <begin_vertex>
vec2 windOff = vec2(0.0);
float grow = 1.0; // (how much of its size it is drawn at)
vIRand = 0.0; vBurn = 0.0; vCharH = 0.0;
vBloom = 0.0;
vBand = vec2(0.0, 1.0);
#ifdef USE_COLOR
  // blossoms are keyed by vertex colour (r≈1, g≈.5); out of season they collapse away
  if (color.r > 0.93 && abs(color.g - 0.5) < 0.06) {
    float on = color.b < 0.85 ? uBloom.x : uBloom.y;
    grow = step(0.5, on); transformed *= grow;
    vBloom = color.b < 0.85 ? 1.0 : 2.0;
  }
#endif
#ifdef USE_INSTANCING
  float iSpawn = instanceMatrix[0][3];
  float iRand = instanceMatrix[1][3];
  #ifdef LIFT
    float snowM = floor(iRand) / 15.0; iRand = fract(iRand);
  #endif
  float iMode = instanceMatrix[2][3];
  vec3 iPos = instanceMatrix[3].xyz;
  vBurn = max(0.0, instanceMatrix[3][3] - 1.0); // (what fire has done to it, over the 1 that says it stands: game/firetouch.js)
  vIRand = iRand;
  float pp, dEye = distance(iPos, uEye);
  #ifdef IMPOSTOR
    vImpI = floor(iRand); vIRand = iRand = fract(iRand);
  #endif
  // coming into view a plant is inked in, stipple by stipple (fragment: vBand), rising the last bit of its height as
  // it does: no springing up out of the ground. A tree is drawn by the model its distance asks for (florapool.js),
  // and where two meet by both, each through the dots the other leaves: every pixel shows exactly one of the two.
  if (iMode < 0.5) {
    pp = clamp((uTime - iSpawn) / 1.1, 0.0, 1.0);
    float a1 = clamp((uLod.x - dEye) / uLod.y + 0.5, 0.0, 1.0), a2 = clamp((uLod.z - dEye) / uLod.w + 0.5, 0.0, 1.0);
    if (iMode > 0.25) vBand = vec2(a2, 1.0); else if (iMode > 0.15) vBand = vec2(a1, a2); else if (iMode > 0.05) vBand = vec2(0.0, a1);
    vBand.y = min(vBand.y, pp);
  } else if (iMode > 999.0) { // (a rock: let go at a distance of its own)
    vBand.y = min(clamp((uTime - iSpawn) / 1.1, 0.0, 1.0), clamp((mod(iMode, 1000.0) - dEye) / 14.0, 0.0, 1.0));
    if (iMode > 1999.0) { // (one with two models, 2000 the full and 3000 the light: they meet where a shrub's do)
      float a = clamp((uLod.x * 0.5 - dEye) / 5.0 + 0.5, 0.0, 1.0);
      if (iMode < 2999.0) vBand.y = min(vBand.y, a); else vBand.x = a;
    }
  } else {
    float R = uPopDist * (iMode > 1.5 ? 2.6 : 1.0);
    pp = clamp((R * (0.75 + iRand * 0.5) - dEye) / (iMode > 1.5 ? 9.0 : 6.0), 0.0, 1.0);
    vBand.y = pp;
    if (iMode > 2.05) { // (a shrub with two models: they meet halfway to where the trees' do)
      float a = clamp((uLod.x * 0.5 - dEye) / 5.0 + 0.5, 0.0, 1.0);
      if (iMode < 2.15) vBand.y = min(pp, a); else vBand.x = a;
    }
    float up = mix(0.82, 1.0, pp * pp * (3.0 - 2.0 * pp)); transformed *= up; grow *= up;
  }
  #ifdef IMPOSTOR
    vec4 impD = uImpDim[int(vImpI)]; float impY = mix(impD.y, impD.z, position.y);
    #define PY impY
  #else
    #define PY position.y
  #endif
  float hgt = max(PY, 0.0);
  // (what doesn't sway, the rocks and logs, has none of this to work out; nor has what won't be drawn)
  #ifdef SWAYS
  if (!(POP_GONE)) {
  float wsp = length(uWind);
  // gusts roll across the forest as waves travelling downwind; each plant leans with the wind,
  // bends further in a gust and sways about that; outer branches lag a little
  vec2 gp = iPos.xz * 0.03 - uWindOff * 0.3;
  float gust = smoothstep(0.2, 0.85, vnv(gp) * 0.7 + vnv(gp * 2.3 + 7.0) * 0.3);
  // (a plant swings at a pace of its own whatever the wind, which only swings it further. The pace must stay fixed: it
  // is multiplied by the whole time gone by, and a change in it would throw every tree about)
  float ph = uTime * 1.25 + iPos.x * 0.11 + iPos.z * 0.13 + iRand * 6.2831;
  #if !defined( FLEX ) && !defined( IMPOSTOR )
    ph += length(position.xz) * 0.15;
  #endif
  float bend = 0.4 + gust * 0.95 + sin(ph) * 0.3 + sin(ph * 2.3) * 0.1;
  windOff = uWind * bend * hgt * hgt * uSwayK;
  #ifdef FLEX
  // (the branches' own swing is let go by the edge of the full model, where it is a pixel or so, and the great limbs' by
  // the edge of the light one: the picture beyond it only leans)
  float give2 = 1.0 - smoothstep(uLod.x - 16.0, uLod.x - 4.0, dEye), give1 = 1.0 - smoothstep(uLod.z - 40.0, uLod.z - 12.0, dEye);
  if (aLimb1.w > 1e-4 && give1 > 0.0) {
    // the limbs, each about its own joint: pressed downwind, more in a gust, and swinging there in time of their own,
    // up and down as well as along, the great limbs slowly and the branches on them quicker. (In the tree's own frame;
    // a gale presses less than in proportion, for what bends out of the wind catches less of it)
    mat3 iR = mat3(instanceMatrix);
    vec3 wm = (vec3(uWind.x, 0.0, uWind.y) * iR) / length(iR[1]); wm *= 1.35 / (1.0 + 0.35 * wsp);
    float wl = length(wm), t = uTime * FLEX, lively = 0.25 + 0.4 * gust, p1 = aSwing.x * 6.2831 + iRand * 40.0;
    vec3 F1 = wm * (0.3 + gust * 0.8 + lively * (sin(t * 1.9 + p1) * 0.65 + sin(t * 2.9 + p1 * 1.7) * 0.35));
    F1.y += wl * lively * (sin(t * 1.6 + p1 * 1.3) * 0.65 + sin(t * 2.5 + p1 * 2.1) * 0.35);
    F1.y -= uBow * 0.55; // (bowed down under the weight of the ice: game/icestorm.js)
    vec3 q = position;
    if (aLimb2.w > 1e-4 && give2 > 0.0) {
      float p2 = aSwing.y * 6.2831 + iRand * 23.0;
      vec3 F2 = wm * (0.25 + gust * 0.7 + lively * sin(t * 3.7 + p2)); F2.y += wl * lively * sin(t * 4.6 + p2 * 1.7) - uBow * 0.9;
      q = hinge(q, aLimb2, F2 * give2);
    }
    transformed += (hinge(q, aLimb1, F1 * give1) - position) * grow;
  }
  #endif
  #ifdef USE_MAP
    // leaves flutter (anything not mapped to the bark/solid part of the atlas)
    if (!(uv.x > 0.74 && uv.y < 0.25)) {
      float fl = sin(uTime * 9.0 + dot(position, vec3(3.1, 2.7, 1.9)) + iRand * 20.0) * 0.035 * (0.25 + wsp * (0.6 + gust));
      windOff += vec2(fl, fl * 0.7) * min(1.0, hgt * 0.5);
    }
  #endif
  }
  #endif
#endif
`;

const PROJECT = /* glsl */`
vec4 mvPosition = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  mat4 iM = instanceMatrix; iM[0][3] = 0.0; iM[1][3] = 0.0; iM[2][3] = 0.0; iM[3][3] = 1.0;
  vCharH = max(PY, 0.0) * length(iM[1].xyz);
  #ifdef IMPOSTOR
    // the picture stands where the trunk does, along the tree's own lean, and turns about it to face the eye
    vec3 impUp = iM[1].xyz, impE = uEye - iPos; impE.y *= 0.25; impE = normalize(impE); vec3 impS = normalize(cross(impUp, impE));
    mvPosition.xyz = iPos + impUp * impY + impS * position.x * impD.x * length(iM[0].xyz);
    vImpN = impS * position.x * 0.9 + impE * 0.55 + normalize(impUp) * (position.y * 0.9 - 0.05); // (round, as a crown is)
  #else
  mvPosition = iM * mvPosition;
  #endif
  if (uHideR > 0.0 && length(iPos.xz - uEye.xz) < uHideR) mvPosition.xyz = vec3(1e5); // (film: out of the way)
  mvPosition.xz += windOff;
  #ifdef LIFT
    mvPosition.y += snowRise(iPos.xz) * snowM; // (on the snow, not under it)
  #endif
  mvPosition.y -= dot(windOff, windOff) * 0.5 / max(1.0, max(PY, 0.0) * length(iM[1].xyz));
  if (uPushK > 0.0) {
    // soft plants part around your legs instead of swallowing the camera
    vec2 dp = mvPosition.xz - uPlayer.xz;
    float dd = length(dp);
    float f = (1.0 - smoothstep(0.25, 1.35, dd)) * (1.0 - step(2.2, abs(iPos.y - uPlayer.y)));
    float hp = max(position.y, 0.0);
    mvPosition.xz += dp / max(dd, 0.05) * f * hp * uPushK;
    mvPosition.y -= f * hp * uPushK * 0.35;
  }
#endif
vWPos = (modelMatrix * mvPosition).xyz;
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;
#ifdef USE_INSTANCING
  // an instance whose every fragment would be thrown away (inked out, or out past its distance: POP_GONE,
  // the fragment shader's own test for "all of it") is put beyond the far plane, so its triangles are never
  // drawn at all. vBand is the same at each of its vertices.
  if (POP_GONE) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
#endif
`;

// The fall of the leaf, and bare woods till spring: the broadleaf clusters (the atlas's top row) go leaf by
// leaf, each tree in its own week; the oaks and beeches (the leather-brown ones) hold a third of theirs,
// rattling, till the new buds push them off. The needles, the ferns and the grass stay.
const BARE_FRAG = /* glsl */`
  #ifdef USE_MAP
  if (uBare > 0.0 && vMapUv.y > 0.5) {
    float gone = smoothstep(vIRand * 0.55, vIRand * 0.55 + 0.45, uBare) * (vIRand > 0.85 ? 0.64 : 0.97) * uBareK;
    vec2 lc = floor(vMapUv * vec2(48.0, 24.0)) + floor(vIRand * 64.0);
    lc = fract(lc * vec2(0.1031, 0.1030)); lc += dot(lc, lc.yx + 33.33);
    if (fract((lc.x + lc.y) * lc.x) < gone) discard;
  }
  #endif
`;
// Fire: the leaves scorch brown, then go, twig by twig from the ones that burned first; the bark is black from the foot up to where
// the flames stood against it, and all the way up on a tree that went to the top
const BURN_FRAG = /* glsl */`
  #ifdef USE_MAP
  if (vBurn > 0.34) {
    #ifdef IMPOSTOR
      vec2 bc = floor(vImpUv * vec2(64.0, 110.0)); bool twig = impLeaf > 0.4;
    #else
      vec2 bc = floor(vMapUv * vec2(52.0, 26.0)); bool twig = !(vMapUv.x > 0.74 && vMapUv.y < 0.25);
    #endif
    bc += floor(vIRand * 64.0); bc = fract(bc * vec2(0.1031, 0.1030)); bc += dot(bc, bc.yx + 33.33);
    if (twig && fract((bc.x + bc.y) * bc.x) < smoothstep(0.34, 0.9, vBurn) * 1.02) discard;
  }
  #endif
`;
const CHAR_FRAG = /* glsl */`
  if (vBurn > 0.001) {
    #ifdef IMPOSTOR
      float wood = 1.0 - impLeaf;
    #else
      float wood = vMapUv.x > 0.74 && vMapUv.y < 0.25 ? 1.0 : 0.0;
    #endif
    float lum = dot(diffuseColor.rgb, vec3(0.35, 0.5, 0.15)), up = vBurn * vBurn * 26.0 + vBurn * 3.5;
    float rag = 0.7 * sin(vWPos.x * 9.0 + vWPos.y * 2.0) * sin(vWPos.z * 8.0 - vWPos.y * 1.3) + 0.5 * sin(vWPos.y * 3.7 + vIRand * 40.0);
    float ch = 1.0 - smoothstep(0.7, 1.15, (vCharH + rag * (0.25 + vBurn)) / max(up, 0.05));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(lum * vec3(1.15, 0.72, 0.4), vec3(0.035, 0.03, 0.028), smoothstep(0.45, 0.8, vBurn)), (1.0 - wood) * smoothstep(0.14, 0.36, vBurn));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.04, 0.037) * (0.7 + 0.6 * lum), wood * ch * 0.93);
  }
`;
const LEAF_FRAG = /* glsl */`
  #if defined( USE_COLOR ) || defined( IMPOSTOR )
  if (vBloom > 0.5) diffuseColor.rgb = vBloom > 1.5 ? vec3(0.98, 0.78, 0.86) : vec3(0.97, 0.95, 0.9);
  else {
    #ifdef IMPOSTOR
      float leafy = impLeaf;
    #else
      float leafy = smoothstep(0.05, 0.12, vColor.g - vColor.b * 1.3);
    #endif
    #ifdef USE_MAP
      if (vMapUv.x > 0.74 && vMapUv.y < 0.25) leafy = 0.0; // (bark: a greyish-brown trunk can pass for a leaf's colour, and turned green in spring and scarlet in autumn)
    #endif
    // autumn: each tree turns its own colour — scarlet maples and sourwood, gold poplars and
    // birches, russet and leather-brown oaks — while the conifers stay dark
    vec3 fall = vIRand < 0.28 ? vec3(1.9, 0.62, 0.32) : vIRand < 0.62 ? vec3(1.55, 1.25, 0.42) : vIRand < 0.85 ? vec3(1.25, 0.82, 0.42) : vec3(0.95, 0.72, 0.45);
    // (each in its own week: the first scarlet in a green wood, the last green in a gold one)
    vec3 tint = mix(uLeafTint * (0.8 + vIRand * 0.45), fall * (0.85 + fract(vIRand * 7.0) * 0.3), clamp(uAutumn * 1.7 - fract(vIRand * 13.0) * 0.7, 0.0, 1.0));
    diffuseColor.rgb *= mix(vec3(1.0), tint, leafy); }
  #endif
`;

const BAREK = { tree: 1, vine: 1, bush: 0.3, young: 0.3, tall: 0.75, flora: 0.75 }; // (the laurel and rhododendron are evergreen)
export function patchInstanced(mat, sway = 0, extraFrag = null, key = '', snow = true, leaf = false, push = 0) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uPlayer = G.uPlayer;
    sh.uniforms.uPushK = { value: push };
    sh.uniforms.uBloom = G.uBloom;
    if (leaf) {
      sh.uniforms.uLeafTint = G.uLeafTint;
      sh.uniforms.uAutumn = G.uAutumn; sh.uniforms.uBare = G.uBare; sh.uniforms.uBareK = { value: BAREK[key] ?? 0.7 };
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uLeafTint;\nuniform float uAutumn, uBare, uBareK;\nvarying float vBurn, vCharH;').replace('#include <color_fragment>', '#include <color_fragment>\n' + LEAF_FRAG + CHAR_FRAG);
    }
    snowRiseU(sh);
    sh.uniforms.uTime = G.uTime;
    sh.uniforms.uWind = G.uWind;
    sh.uniforms.uWindOff = G.uWindOff;
    sh.uniforms.uPopDist = G.uPopDist; sh.uniforms.uLod = G.uLod;
    sh.uniforms.uHideR = G.uHideR; sh.uniforms.uBow = G.uBow;
    sh.uniforms.uSwayK = { value: sway };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n#define POP_GONE (vBand.x >= vBand.y)\n' + (sway ? '#define SWAYS\n' : '') + HEAD)
      .replace('#include <begin_vertex>', BEGIN)
      .replace('#include <project_vertex>', PROJECT);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vIRand;\nvarying float vBloom;\nvarying vec2 vBand;\n')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (vBand.x > 0.001 || vBand.y < 0.999) { float hnp = fract(sin(dot(floor(gl_FragCoord.xy), vec2(41.37, 289.11))) * 23421.631); if (hnp < vBand.x || hnp >= vBand.y) discard; } // (inking in, or out)');
    if (snow) addSnowFrag(sh);
    else sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\n');
    if (leaf) {
      // foliage right in front of your eyes dissolves (dithered) instead of filling the screen; a bush, which you stand
      // over and push through, is cut back along one clean ragged edge (the ink draws a line round every dot left of a dither)
      const near = key === 'bush' || key === 'young' ? '0.7 + 0.4 * vn(vWPos.xz * 7.0 + vWPos.y * 5.0)' : 'mix(0.45, 1.45, hn)';
      sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', `{
        float dc = length(vWPos - uEye);
        float hn = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
        bool bark = false;
        #ifdef USE_MAP
          bark = vMapUv.x > 0.74 && vMapUv.y < 0.25; // trunks and limbs stay solid
        #endif
        if (!bark && dc < ${near}) discard;
      }
      ${BARE_FRAG}
      ${BURN_FRAG}
      #include <alphatest_fragment>`)
      // a leaf card's normals say where in the crown it is, not which way the card faces: seen from behind it is lit
      // the same (three turns them round on a back face, and half of every crown went black)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#if defined( DOUBLE_SIDED ) && defined( USE_MAP )\n  if (!(vMapUv.x > 0.74 && vMapUv.y < 0.25)) normal *= faceDirection;\n#endif');
    }
    if (extraFrag) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + extraFrag);
    sh.uniforms.uEye = G.uEye;
    sunPatch(sh, { leaf });
  };
  mat.customProgramCacheKey = () => 'inst10' + sway + key + push;
  return mat;
}

// A ledge standing out of the hill, drawn as the face it stands out of (rockface.js): a bed runs on from the one into the
// other. Where a thing's tint would be is where it lies in the rock (chunkWorker.js ledge); its moss is in its corners' colours.
function makeBedrock() {
  const m = patchInstanced(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 0, null, 'bedrock'), patch = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    patch(sh);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBed; varying float vMoss;')
      .replace('vWPos = (modelMatrix * mvPosition).xyz;', 'vWPos = (modelMatrix * mvPosition).xyz;\nvMoss = smoothstep(0.965, 1.0, color.g / max(color.r, 0.01));\n#ifdef USE_INSTANCING_COLOR\n vBed = instanceColor;\n#else\n vBed = vec3(0.0, 99.0, 0.0);\n#endif');
    if (!sh.vertexShader.includes('vBed = instanceColor')) console.error('materials: the ledges did not take their rock');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBed; varying float vMoss;')
      .replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + ROCK_GLSL)
      .replace('#include <color_fragment>', `{ float dk; vec3 bn = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
        vec3 rc = rockFace(vWPos, vec4(vBed.xy, vBed.z, vBed.z), bn, distance(vWPos, uEye), dk) * (1.0 - dk);
        diffuseColor.rgb = mix(rc * (0.78 + 0.3 * vn(vWPos.xz * 0.9 + vWPos.y * 0.7)), vec3(0.36, 0.38, 0.22) * (0.8 + 0.4 * vn(vWPos.xz * 3.0)), vMoss * smoothstep(0.1, 0.6, bn.y) * 0.75); }`);
  };
  return m;
}

// A far tree: its picture (render/impostors.js), lit, tinted, snowed on and stripped of its leaves as the tree itself is.
export function makeImpostorMaterial(leafed, bare, dims, grid, px) {
  const m = patchInstanced(new THREE.MeshLambertMaterial({ alphaTest: 0.34, side: THREE.DoubleSide }), 0.00095, null, 'card', true, true);
  const patch = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    patch(sh);
    const U = { tLeafed: { value: leafed }, tBare: { value: bare }, uImpDim: { value: dims }, uGrid: { value: grid }, uTile: { value: px }, uImpBare: G.uImpBare };
    Object.assign(sh.uniforms, U);
    const def = `#define IMPOSTOR\n#define IMP_N ${dims.length}\n`;
    sh.vertexShader = def + 'uniform vec4 uImpDim[IMP_N]; varying float vImpI; varying vec3 vImpN; varying vec2 vImpUv;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vImpUv = uv;');
    sh.fragmentShader = def + 'uniform sampler2D tLeafed, tBare; uniform vec2 uGrid, uTile; uniform float uImpBare; varying float vImpI; varying vec3 vImpN; varying vec2 vImpUv; float impLeaf = 0.0;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `{
        // one of its two sides, or that turned about: four different trees of each kind
        float side = floor(vIRand * 2.0), flip = step(0.5, fract(vIRand * 2.0)), k = floor(vImpI + 0.5) * 2.0 + side;
        vec2 u = vec2(flip > 0.5 ? 1.0 - vImpUv.x : vImpUv.x, vImpUv.y), at = (vec2(mod(k, uGrid.x), floor(k / uGrid.x)) + (3.0 + u * (uTile - 6.0)) / uTile) / uGrid;
        vec2 dx = dFdx(vImpUv * uTile), dy = dFdy(vImpUv * uTile); float lod = 0.5 * log2(max(max(dot(dx, dx), dot(dy, dy)), 1e-6));
        vec4 t = texture2D(tLeafed, at), b = texture2D(tBare, at);
        vec2 lc = fract((floor(u * vec2(56.0, 96.0)) + floor(vIRand * 64.0)) * vec2(0.1031, 0.1030)); lc += dot(lc, lc.yx + 33.33);
        float gone = max(uImpBare, uBare > 0.0 ? smoothstep(vIRand * 0.55, vIRand * 0.55 + 0.45, uBare) * (vIRand > 0.85 ? 0.64 : 0.97) : 0.0);
        if (fract((lc.x + lc.y) * lc.x) < gone) t = b; // (the leaves down: the limbs behind them)
        vec3 c = t.rgb / max(t.a, 0.02);
        impLeaf = smoothstep(0.22, 0.38, (c.g - 1.3 * c.b) / max(c.g, 0.01));
        diffuseColor.rgb *= c; diffuseColor.a = t.a * (1.0 + max(lod, 0.0) * 0.3); // (the smaller copies thin out: held up to the same cover)
      }`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize((viewMatrix * vec4(vImpN, 0.0)).xyz);');
  };
  const key = m.customProgramCacheKey; m.customProgramCacheKey = () => key() + 'imp';
  return m;
}

// plain (non-instanced) materials that should also take snow & rain
export function patchSnow(mat, key) {
  // (a building's faces under its own roof take no snow, rain or frost: aCover, world/structure/structure.js;
  // a mesh without it is out in the weather)
  const cover = key === 'build' || key === 'buildDS';
  mat.onBeforeCompile = (sh) => {
    const trail = key === 'drift'; // (where it runs out over a road or a trail it is trodden like it)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;' + (trail ? '\nattribute float aTrail;\nvarying float vTrail;' : '') + (cover ? '\nattribute float aCover;\nvarying float vCover;' : ''))
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;' + (trail ? '\nvTrail = aTrail;' : '') + (cover ? '\nvCover = aCover;' : ''));
    addSnowFrag(sh, trail, cover);
    sunPatch(sh);
  };
  mat.customProgramCacheKey = () => 'snow4' + key;
  return mat;
}

export function makeTerrainMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWN;\nattribute float aTrail, aSnow;\nattribute vec4 aWay, aGeo;\nvarying vec4 vWay, vGeo;\nvarying float vTrail;\n' + SNOW_RISE)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += snowRise(position.xz) * aSnow;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);\nvTrail = aTrail; vWay = aWay; vGeo = aGeo;');
    snowRiseU(sh); addSnowFrag(sh, true);
    sh.uniforms.uAutumn = G.uAutumn; sh.uniforms.uBare = G.uBare; sh.uniforms.uTime = G.uTime; sh.uniforms.uSkyCol = G.uSkyCol; sh.uniforms.uCrust = G.uCrust;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWN;\nuniform float uAutumn, uBare, uTime; uniform vec3 uSkyCol; uniform float uCrust; varying vec4 vWay, vGeo; float hPuddle, hSlick, hTread, dE;' + SLICK_GLSL)
      .replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + ROCK_GLSL)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        float ln = vn(vWPos.xz * 1.3) * 0.55 + vn(vWPos.xz * 4.1) * 0.3 + vn(vWPos.xz * 0.21) * 0.4;
        float leaf = smoothstep(0.62, 0.95, vn(vWPos.xz * 8.3 + 7.0)); // (a paler fleck here and there)
        // a rock face (wherever the ground stands steeper than ~55°: the strata's ledges, a fall's amphitheatre,
        // a gorge wall) shows the rock it is made of, bed by bed at its own height (rockface.js)
        vec3 wn = normalize(vWN);
        float face = smoothstep(0.62, 0.4, wn.y + (vn(vWPos.xz * 0.8 + vWPos.y * 0.5) - 0.5) * 0.14 + (vn(vWPos.xz * 3.3) - 0.5) * 0.06); // (the turf's edge along it, ragged)
        if (face > 0.0) {
          leaf *= 1.0 - face; ln = mix(ln, 0.75, face * 0.6);
          float dk, bare = face * (1.0 - vWay.w); vec3 rc = rockFace(vWPos, vGeo, wn, distance(vWPos, uEye), dk);
          diffuseColor.rgb = mix(diffuseColor.rgb, rc, bare * 0.9);
          diffuseColor.rgb *= 1.0 - face * dk;
        }
        diffuseColor.rgb *= 0.62 + ln * 0.55 + leaf * 0.18;
        // the litter, near enough to see it leaf by leaf: under the trees the ground is last year's leaves,
        // each lying its own way, leached pale or still dark with damp; when the leaves turn and come
        // down the floor is theirs: scarlet, gold and russet where they fell, browning as winter comes on
        // puddles: rain stands in the flat places, most of all in a road's ruts and a trail's worn tread, and
        // holds the sky till it soaks away; while it rains they are dimpled all over
        hPuddle = 0.0;
        if (uWet > 0.15 && wn.y > 0.975) {
          float pw = min(1.0, uWet * 1.7), pn = vn(vWPos.xz * 0.55) * 0.6 + vn(vWPos.xz * 1.7 + 5.0) * 0.4;
          hPuddle = smoothstep(0.64 - pw * 0.14 - TRAILK * 0.16, 0.7 - pw * 0.14 - TRAILK * 0.16, 1.0 - pn) * smoothstep(0.975, 0.992, wn.y) * smoothstep(0.25, 0.6, pw) * (1.0 - smoothstep(60.0, 110.0, distance(vWPos, uEye)));
          hPuddle *= 1.0 - min(1.0, snowLies(vWPos) * 2.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.35, hPuddle);
        }
        dE = distance(vWPos, uEye);
        // the tread of a game trail: a hand or two wide, packed bare and dished, its edges broken by the leaves
        // that drift into it; and either side of it the litter scuffed thin
        hTread = 0.0;
        if (vWay.y < 0.6) {
          float off = abs(vWay.x * 4.0 + (vn(vWPos.xz * 0.6) - 0.5) * 0.35), rag = (vn(vWPos.xz * 3.7) - 0.5) * 0.3, on = (1.0 - smoothstep(0.35, 0.6, vWay.y)) * (1.0 - face);
          hTread = (1.0 - smoothstep(0.24, 0.34 + dE * 0.006, off + rag)) * on * (1.0 - smoothstep(45.0, 95.0, dE));
          float scuff = (1.0 - smoothstep(0.4, 1.3, off + rag)) * on;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.33, 0.235, 0.145) * (0.8 + 0.35 * vn(vWPos.xz * 5.1)), hTread * 0.88);
          diffuseColor.rgb *= 1.0 + 0.14 * scuff * (1.0 - hTread);
        }
        // slick ground: where a slope too steep to run on in the wet is slick (world/slick.js: the same patches that
        // take your feet), it is dark with water and shines
        hSlick = 0.0;
        if (max(uWet, max(uGlaze, uCrust)) > 0.08 && dE < 90.0) {
          float slope = sqrt(max(0.0, 1.0 - wn.y * wn.y)) / max(wn.y, 0.2), lies = min(1.0, snowLies(vWPos) * 2.0);
          float s = max(max(uWet * 1.4 * max(uAutumn * 0.8, uBare) * vWay.z, uWet * 0.5) * (1.0 - lies), max(uGlaze * 2.2, uCrust * 0.5 * lies));
          s *= slickHow(vWPos.xz) * mix(1.0, 0.2, 1.0 - smoothstep(0.7, 1.1, vWay.y * 4.0));
          hSlick = smoothstep(0.2, 0.75, s) * smoothstep(0.24, 0.38, slope) * (1.0 - face) * (1.0 - smoothstep(55.0, 90.0, dE));
          diffuseColor.rgb *= 1.0 - 0.38 * hSlick * (1.0 - lies);
        }
        float nearK = (1.0 - smoothstep(16.0, 42.0, dE)) * (1.0 - face) * (1.0 - TRAILK * 0.5) * (1.0 - hTread);
        if (nearK > 0.0) {
          float fresh = clamp(uAutumn * 1.5 - 0.35, 0.0, 1.0) * (1.0 - uBare * 0.75), lie = vSun.y * (0.3 + 0.6 * max(fresh, uBare));
          for (int L = 0; L < 3; L++) { // (lying over one another)
            vec2 q = vWPos.xz * (L == 0 ? 7.3 : L == 1 ? 9.7 : 12.7) + float(L) * 13.7, ci = floor(q);
            float r = h21(ci), r2 = h21(ci + 17.0), r3 = h21(ci + 5.0), a = r * 6.283;
            vec2 d = fract(q) - 0.5 - (vec2(r2, r3) - 0.5) * 0.4; d = vec2(d.x * cos(a) - d.y * sin(a), d.x * sin(a) + d.y * cos(a));
            float lf = 1.0 - smoothstep(0.0, 0.05, abs(d.y + d.x * d.x * (r2 - 0.5)) - 0.15 * (1.0 - d.x * d.x * 6.5) * (0.75 + 0.5 * vn(q * 5.3))); // (pointed at both ends, a little curled, ragged along its sides: 5 to 11 cm)
            vec3 old = vec3(1.0, 0.86, 0.7) * (0.6 + r * 0.8);
            vec3 fl = r < 0.28 ? vec3(1.9, 0.6, 0.36) : r < 0.62 ? vec3(1.6, 1.25, 0.45) : r < 0.85 ? vec3(1.35, 0.85, 0.45) : vec3(1.05, 0.8, 0.5);
            diffuseColor.rgb *= mix(vec3(1.0), mix(old, fl, fresh * step(0.3, r2) * (0.45 + 0.55 * r3)), lf * step(1.0 - lie, r3 * 0.999) * nearK);
          }
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (hSlick > 0.0) { // (the sky in the wet of it: broken over the leaves, more the lower you look along it)
          float gz = 1.0 - max(0.0, dot(normalize(vWN), normalize(uEye - vWPos))), far = smoothstep(4.0, 13.0, dE);
          float gl = mix(smoothstep(0.66, 0.84, vn(vWPos.xz * vec2(21.0, 29.0)) * 0.8 + vn(vWPos.xz * 5.3 + 3.0) * 0.2), 0.12, far); // (a glint on the edge of a leaf here and there; past a few metres they run together)
          totalEmissiveRadiance += uSkyCol * vec3(0.82, 0.98, 1.2) * hSlick * (0.03 + 0.3 * gz * gz * (0.6 + 0.8 * vn(vWPos.xz * 1.9 + 3.0)) + 0.34 * gl);
        }
        if (hPuddle > 0.0) {
          vec2 rp = vWPos.xz * 9.0; float ring = sin(length(fract(rp) - 0.5) * 30.0 - uTime * 9.0 - h21(floor(rp)) * 6.283);
          totalEmissiveRadiance += uSkyCol * hPuddle * (0.55 + 0.25 * ring * smoothstep(0.4, 0.6, uWet) * step(0.6, h21(floor(rp) + floor(uTime * 1.3))));
        }`)
      // the ground's own roughness, for the low sun to rake across
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        { float bk = 1.0 - smoothstep(30.0, 90.0, distance(vWPos, uEye)); // (none past 90 m: nothing to work out there)
          if (bk > 0.0) { vec2 bp = vWPos.xz * 1.9; float b0 = vn(bp) + vn(bp * 3.1 + 4.0) * 0.4;
          vec3 bg = vec3(vn(bp + vec2(0.25, 0.0)) + vn(bp * 3.1 + vec2(4.775, 4.0)) * 0.4 - b0, 0.0, vn(bp + vec2(0.0, 0.25)) + vn(bp * 3.1 + vec2(4.0, 4.775)) * 0.4 - b0);
          normal = normalize(normal - (viewMatrix * vec4(bg, 0.0)).xyz * 0.9 * bk); } }`);
    sunPatch(sh, { ground: true });
  };
  m.customProgramCacheKey = () => 'terrain15';
  return m;
}

// Ice. It skins over in patches that join as it thickens and is whole at 1.5 cm, where it is ground to stand on
// (main.js iceTop). Thin, it is black and clear, the dark water showing through; thicker, it goes grey and
// milky. Long cracks run across it, white at the surface and down into it, with bubbles caught between; the wind
// leaves the snow on it in drifts, never the even white of the bank. All of it stands on the ground (vWPos), so
// nothing slides along when the water under it does.
const ICE_GLSL = /* glsl */`
float iceSnow = 0.0, iceRim = 0.0;
// how much of the surface here is ice (cm: how thick it is on this water; dep: the water's depth, where it runs)
float iceCover(vec2 p, float cm, float dep) {
  if (uIce <= 0.0) return 0.0;
  float n = vn(p * 0.35) * 0.6 + vn(p * 1.7 + 3.0) * 0.4;
  float e = cm / 1.5 * 1.12 - 0.06, c = smoothstep(n - 0.06, n + 0.06, e);
  // (wherever it stops, a pale rim of frost: you can see where not to step)
  iceRim = 0.45 * (1.0 - smoothstep(0.0, 0.05, e - n)) * step(cm, 1.5);
  // running water: a shelf over the shallows at the edge, ankle deep, where there is nothing to fall into
  float q = dep / max(0.001, 0.3 * clamp(uIce * 1.5, 0.0, 1.0) * (0.35 + 0.9 * n)), shelf = 1.0 - smoothstep(0.85, 1.0, q);
  if (shelf > c) { c = shelf; iceRim = smoothstep(0.45, 0.8, q); }
  // the hole: black water, its rim broken into corners, skinning over from the rim
  if (uIceHole.w > 0.0) {
    vec2 d = p - uIceHole.xy; float r = uIceHole.z * uIceHole.w, l = length(d);
    if (l < r * 1.3) { float a = atan(d.y, d.x); l /= 0.94 + 0.09 * abs(fract(a * 0.955 + 0.3) * 2.0 - 1.0) + 0.05 * abs(fract(a * 2.07) * 2.0 - 1.0); c *= smoothstep(r - 0.04, r + 0.04, l); iceRim = max(iceRim, 1.0 - smoothstep(r + 0.06, r + 0.2, l)); }
  }
  return c;
}
// lines L metres apart across dir, wandering and broken: w wide (m), no thinner than a pixel (px) but fainter
float iceCrack(vec2 p, vec2 dir, float L, float w, float px) {
  float u = dot(p, dir) + (vn(p * 0.8 / L) - 0.5) * L * 1.1 + (vn(p * 5.0 / L + 7.0) - 0.5) * L * 0.16;
  float d = abs(fract(u / L) - 0.5) * L, ww = max(w, px);
  return (1.0 - smoothstep(ww * 0.4, ww, d)) * min(1.0, w / ww + 0.12) * smoothstep(0.34, 0.5, vn(p * 1.1 / L + dir * 9.0));
}
float iceCracks(vec2 p, float w, float px) {
  return max(iceCrack(p, vec2(0.94, 0.34), 7.0, w, px), max(iceCrack(p, vec2(-0.42, 0.91), 9.5, w, px), iceCrack(p, vec2(0.64, -0.77), 4.3, w * 0.6, px)));
}
vec3 iceLook(vec3 wp, float cm, float lie, float px, out float sky) { // (px: a pixel's width on it, m)
  vec2 p = wp.xz; vec3 v = normalize(wp - uEye); float far = distance(wp, uEye);
  float milk = smoothstep(1.0, 20.0, cm), blot = vn(p * 0.16) * 0.6 + vn(p * 0.7 + 4.0) * 0.4;
  // the body: black ice, clouded in patches and all through as it thickens
  float cloud = clamp(milk * 0.75 + (blot - 0.45) * 0.9, 0.0, 1.0);
  vec3 c = mix(vec3(0.04, 0.06, 0.07), vec3(0.36, 0.45, 0.5), cloud) * (0.9 + 0.2 * vn(p * 6.0));
  // what is in it lies under the surface, and shifts against it as you move
  vec2 dn = v.xz / max(-v.y, 0.25);
  float near = 1.0 - smoothstep(12.0, 26.0, far);
  float old = smoothstep(1.5, 5.0, cm); // (it cracks as it takes up the strain of the cold)
  float deep = iceCracks(p + dn * min(0.25, cm * 0.012), 0.08, px);
  c = mix(c, vec3(0.42, 0.5, 0.54), deep * 0.4 * old);
  if (near > 0.0) {
    vec2 bp = (p + dn * 0.05) * 8.0, id = floor(bp), f = fract(bp) - 0.5; float h = h21(id);
    float bub = 1.0 - smoothstep(0.04 + 0.2 * pow(fract(h * 57.0), 3.0), 0.12 + 0.24 * pow(fract(h * 57.0), 3.0), length(f + (vec2(fract(h * 13.0), fract(h * 31.0)) - 0.5) * 0.4));
    c = mix(c, vec3(0.42, 0.5, 0.53), bub * step(0.55, h) * smoothstep(0.56, 0.74, vn(p * 0.8 + 11.0)) * near * 0.6);
  }
  float line = iceCracks(p, 0.018, px);
  c = mix(c, vec3(0.82, 0.86, 0.87), line * old * 0.9);
  // the snow the wind has left: drifts drawn out along one way, the ice swept clean between them
  vec2 q = vec2(dot(p, vec2(0.86, 0.5)), dot(p, vec2(-0.5, 0.86)));
  float dr = vn(q * vec2(0.07, 0.24)) * 0.62 + vn(q * vec2(0.3, 0.95) + 5.0) * 0.26 + vn(q * vec2(1.4, 3.6)) * 0.12;
  float edge = 0.78 - 0.26 * lie;
  iceSnow = lie * smoothstep(0.0, 0.3, lie) * smoothstep(edge - 0.035, edge + 0.045, dr);
  c = mix(c, vec3(0.9, 0.9, 0.88), iceSnow);
  c = mix(c, vec3(0.86, 0.89, 0.9), iceRim * 0.85);
  float fres = pow(1.0 - clamp(-v.y, 0.0, 1.0), 4.0);
  sky = (0.07 + 0.38 * fres) * (1.0 - 0.45 * cloud) * (1.0 - iceSnow);
  return c * (1.0 - sky * 0.6);
}
`;

export function makeWaterMaterial() {
  const m = new THREE.MeshPhongMaterial({ color: 0x1c1712, specular: 0x6a5a48, shininess: 70, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = G.uTime; sh.uniforms.tNoise = G.tNoise; sh.uniforms.uStrike = G.uStrike;
    sh.uniforms.uFlood = G.uFlood;
    sh.uniforms.uFlash = G.uFlash; sh.uniforms.uFlashB = G.uFlashB;
    sh.uniforms.uIce = G.uIce; sh.uniforms.uIceHole = G.uIceHole;
    sh.uniforms.uSnow = G.uSnow; sh.uniforms.tSnow = G.tSnow;
    sh.uniforms.uDrought = G.uDrought;
    sh.uniforms.tLoc = G.tLoc;
    sh.uniforms.uSkyCol = G.uSkyCol; sh.uniforms.uFarR = G.uFarR;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aFlow;\nattribute vec2 aFlow2;\nattribute vec2 aBank;\nattribute vec3 aRise;\nattribute vec2 aAcross;\nattribute float aStain;\nattribute vec2 aBurn; uniform float uFlashB; varying vec3 vBurn;\nattribute vec2 aSrc; uniform highp sampler2D tLoc;\nattribute float aMouth;\nvarying float vMouth;\nvarying vec3 vWPos;\nvarying float vStain;\nvarying vec3 vFlow;\nvarying vec2 vFlow2;\nvarying float vDepth;\nvarying vec2 vAcross;\nvarying float vIceCm;\nuniform float uTime; uniform float uFlood; uniform float uFlash; uniform float uIce; uniform float uDrought; uniform vec4 uSurge; uniform float uSurgeL;')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vFlow = aFlow; vFlow2 = aFlow2;
        vec4 own = vec4(0.0); // (this stream's own, over the range's: worldgen riseAt)
        if (aSrc.x > -0.5) { int w = textureSize(tLoc, 0).x; if (w > 1) { int r = int(aSrc.x + 0.5), k = int(texelFetch(tLoc, ivec2(r % w, r / w), 0).x + 0.5) + int(aSrc.y + 0.5); own = texelFetch(tLoc, ivec2(k % w, k / w), 0); } }
        float ownF = clamp(uFlash + own.x, 0.0, max(1.4, uFlash)), ownS = clamp(uFlood + own.z, 0.0, max(1.2, uFlood)), ownB = clamp(max(uFlash, uFlashB) + own.y, ownF, max(1.4, ownF));
        vBurn = vec3(ownF + aBurn.x * (ownB - ownF), aBurn.y, ownS + own.w * 0.6);
        if (aSrc.x < -8000.0) vBurn.z = 1.0; // (loose: game/loose.js)
        float rise = vBurn.x * aRise.x + ownS * aRise.y - uDrought * aRise.z + own.w;
        // a rising flood runs faster and won't freeze (worldgen iceOf); still water (lakes) excepted
        if (aFlow2.x >= 0.1) vFlow2.x = aFlow2.x + max(rise, 0.0) * 1.4 + aBurn.x * vBurn.x * 1.1;
        float stillV = (1.0 - smoothstep(0.55, 0.9, vFlow2.x)) * (1.0 - smoothstep(0.7, 0.9, aFlow.z));
        if (aSrc.x < -8000.0) stillV = 0.0; // (loose water is on the move)
        vIceCm = uIce * 10.0 * stillV; // how thick the ice is here: the number waterAt gives (worldgen iceOf), so what holds you is what looks it
        float frozenV = smoothstep(0.3, 1.5, vIceCm);
        transformed.y += rise + sin(aFlow.x * 0.7 - uTime * 2.2 + aFlow.y * 5.0) * 0.04 * (0.5 + aFlow2.y) * (1.0 - frozenV);
        // standing waves in a rapid: they hold their place while the water runs through them
        transformed.y += aFlow2.y * 0.14 * sin(aFlow.x * 2.4 + sin(uTime * 1.3 + aFlow.x) * 0.3) * (0.6 + 0.4 * cos(aFlow.y * 19.0)) * (1.0 - frozenV);
        // where two sheets coincide (a creek's mouth over the river it joins, two loops of one stream) the bigger
        // stream stands a hair higher, so the same one always wins the depth test: no flicker between them
        transformed.y += 0.015 * clamp(aAcross.y / 20.0, 0.0, 1.0);
        vDepth = position.y + rise - aBank.y; // water over the bed here (the ground under this vertex)
        vAcross = aAcross; vStain = aStain; vMouth = aMouth;
        // the water can't get over the bank to here at this stage: keep the sheet under the ground
        if (position.y + rise < aBank.x) transformed.y = min(position.y + rise, aBank.y - 1.2);
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform mat4 projectionMatrix;\nvarying float vMouth;\nvarying vec3 vWPos;\nvarying vec3 vBurn;\nvarying float vStain;\nvarying vec3 vFlow;\nvarying vec2 vFlow2;\nvarying float vDepth;\nvarying vec2 vAcross;\nvarying float vIceCm;\nuniform float uTime; uniform float uFlood; uniform float uFlash; uniform float uIce; uniform vec4 uIceHole; uniform float uSnow; uniform vec3 uSkyCol; uniform float uFarR;\n' + SNOW_GLSL + NOISE_GLSL + ICE_GLSL)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        // (past the chunks the far range draws the rivers itself; the sheet out there would only fight it for the depth)
        if (distance(vWPos.xz, uEye.xz) > uFarR + 50.0) discard;
        // a creek run out over the river it joins: its sheet gives way to the river's in ragged tongues, not along
        // the straight edge of a triangle, and quietens as it comes there
        float merge = vMouth + (vn(vWPos.xz * 0.7) - 0.5) * 1.8 + (vn(vWPos.xz * 2.9 + 5.0) - 0.5) * 0.7;
        if (merge > 1.0) discard;
        float mouth = smoothstep(-3.0, 0.8, merge);
        float flood = clamp(vBurn.z + vBurn.x * 0.6, 0.0, 1.5);
        float sp = vFlow2.x * (1.0 + flood * 1.6);
        // The patterns ride the current, each at the speed of the water under it. Scrolled by time x speed
        // outright, two neighbouring threads of current drift apart without limit and every pattern is
        // drawn out into bands along the lines of equal speed; so each is carried a few metres, then let go
        // and taken up again upstream, two copies half a turn apart, cross-faded (a flow map's two phases).
        float fph = fract(uTime / 6.0), fw = abs(1.0 - 2.0 * fph);
        vec2 fo = sp * 6.0 * (vec2(fph, fract(fph + 0.5)) - 0.5);
        #define FLOWN(p, k) ((mix(vn((p) - vec2(fo.x * (k), 0.0)), vn((p) - vec2(fo.y * (k), 0.0) + 3.7), fw) - 0.5) * 1.2 + 0.5)
        bool running = vFlow2.x >= 0.1;
        // depth tells in the tone: over the shallows you see the gravel and sand of the bed, warm and
        // light; the deep runs and pools go dark
        // (but even a creek a hand deep reads as water, a shade darker than the gravel bars it runs
        // between: only the last few centimetres at the edge go the colour of the bed)
        // the rocks in it (world/rockwakes.js): r how broken the water is, gb how it tilts, a how near one is in still water
        vec4 wk = vec4(0.0, 0.5, 0.5, 0.0); { vec2 wu = (vWPos.xz - uWake.xy) * uWake.z; if (uWake.w > 0.5 && all(greaterThan(wu, vec2(0.0))) && all(lessThan(wu, vec2(1.0)))) wk = texture2D(tWake, wu); }
        float dep = max(vDepth, 0.0) * (1.0 - 0.9 * smoothstep(0.7, 1.0, wk.a)), shallow = 1.0 - smoothstep(0.04, 0.9, dep), edge = 1.0 - smoothstep(0.02, 0.14, dep);
        float am0 = vFlow.x / 0.3, xm0 = vAcross.x; // metres along and across
        diffuseColor.rgb = mix(vec3(0.055, 0.052, 0.048), vec3(0.36, 0.3, 0.21) * (0.85 + 0.3 * vn(vec2(am0 * 0.5, xm0 * 0.9))), shallow * 0.5 + edge * 0.35);
        // mine water: iron-orange over a bed coated with it, murkier where it's deeper
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.23, 0.07) * (0.8 + 0.35 * vn(vec2(am0 * 0.3, xm0 * 0.6))), clamp(vStain, 0.0, 1.0) * (0.45 + shallow * 0.4));
        // the current: lines drawn out along the flow, moving at its pace; faint over the shallows
        float st = FLOWN(vec2(am0 * 0.07, xm0 * 0.55), 0.75);
        float st2 = FLOWN(vec2(am0 * 0.24, xm0 * 1.4 + 3.0), 1.0);
        float streak = smoothstep(0.6, 0.78, st) * 0.65 + smoothstep(0.68, 0.84, st2) * 0.35;
        streak *= 1.0 - mouth * 0.8;
        if (running) diffuseColor.rgb += vec3(0.3, 0.26, 0.2) * streak * (0.25 + 0.6 * (1.0 - shallow)) * (0.6 + flood) * clamp(sp * 0.6, 0.3, 1.2);
        // still water too reads as water, not as the damp ground of a dry channel: the wind's catspaws, light
        // lines across it that drift and break (fewer where a current already draws its own)
        float cat = smoothstep(0.66, 0.8, vn(vec2(am0 * 1.1 + xm0 * 0.5 + uTime * 0.12, xm0 * 5.5 - am0 * 0.4))) * smoothstep(0.35, 0.6, vn(vec2(am0 * 0.06 - uTime * 0.05, xm0 * 0.08 + 4.0)));
        diffuseColor.rgb += vec3(0.26, 0.23, 0.18) * cat * (1.0 - edge) * (running ? 0.22 : 0.4);
        // white water: chevrons breaking over the rocks of a rapid, flecks over a riffle, a broken line of
        // foam along the shore
        float rap = smoothstep(0.08, 0.32, vFlow2.y) * smoothstep(0.3, 0.6, vFlow2.x); // (a shoal at 5% is white water, where the water is moving: a step in a slack pool's bed is not)
        // in metres: along the stream, and across it from the centre line
        float am = vFlow.x / 0.3, xm = vAcross.x, inCh = 1.0 - smoothstep(0.7, 1.05, abs(xm) / max(vAcross.y, 0.3));
        // a rapid: crests of standing waves every few metres, chevrons pointing downstream, streaks
        // drawn out along the current between them, dark troughs; thinner toward the banks
        float crest = smoothstep(0.45, 0.95, sin(am * 1.6 + abs(xm) * 0.5 + vn(vec2(am * 0.22, xm * 0.35)) * 4.5 + vn(vec2(am * 0.9, xm * 1.3)) * 1.2)) * smoothstep(0.28, 0.62, vn(vec2(am * 0.33 + 7.0, xm * 0.5)));
        float strk = smoothstep(0.58, 0.8, FLOWN(vec2(am * 0.12, xm * 2.4), 0.6)) * smoothstep(0.3, 0.75, FLOWN(vec2(am * 1.5, xm * 5.0), 1.4)); // (lines of broken foam, not ribbons)
        float white = rap * clamp(crest * (0.55 + 0.45 * vn(vec2(am * 0.9 - uTime * 1.5, xm * 0.8))) + strk * 0.45, 0.0, 1.0) * (0.35 + 0.65 * inCh);
        if (running) white += shallow * smoothstep(0.72, 0.9, FLOWN(vec2(am0 * 0.95, xm0 * 1.3), 1.6)) * 0.7 * smoothstep(0.55, 1.0, vFlow2.x);
        white += (1.0 - smoothstep(0.0, 0.035, dep)) * smoothstep(0.45, 0.7, vn(vec2(am0 * 1.3 - uTime * 0.2, xm0 * 4.0))) * 0.4; // (only at the very lip: a shelving bank is not a metre of foam)
        // behind a rock and against it: the river's own foam, drawn out along the current and carried on it
        if (wk.r > 0.01) { float fm = FLOWN(vec2(am0 * 1.5, xm0 * 5.0), 1.5) * 0.5 + FLOWN(vec2(am0 * 4.2 + 9.0, xm0 * 10.0), 4.2) * 0.5; white += smoothstep(0.86 - wk.r * 0.62, 1.08 - wk.r * 0.62, fm) * smoothstep(0.0, 0.25, wk.r) * 0.85; }
        // and round one in still water, a broken line where it laps
        if (wk.a > 0.01) white += smoothstep(0.5, 0.62, wk.a) * (1.0 - smoothstep(0.74, 0.86, wk.a)) * smoothstep(0.42, 0.62, vn(vWPos.xz * 4.5 + vec2(uTime * 0.25, -uTime * 0.2))) * 0.6;
        white *= 1.0 - mouth * 0.85;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.84, 0.79), clamp(white, 0.0, 1.0));
        // and the sky on it, at a low angle
        #ifndef FLAT_SHADED
        float fres = pow(1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal))), 4.0);
        // water shows the sky: some of it even looking straight down, most of it at a low angle (where the
        // water is shallow the bed shows through more); it's what tells water from wet ground at a glance
        float refl = (0.22 + 0.6 * fres) * (1.0 - shallow * 0.45) * (1.0 - clamp(white, 0.0, 1.0));
        wRefl = refl; // (open water tells post.js how much of a mirror it is here)
        // (the reflection is light the water sends back, not lit again by the sun: it goes in as emitted light)
        diffuseColor.rgb *= 1.0 - refl;
        // what a low look at water sends back is the far bank: under trees, the dark of the woods standing
        // on their heads in it, its edge broken by the ripples; the open sky from the middle of a wide river
        float graze = 1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal)));
        float bank = smoothstep(0.84, 0.965, graze + (FLOWN(vec2(am0 * 0.6, xm0 * 2.3), 0.3) - 0.5) * 0.07) * clamp(vSun.y * 1.4, 0.0, 1.0);
        vec3 woods = vec3(0.16, 0.2, 0.1) * dot(uSkyCol, vec3(0.4));
        totalEmissiveRadiance += mix(uSkyCol, woods, bank * 0.85) * refl * 0.9 * (0.85 + 0.3 * streak);
        #endif
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.28, 0.18), clamp(flood * 0.55, 0.0, 0.6));
        // off burned ground it runs black with ash, blacker the harder it runs
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.055, 0.05) * (0.8 + 0.5 * vn(vec2(am0 * 0.2 - uTime * 0.4, xm0 * 0.7))), clamp(vBurn.y * (0.1 + vBurn.x * 1.4), 0.0, 0.85));
        // ice on still and slow water (ICE_GLSL); fast water stays open, but for a shelf along its edges
        float icePx = length(fwidth(vWPos.xz)) * 0.6; // (out here: a derivative inside a branch is anybody's guess)
        wIce = iceCover(vWPos.xz, vIceCm, running ? dep : 1.0);
        if (wIce > 0.004) {
          float thick = max(vIceCm, 1.0), sky; vec3 ice = iceLook(vWPos, thick, snowLies(vWPos), icePx, sky);
          diffuseColor.rgb = mix(diffuseColor.rgb, ice, wIce);
          // (the light water sends back stops at the ice, which sends back its own: less, and none where snow lies on it)
          totalEmissiveRadiance = mix(totalEmissiveRadiance, uSkyCol * sky, wIce);
          wRefl = mix(wRefl, sky * 0.55, wIce); // (never over 0.26: under that post.js takes it for a mirror that doesn't shiver)
        }`);
    // the surface is never flat: small ripples carried on the current break the sun on it into glitter
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      { float wsp = 0.3; vec2 wp = vWPos.xz * vec2(2.7, 2.4) + vWPos.zx * vec2(0.6, -0.8) - uTime * wsp * vec2(2.1, 1.1); // (over the ground, not along the stream: where two sheets meet the ripples run on from one to the other)
        float w0 = vn(wp) + vn(wp * 2.7 + 3.0) * 0.5;
        vec3 wg = vec3(vn(wp + vec2(0.3, 0.0)) + vn(wp * 2.7 + vec2(3.81, 3.0)) * 0.5 - w0, 0.0, vn(wp + vec2(0.0, 0.3)) + vn(wp * 2.7 + vec2(3.0, 3.81)) * 0.5 - w0);
        // (and a finer chop on top, a hand's width across: it is what breaks the sun's road into glitter)
        { vec2 fp = wp * vec2(1.3, 2.4) + vec2(-uTime * 0.9, uTime * 0.5); float f0 = vn(fp);
          wg += vec3(vn(fp + vec2(0.35, 0.0)) - f0, 0.0, vn(fp + vec2(0.0, 0.35)) - f0) * 2.2; }
        // cat's paws: on slack water a gust shows as a dark roughened patch running downwind (the same
        // gusts the trees bend to), and between them the pool lies smooth
        vec2 gp = vWPos.xz * 0.03 - uWindOff * 0.3;
        float paw = smoothstep(0.35, 0.85, vn(gp) * 0.7 + vn(gp * 2.3 + 7.0) * 0.3) * min(1.0, length(uWind) * 0.8) * (1.0 - smoothstep(0.3, 0.8, vFlow2.x));
        vec2 pp = vWPos.xz * 5.0 - uWindOff * 4.0; float p0 = vn(pp);
        wg += vec3(vn(pp + vec2(0.4, 0.0)) - p0, 0.0, vn(pp + vec2(0.0, 0.4)) - p0) * paw * 2.2;
        { vec2 wt = wk.gb * 2.0 - 1.004; if (wk.a > 0.01) wt *= sin(wk.a * 17.0 + uTime * 2.6) * 1.6; wg -= vec3(wt.x, 0.0, wt.y) * 1.8; } // (heaped and hollowed by the rocks in it; or small rings going out from one)
        normal = normalize(normal + (viewMatrix * vec4(wg, 0.0)).xyz * (0.55 - 0.2 * (1.0 - paw) * (1.0 - smoothstep(0.3, 0.8, vFlow2.x))) * (1.0 - wIce)); }`);
    // (snow on the ice doesn't shine)
    sh.fragmentShader = sh.fragmentShader.replace('#include <specularmap_fragment>', '#include <specularmap_fragment>\n  specularStrength *= 1.0 - wIce * iceSnow;');
    sh.uniforms.uWind = G.uWind; sh.uniforms.uWindOff = G.uWindOff; sh.uniforms.tWake = G.tWake; sh.uniforms.uWake = G.uWake;
    sh.fragmentShader = 'uniform vec2 uWind, uWindOff; uniform sampler2D tWake; uniform vec4 uWake;\n' + sh.fragmentShader;
    // the mirror: the picture's alpha, which nothing else uses, carries how much of one this water is (post.js
    // sceneColor finds what stands in it); everything else that is drawn solid writes 1
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nfloat wRefl = 0.0, wIce = 0.0;').replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  gl_FragColor.a = 0.25 + 0.5 * clamp(wRefl, 0.0, 1.0);\n  // the shoreline: a level sheet cuts the facets of the ground in straight lines, so near the shore each pixel of it\n  // is tested against the ground as if the water stood a few centimetres lower here than there. The edge wanders in\n  // and out with that, and laps a little. (Not on a creek hardly deeper than the difference.)\n  gl_FragDepth = gl_FragCoord.z;\n  if (vViewPosition.z < 90.0) {\n    float still = step(100.0, vAcross.y), near = mix(1.0 - 0.4 * smoothstep(0.5, 1.5, vDepth), 0.6, still) * (1.0 - smoothstep(50.0, 88.0, vViewPosition.z));\n    // (a steep bank moves the line less for the same drop, so it is dropped further there: the bed slope, off the depth)\n    vec2 wx = dFdx(vWPos.xz), wy = dFdy(vWPos.xz); float ddx = dFdx(vDepth), ddy = dFdy(vDepth), wd = wx.x * wy.y - wx.y * wy.x;\n    float bed = abs(wd) > 1e-9 ? length(vec2(ddx * wy.y - ddy * wx.y, ddy * wx.x - ddx * wy.x) / wd) : 0.0;\n    float steepBed = smoothstep(0.15, 0.7, bed) * (1.0 - still) * (1.0 - smoothstep(0.7, 1.6, vDepth));\n    // (and looked up where the ray meets the lowered water, not where it met the sheet: at a low angle those are far apart)\n    vec2 wq = vWPos.xz + (vWPos.xz - uEye.xz) * min(mix(0.12, 0.2, steepBed) / max(uEye.y - vWPos.y, 0.5), 0.4);\n    float wob = vn(wq * 0.8) * 0.6 + vn(wq * 2.6 + 11.0) * 0.28 + vn(wq * 8.0) * 0.12;\n    float low = near * mix(0.3, 1.0, smoothstep(1.0, 3.0, vAcross.y)) * (mix(0.24, 0.42, steepBed) * wob + 0.012 * sin(uTime * 1.1 + wob * 9.0));\n    float zv = vViewPosition.z * (1.0 + max(low, 0.0) / max(uEye.y - vWPos.y, 0.5)) * -1.0;\n    gl_FragDepth = clamp((projectionMatrix[2][2] * zv + projectionMatrix[3][2]) / -zv * 0.5 + 0.5, 0.0, 1.0);\n  }');
    sunPatch(sh);
  };
  m.customProgramCacheKey = () => 'water33';
  return m;
}

// The rock under the ground, and what stands in it (world/underground.js). The daylight that finds its way in is
// carried at the vertices (aIn.x): the sky's light and the sun's are taken down by it, so a passage goes dark with
// the metres and not at a doorway, seen from inside or out. The torch is its own light. aIn.y is what a thing is
// (0 limestone, 1 a mine's walls, 2 drip-stone, 3 wood, 4 iron, 5 loose limestone, 6 plain), z how high over the floor, w how damp.
export function makeUnderMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aIn; attribute vec3 aBed; varying vec3 vBed; varying vec4 vIn; varying vec3 vWPos, vWN; varying float vCover;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal); vIn = aIn; vBed = aBed; vCover = 1.0 - smoothstep(0.88, 1.0, aIn.x);');
    addSnowFrag(sh, false, true);
    sh.uniforms.uTorchP = G.uTorchP; sh.uniforms.uTime = G.uTime;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vIn; varying vec3 vWN, vBed; uniform vec4 uTorchP; uniform float uTime; float uShine;')
      .replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + ROCK_GLSL + `
        float knob(vec3 p){ return vn(p.xz * 1.3 + p.y * vec2(0.9, -1.1)) + vn(p.xz * 3.7 + p.y * vec2(-2.9, 3.3)) * 0.4 + vn(p.xy * 9.0 + p.z * 5.0) * 0.12; }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec3 wn = normalize(vWN), P = vWPos; float dE = distance(P, uEye), fine = 1.0 - smoothstep(8.0, 26.0, dE), dk = 0.0, K = floor(vIn.y + 0.5), gr = vn(P.xz * 2.3 + P.y * 1.7);
        float u = rAlong(P, wn), flr = smoothstep(0.45, 0.8, wn.y), roof = smoothstep(-0.4, -0.75, wn.y);
        uShine = 0.0;
        if (K < 0.5 || K > 4.5 && K < 5.5) {
          vec3 c = rockFace(P, vec4(vBed, 0.0), wn, dE, dk); dk *= 1.0 - max(flr, roof) * 0.8;
          // the roof and the upper walls, dissolved smooth into shallow scoops; soot-grey, or the bare pale stone
          float scoop = abs(vn(P.xz * 1.9 + P.y * 1.1) - 0.5) * 2.0; dk += (1.0 - smoothstep(0.05, 0.25, scoop)) * 0.22 * fine * (1.0 - flr) * (1.0 - dk);
          c = mix(c, vec3(0.5, 0.47, 0.42), roof * 0.5 * vCover);
          // calcite come down the walls in curtains, cream and rust
          float drape = smoothstep(0.56, 0.74, vn(vec2(u * 0.55 + vn(P.xz * 0.4) * 1.2, P.y * 0.13 + 3.0))) * (1.0 - flr) * (1.0 - step(4.5, K)) * vCover;
          c = mix(c, mix(vec3(0.86, 0.79, 0.64), vec3(0.74, 0.5, 0.3), smoothstep(0.4, 0.8, vn(vec2(u * 2.6, P.y * 0.2)))), drape * 0.85); dk = mix(dk, rLine(u * 2.3 + vn(vec2(P.y, u) * 0.7) * 1.3, 0.16) * 0.3 * fine, drape);
          // the floor: the clay the water left, over broken stone; and the same clay on the wall as high as floods have stood
          float mud = max(flr * smoothstep(0.75, 0.35, vn(P.xz * 0.9) * 0.6 + vn(P.xz * 3.1) * 0.4), (1.0 - smoothstep(0.25, 0.75, vIn.z + (gr - 0.5) * 0.5)) * vIn.w * 0.75) * step(K, 0.5);
          c = mix(c, vec3(0.42, 0.32, 0.22) * (0.8 + 0.4 * gr), mud * vCover); dk *= 1.0 - mud * 0.7;
          c *= mix(1.0, 0.72 + 0.35 * vn(P.xz * 0.6 + P.y), vCover);
          uShine = (drape * 0.8 + smoothstep(0.5, 0.8, vn(vec2(u * 0.8, P.y * 0.2) + 14.0)) * 0.45 + vIn.w * 0.3) * vCover;
          diffuseColor.rgb = K > 4.5 ? c * vColor.rgb : c;
          // (out in the weather: moss and lichen on what faces up)
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.32, 0.14) * (0.8 + 0.5 * gr), smoothstep(0.4, 0.75, wn.y + (gr - 0.5) * 0.5) * (1.0 - vCover) * 0.8);
        } else if (K < 1.5) {
          // the seam (it is where it is: the way was driven along it) and the river pebbles and sandstone that roof it, as they show in
          // the face at the portal; the floor trodden to black dirt; soot and damp over all of it
          vec3 c = rockFace(P, vec4(vBed, 0.0), wn, dE, dk); float coal = rCoal; dk *= 1.0 - flr;
          dk = max(dk, roof * rLine((P.x * 0.6 + P.z * 0.8) / 2.3 + vn(P.xz * 0.5) * 0.6, 0.03) * 0.4);
          c = mix(c, c * (0.62 + 0.25 * gr), vCover * (1.0 - coal));
          vec3 dirt = vec3(0.17, 0.15, 0.135) * (0.7 + 0.6 * gr); c = mix(c, dirt, flr * vCover);
          c = mix(c, vec3(0.5, 0.25, 0.09), vIn.w * (1.0 - smoothstep(0.05, 0.4, vIn.z)) * smoothstep(0.35, 0.6, gr) * 0.75); // (iron, along the wet)
          diffuseColor.rgb = c; uShine = coal * (1.0 - flr) * 0.7 * step(0.55, h21(floor(vec2(u * 4.0, P.y * 4.6)) + 5.0)) * vCover;
          if (vCover < 0.01) diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.2, 0.17, 0.145), vec3(0.4, 0.33, 0.24), smoothstep(0.8, 1.8, vIn.z)) * (0.8 + 0.4 * gr), smoothstep(0.45, 0.75, wn.y));
        } else if (K < 2.5) { // drip-stone: rings and runs of calcite, wet
          dk = (rLine(P.y * 5.0 + gr * 1.5, 0.14) * 0.14 + rLine(u * 9.0, 0.2) * 0.12) * fine; diffuseColor.rgb *= mix(vec3(1.0), vec3(1.0, 0.8, 0.6), smoothstep(0.45, 0.75, vn(P.xz * 1.1 + P.y * 0.5))); uShine = 0.9;
        } else if (K < 3.5) { dk = step(0.62, vn(vec2(u * 14.0, P.y * 1.1))) * 0.28 * fine; diffuseColor.rgb *= 0.8 + 0.4 * gr; }
        else if (K < 4.5) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.2, 0.1), smoothstep(0.35, 0.7, vn(P.xz * 6.0 + P.y * 5.0)) * 0.6); }
        diffuseColor.rgb *= 1.0 - dk;`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        if (floor(vIn.y + 0.5) < 1.5 && distance(vWPos, uEye) < 30.0) { float b0 = knob(vWPos); vec3 bg = vec3(knob(vWPos + vec3(0.15, 0.0, 0.0)), knob(vWPos + vec3(0.0, 0.15, 0.0)), knob(vWPos + vec3(0.0, 0.0, 0.15))) - b0;
          normal = normalize(normal - (viewMatrix * vec4(bg, 0.0)).xyz * 1.1); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uTorchP.w > 0.0 && uShine > 0.02) { // (wet stone in the torchlight)
          vec3 L = uTorchP.xyz - vWPos; float d2 = dot(L, L); vec3 H = normalize(normalize(L) + normalize(uEye - vWPos)), wN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
          totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * pow(max(0.0, dot(wN, H)), 48.0) * uShine * uTorchP.w * 1.5 / (1.0 + d2 * 0.12);
        }`);
    sunPatch(sh);
    byDay(sh);
  };
  m.customProgramCacheKey = () => 'under6';
  return m;
}
// the sun and the sky on a thing only as far as the day gets in to it (vIn.x)
function byDay(sh) {
  sh.fragmentShader = sh.fragmentShader.replace('directLight.color *= vSun.x;', 'directLight.color *= vSun.x * smoothstep(0.55, 1.0, vIn.x);')
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.indirectDiffuse *= vIn.x;
      { float lm = max(reflectedLight.directDiffuse.r, max(reflectedLight.directDiffuse.g, reflectedLight.directDiffuse.b)); reflectedLight.directDiffuse /= 1.0 + max(0.0, lm - 0.4) * 1.5; } // (a torch held up under a low roof: bright, not burnt out)`);
  if (!sh.fragmentShader.includes('smoothstep(0.55, 1.0, vIn.x)')) console.error('materials: the daylight patch for the caves did not apply');
}
// Water under the ground: clear, dark where it is deep, still but for the drips (a stream: lines drawn along it), a
// mirror for the walls over it (as makeWaterMaterial's, by the picture's alpha). A mine's runs orange. rise: how far
// it stands over its ordinary level just now.
export function makeUnderWater(U) {
  const m = new THREE.MeshPhongMaterial({ color: 0xffffff, specular: 0x8a7a60, shininess: 90 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = G.uTime; sh.uniforms.uRise = U.uRise; sh.uniforms.uRise0 = U.uRise0; sh.uniforms.uIron = { value: U.kind === 'mine' ? 1 : 0 }; sh.uniforms.uRun = { value: U.stream ? 1 : 0 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aIn; attribute vec2 aFlow; uniform float uRise, uRise0; varying vec3 vIn; varying vec2 vFl; varying vec3 vWPos; varying float vDeep;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += mix(uRise, uRise0, aIn.x); vIn = aIn; vFl = aFlow; vDeep = transformed.y - aIn.y;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = transformed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vIn, vWPos; varying vec2 vFl; varying float vDeep; uniform float uTime, uRise, uIron, uRun; float wRefl = 0.0;\n' + NOISE_GLSL)
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>
        // (a drip here and there, each its own place and time, and the ring it sends out)
        float drip(vec2 p){ float s = 0.0; for (int k = 0; k < 2; k++) { vec2 q = p / 2.6 + float(k) * 7.3, i = floor(q); float t = uTime * 0.23 + h21(i + float(k)) * 9.0, n = floor(t), a = fract(t) * 3.2; vec2 c = vec2(h21(i + n), h21(i + n + 31.0)) * 0.6 + 0.2; float r = length(fract(q) - c) * 2.6; s += sin((r - a) * 16.0) * (1.0 - smoothstep(0.0, 0.3, abs(r - a))) * (1.0 - a / 3.2) * step(0.35, h21(i + n + 3.0)); } return s; }
        float swell(vec2 p){ vec2 q = p - vFl * uTime * (0.35 + max(uRise, 0.0)) * uRun; return vn(q * 2.6) + vn(q * 6.1 + 3.0) * 0.5; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float d = max(vDeep, 0.0), up = max(uRise, 0.0), thick = clamp(up * 0.8 * uRun + up * 0.35, 0.0, 0.85);
        vec3 bed = mix(vec3(0.46, 0.39, 0.29), vec3(0.6, 0.27, 0.07), uIron) * (0.62 + 0.5 * vn(vWPos.xz * 3.1) + 0.2 * vn(vWPos.xz * 9.0));
        vec3 deep = mix(vec3(0.035, 0.075, 0.075), vec3(0.2, 0.08, 0.02), uIron);
        diffuseColor.rgb = mix(bed, deep, 1.0 - exp(-d * mix(1.5, 2.4, uIron)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.26, 0.17), thick); // (in flood it comes brown)
        if (uRun > 0.5) { vec2 a = vec2(dot(vWPos.xz, vFl), dot(vWPos.xz, vec2(-vFl.y, vFl.x))); float s = smoothstep(0.62, 0.8, vn(vec2(a.x * 0.9 - uTime * (1.0 + up * 2.5), a.y * 4.5))); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.78, 0.72), s * (0.35 + up * 0.4) * (1.0 - smoothstep(0.5 + up, 1.0 + up, d))); }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.58, 0.5), (1.0 - smoothstep(0.0, 0.05, d)) * 0.4);
        diffuseColor.rgb *= 0.35 + 0.65 * exp(-d * 0.6);`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        { vec2 p = vWPos.xz; float e = 0.06, s0 = swell(p), r0 = drip(p), a = 0.05 + uRun * (0.16 + max(uRise, 0.0) * 0.4), b = 0.16 * (1.0 - uRun * 0.8);
          vec3 wg = vec3((swell(p + vec2(e, 0.0)) - s0) * a + (drip(p + vec2(e, 0.0)) - r0) * b * 0.4, 0.0, (swell(p + vec2(0.0, e)) - s0) * a + (drip(p + vec2(0.0, e)) - r0) * b * 0.4) / e * 0.4;
          normal = normalize(normal - (viewMatrix * vec4(wg, 0.0)).xyz);
          wRefl = 0.3 + 0.6 * pow(1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal))), 3.0); }`)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  gl_FragColor.a = 0.25 + 0.5 * clamp(wRefl, 0.0, 1.0);');
    sunPatch(sh);
    byDay(sh);
  };
  m.customProgramCacheKey = () => 'underwater2';
  return m;
}

export const GLINT = /* glsl */`
  float gl = pow(max(0.0, sin(uTime * 2.2 + vIRand * 40.0)), 18.0);
  totalEmissiveRadiance += vec3(1.0, 0.85, 0.5) * gl * 0.9;
`;

// What casts a shadow is drawn once more from the sun, as depth only: the same packed instances, the same
// lean in the wind and the same leaf shapes (the atlas's alpha) as the plant that is drawn.
function depthMat(sway, map = null, bare = 0) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: map ? 0.5 : 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    for (const k of ['uPlayer', 'uBloom', 'uTime', 'uWind', 'uWindOff', 'uPopDist', 'uLod', 'uHideR', 'uEye', 'uBow']) sh.uniforms[k] = G[k];
    sh.uniforms.uPushK = { value: 0 }; sh.uniforms.uSwayK = { value: sway };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n#define POP_GONE (vBand.y < 0.5)\n' + (sway ? '#define SWAYS\n' : '') + HEAD)
      .replace('#include <begin_vertex>', BEGIN)
      .replace('#include <project_vertex>', PROJECT);
    sh.uniforms.uBare = G.uBare; sh.uniforms.uBareK = { value: bare };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vBand; varying float vIRand, vBurn;\nuniform float uBare, uBareK;\n')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (vBand.y < 0.5) discard; // (not yet inked in: no shadow yet)')
      .replace('#include <alphatest_fragment>', BARE_FRAG + BURN_FRAG + '\n#include <alphatest_fragment>');
  };
  m.customProgramCacheKey = () => 'depth6' + sway + (map ? 'm' : '') + bare;
  return m;
}
// The things to pick up, drawn into the ink's mask (post.js): the same instances, lean, leaf shapes and inking-in as the
// plant itself, so the line it is given runs round its leaves.
function maskMat(sway, map) {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, map, alphaTest: 0.5, side: THREE.DoubleSide, fog: false, toneMapped: false });
  m.allowOverride = false;
  m.onBeforeCompile = (sh) => {
    for (const k of ['uPlayer', 'uBloom', 'uTime', 'uWind', 'uWindOff', 'uPopDist', 'uLod', 'uHideR', 'uEye', 'uBow']) sh.uniforms[k] = G[k];
    for (const k in MASK_U) sh.uniforms[k] = MASK_U[k];
    snowRiseU(sh);
    sh.uniforms.uPushK = { value: 0 }; sh.uniforms.uSwayK = { value: sway };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n#define POP_GONE (vBand.y < 0.5)\n#define SWAYS\nvarying float vDist;\n' + HEAD)
      .replace('#include <begin_vertex>', BEGIN)
      .replace('#include <project_vertex>', PROJECT + '\nvDist = -mvPosition.z;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBand;\n' + MASK_PARS)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (vBand.y < 0.5) discard; // (not yet inked in: no line yet)')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' + MASK_OUT);
  };
  m.customProgramCacheKey = () => 'mask2' + sway;
  return m;
}
export const DEPTH = {};

export const MATS = {};
export function initMaterials(leafAtlas) {
  MATS.tree = patchInstanced(new THREE.MeshLambertMaterial({ vertexColors: true, map: leafAtlas, alphaTest: 0.5, side: THREE.DoubleSide }), 0.00095, null, 'tree', true, true);
  MATS.flora = patchInstanced(new THREE.MeshLambertMaterial({ vertexColors: true, map: leafAtlas, alphaTest: 0.5, side: THREE.DoubleSide }), 0.35, null, 'flora', true, true, 0.8);
  MATS.tall = patchInstanced(new THREE.MeshLambertMaterial({ vertexColors: true, map: leafAtlas, alphaTest: 0.5, side: THREE.DoubleSide }), 0.12, null, 'tall', true, true, 0.55);
  MATS.bush = patchInstanced(new THREE.MeshLambertMaterial({ vertexColors: true, map: leafAtlas, alphaTest: 0.5, side: THREE.DoubleSide }), 0.04, null, 'bush', true, true, 0.45);
  MATS.young = patchInstanced(new THREE.MeshLambertMaterial({ vertexColors: true, map: leafAtlas, alphaTest: 0.5, side: THREE.DoubleSide }), 0.04, null, 'young', true, true, 0.45); // (a bush with limbs to bend)
  MATS.vine = patchInstanced(new THREE.MeshLambertMaterial({ vertexColors: true, map: leafAtlas, alphaTest: 0.5, side: THREE.DoubleSide }), 0.02, null, 'vine', true, true); // (what climbs: world/overgrowth.js)
  MATS.static = patchInstanced(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 0, null, 'static');
  MATS.pickup = patchInstanced(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x000000, map: leafAtlas, alphaTest: 0.5, side: THREE.DoubleSide }), 0.02, GLINT, 'pickup');
  MATS.pickup.userData.mask = maskMat(0.02, leafAtlas);
  for (const m of [MATS.pickup, MATS.pickup.userData.mask]) m.defines = { ...m.defines, LIFT: '' };
  MATS.fauna = patchInstanced(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 0, null, 'fauna', false);
  MATS.terrain = makeTerrainMaterial();
  MATS.bedrock = makeBedrock();
  MATS.under = makeUnderMaterial();
  MATS.water = makeWaterMaterial();
  MATS.build = patchSnow(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 'build');
  MATS.drift = patchSnow(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'drift'); // (snow against a building, and on it: game/snowdrifts.js)
  MATS.buildDS = patchSnow(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), 'buildDS');
  DEPTH.tree = depthMat(0.00095, leafAtlas, 1); DEPTH.bush = depthMat(0.04, leafAtlas, 0.3); DEPTH.young = depthMat(0.04, leafAtlas, 0.3); DEPTH.tall = depthMat(0.12, leafAtlas, 0.75); DEPTH.static = depthMat(0); DEPTH.bedrock = depthMat(0);
  // (what has limbs to bend, and how quick they are against a great tree's)
  for (const [k, f] of [['tree', '1.0'], ['young', '1.6']]) for (const m of [MATS[k], DEPTH[k]]) m.defines = { ...m.defines, FLEX: f };
  for (const k of Object.keys(DEPTH)) MATS[k].userData.depth = k; // (the small ground plants cast none)
  return MATS;
}
