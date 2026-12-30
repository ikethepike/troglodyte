// Waterfalls where creeks cross a caprock ledge: the water of them. A veil of falling water leaving the
// lip, churning foam where it lands in the plunge pool, and drifting spray. The ledge, the ring of cliff
// and the pool are carved into the ground itself (worldgen.js sample(): the amphitheatre).
import * as THREE from 'three';
import { W, riseOf, riseK, groundAt, floodAt, spillway } from './worldgen.js';
import { G } from '../render/materials.js';
import { mulberry32, clamp } from '../util/noise.js';

const VEIL_V = /* glsl */`
// aKt / aKb: the stage-rise coefficients of the creek at the lip and of the pool below (worldgen riseK);
// aOff: the unit direction across the fall, times -1..1 across the veil (a flood widens it)
attribute vec3 aKt, aKb, aOff;
attribute vec2 aDev; uniform float uFlash, uFlood, uDrought;
varying vec2 vUv; varying vec3 vW;
void main(){
  vUv = uv; // (aDev: how far the creek itself stands from the range's flood, at the lip and in the pool: tellFalls)
  float rt = uFlash * aKt.x + uFlood * aKt.y - uDrought * aKt.z + aDev.x, rb = uFlash * aKb.x + uFlood * aKb.y - uDrought * aKb.z + aDev.y;
  vec3 p = position + aOff * max(rt, 0.0) * 3.0;
  p.y += mix(rb, rt, uv.y);
  vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const VEIL_F = /* glsl */`
uniform float uTime; uniform float uFlow; uniform float uFrozen;
uniform float uAmb; uniform vec4 uTorchP;
float litBy(vec3 w){ vec3 d = w - uTorchP.xyz; return uAmb + uTorchP.w * 1.6 / (1.0 + dot(d, d) * 0.08); }

varying vec2 vUv; varying vec3 vW;
float h21(vec2 p){ p = fract(mod(p, 289.0)*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
void main(){
  // ropes of water racing down, thinning and breaking into gaps toward the edges and the foot
  float x = vUv.x, y = vUv.y;
  // in a long hard freeze the veil stops: icicles and a frozen curtain
  float sp = (2.2 + uFlow * 2.0) * (1.0 - uFrozen);
  float s1 = vn(vec2(x * 14.0, y * 2.0 + uTime * sp)); // (y runs up from the foot: + carries the pattern down)
  float s2 = vn(vec2(x * 37.0 + 3.0, y * 5.0 + uTime * sp * 1.6));
  float body = s1 * 0.65 + s2 * 0.45;
  // ragged sides: strands peel off the edges and wander as they fall
  float ex = x + (vn(vec2(y * 5.0 + uTime * sp * 0.7, x * 2.0)) - 0.5) * 0.16;
  float edge = smoothstep(0.0, 0.2, ex) * smoothstep(1.0, 0.8, ex);
  // the foot dissolves into the churn
  float foot = smoothstep(-0.02, 0.035, y + (vn(vec2(x * 9.0, uTime * 3.0)) - 0.5) * 0.05);
  float thin = mix(0.32, 0.6, min(y, 1.0)) - uFlow * 0.15;
  // (the body of it is water from side to side, however little is coming over: only its edges and its foot fray)
  float core = smoothstep(0.02, 0.3, edge) * smoothstep(0.1, 0.5, foot);
  if (body * edge * foot < thin && core < 0.55 + (s2 - 0.5) * 0.5) discard;
  vec3 c = mix(vec3(0.4, 0.45, 0.47), vec3(0.62, 0.66, 0.68), smoothstep(thin - 0.3, thin, body * edge)); // between the ropes the sheet is thinner, and darker with the rock behind it
  c = mix(c, vec3(1.0, 0.99, 0.95), smoothstep(thin, thin + 0.35, body));
  // short flecks racing down the ropes, so the water is seen to fall (the ropes alone are too smooth along
  // their length to show it)
  c *= mix(1.0, 0.58 + 0.55 * vn(vec2(x * 30.0, y * 14.0 + uTime * sp * 6.0)), 1.0 - uFrozen);
  c = mix(c, vec3(0.72, 0.78, 0.8) * (0.8 + 0.25 * body), uFrozen);
  // (lit as the rest of the world is: grey in the dusk, gone in a black cave unless the torch finds it)
  gl_FragColor = vec4(c * min(1.0, litBy(vW)), 1.0);
}`;
const FOAM_V = /* glsl */`
attribute vec3 aKb; attribute vec2 aDev; uniform float uFlash, uFlood, uDrought;
varying vec2 vUv; varying vec3 vW;
void main(){ vUv = uv; vec3 p = position; p.y += uFlash * aKb.x + uFlood * aKb.y - uDrought * aKb.z + aDev.y; // (rides the pool's stage)
  vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FOAM_F = /* glsl */`
uniform float uTime; varying vec2 vUv; varying vec3 vW;
uniform float uAmb; uniform vec4 uTorchP;
float litBy(vec3 w){ vec3 d = w - uTorchP.xyz; return uAmb + uTorchP.w * 1.6 / (1.0 + dot(d, d) * 0.08); }

float h21(vec2 p){ p = fract(mod(p, 289.0)*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
uniform float uFrozen;
void main(){
  if (uFrozen > 0.5) discard; // (under the ice)
  vec2 d = vUv - 0.5; float r = length(d) * 2.0;
  float n = vn(vW.xz * 1.7 + vec2(uTime * 0.9, -uTime * 0.6)) * 0.6 + vn(vW.xz * 4.0 - uTime * 1.3) * 0.4;
  if (n < r * 0.8 + 0.02) discard;
  gl_FragColor = vec4(vec3(0.95, 0.95, 0.9) * (0.75 + n * 0.3) * min(1.0, litBy(vW)), 1.0);
}`;
const SPRAY_V = /* glsl */`
attribute vec4 aSeed; uniform float uTime; uniform vec3 uBase; uniform float uR, uH; uniform float uAmb; uniform vec4 uTorchP;
varying float vA;
void main(){
  float t = fract(uTime * (0.25 + aSeed.w * 0.25) + aSeed.x);
  float a = aSeed.y * 6.2831, r = uR * (0.3 + aSeed.z * 0.9) * (0.5 + t);
  vec3 p = uBase + vec3(cos(a) * r, t * uH * (0.4 + aSeed.w * 0.6), sin(a) * r);
  vec3 dT = p - uTorchP.xyz;
  vA = (1.0 - t) * 0.8 * min(1.0, uAmb + uTorchP.w * 1.6 / (1.0 + dot(dT, dT) * 0.08)); // (spray glints only where there's light to catch)
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (1.0 + aSeed.w * 2.0) * 9.0 / max(1.0, -mv.z) + 1.0;
}`;
const SPRAY_F = /* glsl */`
varying float vA;
void main(){ vec2 d = gl_PointCoord - 0.5; if (dot(d, d) > 0.25) discard; gl_FragColor = vec4(vec3(0.75, 0.78, 0.78) * vA * 0.6, 1.0); }`;

export function buildWaterfalls(game) {
  const out = [];
  const scene = game.scene;
  const veilU = { uTime: G.uTime, uFlow: { value: 0 }, uFrozen: { value: 0 }, uFlash: G.uFlash, uFlood: G.uFlood, uDrought: G.uDrought, uAmb: G.uAmb, uTorchP: G.uTorchP };
  const veilMat = new THREE.ShaderMaterial({ vertexShader: VEIL_V, fragmentShader: VEIL_F, uniforms: veilU, side: THREE.DoubleSide });
  const foamMat = new THREE.ShaderMaterial({ vertexShader: FOAM_V, fragmentShader: FOAM_F, uniforms: veilU });
  // the creek's stage-rise coefficients at the lip and in the pool below (shared with the water and waterAt)
  const kAt = (f) => { if (f.dam === 'company') { const r = W.rivers.find((q) => q[0].outlet), p = r?.[0]; if (p) return [[0, 0.8, 0], [p.kf || 0, p.ks || 0, p.kd || 0], p, null]; } // (a lake's lip)
    let lip = null, bd = 1e9, pool = null; for (const r of W.rivers) for (let i = 0; i < r.length - 1; i++) { if (!r[i].fall) continue; const d = Math.hypot(r[i].x - f.x, r[i].z - f.z); if (d < bd) { bd = d; lip = r[i]; pool = r[i + 1]; } }
    return lip ? [[lip.kf || 0, lip.ks || 0, lip.kd || 0], [pool.kf || 0, pool.ks || 0, pool.kd || 0], pool, lip] : [[0, 0, 0], [0, 0, 0], null, null]; };
  for (const f of W.falls || []) {
    const rnd = mulberry32(Math.floor(f.x * 7 + f.z * 3) >>> 0);
    let dx = f.x2 - f.x, dz = f.z2 - f.z;
    const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    const px = -dz, pz = dx; // across the creek
    const drop = f.top - f.bottom, hw = Math.max(0.35, f.w * 0.95);
    const thick = Math.min(hw * 0.45, 0.1 + drop * 0.045); // (how far the middle of the sheet stands out: a wide low dam's hardly does)
    const reach = Math.min(1.6, 0.25 + f.w * 0.35) + drop * 0.04;
    // the veil: leaves the lip nearly flat and curves down (a free-falling sheet)
    const mill = f.dam === 'mill' ? spillway(f) : null; // (over a mill's dam it runs down the planks of the apron, between its walls)
    const S = 10, pos = [], uv = [], idx = [], kt = [], kb = [], ao = [], [KT, KB, poolP, lipP] = kAt(f);
    // the ledge is the ground, drawn on a lattice that can't stand truly vertical: each row of the veil
    // clears the drawn face (out from the lip until the ground across the veil lies below it)
    let clear = 0.15;
    const offs = [], ys = [];
    for (let i = 0; i <= S; i++) {
      const t = i / S, y = f.top + 0.05 - t * (drop + 0.2);
      let off = Math.max(reach * Math.sqrt(t) + 0.15, clear);
      for (; off < reach + 6; off += 0.1) {
        let gmax = -1e9; for (const v of [-1, -0.5, 0, 0.5, 1]) { const a = v * hw * (1 + t * 0.25); gmax = Math.max(gmax, groundAt(f.x + dx * off + px * a, f.z + dz * off + pz * a)); }
        if (gmax < y - 0.25 || t === 1 && gmax < y + 0.3) break;
      }
      if (mill) { // (from just back of the sill, over it, and down: an even step along the boards each)
        off = i === 0 ? -0.12 : i === 1 ? mill.z0 - 0.05 : mill.z0 + (mill.foot - mill.z0) * (i - 1) / (S - 1);
        ys.push(f.bottom + (i < 2 ? mill.y0 + 0.13 - i * 0.03 : mill.at(off) + 0.1 - 0.02 * i / S));
      }
      clear = off; offs.push(off);
    }
    for (let i = 0; i <= S; i++) {
      const t = i / S, off = offs[i], y = ys[i] ?? f.top + 0.05 - t * (drop + 0.2);
      for (let j = 0; j <= 4; j++) {
        const v = j / 4, a = (v - 0.5) * 2 * (mill ? mill.sw : hw * (1 + t * 0.25));
        const o = off + (mill ? 0 : 1) * (1 - Math.abs(v - 0.5) * 2) * (2 - (1 - Math.abs(v - 0.5) * 2)) * thick * Math.min(1, t * 5); // (thick in the middle: seen from the side it is not a sheet of paper)
        pos.push(f.x + dx * o + px * a, y, f.z + dz * o + pz * a);
        uv.push(v, 1 - t); kt.push(...KT); kb.push(...KB); if (mill) ao.push(0, 0, 0); else ao.push(px * (v * 2 - 1), 0, pz * (v * 2 - 1)); // (walls either side: a flood only deepens it)
      }
    }
    for (let i = 0; i < S; i++) for (let j = 0; j < 4; j++) { const a = i * 5 + j; idx.push(a, a + 5, a + 1, a + 1, a + 5, a + 6); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aKt', new THREE.Float32BufferAttribute(kt, 3)); g.setAttribute('aKb', new THREE.Float32BufferAttribute(kb, 3)); g.setAttribute('aOff', new THREE.Float32BufferAttribute(ao, 3));
    g.setIndex(idx);
    g.setAttribute('aDev', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    const veil = new THREE.Mesh(g, veilMat);
    scene.add(veil);
    // plunge pool: churning foam where the water lands
    const bx = f.x + dx * (offs[S] + 0.2), bz = f.z + dz * (offs[S] + 0.2);
    const pr = mill ? hw + 0.7 : hw * 1.5 + 1.2;
    const fg = new THREE.PlaneGeometry(pr * 2, pr * 2, 12, 12); fg.rotateX(-Math.PI / 2); fg.translate(bx, f.bottom + 0.06, bz);
    { const q = fg.attributes.position, up = Math.min(0.5, drop * 0.06); for (let k = 0; k < q.count; k++) { const e = Math.max(0, 1 - Math.hypot(q.getX(k) - bx, q.getZ(k) - bz) / pr); q.setY(k, q.getY(k) + e * e * up); } } // (heaped up where it lands, by how far it came)
    fg.setAttribute('aKb', new THREE.Float32BufferAttribute(new Array(fg.attributes.position.count).fill(KB).flat(), 3));
    fg.setAttribute('aDev', new THREE.Float32BufferAttribute(new Float32Array(fg.attributes.position.count * 2), 2));
    const foam = new THREE.Mesh(fg, foamMat);
    scene.add(foam);
    const rec = { f, x: bx, z: bz, y: f.bottom, drop, veil, foam, hw, thick, reach, pr, dx, dz, pool: poolP, lip: lipP, dev: [0, 0], offs, blocks: [], cols: [] }; // (debug.js / tools: what was drawn where)
    if (f.dam) {
      // a dam's spillway: the structure itself is built with the dam (landmarks.js)
      const N = 120, sg = new THREE.BufferGeometry(), seed = new Float32Array(N * 4);
      for (let i = 0; i < seed.length; i++) seed[i] = rnd();
      sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
      sg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
      const spray = new THREE.Points(sg, new THREE.ShaderMaterial({ vertexShader: SPRAY_V, fragmentShader: SPRAY_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uTime: G.uTime, uAmb: G.uAmb, uTorchP: G.uTorchP, uBase: { value: new THREE.Vector3(bx, f.bottom + 0.1, bz) }, uR: { value: pr * 0.7 }, uH: { value: Math.min(2, drop * 0.4) } } }));
      spray.frustumCulled = false; scene.add(spray);
      rec.spray = spray; out.push(rec);
      continue;
    }
    // (the ledge, the cliff round the pool and the pool itself are the ground: worldgen.js sample(),
    // the amphitheatre; their bare rock comes from the steep-ground rules in chunkWorker.js)
    // spray
    const N = 420, sg = new THREE.BufferGeometry(), seed = new Float32Array(N * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = rnd();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    sg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    const spray = new THREE.Points(sg, new THREE.ShaderMaterial({ vertexShader: SPRAY_V, fragmentShader: SPRAY_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: G.uTime, uAmb: G.uAmb, uTorchP: G.uTorchP, uBase: { value: new THREE.Vector3(bx, f.bottom + 0.2, bz) }, uR: { value: pr }, uH: { value: Math.min(6, drop * 0.5) } } }));
    spray.frustumCulled = false;
    scene.add(spray);
    rec.spray = spray; out.push(rec);
  }
  return { list: out, veilU };
}

// each fall told how its own creek stands (game/runoff.js), against the range's flood that the shaders know
export function tellFalls(F) {
  for (const R of F.list) {
    const d = [R.lip, R.pool].map((p) => (p ? riseOf(p) - riseK(p.kf || 0, p.ks || 0, p.kd || 0) : 0)); if (Math.abs(d[0] - R.dev[0]) + Math.abs(d[1] - R.dev[1]) < 0.002) continue;
    R.dev = d; for (const m of [R.veil, R.foam]) { const at = m.geometry.attributes.aDev, a = at.array; for (let i = 0; i < a.length; i += 2) { a[i] = d[0]; a[i + 1] = d[1]; } at.needsUpdate = true; }
  }
}
// under the falling water of one of them: which, and the side of it you are on (1 out in front, -1 behind); else null
export function underFall(F, x, y, z) {
  if (!F || F.veilU.uFrozen.value > 0.5) return null;
  for (const R of F.list) {
    if (R.dry || R.drop < 2 || Math.abs(R.x - x) > 12 || Math.abs(R.z - z) > 12) continue;
    const f = R.f, ex = x - f.x, ez = z - f.z, u = ex * R.dx + ez * R.dz, v = -ex * R.dz + ez * R.dx, t = clamp((f.top - y - 1.5) / (R.drop + 0.2), 0, 1); if (y > f.top - Math.min(2.5, R.drop * 0.5) || y < f.bottom - 3) continue; // (not on the lip of it: there it only takes you over)
    const i = t * 10, a = Math.min(9, Math.floor(i)), o = R.offs[a] + (R.offs[a + 1] - R.offs[a]) * (i - a) + R.thick * 0.5; // (at your head)
    if (Math.abs(v) < R.hw * (1 + t * 0.25) + 0.25 && Math.abs(u - o) < R.thick * 0.6 + 0.55) return { R, side: u < o - R.thick * 0.6 - 0.2 ? -1 : 1 };
  }
  return null;
}
// one with nothing going over it any more (the company's dam gone: jams.js), or with it again
export function dryFall(R, dry) { if (!!R.dry === dry) return; R.dry = dry; R.veil.visible = R.foam.visible = !dry; if (dry) R.spray.visible = false; }
export function updateWaterfalls(F, dt, camPos, ice = 0) {
  // (one sheet's quickness for them all: the nearest one's, by how its own creek runs)
  let n = null, nd = 1e9; for (const f of F.list) { const d = Math.hypot(f.x - camPos.x, f.z - camPos.z); if (d < nd && !f.dry) { nd = d; n = f; } }
  const q = n && (n.lip || n.pool), A = q ? floodAt(q.ri, q.ix) : W.flood, v = Math.min(1.5, (A.fast || 0) + (A.slow || 0) + (A.e || 0)); F.veilU.uFlow.value += (v - F.veilU.uFlow.value) * Math.min(1, dt * 2);
  F.veilU.uFrozen.value += ((ice > 9 ? 1 : 0) - F.veilU.uFrozen.value) * 0.01;
  for (const f of F.list) f.spray.visible = !f.dry && F.veilU.uFrozen.value < 0.5 && Math.hypot(f.x - camPos.x, f.z - camPos.z) < 160;
}
