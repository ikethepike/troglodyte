import * as THREE from 'three';
import { W, HALF, GRID, CELL } from '../world/worldgen.js';

// Volumetric wildfire smoke: one raymarched volume over the whole fire front, drawn at a fraction of
// the scene's resolution after the scene (so it can stop at the ground and trees in the depth buffer)
// and composited in the ink pass before the hatching (so it is drawn in the same hand).
//
// The density comes from a small texture of the burning ground (R: how hard it burns, G: ground
// height). Smoke rises off each burning spot, leans downwind as it rises, spreads (a blurrier mip
// higher up) and thins with height; noise carried up and downwind breaks it into billows. It is lit
// by the sky and, near the ground, orange from the fire under it.
const N = 64; // source texture texels across the fire's box

const VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const FRAG = /* glsl */`
precision highp float;
uniform sampler2D tDepth, tSrc;
uniform mat4 uInvProj, uCamWorld;
uniform vec3 uBoxMin, uBoxMax, uAmb, uGlowCol;
uniform vec2 uWind;
uniform float uTime, uSteps, uDrift, uGround0, uGroundR, uDens, uHs;
varying vec2 vUv;
float h21(vec2 p){ p = fract(mod(p, 289.0)*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p){ return vn3(p) * 0.55 + vn3(p * 2.03 + 7.1) * 0.3 + vn3(p * 4.1 - 3.3) * 0.15; }
void main(){
  float z = texture2D(tDepth, vUv).x;
  vec4 vp = uInvProj * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); vp /= vp.w;
  vec3 ro = uCamWorld[3].xyz, wp = (uCamWorld * vec4(vp.xyz, 1.0)).xyz, rv = wp - ro;
  float sceneD = z >= 0.99999 ? 1e5 : length(rv); vec3 rd = normalize(rv);
  // the ray's stretch inside the box, cut short by the ground or a tree
  vec3 inv = 1.0 / rd, t0 = (uBoxMin - ro) * inv, t1 = (uBoxMax - ro) * inv, tn = min(t0, t1), tf = max(t0, t1);
  float ta = max(max(tn.x, tn.y), max(tn.z, 0.0)), tb = min(min(min(tf.x, tf.y), tf.z), sceneD);
  if (tb <= ta) { gl_FragColor = vec4(0.0); return; }
  float L = tb - ta, n = clamp(ceil(L / 2.5), 6.0, uSteps), dt = L / n;
  float t = ta + dt * h21(gl_FragCoord.xy + fract(uTime * 7.31) * 61.0); // (jittered: banding becomes grain, which the ink eats)
  vec2 bs = uBoxMax.xz - uBoxMin.xz;
  float T = 1.0; vec3 C = vec3(0.0);
  for (int i = 0; i < 96; i++) {
    if (float(i) >= n || T < 0.03) break;
    vec3 p = ro + rd * t; t += dt;
    vec4 s0 = textureLod(tSrc, (p.xz - uBoxMin.xz) / bs, 0.0);
    float h = p.y - (uGround0 + s0.g * uGroundR);
    if (h < 0.0) continue;
    // where this smoke came off the ground: upwind, further the higher it has risen
    float src = textureLod(tSrc, (p.xz - uWind * h * uDrift - uBoxMin.xz) / bs, log2(1.0 + h * 0.07)).r;
    float rho = src * smoothstep(0.0, 4.0, h) * exp(-h / uHs);
    if (rho < 0.003) continue;
    vec3 q = (p - vec3(uWind.x, 2.2, uWind.y) * uTime) * 0.05;
    float nn = fbm(q);
    rho *= smoothstep(0.28, 0.72, nn + rho * 0.25) * uDens;
    float a = 1.0 - exp(-rho * dt);
    // billows lit on their tops and dark in their folds and at the column's foot; orange from the fire below
    vec3 Ls = uAmb * (0.2 + 0.8 * nn * nn) * (0.45 + 0.55 * smoothstep(0.0, 90.0, h)) + uGlowCol * s0.r * exp(-h / 14.0);
    C += T * a * Ls; T *= 1.0 - a;
  }
  gl_FragColor = vec4(C, 1.0 - T);
}`;

export class VolSmoke {
  constructor(post) {
    this.post = post;
    this.res = 0.5;     // of the scene's render target, each way
    this.steps = 48;
    this.active = false;
    this.enabled = new URLSearchParams(location.search).get('vsmoke') !== '0';
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.data = new Uint8Array(N * N * 4);
    this.src = new THREE.DataTexture(this.data, N, N, THREE.RGBAFormat);
    this.src.minFilter = THREE.LinearMipmapLinearFilter; this.src.magFilter = THREE.LinearFilter; this.src.generateMipmaps = true;
    this.src.wrapS = this.src.wrapT = THREE.ClampToEdgeWrapping;
    this.u = {
      tDepth: { value: post.rt.depthTexture }, tSrc: { value: this.src },
      uInvProj: post.uniforms.uInvProj, uCamWorld: post.uniforms.uCamWorld,
      uBoxMin: { value: new THREE.Vector3() }, uBoxMax: { value: new THREE.Vector3() },
      uAmb: { value: new THREE.Vector3(0.1, 0.09, 0.08) }, uGlowCol: { value: new THREE.Vector3(1.6, 0.55, 0.12) },
      uWind: { value: new THREE.Vector2() }, uTime: { value: 0 }, uSteps: { value: this.steps },
      uDrift: { value: 0.5 }, uGround0: { value: 0 }, uGroundR: { value: 1 }, uDens: { value: 0.3 }, uHs: { value: 80 },
    };
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.u, depthTest: false, depthWrite: false });
    this.scene = new THREE.Scene();
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); q.frustumCulled = false; this.scene.add(q);
    this.empty = new THREE.DataTexture(new Uint8Array(4), 1, 1); this.empty.needsUpdate = true;
  }
  resize(w, h) { this.rt.setSize(Math.max(1, Math.floor(w * this.res)), Math.max(1, Math.floor(h * this.res))); }
  get texture() { return this.active ? this.rt.texture : this.empty; }

  // the burning cells (wildfire.js draw()): {x, z, y, f, flame}. Rebuilds the box and the source texture.
  setFire(cells, wind, light) {
    if (!cells.length) { this.active = false; return; }
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const b of cells) { x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x); z0 = Math.min(z0, b.z); z1 = Math.max(z1, b.z); y0 = Math.min(y0, b.y); y1 = Math.max(y1, b.y); }
    const top = 260;
    this.u.uDrift.value = 0.55; // (seconds of wind per metre of rise: smoke climbs about 2 m/s)
    // the box: the burning ground, padded, and stretched downwind as far as the column leans
    const pad = 30, dx = wind.x * this.u.uDrift.value * top * 0.6, dz = wind.y * this.u.uDrift.value * top * 0.6;
    x0 = Math.min(x0, x0 + dx) - pad; x1 = Math.max(x1, x1 + dx) + pad; z0 = Math.min(z0, z0 + dz) - pad; z1 = Math.max(z1, z1 + dz) + pad;
    const S = Math.max(x1 - x0, z1 - z0); x1 = x0 + S; z1 = z0 + S; // (square: one texel size both ways)
    const g0 = y0 - 40, gR = y1 - g0 + 60;
    this.u.uBoxMin.value.set(x0, g0, z0); this.u.uBoxMax.value.set(x1, y1 + top, z1);
    this.u.uGround0.value = g0; this.u.uGroundR.value = gR;
    const D = this.data, heat = new Float32Array(N * N);
    for (const b of cells) {
      const i = Math.floor((b.x - x0) / S * N), j = Math.floor((b.z - z0) / S * N);
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      heat[j * N + i] += Math.min(1, 0.25 + (b.flame || 2) / 8) * (CELL * CELL) / ((S / N) * (S / N));
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, x = x0 + (i + 0.5) * S / N, z = z0 + (j + 0.5) * S / N;
      const gi = Math.min(GRID - 1, Math.max(0, Math.floor((x + HALF) / CELL))), gj = Math.min(GRID - 1, Math.max(0, Math.floor((z + HALF) / CELL)));
      D[k * 4] = Math.min(255, heat[k] * 255); D[k * 4 + 1] = Math.min(1, Math.max(0, (W.H[gj * GRID + gi] - g0) / gR)) * 255; D[k * 4 + 3] = 255;
    }
    this.src.needsUpdate = true;
    this.u.uWind.value.copy(wind);
    this.u.uAmb.value.set(0.075, 0.068, 0.06).multiplyScalar(light);
    this.active = true;
  }

  render(r, cam, time) {
    if (!this.active) return;
    this.u.uTime.value = time; this.u.uSteps.value = this.steps;
    r.setRenderTarget(this.rt);
    r.render(this.scene, cam);
  }
}
