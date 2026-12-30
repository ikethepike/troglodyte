// The beavers at work. A colony lives by a slow creek as long as there is young wood in reach of the water: it
// raises a dam of sticks and mud over two or three days, the water backs up behind it over the low ground, and it
// cuts the hardwoods round the shore, the near ones first. When those are gone, or a fire has been through, or a
// flood takes the dam once too often, it goes up or down the valley and begins again. A dam nobody mends holds
// till high water finds it, then goes, and the pond with it, down the creek. In spring the grown young leave to
// find creeks of their own.
//   The ponds the world was made with (terrainGen dams) are the oldest works, and part of the ground: a colony may
// live on one, or have left it. The dams built since are laid over the ground, and their water is the same as a
// slide dam's (slides.js survey, worldgen setPonds): water wherever the ground in the basin is below its level.
import { boxCollider } from '../util/spatial.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { W, HALF, CHUNK, groundAt, forestDensity, cellIndex } from '../world/worldgen.js';
import { M, prep, jitter } from '../world/geometries.js';
import { TREES } from '../world/floraDefs.js';
import { MATS, G } from '../render/materials.js';
import { DAY_SECONDS } from '../render/environment.js';
import { clamp, smoothstep, mulberry32 } from '../util/noise.js';
import { unstand } from '../world/aftermath.js';
const TRIES = Math.round(500 * (HALF / 2048) ** 2); // (places looked at for a dam: so many to the square kilometre, or a bigger country has fewer beavers in it)

const HARD = TREES.filter((t) => !/hemlock|pine|spruce|fir|cedar|snag/.test(t));   // (they don't touch the evergreens if they can help it)
const MUD = [0.25, 0.2, 0.14], STICK = [0.45, 0.38, 0.3], PEEL = [0.68, 0.6, 0.48];
const REACH = 42, MAXC = Math.round(7 * (HALF / 2048) ** 2), h1 = (x, z, s = 0) => { const v = Math.sin(x * 12.9898 + z * 78.233 + s * 37.7) * 43758.5453; return v - Math.floor(v); };

export class Beavers {
  constructor(game) { this.game = game; this.colonies = []; this.dams = []; this.acc = 0; this.going = []; this.nid = 1; this.noteT = 0; }
  get now() { return this.game.absTime(); }
  ponds() { return this.dams.filter((D) => D.S?.pond && !D.S.dead && D.up > 0.05).map((D) => D.S.pond); }

  // ---- as you find them: a colony on most of the old ponds, and here and there a newer dam near one
  init() {
    const rnd = mulberry32(((this.game.seed | 0) * 71 + 1213) | 0);
    for (const D of (W.dams || []).filter((d) => d.kind === 'beaver')) {
      if (rnd() < 0.25) continue;                               // (left long ago)
      const C = this.colony(D.x, D.z, { old: W.dams.indexOf(D), food: 0.35 + rnd() * 0.65, n: 3 + Math.floor(rnd() * 4) });
      if (rnd() < 0.6) this.settle(C, 420, rnd, true);
    }
    // and one off by itself, wherever there is a creek for it
    for (let q = 0; q < 4; q++) { const S = this.site(null, 0, rnd); if (!S) continue; const C = this.colony(S.p.x, S.p.z, { n: 3, food: 0.8 }); if (this.lay(C, S, true)) break; this.colonies.pop(); }
  }
  colony(x, z, o = {}) { const C = { id: this.nid++, x, z, old: -1, food: 1, n: 2, since: this.now, floods: 0, ...o }; this.colonies.push(C); return C; }

  // ---- where they would build: a small slow creek, low banks, young hardwood, room to back water up
  site(from, within, rnd = Math.random) {
    let best = null, bs = 0.6;
    for (let t = 0; t < TRIES; t++) {
      const ri = Math.floor(rnd() * W.rivers.length), r = W.rivers[ri]; if (r.length < 40) continue;
      const i = 12 + Math.floor(rnd() * (r.length - 24)), p = r[i], u = rnd();
      if (p.w < 0.6 || p.w > 3.2 || p.pool || (p.amd || 0) > 0.05 || (p.gorge || 0) > 0.3) continue;
      const d = from ? Math.hypot(p.x - from.x, p.z - from.z) : 0; if (from && (d > within || d < 90)) continue;
      const a = r[i - 8], b = r[i + 6], L = Math.hypot(b.x - a.x, b.z - a.z), s = (a.lvl - b.lvl) / Math.max(L, 1); if (s > 0.045 || s < 0) continue;
      if (r.slice(i - 10, i + 8).some((q) => q.fall || q.pool)) continue;
      if (Math.max(Math.abs(p.x), Math.abs(p.z)) > HALF - 260 || this.crowded(p.x, p.z)) continue;
      const v = (1 - s / 0.05) * 1.1 + this.wood(p.x, p.z) * 1.2 + u * 0.5 - (from ? d / within * 0.4 : 0);
      if (v > bs) { bs = v; best = { ri, i, p, s }; }
    }
    return best;
  }
  crowded(x, z) {
    if (this.dams.some((D) => D.state !== 'gone' && Math.hypot(D.x - x, D.z - z) < 130) || (W.dams || []).some((d) => Math.hypot(d.x - x, d.z - z) < 150)) return true;
    if (this.game.slides?.dams.some((D) => { const q = W.rivers[D.ri][D.iDam]; return Math.hypot(q.x - x, q.z - z) < 200; })) return true;
    if (W.sites.some((q) => q.kind !== 'beaver' && q.kind !== 'overlook' && Math.hypot(q.x - x, q.z - z) < 90)) return true;
    for (const q of [...(W.caves || []), ...(W.mines || []), ...(W.fords || []), ...(W.crossings || []), ...(W.roadBridges || []), ...(this.game.fires || []), ...(this.game.shelters || [])]) if (Math.hypot(q.x - x, q.z - z) < 40) return true;
    for (const q of W.rail || []) if (Math.hypot(q.x - x, q.z - z) < 90) return true;
    for (const L of W.roads || []) for (let i = 0; i < L.length; i += 3) if (Math.hypot(L[i].x - x, L[i].z - z) < 30) return true;
    return false;
  }
  // the young hardwood in reach of the water, 0..1 (what they have cut is cut, and takes years to come again)
  wood(x, z) {
    let s = 0; const C = this.game.env.sunField.data, F = this.game.fire;
    for (let a = 0; a < 8; a++) for (const r of [16, 34]) { const px = x + Math.cos(a * 0.785) * r, pz = z + Math.sin(a * 0.785) * r, k = cellIndex(px, pz); s += forestDensity(px, pz) * (1 - C[k * 4 + 2] / 255 * 0.8) * (F.state[k] >= 2 ? 0 : 1); }
    let v = clamp(s / 16 * 1.3, 0, 1);
    for (const D of this.dams) { const d = Math.hypot(D.x - x, D.z - z); if (d < 90) v *= 1 - D.cut * (1 - d / 120) * (1 - smoothstep(12, 48, this.now - (D.left || this.now))); }
    return v;
  }

  // ---- a dam: begun (or, found: already standing)
  settle(C, within, rnd = Math.random, standing = false) { const S = this.site(C, within, rnd); return S ? this.lay(C, S, standing) : null; }
  lay(C, { ri, i, p }, standing) {
    const r = W.rivers[ri], a = r[i - 2], b = r[i + 2], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, h = 0.9 + h1(p.x, p.z) * 0.6;
    const D = { id: this.nid++, ri, i, x: p.x, z: p.z, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l, h, lvl: p.lvl, up: standing ? 1 : 0, cut: standing ? 0.6 : 0, state: standing ? 'kept' : 'building', by: C.id, day: this.now, left: 0 };
    if (!this.found(D, standing)) return null;
    this.dams.push(D); C.x = D.x; C.z = D.z; C.dam = D.id; C.old = -1; C.since = this.now; this.wet();
    return D;
  }
  // the ground behind it surveyed (slides.js: the same flood over the same grid), and the works put up
  found(D, all = false) {
    const r = W.rivers[D.ri], span = 26, crest = D.lvl + D.h;
    const S = D.S = { beaver: true, rec: { dam: { state: 'full' } }, ri: D.ri, iDam: D.i, iu: D.i - 3, idn: D.i + 4, lvl0: r[D.i].lvl, level: D.lvl, R: 150, crest, spill: null, pond: null, mesh: null,
      wall: (x, z) => { const u = (x - D.x) * D.dx + (z - D.z) * D.dz, v = -(x - D.x) * D.dz + (z - D.z) * D.dx; return u > -0.5 && u < 6.5 && Math.abs(v) < span ? crest : -1e9; } };
    S.past = (x, z) => { const u = (x - D.x) * D.dx + (z - D.z) * D.dz; return u > -1.2 && u < 12 && Math.abs(-(x - D.x) * D.dz + (z - D.z) * D.dx) < span; }; // (the sheet stops at the dam)
    for (const _ of this.game.slides.survey(S));
    if (S.dead || !S.pond || this.game.slides.areaAt(S, S.spill) < 150) { if (S.mesh) this.game.scene.remove(S.mesh); D.S = null; return false; }
    S.pond.beaver = true; D.top = S.spill - 0.04;
    // how far the dam runs either way, till the ground stands above it
    const e = [0, 0]; [-1, 1].forEach((sd, q) => { let v = 1; for (; v < span; v += 0.8) if (groundAt(D.x - D.dz * v * sd, D.z + D.dx * v * sd) > S.spill + 0.15) break; e[q] = v; }); D.e = e;
    this.build(D); this.level(D);
    return true;
  }
  build(D) {
    const rnd = mulberry32((D.x * 11 + D.z * 3 + D.i) >>> 0), ax = -D.dz, az = D.dx, bot = D.lvl - 0.4, H = D.top - bot, P = [];
    const cyl = (r0, r1, L, x, y, z, col, rx, ry, rz) => P.push(prep(new THREE.CylinderGeometry(r0, r1, L, 4), col, M(x, y, z, rx, ry, rz)));
    for (let v = -D.e[0]; v <= D.e[1]; v += 0.7) {
      const x = ax * v, z = az * v, g = groundAt(D.x + x, D.z + z) - bot, top = H + 0.22; if (top - g < 0.05) continue;
      const m = new THREE.DodecahedronGeometry(1, 0); jitter(m, 0.25, Math.floor(rnd() * 999));
      P.push(prep(m, MUD, M(x + D.dx * 0.4, (top + Math.min(0, g)) / 2, z + D.dz * 0.4, 0, rnd() * 3, 0, 0.8, (top - Math.min(0, g)) / 2 + 0.15, 1.4), 0.12));
      for (let k = 0; k < 4; k++) cyl(0.035, 0.045, 1.2 + rnd() * 1.4, x + (rnd() - 0.5) * 0.6 + D.dx * 0.4, top - 0.12 + (rnd() - 0.5) * 0.3, z + (rnd() - 0.5) * 0.6 + D.dz * 0.4, rnd() < 0.45 ? PEEL : STICK, Math.PI / 2 + (rnd() - 0.5) * 0.5, Math.atan2(D.dx, D.dz) + (rnd() - 0.5) * 1.6, 0);
    }
    const g = mergeGeometries(P); P.forEach((q) => q.dispose());
    D.mesh = new THREE.Mesh(g, MATS.build); D.mesh.position.set(D.x, bot, D.z); D.mesh.castShadow = D.mesh.receiveShadow = true;
    // the lodge: a dome of sticks and mud out in the water
    const S = D.S.pond, L = []; let lx = 0, lz = 0, bd = -1; for (let u = 5; u < 26; u += 3) for (let v = -9; v <= 9; v += 3) { const x = D.x - D.dx * u + ax * v, z = D.z - D.dz * u + az * v, dep = D.top - groundAt(x, z), w = waterDepthOk(S, x, z) ? Math.min(dep, 0.8) - Math.abs(u - 14) * 0.01 : -1; if (w > bd) { bd = w; lx = x; lz = z; } }
    if (bd > 0.25) {
      const dome = new THREE.SphereGeometry(2, 9, 6, 0, Math.PI * 2, 0, Math.PI / 2); jitter(dome, 0.3, 3); L.push(prep(dome, MUD, M(0, 0, 0, 0, 0, 0, 1, 0.8, 1), 0.12));
      for (let k = 0; k < 36; k++) { const a = rnd() * 6.283, e = rnd() * 1.2; L.push(prep(new THREE.CylinderGeometry(0.03, 0.04, 1.2 + rnd(), 4), rnd() < 0.35 ? PEEL : STICK, M(Math.cos(a) * Math.cos(e) * 1.8, Math.sin(e) * 1.45, Math.sin(a) * Math.cos(e) * 1.8, rnd() * 3, rnd() * 3, rnd() * 3))); }
      D.lodge = new THREE.Mesh(mergeGeometries(L), MATS.build); L.forEach((q) => q.dispose()); D.lodge.position.set(lx, groundAt(lx, lz), lz); D.lodge.castShadow = D.lodge.receiveShadow = true;
      D.lodge.userData.y1 = Math.max(D.top - 0.75, groundAt(lx, lz) - 0.1); this.game.scene.add(D.lodge);
    }
    this.game.scene.add(D.mesh);
    D.floors = []; for (let v = -D.e[0]; v <= D.e[1]; v += 0.8) { const f = { x: D.x + ax * v + D.dx * 0.4, z: D.z + az * v + D.dz * 0.4, hx: 0.5, hz: 0.5, ca: 1, sa: 0, br: 0.75, y: 0, cross: true }; D.floors.push(f); this.game.floors.push(f); }
    // (and a body: a bank thick at the waist and narrow at the top, as high as it has got: level)
    const m = (D.e[1] - D.e[0]) / 2, l = (D.e[0] + D.e[1]) / 2 + 0.4; D.cols = [0.7, 1.1].map((t) => { const c = boxCollider(D.x + ax * m + D.dx * 0.4, D.z + az * m + D.dz * 0.4, l, t, Math.atan2(az, ax), bot - 2, bot); this.game.colliders.insert(c); return c; });
    if (D.lodge) { const c = { x: D.lodge.position.x, z: D.lodge.position.z, r: 1.6, kind: 0, lodge: true, y0: -1e9, y1: -1e9 }; this.game.colliders.insert(c); D.cols.push(c); }
  }
  // the works and the water at the height they have got to
  level(D) {
    if (!D.S) return;
    const L = Math.max(D.lvl - 0.05, D.lvl + (D.top - D.lvl) * D.up), bot = D.lvl - 0.4, sy = clamp((L + 0.2 - bot) / (D.top + 0.2 - bot), 0.12, 1);
    this.game.slides.setLevel(D.S, L); D.S.mesh.visible = D.up > 0.05;
    D.mesh.scale.y = sy; D.mesh.position.y = bot - (D.up < 0.05 ? 0.5 : 0); D.mesh.updateMatrixWorld();
    for (const f of D.floors) f.y = bot + (D.top - bot + 0.25) * sy;
    if (D.cols) { D.cols[0].y1 = bot + (D.top - bot + 0.2) * sy; D.cols[1].y1 = bot + (D.top - bot) * 0.72 * sy; }
    if (D.lodge) { const k = smoothstep(0.3, 1, D.up); D.lodge.visible = k > 0 || D.state === 'gone'; D.lodge.scale.y = Math.max(0.05, k); D.lodge.position.y = D.lodge.userData.y1; D.lodge.updateMatrixWorld(); if (D.cols?.[2]) D.cols[2].y1 = k > 0 ? D.lodge.userData.y1 + k : -1e9; }
  }
  wet() { this.game.slides.showPonds(); this.game._still = null; }
  // nobody mends it, and the water has it: the pond goes down the creek
  breakOut(D) {
    const g = this.game, P = g.player.pos, d = Math.hypot(D.x - P.x, D.z - P.z), C = this.colonies.find((c) => c.dam === D.id);
    if (C) { C.floods++; }
    D.was = D.up; D.state = C && C.floods < 3 ? 'building' : 'gone'; if (D.state === 'gone') { D.left ||= this.now; if (C) { C.dam = 0; C.food = 0; } }
    if (g.sleeping || d > 700) { const L0 = D.S?.level; D.up = 0; this.level(D); this.spill(D, L0); this.wet(); if (D.state === 'gone') this.clear(D); return d < 250 && g.sleeping ? 'You wake to a rush of water down the creek. The beaver dam has gone out.' : null; }
    this.going.push({ D, t: 0, T: 14 });
    g.audio?.splash?.(); g.toast?.(d < 220 ? 'With a crack and a rush the beaver dam goes out. The pond is coming down the creek!' : 'Off up the hollow, a rush of water: a beaver dam has gone out.', d < 220);
    return null;
  }
  // (the pond's water down the creek, from the level it stood at to where it stands now)
  spill(D, L0) { const S = D.S; if (S && L0 > S.level) this.game.loose.release(D.ri, D.i, D.x + D.dx * 6, D.z + D.dz * 6, 4, this.game.slides.volume(S, S.level, L0)); }
  clear(D) {
    const g = this.game; if (D.S) { D.S.dead = true; if (D.S.mesh) { g.scene.remove(D.S.mesh); D.S.mesh.geometry.dispose(); } }
    for (const m of [D.mesh, D.lodge]) if (m) { g.scene.remove(m); m.geometry.dispose(); }
    if (D.floors) g.floors = g.floors.filter((f) => !D.floors.includes(f));
    for (const c of D.cols || []) g.colliders.remove(c); D.cols = null;
    D.S = D.mesh = D.lodge = null; D.floors = []; this.wet();
  }

  // ---- time: (returns a reason to wake, asleep)
  update(dt) {
    let woke = null; const g = this.game;
    for (const B of [...this.going]) {
      const D = B.D; B.t += dt; D.up = D.was * (1 - smoothstep(0, 1, B.t / B.T)); const L0 = D.S?.level; this.level(D); this.spill(D, L0);
      if (B.t > B.T) { this.going.splice(this.going.indexOf(B), 1); D.up = 0; this.level(D); this.wet(); if (D.state === 'gone') this.clear(D); }
    }
    if ((this.acc += dt) >= 10) { const s = this.acc; this.acc = 0; woke = this.step(s / DAY_SECONDS) || woke; }
    if (!g.sleeping && (this.noteT -= dt) <= 0) { this.noteT = 3; this.look(); }
    return woke;
  }
  step(days) {
    const g = this.game, env = g.env, se = env.season, work = (se === 'winter' || W.ice > 3 ? 0.05 : se === 'autumn' ? 1.3 : 0.8) * days;
    let woke = null;
    for (const D of [...this.dams]) {
      if (D.state === 'gone' || this.going.some((B) => B.D === D)) continue;
      const C = this.colonies.find((c) => c.dam === D.id), A = g.runoff.at(D.ri, D.i), high = Math.max(0, A.fast - 0.7) + Math.max(0, A.slow - 0.8) + Math.max(0, A.e - 0.25) * 2;
      const u0 = D.up, c0 = D.cut;
      if (C) {
        D.state = D.up >= 1 ? 'kept' : 'building'; D.up = Math.min(1, D.up + work * 0.42 * (0.6 + C.n * 0.1));
        D.cut = Math.min(1, D.cut + work * 0.03 * C.n * (0.4 + C.food));
      } else { D.state = 'left'; D.left ||= this.now; D.up = Math.max(0.35, D.up - days * 0.012); }
      if (Math.random() < 1 - Math.exp(-days * (high * (C ? 5 : 30) * D.up + (C ? 0 : 0.035)))) { if (D.up > 0.3) { woke = this.breakOut(D) || woke; continue; } }
      if (D.up !== u0) { this.level(D); if ((u0 > 0.05) !== (D.up > 0.05)) this.wet(); }
      if (Math.floor(D.cut * 12) !== Math.floor(c0 * 12)) for (const c of g.chunks.chunks.values()) if (c.state === 'ready') this.applyChunk(c, D);
    }
    for (const C of [...this.colonies]) {
      const D = this.dams.find((d) => d.id === C.dam);
      C.food = Math.max(0, C.food - days * 0.006 * C.n * (se === 'winter' ? 1.4 : 1) + (se === 'spring' ? days * 0.012 : 0)); if (C.food > 1) C.food = 1;
      let burnt = 0; for (let a = 0; a < 6; a++) if (g.fire.state[cellIndex(C.x + Math.cos(a) * 28, C.z + Math.sin(a) * 28)] === 2) burnt++; if (burnt > 2) C.food = Math.min(C.food, 0.1);
      if (C.food < 0.15 && se !== 'winter' && Math.random() < days * 0.9) {
        // cut out: up or down the valley to somewhere better (and they stay by the old one till they have found ground that will hold a pond)
        let N = null; for (let t = 0; t < 4 && !N; t++) { const S = this.site(C, 1300) || this.site(null, 0); if (!S) break; const f = 0.45 + this.wood(S.p.x, S.p.z) * 0.55; if ((N = this.lay(C, S, false))) { if (D) { D.state = 'left'; D.left = this.now; } C.food = f; C.floods = 0; } }
        if (N) continue;
        if (Math.random() < 0.05) this.colonies.splice(this.colonies.indexOf(C), 1);
      }
    }
    // the kits come in spring, and the grown ones go
    if (env.yearN !== this.yr && se === 'summer') {
      const first = this.yr === undefined; this.yr = env.yearN;
      if (!first) for (const C of [...this.colonies]) {
        if (C.n >= 6 && this.colonies.length < MAXC) { const S = this.site(C, 2200); if (S) { C.n -= 2; const K = this.colony(S.p.x, S.p.z, { n: 2, food: 0.45 + this.wood(S.p.x, S.p.z) * 0.55 }); if (!this.lay(K, S, false)) this.colonies.pop(); } }
        C.n = clamp(C.n + (C.food > 0.4 ? 2 : -1), 2, 8);
      }
    }
    if (this.dams.length > 24) this.dams = this.dams.filter((D) => D.state !== 'gone' || this.now - D.left < 60);
    return woke;
  }
  look() {
    const g = this.game, P = g.player.pos;
    for (const D of this.dams) {
      if (D.told === D.state || Math.hypot(D.x - P.x, D.z - P.z) > 32 || g.inCave) continue;
      const first = !D.told; D.told = D.state;
      if (D.state === 'building') g.toast('Peeled sticks shoved across the creek and mud packed over them, still wet. Beavers have started a dam here.');
      else if (D.state === 'left') g.toast('The dam is grey and weeping at every joint. Nobody has mended it. The beavers have moved on.');
      else if (D.state === 'gone') g.toast('A bare mud flat, a hole in a bank of sticks, and the creek running through it. A beaver pond was here.');
      else if (first) g.toast('A beaver dam, fresh mud along the crest, and a new pond standing in among the trees.');
      g.learn('beaverwork', { x: D.x, y: D.lvl + 1, z: D.z }); return;
    }
  }
  // the ponds with somebody home, as the swimmer in the water wants them (fauna.js)
  homes() { return this.colonies.map((C) => { const D = this.dams.find((d) => d.id === C.dam); if (D) return D.up > 0.6 ? { x: D.x, z: D.z, dx: D.dx, dz: D.dz, len: 26, pw: Math.min(7, (D.e[0] + D.e[1]) / 3) } : null; return C.old >= 0 ? W.dams[C.old] : null; }).filter(Boolean); }

  // ---- the trees they have cut, gone from a chunk as it loads, with the pencil points left
  applyChunk(c, only = null) {
    const I = c.data?.inst; if (!I) return;
    const x0 = c.cx * CHUNK, z0 = c.cz * CHUNK, add = [];
    for (const D of only ? [only] : this.dams) {
      const R = REACH + 26; if (D.cut <= 0 || D.x + R < x0 || D.x - R > x0 + CHUNK || D.z + R < z0 || D.z - R > z0 + CHUNK) continue;
      for (const t of HARD) {
        const it = I[t]; if (!it) continue;
        for (let i = 0; i < it.m.length / 16; i++) {
          const o = i * 16; if (it.m[o + 15] === 0) continue;
          const x = it.m[o + 12], z = it.m[o + 14], u = clamp((D.x - x) * D.dx + (D.z - z) * D.dz, 0, 40), d = Math.hypot(x - (D.x - D.dx * u), z - (D.z - D.dz * u));
          if (d > REACH) continue; const sc = Math.hypot(it.m[o], it.m[o + 2]);
          if (h1(x, z, 3) + (sc > 0.9 ? 0.35 : 0) + d / REACH * 0.5 > D.cut * 1.25) continue;   // (near and small first; the biggest they leave)
          unstand(this.game, c, it, o, x, z); add.push([x, z, clamp(sc, 0.6, 1.3)]);
        }
      }
    }
    if (!add.length) return;
    const it = I.bvstump || { m: new Float32Array(0), c: new Float32Array(0) }, n0 = it.m.length / 16, m = new Float32Array(it.m.length + add.length * 16), col = new Float32Array(it.c.length + add.length * 3).fill(1);
    m.set(it.m); col.set(it.c);
    add.forEach(([x, z, s], q) => { const a = h1(x, z, 9) * 6.28, cs = Math.cos(a) * s, sn = Math.sin(a) * s; m.set([cs, 0, -sn, 0, 0, s, 0, 0, sn, 0, cs, 0, x, groundAt(x, z) - 0.03, z, 1], (n0 + q) * 16); });
    I.bvstump = { m, c: col }; this.game.chunks.dirty(c);
  }

  census() { return { colonies: this.colonies.length, beavers: this.colonies.reduce((a, c) => a + c.n, 0), dams: this.dams.map((D) => `${D.state} ${D.up.toFixed(2)}`) }; }
  toJSON() { return { c: this.colonies, d: this.dams.map(({ S, mesh, lodge, floors, cols, was, ...D }) => ({ ...D, up: this.going.some((B) => B.D.id === D.id) ? 0 : +D.up.toFixed(3), cut: +D.cut.toFixed(3) })), nid: this.nid, yr: this.yr }; }
  fromJSON(d) {
    if (!d) return;
    for (const D of this.dams) this.clear(D);
    this.colonies = d.c || []; this.nid = d.nid || 1; this.yr = d.yr; this.dams = [];
    for (const D of d.d || []) { if (D.state === 'gone') { D.floors = []; this.dams.push(D); continue; } if (this.found(D)) this.dams.push(D); }
    this.wet();
  }
}
function waterDepthOk(P, x, z) { return x >= P.x0 && z >= P.z0 && x < P.x1 && z < P.z1 && P.mask[Math.floor((z - P.z0) / P.res) * P.nx + Math.floor((x - P.x0) / P.res)]; }
