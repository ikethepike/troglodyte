// The trout you can see. How many there are, and where, is creek.js; these are the ones near you, drawn out of its
// counts: so many of a reach's fish as lie in the piece of it round you.
//
//   seeing them  the water is drawn solid (materials.js), so a thing under it is hidden. Each vertex of a fish is slid
//                along your line of sight to the surface: it falls on the same spot of the picture, but at the water's
//                depth, so the bank and the rocks still hide it and the water does not. It takes the water's tone with
//                its depth, and goes under the shine at a low angle: look down into a pool, not across it.
//   holding      nose to the current, each at its lie, moving over a little now and then; up to the top when a hatch
//                is on. They look upstream: come up from below and you get closer. Crouch, and closer again.
//   put down     they go like darts, the ones by them too, lie hidden half a minute or so and come back
//   the run      (creek.js) up the riffles one after another, over the steps, and on the beds a dozen together, red
//                along the side, rolling on the gravel, jumping; under a fall, at the fall. With that on their minds
//                they let you, and other things, much nearer
import * as THREE from 'three';
import { W, waterAt, stainAt } from '../world/worldgen.js';
import { clamp, lerp } from '../util/noise.js';
import { tube, hash3 } from './creatures.js';

const MAX = 48, SEE = 38, TAU = Math.PI * 2;
const hyp = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const turn = (a, b, k) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return a + d * Math.min(1, k); };

// brook trout: dark olive back marbled pale, red-orange belly, the lower fins edged white (nose to +z)
export function troutGeometry() {
  const OL = [0.17, 0.19, 0.11], PALE = [0.38, 0.38, 0.24], BELLY = [0.72, 0.36, 0.16], FIN = [0.62, 0.27, 0.12], EDGE = [0.95, 0.93, 0.86];
  const body = tube([
    { x: 0, y: 0, z: -0.12, w: 0.008, t: 0.012, b: 0.012 },
    { x: 0, y: 0, z: -0.07, w: 0.018, t: 0.026, b: 0.026 },
    { x: 0, y: 0.002, z: 0.0, w: 0.026, t: 0.036, b: 0.034 },
    { x: 0, y: 0.002, z: 0.07, w: 0.024, t: 0.032, b: 0.03 },
    { x: 0, y: 0, z: 0.11, w: 0.014, t: 0.018, b: 0.018 },
    { x: 0, y: -0.002, z: 0.13, w: 0.004, t: 0.006, b: 0.005 },
  ], (u, a, sx, c) => (Math.abs(a) > 2.1 ? BELLY : Math.abs(a) < 1.4 && hash3(c[0] * 60, c[1] * 60, c[2] * 60, 9) > 0.62 ? PALE : OL), { n: 8, capA: 0, capB: 0, vary: 0.08 });
  const P = [...body.attributes.position.array], C = [...body.attributes.color.array];
  const T = (a, b, c, k) => { P.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) C.push(...k); };
  T([0, 0, -0.11], [0, 0.042, -0.172], [0, 0, -0.16], OL); T([0, 0, -0.11], [0, 0, -0.16], [0, -0.042, -0.172], OL);   // the tail, hardly forked
  T([0, 0.03, 0.02], [0, 0.065, -0.02], [0, 0.03, -0.04], PALE); T([0, 0.02, -0.075], [0, 0.036, -0.092], [0, 0.014, -0.092], OL);
  for (const s of [-1, 1]) for (const [z, l] of [[0.062, 1], [-0.025, 0.8]]) { // pectorals and pelvics, spread, each with its white leading edge
    T([s * 0.018, -0.024, z], [s * (0.018 + 0.042 * l), -0.036, z - 0.03 * l], [s * 0.018, -0.028, z - 0.034 * l], FIN);
    T([s * 0.018, -0.022, z + 0.006], [s * (0.02 + 0.045 * l), -0.034, z - 0.03 * l], [s * 0.018, -0.022, z - 0.002], EDGE);
  }
  T([0, -0.02, -0.055], [0, -0.05, -0.085], [0, -0.016, -0.085], FIN);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.computeVertexNormals(); g.scale(1.6, 1.6, 1.6);
  return g;
}

// aFish: the beat of the tail, how hard, the water's level over it, how red it is
// (ink: the line round it, for it writes no depth for post.js to draw one from: the same body a finger's breadth fatter, dark, drawn first)
function troutMaterial(murk, ink) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, transparent: true, depthWrite: false });
  // (the picture's alpha is the water's own mark, how much of a mirror it is: post.js. Leave it be)
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uMurk = murk;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aFish; varying float vUnder, vRed, vLow;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${ink ? 'transformed.xy *= 1.0 + 0.011 / max(0.012, length(position.xy)); transformed.z *= 1.05;' : ''}
        transformed.x += sin(aFish.x + position.z * 11.0) * aFish.y * smoothstep(0.16, -0.27, position.z);
        vRed = aFish.w * smoothstep(0.012, -0.012, position.y);`)
      .replace('#include <project_vertex>', `
        vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        vec4 wp = modelMatrix * mvPosition; float top = aFish.z + 0.2; // (over the water as it is drawn, 12 cm up in a creek, and the ripples)
        vUnder = max(0.0, aFish.z - wp.y); vLow = normalize(cameraPosition - wp.xyz).y;
        if (wp.y < top && aFish.z > wp.y && cameraPosition.y > top + 0.05) wp.xyz = mix(cameraPosition, wp.xyz, (cameraPosition.y - top) / (cameraPosition.y - wp.y));
        mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uMurk; varying float vUnder, vRed, vLow;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.2, 0.05), vRed * 0.7 * step(diffuseColor.b, 0.6));${ink ? '\n        diffuseColor.rgb = vec3(0.012, 0.011, 0.009);' : ''}
        float inW = step(0.004, vUnder);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.052, 0.045), inW * (1.0 - exp(-vUnder * 1.8)));
        diffuseColor.a = mix(1.0, 0.95 * exp(-vUnder * (0.5 + uMurk * 14.0)) * (0.3 + 0.7 * smoothstep(0.04, 0.34, vLow)), inW);`);
  };
  m.customProgramCacheKey = () => (ink ? 'trout2i' : 'trout2');
  return m;
}

export class Trout {
  constructor(game) {
    this.game = game; this.fish = []; this.t = 0; this.murk = { value: 0 }; this.leaps = 0;
    const g = troutGeometry(); this.geo = g;
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); this.a.setUsage(THREE.DynamicDrawUsage);
    const gi = g.clone(); gi.setAttribute('aFish', this.a);
    this.mesh = new THREE.InstancedMesh(gi, troutMaterial(this.murk, false), MAX); this.line = new THREE.InstancedMesh(gi, troutMaterial(this.murk, true), MAX); this.line.instanceMatrix = this.mesh.instanceMatrix;
    [this.line, this.mesh].forEach((m, i) => { m.count = 0; m.frustumCulled = false; m.renderOrder = 1 + i; game.scene.add(m); });
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(0, 0, 0, 'YXZ'); this.s = new THREE.Vector3(); this.p = new THREE.Vector3();
  }
  // one in something's mouth (hung on a bone; out of sight till there is one)
  carried(k = 1) { const m = new THREE.Mesh(this.geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })); m.scale.setScalar(k); m.rotation.set(0, Math.PI / 2, 0.25); m.visible = false; return m; }
  clear() { this.fish.length = 0; this.mesh.count = this.line.count = 0; }

  // the water at a point, if a trout could be in it
  wet(x, z, least = 0.13) {
    const w = waterAt(x, z); if (!w || w.quarry || w.flood || w.ice > 0.8) return null;
    w.depth = w.level - this.game.groundY(x, z); return w.depth >= least ? w : null;
  }
  // a lie in this reach within sight of you: on a bed most of them together over the gravel, else wherever there is
  // depth and an easy current
  lie(q, onBed) {
    const P = this.game.player.pos, r = W.rivers[q.ri]; let best = null, bs = -1e9;
    for (let n = 0; n < 9; n++) {
      const i = onBed ? clamp(q.bi + Math.round((Math.random() - 0.5) * 3), q.a, q.b) : q.a + Math.floor(Math.random() * (q.b - q.a + 1)), p = r[i], o = r[Math.min(r.length - 1, i + 1)];
      const f = Math.random(), a = Math.random() * TAU, off = Math.random() * Math.min(p.w, 3.5) * (onBed ? 0.95 : 0.8), x = lerp(p.x, o.x, f) + Math.cos(a) * off, z = lerp(p.z, o.z, f) + Math.sin(a) * off, d = hyp(x, z, P.x, P.z);
      if (d > SEE || onBed && hyp(x, z, q.bx, q.bz) > 4.5 || stainAt(x, z) > 0.12) continue;
      const w = this.wet(x, z); if (!w) continue;
      const s = (onBed ? -Math.abs(w.depth - 0.3) : Math.min(w.depth, 0.9) * 1.6) - (w.vel ?? 0.4) * (onBed ? 0.1 : 0.5) + Math.random() * 0.5;
      if (s > bs) { bs = s; best = { x, z, w, i }; }
    }
    return best;
  }
  add(L, q, o = {}) {
    if (this.fish.length >= MAX || !L) return null;
    const w = L.w, run = this.game.creek.run, f = { x: L.x, z: L.z, hx: L.x, hz: L.z, lv: w.level, dep: w.depth, fx: w.fx || 0, fz: w.fz || 0, vel: w.vel ?? 0.1, y: 0, yaw: 0, ph: Math.random() * TAU, st: 'hold', t: 0, q, i: L.i, k: 0.62 + Math.random() * 0.38, in: 0, mv: 2 + Math.random() * 8, look: Math.random() * 0.5, roll: 0, pitch: 0, beat: 0, red: run > 0.2 ? run * (0.45 + Math.random() * 0.55) : 0.08, lake: !!w.lake, ...o };
    f.yaw = f.lake ? Math.random() * TAU : Math.atan2(-f.fx, -f.fz); f.y = this.deep(f); this.fish.push(f); return f;
  }
  deep(f) { return f.lv - clamp(f.dep * 0.5, 0.07, 0.3); }

  // as many of them about you as the creek has here
  stock() {
    const g = this.game, P = g.player.pos, C = g.creek, F = this.fish;
    for (let i = F.length - 1; i >= 0; i--) if (F[i].gone || hyp(F[i].x, F[i].z, P.x, P.z) > SEE + 14) F.splice(i, 1);
    if (g.env.indoor || g.inCave) { F.length = 0; return; }
    { const r = g.runoff.near(P.x, P.z); this.murk.value += (clamp((r.up || 0) * 0.8 - 0.1, 0, 1) - this.murk.value) * 0.4; }
    if (P.y - g.groundY(P.x, P.z) > 40) return;   // (from the air there is nothing to see)
    for (const q of C.reaches) {
      if (q.base < 0.2 && q.dead < 0.5 || hyp(q.x, q.z, P.x, P.z) > q.len * 0.7 + SEE) continue;
      const r = W.rivers[q.ri]; let k = 0, n = 0; for (let i = q.a; i <= q.b; i++) { n++; if (hyp(r[i].x, r[i].z, P.x, P.z) < SEE) k++; }
      if (!k) continue;
      const mine = F.filter((f) => f.q === q && !f.dead), onBed = q.bed && C.run > 0.2 && hyp(q.bx, q.bz, P.x, P.z) < SEE;
      if (q.dead > 0.5 && !F.some((f) => f.q === q && f.dead)) for (let i = 0; i < Math.min(5, q.dead); i++) { const L = this.lie(q, false); if (L) this.add(L, q, { dead: true, st: 'dead' }); } // (a kill: belly up in the slack, till the coons have them)
      const want = Math.min(onBed ? 24 : 9, Math.round(q.n * (onBed ? 0.85 : k / n)));
      if (mine.length > want + 2) { const f = mine.find((f) => f.st === 'hold' && !this.watched(f)); if (f) f.gone = true; }
      for (let i = mine.length; i < Math.min(want, mine.length + 4); i++) {
        // (some of a run come up the creek to the bed, and you see them come)
        const up = onBed && Math.random() < 0.35, L = this.lie(q, onBed && !up); if (!L || hyp(L.x, L.z, P.x, P.z) < 6 && F.length > 0 && !this.fresh) continue;
        const f = this.add(L, q); if (f && up && L.i > q.bi + 3) f.st = 'run';
      }
    }
    // a pond or a lake off the streams keeps its own (creek.js thick), going round in ones and twos
    let still = 0; for (const f of F) if (f.lake) still++;
    for (let n = 0; n < 4 && still < 6; n++) {
      const a = Math.random() * TAU, d = 6 + Math.random() * 22, x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d, w = this.wet(x, z, 0.35);
      if (!w?.lake || C.reachAt(x, z) || stainAt(x, z) > 0.12) continue;
      if (this.add({ x, z, w, i: 0 }, null)) still++;
    }
    this.fresh = false;
  }
  watched(f) { const P = this.game.player; return hyp(f.x, f.z, P.pos.x, P.pos.z) < 16 && (f.x - P.pos.x) * -Math.sin(P.yaw) + (f.z - P.pos.z) * -Math.cos(P.yaw) > 0; }

  // everything within r of a point goes
  scatter(x, z, r = 3, from = null) {
    for (const f of this.fish) if (!f.dead && f.st !== 'leap' && f.st !== 'hide' && f.st !== 'hook' && hyp(f.x, f.z, x, z) < r) this.dart(f, from || { x, z });
  }
  dart(f, from) {
    // up or down the current, whichever is away; and off to the side of it
    let dx = f.x - from.x, dz = f.z - from.z; const l = Math.hypot(dx, dz) || 1, s = dx * f.fx + dz * f.fz < 0 ? -1 : 1, c = Math.hypot(f.fx, f.fz) || 1;
    dx = dx / l * (f.lake ? 1 : 0.5) + f.fx / c * s + (Math.random() - 0.5) * 0.5; dz = dz / l * (f.lake ? 1 : 0.5) + f.fz / c * s + (Math.random() - 0.5) * 0.5;
    f.st = 'dart'; f.t = 0; f.dy = Math.atan2(dx, dz); f.dv = 3.2 + Math.random() * 1.4;
  }
  // one of them caught (a bear, a raccoon): the nearest to a point → was there one?
  taken(x, z, r = 2.5) { let b = null, bd = r; for (const f of this.fish) if (!f.dead && f.st !== 'hide') { const d = hyp(f.x, f.z, x, z); if (d < bd) { bd = d; b = f; } } if (b) b.gone = true; return !!b; }
  nearest(x, z, r = 6) { let b = null, bd = r; for (const f of this.fish) if (!f.dead && !f.gone && f.st !== 'hide') { const d = hyp(f.x, f.z, x, z); if (d < bd) { bd = d; b = f; } } return b; }

  leap(f, x1, z1, y1, h) {
    f.st = 'leap'; f.t = 0; f.x0 = f.x; f.z0 = f.z; f.y0 = f.lv - 0.05; f.x1 = x1; f.z1 = z1; f.y1 = y1; f.h = h; f.dur = 0.45 + h * 0.45; f.wet = false;
    if (Math.hypot(x1 - f.x, z1 - f.z) > 0.05) f.yaw = Math.atan2(x1 - f.x, z1 - f.z);
    this.splash(f, 0.35); this.leaps++;
  }
  splash(f, k) { const g = this.game, P = g.player.pos; g.hatch?.ring(f.x, f.lv, f.z, k); if (hyp(f.x, f.z, P.x, P.z) < 32) g.audio?.plop?.(f, P, k); }

  update(dt) {
    const g = this.game, P = g.player, C = g.creek, F = this.fish, lvl = g.hatch?.level || 0, run = C.run;
    if ((this.t -= dt) <= 0) { this.t = 1.2; this.stock(); }
    let n = 0; const A = this.a.array;
    for (const f of F) {
      if (f.gone) continue;
      f.t += dt; f.in = Math.min(1, f.in + dt * 1.2);
      if ((f.look -= dt) < 0 && f.st !== 'leap' && f.st !== 'hook') { // (the water it is in, looked up a couple of times a second)
        f.look = 0.5; const w = waterAt(f.x, f.z); if (!w || w.ice > 0.8) { f.gone = true; continue; }
        f.lv = w.level; f.dep = w.level - g.groundY(f.x, f.z); f.vel = w.vel ?? 0.1; if (!f.lake && (w.fx || w.fz)) { f.fx = w.fx; f.fz = w.fz; }
      }
      const dx = P.pos.x - f.x, dz = P.pos.z - f.z, d = Math.hypot(dx, dz);
      let beat = 7 + f.vel * 5, amp = 0.014 + f.vel * 0.008, y = this.deep(f), roll = 0, pitch = 0;
      if (f.dead) { y = f.lv + 0.015; roll = 2.9; amp = 0; }
      else if (f.st === 'hold' || f.st === 'run' || f.st === 'take') {
        const behind = !f.lake && d > 0.1 && (dx * Math.sin(f.yaw) + dz * Math.cos(f.yaw)) / d < -0.45;
        const wary = (P.crouch ? 2.1 : P.noise > 0.3 ? 6 : 4) * (behind ? 0.62 : 1) * (f.red > 0.3 ? 0.6 : 1);
        if (d < wary) { this.dart(f, P.pos); this.scatter(f.x, f.z, 1.8, P.pos); }
      }
      if (f.st === 'hold') {
        // moves over to another lie by it now and then, and back; else hangs there, giving a little with the current
        if ((f.mv -= dt) < 0) {
          f.mv = (f.lake ? 1.5 : 4) + Math.random() * 8; const a = f.lake ? f.yaw + (Math.random() - 0.5) * 1.6 : Math.random() * TAU, r = f.lake ? 2.5 : 0.3 + Math.random() * 0.8, bx = f.lake ? f.x : f.ox ?? (f.ox = f.hx), bz = f.lake ? f.z : f.oz ?? (f.oz = f.hz), w = this.wet(bx + Math.sin(a) * r, bz + Math.cos(a) * r);
          if (w) { f.hx = bx + Math.sin(a) * r; f.hz = bz + Math.cos(a) * r; } else if (f.lake) f.yaw += 1.5;
          if (f.red > 0.4 && Math.random() < 0.5) f.fl = 0.9;                                       // (over on her side, cutting the gravel)
          else if (f.red > 0.4 && Math.random() < 0.12 && d > 2.5) { // (and one goes clear out: at the fall, if there is one over it)
            const q = f.q, top = q?.under ? W.rivers[q.ri][q.a] : null, to = top && hyp(top.x, top.z, f.x, f.z) < 7, a = to ? Math.atan2(top.x - f.x, top.z - f.z) : f.yaw, l = to ? 0.9 : 0.55, x = f.x + Math.sin(a) * l, z = f.z + Math.cos(a) * l;
            if (this.wet(x, z, 0.1)) this.leap(f, x, z, f.lv, to ? 0.7 + Math.random() * 0.5 : 0.3 + Math.random() * 0.3);
          }
          else if (lvl > 0.08 && Math.random() < lvl) f.rise = 0.8;
        }
        if (f.st === 'hold') {
          const ex = f.hx - f.x, ez = f.hz - f.z, l = Math.hypot(ex, ez), sp = Math.min(0.35, l * 1.5); if (l > 0.02) { f.x += ex / l * sp * dt; f.z += ez / l * sp * dt; }
          f.yaw = turn(f.yaw, f.lake ? (l > 0.2 ? Math.atan2(ex, ez) : f.yaw) : Math.atan2(-f.fx, -f.fz) + Math.sin(f.ph * 0.11) * 0.13, dt * 3); amp += sp * 0.03;
          if (f.rise > 0) { const was = f.rise; f.rise -= dt; const u = 1 - Math.abs(f.rise - 0.4) / 0.4; y = lerp(y, f.lv - 0.02, u); pitch = u * 0.5; if (was > 0.4 && f.rise <= 0.4) this.splash(f, 0.28); }
          if (f.fl > 0) { f.fl -= dt; roll = 1.25 * Math.sin(Math.min(1, f.fl / 0.9) * Math.PI); amp = 0.05; beat = 22; }
        }
      } else if (f.st === 'run') {
        // up the line of the creek to the bed, hard through the shallows, over the steps in the air
        const r = W.rivers[f.q.ri], o = r[f.i - 1]; if (f.i <= f.q.bi || !o || f.t > 60) { f.st = 'hold'; f.hx = f.ox = f.x; f.hz = f.oz = f.z; f.mv = 1; }
        else {
          const ex = o.x - f.x, ez = o.z - f.z, l = Math.hypot(ex, ez), sp = f.dep < 0.12 ? 1.5 : 0.75; f.yaw = turn(f.yaw, Math.atan2(ex, ez), dt * 5);
          const up = r[f.i].lvl - o.lvl; // (rivers run from their heads: o is above)
          if (l < 0.5) f.i--; else if (up < -0.16 && l < 1.5 && f.lep !== f.i) { f.lep = f.i; const w = waterAt(o.x, o.z); if (w) this.leap(f, o.x, o.z, w.level, 0.25 + Math.max(0, w.level - f.lv)); f.i--; }
          else { f.x += ex / l * sp * dt; f.z += ez / l * sp * dt; }
          beat = 17; amp = 0.035;
        }
      } else if (f.st === 'take') {
        // to a bait (angling.js), up under it, and there with its nose to it
        const ex = f.tx - f.x, ez = f.tz - f.z, l = Math.hypot(ex, ez), sp = Math.min(0.9, l * 2.5); if (l > 0.14) { f.x += ex / l * sp * dt; f.z += ez / l * sp * dt; f.yaw = turn(f.yaw, Math.atan2(ex, ez), dt * 7); }
        amp += sp * 0.03; beat += sp * 6; if (l < 0.8) { y = lerp(f.lv - 0.1, y, l / 0.8); pitch = 0.3 * (1 - l / 0.8); }
      } else if (f.st === 'hook') {
        // on the line: where that has it, thrashing; or hung from it, out of the water
        beat = 26; amp = 0.05 + (f.tug || 0) * 0.03; y = f.air ? f.ay : f.lv - 0.07; roll = Math.sin(f.t * 9) * 0.7 * (f.tug || 0.5); if (f.air) pitch = 1.25;
      } else if (f.st === 'dart') {
        const sp = f.dv * (1 - f.t * 0.7); f.yaw = turn(f.yaw, f.dy, dt * 16);
        const x = f.x + Math.sin(f.dy) * sp * dt, z = f.z + Math.cos(f.dy) * sp * dt, w = waterAt(x + Math.sin(f.dy) * 0.25, z + Math.cos(f.dy) * 0.25);
        if (w && w.level - g.groundY(x, z) > 0.07) { f.x = x; f.z = z; f.lv = w.level; f.dep = w.level - g.groundY(x, z); } else { const c = Math.atan2(f.fx, f.fz), up = Math.cos(f.dy - c) > 0 ? c : c + Math.PI; f.dy = f.lake ? f.dy + 1.2 : up + (Math.random() - 0.5) * 0.6; }
        beat = 34; amp = 0.05; y -= 0.05 * f.t; if (f.t > 0.95) { f.st = 'hide'; f.t = 0; f.away = (f.red > 0.3 ? 9 : 24) + Math.random() * 22; }
      } else if (f.st === 'hide') {
        // under the bank, till you have gone or kept still a while
        if (f.t > f.away) { if (d > 5 || P.crouch) { f.x = f.hx; f.z = f.hz; f.st = 'hold'; f.in = 0; f.mv = 3; f.look = 0; } else f.t -= 5; }
        if (f.t > 0.5) continue;
      } else if (f.st === 'leap') {
        const u = Math.min(1, f.t / f.dur); f.x = lerp(f.x0, f.x1, u); f.z = lerp(f.z0, f.z1, u); y = lerp(f.y0, f.y1 - 0.05, u) + 4 * f.h * u * (1 - u);
        pitch = clamp(Math.atan2(4 * f.h * (1 - 2 * u) + f.y1 - f.y0, Math.max(0.4, hyp(f.x0, f.z0, f.x1, f.z1))), -1.2, 1.2); beat = 30; amp = 0.05; roll = Math.sin(f.ph) * 0.35;
        if (u >= 1) { f.lv = f.y1; this.splash(f, 0.5); f.look = 0; const go = f.i > (f.q?.bi ?? 1e9) + 1; f.st = go ? 'run' : 'hold'; f.t = 0; f.mv = 2 + Math.random() * 6; }
      }
      f.ph += dt * beat; f.beat = lerp(f.beat, amp, Math.min(1, dt * 8));
      f.y = f.st === 'leap' || f.air || f.dead ? y : lerp(f.y, y, Math.min(1, dt * 6)); f.roll = lerp(f.roll, roll, f.dead ? 1 : Math.min(1, dt * 9)); f.pitch = lerp(f.pitch, pitch, Math.min(1, dt * 12));
      if (n >= MAX) break;
      const k = f.k * (f.st === 'hide' ? 1 - f.t * 2 : f.in);
      this.m4.compose(this.p.set(f.x, f.y, f.z), this.q.setFromEuler(this.e.set(-f.pitch, f.yaw, f.roll)), this.s.setScalar(Math.max(0.01, k)));
      this.mesh.setMatrixAt(n, this.m4); A[n * 4] = f.ph; A[n * 4 + 1] = f.beat; A[n * 4 + 2] = f.dead || f.air || f.st === 'leap' ? -1e4 : f.lv; A[n * 4 + 3] = f.red; n++;
    }
    this.mesh.count = this.line.count = n; if (n) { this.mesh.instanceMatrix.needsUpdate = true; this.a.needsUpdate = true; }
    // what you learn from it
    if (run > 0.3 && (this.lt = (this.lt || 0) - dt) < 0) {
      this.lt = 1; const q = C.bedNear(P.pos.x, P.pos.z, 13, 5); if (q && this.murk.value < 0.5) { let near = 0; for (const f of F) if (f.q === q && f.st !== 'hide') near++; if (near > 3) { g.learn?.('troutrun', { x: q.bx, y: q.y, z: q.bz }); } }
    }
  }
}
