// Small living things in the air around you: fireflies over the summer woods at dusk
// (some of them flashing in unison, as they do in the Smokies), and leaves coming down in autumn.
import * as THREE from 'three';
import { G } from './materials.js';

const FLY_V = /* glsl */`
attribute vec4 aSeed;
uniform float uTime, uOn;
varying float vB;
void main(){
  vec3 box = vec3(70.0, 7.0, 70.0);
  vec3 p = aSeed.xyz * box;
  p += vec3(sin(uTime * 0.31 + aSeed.w * 40.0), sin(uTime * 0.23 + aSeed.x * 30.0) * 0.4, cos(uTime * 0.27 + aSeed.z * 50.0)) * 2.5;
  vec3 c = cameraPosition;
  p.xz = mod(p.xz - c.xz + box.xz * 0.5, box.xz) + c.xz - box.xz * 0.5;
  p.y += c.y - 2.4;
  // a third flash together on a slow shared beat; the rest at their own rhythm
  float sync = step(0.66, aSeed.w);
  float ph = mix(uTime * (0.35 + aSeed.w * 0.3) + aSeed.x * 17.0, uTime * 0.42 + floor(uTime * 0.07) * 0.0, sync);
  float blink = pow(max(0.0, sin(ph * 6.2831)), 14.0);
  if (sync > 0.5) blink *= step(0.5, fract(uTime * 0.045)); // bursts, then darkness
  vB = blink * uOn;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (vB > 0.02 ? 3.0 + 60.0 / max(1.0, -mv.z) : 0.0);
  if (vB < 0.02) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FLY_F = /* glsl */`
varying float vB;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d);
  if (r > 0.5) discard;
  float g = (1.0 - r * 2.0);
  gl_FragColor = vec4(vec3(2.2, 2.4, 0.8) * g * vB, 1.0);
}`;

const LEAF_V = /* glsl */`
attribute vec4 aSeed;
uniform float uTime, uOn, uAsh, uAmb; uniform vec2 uWind, uWindOff;
varying float vSpin; varying vec3 vCol;
void main(){
  vec3 box = vec3(46.0, 22.0, 46.0);
  vec3 p = aSeed.xyz * box;
  float fall = 0.7 + aSeed.w * 0.6;
  p.y -= uTime * fall;
  p.xz += uWindOff * (1.5 + aSeed.w * 1.5) + vec2(sin(uTime * 1.7 + aSeed.x * 40.0), cos(uTime * 1.3 + aSeed.z * 30.0)) * 0.7;
  vec3 c = cameraPosition;
  p = mod(p - c + box * 0.5, box) + c - box * 0.5;
  vSpin = uTime * (2.0 + aSeed.w * 3.0) + aSeed.x * 20.0;
  vCol = mix(vec3(0.95, 0.45, 0.12), vec3(0.98, 0.8, 0.25), aSeed.z) * mix(0.6, 1.0, aSeed.y);
  vCol = mix(vCol, vec3(0.55, 0.53, 0.5) * mix(0.5, 1.0, aSeed.y), uAsh); // ash from a fire upwind
  vCol *= min(1.0, uAmb); // (lit by the day, not glowing at dusk)
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float on = step(aSeed.w, uOn);
  gl_PointSize = on * 260.0 / max(1.0, -mv.z) * 0.09;
  if (on < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const LEAF_F = /* glsl */`
varying float vSpin; varying vec3 vCol;
void main(){
  // a tumbling leaf: an ellipse whose width flickers as it turns
  vec2 d = gl_PointCoord - 0.5;
  float c = cos(vSpin), s = sin(vSpin);
  d = vec2(c * d.x - s * d.y, s * d.x + c * d.y);
  float w = 0.12 + 0.22 * abs(sin(vSpin * 1.3));
  if ((d.x * d.x) / (w * w) + (d.y * d.y) / 0.2 > 1.0) discard;
  gl_FragColor = vec4(vCol, 1.0);
}`;

const BAT_V = /* glsl */`
attribute vec4 aSeed;
uniform float uTime, uOn; uniform vec3 uMouth; uniform vec2 uOut;
varying float vA;
void main(){
  // a stream pouring out of the cave mouth, scattering as it climbs over the trees
  float t = fract(uTime * (0.08 + aSeed.w * 0.05) + aSeed.x);
  vec2 side = vec2(-uOut.y, uOut.x);
  float spread = t * t * 40.0 * (aSeed.y - 0.5);
  vec3 p = uMouth + vec3(uOut.x, 0.0, uOut.y) * (t * 70.0) + vec3(side.x, 0.0, side.y) * spread;
  p.y += t * 28.0 + sin(uTime * 7.0 + aSeed.z * 40.0) * 0.6 + sin(t * 20.0 + aSeed.z * 9.0) * 2.0;
  p.xz += vec2(sin(uTime * 5.0 + aSeed.y * 30.0), cos(uTime * 6.0 + aSeed.x * 30.0)) * 0.8;
  vA = step(aSeed.w, uOn) * (1.0 - t * 0.6);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = vA > 0.01 ? 1.5 + 40.0 / max(1.0, -mv.z) * (0.6 + 0.4 * abs(sin(uTime * 25.0 + aSeed.z * 50.0))) : 0.0;
  if (vA < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const BAT_F = /* glsl */`
varying float vA;
void main(){ vec2 d = gl_PointCoord - 0.5; if (abs(d.y) > 0.18 + 0.3 * (0.5 - abs(d.x)) || abs(d.x) > 0.5) discard; gl_FragColor = vec4(vec3(0.03, 0.025, 0.02), 1.0); }`;

const BREATH_V = /* glsl */`
attribute vec4 aSeed;
uniform float uTime, uOn; uniform vec3 uMouth; uniform vec3 uFwd; uniform vec2 uWind;
varying float vA;
void main(){
  // one exhalation every ~3.5 s: a puff that leaves the mouth, swells, rises and drifts off
  float cyc = 3.5, ph = mod(uTime + aSeed.w * 0.25, cyc) / 1.4;
  float t = clamp(ph, 0.0, 1.0);
  vec3 p = uMouth + uFwd * (0.25 + t * 0.55) + vec3((aSeed.x - 0.5), (aSeed.y - 0.3), (aSeed.z - 0.5)) * (0.05 + t * 0.35);
  p.y += t * 0.25; p.xz += uWind * t * 0.25;
  vA = uOn * (ph < 1.0 ? (1.0 - t) * smoothstep(0.0, 0.12, t) : 0.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = vA > 0.01 ? (30.0 + t * 110.0) / max(0.3, -mv.z) : 0.0;
  if (vA < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const BREATH_F = /* glsl */`
uniform float uLight;
varying float vA;
void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0; if (r > 1.0) discard; gl_FragColor = vec4(vec3(0.8, 0.79, 0.76) * uLight, vA * (1.0 - r) * (1.0 - r) * 0.22); }`;

function points(n, vs, fs, uniforms, extra = {}) {
  const g = new THREE.BufferGeometry();
  const seed = new Float32Array(n * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms, ...extra }));
  p.frustumCulled = false;
  return p;
}

export class Nature {
  constructor(scene) {
    this.flyU = { uTime: G.uTime, uOn: { value: 0 } };
    this.flies = points(420, FLY_V, FLY_F, this.flyU, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.leafU = { uTime: G.uTime, uOn: { value: 0 }, uWind: G.uWind, uWindOff: G.uWindOff, uAsh: { value: 0 }, uAmb: G.uAmb };
    this.leaves = points(700, LEAF_V, LEAF_F, this.leafU);
    this.batU = { uTime: G.uTime, uOn: { value: 0 }, uMouth: { value: new THREE.Vector3() }, uOut: { value: new THREE.Vector2(1, 0) } };
    this.bats = points(260, BAT_V, BAT_F, this.batU);
    this.breathU = { uLight: { value: 1 }, uTime: G.uTime, uOn: { value: 0 }, uMouth: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() }, uWind: G.uWind };
    this.breath = points(14, BREATH_V, BREATH_F, this.breathU, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); // (the picture's alpha is the water's: a puff over it would leave a round patch of mirror)
    scene.add(this.flies, this.leaves, this.bats, this.breath);
  }
  update(dt, env, indoor, caves = [], P = null) {
    // bats leave the caves at dusk, from spring to autumn
    let on = 0;
    if (env.season !== 'winter' && P && caves.length) {
      const dusk = Math.exp(-Math.pow((env.time - env.sunset - 0.012) / 0.012, 2));
      let best = null, bd = 400;
      for (const c of caves) { const d = Math.hypot(c.x - P.x, c.z - P.z); if (d < bd) { bd = d; best = c; } }
      if (best && dusk > 0.05 && env.weather.rain < 0.4) {
        on = dusk;
        this.batU.uMouth.value.set(best.x - best.ux * 1.5, best.floorAt(0) + 1.2, best.z - best.uz * 1.5);
        this.batU.uOut.value.set(-best.ux, -best.uz);
      }
    }
    this.batU.uOn.value = on;
    // your breath shows when the air is cold
    if (this.cam) {
      const cold = 1 - Math.min(1, Math.max(0, ((this.temp ?? 10) - 1) / 6));
      this.breathU.uOn.value = cold * (indoor ? 0.5 : 1);
      this.breath.visible = cold > 0.02;
      // it is only as bright as the light on it: grey by day, faint under the moon, a little more by the torch
      // (in the scene's own light, where a moonlit wood is about a hundredth: much over these and the eye, open to the dark,
      // sees a lamp hung in front of it)
      this.breathU.uLight.value = Math.max(env.dayFactor * env.dayFactor * 0.45, (env.moonLight || 0) * 0.06, this.lit ? 0.08 : 0);
      const f = this.breathU.uFwd.value.set(0, 0, -1).applyQuaternion(this.cam.quaternion); f.y = Math.min(f.y, 0.1);
      this.breathU.uMouth.value.copy(this.cam.position).add(new THREE.Vector3(0, -0.12, 0));
    }
    this.bats.visible = on > 0.01;
    const W_ = env.weather, s = env.season;
    // fireflies: warm, still, dry evenings and nights of late spring and summer
    const dusk = 1 - env.dayFactor;
    const fly = (s === 'summer' ? 1 : s === 'spring' ? 0.35 : 0) * dusk * (1 - Math.min(1, W_.rain * 3)) * (1 - Math.min(1, W_.wind)) * (indoor ? 0 : 1);
    this.flyU.uOn.value += (fly - this.flyU.uOn.value) * Math.min(1, dt * 0.5);
    this.flies.visible = this.flyU.uOn.value > 0.01;
    // leaves: autumn, more in the wind; a few in a summer storm
    // (by the calendar: a few from the first turned trees, a steady fall once the woods are in colour, thickest
    // in the week they come down, none once the twigs are bare)
    const hung = G.uAutumn.value * (1 - G.uBare.value), falling = 4 * G.uBare.value * (1 - G.uBare.value) * G.uAutumn.value;
    let lf = Math.min(1, hung * (0.2 + W_.wind * 0.8) + falling * 0.6 + (s === 'summer' ? W_.storm * 0.15 : 0)) * (indoor ? 0.2 : 1);
    const ash = this.ash || 0;
    if (ash > 0.05) lf = Math.max(lf, ash * 0.8);
    this.leafU.uAsh.value += ((ash > 0.05 ? 1 : 0) - this.leafU.uAsh.value) * Math.min(1, dt);
    this.leafU.uOn.value += (lf - this.leafU.uOn.value) * Math.min(1, dt * 0.5);
    this.leaves.visible = this.leafU.uOn.value > 0.01;
  }
}
