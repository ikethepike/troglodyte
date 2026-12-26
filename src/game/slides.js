// Landslides while you are here. The world's steep shale hollows (terrainGen siteSlides: W.slideSites) hold
// their soil until it is soaked through: after a day and more of hard rain one may let go, sooner where a
// fire has killed the roots that held it. The shape it leaves is the same as the old ones' (world/slides.js),
// laid into the ground on every thread; this is when one goes, and what it looks and sounds like going.
//
// The soil's water: filled by the rain the ground has taken lately (env.rainAccum) over about a day, drained
// over days; nothing moves while the ground is frozen.
//
// A slide going in sight: the chunks it crosses are built again in the workers with it in them (kept back
// until it has settled); meanwhile the old ground under it is moved here, vertex by vertex, from what it was
// to what it will be (the same shape at each step of the way, so what you stand on is what is drawn), and
// its colour turns to the raw earth of the new build. The trees on it go over and ride it down; dust goes
// up. When it settles the new build is swapped in: everything outside the slide is laid out as it was, so
// nothing else changes.
import * as THREE from 'three';
import { setCracks, crackList } from '../world/worldgen.js';
import { W, setSlides, liveSlides, setSlideProgress, setBreach, groundAt, height, noiseC, noiseD, CHUNK, SEG, GRID, CELL, HALF, slidesAll, setPonds, riseOf, riverRaw } from '../world/worldgen.js';
import { slideShape, slideDist } from '../world/slides.js';
import { TREES, MAT_OF } from '../world/floraDefs.js';
import { MATS, G } from '../render/materials.js';
import { Smoke } from '../render/fx.js';
import { clamp, smoothstep } from '../util/noise.js';

const TREES_SET = new Set(TREES);
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _t = new THREE.Matrix4(), _ti = new THREE.Matrix4(), _ax = new THREE.Vector3(), _v = new THREE.Vector3();
const hashf = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
const O = { in: 0, bare: 0, zone: 0, age: 0, ovS: 0, ovD: 0, notch: 0, damTop: -1e9, damW: 0 };
// what the finished slide does at a point: { in, zone, bare } in O, and how far the ground moves
// (h: the ground there, for a dam's ridge, which only covers what stands below its top; the change is the same)
const at = (S, x, z, h = 0) => { O.in = 0; O.bare = 0; O.zone = 0; O.age = 0; O.ovS = 0; O.ovD = 0; O.notch = 0; O.damTop = -1e9; O.damW = 0; return slideShape(S, x, z, h, noiseC, O) - h; };

const S0x = (me, k) => W.slideSites[k].x, S0z = (me, k) => W.slideSites[k].z;
export class Slides {
  constructor(game) {
    this.game = game;
    this.soil = 0;      // 0 dry .. 1 soaked through (and a little past)
    this.gone = [];     // [{ k: index in W.slideSites, day }]: the slides that went while you were here
    this.ev = null;     // the one going right now
    this.checkT = 30; this.noteT = 0;
    this.dams = [];     // slide dams on the creeks, and the ponds behind them
    this.bev = null;    // a dam breaking out right now
  }
  reset() { this.soil = 0; this.gone = []; this.ev = null; }
  // how much of a fresh slide's raw earth is under a point (0..1): slick as greased clay when it is wet
  rawAt(x, z) {
    let raw = 0;
    for (const S of slidesAll()) {
      if (S.p < 0.5 || S.age > 20 || slideDist(S, x, z) > 0) continue;
      at(S, x, z); raw = Math.max(raw, (O.bare || 0) * (1 - smoothstep(4, 20, S.age)));
    }
    return raw;
  }
  toJSON() { return { soil: +this.soil.toFixed(3), gone: this.gone }; }
  fromJSON(d) { this.soil = d?.soil || 0; this.gone = (d?.gone || []).filter((g) => W.slideSites?.[g.k]); this.install(); }
  // (a dam that has broken out has the creek's channel cut back down through it: worldgen sample)
  records() { return this.gone.map((g) => ({ ...W.slideSites[g.k], age: 0, p: 1, breach: g.dam?.state === 'broken' || g.dam?.state === 'breaking' ? 1 : 0 })); }
  // every thread builds with them (before any chunk is asked for), and the far country shows them; what
  // they came down on is wrecked, and the creeks they dammed back up again
  install() {
    // (saved while one was breaking out: it has broken out)
    for (const rec of this.gone) if (rec.dam?.state === 'breaking') rec.dam.state = 'broken';
    const L = this.records();
    setSlides(L); this.game.chunks.slides(L);
    for (const S of liveSlides()) this.game.far?.paintSlide?.(S);
    for (const D of this.dams) this.dropPond(D);
    this.dams = [];
    this.gone.forEach((rec, i) => {
      const S = liveSlides()[i];
      if (!S.reach) return;
      for (const B of this.wrecks(S)) { this.strip(B, S); this.wreck(B, S, 1); }
      // (one saved while it was still coming down had not stopped the creek yet: it does now)
      if (S.hits?.creek && (!rec.dam || (rec.dam.state !== 'broken' && rec.dam.state !== 'none'))) this.startDam(rec, S);
    });
  }

  // (returns a reason to wake, asleep, if one goes near enough to wake you)
  update(dt) {
    const g = this.game, env = g.env;
    const frozen = (env.valleyTemp ?? 5) < -1;
    if (!frozen) { const target = clamp((env.rainAccum || 0) / 4.2, 0, 1.3), tau = target > this.soil ? 1300 : 4000; this.soil += (target - this.soil) * Math.min(1, dt / tau); }
    if (!frozen && (this.soakT = (this.soakT || 0) + dt) > 10) { this.soak(this.soakT); this.soakT = 0; }
    let woke = null;
    for (const D of this.dams) woke = this.tickDam(D, dt) || woke;
    if (this.bev) this.stepBreach(dt);
    if (this.ev) this.step(dt);
    else if ((this.checkT -= dt) <= 0) { this.checkT = 50; if (!frozen && !this.bev) woke = this.consider() || woke; }
    if ((this.crackT = (this.crackT || 0) - dt) <= 0) { this.crackT = 15; this.openCracks(); }
    // the first raw scar you come close to (an old one, or one you heard go)
    if ((this.noteT -= dt) <= 0 && !g.sleeping) {
      this.noteT = 2;
      this.warnings();
      const P = g.player.pos;
      for (const S of slidesAll()) if (S.age < 8 && S.p >= 1 && Math.hypot(S.x + S.ux * S.Ls * 0.8 - P.x, S.z + S.uz * S.Ls * 0.8 - P.z) < S.Ls * 0.5 + 35) { g.learn?.('slide', { x: S.x + S.ux * S.Ls * 0.5, z: S.z + S.uz * S.Ls * 0.5 }); break; }
    }
    return woke;
  }

  // the soil's water at a place: the range's, and what more or less has soaked in there (block by block: a storm wets the hollow it falls on)
  soilAt(x, z) { return this.soil + (this.own ? this.game.env.rainField.read(this.own, x, z) : 0); }
  soak(dt) {
    const D = this.game.runoff?.hydro?.da; if (!D) return; const O = this.own ||= new Float32Array(D.length), up = 1 - Math.exp(-dt / 1300), dn = 1 - Math.exp(-dt / 4000);
    for (let k = 0; k < O.length; k++) { const t = clamp(D[k] / 4.2, -1, 1.3); O[k] += (t - O[k]) * (Math.abs(t) > Math.abs(O[k]) ? up : dn); }
  }
  // ------------------------------------------------------------------ when one goes
  // Only the wettest spells soak it through (a few days in a wet year); then about three a day across the
  // whole range, several times that on a burn: a couple a year in all. Most go far off and are only heard.
  consider() {
    const sites = W.slideSites || [], k0 = Math.floor(Math.random() * Math.max(1, sites.length));
    for (let n = 0; n < sites.length; n++) {
      const k = (k0 + n) % sites.length;
      if (this.gone.some((q) => q.k === k)) continue;
      const S = sites[k], wet = this.soilAt(S.x, S.z) - 0.68; if (wet <= 0) continue;
      const rate = 0.004 * Math.min(1, wet / 0.12) ** 2 * (this.burned(S) ? 5 : 1);
      if (Math.random() < rate && this.clear(S)) return this.go(k);
    }
    return null;
  }
  // The director's choice, when the ground is soaked through: a waiting hollow in sight, a fair way off
  goNear(x, z, min = 140, max = 700) {
    if (this.ev || this.soilAt(x, z) < 0.8) return null;
    const sites = W.slideSites || [];
    for (let k = 0; k < sites.length; k++) {
      if (this.gone.some((q) => q.k === k)) continue;
      const S = sites[k], d = Math.hypot(S.x - x, S.z - z);
      if (d < min || d > max || !this.clear(S)) continue;
      const eye = this.game.player.pos.y + 1.7, mx = S.x + S.ux * S.Ls * 0.5, mz = S.z + S.uz * S.Ls * 0.5;
      if (this.game.nav && !this.game.nav.sightTo(x, z, eye, mx, mz, height(mx, mz) + 12)) continue;
      return this.go(k);
    }
    return null;
  }
  // The cracks: when the ground is soaked near through, the heads of the waiting hollows round you begin to
  // part from the hill (world/slides.js crackShape), so you can see it from below and go round. Each opened
  // hollow goes to every thread and the chunks over it are built again with it in them; they close again
  // when the ground drains, and one that lets go takes its cracks with it.
  openCracks() {
    const g = this.game, P = g.player.pos, sites = W.slideSites || [];
    this.cracked ||= new Set();
    const soaked = (k) => this.soilAt(sites[k].x, sites[k].z) > 0.76, want = new Set([...this.cracked].filter(soaked));
    {
      const near = [];
      for (let k = 0; k < sites.length; k++) { if (this.gone.some((q) => q.k === k)) continue; const d = Math.hypot(sites[k].x - P.x, sites[k].z - P.z); if (d < 500 && soaked(k)) near.push([d, k]); }
      near.sort((a, b) => a[0] - b[0]).slice(0, 4).forEach(([, k]) => want.add(k));
    }
    for (const k of [...want]) if (this.gone.some((q) => q.k === k)) want.delete(k);
    if (want.size === this.cracked.size && [...want].every((k) => this.cracked.has(k))) return;
    const changed = [...want, ...this.cracked].filter((k) => want.has(k) !== this.cracked.has(k));
    this.cracked = want;
    const list = [...want].map((k) => ({ ...sites[k], k, pre: 1 }));
    setCracks(list); g.chunks.cracks?.(list);
    // build again the chunks the cracks open or close in
    for (const k of changed) { const S = sites[k], r = (S.Ls || 30) + 20; for (const c of g.chunks.chunks.values()) { const cx = (c.cx + 0.5) * CHUNK, cz = (c.cz + 0.5) * CHUNK; if (Math.abs(cx - S.x) < r + CHUNK && Math.abs(cz - S.z) < r + CHUNK) g.chunks.refresh(c); } }
  }
  // What the ground says before it goes: walking under a waiting hollow when the soil is near failure, you
  // see the cracks opened across the slope at its head and the trees leaning out, hear the roots and the
  // pebbles; the first time, a field note, and the view goes up to it
  warnings() {
    const g = this.game, P = g.player.pos;
    if (this.soil < 0.72 || g.sleeping) return;
    const sites = W.slideSites || [];
    for (let k = 0; k < sites.length; k++) {
      if (this.gone.some((q) => q.k === k)) continue;
      const S = sites[k], d = this.dist(S, P.x, P.z);
      if (d > 60 || d < -2) continue;
      if (Math.random() < 0.15) g.audio?.creak?.();
      if ((this.warned ||= new Set()).has(k)) continue;
      this.warned.add(k);
      g.toast(this.soil > 0.82 ? 'Fresh cracks run across the slope above you, and the trees on it lean out downhill. Pebbles trickle. The whole hollow is waiting to go.' : 'A crack has opened across the slope above, and water is running out of the bank below it, brown.', this.soil > 0.82);
      g.learn?.('slidesign', { x: S.x + S.ux * S.Ls * 0.2, z: S.z + S.uz * S.Ls * 0.2 });
      g.moment?.('slidesign');
      return;
    }
  }
  // a fire has been over its head: the roots that held the soil are dying
  burned(S) {
    const st = this.game.fire?.state; if (!st) return false;
    for (const u of [S.Ls * 0.2, S.Ls * 0.6, S.Ls]) {
      const i = Math.floor((S.x + S.ux * u + HALF) / CELL), j = Math.floor((S.z + S.uz * u + HALF) / CELL);
      if (i >= 0 && j >= 0 && i < GRID && j < GRID && st[j * GRID + i] >= 2) return true;
    }
    return false;
  }
  // how far a point is from the slide's ground (negative inside)
  dist(S, x, z) { return slideDist(S, x, z); }
  // under a slide dam's ridge, or near it (world/slides.js)
  onRidge(S, x, z) {
    const Dm = S.dam; if (!Dm) return false;
    const ox = x - Dm.x, oz = z - Dm.z, a = Math.abs(ox * Dm.tx + oz * Dm.tz), cs = -ox * Dm.tz + oz * Dm.tx;
    return a < 4 + Dm.H * 2.5 + 16 && (cs > 0 ? cs - (Dm.cP ?? 50) : -cs - (Dm.cN ?? 50)) < 14;
  }
  // nothing goes on top of you, nor through what you have made
  clear(S) {
    const g = this.game, P = g.player.pos;
    if (this.dist(S, P.x, P.z) < 30) return false;
    const things = [...(g.fires || []), ...(g.shelters || []), ...(g.snares || []), ...(g.forage?.racks || []), ...(g.forage?.traps || [])];
    if (things.some((o) => o && Number.isFinite(o.x) && this.dist(S, o.x, o.z) < 12)) return false;
    // (nor over anyone else's camp: their tents, their fire, their trodden ground)
    return !(g.folk?.camps || []).some((c) => this.dist(S, c.x, c.z) < 25);
  }

  go(k, instant = false) {
    const g = this.game, env = g.env, P = g.player.pos;
    this.gone.push({ k, day: +((env.day || 0) + (env.time || 0)).toFixed(3) });
    g.moment?.('slide');
    { const d = Math.hypot(S0x(this, k) - P.x, S0z(this, k) - P.z); if (d < 900) g.tell?.('a hillside came down ' + (d < 300 ? 'close by' : 'across the hollow') + ', with a roar.', 'slide'); }
    const L = this.records();
    g.chunks.slides(L); // (the workers: as it will lie)
    setSlides(L);
    const i = L.length - 1, S = liveSlides()[i];
    g.chunks.stale(S);
    const mx = S.x + S.ux * (S.Ls + S.Ld) * 0.5, mz = S.z + S.uz * (S.Ls + S.Ld) * 0.5, d = Math.hypot(mx - P.x, mz - P.z);
    // (blown-down trees that lay on the chute went with it; one on the toe lies where the toe put it)
    const A = g.aftermath, fin0 = { ...S, p: 1 };
    if (A) A.fallen = A.fallen.filter((e) => { at(fin0, e.x, e.z); if (!(O.in > 0.3 && O.zone === 1)) return true; A.drop(`${e.cx},${e.cz},${e.t},${e.i}`); return false; });
    const near = [...g.chunks.chunks.values()].filter((c) => c.state === 'ready' && c.terrain && !(S.x1 < c.cx * CHUNK || S.x0 > (c.cx + 1) * CHUNK || S.z1 < c.cz * CHUNK || S.z0 > (c.cz + 1) * CHUNK));
    g.audio?.slide?.({ x: mx, z: mz }, P, d);
    // what it comes down on: the buildings in its way, wrecked as it reaches them
    const wrecks = S.reach ? this.wrecks(S) : [];
    for (const B of wrecks) this.strip(B, S);
    const rec = this.gone.at(-1);
    if (instant || g.sleeping || !near.length || d > 1500) {
      for (const c of near) g.chunks.refresh(c);
      for (const B of wrecks) this.wreck(B, S, 1);
      if (S.hits?.creek) this.startDam(rec, S);
      g.far?.paintSlide?.(S);
      if (g.sleeping) return d < 700 ? 'You wake to the ground shaking and a long roar up the hollow, trees snapping in it. Somewhere above you the hill has let go.' : null;
      if (d < 1800) g.toast?.(d < 600 ? 'A long roar up the hollow, and trees going down in it. The hill has let go.' : 'Far off, a long low roar, and the crack of trees breaking. Somewhere a hillside has come down.');
      return null;
    }
    // going now: from nothing to where it will lie, the head first, the run-out last
    setSlideProgress(i, 0);
    const fin = { ...S, p: 1 };
    const E = this.ev = { S, i, fin, rec, wrecks, t: 0, T: 9 + (S.Ls + S.Ld) / 14, chunks: [], trees: [], dust: [], knocked: false, mx, mz };
    for (const c of near) { E.chunks.push(this.grab(c, fin, i)); g.chunks.refresh(c, true); this.sweep(c, E); }
    for (let u = 0; u <= S.Ls + S.Ld; u += (S.Ls + S.Ld) / 6) { const x = S.x + S.ux * u, z = S.z + S.uz * u, s = new Smoke(g, new THREE.Vector3(x, groundAt(x, z) - 1, z), 4); s.rate = 0; E.dust.push({ s, u }); }
    g.toast?.(d < 400 ? 'A crack like a rifle shot up the slope, then a roar. The hillside is coming down!' : 'A crack, then a roar off across the hollow: the hillside is coming down.', d < 400);
    if (wrecks.length && d < 700) { g.later?.(5, () => g.toast?.('It has come down on the old place below. The walls went over and the yard is buried to the sills.')); g.tell?.('the hill came down on an old house and buried it to the sills.', 'slide'); }
    else if (S.hits?.rail && d < 700) g.later?.(5, () => g.toast?.('It has come down across the railroad. The track is buried under it.'));
    else if (S.hits?.road && d < 700) g.later?.(5, () => g.toast?.('It has come down across the old road.'));
    return null;
  }

  // the old ground's vertices that the slide moves or colours, as they are now
  // (one that reaches over what was built or cut is not simply added to the ground: where it lies over a road
  // bed, the track, a yard or a channel, those vertices are taken from the ground itself at each step)
  grab(c, fin, i) {
    const geo = c.terrain.geometry, pos = geo.attributes.position, col = geo.attributes.color, S = fin;
    const idx = [], base = [], col0 = [];
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v), z = pos.getZ(v);
      if (x < S.x0 - 1 || x > S.x1 + 1 || z < S.z0 - 1 || z > S.z1 + 1) continue;
      // (everything within reach of the outline: on the way the toe's lobes are not quite where they come to rest;
      // and a dam's ridge, out across the valley floor)
      if (this.dist(S, x, z) > 10 && !this.onRidge(S, x, z)) continue;
      idx.push(v); base.push(pos.getY(v)); col0.push(col.getX(v), col.getY(v), col.getZ(v));
    }
    let full = null;
    if (S.reach) {
      full = new Uint8Array(idx.length);
      // (where it comes to rest, and a few metres round that: on the way there the toe is not quite where it ends)
      setSlideProgress(i, 1);
      const N = SEG + 1, mark = new Uint8Array(pos.count), slot = new Int32Array(pos.count).fill(-1);
      for (let q = 0; q < idx.length; q++) { const v = idx[q], x = pos.getX(v), z = pos.getZ(v); slot[v] = q; if (Math.abs(height(x, z) - (base[q] + at(S, x, z))) > 0.01) mark[v] = 1; }
      setSlideProgress(i, 0);
      for (let v = 0; v < pos.count; v++) if (mark[v]) { const i0 = v % N, j0 = (v / N) | 0; for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) { const a = i0 + di, b = j0 + dj; if (a >= 0 && b >= 0 && a < N && b < N && slot[b * N + a] >= 0) full[slot[b * N + a]] = 1; } }
    }
    return { c, idx, base, col0, full };
  }
  // what stood on the chute goes with it: the trees go over (and ride it down), the rest is swept under
  sweep(c, E) {
    const g = this.game, S = E.fin, F = g.chunks.flora, winter = g.season === 'winter';
    const inBox = (x, z) => x >= S.x0 && x <= S.x1 && z >= S.z0 && z <= S.z1;
    const goes = (x, z, tree) => { at(S, x, z); if (O.in <= 0.3) return false; if (O.zone === 1) return true; return tree && noiseD(x * 2.3 + 17, z * 2.3 - 5) < -0.4 + O.bare * 1.3; };
    const gone = [];
    for (const t in c.data.inst) {
      const it = c.data.inst[t], m = it.m, tree = TREES_SET.has(t);
      for (let o = 0; o < m.length; o += 16) {
        if (m[o + 15] === 0) continue;
        const x = m[o + 12], z = m[o + 14];
        if (!inBox(x, z) || !goes(x, z, tree)) continue;
        if (tree && E.trees.length < 28) {
          const geo = winter && F.bare0[t] ? F.bare0[t] : F.near[t];
          if (geo) {
            const mesh = new THREE.InstancedMesh(geo, MATS[MAT_OF[t]] || MATS.tree, 1);
            mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(16), 16);
            mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([it.c[o / 16 * 3], it.c[o / 16 * 3 + 1], it.c[o / 16 * 3 + 2]]), 3);
            mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
            g.scene.add(mesh);
            const u = (x - S.x) * S.ux + (z - S.z) * S.uz, jit = noiseD(x * 3.1, z * 3.1);
            // (the head goes first; a tree high on the chute rides furthest)
            E.trees.push({ mesh, orig: m.slice(o, o + 16), x, z, y0: m[o + 13], off: m[o + 13] - groundAt(x, z), u, delay: clamp(u / (S.Ls + S.Ld), 0, 1) * 0.3, ride: Math.max(3, (S.Ls + S.Ld * 0.55 - u) * (0.55 + 0.2 * jit)), th: 1.25 + 0.3 * jit, a: Math.atan2(S.uz, S.ux) + jit * 0.5 });
          }
        }
        m.fill(0, o, o + 16); gone.push(x, z);
      }
    }
    // what stood in the way, the limbs you walk into, what could be picked up or cut there
    const hit = (x, z) => { if (!inBox(x, z)) return false; at(S, x, z); if (O.in > 0.3 && O.zone === 1) return true; for (let q = 0; q < gone.length; q += 2) if (Math.abs(gone[q] - x) < 0.3 && Math.abs(gone[q + 1] - z) < 0.3) return true; return false; };
    for (const col of [...c.colliders]) if (hit(col.rx ?? col.x, col.rz ?? col.z)) { g.colliders.remove(col); c.colliders.splice(c.colliders.indexOf(col), 1); }
    for (const col of c.limbCols || []) if (col.r && hit(col.x, col.z)) { g.colliders.remove(col); col.r = 0; }
    for (const o of [...(c.interact || [])]) if (hit(o.x, o.z)) { if (o.kind === 'pickup') g.chunks.hidePickup(o); else g.interactables.remove(o); c.interact.splice(c.interact.indexOf(o), 1); }
    g.chunks.dirty(c);
  }

  step(dt) {
    const g = this.game, E = this.ev, S = E.S;
    E.t += dt;
    const p = clamp(E.t / E.T, 0, 1), pe = 1 - (1 - p) ** 2.2; // (it goes all at once, and creeps to a stop)
    setSlideProgress(E.i, pe);
    // the ground: the old mesh moved toward the new, its colour turning to the new build's raw earth
    if (!E.settled) for (const R of E.chunks) {
      const c = R.c; if (!c.terrain || g.chunks.chunks.get(g.chunks.key(c.cx, c.cz)) !== c) continue;
      const geo = c.terrain.geometry, pos = geo.attributes.position, nrm = geo.attributes.normal, col = geo.attributes.color, N = SEG + 1, st = CHUNK / SEG;
      for (let q = 0; q < R.idx.length; q++) { const v = R.idx[q], x = pos.getX(v), z = pos.getZ(v); pos.setY(v, R.full && R.full[q] ? height(x, z) : R.base[q] + at(S, x, z)); }
      this.finishMove(R, smoothstep(0.1, 0.7, pe));
    }
    for (const B of E.wrecks) this.wreck(B, S, smoothstep(0.25, 0.85, pe));
    if ((E.rg = (E.rg || 0) - dt) <= 0) { E.rg = 0.5; g.collapse?.regroundAll?.(E.fin); } // (the ground under what is coming down moves with it)
    // the trees: over, and down with the ground
    const now = G.uTime.value;
    for (const T of E.trees) {
      const k = clamp((pe - T.delay) / (1 - T.delay), 0, 1), s = T.ride * smoothstep(0, 1, k), th = T.th * smoothstep(0, 0.6, k) ** 1.6;
      const fx = Math.cos(T.a), fz = Math.sin(T.a), x = T.x + S.ux * s, z = T.z + S.uz * s, y = groundAt(x, z) + T.off - 0.25 * k;
      _ax.set(fz, 0, -fx); _r.makeRotationAxis(_ax, th);
      _ti.makeTranslation(-T.x, -T.y0, -T.z); _t.makeTranslation(x, y, z);
      _m.fromArray(T.orig); _m.elements[3] = _m.elements[7] = _m.elements[11] = 0; _m.elements[15] = 1;
      _m.premultiply(_ti).premultiply(_r).premultiply(_t);
      const a = T.mesh.instanceMatrix.array; _m.toArray(a); a[3] = now - 10; a[7] = T.orig[7]; a[11] = 0;
      T.mesh.instanceMatrix.needsUpdate = true;
    }
    // dust: up off the moving ground, thick while it runs, then hanging and thinning
    for (const D of E.dust) D.s.rate = clamp(pe * 3 - D.u / (S.Ls + S.Ld), 0, 1) * (1 - smoothstep(0.7, 1.6, E.t / E.T));
    // caught on it: the ground goes out from under you and you go down with it, as the trees on it do (the
    // further up the chute you stood, the further it takes you), until it lets you go on the toe
    const P = g.player.pos;
    if (!E.knocked && pe > 0.05 && pe < 0.85 && !g.godMode && this.dist(S, P.x, P.z) < 0) {
      E.knocked = true;
      const u = (P.x - S.x) * S.ux + (P.z - S.z) * S.uz;
      E.carry = { on: true, ux: S.ux, uz: S.uz, vx: 0, vz: 0, s: 0, ride: Math.max(3, (S.Ls + S.Ld * 0.55 - u) * 0.6), delay: clamp(u / (S.Ls + S.Ld), 0, 1) * 0.3 };
      g.player.startSlide?.({ carry: E.carry, cause: 'slide' });
      g.toast?.('The ground goes out from under you and carries you down with it.', true);
      g.tell?.('the hillside let go under you and carried you down.', 'slide');
    }
    if (E.carry?.on) {
      const C = E.carry, k = clamp((pe - C.delay) / (1 - C.delay), 0, 1), s = C.ride * smoothstep(0, 1, k), v = (s - C.s) / Math.max(dt, 1e-3);
      C.s = s; C.vx = S.ux * v; C.vz = S.uz * v;
      if (k >= 1 || pe >= 0.97 || !g.player.slide) C.on = false;
    }
    if (E.t >= E.T) this.settle();
    if (E.t > E.T * 1.6) this.clean();
  }
  // A chunk that comes in while one is going was built as it will lie: it joins the rest, from the ground as it
  // was (what you stand on is the slide as far as it has got)
  onChunk(c) {
    const E = this.ev;
    if (!E || E.settled || !c.terrain || E.chunks.some((R) => R.c === c)) return;
    const S = E.fin;
    if (S.x1 < c.cx * CHUNK || S.x0 > (c.cx + 1) * CHUNK || S.z1 < c.cz * CHUNK || S.z0 > (c.cz + 1) * CHUNK) return;
    const pos = c.terrain.geometry.attributes.position, pe = E.S.p;
    setSlideProgress(E.i, 0);
    const R = this.grab(c, S, E.i);
    for (let q = 0; q < R.idx.length; q++) { const v = R.idx[q]; R.base[q] = height(pos.getX(v), pos.getZ(v)); }
    if (R.full) { // (grab took the drawn ground for the ground before: here that is the ground after)
      setSlideProgress(E.i, 1);
      R.full.fill(0);
      const N = SEG + 1, mark = new Uint8Array(pos.count), slot = new Int32Array(pos.count).fill(-1);
      for (let q = 0; q < R.idx.length; q++) { const v = R.idx[q], x = pos.getX(v), z = pos.getZ(v); slot[v] = q; if (Math.abs(height(x, z) - (R.base[q] + at(S, x, z))) > 0.01) mark[v] = 1; }
      for (let v = 0; v < pos.count; v++) if (mark[v]) { const i0 = v % N, j0 = (v / N) | 0; for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) { const a = i0 + di, b = j0 + dj; if (a >= 0 && b >= 0 && a < N && b < N && slot[b * N + a] >= 0) R.full[slot[b * N + a]] = 1; } }
    }
    setSlideProgress(E.i, pe);
    E.chunks.push(R);
  }
  // the normals of the moved vertices from their neighbours, and their colour toward the new build's
  finishMove(R, f) {
    const c = R.c, geo = c.terrain.geometry, pos = geo.attributes.position, nrm = geo.attributes.normal, col = geo.attributes.color, N = SEG + 1, st = CHUNK / SEG;
    for (let q = 0; q < R.idx.length; q++) {
      const v = R.idx[q], i = v % N, j = (v / N) | 0;
      const hl = pos.getY(i > 0 ? v - 1 : v), hr = pos.getY(i < N - 1 ? v + 1 : v), hd = pos.getY(j > 0 ? v - N : v), hu = pos.getY(j < N - 1 ? v + N : v);
      const nx = (hl - hr) * (i > 0 && i < N - 1 ? 1 : 2), ny = 2 * st, nz = (hd - hu) * (j > 0 && j < N - 1 ? 1 : 2), l = Math.hypot(nx, ny, nz);
      nrm.setXYZ(v, nx / l, ny / l, nz / l);
    }
    const to = c.next?.terr?.col;
    if (to) { const a = R.col0; for (let q = 0; q < R.idx.length; q++) { const v = R.idx[q]; col.setXYZ(v, a[q * 3] + (to[v * 3] - a[q * 3]) * f, a[q * 3 + 1] + (to[v * 3 + 1] - a[q * 3 + 1]) * f, a[q * 3 + 2] + (to[v * 3 + 2] - a[q * 3 + 2]) * f); } col.needsUpdate = true; }
    pos.needsUpdate = true; nrm.needsUpdate = true;
  }
  settle() {
    const g = this.game, E = this.ev;
    if (E.settled) return;
    E.settled = true;
    setSlideProgress(E.i, 1);
    // (every vertex where it comes to rest, in case its build is late)
    for (const R of E.chunks) { const c = R.c; if (!c.terrain || this.game.chunks.chunks.get(this.game.chunks.key(c.cx, c.cz)) !== c) continue; const pos = c.terrain.geometry.attributes.position; for (let q = 0; q < R.idx.length; q++) { const v = R.idx[q]; pos.setY(v, R.full && R.full[q] ? height(pos.getX(v), pos.getZ(v)) : R.base[q] + at(E.fin, pos.getX(v), pos.getZ(v))); } this.finishMove(R, 1); }
    for (const B of E.wrecks) this.wreck(B, E.S, 1);
    if (E.S.hits?.creek) this.startDam(E.rec, E.S);
    for (const R of E.chunks) g.chunks.swap(R.c); // (or as soon as its build comes back)
    // the trees that rode it ink out as the new build's lying trunks ink in
    const now = G.uTime.value;
    for (const T of E.trees) { const a = T.mesh.instanceMatrix.array; a[11] = 3; a[3] = now; T.mesh.instanceMatrix.needsUpdate = true; }
    g.far?.paintSlide?.(E.S);
    const P = g.player.pos;
    if (Math.hypot(E.mx - P.x, E.mz - P.z) < 500) g.learn?.('slide', { x: E.mx, z: E.mz });
  }
  clean() {
    const g = this.game, E = this.ev;
    for (const T of E.trees) { g.scene.remove(T.mesh); T.mesh.dispose(); }
    for (const D of E.dust) D.s.dispose(g.scene);
    this.ev = null;
  }

  // ------------------------------------------------------------------ what it came down on
  // The buildings (world/structure: member by member) that this slide's ground reaches. As it comes, each
  // member it gets to goes with it: what the toe's earth comes up over is buried where it stands, what it
  // strikes is shoved off down the slope with it (game/debris.js), what stood over the chute goes down with
  // the ground; and the building settles round what is left (its rooms, floors, walls with it).
  wrecks(S) {
    const g = this.game, out = [], fin = { ...S, p: 1 }, mx = (S.x0 + S.x1) / 2, mz = (S.z0 + S.z1) / 2;
    g.structures?.near(mx, mz, 260, (T) => {
      const c = T.center, r = Math.min(T.radius, 9);
      let w = 0; for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { at(fin, c.x + a * r * 0.6, c.z + b * r * 0.6); w = Math.max(w, O.ovD, O.ovS, O.zone === 1 && O.in > 0.3 ? 1 : 0); }
      if (w < 0.35) return;
      T.prepare();
      // (each member's lot, worked out once: how much the ground there rises or falls, and when the slide reaches it)
      const ms = T.members.map((m) => { const p = T.toWorld(m.obb.c.clone()); const dh = at(fin, p.x, p.z); const ov = Math.max(O.ovD, O.ovS), chute = O.zone === 1 && O.in > 0.3; const u = ((p.x - S.x) * S.ux + (p.z - S.z) * S.uz) / (S.Ls + S.Ld); return { m, dh, ov, chute, turn: clamp(u, 0, 1) * 0.75 + 0.15 }; }).filter((q) => q.ov > 0.25 || q.chute);
      out.push({ T, ms, x: c.x, z: c.z, r, w });
    });
    return out;
  }
  strip() {} // (what was for living in goes with the members that made it: Structure.derive)
  wreck(B, S, k) {
    const T = B.T, quiet = k >= 1 && !this.ev;
    if (quiet) T.quiet = true;
    let any = false;
    for (const q of B.ms) {
      const m = q.m; if (m.state !== 0 || k < q.turn) continue;
      const A = m.obb, yLo = A.c.y - Math.max(A.h[0] * Math.abs(A.u[0].y), A.h[1] * Math.abs(A.u[1].y), A.h[2] * Math.abs(A.u[2].y)), yHi = 2 * A.c.y - yLo;
      if (q.dh > 0 && yHi < q.dh * 0.85) { m.state = 2; m.cause = 'slide'; T.dirty = true; any = true; continue; } // (under the new ground)
      if (q.chute || q.dh > 0 && yLo < q.dh + 0.3) { T.fall(m, 'slide', new THREE.Vector3(S.ux * (2 + q.ov * 3), 0.6, S.uz * (2 + q.ov * 3)), new THREE.Vector3((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2)); any = true; }
    }
    if (any || k >= 1) T.settle('slide');
    if (quiet) { T.quiet = false; const rnd = (() => { let t = 1; return () => (t = (t * 16807) % 2147483647) / 2147483647; })(); for (const m of T.quietFell || []) if (m.state === 1) this.game.debris?.lay(T, m, rnd); T.quietFell = null; T.derive(); }
  }

  // ------------------------------------------------------------------ slide dams
  // Where the toe came down across a small creek it stops it: the water backs up behind the heap until it
  // finds the lowest way over (the spill: a flood over a grid of the ground about it, from the creek above
  // to the creek below), filling at the rate the creek brings water down (more in a wet spell), then runs
  // over the top. The heap does not hold for long: in a day or two, sooner in high water, it breaks out,
  // cutting the creek's channel back down through it, and the pond comes down the creek as a flood.
  startDam(rec, S) {
    const fin = { ...S, p: 1, breach: 0 };
    let best = null;
    W.rivers.forEach((r, ri) => { for (let i = 0; i < r.length; i++) { const q = r[i]; if (q.x < S.x0 - 4 || q.x > S.x1 + 4 || q.z < S.z0 - 4 || q.z > S.z1 + 4 || !(q.w < 6)) continue; at(fin, q.x, q.z); if (O.ovD > 0.4 && (!best || O.ovD > best.o)) best = { ri, i, o: O.ovD }; } });
    if (!best) { rec.dam = { state: 'none' }; return null; }
    const r = W.rivers[best.ri];
    let iu = best.i, idn = best.i;
    while (iu > 0) { at(fin, r[iu].x, r[iu].z); if (O.ovD < 0.05) break; iu--; }
    while (idn < r.length - 1) { at(fin, r[idn].x, r[idn].z); if (O.ovD < 0.05) break; idn++; }
    // (only a creek that comes from beyond it is dammed: one that starts under the heap cuts its own way out)
    at(fin, r[iu].x, r[iu].z);
    if (iu < 2 || O.ovD >= 0.05 || idn >= r.length - 1) { rec.dam = { state: 'none' }; return null; }
    rec.dam ||= { state: 'filling', level: r[iu].lvl };
    const D = { rec, S, ri: best.ri, iDam: best.i, iu, idn, lvl0: r[iu].lvl, level: rec.dam.level ?? r[iu].lvl, spill: null, pond: null, mesh: null, job: null, fullT: 0 };
    D.job = this.survey(D);
    this.dams.push(D);
    return D;
  }
  *survey(D) {
    // a grid of the ground about the dam, reaching well up the creek (where the pond will lie)
    const r = W.rivers[D.ri], q0 = r[D.iDam], res = 4, R = D.R || 300;
    let k = D.iDam, run = 0; while (k > 0 && run < 140) { run += Math.hypot(r[k].x - r[k - 1].x, r[k].z - r[k - 1].z); k--; }
    const mx = (r[k].x + q0.x) / 2, mz = (r[k].z + q0.z) / 2, nx = Math.ceil(2 * R / res), x0 = mx - R, z0 = mz - R, NN = nx * nx;
    const a0 = r[Math.max(0, D.iDam - 2)], b0 = r[Math.min(r.length - 1, D.iDam + 2)], tl = Math.hypot(b0.x - a0.x, b0.z - a0.z) || 1, tx = (b0.x - a0.x) / tl, tz = (b0.z - a0.z) / tl;
    const hg = new Float32Array(NN);
    for (let j = 0; j < nx; j++) { for (let i = 0; i < nx; i++) { const x = x0 + (i + 0.5) * res, z = z0 + (j + 0.5) * res; hg[j * nx + i] = D.wall ? Math.max(height(x, z), D.wall(x, z)) : height(x, z); } if (j % 5 === 4) yield; }
    const cell = (x, z) => { const i = Math.floor((x - x0) / res), j = Math.floor((z - z0) / res); return i >= 0 && j >= 0 && i < nx && j < nx ? j * nx + i : -1; };
    const edge = (c) => { const i = c % nx, j = (c / nx) | 0; return i === 0 || j === 0 || i === nx - 1 || j === nx - 1; };
    // where the water gets out: the creek below the heap, and the edge of the grid down the valley from it
    // (up the valley the edge is only where the grid ends: the pond may reach it)
    const out = new Uint8Array(NN);
    for (let k2 = D.idn; k2 < Math.min(r.length, D.idn + 40); k2++) { const c = cell(r[k2].x, r[k2].z); if (c >= 0) out[c] = 1; }
    for (let c = 0; c < NN; c++) if (edge(c)) { const x = x0 + (c % nx + 0.5) * res - q0.x, z = z0 + (((c / nx) | 0) + 0.5) * res - q0.z; if (x * tx + z * tz > 30) out[c] = 1; }
    // a flood from the creek above the heap: the lowest level at which it gets out (over the heap, or round it)
    const seen = new Uint8Array(NN), heap = [];
    const push = (c) => { if (c < 0 || seen[c]) return; seen[c] = 1; heap.push(c); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (hg[heap[p]] <= hg[heap[i]]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const a = i * 2 + 1, b = a + 1; let m = i; if (a < heap.length && hg[heap[a]] < hg[heap[m]]) m = a; if (b < heap.length && hg[heap[b]] < hg[heap[m]]) m = b; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    const seeds = []; for (let k2 = Math.max(0, D.iu - 3); k2 <= D.iu; k2++) { const c = cell(r[k2].x, r[k2].z); if (c >= 0) seeds.push(c); }
    seeds.forEach(push);
    let level = -1e9, spill = null, n = 0;
    while (heap.length) {
      const c = pop(); level = Math.max(level, hg[c]);
      if (out[c]) { spill = level; break; }
      const i = c % nx, j = (c / nx) | 0;
      push(i > 0 ? c - 1 : -1); push(i < nx - 1 ? c + 1 : -1); push(j > 0 ? c - nx : -1); push(j < nx - 1 ? c + nx : -1);
      if (++n % 5000 === 0) yield;
    }
    // (never more than a few metres deep, nor over the flag stop or where you woke)
    spill = Math.min(spill ?? 1e9, D.crest ?? D.lvl0 + 7); // (or its crest, a dam that was built: beavers.js)
    for (const s2 of W.sites) if ((s2.kind === 'town' || s2.kind === 'start') && Math.abs(s2.x - mx) < R + 40 && Math.abs(s2.z - mz) < R + 40) spill = Math.min(spill, s2.h - 1.5);
    // the basin: what lies under that level, reached from the creek above (held inside the grid: if it would run
    // off the top of it, the pond stands no higher than where it would)
    const mask = new Uint8Array(NN);
    for (let pass = 0; pass < 6; pass++) {
      mask.fill(0); const stack = [];
      for (const c of seeds) { mask[c] = 1; stack.push(c); }
      let lowEdge = 1e9;
      while (stack.length) { const c = stack.pop(), i = c % nx, j = (c / nx) | 0; if (edge(c)) lowEdge = Math.min(lowEdge, hg[c]); for (const o of [i > 0 ? c - 1 : -1, i < nx - 1 ? c + 1 : -1, j > 0 ? c - nx : -1, j < nx - 1 ? c + nx : -1]) if (o >= 0 && !mask[o] && hg[o] < spill) { mask[o] = 1; stack.push(o); } }
      // (nor over a homeplace, a crossing or a ford, the road, the track, or your camp: it stands no higher than
      // the lowest of them in its basin, a hand under it)
      let lowKeep = 1e9;
      const keep = (x, z, h) => { const c = cell(x, z); if (c >= 0 && mask[c]) lowKeep = Math.min(lowKeep, h ?? hg[c]); };
      for (const s2 of W.sites) if (s2.kind !== 'beaver' && s2.kind !== 'falls') keep(s2.x, s2.z, s2.h);
      for (const q of [...(W.crossings || []), ...(W.fords || [])]) keep(q.x, q.z);
      for (const L of W.roads || []) for (const q of L) keep(q.x, q.z);
      for (const q of W.rail || []) keep(q.x, q.z, q.h);
      for (const q of [...(this.game.fires || []), ...(this.game.shelters || []), ...(this.game.snares || [])]) if (q && Number.isFinite(q.x)) keep(q.x, q.z);
      if (lowEdge > 1e8 && lowKeep > 1e8) break;
      spill = Math.min(lowEdge - 0.05, lowKeep - 0.3);
    }
    if (spill - D.lvl0 < (D.beaver ? 0.45 : 0.6)) { D.rec.dam.state = 'none'; D.dead = true; return; }
    const hs = []; for (let c = 0; c < NN; c++) if (mask[c]) hs.push(hg[c]);
    hs.sort((a, b) => a - b);
    // (its shore drawn a cell out, under the ground, as a lake's is; but not out over the dam, where the ground
    // falls away below the water on the far side)
    const draw = new Uint8Array(NN); for (let c = 0; c < NN; c++) if (mask[c]) { const i = c % nx, j = (c / nx) | 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < nx && b < nx && (mask[b * nx + a] || hg[b * nx + a] >= spill) && !(D.past && D.past(x0 + (a + 0.5) * res, z0 + (b + 0.5) * res))) draw[b * nx + a] = 1; } }
    D.spill = spill; D.hs = hs; D.res = res;
    D.pond = { x0, z0, x1: x0 + nx * res, z1: z0 + nx * res, res, nx, mask, level: Math.max(D.level, D.lvl0) };
    D.level = D.pond.level;
    D.mesh = this.pondMesh(D.pond, draw);
    if (!D.beaver) this.showPonds();
    const P = this.game.player.pos;
    if (!D.beaver && Math.hypot(q0.x - P.x, q0.z - P.z) < 800 && D.rec.dam.state === 'filling' && D.level < D.lvl0 + 0.2) this.game.toast?.('The slide has stopped the creek. The water is backing up behind it.');
  }
  // still water over the basin, at the pond's level (the same sheet a lake is: water.js)
  pondMesh(P, draw) {
    const pos = [], flow = [], flow2 = [], bank = [], rise = [], acr = [], stain = [], src = [], idx = [];
    let n = 0;
    for (let c = 0; c < draw.length; c++) {
      if (!draw[c]) continue;
      const i = c % P.nx, j = (c / P.nx) | 0, x0 = P.x0 + i * P.res, z0 = P.z0 + j * P.res;
      for (const [px, pz] of [[x0, z0], [x0 + P.res, z0], [x0, z0 + P.res], [x0 + P.res, z0 + P.res]]) { pos.push(px, 0, pz); flow.push(px * 0.3, 0.5, 0.7); flow2.push(0.05, 0); bank.push(-1e4, -1e4); rise.push(0, 0, 0); acr.push(pz, 1e3); stain.push(0.15); src.push(-500, 0); }
      idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3); n += 4;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 3)); g.setAttribute('aFlow2', new THREE.Float32BufferAttribute(flow2, 2));
    g.setAttribute('aBank', new THREE.Float32BufferAttribute(bank, 2)); g.setAttribute('aRise', new THREE.Float32BufferAttribute(rise, 3));
    g.setAttribute('aAcross', new THREE.Float32BufferAttribute(acr, 2)); g.setAttribute('aStain', new THREE.Float32BufferAttribute(stain, 1)); g.setAttribute('aSrc', new THREE.Float32BufferAttribute(src, 2));
    const nrm = new Float32Array(n * 3); for (let k = 0; k < n; k++) nrm[k * 3 + 1] = 1; g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setIndex(n > 65000 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    g.computeBoundingSphere(); g.boundingSphere.radius += 12;
    const m = new THREE.Mesh(g, MATS.water); m.receiveShadow = true;
    m.position.y = P.level; m.updateMatrix(); m.matrixAutoUpdate = false;
    this.game.scene.add(m);
    return m;
  }
  // all the water that has been backed up since the world was made: behind slides, and behind beavers
  showPonds() { setPonds([...this.dams.filter((q) => q.pond && !q.dead).map((q) => q.pond), ...(this.game.beavers?.ponds() || []), ...(this.game.jams?.ponds() || [])]); }
  dropPond(D) {
    D.dead = true;
    if (D.mesh) { this.game.scene.remove(D.mesh); D.mesh.geometry.dispose(); D.mesh = null; }
    if (!D.beaver) this.showPonds();
  }
  setLevel(D, L) { D.level = L; D.rec.dam.level = +L.toFixed(3); if (D.pond) D.pond.level = L; if (D.mesh) { D.mesh.position.y = L; D.mesh.updateMatrix(); } }
  // filling, full and spilling over, breaking out
  tickDam(D, dt) {
    if (D.dead) return null;
    if (D.job) { if (D.job.next().done) D.job = null; return null; }
    if (D.rec.dam.state === 'breaking') return null;
    const r = W.rivers[D.ri], q = r[D.iu], wetK = Math.max(0, riseOf(q));
    // the creek's water: its catchment (ha) at its flow now, in game seconds (72 to each of yours)
    const Q = (q.area || 30) * 1.2e-3 * (1 + 12 * wetK), A = this.areaAt(D, D.level);
    if (D.level < D.spill - 0.04) { this.setLevel(D, Math.min(D.spill - 0.04, D.level + Q * 72 * dt / Math.max(A, 40))); if (D.level >= D.spill - 0.05) D.rec.dam.state = 'full'; return null; }
    // spilling over the top, and cutting into it: sooner in high water
    D.fullT += dt;
    if (this.bev) return null; // (one at a time: the other holds a little longer)
    if (Math.random() < dt * (1 + 4 * wetK) / (1200 * 1.6)) return this.breakOut(D);
    return null;
  }
  areaAt(D, L) { const h = D.hs; let a = 0, b = h.length; while (a < b) { const m = (a + b) >> 1; if (h[m] < L) a = m + 1; else b = m; } return a * D.res * D.res; }
  // the water a pond holds between two levels (m³)
  volume(D, a, b) { if (!D.hs || b <= a) return 0; let v = 0; const n = 6, h = (b - a) / n; for (let k = 0; k < n; k++) v += this.areaAt(D, a + (k + 0.5) * h) * h; return v; }
  // the creek just below the heap, where its water comes out
  foot(D) { const r = W.rivers[D.ri], S = liveSlides()[this.gone.indexOf(D.rec)]; let i = D.iDam; while (S && i < r.length - 2 && slideDist(S, r[i].x, r[i].z) < 3) i++; return r[i]; }
  breakOut(D) {
    const g = this.game, P = g.player.pos, r = W.rivers[D.ri], q0 = r[D.iDam], d = Math.hypot(q0.x - P.x, q0.z - P.z);
    D.rec.dam.state = 'broken';
    const L = this.records();
    g.chunks.slides(L); // (the workers: with the channel cut back through it)
    const i = this.gone.indexOf(D.rec), S = liveSlides()[i];
    g.chunks.stale(S);
    const near = [...g.chunks.chunks.values()].filter((c) => c.state === 'ready' && c.terrain && !(S.x1 < c.cx * CHUNK || S.x0 > (c.cx + 1) * CHUNK || S.z1 < c.cz * CHUNK || S.z0 > (c.cz + 1) * CHUNK));
    g.audio?.slide?.({ x: q0.x, z: q0.z }, P, d, 7);
    if (g.sleeping || !near.length) {
      setBreach(S, 1); for (const c of near) g.chunks.refresh(c);
      g.runoff.pour(D.ri, D.iDam, this.volume(D, D.lvl0, D.level)); // (seen or not, its water goes down the creek)
      this.dropPond(D); this.dams = this.dams.filter((x) => x !== D);
      if (g.sleeping) return d < 900 ? 'You wake to a roar of water down the hollow. The slide dam has given way.' : null;
      if (d < 1500) g.toast?.('A roar of water off down the hollow: the slide dam has given way.');
      return null;
    }
    D.rec.dam.state = 'breaking';
    // the channel cut back down through the heap: the vertices near the creek where it crossed
    const chunks = near.map((c) => {
      const geo = c.terrain.geometry, pos = geo.attributes.position, col = geo.attributes.color, idx = [], base = [], col0 = [];
      for (let v = 0; v < pos.count; v++) { const x = pos.getX(v), z = pos.getZ(v); if (x < S.x0 - 2 || x > S.x1 + 2 || z < S.z0 - 2 || z > S.z1 + 2 || riverRaw(x, z).d > 7) continue; idx.push(v); base.push(pos.getY(v)); col0.push(col.getX(v), col.getY(v), col.getZ(v)); }
      g.chunks.refresh(c, true);
      return { c, idx, base, col0, full: null };
    });
    this.bev = { D, S, t: 0, T: 26, chunks, from: D.level };
    g.toast?.(d < 600 ? 'A roar down the hollow: the slide dam is going! The creek comes down brown and high.' : 'A long roar of water off down the hollow: the slide dam has given way.', d < 600);
    return null;
  }
  stepBreach(dt) {
    const g = this.game, B = this.bev, D = B.D;
    // (the live slides may have been set again since it began: write the cut to the one the ground reads)
    const S = B.S = liveSlides()[this.gone.indexOf(D.rec)] || B.S;
    B.t += dt;
    const p = clamp(B.t / B.T, 0, 1), b = smoothstep(0, 0.7, p);
    if (!B.done) {
      setBreach(S, b);
      // the ground: only what the cut changes is moved, from the ground itself
      for (const R of B.chunks) {
        const c = R.c; if (!c.terrain || g.chunks.chunks.get(g.chunks.key(c.cx, c.cz)) !== c) continue;
        const pos = c.terrain.geometry.attributes.position;
        for (let q = 0; q < R.idx.length; q++) { const v = R.idx[q]; const x = pos.getX(v), z = pos.getZ(v), y = height(x, z); pos.setY(v, y); g.loose.cut(c, v, x, z, y); }
        g.loose.recut(c);
        this.finishMove(R, b);
      }
      // the pond going down the cut, and its water down the creek
      const L0 = D.level; this.setLevel(D, Math.max(D.lvl0, B.from - (B.from - D.lvl0) * smoothstep(0.05, 1, p)));
      const q = this.foot(D); g.loose.release(D.ri, D.iDam, q.x, q.z, q.w + 3, this.volume(D, D.level, L0));
    }
    if (p >= 1 && !B.done) {
      B.done = true; setBreach(S, 1);
      for (const R of B.chunks) g.chunks.swap(R.c);
      this.dropPond(D); this.dams = this.dams.filter((x) => x !== D); D.rec.dam.state = 'broken';
    }
    if (B.t > B.T * 1.8) this.bev = null;
  }
}
