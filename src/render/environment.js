import * as THREE from 'three';
import { G, CLOUD_GLSL } from './materials.js';
import { SnowField } from './snowfield.js';
import { SunField } from './light.js';
import { clamp, lerp, smoothstep } from '../util/noise.js';
import { W, HALF, GRID, CELL, groundAt, waterAt } from '../world/worldgen.js';
import { TerrainWind } from '../game/terrainwind.js';
import { RainField } from '../game/rainfield.js';
import { MASK_LAYER } from './post.js';

export const DAY_SECONDS = 1200; // a full day/night cycle
const S_DRY = (env) => env.S.dry;
const WG_H = (k) => (W ? W.H[k] : 0);
const WORLD_LO = () => (W ? W.lo : 0);

const SKY_V = /* glsl */`
varying vec3 vDir;
void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; }
`;
const SKY_F = /* glsl */`
uniform vec3 uTop, uHor, uSunCol, uCloudLit, uCloudDark; uniform float uStars, uTime, uStorm, uDusk, uCirrus, uHalo, uMoonPhase, uBow;
uniform vec3 uMoonDir, uSunDir; uniform float uMoon, uSun; uniform vec4 uCloudK; uniform float uCloudAlt;
varying vec3 vDir;
` + CLOUD_GLSL + /* glsl */`
float h31(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
void main(){
  vec3 d = normalize(vDir);
  float y = d.y;
  vec3 c = mix(uHor, uTop, smoothstep(-0.05, 0.6, y));
  float sdd = dot(d, uSunDir), md = dot(d, uMoonDir);
  // the low sun: the horizon under it glows, the glow reaching round a third of the sky; opposite it the
  // earth's own shadow rises blue-grey out of the east with a rose band over it
  float az = dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz + 1e-5));
  float low = 1.0 - smoothstep(0.0, 0.5, y);
  c += uSunCol * low * low * smoothstep(-0.3, 1.0, az) * uDusk * 0.55;
  float anti = smoothstep(0.1, 1.0, -az) * uDusk;
  c = mix(c, uHor * vec3(0.7, 0.78, 1.05), anti * (1.0 - smoothstep(0.02, 0.14, y)) * 0.6);
  c += vec3(0.16, 0.07, 0.09) * anti * exp(-(y - 0.17) * (y - 0.17) / 0.0049) * (0.4 + uSun);
  // stars; the Milky Way on a moonless night
  vec3 sd = floor(d * 260.0);
  float tw = 0.75 + 0.25 * sin(uTime * 3.0 + h31(sd + 3.0) * 40.0);
  float st = step(0.9965, h31(sd)) * uStars * smoothstep(0.0, 0.25, y) * tw;
  c += vec3(1.0, 0.9, 0.7) * st * 1.8;
  float mwd = dot(d, normalize(vec3(0.55, 0.45, 0.7))) * 4.5; float mw = exp(-mwd * mwd);
  c += vec3(0.5, 0.52, 0.62) * mw * (0.35 + 0.65 * hsN(d.xz * 9.0 + d.y * 5.0)) * hsN(d.zy * 23.0 + 4.0) * uStars * (1.0 - uMoon) * 0.22 * smoothstep(0.0, 0.3, y);
  // Polaris, due north at the latitude's height (~36°), and the Big Dipper's pointers below it
  vec3 pol = normalize(vec3(0.0, 0.588, -0.809));
  c += vec3(1.0, 0.95, 0.85) * smoothstep(0.99996, 0.99999, dot(d, pol)) * uStars * 3.0;
  vec3 dub = normalize(vec3(0.18, 0.4, -0.9)), mer = normalize(vec3(0.16, 0.33, -0.93));
  c += vec3(1.0, 0.9, 0.75) * (smoothstep(0.99997, 0.99999, dot(d, dub)) + smoothstep(0.99997, 0.99999, dot(d, mer))) * uStars * 2.2;
  // a shooting star now and then: a short stroke across a quarter of the sky, gone in half a second
  if (uStars > 0.3) {
    float slot = floor(uTime / 9.0), ph = (uTime - slot * 9.0) / 0.55, r1 = fract(sin(slot * 12.9898) * 43758.5453), r2 = fract(sin(slot * 78.233) * 24634.6345);
    if (r1 < 0.3 && ph < 1.0) {
      float a0 = r2 * 6.283, a1 = a0 + 1.9 + r1 * 3.0;
      vec3 m0 = normalize(vec3(cos(a0) * 0.75, 0.55 + r2 * 0.35, sin(a0) * 0.75)), m1 = normalize(m0 + vec3(cos(a1), -0.45, sin(a1)) * 0.3);
      vec3 head = normalize(mix(m0, m1, ph)), tail = normalize(mix(m0, m1, max(0.0, ph - 0.28)));
      vec3 ax = head - tail; float tt = clamp(dot(d - tail, ax) / max(dot(ax, ax), 1e-8), 0.0, 1.0);
      c += vec3(1.0, 0.97, 0.88) * (1.0 - smoothstep(0.0, 0.0022, length(d - (tail + ax * tt)))) * tt * (1.0 - ph * ph) * uStars * 2.5;
    }
  }
  // the moon, as much of it as the sun lights: a crescent after new, the right half at first quarter, the
  // whole disc at full; the dark of it faintly there (earthshine)
  vec3 mx = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir)), my = cross(uMoonDir, mx);
  vec2 mq = vec2(dot(d, mx), dot(d, my)) / 0.03;
  float r2 = dot(mq, mq);
  if (r2 < 1.0 && md > 0.0) {
    float mz = sqrt(1.0 - r2), a = uMoonPhase * 6.2832;
    float lit = smoothstep(-0.04, 0.12, dot(vec3(mq, mz), vec3(sin(a), 0.0, -cos(a))));
    float face = 0.78 + 0.22 * smoothstep(0.35, 0.65, hsN(mq * 2.2 + 3.0));
    c = mix(c, vec3(1.0, 0.93, 0.78) * face * (0.5 + 1.9 * uMoon), lit * smoothstep(1.0, 0.9, r2) * (0.25 + 0.75 * uMoon));
    c += vec3(0.05, 0.055, 0.07) * (1.0 - lit) * uMoon;
  }
  c += vec3(0.5, 0.42, 0.3) * pow(max(md, 0.0), 60.0) * uMoon * 0.35;
  // sun glow and disc
  c += uSunCol * pow(max(sdd, 0.0), 12.0) * uSun * 0.6;
  c += vec3(1.0, 0.85, 0.6) * smoothstep(0.9985, 0.999, sdd) * uSun * 1.5;
  // mares' tails: ice cloud far up, combed out by the high wind, a day ahead of a front; and through the
  // veil of it a ring round the sun or the moon
  vec2 hp = d.xz / (y + 0.14);
  float ci = hsN(vec2(dot(hp, vec2(0.8, 0.6)) * 0.55, dot(hp, vec2(-0.6, 0.8)) * 4.2) + uCloudK.xy * 2e-5) * (0.4 + 0.6 * hsN(hp * 0.9 + 5.0));
  float cirr = smoothstep(0.3, 0.62, ci) * uCirrus * smoothstep(0.0, 0.2, y);
  c = mix(c, c * 0.8 + uCloudLit * 0.5, cirr * 0.55);
  float hang = acos(clamp(max(sdd * step(0.02, uSunDir.y), md * step(uSunDir.y, 0.02)), -1.0, 1.0));
  c += (uSun > 0.05 ? uSunCol : vec3(0.6, 0.6, 0.55) * uMoon) * exp(-(hang - 0.384) * (hang - 0.384) / 0.000484) * uHalo * 0.3;
  // the clouds: the one field over the range (its shadows lie on the ground under it), seen from below.
  // The side of a cloud toward the sun is lit, its thick middle and far side are in its own shade.
  float t = (uCloudAlt - cameraPosition.y) / (max(y, 0.0) + 0.07);
  vec2 cp = cameraPosition.xz + d.xz * t + uCloudK.xy;
  float n = hCloud(cp), cov = hCover(n, uCloudK.z) * smoothstep(-0.03, 0.08, y);
  if (cov > 0.002) {
    vec2 sdir = normalize(uSunDir.xz + 1e-5) * (uSun > 0.02 ? 1.0 : 0.0);
    float n2 = hCloud(cp + sdir * 320.0);
    float shade = clamp((n2 - n) * 7.0 + cov * 0.55 + 0.1, 0.0, 1.0);
    vec3 cc = mix(uCloudLit, uCloudDark, shade);
    cc += uSunCol * pow(max(sdd, 0.0), 6.0) * (1.0 - cov * 0.8) * uSun * 0.7; // the bright rim of a cloud across the sun
    cc = mix(cc, uHor, (1.0 - smoothstep(0.0, 0.22, y)) * 0.65);
    c = mix(c, cc, cov * 0.94);
  }
  // a rainbow: rain still in the air in front of you and the sun out behind, low enough to throw it up
  // (42° round the point opposite the sun, red outside; the sky inside the bow a little brighter)
  if (uBow > 0.01) {
    float u = (acos(clamp(-sdd, -1.0, 1.0)) - 0.715) / 0.02;
    vec3 bow = vec3(exp(-(u - 0.9) * (u - 0.9) * 1.6), exp(-u * u * 1.6), exp(-(u + 0.9) * (u + 0.9) * 1.6));
    c += (bow * vec3(1.0, 0.85, 0.9) * 0.3 + 0.04 * smoothstep(1.5, -1.5, u) * smoothstep(-22.0, -1.5, u)) * uBow * smoothstep(-0.02, 0.04, y) * uSunCol;
  }
  gl_FragColor = vec4(c, 1.0);
}
`;

const RAIN_V = /* glsl */`
attribute vec4 aSeed; attribute vec2 aCorner;
uniform float uTime, uRain; uniform vec2 uWind, uWindOff; uniform vec3 uTorch, uAir; uniform vec4 uRoof; uniform float uFlash; uniform vec2 uRes;
varying float vA, vS, vT; varying vec3 vC;
void main(){
  vec3 box = vec3(30.0, 17.0, 30.0);
  vec3 p = aSeed.xyz * box;
  // (big drops fall faster than small ones, and are fewer)
  float big = fract(aSeed.w * 91.7); big *= big;
  float sp = 13.0 + big * 9.0;
  p.y -= uTime * sp;
  p.xz += uWindOff * 3.0;
  vec3 c = cameraPosition;
  p = mod(p - c + box * 0.5, box) + c - box * 0.5;
  // a stroke is the drop's own motion blur, the fall plus the wind's push in a thirtieth of a second: short, and
  // many of them, not a few long wires
  vec3 v = vec3(uWind.x * 3.0, -sp, uWind.y * 3.0);
  vec3 tail = p - v * (0.03 + aSeed.x * 0.014);
  vec4 h = projectionMatrix * viewMatrix * vec4(p, 1.0), tl = projectionMatrix * viewMatrix * vec4(tail, 1.0);
  vec4 me = aCorner.x < 0.5 ? h : tl;
  // as wide as the drop is near, between a hair and a pen stroke; what is too thin to draw is drawn fainter instead
  vec2 d = (h.xy / max(h.w, 1e-3) - tl.xy / max(tl.w, 1e-3)) * uRes;
  float L = length(d); d = L > 1e-4 ? d / L : vec2(0.0, 1.0);
  float px = (0.0035 + big * 0.0035) * projectionMatrix[1][1] * uRes.y * 0.5 / max(h.w, 0.1), w = clamp(px, 0.9, 2.2);
  me.xy += vec2(-d.y, d.x) * aCorner.y * (2.0 * w / uRes) * me.w;
  // coloured as the lit air it falls through; it glints where the torch or the lightning catches it
  float on = step(aSeed.w, uRain) * step(uRoof.z, distance(p.xz, uRoof.xy));
  float dt = distance(p, uTorch), dc = distance(p, c);
  float glint = 0.9 / (1.0 + dt * dt * 0.25) + uFlash * 0.6;
  vC = uAir * 1.4 + 0.02 + vec3(0.6, 0.5, 0.36) * glint;
  vA = on * (0.62 + glint * 0.3) * mix(0.72, 1.0, clamp(px / 0.9, 0.0, 1.0)) * smoothstep(1.0, 2.6, dc) * (1.0 - smoothstep(10.5, 15.0, dc));
  vS = aCorner.y; vT = aCorner.x;
  gl_Position = me;
  if (on < 0.5 || h.w < 0.1 || tl.w < 0.1) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const RAIN_F = /* glsl */`
varying float vA, vS, vT; varying vec3 vC;
void main(){ float e = abs(vS) / (1.0 - vT * 0.7); gl_FragColor = vec4(vC, vA * (1.0 - smoothstep(0.4, 1.0, e)) * (1.0 - vT * 0.8)); }
`;
// where the drops come down: on the ground a little crown of spray thrown up, on water a ring going out
const SPLASH_V = /* glsl */`
attribute vec4 aSpot; attribute vec2 aCorner; attribute float aWater;
uniform float uTime; uniform vec3 uTorch, uAir; uniform float uFlash;
varying vec2 vU; varying float vK, vA, vW; varying vec3 vC;
void main(){
  float k = (uTime - aSpot.w) / mix(0.2, 0.55, aWater);
  vec3 p = aSpot.xyz, r = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
  if (aWater > 0.5) p += vec3(aCorner.x * 0.16, 0.012, aCorner.y * 0.16);
  else p += r * aCorner.x * 0.085 + vec3(0.0, (aCorner.y * 0.5 + 0.5) * 0.11, 0.0);
  float dc = distance(p, cameraPosition), dt = distance(p, uTorch), glint = 0.8 / (1.0 + dt * dt * 0.25) + uFlash * 0.6;
  vU = aCorner; vK = k; vW = aWater; vC = uAir * 1.45 + 0.03 + vec3(0.6, 0.5, 0.36) * glint;
  // (soft: any brighter and the ink rings each one into a bubble)
  vA = (0.3 + glint * 0.2) * (1.0 - k) * (1.0 - smoothstep(8.0, 12.0, dc));
  gl_Position = k < 0.0 || k > 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;
const SPLASH_F = /* glsl */`
varying vec2 vU; varying float vK, vA, vW; varying vec3 vC;
void main(){
  float a;
  if (vW > 0.5) { float r = length(vU), R = 0.15 + vK * 0.75; a = 1.0 - smoothstep(0.05, 0.14, abs(r - R)); }
  else {
    // four droplets on their arcs, out and up and down again
    float x = abs(vU.x), y = vU.y * 0.5 + 0.5; a = 0.0;
    for (int i = 0; i < 2; i++) { float s = i == 0 ? 0.85 : 0.35, u = i == 0 ? 0.55 : 0.95; vec2 q = vec2(s * (0.15 + 0.85 * vK), u * 4.0 * (vK * 0.8 + 0.1) * (1.0 - (vK * 0.8 + 0.1))); a = max(a, 1.0 - smoothstep(0.08, 0.17, length((vec2(x, y) - q) * vec2(1.0, 1.25)))); }
  }
  if (a * vA < 0.02) discard;
  gl_FragColor = vec4(vC, a * vA);
}
`;
// hail: the rain's own box, but stones, white, thick and falling faster than any rain (game/hail.js has those that land by you)
const HAIL_V = RAIN_V.replace('13.0 + big * 9.0', '18.0 + big * 9.0').replace('(0.03 + aSeed.x * 0.014)', '(0.011 + aSeed.x * 0.005)').replace('(0.0035 + big * 0.0035)', '(0.009 + big * 0.014)').replace('clamp(px, 0.9, 2.2)', 'clamp(px, 1.1, 5.0)')
  .replace('vC = uAir * 1.4 + 0.02 + vec3(0.6, 0.5, 0.36) * glint;', 'vC = uAir * 1.9 + 0.05 + vec3(0.6, 0.58, 0.55) * glint;');
const SPLASHES = 260;
// (blended over the picture but not into its alpha, which marks what is water: post.js)
const RAIN_BLEND = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };

const SNOW_V = /* glsl */`
attribute vec4 aSeed;
uniform float uTime, uSnowFall; uniform vec2 uWind, uWindOff; uniform vec3 uTorch; uniform vec4 uRoof; uniform float uDay;
varying float vB;
void main(){
  vec3 box = vec3(36.0, 20.0, 36.0);
  vec3 p = aSeed.xyz * box;
  float sp = 1.3 + aSeed.w * 0.9;
  p.y -= uTime * sp;
  p.xz += uWindOff * (2.0 + aSeed.w) + vec2(sin(uTime * 0.9 + aSeed.x * 40.0), cos(uTime * 0.7 + aSeed.z * 30.0)) * 0.6;
  vec3 c = cameraPosition;
  p = mod(p - c + box * 0.5, box) + c - box * 0.5;
  float on = step(aSeed.w, uSnowFall) * step(uRoof.z, distance(p.xz, uRoof.xy));
  float dt = distance(p, uTorch);
  vB = (0.12 + uDay * 0.9 + 2.5 / (1.0 + dt * dt * 0.1)) * on;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // a flake right at your face is a blur you don't focus on: fade the nearest out, cap their size
  // (the flakes are opaque: dropped, not dimmed, or they'd turn to dark spots)
  float nearF = smoothstep(0.6, 1.6, -mv.z);
  // wet flakes clump to a centimetre or two: a few pixels at a few metres, not coins
  gl_PointSize = on * clamp((1.2 + aSeed.w * 1.8) * 10.0 / max(0.5, -mv.z), 1.5, 8.0); // (capped: bigger, the ink rings them into bubbles)
  if (on < 0.5 || nearF < 0.5 + 0.4 * fract(aSeed.x * 37.0)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const SNOW_F = /* glsl */`
varying float vB;
void main(){ vec2 c = gl_PointCoord - 0.5; if (dot(c, c) > 0.25) discard; gl_FragColor = vec4(vec3(0.85, 0.85, 0.82) * vB, 1.0); }
`;

// A blizzard's snow does not fall, it goes by: drawn out along the wind, thick in the gusts
const BLOW_V = /* glsl */`
attribute vec4 aSeed; attribute vec2 aCorner;
uniform float uBlow, uDay; uniform vec2 uWind, uWindOff; uniform vec3 uTorch; uniform vec4 uRoof; uniform float uTime;
varying vec2 vU; varying float vA; varying vec3 vC;
void main(){
  vec3 box = vec3(30.0, 13.0, 30.0), c = cameraPosition;
  float k = 3.0 + aSeed.w, sp = 1.1 + aSeed.w;
  vec3 p = aSeed.xyz * box; p.y -= uTime * sp; p.xz += uWindOff * k;
  p.y += sin(p.x * 0.35 + aSeed.w * 20.0) * 0.5; // (over the lie of the air, not on rails)
  p = mod(p - c + box * 0.5, box) + c - box * 0.5;
  vec3 v = vec3(uWind.x * k, -sp, uWind.y * k); float l = length(v);
  vec3 d = v / max(l, 0.01), side = normalize(cross(d, p - c) + 1e-5);
  float far = distance(p, c), len = clamp(l * 0.028, 0.03, 0.42);
  p += d * aCorner.y * len + side * aCorner.x * (0.008 + far * 0.0009);
  vU = aCorner; float dt = distance(p, uTorch);
  vC = vec3(0.9, 0.92, 0.95) * min(1.0, 0.1 + uDay * 0.85 + 1.6 / (1.0 + dt * dt * 0.12));
  float on = step(aSeed.w * 0.97 + 0.02, uBlow) * step(uRoof.z, distance(p.xz, uRoof.xy));
  vA = on * smoothstep(0.7, 2.2, far) * (1.0 - smoothstep(10.0, 15.0, far)) * 0.9;
  gl_Position = vA < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;
const BLOW_F = /* glsl */`
varying vec2 vU; varying float vA; varying vec3 vC;
void main(){ float a = vA * (1.0 - vU.x * vU.x) * (1.0 - vU.y * vU.y); if (a < 0.03) discard; gl_FragColor = vec4(vC, a); }
`;
const BLOWN = 9000;

const SEASON_NAMES = ['spring', 'summer', 'autumn', 'winter'], SEASON_DAYS = 6;
const SEASONS = {
  spring: { mean: 10, amp: 6, daylight: 12.8, rainBias: 0.25, snowLikely: 0.15, dry: 0.6, leaf: [0.95, 1.18, 0.78] },
  summer: { mean: 22, amp: 6, daylight: 14.5, rainBias: 0.2, snowLikely: 0, dry: 0.85, leaf: [0.85, 1.0, 0.78] },
  autumn: { mean: 9, amp: 7, daylight: 11, rainBias: 0.12, snowLikely: 0.2, dry: 1.0, leaf: [1.55, 1.05, 0.5] },
  winter: { mean: -4, amp: 5, daylight: 9.6, rainBias: 0.15, snowLikely: 0.9, dry: 0.35, leaf: [0.9, 0.78, 0.6] },
};

export class Environment {
  constructor(game) {
    this.game = game;
    const scene = game.scene;
    this.time = 0.3;
    this.day = 1;
    this.season = 'autumn';
    this.S = { ...SEASONS.autumn }; this.year = 2.5;
    this.front = 0;          // slow temperature swing from passing weather fronts (°C)
    this.rainAccum = 0;
    this.dryness = 0.6;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x443322, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    // (on the mask layer too: the ink's mask pass sees the same lights as the scene, or three takes the lights
    // as changed twice a frame and works out every lit material's program again: post.js)
    this.hemi.layers.enable(MASK_LAYER); this.sun.layers.enable(MASK_LAYER);
    scene.add(this.hemi, this.sun, this.sun.target);
    scene.fog = new THREE.FogExp2(0x000000, 0.02);

    this.skyU = {
      uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
      uStars: { value: 0 }, uTime: G.uTime, uStorm: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(0.3, 0.6, -0.7).normalize() }, uMoon: { value: 1 }, uMoonPhase: { value: 0.5 },
      uSunDir: { value: new THREE.Vector3() }, uSun: { value: 0 }, uSunCol: { value: new THREE.Color(1, 0.7, 0.35) },
      uCloudLit: { value: new THREE.Color() }, uCloudDark: { value: new THREE.Color() }, uDusk: { value: 0 }, uCirrus: { value: 0 }, uHalo: { value: 0 }, uBow: { value: 0 },
      uCloudK: G.uCloudK, uCloudAlt: G.uCloudAlt,
    };
    this.sunField = new SunField(); this.snow = new SnowField(); this.snow.env = this;
    this.lightDir = new THREE.Vector3(0.3, 0.8, 0.3);
    this.shadowReach = 0; this.shadowEvery = 2; this.shadowTick = 0;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(600, 24, 12),
      new THREE.ShaderMaterial({ vertexShader: SKY_V, fragmentShader: SKY_F, uniforms: this.skyU, side: THREE.BackSide, depthWrite: false, fog: false }));
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    // rain: a stroke per drop (two triangles: head and tail, either side)
    const N = 7500;
    const seed = new Float32Array(N * 4 * 4), corner = new Float32Array(N * 4 * 2), idx = new Uint32Array(N * 6);
    for (let i = 0; i < N; i++) {
      const a = Math.random(), b = Math.random(), c = Math.random(), d = Math.random();
      for (let k = 0; k < 4; k++) { seed.set([a, b, c, d], (i * 4 + k) * 4); corner.set([k >> 1, (k & 1) ? 1 : -1], (i * 4 + k) * 2); }
      idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 4 * 3), 3));
    rg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    rg.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
    rg.setIndex(new THREE.BufferAttribute(idx, 1));
    this.rainU = { uTime: G.uTime, uRain: { value: 0 }, uWind: G.uWind, uWindOff: G.uWindOff, uTorch: { value: new THREE.Vector3() }, uFlash: { value: 0 }, uAir: { value: new THREE.Color() }, uRes: { value: new THREE.Vector2(1, 1) }, uRoof: { value: new THREE.Vector4(0, 0, -1, 0) } };
    this.rain = new THREE.Mesh(rg, new THREE.ShaderMaterial({ vertexShader: RAIN_V, fragmentShader: RAIN_F, uniforms: this.rainU, ...RAIN_BLEND }));
    this.rain.frustumCulled = false;
    scene.add(this.rain);
    this.hailU = { ...this.rainU, uRain: { value: 0 } };
    this.hailM = new THREE.Mesh(rg, new THREE.ShaderMaterial({ vertexShader: HAIL_V, fragmentShader: RAIN_F, uniforms: this.hailU, ...RAIN_BLEND })); this.hailM.frustumCulled = false; scene.add(this.hailM);
    {
      const g = new THREE.BufferGeometry(), at = (name, k) => { const a = new THREE.BufferAttribute(new Float32Array(SPLASHES * 4 * k), k); g.setAttribute(name, a); return a; };
      at('position', 3); const co = at('aCorner', 2), id = []; this.spSpot = at('aSpot', 4); this.spWater = at('aWater', 1); this.spSpot.array.fill(-99);
      this.spSpot.setUsage(THREE.DynamicDrawUsage); this.spWater.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < SPLASHES; i++) { const v = i * 4; co.array.set([-1, -1, 1, -1, -1, 1, 1, 1], v * 2); id.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); }
      g.setIndex(id);
      this.splash = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: SPLASH_V, fragmentShader: SPLASH_F, uniforms: this.rainU, ...RAIN_BLEND }));
      this.splash.frustumCulled = false; scene.add(this.splash); this.spNext = 0; this.spDue = 0;
    }
    // snowfall
    const SN = 20000;
    const ss = new Float32Array(SN * 4);
    for (let i = 0; i < SN * 4; i++) ss[i] = Math.random();
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SN * 3), 3));
    sg.setAttribute('aSeed', new THREE.BufferAttribute(ss, 4));
    this.snowU = { uTime: G.uTime, uSnowFall: { value: 0 }, uWind: G.uWind, uWindOff: G.uWindOff, uTorch: this.rainU.uTorch, uRoof: { value: new THREE.Vector4(0, 0, -1, 0) }, uDay: { value: 1 } };
    this.snowPts = new THREE.Points(sg, new THREE.ShaderMaterial({ vertexShader: SNOW_V, fragmentShader: SNOW_F, uniforms: this.snowU, depthWrite: false, transparent: true }));
    this.snowPts.frustumCulled = false;
    scene.add(this.snowPts);
    {
      const g = new THREE.BufferGeometry(), se = new Float32Array(BLOWN * 16), co = new Float32Array(BLOWN * 8), id = [];
      for (let i = 0; i < BLOWN; i++) { const q = [Math.random(), Math.random(), Math.random(), Math.random()], v = i * 4; for (let c = 0; c < 4; c++) se.set(q, (v + c) * 4); co.set([-1, -1, 1, -1, -1, 1, 1, 1], v * 2); id.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); }
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BLOWN * 12), 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(se, 4)); g.setAttribute('aCorner', new THREE.BufferAttribute(co, 2)); g.setIndex(id);
      this.snowU.uBlow = { value: 0 };
      this.blown = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: BLOW_V, fragmentShader: BLOW_F, uniforms: this.snowU, ...RAIN_BLEND }));
      this.blown.frustumCulled = false; scene.add(this.blown);
    }

    // thunderheads on the horizon: towering cumulus with an anvil and a rain shaft beneath,
    // built upwind on convective afternoons and ahead of a cold front
    this.cells = [];
    const CELL_V = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
    const CELL_F = `uniform float uOn, uSeed, uTime, uDay; uniform vec3 uLit;
      varying vec2 vUv;
      float h21(vec2 p){ p = fract(mod(p, 289.0)*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ return vn(p) * 0.5 + vn(p * 2.1) * 0.27 + vn(p * 4.3) * 0.15 + vn(p * 8.7) * 0.08; }
      void main(){
        vec2 p = vUv; float x = p.x - 0.5, y = p.y;
        float base = 0.3;
        float n = fbm(vec2(p.x * 7.0 + uSeed, p.y * 7.0 - uTime * 0.003));
        // a cauliflower tower of billows, each a little offset, sheared downwind with height
        float cloud = 0.0;
        for (int k = 0; k < 8; k++) {
          float fk = float(k);
          vec2 c = vec2(sin(fk * 2.3 + uSeed) * 0.05 + (fk * 0.075) * 0.1, base + 0.04 + fk * 0.068);
          float r = 0.12 + 0.03 * sin(fk * 1.7 + uSeed) - fk * 0.004;
          cloud = max(cloud, smoothstep(r + 0.015, r - 0.03, length((p - vec2(0.5, 0.0) - c) * vec2(1.0, 1.15)) + (n - 0.5) * 0.09));
        }
        // the anvil: an ice cloud spreading under the tropopause, long and soft, thinning at the ends
        vec2 ad = (p - vec2(0.56, 0.86)) / vec2(0.42, 0.055);
        cloud = max(cloud, smoothstep(1.05, 0.7, length(ad) + (n - 0.5) * 0.5) * 0.9);
        cloud *= step(base, y);
        // the rain shaft under the base
        float shaft = step(y, base) * smoothstep(0.0, 0.08, y) * smoothstep(0.16, 0.05, abs(x - 0.03 + (base - y) * 0.15)) * (0.55 + 0.45 * vn(vec2(p.x * 40.0, p.y * 3.0 + uTime * 0.05)));
        float a = max(cloud, shaft * 0.55) * uOn;
        if (a < 0.02) discard;
        vec3 lit = mix(vec3(0.38, 0.35, 0.32), uLit * 0.92, smoothstep(base, 0.9, y) * (0.45 + n * 0.55)) * mix(0.35, 1.0, uDay);
        vec3 col = mix(lit, vec3(0.3, 0.29, 0.28) * mix(0.35, 1.0, uDay), shaft * (1.0 - cloud));
        gl_FragColor = vec4(col, a);
      }`;
    for (let i = 0; i < 3; i++) {
      const u = { uOn: { value: 0 }, uSeed: { value: i * 3.7 + 1 }, uTime: G.uTime, uDay: { value: 1 }, uLit: { value: new THREE.Color(1, 0.9, 0.75) } };
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: CELL_V, fragmentShader: CELL_F, uniforms: u, transparent: true, depthWrite: false, fog: false }));
      m.renderOrder = -9; m.frustumCulled = false; m.visible = false;
      scene.add(m);
      this.cells.push({ m, u, off: (i - 1) * 0.5 + (Math.random() - 0.5) * 0.3, dist: 780 + i * 40 });
    }
    this.boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.8, 2.4), fog: false });
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), this.boltMat);
    this.bolt.visible = false;
    this.bolt.frustumCulled = false;
    scene.add(this.bolt);

    // the range's rain and storm (region), and how much of them there is where you are (here: rainfield.js). What everything
    // near you reads is weather, and setting that sets the range's so that it comes out so here
    const region = this.region = { rain: 0, storm: 0 }, here = this.here = { rain: 1, storm: 1 }, own = (k) => ({ enumerable: true, get: () => region[k] * here[k], set: (v) => { region[k] = here[k] > 0.05 ? v / here[k] : v; } });
    this.rainField = new RainField(HALF); this.moved = { fast: 0, slow: 0, bare: 0 }; this.melting = 0;
    this.weather = Object.defineProperties({ wind: 0.2, cloud: 0.3, fog: 0, fury: 0, hail: 0 }, { rain: own('rain'), storm: own('storm') });
    this.target = { rain: 0, wind: 0.2, storm: 0, cloud: 0.3, fog: 0, fury: 0, hail: 0 };
    this.load = 0;     // the weight of ice on every limb and wire, 1 = about an inch of it all round (game/icestorm.js)
    this.hailLie = 0;  // how much of the ground hail has whitened
    this.green = 0;    // the light under a storm with hail or worse in it
    this.drift = { x: 0, z: 1, amt: 0 }; // what the wind has banked in the lee of things, m, and the way it was blowing (game/snowdrifts.js)
    this.kind = 'clear';
    this.nextWeather = 120;
    this.nextStrike = 6;
    this.flash = 0;
    this.flashSeq = [];
    this.windAngle = Math.random() * 6.28;
    this.indoor = false; this.airy = null; // (airy: the open-sided room you are in, main.js)
    this.underground = false;
    this.c = { fog: new THREE.Color(), top: new THREE.Color(), hor: new THREE.Color() };
  }

  // The year turns while you walk: six days to a season. `year` runs 0..4 from the first day of spring;
  // the season's figures (warmth, day length, how wet, the leaves' green) are the neighbouring seasons'
  // blended by how far between their middles the day stands, so October's days shorten and cool toward
  // winter's instead of stepping there. The woods keep the calendar: leaf-out through the first weeks of
  // spring, the dogwood's and the laurel's flowering, the turn (tree by tree, each in its own week), the
  // fall of the leaf, and bare twigs till spring.
  setSeason(name, frac = 0.5) { this.year = SEASON_NAMES.indexOf(name) + frac; this.season = null; this.turnYear(0); }
  turnYear(dt) {
    if (this.holdYear) dt = 0; // (tools: a season held still)
    const y0 = this.year, y = this.year = (this.year + dt / (DAY_SECONDS * SEASON_DAYS)) % 4;
    if (dt > 0 && y < y0) this.yearN = (this.yearN || 0) + 1; // (a new spring: the count the oaks' mast goes by)
    const p = (y + 3.5) % 4, a = Math.floor(p), t = smoothstep(0, 1, p - a), A = SEASONS[SEASON_NAMES[a]], B = SEASONS[SEASON_NAMES[(a + 1) % 4]], S = this.S;
    for (const k of ['mean', 'amp', 'daylight', 'rainBias', 'snowLikely', 'dry']) S[k] = lerp(A[k], B[k], t);
    G.uLeafTint.value.set(lerp(A.leaf[0], B.leaf[0], t), lerp(A.leaf[1], B.leaf[1], t), lerp(A.leaf[2], B.leaf[2], t));
    const bump = (a, b, c, d) => smoothstep(a, b, y) * (1 - smoothstep(c, d, y));
    // dogwood and laurel flower in spring, rhododendron in early summer
    G.uBloom.value.set(bump(0.2, 0.4, 0.85, 1.05), bump(0.95, 1.1, 1.6, 1.8));
    G.uAutumn.value = bump(1.9, 2.4, 3.6, 3.9);
    G.uBare.value = y < 2 ? 1 - smoothstep(0.05, 0.5, y) : smoothstep(2.7, 3.05, y);
    const name = SEASON_NAMES[Math.floor(y)];
    if (name !== this.season) { const was = this.season; this.season = name; if (was && dt > 0) this.game.onSeason?.(name); }
  }

  get sunrise() { return 0.5 - this.S.daylight / 48; }
  get sunset() { return 0.5 + this.S.daylight / 48; }
  get isNight() { return this.time < this.sunrise - 0.012 || this.time > this.sunset + 0.012; }
  get dayFactor() { return smoothstep(this.sunrise - 0.03, this.sunrise + 0.03, this.time) * (1 - smoothstep(this.sunset - 0.03, this.sunset + 0.03, this.time)); }
  get clock() {
    const hrs = (this.time * 24 + 24) % 24;
    const h = Math.floor(hrs), m = Math.floor((hrs - h) * 60 / 15) * 15;
    return `${((h + 11) % 12) + 1}:${m.toString().padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  }

  // air temperature (°C) at an altitude, right now
  tempAt(y) {
    const diurnal = Math.cos((this.time - 0.6) * Math.PI * 2) * this.S.amp;
    const W_ = this.weather;
    const lo = W ? W.lo : 0;
    // clear, calm nights: cold air drains off the ridges and pools in the hollows, so the valley
    // floor is colder than the slopes above it (the thermal belt)
    const calm = (1 - smoothstep(0.15, 0.45, W_.wind)) * (1 - smoothstep(0.2, 0.7, W_.cloud)) * (1 - this.dayFactor);
    const inversion = calm * 5 * (1 - smoothstep(0, 90, y - lo));
    return this.S.mean + diurnal + this.front - W_.rain * 2 - W_.storm * 2 - W_.cloud * (this.dayFactor > 0.5 ? 2 : -1.5) - (y - lo) * 0.012 - inversion;
  }
  get valleyTemp() { return this.tempAt(W ? W.lo : 0); }
  // how much of the range lies under snow (0..1); set, it is laid as a winter leaves it. At a place: snowAt (0..1),
  // and how deep, snowDepth (1 = 40 cm)
  get snowCover() { return this.snow.mean; }
  set snowCover(v) { this.snow.seed(v); }
  snowAt(x, z) { return Math.min(1, this.snow.at(x, z)); }
  snowDepth(x, z) { return this.snow.at(x, z); }
  // the rain at a place (weather.rain is what falls where you are), and how dry the ground is there: a cloudburst wets the hollow it falls on
  rainAt(x, z) { return this.region.rain * this.rainField.read(this.rainField.m, x, z); }
  drynessAt(x, z) { const H = this.game?.runoff?.hydro, d = this.dryness ?? 0.6; return H ? clamp(d - this.rainField.read(H.da, x, z) * 0.18, 0.05, Math.max(d, S_DRY(this))) : d; }
  // how much of a blizzard it is, 0..1: thick snow in a hard wind (and, blind, the air it leaves you to see through: fog density)
  get blizzard() { const W_ = this.weather; return this.precipSnow ? clamp(W_.rain * 1.3, 0, 1) * smoothstep(0.45, 1.05, W_.wind) : 0; }
  // thick snow or rain in the air of a great storm, over and above any other
  get snowAir() { return this.precipSnow ? this.weather.rain * 0.022 + this.blizzard * (0.012 + 0.045 * clamp(this.gust || 0, 0, 1)) * (1 + this.weather.fury) : 0; }
  get snowing() { return this.weather.rain > 0.05 && this.precipSnow; }

  // an ice storm: hours of rain that freezes where it lands. The warm front's, held just under freezing at the ground; or called down
  get icing() { return this.nextWeather > 0 ? !!this.iceHeld : !!this.syn?.icy && this.syn.phase === 'warmfront'; }
  // how hard it is hailing where you are, 0..1
  get hailing() { return this.precipSnow || this.weather.hail < 0.02 ? 0 : this.weather.hail * clamp((this.here.rain - 0.15) * 1.6, 0, 1); }

  setWeatherTarget(kind) {
    const T = this.target; T.fury = T.hail = 0; this.iceHeld = kind === 'icestorm';
    if (kind === 'icestorm') { Object.assign(T, { rain: 1, wind: 0.14, storm: 0, cloud: 1, fog: 0.25 }); kind = 'rain'; }
    if (kind === 'hail') { Object.assign(T, { rain: 0.6, wind: 0.75, storm: 1, cloud: 1, fog: 0.1, hail: 1 }); kind = 'storm'; }
    if (kind === 'clear') Object.assign(T, { rain: 0, wind: 0.15, storm: 0, cloud: 0.15, fog: 0 });
    if (kind === 'fog') Object.assign(T, { rain: 0, wind: 0.05, storm: 0, cloud: 0.6, fog: 1 });
    if (kind === 'overcast') Object.assign(T, { rain: 0, wind: 0.35, storm: 0, cloud: 0.7, fog: 0.05 });
    if (kind === 'rain') Object.assign(T, { rain: 0.55, wind: 0.45, storm: 0, cloud: 0.9, fog: 0.3 });
    if (kind === 'storm') Object.assign(T, { rain: 1, wind: 1, storm: 1, cloud: 1, fog: 0.2 });
    if (kind === 'blizzard') Object.assign(T, { rain: 1, wind: 1.2, storm: 0, cloud: 1, fog: 0.9 });
    if (kind === 'drystorm') Object.assign(T, { rain: 0.08, wind: 0.9, storm: 1, cloud: 0.85, fog: 0 });
    // (the great ones, whole: what a front works up to by stages, below)
    if (kind === 'whiteout') { Object.assign(T, { rain: 1.5, wind: 2, storm: 0, cloud: 1, fog: 0.4, fury: 1 }); kind = 'blizzard'; }
    if (kind === 'tempest') { Object.assign(T, { rain: 1.5, wind: 2, storm: 1, cloud: 1, fog: 0.15, fury: 1 }); kind = 'storm'; }
    this.kind = kind;
  }

  // How bad the next front will be, settled while the sky is still fair. Most are the ordinary run of weather; now and then
  // one is a great storm (great, 0.45..1), and the longer since the last the likelier, so no long walk goes without.
  brew(sy, r = Math.random) {
    const quiet = this.quiet = (this.quiet || 0) + 1;
    sy.great = r() < 0.16 + 0.14 * (quiet - 1) ? 0.45 + 0.55 * r() : 0; sy.said = 0;
    // (and what else a great one has in it: in the cold, ice instead of snow; in the warm, hail, and now and then the worst thing there is)
    sy.ice = sy.hail = sy.twist = 0;
    if (sy.great) { this.quiet = 0; sy.ice = r() < 0.4 ? 1 : 0; sy.hail = r() < 0.7 ? 0.4 + 0.6 * r() : 0; sy.twist = sy.great > 0.55 && r() < 0.35 ? 1 : 0; }
    return sy;
  }

  // The sky a walk begins under: somewhere in the middle of the weather, not at the start of a fair spell. Mostly a front is on
  // its way and showing (late in the fair weather before it, or the prefront itself), its rain five to fifteen minutes' walk
  // off; one morning in seven the last one has just gone through, cold and gusty, with the creeks still up behind it.
  // By the world's seed (rnd), so the same mountains again have the same morning.
  begin(rnd) {
    const st = 0.6 + rnd() * 0.5;
    if (rnd() < 0.14) {
      this.syn = { phase: 'postfront', t: 60 + rnd() * 200, dur: 400 + rnd() * 400, strength: st };
      this.front = -4 * st; this.rainAccum = Math.max(this.rainAccum, 2); W.flood.fast = Math.max(W.flood.fast, 0.35); // (the small creeks: not the big river, over the johnboats on its banks)
    } else {
      const rainIn = 300 + rnd() * 600, pre = 300 + rnd() * 200; // (s: a prefront is as long as any other: synoptic, below)
      if (rainIn <= pre) this.syn = { phase: 'prefront', t: pre - rainIn, dur: pre, strength: st };
      else { const dur = 1300 + rnd() * 300; this.syn = { phase: 'fair', t: dur - (rainIn - pre), dur, strength: st, pre }; }
    }
    this.brew(this.syn, rnd); if (this.syn.phase === 'postfront') this.syn.great = 0;
    this.nextWeather = 0; this.synoptic(0);
    const T = this.target; for (const k of ['wind', 'cloud', 'fog']) this.weather[k] = T[k];
    this.region.rain = T.rain; this.region.storm = T.storm; this.windAngle = this.windDir;
  }
  // the weather as it stands, kept with the walk: a front on its way is still on its way when you come back to it
  toJSON() {
    const r = (v) => Math.round((v || 0) * 1000) / 1000, o = (q) => { const n = {}; for (const k in q) n[k] = typeof q[k] === 'number' ? r(q[k]) : q[k]; return n; };
    return { syn: this.syn ? o(this.syn) : null, w: { wind: r(this.weather.wind), cloud: r(this.weather.cloud), fog: r(this.weather.fog), fury: r(this.weather.fury), hail: r(this.weather.hail) }, load: r(this.load), hailLie: r(this.hailLie), iceHeld: this.iceHeld ? 1 : 0, quiet: this.quiet || 0, drift: o(this.drift), region: o(this.region), target: o(this.target), kind: this.kind, front: r(this.front), hold: r(this.nextWeather), angle: r(this.windAngle), dir: r(this.windDir ?? this.windAngle), glaze: r(this.glaze), frost: r(this.frost) };
  }
  fromJSON(d) {
    if (!d) return; // (a walk kept before the sky was)
    this.syn = d.syn ? { ...d.syn } : undefined; Object.assign(this.weather, d.w); Object.assign(this.region, d.region); Object.assign(this.target, d.target);
    this.kind = d.kind; this.quiet = d.quiet || 0; this.drift = d.drift ? { ...d.drift } : { x: 0, z: 1, amt: 0 }; this.weather.fury ||= 0; this.target.fury ||= 0; this.weather.hail ||= 0; this.target.hail ||= 0; this.load = d.load || 0; this.hailLie = d.hailLie || 0; this.iceHeld = !!d.iceHeld; this.front = d.front; this.nextWeather = d.hold; this.windAngle = d.angle; this.windDir = d.dir; this.glaze = d.glaze; this.frost = d.frost;
  }

  // ---- synoptic weather: fronts pass through on a cycle of a day or three. Each phase has
  // its sky, wind and temperature; a summer afternoon can boil up a thunderstorm on its own.
  // Events (main.js) can override for a while by calling setWeatherTarget + nextWeather.
  synoptic(dt) {
    const S = this.S, cold = this.valleyTemp < 1.5;
    let sy = this.syn;
    if (!sy) sy = this.syn = { phase: 'fair', t: 0, dur: 900 + Math.random() * 900 };
    sy.t += dt;
    if (sy.t > sy.dur) {
      const NEXT = { fair: 'prefront', prefront: 'warmfront', warmfront: 'coldfront', coldfront: 'postfront', postfront: 'fair' };
      sy.phase = NEXT[sy.phase];
      // some systems are weak and skip the steady rain; dry seasons get more fair weather
      const wintry = this.season === 'winter' || this.valleyTemp < 2;
      if (sy.phase === 'warmfront') sy.icy = sy.great && sy.ice && wintry ? 1 : 0; // (an ice storm is the warm front's: what follows it is not snow but a clear, still cold)
      if (sy.phase === 'warmfront' && !sy.icy && Math.random() < 0.35 * S.dry) sy.phase = 'coldfront';
      if (sy.phase === 'coldfront' && sy.icy) sy.phase = 'postfront'; else if (sy.phase === 'fair') sy.icy = 0;
      const DUR = { fair: [700, 1500 + S.dry * 900], prefront: [300, 500], warmfront: [300, 700], coldfront: [120, 240], postfront: [400, 800] }[sy.phase];
      // (winter's systems come closer together, and its cold fronts are the long ones: hours of snow on the wind, not a squall)
      if (wintry && sy.phase === 'fair') { DUR[0] = 350; DUR[1] = 900; } else if (wintry && sy.phase === 'coldfront') { DUR[0] = 300; DUR[1] = 560; }
      sy.t = 0; sy.dur = DUR[0] + Math.random() * (DUR[1] - DUR[0]);
      if (sy.phase === 'prefront' && sy.pre) { sy.dur = sy.pre; sy.pre = 0; } // (the first of a walk: begin)
      sy.strength = 0.5 + Math.random() * 0.6;
      if (sy.phase === 'fair') this.brew(sy);
      if (sy.great && sy.phase !== 'fair') { sy.strength = Math.max(1, sy.strength); if (sy.phase === 'coldfront') sy.dur *= 1 + sy.great * (wintry ? 0.5 : 1.3); if (sy.icy && sy.phase === 'warmfront') sy.dur = 650 + 550 * sy.great; }
    }
    const G_ = sy.great || 0;
    const f = sy.t / sy.dur, st = sy.strength ?? 0.8;
    const T = this.target; T.fury = T.hail = 0;
    let kind = 'clear', front = 0, windDir = this.windDir ?? 0;
    // compass bearings the wind blows FROM; uWind is the direction it blows toward
    const SW = Math.PI * 1.25, NW = Math.PI * 1.75, Wd = Math.PI * 1.5;
    if (sy.phase === 'fair') {
      Object.assign(T, { rain: 0, wind: 0.1 + 0.1 * Math.sin(f * 9), storm: 0, cloud: 0.12, fog: 0 });
      front = -1 + f * 2; windDir = Wd;
      // summer afternoons: cumulus building into a thunderstorm on a humid day
      const hr = this.time * 24;
      const conv = this.season === 'summer' || this.season === 'spring' ? smoothstep(12, 15, hr) * (1 - smoothstep(18.5, 21, hr)) : 0;
      if (conv > 0) {
        sy.humid ??= Math.random();
        T.cloud = 0.12 + conv * 0.55 * sy.humid;
        if (T.cloud > 0.45 && kind === 'clear') kind = 'overcast';
        if (sy.humid > 0.6) { const ts = smoothstep(0.3, 0.9, conv) * (sy.humid - 0.6) * 2.5; T.storm = ts; T.rain = ts * 0.8; T.wind = 0.15 + ts * 0.7; T.cloud = Math.max(T.cloud, ts); T.fury = ts * smoothstep(0.84, 1, sy.humid) * 0.8; T.wind += T.fury * 0.7; T.rain += T.fury * 0.4; T.hail = ts * smoothstep(0.88, 1, sy.humid) * 0.8; if (ts > 0.3) kind = this.precipSnow ? 'blizzard' : 'storm'; else if (T.rain > 0.12) kind = 'rain'; }
      } else sy.humid = undefined;
    } else if (sy.phase === 'prefront') {
      Object.assign(T, { rain: 0, wind: 0.2 + f * 0.35 * st, storm: 0, cloud: 0.25 + f * 0.6, fog: 0 });
      front = 1 + f * 3; windDir = SW; kind = f > 0.5 ? 'overcast' : 'clear';
      // (before a great one it goes the wrong way first: warm, and then dead still)
      if (G_) { front += G_ * 2 * f; T.cloud = Math.min(1, T.cloud + f * 0.3); T.wind *= 1 - 0.85 * smoothstep(0.5, 0.65, f) * (1 - smoothstep(0.92, 1, f)); }
    } else if (sy.phase === 'warmfront') {
      Object.assign(T, { rain: 0.35 + 0.35 * st, wind: 0.4 * st + 0.15, storm: 0, cloud: 0.95, fog: 0.35 });
      front = this.season === 'winter' ? 0.5 : 3; windDir = SW; kind = 'rain'; if (G_) { T.rain += 0.35 * G_ * f; T.wind += 0.35 * G_ * f; T.fury = G_ * 0.3 * f; } // (in winter mostly snow in the valleys too; a real thaw is the fair spell's)
      if (sy.icy) { Object.assign(T, { rain: (0.55 + 0.5 * G_) * smoothstep(0, 0.12, f), wind: 0.12, fog: 0.25, fury: 0 }); front = this.front - 1.5 - this.valleyTemp; }
    } else if (sy.phase === 'coldfront') {
      // the squall line: a burst of wind and rain (or snow), thunder in the warm months
      const sq = cold ? smoothstep(0, 0.2, f) * (1 - smoothstep(0.8, 1, f)) : Math.sin(Math.min(1, f * 1.2) * Math.PI);
      Object.assign(T, { rain: 0.5 + sq * 0.5, wind: cold ? 0.55 + sq * 0.75 * Math.max(0.7, st) : 0.5 + sq * 0.7 * st, storm: cold ? 0 : sq * st, cloud: 1, fog: 0.15 });
      front = lerp(this.season === 'winter' ? 0.5 : 3, -6 * st, f); windDir = lerp(SW, NW, smoothstep(0.3, 0.8, f)); kind = cold ? 'blizzard' : sq * st > 0.5 ? 'storm' : 'rain';
      if (G_) { // it does not come all at once: three steps up, a breath between them, each worse than the last, and then it holds
        const up = smoothstep(0.02, 0.14, f) * 0.35 + smoothstep(0.24, 0.34, f) * 0.3 + smoothstep(0.44, 0.54, f) * 0.35, lull = 0.3 * (Math.exp(-(((f - 0.21) / 0.03) ** 2)) + Math.exp(-(((f - 0.41) / 0.03) ** 2)));
        const F = T.fury = G_ * up * (1 - lull) * (1 - smoothstep(0.86, 1, f));
        T.rain += 0.6 * F; T.wind += 0.85 * F; front -= 7 * F;
        // (hail in two falls of it, between the worst of the rain; and when it has worked up to all it has, what may come down out of it: game/twister.js)
        if (!cold) { const bump = (a, b) => smoothstep(a, a + 0.02, f) * (1 - smoothstep(b - 0.03, b, f)); T.hail = (sy.hail || 0) * Math.min(1, bump(0.25, 0.38) * 0.7 + bump(0.57, 0.74)); if (T.hail > 0.1) T.rain *= 0.7;
          if (sy.twist === 1 && f > 0.52 && this.season !== 'winter') { sy.twist = 2; this.game.twister?.come(); } }
      }
    } else {
      // behind the front: clearing, gusty and cold out of the north-west; snow showers on the ridges
      Object.assign(T, { rain: cold ? Math.max(0, 0.3 - f * 0.5) : 0, wind: 0.7 * st * (1 - f * 0.6) + 0.15, storm: 0, cloud: 0.6 * (1 - f) + 0.1, fog: 0 });
      front = -6 * st * (1 - f * 0.7) - 5 * G_ * (1 - f); T.wind += 0.4 * G_ * (1 - f); windDir = NW; // (and a great one has the real cold behind it)
      kind = T.rain > 0.05 ? 'rain' : f < 0.4 ? 'overcast' : 'clear';
      if (sy.icy) { Object.assign(T, { rain: 0, wind: 0.1, cloud: 0.05 + 0.6 * (1 - smoothstep(0, 0.15, f)) }); front = this.front - 5 - this.valleyTemp; kind = f < 0.1 ? 'overcast' : 'clear'; } // (behind the ice: not a breath, and the sun on all of it)
    }
    if (this.game.twister?.on) { T.hail = 0; T.rain = Math.min(T.rain, 0.35); } // (under the back of the storm, where it comes down, there is hardly any rain)
    if (S.dry > 0.8 && sy.phase === 'coldfront' && st > 0.9 && Math.random() < dt * 0.01) T.rain *= 0.1; // a dry front: wind and lightning, little rain
    this.front += (front - this.front) * Math.min(1, dt * (sy.icy ? 0.15 : 0.009));
    this.windDir = windDir;
    this.kind = kind;
  }

  rollWeather() {
    const r = Math.random(), S = this.S, cold = this.valleyTemp < 2;
    let kind;
    if (r < 0.32 - S.rainBias * 0.4) kind = 'clear';
    else if (r < 0.45) kind = Math.random() < 0.5 ? 'overcast' : 'fog';
    else if (r < 0.75) kind = 'rain';
    else kind = cold ? 'blizzard' : (S.dry > 0.8 && Math.random() < 0.4 ? 'drystorm' : 'storm');
    if (cold && kind === 'storm') kind = 'blizzard';
    this.setWeatherTarget(kind);
    this.nextWeather = 120 + Math.random() * 200;
    return kind;
  }

  update(dt, player) {
    const g = this.game;
    this._ldt = dt;
    const prev = this.time;
    this.time += dt / DAY_SECONDS;
    this.turnYear(dt);
    if (this.time >= 1) { this.time -= 1; this.day++; }
    if (prev < this.sunrise && this.time >= this.sunrise) g.onDawn?.();
    if (prev < this.sunset && this.time >= this.sunset) g.onDusk?.();
    // an event holds the weather for a while; otherwise the fronts roll through
    if (this.nextWeather > 0) this.nextWeather -= dt;
    else { this.synoptic(dt); this.iceHeld = false; }
    if (this.iceHeld) this.front += (-1.5 - this.valleyTemp) * Math.min(1, dt * 0.2);
    const W_ = this.weather, T = this.target;
    // (a weather called down from the air comes in over seconds, not the minute or so it takes on its own: game/powers.js)
    const k = 1 - Math.exp(-dt * (this.rush > 0 ? 0.4 : 0.05));
    if (this.rush > 0) this.rush -= dt;
    const RG = this.region; for (const key of ['wind', 'cloud', 'fog', 'fury']) W_[key] += (T[key] - W_[key]) * k;
    for (const key of ['rain', 'storm']) RG[key] += (T[key] - RG[key]) * k;
    W_.hail += ((T.hail || 0) - W_.hail) * (1 - Math.exp(-dt * 0.25)); if (W_.hail < 0.002) W_.hail = 0; // (it starts all at once, and stops so)
    { const h = this.hailing, tw = this.game.twister; this.hailLie = clamp(this.hailLie + (h * 0.011 - (0.0009 + Math.max(0, this.tempAt(player.pos.y)) * 0.00012 + (h > 0.05 ? 0 : W_.rain * 0.002))) * dt, 0, 1); G.uHail.value = this.hailLie;
      const gr = tw?.on ? 1 : Math.max(W_.hail * 0.8, this.syn?.twist === 1 && this.syn.phase === 'coldfront' && !(this.nextWeather > 0) && W_.fury > 0.3 ? 0.8 : 0); this.green += (gr - this.green) * Math.min(1, dt * 0.15); }
    // where it falls: a warm afternoon's thunder in cells and nothing between them, a squall line patchily, a front's steady rain alike
    {
      const patchy = this.patchy ?? (T.storm > 0.1 && this.season !== 'winter' ? (this.syn?.phase === 'coldfront' && !(this.nextWeather > 0) ? 0.45 : this.nextWeather > 0 ? 0.5 : 0.92) : 0);
      this.rainField.update(dt, patchy, RG.storm, -Math.sin(this.windAngle), Math.cos(this.windAngle), player.pos.x, player.pos.z);
      const h = this.rainField.at(player.pos.x, player.pos.z), p = this.rainField.patch, q = Math.min(1, dt * 0.5) || 1; this.here.rain += (h - this.here.rain) * q; this.here.storm += ((p > 0.001 ? Math.min(1, 1 - p + p * this.rainField.cover(player.pos.x, player.pos.z)) : 1) - this.here.storm) * q;
    }
    // wind: veers with the system, wanders a little, and comes in gusts
    const want = (this.windDir ?? this.windAngle) + Math.sin(g.time * 0.03) * 0.25;
    this.windAngle += Math.atan2(Math.sin(want - this.windAngle), Math.cos(want - this.windAngle)) * Math.min(1, dt * 0.02);
    this.gustT = (this.gustT || 0) - dt;
    if (this.gustT <= 0) { this.gustT = 2 + Math.random() * 6 * Math.max(0.15, 1.2 - W_.wind); this.gustTo = Math.min(1.4, Math.random() * (0.3 + W_.wind * 0.9) + W_.fury * 0.3); }
    this.gust = (this.gust || 0) + ((this.gustTo || 0) - (this.gust || 0)) * Math.min(1, dt * 1.5);
    this.gustTo *= Math.exp(-dt * 0.6);
    const ws = 0.15 + Math.min(1.2, W_.wind) * 1.9 * (1 + Math.min(1, this.gust) * 0.8) + Math.max(0, W_.wind - 1.2) * (0.8 + this.gust); // (past a full gale the woods are bent about as far as they go)
    this.windSpeed = ws;
    // a hard gust in the woods: somewhere a limb lets go, or a dead tree goes over
    if (ws > 2.5 && this.gust > 0.6 && !this.underground && Math.random() < dt * 0.03) this.game.audio?.crash?.();
    // windAngle is the bearing the wind blows FROM (0 = north); uWind points where it blows to
    // what the country makes of it (game/terrainwind.js): squeezed over the ridges, turned along the hollows, the valley's own
    // breath on a still day, a fire's draught. What moves the leaves and carries your scent is the wind where you are
    const wx = -Math.sin(this.windAngle), wz = Math.cos(this.windAngle); (this.airWind ||= new THREE.Vector2()).set(wx * ws, wz * ws);
    if (W.H && this.airOf !== W.H) { this.airOf = W.H; this.air = new TerrainWind(W.H, GRID, CELL); this.rainField.lift = this.air.lift; }
    if (this.air) {
      const el = this.sunY ?? 0, still = (1 - smoothstep(0.15, 0.6, W_.wind)) * (1 - W_.cloud * 0.7) * (1 - Math.min(1, W_.rain * 3));
      this.sunLag = (this.sunLag ?? el) + (el - (this.sunLag ?? el)) * Math.min(1, dt / 45); // (the slopes take an hour or so to warm, and to cool)
      this.air.update(dt, wx, wz, ws, clamp(this.sunLag * 1.6, 0, 1), clamp(-this.sunLag * 3 + 0.1, 0, 1), still, g.fire?.burning);
      const L = this.air.at(player.pos.x, player.pos.z), q = Math.min(1, dt * 1.5) || 1; G.uWind.value.x += (L.x - G.uWind.value.x) * q; G.uWind.value.y += (L.z - G.uWind.value.y) * q; this.airK = clamp(L.k, 0.3, 2.2);
    } else G.uWind.value.copy(this.airWind);
    G.uWindOff.value.addScaledVector(G.uWind.value, dt);
    if (G.uWindOff.value.lengthSq() > 1e8) G.uWindOff.value.set(0, 0);

    // precipitation type, snow cover, wet surfaces
    const tp = this.tempAt(player.pos.y);
    // snow when it's cold enough all the way down; freezing rain when a warm layer aloft melts it
    // and the ground is still below freezing (warm-front overrunning in winter)
    this.precipSnow = tp < 0.8 && !this.icing && !(this.syn?.phase === 'warmfront' && tp > -3.5 && this.season === 'winter' && (this.syn.strength ?? 0) > 0.75);
    const snowing = this.precipSnow && W_.rain > 0.05;
    const tv = this.valleyTemp;
    this.snow.update(dt); // (each place its own: snowfield.js)
    { // what it blows sticks to what faces it, and lets go in the days after, sooner in a thaw
      const Z = G.uPlaster.value, b = this.blizzard, w = this.airWind, l = w ? w.length() : 0;
      if (b > 0.15 && l > 0.1) { const q = Math.min(1, dt * 0.02); Z.x += (-w.x / l - Z.x) * (Z.z < 0.02 ? 1 : q); Z.y += (-w.y / l - Z.y) * (Z.z < 0.02 ? 1 : q); }
      // (and it banks: knee deep in a common blizzard, over the door in a great one; it settles, and goes in a thaw)
      const R = this.drift, gain = b > 0.15 ? b * (0.0013 + 0.0052 * W_.fury) * dt : 0; if (gain && l > 0.1) { const q = R.amt < 0.05 ? 1 : Math.min(1, gain / (R.amt + gain) * 1.5), nx = R.x + (w.x / l - R.x) * q, nz = R.z + (w.y / l - R.z) * q, m = Math.hypot(nx, nz) || 1; R.x = nx / m; R.z = nz / m; }
      R.fell = (R.fell || 0) + b * dt;
      R.amt = clamp(R.amt + gain - (0.00002 + Math.max(0, tv - 0.5) * 0.00022) * dt, 0, 2.1);
      Z.z = clamp(Z.z + (b * 0.011 - (tp > 0.5 ? 0.004 : 0.0006)) * dt, 0, 1);
    }
    // ice: grows with freezing degree-time, melts with warmth and rain (cm on still water)
    const ice = this.ice ?? 0, all = RG.rain * this.rainField.mean(); // (the range's rain: ice, glaze and frost are kept for the whole of it)
    if (tv < 0) this.ice = Math.min(40, ice - tv * dt * 0.0006);
    else this.ice = Math.max(0, ice - (tv * 0.0012 + all * 0.002) * dt);
    G.uIce.value = this.ice / 10;
    W.ice = this.ice;
    G.uWet.value += ((W_.rain > 0.1 && !snowing ? W_.rain : 0) - G.uWet.value) * dt * 0.05;
    // freezing rain: rain falling through a warm layer aloft onto ground below freezing glazes
    // everything it touches (the classic Appalachian ice storm). It breaks limbs and coats the ground.
    const freezing = all > 0.15 && tv < 0.3 && tv > -4 && !snowing ? all : 0;
    this.glaze = clamp((this.glaze || 0) + (freezing * 0.004 - (tv > 1 ? 0.002 * tv : 0) - this.dayFactor * 0.0003) * dt, 0, 1);
    G.uGlaze.value = this.glaze;
    // (and the weight of it: an ordinary freezing rain never lays on enough to matter; hours of it do. Called down, it comes on faster)
    this.load = clamp(this.load + (freezing * (this.iceHeld ? 0.0042 : this.icing ? 0.0013 : 0.0006) - (tv > 0.5 ? 0.0025 * (tv - 0.3) : 0) - this.dayFactor * (1 - W_.cloud) * 0.0001) * dt, 0, Math.min(1.4, this.glaze * 2)); G.uLoad.value = this.load;
    G.uCrust.value = this.snowCover > 0.3 && (this.valleyTemp ?? 5) < -3 ? 1 : 0;
    // hoarfrost forms on clear, calm, below-freezing nights; the morning sun burns it off
    const frosty = tv < 0.5 && W_.cloud < 0.45 && W_.wind < 0.4 && this.dayFactor < 0.3 && all < 0.05;
    this.frost = clamp((this.frost || 0) + (frosty ? 0.0012 : 0) * dt - (this.dayFactor * 0.0011 + Math.max(0, tv - 1) * 0.001 + all * 0.01) * dt, 0, 1);
    G.uFrost.value = this.frost;

    // water: rain soaks in, then the rivers come up; snowmelt adds to it
    // (what falls as snow stays where it is till it melts; a warm rain on a deep pack is the worst flood of the year)
    // (the range as a whole here; what each stream makes of it, and of where the rain fell, is game/hydrology.js)
    const melt = this.melting = Math.min(0.7, this.snow.melt * 110), rained = RG.rain * this.rainField.mean() * (1 - this.snow.share * 0.9) * (this.icing ? 0.25 : 1); // (what freezes where it lands runs nowhere)
    this.rainAccum = this.rainAccum * Math.exp(-dt / 700) + (rained + melt) * dt / 60;
    // runoff: soil saturates as rain accumulates; excess drains through a fast (headwater, ~2 min)
    // and a slow (mainstem, ~20 min) reservoir — small creeks flash, big rivers swell late and stay up
    const F = W.flood, L = this.left; if (L) { this.moved.fast += F.fast - L.fast; this.moved.slow += F.slow - L.slow; this.moved.bare += (F.bare || 0) - L.bare; } // (moved by something else since: every stream moves with it)
    const runoff = Math.max(0, rained + melt) * smoothstep(0.6, 3.5, this.rainAccum);
    F.fast += (runoff * 1.1 - F.fast) * dt / 110;
    // (and off ground a fire has baked, or a slide has skinned: nearly all of it, almost at once; game/runoff.js)
    const offBare = Math.max(0, rained + melt * 1.5) * smoothstep(0.05, 0.9, this.rainAccum) * 1.9;
    F.bare = clamp(Math.max(F.fast, (F.bare || 0) + (offBare - (F.bare || 0)) * dt / (offBare > (F.bare || 0) ? 55 : 110)), 0, 1.4);
    F.slow += (F.fast * 0.9 - F.slow) * dt / 1100;
    F.fast = clamp(F.fast, 0, 1.4); F.slow = clamp(F.slow, 0, 1.2);
    G.uFlood.value = F.slow;
    G.uFlash.value = F.fast; F.bare = Math.max(F.bare, F.fast); G.uFlashB.value = F.bare; this.left = { fast: F.fast, slow: F.slow, bare: F.bare };
    this.dryness = clamp(S_DRY(this) - this.rainAccum * 0.18 - this.snowCover, 0.05, 1);
    // a dry spell in the warm months: the small creeks shrink back to their stones
    const drought = (this.season === 'summer' || this.season === 'autumn') ? clamp((this.dryness - 0.65) * 3, 0, 1) * (1 - clamp(this.rainAccum, 0, 1)) : 0;
    G.uDrought.value += (drought - G.uDrought.value) * Math.min(1, dt * 0.01);
    W.drought = G.uDrought.value;

    if (RG.storm > 0.6) {
      this.nextStrike -= dt;
      if (this.nextStrike <= 0) { this.nextStrike = (5 + Math.random() * 12) / (1 + 2.5 * W_.fury); this.strike(player); }
    }
    if (this.flashSeq.length) {
      this.flashT = (this.flashT || 0) + dt;
      while (this.flashSeq.length && this.flashSeq[0][0] <= this.flashT) this.flash = this.flashSeq.shift()[1];
      if (!this.flashSeq.length) this.flashT = 0;
    }
    this.flash *= Math.exp(-dt * 7);
    this.boltLife -= dt;
    this.bolt.visible = this.boltLife > 0 && this.flash > 0.15;
    this.updateCells(dt, player);
    this.applyLighting(player);
  }

  updateCells(dt, player) {
    const sy = this.syn, hr = this.time * 24;
    // where storms are building: ahead of a cold front, or a hot humid afternoon
    let want = 0;
    if (sy && (sy.phase === 'prefront' || (sy.phase === 'warmfront' && sy.t > sy.dur * 0.7))) want = this.season === 'winter' ? 0.3 : 0.9;
    if (sy && sy.phase === 'fair' && sy.humid > 0.45 && hr > 12 && hr < 20 && this.season !== 'winter') want = Math.max(want, smoothstep(12, 15, hr) * (sy.humid - 0.45) * 2);
    want *= 1 - smoothstep(0.75, 0.95, this.weather.cloud) * 0.8; // overcast hides them
    const upwind = this.windAngle; // storms come in from where the wind blows from
    this.cells.forEach((c, i) => {
      c.u.uOn.value += (want * (i === 2 ? 0.7 : 1) - c.u.uOn.value) * Math.min(1, dt * 0.05);
      c.m.visible = c.u.uOn.value > 0.02 && !this.underground;
      if (!c.m.visible) return;
      const a = upwind + c.off, d = c.dist;
      const x = player.pos.x + Math.sin(a) * d, z = player.pos.z - Math.cos(a) * d; // upwind
      // a cell is ~10 km tall in life; scaled to stand over the horizon
      // (held inside the far plane; sized to stand ~30° above the horizon, as a real cell 30 km off would)
      const H = 470 + i * 60, Wd = H * 0.9;
      c.m.scale.set(Wd, H, 1);
      c.m.position.set(x, player.pos.y - H * 0.28 + H * 0.5, z);
      c.m.lookAt(player.pos.x, c.m.position.y, player.pos.z);
      c.u.uDay.value = this.dayFactor;
    });
  }

  strike(player, near = null) {
    let p = player.pos;
    // (it is the cells that throw it: over the next ridge as like as not)
    if (!near && this.rainField.patch > 0.3) { const C = this.rainField.cells.filter((c) => c.k > 0.35); if (!C.length) return; const c = C[Math.floor(Math.random() * C.length)]; if (Math.hypot(c.x - p.x, c.z - p.z) > c.r * 0.8) p = { x: clamp(c.x, -HALF + 60, HALF - 60), z: clamp(c.z, -HALF + 60, HALF - 60) }; }
    // lightning finds the high ground: of a few places in the storm's reach, the highest (give or
    // take) takes the strike, so bolts and the fires they start favour ridges, knobs and summits
    let x, z, dist, gy = -1e9;
    if (near) { x = near.x; z = near.z; dist = near.d; gy = this.game.groundY(x, z); }
    else for (let k = 0; k < 7; k++) {
      const a = Math.random() * Math.PI * 2, d = 70 + Math.random() * 260, cx = p.x + Math.cos(a) * d, cz = p.z + Math.sin(a) * d;
      const cy = this.game.groundY(cx, cz), score = cy + Math.random() * 12;
      if (score > gy) { gy = score; x = cx; z = cz; }
    }
    if (!near) dist = Math.hypot(x - player.pos.x, z - player.pos.z);
    if (!near) gy = this.game.groundY(x, z);
    this.buildBolt(x, gy, z);
    // the bolt, then one restrike: two pulses, neither blinding (four near-white ones strobed the screen)
    this.flashSeq = [[0, 0.62], [0.13, 0.32]];
    this.flashT = 0;
    this.boltLife = 0.38;
    this.game.audio?.thunder(dist);
    this.game.onLightning?.(x, z, dist);
  }

  buildBolt(x, gy, z) {
    const pts = [];
    let cx = x, cy = gy + 160, cz = z;
    pts.push([cx, cy, cz]);
    while (cy > gy) {
      cy -= 8 + Math.random() * 10;
      cx += (Math.random() - 0.5) * 14; cz += (Math.random() - 0.5) * 14;
      pts.push([cx, Math.max(cy, gy), cz]);
    }
    const pos = [];
    const cam = this.game.camera.position;
    const w = 0.9;
    const quad = (a, b, w) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const vx = cam.x - a[0], vy = cam.y - a[1], vz = cam.z - a[2];
      let sx = dy * vz - dz * vy, sy = dz * vx - dx * vz, sz = dx * vy - dy * vx;
      const l = Math.hypot(sx, sy, sz) || 1; sx *= w / l; sy *= w / l; sz *= w / l;
      pos.push(a[0] - sx, a[1] - sy, a[2] - sz, a[0] + sx, a[1] + sy, a[2] + sz, b[0] + sx, b[1] + sy, b[2] + sz,
        a[0] - sx, a[1] - sy, a[2] - sz, b[0] + sx, b[1] + sy, b[2] + sz, b[0] - sx, b[1] - sy, b[2] - sz);
    };
    for (let i = 0; i < pts.length - 1; i++) {
      quad(pts[i], pts[i + 1], w);
      if (Math.random() < 0.35) {
        const a = pts[i];
        const b = [a[0] + (Math.random() - 0.5) * 30, a[1] - 10 - Math.random() * 15, a[2] + (Math.random() - 0.5) * 30];
        quad(a, b, w * 0.5);
      }
    }
    this.bolt.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.bolt.geometry = g;
  }

  // The trees', rocks' and buildings' own shadows, near the eye: one shadow map round it (size px a side,
  // reaching `reach` metres), drawn again every few frames. 0 turns them off (the ground under the trees
  // then takes the canopy's shade everywhere, as it does beyond the map's reach).
  setShadows(size, reach = 60, every = 2) {
    const r = this.game.renderer, sh = this.sun.shadow, on = size > 0;
    r.shadowMap.enabled = on; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true;
    this.sun.castShadow = on;
    this.shadowReach = on ? reach : 0; this.shadowEvery = every;
    if (on) {
      if (sh.mapSize.x !== size) { sh.map?.dispose(); sh.map = null; sh.mapSize.set(size, size); }
      const c = sh.camera; c.left = -reach; c.right = reach; c.top = reach; c.bottom = -reach; c.near = 1; c.far = 520; c.updateProjectionMatrix();
      sh.bias = -0.0004; sh.normalBias = 0.06; sh.radius = 1.6;
    }
    G.uShadowK.value.x = reach;
  }
  // the light stands off from the eye along its direction; the point it looks at is the eye, moved to the
  // shadow map's own texel grid, so the shadows' edges don't swim as you walk
  placeLight() {
    const eye = this.game.camera.position, L = this.lightDir, sun = this.sun;
    const T = this._lt || (this._lt = { x: new THREE.Vector3(), y: new THREE.Vector3(), t: new THREE.Vector3() });
    T.t.copy(eye);
    if (this.shadowReach > 0) {
      T.x.set(L.z, 0, -L.x).normalize(); T.y.crossVectors(L, T.x);
      const tx = 2 * this.shadowReach / sun.shadow.mapSize.x, ex = eye.dot(T.x), ey = eye.dot(T.y);
      T.t.addScaledVector(T.x, Math.round(ex / tx) * tx - ex).addScaledVector(T.y, Math.round(ey / tx) * tx - ey);
    }
    sun.target.position.copy(T.t);
    sun.position.copy(T.t).addScaledVector(L, 260);
    G.uEye.value.copy(eye);
    // (the low sun's shadows run off the map: they fade out as it nears the horizon; none underground)
    const on = this.shadowReach > 0 && !this.underground && sun.intensity > 0.02;
    G.uShadowK.value.y = on ? smoothstep(0.03, 0.12, L.y) : 0;
    // leaf-off, the canopy's shade is a lattice of twigs
    G.uShadowK.value.z = 1 - G.uBare.value * 0.6;
    if (on && (this.shadowTick++ % this.shadowEvery === 0)) this.game.renderer.shadowMap.needsUpdate = true;
  }
  // direct light on the ground at a place, 0..1 (the ridges' shadow, the clouds', the canopy's): by day the
  // sun's, by night the moon's
  // the share of a clear day's sun a place gets (light.js daily): south slopes and open tops against north coves
  sunDaily(x, z) { return this.sunField.daily(x, z); }
  sunAt(x, z, y) {
    const k = Math.min(GRID - 1, Math.max(0, Math.floor((z + HALF) / 8))) * GRID + Math.min(GRID - 1, Math.max(0, Math.floor((x + HALF) / 8)));
    return this.sunField.at(x, z, y ?? WG_H(k)) * (1 - (this.sunField.data[k * 4 + 1] / 255) * 0.7 * G.uShadowK.value.z);
  }

  applyLighting(player) {
    const t = this.time, W = this.weather;
    const day = this.dayFactor;
    const dusk = Math.exp(-Math.pow((t - this.sunset) / 0.025, 2)) + Math.exp(-Math.pow((t - this.sunrise) / 0.025, 2));
    const stormDim = 1 - W.cloud * 0.35 - W.storm * 0.3 - W.fury * 0.15;
    const C = this.c;

    // sun arc
    const sa = ((t - this.sunrise) / (this.sunset - this.sunrise)) * Math.PI;
    const sunDir = new THREE.Vector3(Math.cos(sa) * 0.8, Math.sin(sa), 0.35).normalize(); this.sunY = sunDir.y;
    this.skyU.uSunDir.value.copy(sunDir);
    this.skyU.uSun.value = day * (1 - W.cloud * 0.8);
    const night = 1 - day;
    // the moon goes through its month, and keeps its own hours: the full moon comes up as the sun goes
    // down and stands all night; the first quarter is high at dusk and sets at midnight; the last quarter
    // doesn't rise till then; the new moon is up only by day. A night is as bright as the moon that is up.
    this.moonPhase = (((this.day + (this.moonOffset ?? ((this.game.seed >>> 0) % 2953) / 100) + t) % 29.53) / 29.53);
    const mth = (t - 0.25 - this.moonPhase) * Math.PI * 2;
    const moonDir = this.skyU.uMoonDir.value.set(Math.cos(mth) * 0.8, Math.sin(mth), -0.32).normalize();
    this.moonIllum = 0.5 - 0.5 * Math.cos(this.moonPhase * Math.PI * 2);
    this.moonUp = smoothstep(-0.03, 0.14, moonDir.y);
    const moonLight = this.moonIllum * this.moonUp;
    this.moonLight = moonLight;
    if (this.game.post) this.game.post.moonK = this.underground ? 0 : (1 - smoothstep(0.05, 0.3, this.dayFactor)) * (0.45 + 0.4 * moonLight); // (the night's cold cast, post.js)
    this.skyU.uMoon.value = (0.2 + 0.8 * night) * (1 - W.cloud * 0.5) * (0.15 + this.moonIllum * 0.85) * smoothstep(-0.06, 0.02, moonDir.y);
    this.skyU.uMoonPhase.value = this.moonPhase;
    this.skyU.uStars.value = smoothstep(0.4, 0.9, night) * (1 - W.cloud);
    this.skyU.uStorm.value = W.storm;
    this.skyU.uDusk.value = clamp(dusk, 0, 1) * (1 - W.cloud * 0.7);
    // the sky a day ahead of a front: mares' tails far up, then a thin veil with a ring round the sun or moon
    const sy = this.syn, ahead = sy ? (sy.phase === 'prefront' ? 0.35 + 0.65 * sy.t / sy.dur : sy.phase === 'fair' ? smoothstep(0.55, 1, sy.t / sy.dur) * 0.7 : sy.phase === 'postfront' ? 0.15 : 0) : 0;
    this.cirrus = (this.cirrus ?? 0) + (ahead - (this.cirrus ?? 0)) * 0.002;
    this.skyU.uCirrus.value = this.cirrus * (1 - smoothstep(0.5, 0.9, W.cloud));
    // rain in the air (falling, or a few minutes gone by) and the sun breaking through under 42°
    this.bowWet = Math.max((this.bowWet || 0) - (this._ldt || 0) / 240, W.rain > 0.08 && !this.precipSnow ? 1 : 0);
    this.rainbow = this.bowWet * this.dayFactor * (1 - smoothstep(0.5, 0.67, this.lightDir.y)) * (1 - smoothstep(0.5, 0.9, W.cloud));
    this.skyU.uBow.value += (this.rainbow - this.skyU.uBow.value) * Math.min(1, (this._ldt || 0) * 0.5);
    this.skyU.uHalo.value = smoothstep(0.55, 0.95, this.cirrus) * (1 - smoothstep(0.45, 0.8, W.cloud));
    // the clouds drift with the wind, at the pace of the day (a game day is twenty minutes)
    const cw = this.airWind || G.uWind.value; G.uCloudK.value.x -= cw.x * 9 * (this._ldt || 0); G.uCloudK.value.y -= cw.y * 9 * (this._ldt || 0);
    if (Math.abs(G.uCloudK.value.x) > 4e5 || Math.abs(G.uCloudK.value.y) > 4e5) G.uCloudK.value.x = G.uCloudK.value.y = 0;
    G.uCloudK.value.z = W.cloud; G.uCloudK.value.w = 0.85;
    G.uCloudAlt.value = (WORLD_LO() + 1500) + 500 * (1 - W.cloud);

    const flash = this.flash * (this.game.settings?.flash ?? 1); // (the player can turn the strobe down)
    // the light about, for the shaders that light themselves (waterfalls), and the torch
    const tl = player.torchLight;
    G.uTorchP.value.set(tl ? tl.position.x : 0, tl ? tl.position.y : 0, tl ? tl.position.z : 0, tl && tl.visible !== false ? Math.min(1, tl.intensity / 20) : 0);
    const dayIn = this.dayIn ?? 1; // (what of the day reaches where you stand, inside a hill)
    if (this.underground && dayIn < 0.02) {
      G.uAmb.value = 0;
      this.hemi.intensity = 0.0;
      this.sun.intensity = 0;
      this.game.scene.fog.color.setRGB(0, 0, 0);
      this.game.scene.fog.density = 0.07;
      this.sky.visible = false; if (this.game.post) this.game.post.uniforms.uBlind.value.x = 0;
      this.rain.visible = this.splash.visible = this.snowPts.visible = this.blown.visible = this.hailM.visible = false;
      G.uShadowK.value.y = 0; G.uEye.value.copy(this.game.camera.position);
      return;
    }
    this.sky.visible = true;
    this.rain.visible = this.splash.visible = W.rain > 0.02 && !this.precipSnow && !this.underground;
    this.snowPts.visible = W.rain > 0.02 && this.precipSnow && !this.underground;
    this.hailU.uRain.value = this.indoor && !this.airy ? 0 : this.hailing * 0.6; this.hailM.visible = this.hailU.uRain.value > 0.01;
    const bz = this.blizzard; this.snowU.uBlow.value = this.indoor && !this.airy ? 0 : bz * (0.55 + 0.45 * clamp((this.gust || 0) * 1.6, 0, 1)); this.blown.visible = this.snowPts.visible && this.snowU.uBlow.value > 0.03;

    const dayCol = new THREE.Color(1.0, 0.86, 0.66), duskCol = new THREE.Color(1.0, 0.45, 0.16), moonCol = new THREE.Color(0.78, 0.72, 0.62);
    const sunCol = dayCol.clone().lerp(duskCol, clamp(dusk, 0, 1));
    // one light: the sun by day, the moon by night. The clouds take their share of it where their shadows
    // fall (vSun in the shaders), not everywhere at once; a storm's own gloom dims it all.
    const L = this.lightDir;
    if (sunDir.y > 0.02) {
      L.copy(sunDir);
      this.sun.color.copy(sunCol);
      this.sun.intensity = (2.4 * day + dusk * 0.8) * (1 - W.storm * 0.3) * (1 + W.cloud * 0.25);
    } else {
      L.copy(moonDir); if (L.y < 0.05) { L.y = 0.05; L.normalize(); }
      this.sun.color.copy(moonCol);
      this.sun.intensity = (0.03 + 0.42 * this.moonLight) * (1 + W.cloud * 0.25);
    }
    this.sun.intensity *= 1 - bz * 0.65; // (no shadows in it: one grey light from everywhere)
    G.uSunDirW.value.copy(L); G.uSunUp.value = this.dayFactor;
    // shafts of light (post.js): a low sun, not behind cloud, in air with some damp or smoke in it
    if (this.game.post) {
      const P = this.game.post, sunUp = this.dayFactor > 0.5; P.uniforms.uIce.value = smoothstep(0.15, 0.9, this.load) * (0.12 + 0.88 * this.dayFactor * (1 - 0.7 * this.weather.cloud)) * (this.underground ? 0 : 1);
      P.sunDir = L; P.shaft = sunUp ? (1 - smoothstep(0.28, 0.72, L.y)) * (1 - this.weather.cloud * 0.9) * Math.max(0, 1 - this.weather.rain) * (0.5 + 0.5 * Math.min(1, (this.syn?.humid ?? 0.3) + this.weather.fog * 3)) * (this.underground ? 0 : 1) : 0;
      P.uniforms.uShaftCol.value.copy(this.sun.color).multiplyScalar(2.2 * this.sun.intensity);
    }
    this.placeLight();
    if (!this.game.sleeping) this.sunField.update(sunDir.y > 0.02 ? sunDir : moonDir.y > 0 ? moonDir : sunDir, 1.2, sunDir.y > 0.02 ? (this._ldt || 0) / DAY_SECONDS : 0);
    this.skyU.uSunCol.value.copy(sunCol);
    this.hemi.color.copy(sunCol).lerp(moonCol, night);
    // white balance for the ink's colour (post.js): the daylight's cast, not the dusk's
    if (this.game.post) { const wb = this.game.post.uniforms.uWB.value, k = clamp(day - clamp(dusk, 0, 1), 0, 1) * 0.45; wb.set(lerp(1, 1 / 1.0, k), lerp(1, 1 / 0.86, k), lerp(1, 1 / 0.66, k)); }
    this.hemi.groundColor.setRGB(0.46, 0.37, 0.26);
    this.hemi.intensity = (0.05 + 0.09 * this.moonLight * night + 1.55 * day + 0.35 * dusk) * (1 - W.cloud * 0.15 - W.storm * 0.3) + flash * 4.5; // (cloud scatters the light more than it stops it)
    { const p = this.game.post; if (p) { const l = p.plumeLight ||= { dir: G.uSunDirW.value }; l.amb = 0.06 + this.hemi.intensity * 0.5; l.sun = this.sun.intensity * 0.42 * (1 - W.cloud * 0.5); } } // (what lights a plume of smoke: volsmoke.js)
    // (going in, the hand and the tool in it dim with the daylight; the walls do by their own: materials.js byDay)
    this.hemi.intensity *= 0.2 + 0.8 * dayIn; this.sun.intensity *= 0.35 + 0.65 * dayIn;
    G.uAmb.value = clamp((this.hemi.intensity + this.sun.intensity * 0.35) / 2.3, 0, 1.2);

    // fog & sky colours
    // the air: warm in the woods' own light, but on a clear day the distance goes blue - the ridges
    // fading ridge behind ridge into the haze the Blue Ridge is named for
    const clearSky = clamp(1 - W.cloud * 1.2, 0, 1) * (1 - clamp(dusk, 0, 1));
    C.fog.setRGB(lerp(0.42, 0.35, clearSky * 0.6), lerp(0.34, 0.36, clearSky * 0.6), lerp(0.25, 0.40, clearSky * 0.6)).multiplyScalar(day * stormDim + dusk * 0.12);
    C.fog.r += dusk * 0.12; C.fog.g += dusk * 0.04;
    C.fog.r += flash * 0.3; C.fog.g += flash * 0.27; C.fog.b += flash * 0.22;
    this.game.scene.fog.color.copy(C.fog);
    // (the smoke you stand in, by where the wind takes it; and a little for the haze any near fire makes)
    const smoke = this.game.fire ? Math.max(this.game.firefight?.haze || 0, 0.35 * Math.max(0, 1 - this.game.fire.nearest / 260)) : 0;
    if (this.game.post) { // (seen through: some forty metres between the gusts, ten in one; out of it, in a room, hardly at all)
      const U = this.game.post.uniforms, in_ = this.indoor && !this.airy ? 0.15 : 1, b = bz * in_, g = clamp(this.gust || 0, 0, 1), fu = W.fury, lit = 0.15 + 0.72 * day + 0.1 * (this.moonLight || 0) * night + 0.25 * clamp(dusk, 0, 1);
      // (a great one shuts to an arm's length or two in the gusts; and a cloudburst of that order goes by in grey sheets of its own)
      if (b > 0.01) U.uBlind.value.set(b * (0.02 + 0.06 * g) * (1 + 2.2 * fu), lit * (1 - 0.18 * fu), b * 0.7 * clamp(day * 1.5, 0, 1), 0);
      else U.uBlind.value.set(fu * Math.min(1, W.rain) * in_ * (0.008 + 0.022 * g) * (1 - 0.93 * (this.game.twister?.seen || 0)), lit * 0.5 + flash * 0.5, 0, 0); const o = G.uWindOff.value; U.uBlindP.value.set(o.x % 4096, o.y % 4096);
    }
    const snowFog = this.snowAir; // (a gust of a blizzard closes in to a few paces, and opens again)
    // (a clear day's air: the next ridge sharp, the one behind it blue, the third a paler blue; a humid
    // summer afternoon's haze takes the far ones away)
    const haze = 0.00034 + (this.syn?.humid ?? 0.3) * 0.0005 * (this.season === 'summer' ? 1 : 0.5);
    // (the dark closes in over the hour after sunset, not at it: the ridges stand black against the afterglow)
    const twi = smoothstep(this.sunrise - 0.075, this.sunrise - 0.005, this.time) * (1 - smoothstep(this.sunset + 0.005, this.sunset + 0.075, this.time));
    this.game.scene.fog.density = lerp(0.03 - (this.moonLight || 0) * 0.022, haze, twi) + W.rain * 0.006 + W.storm * 0.004 + dusk * 0.0005 + W.fog * 0.02 + snowFog + smoke * 0.02 + smoke * smoke * 0.03;
    this.game.scene.fog.density *= 1 - 0.6 * (this.game.twister?.seen || 0); // (the clear air under the back of the storm, where it comes down: you see it, if you look)
    if (this.game.filmHaze !== undefined) this.game.scene.fog.density *= this.game.filmHaze; // (tools/film.mjs: aerials see further)
    C.fog.lerp(new THREE.Color(0.55, 0.53, 0.5).multiplyScalar(0.25 + day * 0.75), clamp(snowFog * 30 + W.fog * 0.4, 0, 0.8));
    // rain is a veil of lit water hanging in the air: in a downpour the distance greys and pales,
    // it doesn't go black (the storm's darkness is overhead, in the cloud)
    if (!this.precipSnow && W.rain > 0.02) C.fog.lerp((this._veil || (this._veil = new THREE.Color())).setRGB(0.5, 0.47, 0.43).multiplyScalar(0.12 + day * 0.78 + dusk * 0.1), clamp(W.rain * 0.6, 0, 0.6));
    if (smoke > 0) C.fog.lerp(new THREE.Color(0.36, 0.22, 0.12).multiplyScalar(0.4 + day * 0.6), smoke * 0.6);
    this.game.scene.fog.color.copy(C.fog);
    C.top.setRGB(lerp(0.33, 0.21, clearSky), lerp(0.26, 0.37, clearSky), lerp(0.19, 0.72, clearSky)).multiplyScalar(day * stormDim); // (a clear sky is blue)
    C.top.r += dusk * 0.18; C.top.g += dusk * 0.05;
    if (this.green > 0.01) { // (a storm with ice in it, or worse, lets the light through the colour of a bruise)
      const q = this.green * (0.35 + 0.65 * day) * 0.85, l = (C.fog.r + C.fog.g + C.fog.b) / 3, m = (C.top.r + C.top.g + C.top.b) / 3;
      C.fog.lerp((this._gr ||= new THREE.Color()).setRGB(l * 0.74, l * 1.1, l * 0.62), q); C.top.lerp(this._gr.setRGB(m * 0.72, m * 1.22, m * 0.78), q); this.game.scene.fog.color.copy(C.fog);
    }
    C.hor.copy(C.fog);
    // the clouds: lit by the sun on the side toward it (white by day, fire at dusk, pale under a moon), their
    // own shade the grey of the air; a storm's are slate
    const cl = this.skyU.uCloudLit.value, cd = this.skyU.uCloudDark.value;
    cd.copy(C.hor).multiplyScalar(0.5).lerp(C.top, 0.35).multiplyScalar(1 - W.storm * 0.45 - W.cloud * 0.15);
    cl.copy(sunCol).multiplyScalar((0.62 * day + clamp(dusk, 0, 1) * 0.5) * (1 - W.storm * 0.5)).add(cd).addScalar(0.05 * this.moonLight * night + flash * 0.4);
    if (this.green > 0.01) { const q = this.green * 0.8; for (const c of [cl, cd]) { const l = (c.r + c.g + c.b) / 3; c.lerp(this._gr.setRGB(l * 0.74, l * 1.14, l * 0.64), q); } }
    this.skyU.uTop.value.copy(C.top).addScalar(flash * 0.5);
    this.skyU.uHor.value.copy(C.hor);
    G.uSkyCol.value.copy(C.hor).lerp(C.top, 0.65).addScalar(flash * 0.3); // (what still water reflects)

    this.rainU.uRain.value = this.indoor && !this.airy ? 0 : W.rain;
    this.snowU.uSnowFall.value = this.indoor && !this.airy ? 0 : W.rain;
    { const A = this.airy; this.snowU.uRoof.value.set(A ? A.x : 0, A ? A.z : 0, A ? Math.max(A.hx, A.hz) + 0.5 : -1, 0); }
    if (this.rain.visible) this.rainLands(this._ldt || 0);
    this.snowU.uDay.value = day;
    this.rainU.uFlash.value = flash;
    this.rainU.uAir.value.copy(C.fog);
    if (this.game.post) this.rainU.uRes.value.copy(this.game.post.uniforms.uRes.value);
    this.rainU.uTorch.value.copy(player.torchWorld || player.pos);
    this.sky.position.copy(this.game.camera.position);
  }

  // the drops landing round you, in front mostly; and the roof nearest you (a lean-to, a camp), which no drop falls through
  rainLands(dt) {
    const g = this.game, c = g.camera.position, e = g.camera.matrixWorld.elements, now = G.uTime.value, R = this.rainU.uRoof.value;
    let b = 20; R.z = -1; for (const s of g.shelters || []) { const d = Math.hypot(s.x - c.x, s.z - c.z); if (d < b) { b = d; R.set(s.x, s.z, s.r * 0.75, 0); } }
    if (this.airy) R.copy(this.snowU.uRoof.value); // (the roof over you, in an open-sided room)
    this.spDue = Math.min(16, this.spDue + dt * SPLASHES * 3.2 * this.rainU.uRain.value);
    for (; this.spDue >= 1; this.spDue--) {
      const a = Math.atan2(-e[10], -e[8]) + (Math.random() - 0.5) * 2.2, r = 1.2 + Math.random() * 10, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
      if (g.shelterAt(x, z) || g.roofedAt(x, z)) continue;
      const gy = groundAt(x, z), w = waterAt(x, z), wet = w && w.level > gy ? 1 : 0, y = wet ? w.level : gy;
      const i = this.spNext; this.spNext = (i + 1) % SPLASHES;
      for (let k = 0; k < 4; k++) { this.spSpot.setXYZW(i * 4 + k, x, y, z, now); this.spWater.setX(i * 4 + k, wet); }
      this.spSpot.needsUpdate = this.spWater.needsUpdate = true;
    }
  }
}
