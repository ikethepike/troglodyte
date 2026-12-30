// What a flood carries, and what stops it. Logs and brush come down on high water and lodge against a road bridge: the creek
// backs up behind them, over the bottom and toward the road, till the jam lets go or the bridge does, and what stood behind it goes down
// the valley at once (game/loose.js). A creek that has been up leaves its bed changed: bars on the insides of its bends and
// where it slackens, the outsides and the steeps dug out, a ford you knew too deep (bedload.js). And the company's dam, which has stood
// thirty years without a hand on it, can go too.
import * as THREE from 'three';
import { W, CHUNK, HALF, CELL, GRID, height, riseOf, riverRaw, clearing, setFell, scourNode } from '../world/worldgen.js';
import { dryFall } from '../world/waterfalls.js';
import { prep, M, merge } from '../world/geometries.js';
import { MATS } from '../render/materials.js';
import { STANDING } from '../world/structure/structure.js';
import { bedload } from './bedload.js';
import { clamp, smoothstep, mulberry32 } from '../util/noise.js';
// (metres of water behind it that takes each kind of bridge off its seats, sound)
const HOLDS = { stringer: 1.5, kingpost: 1.8, queenpost: 2.0, covered: 2.1, girder: 2.3, pony: 2.5 };

export class Jams {
  constructor(game) { this.game = game; this.list = null; this.acc = 0; this.bedT = 0; this.crest = new Map(); this.dam = null; }
  init() {
    if (this.list) return this.list; this.list = [];
    (W.roadBridges || []).forEach((B, k) => {
      if (B.out) return; const q = riverRaw(B.x, B.z), r = W.rivers[q.ri]; if (!r || q.d > 6) return; let i = q.i; const p = r[i];
      const l = Math.hypot(r[Math.min(r.length - 1, i + 2)].x - r[Math.max(0, i - 2)].x, r[Math.min(r.length - 1, i + 2)].z - r[Math.max(0, i - 2)].z) || 1, dx = (r[Math.min(r.length - 1, i + 2)].x - r[Math.max(0, i - 2)].x) / l, dz = (r[Math.min(r.length - 1, i + 2)].z - r[Math.max(0, i - 2)].z) / l;
      this.list.push({ k, B, ri: q.ri, i, p, dx, dz, jam: 0, down: false, S: null, job: null, tried: false, holds: (HOLDS[B.kind] || 2) * (1.05 - 0.55 * (B.age ?? 0.4)) });
    });
    if (W.reservoir) this.dam = new CompanyDam(this.game, W.reservoir);
    return this.list;
  }
  ponds() { return (this.list || []).filter((J) => J.S?.pond && !J.S.dead && J.S.level > J.S.lvl0 + 0.12).map((J) => J.S.pond); }
  update(dt) {
    const g = this.game; this.init(); let woke = this.dam?.update(dt) || null;
    for (const J of this.list) if (J.job) { const t0 = performance.now(); let D; do D = J.job.next().done; while (!D && performance.now() - t0 < 1.5); if (D) { J.job = null; if (J.S.dead || !J.S.pond) this.drop(J); else this.show(J); } }
    if ((this.acc += dt) >= 0.5) { const s = this.acc; this.acc = 0; for (const J of this.list) woke = this.step(J, s) || woke; }
    if ((this.bedT += dt) >= 2) { this.bedT = 0; this.bed(); }
    return woke;
  }
  step(J, dt) {
    if (J.down) return null; const g = this.game, { B, p } = J, A = g.runoff.at(J.ri, J.i), st = A.fast * 0.7 + A.slow * 0.6 + (A.e || 0), was = J.jam;
    // what comes down: more off more country, off burnt ground, on a wave that has been through a dam; a short span catches more of it
    if (st > 0.5) J.jam = Math.min(1, J.jam + dt * (st - 0.5) * Math.min(2, Math.sqrt((p.area || 60) / 100)) * Math.min(1.6, 8 / B.span) * 0.006 * (1 + 2 * (A.ash || 0) + 2 * Math.min(1, A.e || 0)));
    else if (J.jam) J.jam = Math.max(0, J.jam - dt / 1200 * 0.06); // (it rots, and is picked at)
    if (J.jam > 0.25 && !J.S && !J.tried) this.pond(J);
    if (Math.floor(J.jam * 8) !== Math.floor(was * 8)) this.pile(J);
    const S = J.S; if (!S || J.job || !S.pond) return null;
    // the water behind it: as high as the jam will hold what is coming
    const to = S.lvl0 + (S.spill - 0.04 - S.lvl0) * clamp(J.jam * 1.5 * smoothstep(0.1, 0.8, st), 0, 1), Q = (p.area || 60) * 1.2e-3 * (1 + 12 * st), a = Math.max(60, g.slides.areaAt(S, S.level)), L0 = S.level, up0 = L0 > S.lvl0 + 0.12;
    const L = to > L0 ? Math.min(to, L0 + Q * 72 * dt / a) : Math.max(to, L0 - dt * 0.03); if (Math.abs(L - L0) > 1e-4) { g.slides.setLevel(S, L); this.show(J); if (L > S.lvl0 + 0.12 !== up0) { g.slides.showPonds(); g._still = null; } }
    const P = g.player.pos, d = Math.hypot(P.x - B.x, P.z - B.z);
    if (!J.told && L - S.lvl0 > 0.5 && d < 160 && !g.sleeping) { J.told = true; g.toast?.('Logs and brush have lodged against the bridge, and the creek is backing up behind them.'); }
    if (L - S.lvl0 > J.holds || J.jam > 0.55 && Math.random() < dt * 0.004 * ((L - S.lvl0) / J.holds) ** 3) return this.go(J, L - S.lvl0 > J.holds * 0.6);
    return null;
  }
  // the ground behind it surveyed as a slide dam's is (slides.js), with the drift for a wall across the opening
  pond(J) {
    const { B, p } = J, r = W.rivers[J.ri], crest = B.deck + 0.1; J.tried = true; if (J.i < 8 || J.i > r.length - 6) return;
    const uv = (x, z) => [(x - B.x) * B.ux + (z - B.z) * B.uz, (x - B.x) * J.dx + (z - B.z) * J.dz];
    const S = J.S = { beaver: true, jam: true, rec: { dam: { state: 'full' } }, ri: J.ri, iDam: J.i, iu: J.i - 4, idn: J.i + 4, lvl0: p.lvl, level: p.lvl, R: 130, crest, spill: null, pond: null, mesh: null, wall: (x, z) => { const [u, v] = uv(x, z); return Math.abs(v) < 4 && Math.abs(u) < B.span / 2 + 3 ? crest : -1e9; } };
    S.past = (x, z) => { const [u, v] = uv(x, z); return v > -1.6 && v < 12 && Math.abs(u) < B.span / 2 + 6; };
    J.job = this.game.slides.survey(S);
  }
  show(J) { const S = J.S; if (S?.mesh) S.mesh.visible = S.level > S.lvl0 + 0.12; }
  drop(J) { const S = J.S; J.S = null; if (S?.mesh) { this.game.scene.remove(S.mesh); S.mesh.geometry.dispose(); } if (S) S.dead = true; this.game.slides.showPonds(); this.game._still = null; }
  // the drift itself, piled on its upstream side
  pile(J) {
    const g = this.game, { B, p } = J; if (J.mesh) { g.scene.remove(J.mesh); J.mesh.geometry.dispose(); J.mesh = null; } if (J.jam < 0.1 || J.down) return;
    const rnd = mulberry32((B.x * 7 + B.z * 13) >>> 0), P = [], n = Math.round(6 + J.jam * 46), W2 = Math.min(B.span / 2 - 0.3, p.w + 2.5), H = (B.deck - 0.4 - (p.lvl - 0.3)) * Math.min(1, 0.25 + J.jam), yaw = Math.atan2(B.ux, B.uz);
    for (let k = 0; k < n; k++) {
      const big = k % 5 === 0, L = big ? 3 + rnd() * 4 : 1 + rnd() * 2, R = big ? 0.13 + rnd() * 0.13 : 0.03 + rnd() * 0.05, h = rnd(), u = (rnd() * 2 - 1) * W2, v = -2.3 - rnd() * (0.6 + 2 * J.jam) * (1 - h * 0.6);
      P.push(prep(new THREE.CylinderGeometry(R * 0.8, R, L, big ? 7 : 4), rnd() < 0.3 ? [0.52, 0.47, 0.4] : [0.3, 0.25, 0.2], M(B.ux * u + J.dx * v, h * H, B.uz * u + J.dz * v, Math.PI / 2 + (rnd() - 0.5) * 0.7, yaw + (rnd() - 0.5) * 1.3, 0)));
    }
    const m = J.mesh = new THREE.Mesh(merge(P), MATS.build); P.forEach((q) => q.dispose()); m.position.set(B.x, p.lvl - 0.3, B.z); m.castShadow = m.receiveShadow = true; g.scene.add(m);
  }
  // it lets go: the drift, and if there was water enough on it the bridge as well
  go(J, bridge = true) {
    const g = this.game, S = J.S, { B } = J, P = g.player.pos, d = Math.hypot(P.x - B.x, P.z - B.z), m3 = S ? g.slides.volume(S, S.lvl0, S.level) : 0, r = W.rivers[J.ri], q = r[Math.min(r.length - 1, J.i + 3)];
    J.jam = 0; J.tried = false; J.told = false; this.pile(J); if (S) this.drop(J); g.loose.release(J.ri, J.i, q.x, q.z, q.w + 2, m3, 5);
    if (bridge) this.fell(J);
    if (g.sleeping) return d < 300 ? (bridge ? 'You wake to timber breaking and a rush of water. The road bridge has gone.' : 'You wake to a rush of water down the creek.') : null;
    if (d < 700) { g.audio?.crash?.(); g.toast?.(bridge ? (d < 200 ? 'The bridge cracks, lifts off its seats and goes, and the water comes down behind it!' : 'Timber breaking off along the creek, and then a rush of water: a bridge has gone.') : 'The jam at the bridge lets go in a rush.', d < 200); }
    return null;
  }
  fell(J) {
    const g = this.game, B = J.B, S = B.S; J.down = true; B.fell = true; if (!S) return; S.prepare(); const c = new THREE.Vector3(), dir = new THREE.Vector3(J.dx, 0.15, J.dz), hit = [];
    for (const m of S.members) { if (m.state !== STANDING) continue; c.copy(m.obb.c).applyMatrix4(S.M); const u = (c.x - B.x) * B.ux + (c.z - B.z) * B.uz; if (Math.abs(u) < B.span / 2 + 0.3 && c.y > B.deck - 0.9) hit.push(m); }
    g.structures.breakAll(S, hit, dir, 6000, 'flood', []);
  }
  // ---- what each flood near you does to the bed: once, as it goes down
  bed() {
    const g = this.game, H = g.runoff.hydro, P = g.player.pos; if (g.sleeping || !H) return;
    for (const A of H.nodes) {
      const q = A.q, k = A.ri * 4096 + A.m, c = this.crest.get(k) || 0; if (Math.abs(q.x - P.x) > 260 || Math.abs(q.z - P.z) > 260 || q.w > 9) { if (c) this.crest.delete(k); continue; }
      const s = Math.max(0, riseOf(q)); if (s > c && s > 0.15) this.crest.set(k, s);
    }
    if (g.loose.any) return; // (nor while there is water loose on it)
    // (a stream at a time, once all of it that was up is down to a third)
    const by = new Map(); for (const [k, c] of this.crest) { const ri = Math.floor(k / 4096); if (!by.has(ri)) by.set(ri, []); by.get(ri).push([k % 4096, c]); }
    for (const [ri, L] of by) {
      let top = 0, down = true; for (const [m, c] of L) { top = Math.max(top, c); if (riseOf(W.rivers[ri][m]) > c * 0.4) down = false; } if (!down) continue;
      for (const [m] of L) this.crest.delete(ri * 4096 + m); if (top < 0.4) continue;
      L.sort((a, b) => a[0] - b[0]); g.loose.jobs.push(this.lay(ri, L)); return;
    }
  }
  *lay(ri, L) { const T = yield* bedload(W, ri, L, { riverRaw, have: scourNode, keep: (x, z) => clearing(x, z) || (W.roadBridges || []).some((B) => Math.hypot(B.x - x, B.z - z) < B.span / 2 + 4) }); if (T.length) this.game.loose.dig(T); }
  // ---- kept
  toJSON() { return { b: (this.list || []).filter((J) => J.jam > 0.02 || J.down).map((J) => [J.k, +J.jam.toFixed(2), J.down ? 1 : 0]), dam: this.dam?.toJSON() }; }
  fromJSON(d) {
    this.init(); for (const J of this.list) { if (J.S) this.drop(J); J.jam = 0; J.down = J.B.fell = false; J.tried = false; this.pile(J); }
    for (const [k, jam, down] of d?.b || []) { const J = this.list.find((q) => q.k === k); if (J) { J.jam = jam; J.down = J.B.fell = !!down; this.pile(J); } } this.dam?.fromJSON(d?.dam);
  }
}

// The company's dam. A flood that comes at it long enough finds the bad lift in the concrete: it weeps, then it goes, from the
// notch down, and the lake with it, all but what lies under the rubble. What was drowned comes up into the air.
export class CompanyDam {
  constructor(game, R) {
    this.game = game; this.R = R; this.L = W.lakes[R.lid]; this.L.full ??= this.L.level; this.wear = 0; this.t = -1; this.sill = R.bottom + (this.L.full - R.bottom) * 0.3; this.ends = []; this.heads = [];
    // (the creeks that come into it, and how far into it their lines run)
    W.rivers.forEach((r, ri) => { const n = r.length - 1, a = r[n]; let q = 0; while (q <= n && this.within(r[n - q])) q++; if (q && ri !== undefined && a.lvl < this.L.full + 0.6 && !r[0].outlet) { this.heads.push([ri, Math.max(0, n - q - 6)]); for (let i = n - q + 1; i <= n; i++) this.ends.push({ ri, i, p: r[i], fell: 0 }); } });
    this.out = W.rivers.findIndex((r) => r[0].outlet);
  }
  within(p) { const i = Math.floor((p.x + HALF) / CELL), j = Math.floor((p.z + HALF) / CELL); return i >= 0 && j >= 0 && i < GRID && j < GRID && W.lakeId[j * GRID + i] === this.R.lid; }
  // the bed under each of its cells (once: when it is to go)
  beds() { if (!this.hs) { this.hs = Array.from(this.L.cells, (c) => height(-HALF + (c % GRID + 0.5) * CELL, -HALF + (((c / GRID) | 0) + 0.5) * CELL)); } return this.hs; }
  volume(a, b) { let v = 0; for (const h of this.beds()) v += Math.max(0, b - Math.max(a, h)); return v * CELL * CELL; }
  get gone() { return this.t >= 0; }
  update(dt) {
    const g = this.game, R = this.R; if (this.t >= 0) { if (this.t < this.T) this.going(dt); return null; }
    let x = 0; for (const [ri, i] of this.heads) { const A = g.runoff.at(ri, i); x = Math.max(x, A.fast * 0.7 + A.slow * 0.6 + (A.e || 0)); } if (x < 0.95) { this.wear = Math.max(0, this.wear - dt / 9000); return null; }
    const w0 = this.wear, d = Math.hypot(g.player.pos.x - R.x, g.player.pos.z - R.z); this.wear += dt * (x - 0.95) / 90;
    if (w0 < 0.5 && this.wear >= 0.5 && d < 350 && !g.sleeping) g.toast?.('Water is spurting from a joint low in the face of the dam, and it is brown.');
    return this.wear > 1 ? this.fail() : null;
  }
  fail() {
    if (this.t >= 0 || this.out < 0) return null; const g = this.game, R = this.R, d = Math.hypot(g.player.pos.x - R.x, g.player.pos.z - R.z); this.beds(); this.t = 0; this.T = 70; this.crack = 0; g.audio?.slide?.({ x: R.x, z: R.z }, g.player.pos, d, 9);
    if (g.sleeping) { this.going(this.T); return d < 1500 ? 'You wake with the ground shaking and a roar down the valley that does not stop. The company dam has gone.' : null; }
    g.toast?.(d < 900 ? 'The dam goes with a sound like the hill breaking. The whole lake is coming down the valley!' : 'A long way off, a roar that goes on and on. The company dam has gone out.', d < 900); return null;
  }
  going(dt) {
    const g = this.game, L0 = this.L.level; this.t = Math.min(this.T, this.t + dt); const k = smoothstep(0, 1, this.t / this.T), L = this.L.full + (this.sill - this.L.full) * k; this.breach(clamp(this.t / 14, 0, 1)); this.level(L);
    this.pend = (this.pend || 0) + this.volume(L, L0); if ((this.pt = (this.pt || 0) + dt) > 0.25 || this.t >= this.T) { const R = this.R, r = W.rivers[this.out]; g.loose.release(this.out, 2, R.x + R.dx * 9, R.z + R.dz * 9, R.w + 5, this.pend, 0); this.pend = 0; this.pt = 0; }
    if (this.t > 9 && !this.swept) { this.swept = true; g.poles?.flood(this.R.x, this.R.z, this.R.dx, this.R.dz, this.R.bottom + 5); }
    if (this.t >= this.T) this.settled();
  }
  // the blocks in the notch, from the top down
  breach(k) {
    const S = this.R.S, g = this.game; if (!S || k <= this.crack) return; this.crack = k; S.prepare(); const c = new THREE.Vector3(), hit = [], R = this.R, y = this.L.full + 1.2 + (this.sill - this.L.full - 1.2) * k, half = 2 + 5 * k;
    for (const m of S.members) { if (m.state !== STANDING) continue; c.copy(m.obb.c).applyMatrix4(S.M); if (c.y > y && Math.abs(-(c.x - R.x) * R.dz + (c.z - R.z) * R.dx) < half * (0.5 + 0.5 * clamp((c.y - this.sill) / Math.max(1, this.L.full - this.sill), 0, 1))) hit.push(m); }
    if (hit.length) g.structures.breakAll(S, hit, new THREE.Vector3(R.dx, -0.1, R.dz), 9000, 'flood', []);
  }
  level(L) {
    const lid = this.R.lid, d = L - this.L.level; this.L.level = L; const mv = new Map(), F = new Map(); for (const e of this.ends) { const g0 = (e.g ??= height(e.p.x, e.p.z) + 0.12), f = e.p.lvl - Math.min(e.p.lvl, Math.max(L, g0)); mv.set(e.ri * 65536 + e.i, e.fell - f); e.fell = f; if (f > 0) F.set(e.ri * 65536 + e.i, f); } setFell(F);
    for (const q of this.game.falls?.list || []) if (q.f.dam === 'company') dryFall(q, L < this.L.full - 0.25); // (nothing goes over the crest)
    for (const m of this.game.water || []) {
      let I = m.userData.lake; if (!I) { const s = m.geometry.userData.src; I = m.userData.lake = []; for (let v = 0; v < s.length / 2; v++) if (s[v * 2] === -1 - lid || s[v * 2] >= 0 && mv.has(s[v * 2] * 65536 + s[v * 2 + 1])) I.push(v); }
      if (!I.length) continue; const P = m.geometry.attributes.position, s = m.geometry.userData.src; for (const v of I) P.array[v * 3 + 1] += s[v * 2] < 0 ? d : mv.get(s[v * 2] * 65536 + s[v * 2 + 1]); P.needsUpdate = true;
    }
  }
  settled() { const g = this.game, C = new Set(); for (const c of this.L.cells) C.add(g.chunks.key(Math.floor((-HALF + (c % GRID) * CELL) / CHUNK), Math.floor((-HALF + ((c / GRID) | 0) * CELL) / CHUNK))); g.chunks.lake({ lid: this.R.lid, level: this.L.level, full: this.L.full }); for (const c of g.chunks.chunks.values()) if (c.state === 'ready' && C.has(g.chunks.key(c.cx, c.cz))) g.chunks.refresh(c); g._still = null; }
  toJSON() { return { w: +this.wear.toFixed(3), g: this.t >= 0 ? 1 : 0 }; }
  fromJSON(d) { this.wear = d?.w || 0; if (d?.g) { this.t = this.T = 70; this.crack = 1; this.level(this.sill); this.settled(); } else if (this.t >= 0) { this.t = -1; this.level(this.L.full); this.settled(); } }
}
