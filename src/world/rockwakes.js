// What a rock in the current does to the water over it: the pillow piled on its upstream side, the two lines of broken water
// drawn off it downstream in a V, and the boil in between. A rock only awash shows no other way, and it is what splits a
// boat (game/boat.js): so they are drawn from the very circles she strikes (chunks.js rockColliders), at the river's own stage
// and speed where each one stands, and nowhere else. Slack water shows nothing; nor does one well down.
import * as THREE from 'three';
import { waterAt } from './worldgen.js';
import { G } from '../render/materials.js';
import { clamp } from '../util/noise.js';

const MAX = 180, NEAR = 78, SLACK = 0.35, SUNK = 0.5; // how many, how far off (m), the least current that shows (m/s), how far under one still does (m)

const V = /* glsl */`
attribute vec3 iPos; attribute vec2 iDir; attribute vec4 iP; // (iP: radius, how far its top stands over the water, the current, a seed)
varying vec2 vS; varying vec4 vP; varying vec3 vW; varying float vA;
void main(){
  float len = iP.x * 2.0 + 1.4 + iP.z * 2.8, wid = iP.x + 0.7 + len * 0.34;
  vS = vec2(mix(-iP.x - 0.7, len, position.x + 0.5), position.z * 2.0 * wid); vP = iP;
  vec3 p = iPos + vec3(iDir.x * vS.x - iDir.y * vS.y, 0.045, iDir.y * vS.x + iDir.x * vS.y);
  p.y += 0.07 * (1.0 - smoothstep(0.0, iP.x + 0.5, length(vS + vec2(iP.x * 0.4, 0.0)))) * min(iP.z, 1.5); // (humped where it goes over)
  float far = distance(p, cameraPosition);
  vA = smoothstep(${SLACK.toFixed(2)}, 0.85, iP.z) * (1.0 - smoothstep(0.06, ${SUNK.toFixed(2)}, -iP.y)) * (1.0 - smoothstep(${(NEAR - 18).toFixed(1)}, ${(NEAR - 3).toFixed(1)}, far));
  vW = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`;
const F = /* glsl */`
uniform float uTime, uAmb; uniform vec4 uTorchP; varying vec2 vS; varying vec4 vP; varying vec3 vW; varying float vA;
float litBy(vec3 w){ vec3 d = w - uTorchP.xyz; return uAmb + uTorchP.w * 1.6 / (1.0 + dot(d, d) * 0.08); }
float h21(vec2 p){ p = fract(mod(p, 289.0)*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
void main(){
  float r = vP.x, s = vS.x, t = abs(vS.y), len = r * 2.0 + 1.4 + vP.z * 2.8, run = clamp(s / len, 0.0, 1.0);
  vec2 q = vec2(s * 2.6 - uTime * vP.z * 2.6, vS.y * 6.5) + vP.w * 40.0; // (carried down on the current)
  float n = vn(q) * 0.5 + vn(q * 2.6 + 5.0) * 0.5;
  float d = length(vec2(s, vS.y)), wob = (vn(vec2(s * 1.1 - uTime * 0.7, vP.w * 9.0)) - 0.5) * 0.25;
  float pillow = (1.0 - smoothstep(0.02, 0.3, abs(d - r - 0.1 + wob * 0.6))) * smoothstep(0.35 * r, -0.4 * r, s); // piled on the upstream side
  float arm = (1.0 - smoothstep(0.05, 0.26 + run * 0.3, abs(t - (r * 0.85 + max(s, 0.0) * 0.27) + wob))) * smoothstep(-0.3, 0.2, s) * (1.0 - run); // the V
  float boil = (1.0 - smoothstep(0.3, 1.0, t / (r * 0.8 + 0.15))) * smoothstep(-0.2, 0.3, s) * pow(1.0 - run, 1.5) * 0.75; // and between them
  float over = vP.y < 0.05 ? (1.0 - smoothstep(0.5 * r, r + 0.1, d)) * 0.55 : 0.0; // breaking over one that is awash
  float w = max(max(pillow, arm), max(boil, over)) * vA;
  if (n < 1.0 - w * 0.68) discard;
  gl_FragColor = vec4(vec3(0.86, 0.83, 0.76) * (0.5 + n * 0.5) * min(1.0, litBy(vW)), 1.0);
}`;

export class RockWakes {
  constructor(game) {
    this.game = game; this.t = 0; this.n = 0; this.rocks = [];
    const g = new THREE.InstancedBufferGeometry(), p = new THREE.PlaneGeometry(1, 1, 10, 6).rotateX(-Math.PI / 2); g.index = p.index; g.setAttribute('position', p.attributes.position);
    this.a = ['iPos', 'iDir', 'iP'].map((k, i) => { const at = new THREE.InstancedBufferAttribute(new Float32Array(MAX * [3, 2, 4][i]), [3, 2, 4][i]); at.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, at); return at; }); g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: V, fragmentShader: F, uniforms: { uTime: G.uTime, uAmb: G.uAmb, uTorchP: G.uTorchP }, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.mesh.frustumCulled = false; game.scene.add(this.mesh);
  }
  // the rocks standing in running water about a place: each one's circles taken together
  about(x, z, far = NEAR) {
    const by = new Map(), now = this.game.time;
    this.game.colliders.query(x, z, far, (c) => {
      if (!c.rock || c.y1 === undefined || (c.dryT > now && c.dryT < now + 40) || Math.hypot(c.x - x, c.z - z) > far) return;
      const w = waterAt(c.x, c.z);
      if (!w || w.lake || w.level < c.y0 + 0.2) { c.dryT = now + 15 + Math.random() * 15; return; } // (on the bank: not asked again for a while)
      const v = w.vel ?? 0, h = c.y1 - w.level; if (v < SLACK || h < -SUNK || w.ice >= 1.5) return;
      const k = (c.rx ?? c.x) + ',' + (c.rz ?? c.z), q = by.get(k); if (!q) { by.set(k, { x: c.x, z: c.z, r: c.r, h, v, y: w.level, fx: w.fx || 0, fz: w.fz || 1 }); return; }
      const d = Math.hypot(c.x - q.x, c.z - q.z), R = Math.max(q.r, c.r, (d + q.r + c.r) / 2), f = d > 1e-3 ? clamp((R - q.r) / d, 0, 1) : 0; q.x += (c.x - q.x) * f; q.z += (c.z - q.z) * f; q.r = R; q.h = Math.max(q.h, h); q.v = Math.max(q.v, v);
    });
    return [...by.values()];
  }
  update(dt) {
    if ((this.t -= dt) > 0) return; this.t = 0.6;
    const P = this.game.player.pos; let L = this.about(P.x, P.z); if (L.length > MAX) L = L.sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)).slice(0, MAX);
    const [A, D, Q] = this.a;
    L.forEach((q, i) => { const l = Math.hypot(q.fx, q.fz) || 1; A.setXYZ(i, q.x, q.y, q.z); D.setXY(i, q.fx / l, q.fz / l); Q.setXYZW(i, q.r, q.h, Math.min(q.v, 3), (Math.abs(q.x * 7.13 + q.z * 3.71)) % 1); });
    this.rocks = L; this.mesh.geometry.instanceCount = this.n = L.length; this.mesh.visible = L.length > 0; if (L.length) for (const a of this.a) a.needsUpdate = true;
  }
}
