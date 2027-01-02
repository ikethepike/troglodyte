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
uniform vec3 uBoxMin, uBoxMax, uAmb, uGlowCol, uSunK, uSunDir;
uniform vec2 uWind;
uniform float uTime, uSteps, uDrift, uGround0, uGroundR, uDens, uHs, uTint, uRise;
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
    vec2 sp = (p.xz - uWind * h * uDrift - uBoxMin.xz) / bs; float lod = log2(1.0 + h * 0.055);
    float src = textureLod(tSrc, sp, lod).r;
    float rho = src * smoothstep(0.0, 3.0, h) * (1.0 - smoothstep(uHs * 0.45, uHs, h));
    if (rho < 0.004) continue;
    // (the billows ride up with it, and are bigger the higher they have got)
    vec3 q = (p - vec3(uWind.x * 5.5, uRise, uWind.y * 5.5) * uTime) * 0.075 / (1.0 + h * 0.012);
    float nn = fbm(q);
    float body = sqrt(rho); // (thick at the heart, ragged at the edge)
    rho = body * smoothstep(0.5 - body * 0.55, 0.8 - body * 0.4, nn) * uDens;
    if (rho < 0.0005) continue;
    float a = 1.0 - exp(-rho * dt);
    // the side of it the sun is on: is there less of it that way?
    float sh = textureLod(tSrc, sp + uSunDir.xz * (8.0 + h * 0.15) / bs, lod).r, lit = clamp(0.55 + (src - sh) * 1.6 + 0.35 * uSunDir.y, 0.0, 1.0), fold = smoothstep(0.35, 0.8, nn);
    // billows lit on their tops and dark in their folds and at the column's foot; orange from the fire below
    vec3 Ls = mix(vec3(1.0, 0.97, 0.92), vec3(0.2, 0.185, 0.175), uTint * exp(-h / 70.0)) * (uAmb * (0.4 + 0.6 * fold) + uSunK * lit * (0.25 + 0.75 * fold)) * (0.55 + 0.45 * smoothstep(0.0, 40.0, h))
      + uGlowCol * s0.r * exp(-h / (4.0 + uTint * 14.0)) * (0.3 + 0.7 * fold);
    C += T * a * Ls; T *= 1.0 - a;
  }
  gl_FragColor = vec4(C, 1.0 - T);
}`;

// A single fire's smoke: a plume that rises as its heat drives it and bends over as the wind takes it (Briggs: the rise goes as the
// distance to the two thirds), drawing in air and widening all the way. Raymarched in its own box, in billows that are born small at the
// foot and grow with it, lit from the side the sun is and by the fire below.
const PLUME_V = /* glsl */`
varying vec4 vP; void main(){ vP = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); gl_Position = vP; }`;
const PLUME_F = /* glsl */`
precision highp float;
uniform sampler2D tDepth; uniform mat4 uInvProj, uCamWorld; uniform vec3 uBoxMin, uBoxMax, uSrc, uAmb, uSunDir, uSunK; uniform vec4 uShape; // K (how it bends), r0, H, phase
uniform vec4 uLook; // density, tint, glow, seed
uniform vec2 uDir; uniform float uTime, uSteps; varying vec4 vP;
float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }
void main(){
  vec2 uv = vP.xy / vP.w * 0.5 + 0.5; float z = texture2D(tDepth, uv).x;
  vec4 vp = uInvProj * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); vp /= vp.w;
  vec3 ro = uCamWorld[3].xyz, rv = (uCamWorld * vec4(vp.xyz, 1.0)).xyz - ro; float sceneD = z >= 0.99999 ? 1e5 : length(rv); vec3 rd = normalize(rv);
  vec3 inv = 1.0 / rd, t0 = (uBoxMin - ro) * inv, t1 = (uBoxMax - ro) * inv, tn = min(t0, t1), tf = max(t0, t1);
  float ta = max(max(tn.x, tn.y), max(tn.z, 0.0)), tb = min(min(min(tf.x, tf.y), tf.z), sceneD); if (tb <= ta) discard;
  float n = uSteps, dt = (tb - ta) / n, t = ta + dt * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + uTime) * 43758.5453), T = 1.0; vec3 C = vec3(0.0);
  float K = uShape.x, r0 = uShape.y, H = uShape.z;
  for (int i = 0; i < 40; i++) {
    if (float(i) >= n || T < 0.03) break;
    vec3 p = ro + rd * t - uSrc; t += dt; float h = p.y; if (h < 0.0 || h > H) continue;
    float kh = K * h, x = kh * sqrt(kh), sl = 1.5 * K * sqrt(kh), rr = r0 + 0.17 * h + 0.09 * x;
    vec2 d = p.xz - uDir * x; float al = dot(d, uDir) / sqrt(1.0 + sl * sl), ac = d.x * uDir.y - d.y * uDir.x, u = length(vec2(al, ac)) / rr; if (u > 1.35) continue;
    // (counted in its own widths up it, so that the billows widen as it does)
    vec3 q = vec3(al / rr, log(rr / r0) * 5.0 - uShape.w, ac / rr) * 1.9 + uLook.w;
    float nn = vn3(q) * 0.6 + vn3(q * 2.2 + 5.0) * 0.27 + vn3(q * 4.7 - 3.0) * 0.13;
    float rho = (1.0 - smoothstep(0.35, 0.8, u + (0.5 - nn) * 2.4)) * uLook.x * pow(r0 / rr, 0.95) * (1.0 - smoothstep(0.45, 1.0, h / H)) * smoothstep(0.0, 0.25 + r0 * 0.7, h);
    if (rho < 0.002) continue;
    float a = 1.0 - exp(-rho * dt);
    vec3 nrm = normalize(vec3(d.x, 0.25 * rr, d.y) + 1e-4); float lit = 0.5 + 0.5 * dot(nrm, uSunDir), fold = smoothstep(0.35, 0.72, nn);
    vec3 alb = mix(vec3(1.0, 0.97, 0.92), vec3(0.17, 0.165, 0.165), uLook.y);
    vec3 L = alb * (uAmb * (0.25 + 0.75 * fold) + uSunK * lit * (0.2 + 1.1 * fold)) + vec3(1.0, 0.36, 0.08) * uLook.z * exp(-h / (0.8 + r0 * 1.6)) * 0.5;
    C += T * a * L; T *= 1.0 - a;
  }
  gl_FragColor = vec4(C, 1.0 - T);
}`;
// A tornado (game/twister.js): a column that turns, from the ground to the cloud, narrow at its foot and wide where it hangs from;
// a skirt of dust and earth thrown up round the foot; and the lowered cloud over it, turning with it. Each marched in turns of its own.
const FUNNEL_F = /* glsl */`
precision highp float;
uniform sampler2D tDepth; uniform mat4 uInvProj, uCamWorld; uniform vec3 uBoxMin, uBoxMax, uAt, uAmb, uSunK, uSunDir, uHaze; uniform vec4 uF; // R, height, how far down it has come, how thick the air
uniform vec2 uLean; uniform float uTime, uSteps; varying vec4 vP;
float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }
vec2 turn(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
void main(){
  vec2 uv = vP.xy / vP.w * 0.5 + 0.5; float z = texture2D(tDepth, uv).x;
  vec4 vp = uInvProj * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); vp /= vp.w;
  vec3 ro = uCamWorld[3].xyz, rv = (uCamWorld * vec4(vp.xyz, 1.0)).xyz - ro; float sceneD = z >= 0.99999 ? 1e5 : length(rv); vec3 rd = normalize(rv);
  vec3 inv = 1.0 / rd, t0 = (uBoxMin - ro) * inv, t1 = (uBoxMax - ro) * inv, tn = min(t0, t1), tf = max(t0, t1);
  float ta = max(max(tn.x, tn.y), max(tn.z, 0.0)), tb = min(min(min(tf.x, tf.y), tf.z), sceneD); if (tb <= ta) discard;
  float n = uSteps, dt = (tb - ta) / n, t = ta + dt * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + uTime) * 43758.5453), T = 1.0; vec3 C = vec3(0.0);
  float R = uF.x, H = uF.y;
  for (int i = 0; i < 64; i++) {
    if (float(i) >= n || T < 0.03) break;
    vec3 p = ro + rd * t - uAt; t += dt; float h = p.y / H; if (h < -0.06 || h > 1.0) continue; h = max(h, 0.0);
    float down = smoothstep(1.0 - uF.z * 1.08, 1.0 - uF.z * 1.08 + 0.12, h); // (how far down out of the cloud it has reached)
    vec2 d = p.xz - uLean * h * h - vec2(sin(h * 5.0 + uTime * 0.5), cos(h * 4.0 + uTime * 0.37)) * R * 0.3 * h * (1.0 - h); float l = length(d);
    float rr = R * (0.34 + 0.5 * h + 2.1 * pow(h, 5.0)), rho = 0.0, earth = 0.0, nn = 0.5;
    if (l < rr * 1.5) { // the column: streaks wound up it
      vec3 q = vec3(turn(d, uTime * 2.3 + h * 7.0) / rr * 1.5, p.y * 0.035 - uTime * 1.1); nn = vn3(q) * 0.62 + vn3(q * 2.7 + 4.0) * 0.38;
      rho = (1.0 - smoothstep(0.62, 1.05, l / rr + (0.5 - nn) * 0.55)) * 0.16 * down;
    }
    float sk = R * (1.0 + 1.3 * smoothstep(0.0, 0.16, h)); // the skirt
    if (h < 0.26 && l < sk * 1.5 && uF.z > 0.8) {
      vec3 q = vec3(turn(d, uTime * 1.5) * 0.045, p.y * 0.05 - uTime * 0.9); float m = vn3(q) * 0.6 + vn3(q * 2.4 + 9.0) * 0.4;
      float s = (1.0 - smoothstep(0.45, 1.1, l / sk + (0.5 - m) * 1.1)) * (1.0 - smoothstep(0.03, 0.24, h + (0.5 - m) * 0.12)) * 0.07 * smoothstep(0.8, 1.0, uF.z); earth = s / (rho + s + 1e-4); nn = mix(nn, m, earth); rho += s;
    }
    if (h > 0.74) { // the cloud it hangs from
      vec3 q = vec3(turn(d, uTime * 0.16) * 0.02, p.y * 0.022); float m = vn3(q) * 0.6 + vn3(q * 2.3 + 2.0) * 0.4, s = (1.0 - smoothstep(0.35, 1.0, l / 215.0 + (0.5 - m) * 0.6)) * smoothstep(0.74, 0.92, h + (m - 0.5) * 0.16) * 0.05 * smoothstep(0.0, 0.35, uF.z); nn = mix(nn, m, s / (rho + s + 1e-4)); rho += s;
    }
    if (rho < 0.001) continue;
    float a = 1.0 - exp(-rho * dt); vec3 nrm = normalize(vec3(d.x, -0.3 * rr, d.y) + 1e-4); float lit = 0.5 + 0.5 * dot(nrm, uSunDir), fold = smoothstep(0.3, 0.72, nn);
    vec3 alb = mix(mix(vec3(0.50, 0.53, 0.52), vec3(0.36, 0.40, 0.38), h), vec3(0.62, 0.46, 0.32), earth);
    vec3 L = alb * (uAmb * (0.3 + 0.9 * fold) * (1.25 - 0.45 * h) + uSunK * lit * fold * 0.6); L = mix(L, uHaze, 1.0 - exp(-t * uF.w));
    C += T * a * L; T *= 1.0 - a;
  }
  gl_FragColor = vec4(C, 1.0 - T);
}`;
const PLUMES = 10, REACH = 320, MS = 5.5; // (how many at once, how far off (m), and the wind in m/s to one of the shader's units)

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
      uDrift: { value: 0.5 }, uGround0: { value: 0 }, uGroundR: { value: 1 }, uDens: { value: 0.12 }, uHs: { value: 80 }, uTint: { value: 0 }, uRise: { value: 3 }, uSunK: { value: new THREE.Vector3() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    };
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.u, depthTest: false, depthWrite: false });
    this.scene = new THREE.Scene();
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); q.frustumCulled = false; this.scene.add(q);
    this.plumes = new Set(); this.any = 0; this.pool = []; this.scene2 = new THREE.Scene(); this.plumeSteps = 26;
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < PLUMES; i++) {
      const u = { tDepth: this.u.tDepth, uInvProj: this.u.uInvProj, uCamWorld: this.u.uCamWorld, uTime: this.u.uTime, uAmb: { value: new THREE.Vector3() }, uSunK: { value: new THREE.Vector3() }, uSunDir: { value: new THREE.Vector3() }, uSteps: { value: this.plumeSteps }, uBoxMin: { value: new THREE.Vector3() }, uBoxMax: { value: new THREE.Vector3() }, uSrc: { value: new THREE.Vector3() }, uShape: { value: new THREE.Vector4(0, 1, 1, 0) }, uLook: { value: new THREE.Vector4() }, uDir: { value: new THREE.Vector2(1, 0) } };
      const m = new THREE.Mesh(box, new THREE.ShaderMaterial({ vertexShader: PLUME_V, fragmentShader: PLUME_F, uniforms: u, side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
      m.frustumCulled = false; m.visible = false; this.scene2.add(m); this.pool.push(m);
    }
    { // (one tornado at a time)
      const u = { tDepth: this.u.tDepth, uInvProj: this.u.uInvProj, uCamWorld: this.u.uCamWorld, uTime: this.u.uTime, uAmb: { value: new THREE.Vector3() }, uSunK: { value: new THREE.Vector3() }, uSunDir: { value: new THREE.Vector3() }, uSteps: { value: 44 }, uBoxMin: { value: new THREE.Vector3() }, uBoxMax: { value: new THREE.Vector3(1, 1, 1) }, uAt: { value: new THREE.Vector3() }, uHaze: { value: new THREE.Vector3() }, uF: { value: new THREE.Vector4(30, 300, 0, 0) }, uLean: { value: new THREE.Vector2() } };
      const m = this.funnel = new THREE.Mesh(box); m.material = new THREE.ShaderMaterial({ vertexShader: PLUME_V, fragmentShader: FUNNEL_F, uniforms: u, side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, blending: this.pool[0].material.blending, blendEquation: this.pool[0].material.blendEquation, blendSrc: this.pool[0].material.blendSrc, blendDst: this.pool[0].material.blendDst, blendSrcAlpha: this.pool[0].material.blendSrcAlpha, blendDstAlpha: this.pool[0].material.blendDstAlpha });
      m.frustumCulled = false; m.visible = false; m.renderOrder = -1; this.scene2.add(m);
    }
    this.empty = new THREE.DataTexture(new Uint8Array(4), 1, 1); this.empty.needsUpdate = true;
  }
  resize(w, h) { this.rt.setSize(Math.max(1, Math.floor(w * this.res)), Math.max(1, Math.floor(h * this.res))); }
  get texture() { return this.active || this.drawn ? this.rt.texture : this.empty; }

  // the burning cells (wildfire.js draw()): {x, z, y, f, flame}. Rebuilds the box and the source texture.
  setFire(cells, wind, light) {
    if (!cells.length) { this.active = false; this.hs = 0; return; }
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const b of cells) { x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x); z0 = Math.min(z0, b.z); z1 = Math.max(z1, b.z); y0 = Math.min(y0, b.y); y1 = Math.max(y1, b.y); }
    // how hard it burns, all told, is how fast it climbs, and so how far it leans and how high it gets: a fire in the leaves smokes low
    // through the trees, a run in the crowns stands up a column over the ridge
    let F1 = 0; for (const b of cells) F1 = Math.max(F1, b.flame || 1); const MW = cells.reduce((a, b) => a + (b.flame || 1) ** 2 * 0.35, 0), rise = 1.8 + 1.5 * Math.cbrt(MW);
    const hs = Math.min(230, 28 + 26 * Math.sqrt(MW)); this.hs = this.hs ? this.hs + (hs - this.hs) * 0.02 : hs * 0.7; const top = this.hs + 10; // (it is a while building)
    this.u.uHs.value = this.hs; this.u.uRise.value = rise; this.u.uTint.value = Math.min(0.85, F1 / 14); this.u.uDens.value = 0.05 + Math.min(0.13, F1 * 0.013);
    this.u.uDrift.value = 5.5 / rise * 0.7; // (seconds of wind, as the shader's units go, per metre of rise)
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
      heat[j * N + i] += Math.min(1, 0.3 + (b.flame || 2) / 6) * Math.min(4, (CELL * CELL) / ((S / N) * (S / N)));
    }
    // (spread over a few metres: burning cells side by side send up one smoke, not one each)
    const r = Math.max(1, Math.min(6, Math.round(7 / (S / N)))), tmp = new Float32Array(N * N);
    for (const [A, B, st, ln] of [[heat, tmp, 1, N], [tmp, heat, N, 1], [heat, tmp, 1, N], [tmp, heat, N, 1]]) for (let l = 0; l < N; l++) for (let q = 0; q < N; q++) { let s = 0; for (let w = -r; w <= r; w++) { const p = q + w; if (p >= 0 && p < N) s += A[l * ln + p * st]; } B[l * ln + q * st] = s / (2 * r + 1); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, x = x0 + (i + 0.5) * S / N, z = z0 + (j + 0.5) * S / N;
      const gi = Math.min(GRID - 1, Math.max(0, Math.floor((x + HALF) / CELL))), gj = Math.min(GRID - 1, Math.max(0, Math.floor((z + HALF) / CELL)));
      D[k * 4] = Math.min(255, heat[k] * 255); D[k * 4 + 1] = Math.min(1, Math.max(0, (W.H[gj * GRID + gi] - g0) / gR)) * 255; D[k * 4 + 3] = 255;
    }
    this.src.needsUpdate = true;
    this.u.uWind.value.copy(wind);
    { const p = this.post.plumeLight; this.u.uAmb.value.set(0.185, 0.2, 0.225).multiplyScalar(p?.amb ?? light * 0.5); this.u.uSunK.value.set(0.33, 0.33, 0.32).multiplyScalar(p?.sun ?? 0); if (p) this.u.uSunDir.value.copy(p.dir); }
    this.active = true;
  }

  // the plumes near enough to be drawn as such, the nearest last; the rest are left to their points. eye: the camera's matrix; wind (shader units);
  // light: { amb, sun (how bright), dir (to the sun) }
  setPlumes(eye, wind, light) {
    const L = []; this.any = 0;
    for (const p of this.plumes) { const d = Math.hypot(p.at.x - eye[12], p.at.z - eye[14]), on = this.enabled && d < REACH; if (on && p.rate > 0.02) L.push([d / (1 + p.r0), d, p]); p.points.visible = !on && p.rate > 0.02; }
    L.sort((a, b) => a[0] - b[0]); for (const [, , p] of L.slice(PLUMES)) p.points.visible = true;
    const N = L.slice(0, PLUMES).sort((a, b) => b[1] - a[1]), W = Math.hypot(wind.x, wind.y), dx = W > 0.001 ? wind.x / W : 1, dz = W > 0.001 ? wind.y / W : 0;
    this.pool.forEach((m, i) => {
      const p = N[i]?.[2]; m.visible = !!p; if (!p) return; this.any++;
      const u = m.material.uniforms, H0 = Math.min(120, 8 + 38 * Math.pow(p.q, 0.42)), U = W * MS * (0.22 + 0.78 * Math.min(1, H0 / 45)), rise = 1.6 * Math.cbrt(8.8 * p.q), K = U / rise, H = Math.min(H0, K > 0 ? Math.pow(H0 * 1.3, 2 / 3) / K : H0);
      const X = Math.pow(K * H, 1.5), R = (p.r0 + 0.17 * H + 0.09 * X) * 1.2, A = p.at, b0 = u.uBoxMin.value.set(A.x + Math.min(0, dx * X) - R, A.y, A.z + Math.min(0, dz * X) - R), b1 = u.uBoxMax.value.set(A.x + Math.max(0, dx * X) + R, A.y + H, A.z + Math.max(0, dz * X) + R);
      m.position.addVectors(b0, b1).multiplyScalar(0.5); m.scale.subVectors(b1, b0); m.renderOrder = i;
      // (the climb of it in its own widths, kept by the plume: a change in the wind must not throw all its billows about)
      const now = this.u.uTime.value, w = Math.min(9, 1.1 + 2.2 * Math.cbrt(p.q * 8.8)); p.phase = (p.phase || 0) + Math.min(0.5, Math.max(0, now - (p.then ?? now))) * w / (p.r0 * 2.4 + 0.9) * 0.9; p.then = now;
      u.uSrc.value.copy(A); u.uShape.value.set(K, p.r0, H, p.phase); u.uLook.value.set(p.dens * Math.min(1, p.rate), p.tint, p.glow, p.seed); u.uDir.value.set(dx, dz);
      u.uAmb.value.set(0.185, 0.2, 0.225).multiplyScalar(light.amb); u.uSunK.value.set(0.33, 0.33, 0.32).multiplyScalar(light.sun); u.uSunDir.value.copy(light.dir); u.uSteps.value = this.plumeSteps;
    });
  }

  // the tornado, if there is one (game/twister.js): { x, y, z, hx, hz, R, k }; light as setPlumes has it, haze: the air's colour and how thick it is
  setFunnel(T, light, haze, thick) {
    const m = this.funnel; m.visible = !!T && T.k > 0.01 && this.enabled; if (!m.visible) return; const u = m.material.uniforms, H = 290, w = 225;
    u.uBoxMin.value.set(T.x - w, T.y - 14, T.z - w); u.uBoxMax.value.set(T.x + w, T.y + H, T.z + w); m.position.set(T.x, T.y + (H - 14) / 2, T.z); m.scale.set(2 * w, H + 14, 2 * w);
    u.uAt.value.set(T.x, T.y, T.z); u.uF.value.set(T.R * (0.35 + 0.65 * T.k), H, T.k, thick); u.uLean.value.set(-T.hx * 70, -T.hz * 70);
    u.uAmb.value.set(0.185, 0.21, 0.2).multiplyScalar(light.amb); u.uSunK.value.set(0.33, 0.33, 0.32).multiplyScalar(light.sun); u.uSunDir.value.copy(light.dir); u.uHaze.value.set(haze.r, haze.g, haze.b); u.uSteps.value = Math.round(this.plumeSteps * 1.7);
  }
  get drawn() { return this.any || this.funnel.visible; }

  render(r, cam, time) {
    this.u.uTime.value = time; this.u.uSteps.value = this.steps;
    if (!this.active && !this.drawn) return;
    r.setRenderTarget(this.rt);
    if (this.active) r.render(this.scene, cam); else { r.getClearColor(_c); const a = r.getClearAlpha(); r.setClearColor(0, 0); r.clear(true, false, false); r.setClearColor(_c, a); }
    if (this.drawn) { const auto = r.autoClear; r.autoClear = false; r.render(this.scene2, this.eye); r.autoClear = auto; }
  }
}
const _c = new THREE.Color();
