import * as THREE from 'three';
import { G } from './materials.js';

// Flame, wherever it is: the front of a wildfire, a bush going up, the boards of a house, a campfire. One shader draws all of
// it, so it is all the same fire. A flame is a sheet of burning gas turned to the eye: its body is torn upward by noise that runs
// up it, quicker in a small fire than in a great one (a puff every sqrt(size) or so, as real ones do), it narrows into tongues,
// and the tongues come off at the top and burn out. It leans down the wind by how hard that blows against how tall it stands.
//   Sheets hold a few thousand of them in one draw: begin(), add() each, end(). Sparks fly from whatever asks for one.
export const MS = 5.5; // (the wind in metres a second, to one of the shader's units of it, over open ground)
export const clearOf = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };

const NOISE = /* glsl */`
float h21(vec2 p){ p = fract(mod(p, 289.0)*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }`;
const VERT = /* glsl */`
#ifdef SINGLE
attribute vec4 aO; uniform float uSeed, uPower;
#else
attribute vec4 aA; attribute vec3 aB;
#endif
uniform vec2 uWind; varying vec2 vUv; varying vec3 vF; varying float vH;
void main(){
  vUv = uv; vec3 at; float h, w;
  #ifdef SINGLE
    vec3 sc = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
    at = modelMatrix[3].xyz + vec3(aO.x, 0.0, aO.y) * sc.x; h = aO.z * sc.y; w = aO.w * sc.x; vF = vec3(uSeed + aO.x * 3.1 + aO.y * 7.7, uPower, w);
  #else
    at = aA.xyz; h = aA.w; w = aB.x; vF = vec3(aB.y * 37.0, aB.z, w);
  #endif
  vH = h;
  // (turned to the eye about the upright; from overhead it lies back a little, so it is not seen edge on)
  vec3 e = cameraPosition - at; vec2 s = normalize(vec2(e.z, -e.x) + 1e-5);
  float up = clamp(e.y / max(length(e), 0.01), 0.0, 1.0);
  // the lean: the wind (what of it gets down to a fire on the ground) against the rise of the gas
  vec2 lean = uWind * 5.5 * 0.32 / sqrt(9.8 * max(h, 0.2)); float l = length(lean); lean *= min(1.0, 1.3 / max(l, 0.001)); l = min(l, 1.3);
  float y = uv.y * h;
  vec3 p = at; p.xz += s * position.x * w; p.y += y / sqrt(1.0 + l * l); p.xz += lean * y * (0.5 + 0.5 * uv.y) / sqrt(1.0 + l * l);
  p.xz -= normalize(e.xz + 1e-5) * up * up * y * 0.8;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FRAG = /* glsl */`
uniform float uTime; varying vec2 vUv; varying vec3 vF; varying float vH;${NOISE}
void main(){
  float s = vF.x, y = vUv.y, x = (vUv.x - 0.5) * 2.0, asp = clamp(vH / max(vF.z, 0.05), 0.5, 4.0);
  float t = uTime * 2.1 / sqrt(clamp(vH, 0.25, 9.0));
  // torn from side to side as it climbs, more the higher it gets
  float n1 = vn(vec2(x * 1.3 + s * 1.7, y * 2.2 * asp * 0.6 - t * 1.25)), fs = 1.0 + 0.45 * max(0.0, log2(vH / 2.0)), n2 = vn(vec2(x * 3.6 * fs + s * 3.1, y * 5.0 * fs * asp * 0.6 - t * 2.3)), n3 = vn(vec2(x * 8.0 * fs - s, y * 9.0 * fs * asp * 0.6 - t * 3.6)); // (a great one is made of more and smaller pieces)
  x += (n1 - 0.5) * 1.15 * y + (n2 - 0.5) * 0.4 * sqrt(y);
  // tongues: it does not stand to one height across, and each part of it puffs up and drops back
  float top = 0.42 + 0.58 * vn(vec2(x * 1.7 + s * 5.3, t * 0.8)); float v = y / top;
  float w = 0.8 * pow(max(0.0, 1.0 - v * 0.86), 0.85) * (0.72 + 0.28 * smoothstep(0.0, 0.22, v));
  float d = smoothstep(0.0, 0.55, 1.0 - abs(x) / max(w, 0.02)) * (1.0 - smoothstep(0.55, 1.12, v));
  // eaten through from the top down, so the tips come away and burn out on their own
  d -= (n3 * 0.5 + n2 * 0.5) * (0.18 + 0.75 * v + 0.22 * (fs - 1.0)) * 0.8;
  d *= smoothstep(0.0, 0.05, y);
  float a = smoothstep(0.02, 0.2, d) * smoothstep(0.0, 0.25, vF.y); if (a < 0.02) discard;
  float heat = clamp(d * 1.5 * (1.0 - 0.45 * v) * (0.6 + 0.4 * vF.y), 0.0, 1.0);
  // (kept in the orange, so that the ink draws flame and not white paper)
  vec3 c = mix(vec3(0.62, 0.09, 0.012), vec3(1.35, 0.42, 0.055), smoothstep(0.03, 0.34, heat)); c = mix(c, vec3(1.75, 1.08, 0.34), smoothstep(0.36, 0.85, heat));
  gl_FragColor = vec4(c * a, a * (0.1 + 0.62 * heat) / (1.0 + 0.35 * (fs - 1.0))); // (rgb laid over what is behind; alpha added: how hot it is, for the ink - post.js)
}`;
const blend = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor };
const quad = () => { const g = new THREE.PlaneGeometry(1, 1, 1, 5); g.translate(0, 0.5, 0); return g; };

class Sheet {
  constructor(scene, mat, max) {
    const q = quad(), g = this.g = new THREE.InstancedBufferGeometry(); g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
    this.max = max; this.A = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage); this.B = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aA', this.A); g.setAttribute('aB', this.B); g.instanceCount = 0; this.n = 0;
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 3; scene.add(this.mesh);
  }
  begin() { this.n = 0; }
  // a flame with its foot at (x, y, z), h high and w across (m), a seed 0..1 to be unlike its neighbours by, and how strongly it burns 0..1
  add(x, y, z, h, w, seed, power = 1) {
    const i = this.n; if (i >= this.max) return; this.n++;
    const a = this.A.array, b = this.B.array; a[i * 4] = x; a[i * 4 + 1] = y; a[i * 4 + 2] = z; a[i * 4 + 3] = h; b[i * 3] = w; b[i * 3 + 1] = seed; b[i * 3 + 2] = power;
  }
  end() { this.g.instanceCount = this.n; if (!this.n) return; for (const [T, k] of [[this.A, 4], [this.B, 3]]) { T.clearUpdateRanges(); T.addUpdateRange(0, this.n * k); T.needsUpdate = true; } }
}

const SPARKS = 420;
const SPARK_V = /* glsl */`
attribute vec4 aS; uniform float uTime; uniform vec2 uWind; uniform float uPx; varying float vL;
void main(){
  float age = uTime - aS.w, s = fract(aS.w * 7.13 + aS.x), s2 = fract(s * 17.3 + aS.z), life = 1.1 + s * 2.6, u = age / life; vL = u < 0.0 || u > 1.0 ? 0.0 : 1.0 - u;
  float up = (2.2 + s2 * 3.4) * life * (1.0 - exp(-u * 1.6));
  vec3 p = aS.xyz + vec3(0.0, up, 0.0); p.xz += uWind * 5.5 * 0.5 * age * smoothstep(0.0, 1.0, u + 0.2) + vec2(sin(age * 5.0 + s * 40.0), cos(age * 4.1 + s2 * 40.0)) * 0.22 * age;
  vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = vL > 0.0 ? projectionMatrix * mv : vec4(0.0, 0.0, 2.0, 1.0); gl_PointSize = clamp(uPx * (0.012 + 0.014 * s2) / max(0.1, -mv.z), 1.0, 4.0);
}`;
const SPARK_F = /* glsl */`
varying float vL; void main(){ if (length(gl_PointCoord - 0.5) > 0.5) discard; gl_FragColor = vec4(mix(vec3(0.9, 0.16, 0.02), vec3(1.9, 1.0, 0.3), vL), 1.0) * smoothstep(0.0, 0.3, vL); }`;

export class Flames {
  constructor(scene) {
    this.scene = scene; this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uTime: G.uTime, uWind: G.uWind }, ...blend }); this.sheets = {};
    const g = new THREE.BufferGeometry(); this.S = new THREE.BufferAttribute(new Float32Array(SPARKS * 4).fill(-1e4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3)); g.setAttribute('aS', this.S); this.i = 0;
    this.sparks = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: SPARK_V, fragmentShader: SPARK_F, uniforms: { uTime: G.uTime, uWind: G.uWind, uPx: { value: 900 } }, ...blend })); this.sparks.frustumCulled = false; scene.add(this.sparks);
    this.sheet('wild', 3000); this.sheet('things', 2000); // (160 things alight at seven each, and a house's 700)
  }
  sheet(k, max = 800) { return this.sheets[k] || (this.sheets[k] = new Sheet(this.scene, this.mat, max)); }
  spark(x, y, z, r = 0.3) { const a = this.S.array, o = this.i * 4; a[o] = x + (Math.random() - 0.5) * r; a[o + 1] = y; a[o + 2] = z + (Math.random() - 0.5) * r; a[o + 3] = G.uTime.value - Math.random() * 0.2; this.i = (this.i + 1) % SPARKS; this.S.needsUpdate = true; }
  clear() { for (const k in this.sheets) { this.sheets[k].begin(); this.sheets[k].end(); } }
}

// One fire's flames as a thing of its own, that can be put somewhere, scaled, and turned down (userData.u.uPower): a campfire's
let singleG = null;
function singles() {
  if (singleG) return singleG;
  const L = [[0, 0, 1, 0.8], [0.26, 0.1, 0.62, 0.6], [-0.25, 0.13, 0.72, 0.6], [0.05, -0.28, 0.55, 0.62], [-0.08, 0.05, 1.18, 0.5]], q = quad(), n = q.attributes.position.count, P = [], U = [], O = [], I = [];
  L.forEach((o, i) => { P.push(...q.attributes.position.array); U.push(...q.attributes.uv.array); for (let k = 0; k < n; k++) O.push(...o); for (const v of q.index.array) I.push(v + i * n); });
  singleG = new THREE.BufferGeometry(); singleG.setIndex(I); for (const [k, a, s] of [['position', P, 3], ['uv', U, 2], ['aO', O, 4]]) singleG.setAttribute(k, new THREE.BufferAttribute(new Float32Array(a), s));
  return singleG;
}
export function makeFlame(w = 0.9, h = 1.5) {
  const u = { uTime: G.uTime, uWind: G.uWind, uPower: { value: 1 }, uSeed: { value: Math.random() * 10 } };
  const m = new THREE.Mesh(singles(), new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: u, defines: { SINGLE: '' }, ...blend })); m.scale.set(w * 1.15, h, w * 1.15); m.frustumCulled = false; m.renderOrder = 3;
  const grp = new THREE.Group(); grp.add(m); grp.userData.u = u; return grp;
}
