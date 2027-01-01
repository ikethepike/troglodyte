// Tracks in snow and mud: boot prints behind you, the split hearts of deer, a bear's broad pads,
// turkey crosses. Fresh snow fills them in; they melt out with the snow.
import * as THREE from 'three';
import { G, SNOW_RISE } from './materials.js';

const N = 1400;
const VS = /* glsl */`
attribute vec4 aT; // kind, birth (snowfall counter), how much snow can stand there, mirror
uniform float uCover;
${SNOW_RISE}
varying vec2 vUv; varying float vA; varying float vKind; varying vec3 vW;
void main(){
  vUv = uv; vKind = aT.x;
  if (aT.w < 0.0) vUv.x = 1.0 - vUv.x;
  float fill = clamp((uCover - aT.y) * 1.6, 0.0, 1.0);
  vA = (1.0 - fill) * (aT.x < 0.0 ? 0.0 : 1.0);
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); w.y += snowRise(instanceMatrix[3].xz) * aT.z; vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FS = /* glsl */`
varying vec2 vUv; varying float vA; varying float vKind; varying vec3 vW;
uniform float uAmb; uniform vec4 uTorchP;
float seg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return 1.0 - smoothstep(0.035, 0.07, length(pa - ba * h)); }
float ell(vec2 p, vec2 c, vec2 r){ vec2 d = (p - c) / r; return 1.0 - smoothstep(0.75, 1.0, dot(d, d)); }
void main(){
  if (vA < 0.02) discard;
  vec2 p = vUv;
  float m = 0.0;
  if (vKind < 0.5) {                       // boot: sole and heel
    m = max(ell(p, vec2(0.5, 0.66), vec2(0.34, 0.3)), ell(p, vec2(0.5, 0.2), vec2(0.3, 0.17)));
  } else if (vKind < 1.5) {                // deer: two pointed halves of a split heart
    m = max(ell(p, vec2(0.36, 0.5), vec2(0.16, 0.42)), ell(p, vec2(0.64, 0.5), vec2(0.16, 0.42)));
    m *= 1.0 - smoothstep(0.85, 0.95, p.y) * 0.5;
  } else if (vKind < 2.5) {                // bear: a broad pad and five toes
    m = ell(p, vec2(0.5, 0.38), vec2(0.42, 0.3));
    for (int i = 0; i < 5; i++) { float fi = float(i); m = max(m, ell(p, vec2(0.14 + fi * 0.18, 0.8 - abs(fi - 2.0) * 0.05), vec2(0.08, 0.1))); }
  } else if (vKind > 3.5) {                // a cat: round, four toes, no claws; a dog: longer, the claws showing
    float dog = step(4.5, vKind);
    m = ell(p, vec2(0.5, 0.3), mix(vec2(0.27, 0.2), vec2(0.2, 0.18), dog));
    for (int i = 0; i < 4; i++) { float fi = float(i) - 1.5, y = (abs(fi) < 1.0 ? 0.74 : 0.6) + dog * (abs(fi) < 1.0 ? 0.04 : 0.0); m = max(m, ell(p, vec2(0.5 + fi * mix(0.23, 0.17, dog), y), vec2(0.1, 0.13))); if (dog > 0.5) m = max(m, ell(p, vec2(0.5 + fi * 0.17, y + 0.17), vec2(0.028, 0.05))); }
  } else {                                 // turkey: three long toes forward, one back
    m = max(max(seg(p, vec2(0.5, 0.32), vec2(0.5, 0.92)), seg(p, vec2(0.5, 0.32), vec2(0.2, 0.75))), max(seg(p, vec2(0.5, 0.32), vec2(0.8, 0.75)), seg(p, vec2(0.5, 0.32), vec2(0.5, 0.1))));
  }
  if (m * vA < 0.05) discard;
  // a print is shadowed snow (or wet, darker mud) pressed down
  // (lit like the snow around it: a grey print doesn't shine out of a dark night)
  vec3 dT = vW - uTorchP.xyz;
  gl_FragColor = vec4(vec3(0.2, 0.21, 0.24) * min(1.0, uAmb + uTorchP.w * 1.6 / (1.0 + dot(dT, dT) * 0.08)), 1.0);
}`;
const SIZE = [[0.15, 0.32], [0.15, 0.19], [0.3, 0.36], [0.24, 0.26], [0.13, 0.13], [0.12, 0.16]]; // a touch larger than life: prints spread and blur in snow // boot, deer, bear, turkey, cat, dog

export class Tracks {
  constructor(scene) {
    const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); g.rotateY(Math.PI);
    this.attr = new THREE.InstancedBufferAttribute(new Float32Array(N * 4).fill(-1), 4);
    g.setAttribute('aT', this.attr);
    this.u = { uCover: { value: 0 }, uSnow: G.uSnow, tSnow: G.tSnow, uMelt: G.uMelt, uAmb: G.uAmb, uTorchP: G.uTorchP };
    const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: this.u, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.mesh = new THREE.InstancedMesh(g, mat, N);
    this.mesh.frustumCulled = false;
    const z = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < N; i++) this.mesh.setMatrixAt(i, z);
    scene.add(this.mesh);
    this.i = 0; this.cover = 0; this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.s = new THREE.Vector3(); this.p = new THREE.Vector3();
    this.dirty = false;
  }
  // kind: 0 boot, 1 deer, 2 bear, 3 turkey, 4 bobcat, 5 fox; side ±1 for left/right
  add(kind, x, y, z, yaw, side = 1) {
    const i = this.i; this.i = (this.i + 1) % N;
    const [w, l] = SIZE[kind], j = (Math.random() - 0.5) * 0.15;
    this.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + j);
    this.mesh.setMatrixAt(i, this.m.compose(this.p.set(x, y + 0.025, z), this.q, this.s.set(w, 1, l)));
    this.attr.setXYZW(i, kind, this.cover, this.holds?.(x, z) ?? 0, side);
    this.dirty = true;
  }
  // a line of prints from (x,z) back along a heading, as if something walked here a while ago
  trail(kind, x, z, yaw, len, groundY, age = 0.3) {
    const stride = kind === 1 ? 0.55 : kind === 2 ? 0.7 : kind === 3 ? 0.3 : kind === 4 ? 0.42 : kind === 5 ? 0.36 : 0.75, wide = kind >= 4 ? 0.02 : 0.09; // (a cat and a fox set the hind foot in the print of the fore: one straight line)
    for (let d = stride, s = 1; d < len; d += stride, s = -s) {
      const px = x - Math.sin(yaw) * d + Math.cos(yaw) * wide * s, pz = z - Math.cos(yaw) * d - Math.sin(yaw) * wide * s;
      this.add(kind, px, groundY(px, pz), pz, yaw, s);
      this.attr.setY((this.i + N - 1) % N, this.cover - age);
    }
  }
  update(dt, env, snow = env.snowCover) {
    // fresh snow fills old prints: count snowfall
    if (env.precipSnow && env.weather.rain > 0.05) this.cover += env.weather.rain * dt / 120;
    if (snow < 0.05) this.cover += dt / 60; // melted out
    this.u.uCover.value = this.cover;
    if (this.dirty) { this.mesh.instanceMatrix.needsUpdate = true; this.attr.needsUpdate = true; this.dirty = false; }
  }
}
