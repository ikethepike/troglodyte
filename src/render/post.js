import * as THREE from 'three';
import { VolSmoke } from './volsmoke.js';
const UP = new THREE.Vector3(0, 1, 0);
import { G } from './materials.js';

// The look: scratchboard / woodcut ink. Burnt-orange light, plum-umber shadow, cross-hatching laid on
// the surfaces themselves, boiling hand-drawn outlines (re-drawn ~8 times a second), dark ink edges.
//
// Passes, each frame:
//   scene   -> rt (colour + depth)
//   smoke   -> its own target (volsmoke.js)
//   mask    -> maskRT: what matters (animals, pickups, the hand and tool) drawn flat, depth-tested
//              against the scene, so those can be outlined harder and hatched less
//   lum     -> lumRT (64x36): the scene's brightness after mist and smoke
//   adapt   -> 1x1, ping-pong: log-average and highlight brightness, eased over time (the eye adjusting)
//   ink     -> screen

export const MASK_LAYER = 3;
// meshes drawn into the mask by a material of their own (mesh -> it), not the one flat one: what is cut out of leaf cards,
// or sways, or is not all there yet, must be outlined as it is drawn, not round its cards' empty corners (materials.js maskMat)
export const MASKED = new Map();
export const MASK_U = {};

const VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const COMMON = /* glsl */`
precision highp float;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tSmoke;
uniform float uNear, uFar;
uniform mat4 uInvProj, uCamWorld, uPV; uniform float uReflT;
uniform float uMist, uMistY, uCloud, uCloudBase;
uniform vec3 uMistCol;
const vec3 LW = vec3(0.299, 0.587, 0.114);

// (the lattice point is wrapped before hashing: fed ever-growing inputs - a clock, a world
// coordinate - the plain hash runs out of float precision and collapses into stripes and blocks)
float h21(vec2 p){ p = fract(mod(p, 289.0)*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1.0,0.0)),f.x), mix(h21(i+vec2(0.0,1.0)),h21(i+vec2(1.0,1.0)),f.x), f.y); }

float linZ(float z){ float ndc = z * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - ndc * (uFar - uNear)); }
float linD(vec2 uv){ return linZ(texture2D(tDepth, uv).x); }

// the scene as the eye gets it: colour, then valley mist, cloud on the ridges and wildfire smoke
vec3 sceneColor(vec2 uv, out float mist, out float smA, out float zr, out vec3 wp){
  vec4 c4 = texture2D(tColor, uv); vec3 col = c4.rgb;
  vec4 sm = texture2D(tSmoke, uv);
  zr = texture2D(tDepth, uv).x;
  vec4 vp = uInvProj * vec4(uv * 2.0 - 1.0, zr * 2.0 - 1.0, 1.0); vp /= vp.w;
  wp = (uCamWorld * vec4(vp.xyz, 1.0)).xyz;
  vec3 cp = uCamWorld[3].xyz;
  vec3 rdv = wp - cp; float dist = min(length(rdv), 1400.0); vec3 rd = rdv / max(1e-3, length(rdv));
  // Water is a mirror. Open water marks itself in the picture's alpha (materials.js: how much of a mirror
  // it is at this angle); here the eye's ray is turned over at the water and followed out across the picture
  // until something stands in its way: the far bank, the trees on it, the ridge behind, a cloud. Ripples
  // tilt the mirror a little, so what stands in the water shivers. Where the ray leaves the picture the
  // water keeps the plain sky it already had.
  float lvl = abs(dFdx(wp.y)) + abs(dFdy(wp.y)); // (and it must lie level: smoke or rain drawn thin over a hillside can leave the same mark)
  if (c4.a > 0.22 && c4.a < 0.78 && zr < 0.99999 && rd.y < -0.003 && lvl < 0.05 + dist * 0.02) {
    vec2 rp = wp.xz * 1.6; float mv = smoothstep(0.38, 0.48, c4.a); // (a dull mirror keeps still: ice is never more than that, materials.js)
    vec3 rr = normalize(vec3(rd.x, -rd.y, rd.z) + vec3(mix(vn(rp), vn(rp + uReflT * 0.4), mv) - 0.5, 0.0, mix(vn(rp * 1.3 + 9.0), vn(rp * 1.3 + 9.0 - uReflT * 0.33), mv) - 0.5) * 0.045);
    rr.y = abs(rr.y) + 0.002;
    float t = (0.4 + dist * 0.012) * (0.8 + 0.45 * h21(uv * 913.0 + fract(uReflT))), got = 0.0; vec3 rc = vec3(0.0); vec2 suv = uv;
    for (int i = 0; i < 24; i++) {
      vec4 q = uPV * vec4(wp + rr * t, 1.0);
      if (q.w <= 0.0) break;
      vec2 s = q.xy / q.w * 0.5 + 0.5;
      if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) break;
      suv = s;
      float sz = texture2D(tDepth, s).x, sd = linZ(sz);
      if (sz > 0.99999) { if (i > 20) { rc = texture2D(tColor, s).rgb; got = 1.0; } }
      else if (sd < q.w && q.w - sd < t * 0.7 + 4.0) {
        // (found between the last step and this one: close in on where, or the bank comes out in steps)
        float lo = t / 1.36, hi = t;
        for (int j = 0; j < 5; j++) { float m = (lo + hi) * 0.5; vec4 qm = uPV * vec4(wp + rr * m, 1.0); vec2 sm2 = qm.xy / qm.w * 0.5 + 0.5; float dm = linZ(texture2D(tDepth, sm2).x); if (dm < qm.w) { hi = m; s = sm2; } else lo = m; }
        suv = s; vec4 h = texture2D(tColor, s); if (h.a > 0.78) { rc = h.rgb; got = 1.0; } break;
      }
      t *= 1.36;
    }
    float ef = smoothstep(0.0, 0.07, suv.x) * smoothstep(1.0, 0.93, suv.x) * smoothstep(1.0, 0.9, suv.y);
    col = mix(col, rc * 0.85, got * ef * clamp((c4.a - 0.25) * 2.6, 0.0, 1.0) * 0.95);
  }
  // valley mist: exponential height fog integrated along the view ray
  float fb = 0.045, ry = abs(rd.y) < 1e-3 ? 1e-3 : rd.y;
  // (from the eye's height to the far end's; neither end denser than the pool's own top layers)
  float e0 = min((uMistY - cp.y) * fb, 1.0), e1 = min((uMistY - cp.y - dist * ry) * fb, 1.0);
  mist = uMist * 0.0011 * (abs(e0 - e1) < 1e-3 ? exp(e0) * dist : (exp(e0) - exp(e1)) / (ry * fb));
  mist = clamp(mist, 0.0, 0.85);
  col = mix(col, uMistCol, mist);
  // the cloud base: in moist weather it comes down onto the ridgetops - the high ground goes
  // into the cloud while the valleys stay clear (the Smokies' own smoke)
  if (uCloud > 0.001) {
    float a0 = smoothstep(uCloudBase - 18.0, uCloudBase + 18.0, cp.y), a1 = smoothstep(uCloudBase - 18.0, uCloudBase + 18.0, wp.y);
    float cd = dist; if (zr > 0.99999) { a1 = smoothstep(0.02, 0.5, rd.y); cd = min(dist, 320.0); } // (the sky is at no distance: thickening overhead, not from a line across it)
    float inC = 1.0 - exp(-cd * (a0 + a1) * 0.5 * uCloud * 0.018);
    col = mix(col, uMistCol * 1.15 + 0.04, clamp(inC, 0.0, 0.97));
    mist = max(mist, inC);
  }
  // wildfire smoke (volsmoke.js), laid over the scene before the ink, so it is hatched like the rest
  col = col * (1.0 - sm.a) + sm.rgb;
  mist *= 1.0 - sm.a;
  smA = sm.a;
  return col;
}
`;

// brightness of the scene in a 64x36 grid (four taps a cell)
const LUM_FRAG = COMMON + /* glsl */`
uniform vec2 uLumRes;
varying vec2 vUv;
void main(){
  vec2 t = 0.25 / uLumRes;
  float s = 0.0, m, a, z; vec3 w;
  s += dot(sceneColor(vUv + vec2(-t.x, -t.y), m, a, z, w), LW);
  s += dot(sceneColor(vUv + vec2( t.x, -t.y), m, a, z, w), LW);
  s += dot(sceneColor(vUv + vec2(-t.x,  t.y), m, a, z, w), LW);
  s += dot(sceneColor(vUv + vec2( t.x,  t.y), m, a, z, w), LW);
  gl_FragColor = vec4(s * 0.25, 0.0, 0.0, 1.0);
}
`;

// the grid boiled down to two numbers, eased toward over time: log-average brightness (what the eye
// settles to) and a highlight level (an 8th-power mean, so the bright sky or a lit clearing sets the
// white point; each cell capped at 24x the last average, so a torch flame doesn't). Two stages: 64x36
// -> 8x6 blocks -> 1x1 (one fragment reading the whole grid serially would be slow).
const BLOCK_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tLum, tPrev;
varying vec2 vUv;
void main(){
  vec2 b = floor(vUv * vec2(8.0, 6.0));
  float cap = exp(texture2D(tPrev, vec2(0.5)).r) * 24.0, sl = 0.0, s8 = 0.0;
  for (int y = 0; y < 6; y++) for (int x = 0; x < 8; x++) {
    float l = texture2D(tLum, (b * vec2(8.0, 6.0) + vec2(float(x), float(y)) + 0.5) / vec2(64.0, 36.0)).r;
    sl += log(max(l, 1e-4));
    float c = min(l, cap); c *= c; c *= c; s8 += c * c;
  }
  // (each block's power mean stored as a brightness - its 8th root - so it fits a half-float target: the
  // powers themselves would underflow it, and phones can't all draw to full float)
  gl_FragColor = vec4(sl / 48.0, pow(s8 / 48.0, 0.125), 0.0, 1.0);
}
`;
const ADAPT_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tBlock, tPrev;
uniform float uRate;
varying vec2 vUv;
void main(){
  float sl = 0.0, s8 = 0.0;
  for (int y = 0; y < 6; y++) for (int x = 0; x < 8; x++) { vec2 v = texture2D(tBlock, (vec2(float(x), float(y)) + 0.5) / vec2(8.0, 6.0)).rg; sl += v.x; float c = v.y; c *= c; c *= c; s8 += c * c; }
  vec2 prev = texture2D(tPrev, vec2(0.5)).rg;
  vec2 cur = vec2(sl / 48.0, log(max(pow(s8 / 48.0, 0.125), 1e-4)));
  // the eye closes down to light faster than it opens up to the dark
  float r = cur.x > prev.x ? min(1.0, uRate * 2.5) : uRate;
  gl_FragColor = vec4(mix(prev, cur, r), 0.0, 1.0);
}
`;

// the mask: what matters, flat, hidden where the scene stands in front of it
const MASK_VERT = /* glsl */`
#include <common>
#include <skinning_pars_vertex>
varying float vDist;
void main(){
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 mv = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    // (chunk instances pack spawn time, a random and a mode into the matrix's spare row)
    mat4 im = instanceMatrix; im[0][3] = 0.0; im[1][3] = 0.0; im[2][3] = 0.0;
    mv = im * mv;
  #endif
  mv = modelViewMatrix * mv;
  vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;
export const MASK_PARS = /* glsl */`uniform sampler2D tDepth; uniform vec2 uMaskRes; uniform float uNear, uFar;
varying float vDist;`;
export const MASK_OUT = /* glsl */`
  float z = texture2D(tDepth, gl_FragCoord.xy / uMaskRes).x;
  float ndc = z * 2.0 - 1.0, d = 2.0 * uNear * uFar / (uFar + uNear - ndc * (uFar - uNear));
  if (vDist > d * 1.03 + 0.08) discard;
  gl_FragColor = vec4(1.0 - smoothstep(28.0, 70.0, vDist), 0.0, 0.0, 1.0);`;
const MASK_FRAG = /* glsl */`
precision highp float;
${MASK_PARS}
void main(){
  ${MASK_OUT}
}
`;

// The scene's own order for what is opaque: three's (render order, then material, then near to far), but
// everything solid before anything cut out of a leaf card (alphaTest): the ground, the buildings and the rocks
// fill the depth first, so the leaves behind a hill or a wall are never shaded. (Cut-out fragments can't be
// skipped by the GPU ahead of time the way solid ones can; drawn after the solid things, most of the hidden
// ones fail the depth test before they are shaded.) The picture is the same: the depth test decides it.
const cut = (m) => (m.alphaTest > 0 ? 1 : 0);
export const sceneSort = (a, b) => (a.groupOrder - b.groupOrder) || (a.renderOrder - b.renderOrder) || (cut(a.material) - cut(b.material)) || (a.material.id - b.material.id) || (a.z - b.z) || (a.id - b.id);
const maskKind = (o) => (o.isSkinnedMesh ? 4 : 0) + (o.isInstancedMesh ? 2 : 0) + (o.instanceColor ? 1 : 0);
const maskSort = (a, b) => (maskKind(a.object) - maskKind(b.object)) || (a.z - b.z) || (a.id - b.id);

const FRAG = COMMON + /* glsl */`
uniform sampler2D tAdapt, tMask;
uniform vec2 uRes;
uniform float uScale, uDpr, uTime, uBoil;
uniform vec2 uCamOff;
uniform float uFlash, uDread, uDamage, uFade, uExposure, uCold, uWet, uLantern, uBoilAmp;
uniform float uInk, uColorMix, uIce;
uniform float uContrast, uHatch, uKey, uLref, uFogD, uSat; uniform vec4 uBlind; uniform vec2 uBlindP;
uniform float uZoom; // (how many times nearer the field glasses bring things: the pen draws by how far off a thing looks)
uniform float uMoonK; uniform vec4 uShaft; uniform vec3 uShaftCol; // the sun's place on the screen (xy), how strongly its shafts show (z), the picture's shape (w)
uniform vec3 uWB;
uniform sampler2D uWash; uniform vec3 uWashK; uniform float uFarR; uniform sampler2D tHgt; // country coming onto your map (game/navigation.js)
varying vec2 vUv;
// value noise looked up, not hashed: the lattice of the same hash h21 is drawn once into tNoise (InkPost: by
// this same code on this same GPU), so one filtered lookup at the smoothstepped fraction gives what vn gives
// from four hashes. The hatching alone asks for some dozens a pixel.
uniform sampler2D tNoise;
float vnt(vec2 p){
#ifdef VN_HASH
  return vn(p);
#else
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return texture2D(tNoise, (mod(i, 289.0) + f + 0.5) / 289.0).r;
#endif
}

// seven steps from black to paper, evenly spaced in value: shadows run cool (plum-umber), the light
// warm (burnt orange to cream) - the two blocks of a print, so form reads by hue as well as by value
vec3 ramp(float t){
  vec3 c0 = vec3(0.012, 0.008, 0.018);
  vec3 c1 = vec3(0.105, 0.045, 0.078);
  vec3 c2 = vec3(0.30, 0.115, 0.085);
  vec3 c3 = vec3(0.70, 0.295, 0.085);
  vec3 c4 = vec3(0.94, 0.56, 0.17);
  vec3 c5 = vec3(0.99, 0.80, 0.46);
  vec3 c6 = vec3(1.0, 0.96, 0.85);
  if (t < 0.12) return mix(c0, c1, t / 0.12);
  if (t < 0.30) return mix(c1, c2, (t - 0.12) / 0.18);
  if (t < 0.50) return mix(c2, c3, (t - 0.30) / 0.20);
  if (t < 0.68) return mix(c3, c4, (t - 0.50) / 0.18);
  if (t < 0.84) return mix(c4, c5, (t - 0.68) / 0.16);
  return mix(c5, c6, clamp((t - 0.84) / 0.16, 0.0, 1.0));
}

// screen-space hatching: only for the sky, which has no surface to lie on
float hatchS(vec2 p, float ang, float sp, float th, float seed){
  float c = cos(ang), s = sin(ang);
  vec2 r = vec2(c*p.x - s*p.y, s*p.x + c*p.y);
  float y = r.y / sp + (vnt(r * 0.018 + seed * 13.0) - 0.5) * 0.9;
  float id = floor(y);
  float f = abs(fract(y) - 0.5) * sp;
  float thick = th * (0.55 + 0.9 * vnt(vec2(r.x * 0.045, id * 3.1) + seed));
  float line = 1.0 - smoothstep(thick * 0.5, thick * 0.5 + 0.9, f);
  return line * smoothstep(0.26, 0.4, vnt(vec2(r.x / (sp * 6.0), id * 1.37 + seed * 5.0)));
}

// one set of parallel strokes on a plane: q is the point in the plane (metres), qx/qy how it changes
// across a pixel, S the stroke spacing (metres). Wobbling, varying in weight, broken here and there;
// where the strokes come closer than a few pixels they melt into the tone they make.
float strokes(vec2 q, vec2 qx, vec2 qy, float ang, float S, float th, float seed){
  vec2 dir = vec2(cos(ang), sin(ang)), al = vec2(-dir.y, dir.x);
  float y = dot(q, dir) / S, a = dot(q, al) / S;
  float fw = (abs(dot(qx, dir)) + abs(dot(qy, dir))) / S;
  y += (vnt(vec2(a * 0.11, y * 0.11) + seed * 7.0) - 0.5) * 0.55;
  float id = floor(y);
  float f = abs(fract(y) - 0.5);
  float hw = th * (0.6 + 0.8 * vnt(vec2(a * 0.3, id * 3.1 + seed)));
  float aa = max(fw, 1e-3);
  float line = 1.0 - smoothstep(hw - aa * 0.5, hw + aa * 0.5, f);
  float melt = smoothstep(0.3, 0.6, fw);
  float brk = smoothstep(0.26, 0.4, vnt(vec2(a * 0.17, id * 1.37 + seed * 5.0)));
  return mix(line * brk, hw * 1.6, melt);
}

// strokes laid on the surface itself, so they stay put on the ground and the trunks as you walk:
// projected from the axis planes the surface faces (by its normal), at a spacing in metres picked so
// that on screen they come out about px pixels apart (two octaves blended)
float hatchW(vec3 Q, vec3 Qx, vec3 Qy, vec3 N, float ang, float px, float th, float seed){
  vec3 w = abs(N); w *= w; w *= w; w /= dot(w, vec3(1.0));
  // (the smaller of the pixel's two footprints: on ground seen at a low angle the long one runs into the
  // distance, and spacing the strokes by it drew a few huge bands; by the short one they stay fine, and
  // where they crowd together going away they melt into their tone)
  float foot = min(length(Qx), length(Qy));
  float lvl = log2(max(foot * px, 1e-5)), l0 = floor(lvl), fr = lvl - l0;
  float S1 = exp2(l0), S2 = S1 * 2.0, h = 0.0;
  if (w.y > 0.06) h += w.y * mix(strokes(Q.xz, Qx.xz, Qy.xz, ang, S1, th, seed), strokes(Q.xz, Qx.xz, Qy.xz, ang, S2, th, seed), fr);
  if (w.x > 0.06) h += w.x * mix(strokes(Q.zy, Qx.zy, Qy.zy, ang, S1, th, seed + 0.31), strokes(Q.zy, Qx.zy, Qy.zy, ang, S2, th, seed + 0.31), fr);
  if (w.z > 0.06) h += w.z * mix(strokes(Q.xy, Qx.xy, Qy.xy, ang, S1, th, seed + 0.63), strokes(Q.xy, Qx.xy, Qy.xy, ang, S2, th, seed + 0.63), fr);
  return h;
}

// the wash at a point of the country: x the front passing over it, y what it leaves drawn. Smoothed over the blocks it
// is kept in (a cubic B-spline in four lookups: plain filtering shows their corners), its edge a little ragged.
vec2 washAt(vec2 p){
  vec2 e = abs(p * uWashK.x); float in1 = 1.0 - smoothstep(0.47, 0.49, max(e.x, e.y)); // (nothing past the world's edge, where the texture would smear its last blocks on to the horizon)
  if (in1 <= 0.0) return vec2(0.0);
  p += (vec2(vnt(p * 0.021), vnt(p * 0.021 + 31.0)) - 0.5) * 44.0;
  vec2 q = (p * uWashK.x + 0.5) * uWashK.y - 0.5, i = floor(q), f = q - i, g = 1.0 - f;
  vec2 w0 = g*g*g / 6.0, w1 = (4.0 - 6.0*f*f + 3.0*f*f*f) / 6.0, w3 = f*f*f / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 s0 = w0 + w1, s1 = w2 + w3, a = (i - 0.5 + w1 / s0) / uWashK.y, b = (i + 1.5 + w3 / s1) / uWashK.y;
  return in1 * ((texture2D(uWash, a).rg * s0.x + texture2D(uWash, vec2(b.x, a.y)).rg * s1.x) * s0.y
       + (texture2D(uWash, vec2(a.x, b.y)).rg * s0.x + texture2D(uWash, b).rg * s1.x) * s1.y);
}

// How high the bare ground is where the line of sight comes to it, through whatever stands there (wp: what was drawn): the
// far trees are cards stood up on the hill, and lines laid on those would break at every crown. y: 1 where it was found
// close behind what is drawn, 0 where the line goes on over the top of the hill.
float over(vec3 p){ return p.y - texture2D(tHgt, p.xz * uWashK.x + 0.5).r; }
vec2 groundAt(vec3 wp){
  vec3 cp = uCamWorld[3].xyz, rd = wp - cp; float d = length(rd); rd /= max(d, 1e-3);
  float a = max(1.0, d - 40.0), fa = over(cp + rd * a), b = a, fb = fa, st = 24.0;
  for (int i = 0; i < 8; i++) { if (fb <= 0.0) break; a = b; fa = fb; b += st; fb = over(cp + rd * b); st *= 1.4; }
  if (fb > 0.0 || fa <= 0.0) return vec2(wp.y, 0.0);
  for (int i = 0; i < 5; i++) { float m = mix(a, b, clamp(fa / (fa - fb), 0.1, 0.9)), fm = over(cp + rd * m); if (fm > 0.0) { a = m; fa = fm; } else { b = m; fb = fm; } }
  return vec2(cp.y + rd.y * mix(a, b, fa / max(fa - fb, 1e-4)), 1.0);
}

vec3 viewPos(vec2 uv, float lin){ vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, -1.0, 1.0); vec3 d = v.xyz / v.w; return d * (lin / -d.z); }

void main(){
  vec2 px = 1.0 / uRes;
  vec2 fc = gl_FragCoord.xy / uDpr;
  float bt = uBoil;
  vec2 uv = vUv;

  float mist, smA, zr; vec3 wp;
  vec3 col = sceneColor(uv, mist, smA, zr, wp);
  float d0 = linZ(zr);
  bool sky = zr > 0.99999;
  // shafts: with the sun low and in front of you, the air between you and it is lit wherever the way to
  // the sun is open sky, and dark behind every trunk and crown: light standing in bars through the woods,
  // strongest in damp air and close round the sun
  if (uShaft.z > 0.003) {
    vec2 dv = uShaft.xy - uv; float acc = 0.0, j = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233)) + bt) * 43758.5453);
    for (int i = 0; i < 14; i++) { vec2 p = uv + dv * ((float(i) + j) / 14.0) * 0.92; acc += step(0.99999, texture2D(tDepth, clamp(p, 0.002, 0.998)).x); }
    float rr = length(dv * vec2(uShaft.w, 1.0));
    col += uShaftCol * (acc / 14.0) * exp(-rr * 1.7) * uShaft.z * (sky ? 0.35 : 1.0);
  }

  // tone, from the eye's adapted level (lum and adapt passes): brightness is taken in stops about the
  // scene's average. The average lands on the key - a little lower when the scene really is dark (a
  // storm, the night), so those still read as such; the scene's highlights land on pale gold by day,
  // lower at night; below the average a toe keeps the shadows apart instead of crushing them to black.
  vec2 ad = texture2D(tAdapt, vec2(0.5)).rg;
  // (the eye stops adapting a little below dusk: darker than that - the night woods, a cave without a
  // light - is simply dark, darker with no moon, and the torch is what you have)
  float Lavg = max(exp(ad.x), 0.025), Lh = max(exp(ad.y), Lavg);
  float rel = clamp(log2(Lavg / uLref), -2.5, 0.6);
  float key = uKey + 0.1 * rel;
  float top = key + (0.78 - key) * mix(0.55, 0.85, smoothstep(-2.5, 0.0, rel));
  float zh = clamp(log2(Lh / Lavg), 0.7, 3.0);
  float cf = 0.6 + uContrast * 1.6;
  float l0 = dot(col, LW);
  float z = log2(max(l0, 1e-5) / Lavg);
  float t = z < 0.0 ? key * exp2(z * mix(0.85, 0.42, smoothstep(-2.5, -0.8, rel)) * cf) : key + z * (top - key) / zh * cf;
  t = t < 0.8 ? t : 0.8 + 0.2 * (1.0 - exp(-(t - 0.8) / 0.2));
  float E = clamp(0.62 / Lavg, 1.5, 40.0);   // (for the colour that bleeds through)
  t = clamp(t + (h21(fc * 0.37 + bt) - 0.5) * 0.03, 0.0, 1.0);

  // Country you have just made out from a look-out goes on your map: a warm light rolls out over it, and behind that its
  // contours stand drawn a moment, as they will on the paper. Laid on here, after the eye has adapted, and by where a
  // thing stands, whatever it is: the crowns take it with the ground, and nothing burns out or dims round it.
  vec2 wash = vec2(0.0); float contour = 0.0;
  if (uWashK.z > 0.5) {
    if (!sky && d0 > 0.9) wash = washAt(wp.xz) * smoothstep(12.0, 60.0, d0) * (1.0 - mist * 0.8) * (1.0 - smA);
    // (every 20 m, each fifth heavier; only on the far country, out where the hill is seen and not the trees on it)
    float show = wash.y * smoothstep(uFarR, uFarR + 160.0, d0);
    vec2 gr = show > 0.004 ? groundAt(wp) : vec2(0.0);
    float cy = gr.x / 20.0, cw = max(fwidth(cy), 1e-5);
    if (show > 0.004 && gr.y > 0.5 && fwidth(gr.y) < 0.5) {
      float cl = abs(fract(cy - 0.5) - 0.5) / cw, big = step(abs(fract(cy / 5.0 - 0.5) - 0.5) * 5.0, 0.5);
      contour = (1.0 - smoothstep(0.5 + 0.4 * big, 1.3 + 0.4 * big, cl / uDpr)) * (1.0 - smoothstep(0.12, 0.3, cw)) * smoothstep(0.0, 0.0015, cw) * (0.6 + 0.4 * big) * show;
    }
    t += (wash.x * 0.13 + wash.y * 0.05) * (1.0 - t) * smoothstep(0.0, 0.25, t + 0.08);
  }

  // what matters: animals, things to pick up, the hand and tool
  vec2 mo = px * uScale * 2.4;
  float mk = texture2D(tMask, uv).r;
  float mOut = max(max(texture2D(tMask, uv + vec2(mo.x, 0.0)).r, texture2D(tMask, uv - vec2(mo.x, 0.0)).r),
                   max(texture2D(tMask, uv + vec2(0.0, mo.y)).r, texture2D(tMask, uv - vec2(0.0, mo.y)).r));
  float mEdge = clamp(mOut - mk, 0.0, 1.0);

  // outlines boil (re-drawn 8 times a second); the tone and the hatching hold still
  vec2 wob = vec2(vnt(fc * 0.03 + bt * 7.13), vnt(fc * 0.03 + bt * 3.71 + 17.0)) - 0.5;
  vec2 uvE = uv + wob * uBoilAmp * px * uScale;
  vec2 o = px * uScale * 1.15;
  // (the depths taken at whole texels, evenly either side, or a slope seen at a low angle comes out in steps)
  vec2 uvD = (floor(uvE * uRes) + 0.5) * px, oD = px * max(1.0, floor(uScale * 1.15 + 0.5));
  float dE0 = linD(uvD);
  float dl = linD(uvD - vec2(oD.x, 0.0)), dr = linD(uvD + vec2(oD.x, 0.0));
  float du = linD(uvD + vec2(0.0, oD.y)), dd = linD(uvD - vec2(0.0, oD.y));
  float dEdge = (abs(dl - dE0) + abs(dr - dE0) + abs(du - dE0) + abs(dd - dE0)) / dE0;
  float crease = (abs(dl + dr - 2.0 * dE0) + abs(du + dd - 2.0 * dE0)) / dE0;
  float lc = dot(texture2D(tColor, uvE).rgb, LW);
  float ll = dot(texture2D(tColor, uvE - vec2(o.x, 0.0)).rgb, LW);
  float lr = dot(texture2D(tColor, uvE + vec2(o.x, 0.0)).rgb, LW);
  float lu = dot(texture2D(tColor, uvE + vec2(0.0, o.y)).rgb, LW);
  float ld = dot(texture2D(tColor, uvE - vec2(0.0, o.y)).rgb, LW);
  float lumEdge = (abs(ll - lr) + abs(lu - ld)) / (0.08 + lc);
  // A flat surface has no outline, however low the angle you see it at: along any line across the picture one over its
  // depth runs straight, so what bends there is a real edge. (Without this all the ground past a few tens of metres
  // counted as edge: solid ink, with the pen's breaks showing through it as pale blobs hanging in the air.)
  float bend = dE0 * (abs(1.0 / dl + 1.0 / dr - 2.0 / dE0) + abs(1.0 / du + 1.0 / dd - 2.0 / dE0));
  dEdge = min(dEdge, bend * 1.15); crease = min(crease, bend * 1.15);
  float edge = smoothstep(0.05, 0.12, dEdge);
  edge = max(edge, smoothstep(0.012, 0.035, crease) * 0.75);
  // water beside water is one surface, whatever sheets it is drawn as: no outline between them, only a light hand
  // with the glitter; and where it meets the bank a thinner line than round a solid thing (its alpha marks it)
  float wa = 0.0;
  { vec4 n4 = vec4(texture2D(tColor, uvE - vec2(o.x, 0.0)).a, texture2D(tColor, uvE + vec2(o.x, 0.0)).a, texture2D(tColor, uvE + vec2(0.0, o.y)).a, texture2D(tColor, uvE - vec2(0.0, o.y)).a);
    vec4 isw = step(vec4(0.22), n4) * step(n4, vec4(0.78)); float ca = texture2D(tColor, uvE).a;
    wa = (dot(isw, vec4(1.0)) + step(0.22, ca) * step(ca, 0.78)) / 5.0; }
  edge *= wa > 0.99 ? 0.0 : 1.0 - 0.45 * step(0.1, wa);
  edge = max(edge, smoothstep(0.35, 0.8, lumEdge) * 0.65 * (wa > 0.99 ? 0.4 : 1.0));
  float brk = mix(smoothstep(0.12, 0.32, vnt(fc * 0.07 + bt * 1.7)), 1.0, mk);
  // aerial perspective in the line as in the tone: the near ridge is drawn hard, each one behind it
  // lighter, and the last range against the sky is hardly more than a change of tone
  edge *= 1.0 - 0.8 * smoothstep(350.0, 2600.0, min(min(dE0, dl), min(min(dr, du), dd)) / sqrt(uZoom));
  edge *= brk * (1.0 - mist * 0.9) * (1.0 - smA * 0.9);
  edge = max(edge, mEdge * (1.0 - mist * 0.7));

  // the surface under the pixel: position and normal (from the depth of the nearer neighbour on each
  // side, so a silhouette behind doesn't bend it). The hand and tool are hatched in the view's frame.
  float nl = linD(uv - vec2(o.x, 0.0)), nr = linD(uv + vec2(o.x, 0.0)), nu = linD(uv + vec2(0.0, o.y)), nd = linD(uv - vec2(0.0, o.y));
  vec3 P0 = viewPos(uv, d0);
  vec3 ex = abs(nl - d0) < abs(nr - d0) ? P0 - viewPos(uv - vec2(o.x, 0.0), nl) : viewPos(uv + vec2(o.x, 0.0), nr) - P0;
  vec3 ey = abs(nd - d0) < abs(nu - d0) ? P0 - viewPos(uv - vec2(0.0, o.y), nd) : viewPos(uv + vec2(0.0, o.y), nu) - P0;
  vec3 Nv = normalize(cross(ex, ey) + vec3(0.0, 0.0, 1e-6));
  if (dot(Nv, P0) > 0.0) Nv = -Nv;
  bool vm = d0 < 0.9;
  vec3 Q = vm ? P0 : wp;
  vec3 Nq = vm ? Nv : mat3(uCamWorld) * Nv;
  vec3 Qx = dFdx(Q), Qy = dFdy(Q);

  // hatching: up to three layers as the tone darkens - the third for real darkness only; it fades to
  // flat tone in the distance, and lies light on what matters
  float hs = uDpr;
  float ink = 0.0, hl = 0.0;
  if (sky) {
    vec2 hp = fc + uCamOff;
    if (t < 0.72) ink = hatchS(hp, 0.785, 7.0, 1.05, 1.0) * (1.0 - smoothstep(0.50, 0.72, t));
    if (t < 0.48) ink = max(ink, hatchS(hp, -0.70, 6.5, 0.95, 2.0) * (1.0 - smoothstep(0.30, 0.48, t)));
  } else {
    if (t < 0.72) ink = hatchW(Q, Qx, Qy, Nq, 0.785, 7.0 * hs, 0.085, 1.0) * (1.0 - smoothstep(0.50, 0.72, t));
    if (t < 0.48) ink = max(ink, hatchW(Q, Qx, Qy, Nq, -0.70, 6.5 * hs, 0.08, 2.0) * (1.0 - smoothstep(0.30, 0.48, t)));
    if (t < 0.18) ink = max(ink, hatchW(Q, Qx, Qy, Nq, 1.45, 5.0 * hs, 0.075, 3.0) * (1.0 - smoothstep(0.08, 0.18, t)));
    if (t > 0.8) hl = hatchW(Q, Qx, Qy, Nq, 0.45, 5.0 * hs, 0.075, 4.0) * smoothstep(0.8, 0.96, t);
    // (a far hill's shaded side keeps a light hand of strokes)
    ink *= 1.0 - mix(0.85, 0.6, smoothstep(300.0, 700.0, d0)) * smoothstep(45.0, 200.0, d0);
  }
  ink = min(1.0, ink * uHatch) * (1.0 - mk * 0.75);

  vec3 base = ramp(t);
  vec3 inkCol = ramp(t * 0.3);
  vec3 c = mix(base, inkCol, ink * uInk);
  c = mix(c, ramp(min(1.0, t + 0.18)), hl * uHatch * 0.8);

  // the world's own colour: its hue (a little richer than the scene gives it), laid on at the ink's
  // value - green leaves, grey stone, blue water and sky, a red-brown deer - with uColorMix the share
  // of it over the plain sepia (the Colour setting)
  vec3 nat = pow(col * E * 0.32 / (1.0 + col * E * 0.32), vec3(1.0 / 2.2));
  float nlum = dot(nat, LW);
  // (white-balanced against the daylight - the sun's warm cast taken out, so leaves read green and
  // stone grey; the dusk and the firelight keep their colour)
  vec3 wn = nat * uWB; wn *= nlum / max(dot(wn, LW), 1e-3);
  vec3 hue = max(mix(vec3(1.0), wn / max(nlum, 1e-3), uSat), 0.0);
  hue = mix(vec3(1.0), hue, smoothstep(0.004, 0.04, nlum));
  hue = min(hue / max(dot(hue, LW), 1e-3), vec3(2.6));
  float cv = dot(c, LW);
  // (in the dark the eye loses colour: by moonlight and in a black storm the world goes back to ink)
  c = mix(c, min(vec3(cv) * hue * mix(1.0, 0.92, ink), vec3(1.0)), uColorMix * mix(0.25, 1.0, smoothstep(-2.4, -0.9, rel)));
  float red = smoothstep(0.08, 0.25, col.r - max(col.g, col.b) * 3.6);
  c = mix(c, vec3(0.9, 0.07, 0.05) * (0.35 + t), red);

  // air: the far ground greys, cools and lifts, so ridge stands behind ridge
  if (!sky) {
    float aer = clamp(max(mist, 1.0 - exp(-pow(d0 * uFogD, 2.0))), 0.0, 1.0);
    float lv = dot(c, LW);
    c = mix(c, vec3(lv * 0.96, lv * 0.97, lv * 1.04) * 1.12 + 0.025, aer * 0.5);
  }

  // smoke is grey, whatever the paper is
  if (smA > 0.01) { float sv = dot(c, LW); c = mix(c, vec3(sv * 1.0, sv * 0.985, sv * 0.99), smA * 0.7); }

  if (uWashK.z > 0.5) {
    c *= mix(vec3(1.0), vec3(1.16, 1.02, 0.78), clamp(wash.x * 0.8 + wash.y * 0.35, 0.0, 1.0));
  }

  // outlines: dark ink where lit, faint ember-scratch where dark
  float fadeFar = 1.0 - smoothstep(8.0, 46.0, d0);
  vec3 edgeDark = vec3(0.30, 0.09, 0.05) * max(fadeFar, mEdge);
  vec3 edgeLit = vec3(0.04, 0.012, 0.012);
  vec3 ec = mix(edgeDark, edgeLit, smoothstep(0.06, 0.22, t));
  // woods cased in ice (game/icestorm.js): what stands up against the light is drawn in white, not in ink, and the sun
  // strikes sparks along it, here and there, others as you move
  if (uIce > 0.01) {
    float near = min(min(dE0, dl), min(min(dr, du), dd)), th = smoothstep(0.25, 1.0, dEdge) * smoothstep(2.0, 6.0, near) * (1.0 - smoothstep(200.0, 500.0, near)) * (1.0 - max(mk, mEdge)) * (1.0 - step(0.1, wa));
    float sp = smoothstep(0.80, 0.92, vnt(fc * 0.31 + uCamOff * 3.0));
    ec = mix(ec, vec3(0.84, 0.90, 0.96) * (0.62 + 0.38 * t) + sp * vec3(0.55, 0.5, 0.4) * uIce, th * min(1.0, uIce * 1.1) * 0.85);
  }
  c = mix(c, ec, edge * 0.85);
  c = mix(c, vec3(1.0, 0.86, 0.56), contour * 0.75); // (the contours over all of it: penned on last)
  // by night the print's warm block is the fire's and the lamp's alone: what the moon and the stars
  // light is pulled in cold, blue-silver at the same value, so a camp's glow stands in the dark as
  // the one warm thing (a pixel is the fire's by its colour: firelight is nearly all red)
  if (uMoonK > 0.001) {
    float fireLit = smoothstep(3.3, 6.0, col.r / max(col.b, 1e-5)) * smoothstep(0.002, 0.02, dot(col, LW));
    float v2 = dot(c, LW);
    c = mix(c, (v2 * 1.45 + 0.006) * vec3(0.66, 0.86, 1.32), uMoonK * (1.0 - fireLit) * (1.0 - smoothstep(0.5, 0.75, t))); // (a spark of its own - a firefly, a far lamp - keeps its colour)
  }

  // Fire is its own light, not a thing the light falls on: the pen draws no line round it, and it is laid on in flat colour by how
  // hot it is, deep red to orange to a pale yellow, at the same strength by day and by night (flames.js writes the heat into the
  // scene's alpha, over the 1 of anything solid)
  float fire = clamp(texture2D(tColor, uv).a - 1.0, 0.0, 1.0) * (1.0 - smA * 0.85);
  if (fire > 0.01) {
    vec3 fc3 = mix(vec3(0.5, 0.07, 0.015), vec3(0.93, 0.3, 0.035), smoothstep(0.06, 0.4, fire)); fc3 = mix(fc3, vec3(1.0, 0.64, 0.16), smoothstep(0.38, 0.72, fire)); fc3 = mix(fc3, vec3(1.0, 0.9, 0.55), smoothstep(0.7, 1.0, fire));
    c = mix(c, fc3, smoothstep(0.03, 0.2, fire));
  }

  // A blizzard (environment.js): the air itself goes white, and takes the far woods, then the near ones, then the tree in front
  // of you, in sheets that go by on the wind. Over the ink, for there is no line to draw round what you cannot see
  if (uBlind.x > 0.0005) {
    vec3 rw = normalize(wp - uCamWorld[3].xyz); float dd = sky ? 400.0 : d0;
    float sheet = 0.0;
    { vec2 a1 = vec2(rw.x, rw.z) * 9.0 + uBlindP * 0.35, a2 = vec2(rw.x, rw.z) * 23.0 + uBlindP * 0.9; float y = rw.y * 7.0; sheet = vnt(a1 + vec2(y, y * 0.6)) * 0.62 + vnt(a2 + vec2(y * 2.3, -y)) * 0.38; }
    { float lw = dot(c, LW), warm = smoothstep(1.9, 2.8, c.r / max(c.b, 0.01)); c = mix(c, vec3(0.93, 0.98, 1.07) * min(1.0, lw * 1.3 + 0.03), uBlind.z * (1.0 - warm)); } // (what light there is comes off the snow: cold, and from below as much as above; not the torch's)
    float wv = 1.0 - exp(-pow(dd * uBlind.x * (0.45 + 1.1 * sheet), 1.5));
    if (sky) wv *= 0.97;
    vec3 wc = vec3(0.80, 0.83, 0.87) * (0.9 + 0.2 * sheet) * uBlind.y;
    c = mix(c, wc, clamp(wv, 0.0, 0.985));
  }

  // scratchboard specks in the void, and paper grain
  float speck = step(0.9965, h21(floor(fc * 0.5) + bt * 3.1)) * (1.0 - smoothstep(0.0, 0.2, t));
  c += vec3(0.22, 0.06, 0.01) * speck;
  c *= 0.95 + 0.1 * h21(fc * 0.61 + bt * 0.5);

  vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float vig = 1.0 - smoothstep(0.25, 1.05, length(q));
  c *= mix(0.62, 1.0, vig);
  c = mix(c, vec3(0.55, 0.02, 0.02) * (0.6 + 0.4 * sin(uTime * 9.0)), uDamage * (1.0 - vig) * 0.9);
  // spent and failing: the edges of the world darken and throb
  c *= 1.0 - uDread * 0.32 * (1.0 - vig) * (0.75 + 0.25 * sin(uTime * 5.5));
  // cold: the colour drains from the edges and rime grows in from the corners
  if (uCold > 0.25) { // (none at all till then: smoothstep(0.25, 1.0, uCold) below is 0)
    float frost = smoothstep(0.5, 1.0, (1.0 - vig) * 1.15 + (vnt(fc * 0.012) - 0.5) * 0.25) * smoothstep(0.25, 1.0, uCold);
    float needles = max(hatchS(fc, 0.55, 4.5, 0.8, 7.0), hatchS(fc, -0.65, 5.0, 0.8, 8.0)) * smoothstep(0.45, 0.7, vnt(fc * 0.05 + 2.0));
    float lf = dot(c, LW);
    c = mix(c, vec3(lf * 0.93, lf * 0.97, lf * 1.05), min(1.0, frost * 1.2));
    c = mix(c, vec3(0.80, 0.85, 0.90) * (0.45 + 0.55 * max(lf * 1.4, 0.3)), frost * frost * (0.15 + needles * 0.45));
  }
  c = mix(c, vec3(1.0, 0.96, 0.86), uFlash * 0.22);
  c = mix(c, vec3(0.6, 0.85, 1.0) * c.r, uLantern * 0.35);
  c *= 1.0 - uFade;
  gl_FragColor = vec4(c, 1.0);
}
`;

export class InkPost {
  constructor(renderer) {
    this.renderer = renderer;
    renderer.setOpaqueSort(sceneSort);
    this.scale = 1;
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const dt = new THREE.DepthTexture(1, 1);
    dt.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthTexture: dt,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    });
    const tgt = (w, h, type = THREE.HalfFloatType, filter = THREE.NearestFilter, depth = false) => new THREE.WebGLRenderTarget(w, h, { type, minFilter: filter, magFilter: filter, depthBuffer: depth });
    this.lumRT = tgt(64, 36);
    this.blockRT = tgt(8, 6);
    this.adaptRT = [tgt(1, 1), tgt(1, 1)];
    this.adaptI = 0;
    this.maskRT = tgt(1, 1, THREE.UnsignedByteType, THREE.LinearFilter, true);
    // the hash lattice for the ink's value noise (FRAG vnt): 289 a side, the hash's own period, so it wraps
    this.noiseRT = tgt(289, 289, THREE.HalfFloatType, THREE.LinearFilter);
    G.tNoise.value = this.noiseRT.texture; // (and the world's own shaders: materials.js vn)
    this.noiseRT.texture.wrapS = this.noiseRT.texture.wrapT = THREE.RepeatWrapping;
    this.uniforms = {
      tColor: { value: this.rt.texture },
      tDepth: { value: dt },
      tAdapt: { value: this.adaptRT[0].texture },
      tMask: { value: this.maskRT.texture },
      uRes: { value: new THREE.Vector2(1, 1) },
      uScale: { value: 1 },
      uDpr: { value: 1 },
      uTime: { value: 0 },
      uBoil: { value: 0 },
      uNear: { value: 0.1 }, uFar: { value: 700 },
      uCamOff: { value: new THREE.Vector2() },
      uFlash: { value: 0 }, uDread: { value: 0 }, uDamage: { value: 0 }, uFade: { value: 0 },
      uExposure: { value: 4.0 }, uCold: { value: 0 }, uWet: { value: 0 }, uLantern: { value: 0 },
      uBoilAmp: { value: 1.0 },
      uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uPV: { value: new THREE.Matrix4() }, uReflT: { value: 0 },
      uMist: { value: 0 }, uMistY: { value: 0 }, uCloud: { value: 0 }, uCloudBase: { value: 9999 }, uMistCol: { value: new THREE.Color(0.5, 0.45, 0.4) },
      uIce: { value: 0 }, uInk: { value: 0.62 }, uColorMix: { value: 0.24 },
      // tone: where the adapted scene's average lands, the average of a clear day in the woods (darker
      // scenes than that land lower), contrast (0..0.5), hatch amount
      uKey: { value: 0.47 }, uLref: { value: 0.17 }, uContrast: { value: 0.25 }, uHatch: { value: 1 },
      uBlind: { value: new THREE.Vector4() }, uBlindP: { value: new THREE.Vector2() },
      uFogD: { value: 0 }, uZoom: { value: 1 }, uShaft: { value: new THREE.Vector4() }, uShaftCol: { value: new THREE.Color() }, uMoonK: { value: 0 }, uSat: { value: 1.9 }, uWB: { value: new THREE.Vector3(1, 1, 1) },
      tSmoke: { value: null },
      tNoise: { value: this.noiseRT.texture },
      uWash: G.uWash, uWashK: G.uWashK, uFarR: G.uFarR, tHgt: G.tHgt,
    };
    const U = this.uniforms;
    const full = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    this.mat = full(FRAG, U);
    // (the lum pass shares the uniform objects: it sees the same scene, mist and smoke as the ink pass)
    this.lumMat = full(LUM_FRAG, Object.assign({}, U, { uLumRes: { value: new THREE.Vector2(64, 36) } }));
    this.blockU = { tLum: { value: this.lumRT.texture }, tPrev: { value: this.adaptRT[0].texture } };
    this.blockMat = full(BLOCK_FRAG, this.blockU);
    this.adaptU = { tBlock: { value: this.blockRT.texture }, tPrev: this.blockU.tPrev, uRate: { value: 1 } };
    this.adaptMat = full(ADAPT_FRAG, this.adaptU);
    this.maskU = { tDepth: U.tDepth, uMaskRes: { value: new THREE.Vector2(1, 1) }, uNear: U.uNear, uFar: U.uFar };
    Object.assign(MASK_U, this.maskU); // (for the materials that draw themselves into it)
    this.maskMat = new THREE.ShaderMaterial({ vertexShader: MASK_VERT, fragmentShader: MASK_FRAG, uniforms: this.maskU, side: THREE.DoubleSide });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.lattice();
    this.snap = true;            // next frame: adapt at once (a new game, a teleport)
    this.lastCam = new THREE.Vector3(1e9, 0, 0);
    this._p = new THREE.Vector3();
    this.lastT = 0;
    this._cc = new THREE.Color();
    // GPU timer (hardware query) so resolution scaling reacts to real GPU load, not vsync/throttling
    this.gl = renderer.getContext();
    this.timer = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.query = null;
    this.gpuMs = -1;
    this.timeSmoke = false; // (tools: the GPU timer brackets only the smoke pass)
    this.smoke = new VolSmoke(this);
    this.uniforms.tSmoke.value = this.smoke.texture;
    this.resize();
  }
  // the noise lattice: drawn once, by the same hash the shaders use (COMMON h21 at each lattice point)
  lattice() {
    const gen = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: COMMON + 'void main(){ gl_FragColor = vec4(h21(floor(gl_FragCoord.xy)), 0.0, 0.0, 1.0); }', depthTest: false, depthWrite: false });
    const rt = this.renderer.getRenderTarget(); this.pass(gen, this.noiseRT); this.renderer.setRenderTarget(rt); gen.dispose();
  }
  // the graphics card has lost everything and has been given back (a phone, a page left in the background): what was
  // drawn once is drawn again, the eye adapts afresh, and the timer asks for its extension and its query anew
  restored() {
    this.lattice(); this.snap = true;
    this.timer = this.gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.query = null; this.gpuMs = -1;
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h);
    const s = this.dpr * this.scale;
    const rw = Math.max(1, Math.floor(w * s)), rh = Math.max(1, Math.floor(h * s));
    this.rt.setSize(rw, rh);
    const mw = Math.max(1, rw >> 1), mh = Math.max(1, rh >> 1);
    this.maskRT.setSize(mw, mh);
    this.maskU.uMaskRes.value.set(mw, mh);
    this.smoke?.resize(rw, rh);
    this.uniforms.uRes.value.set(rw, rh);
    this.uniforms.uScale.value = s;
    this.uniforms.uDpr.value = this.dpr;
    this.cssW = w; this.cssH = h;
  }
  setScale(s) {
    if (Math.abs(s - this.scale) < 0.01) return;
    this.scale = s;
    this.resize();
  }
  pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.cam);
  }
  // the adapted levels, read back (tools only: it stalls the GPU)
  readAdapt() {
    const b = new Uint16Array(4);
    this.renderer.readRenderTargetPixels(this.adaptRT[this.adaptI], 0, 0, 1, 1, b);
    const h = (v) => THREE.DataUtils.fromHalfFloat(v);
    return { avg: Math.exp(h(b[0])), high: Math.exp(h(b[1])) };
  }
  render(scene, camera) {
    const r = this.renderer, gl = this.gl, T = this.timer;
    let began = false;
    if (T) {
      if (this.query && gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE)) {
        if (!gl.getParameter(T.GPU_DISJOINT_EXT)) {
          const ms = gl.getQueryParameter(this.query, gl.QUERY_RESULT) / 1e6;
          this.gpuMs = this.gpuMs < 0 ? ms : this.gpuMs * 0.9 + ms * 0.1;
        }
        gl.deleteQuery(this.query); this.query = null;
      }
      if (!this.query && !this.timeSmoke) { this.query = gl.createQuery(); gl.beginQuery(T.TIME_ELAPSED_EXT, this.query); began = true; }
    }
    const U = this.uniforms;
    U.uNear.value = camera.near;
    U.uFar.value = camera.far;
    U.uFogD.value = scene.fog?.density || 0; U.uZoom.value = Math.max(1, 0.7536 / Math.tan(camera.fov * Math.PI / 360));
    camera.updateMatrixWorld();
    this.before?.(camera);
    U.uMoonK.value = this.moonK || 0;
    { // where the sun stands on the screen (shafts): only in front of you, fading out as it leaves the picture
      const sd = this.sunDir, k = this.shaft || 0, v = this._sv || (this._sv = new THREE.Vector3());
      let z = 0;
      if (sd && k > 0.003) {
        v.copy(sd).transformDirection(camera.matrixWorldInverse);
        if (v.z < -0.15) { v.copy(sd).multiplyScalar(1000).add(camera.position).project(camera); z = k * Math.min(1, (-0.15 - v.copy(sd).transformDirection(camera.matrixWorldInverse).z) * 3); v.copy(sd).multiplyScalar(1000).add(camera.position).project(camera);
          const ox = Math.max(0, Math.abs(v.x) - 1), oy = Math.max(0, Math.abs(v.y) - 1); z *= Math.max(0, 1 - Math.hypot(ox, oy) * 1.5); U.uShaft.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, z, camera.aspect); }
      }
      U.uShaft.value.z = z;
    }
    U.uInvProj.value.copy(camera.projectionMatrixInverse);
    U.uCamWorld.value.copy(camera.matrixWorld);
    U.uPV.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); U.uReflT.value = U.uTime.value;
    r.info.autoReset = false;
    r.info.reset();
    r.setRenderTarget(this.rt);
    r.render(scene, camera);
    this.stats = { calls: r.info.render.calls, tris: r.info.render.triangles };
    if (T && this.timeSmoke && !this.query && this.smoke.active) { this.query = gl.createQuery(); gl.beginQuery(T.TIME_ELAPSED_EXT, this.query); began = true; }
    this.smoke.eye = camera; this.smoke.setPlumes(U.uCamWorld.value.elements, G.uWind.value, this.plumeLight || { amb: 0.5, sun: 0.5, dir: UP });
    this.smoke.setFunnel(this.twister?.on, this.plumeLight || { amb: 0.5, sun: 0.5, dir: UP }, scene.fog.color, scene.fog.density * 0.35);
    this.smoke.render(r, this.cam, U.uTime.value);
    if (began && this.timeSmoke) { gl.endQuery(T.TIME_ELAPSED_EXT); began = false; }
    U.tSmoke.value = this.smoke.texture;

    // the mask: what matters, drawn flat and depth-tested against the scene
    const ov = scene.overrideMaterial, lm = camera.layers.mask, bg = scene.background, fog = scene.fog;
    r.getClearColor(this._cc); const ca = r.getClearAlpha();
    scene.overrideMaterial = this.maskMat; camera.layers.set(MASK_LAYER); scene.background = null; scene.fog = null;
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.maskRT);
    const mwa = scene.matrixWorldAutoUpdate; scene.matrixWorldAutoUpdate = false; // (worked out for the scene just now: nothing has moved since)
    // (the one mask material is drawn on plain, instanced and skinned things, each its own program: drawn kind
    // by kind, not in the scene's own order, three works out which program only at each change of kind)
    r.setOpaqueSort(maskSort);
    for (const [m, own] of MASKED) { own.was = m.material; m.material = own.mat; }
    r.render(scene, camera);
    for (const [m, own] of MASKED) m.material = own.was;
    r.setOpaqueSort(sceneSort);
    scene.matrixWorldAutoUpdate = mwa;
    scene.overrideMaterial = ov; camera.layers.mask = lm; scene.background = bg; scene.fog = fog;
    r.setClearColor(this._cc, ca);

    // the eye adjusting: measure, then ease the levels toward it (at once after a jump)
    const now = performance.now() / 1000, dt = Math.min(0.25, Math.max(0, now - this.lastT)); this.lastT = now;
    camera.getWorldPosition(this._p);
    if (this._p.distanceTo(this.lastCam) > 25) this.snap = true;
    this.lastCam.copy(this._p);
    this.pass(this.lumMat, this.lumRT);
    const nx = 1 - this.adaptI;
    this.adaptU.tPrev.value = this.adaptRT[this.adaptI].texture;
    this.pass(this.blockMat, this.blockRT);
    this.adaptU.uRate.value = this.snap ? 1 : 1 - Math.exp(-dt / 1.6);
    this.snap = false;
    this.pass(this.adaptMat, this.adaptRT[nx]);
    this.adaptI = nx;
    U.tAdapt.value = this.adaptRT[nx].texture;

    // final pass drawn at canvas resolution (CSS px); boiled ink stays crisp
    this.pass(this.mat, null);
    if (began) gl.endQuery(T.TIME_ELAPSED_EXT);
  }
}
