// The food web. A coarse map of the whole country as an animal reads it (where the oaks are, where the
// hemlock coves are, where there is browse, where there is water) and, living on that map, the herds,
// flocks, bears and the coyote pack: each a point that drifts toward what it needs this season and this
// hour, whether or not you are there to see it. fauna.js gives a group its bodies when you come near and
// hands it back when you leave. What dies stays where it fell, and feeds what comes after.
import * as THREE from 'three';
import { W, HALF, cellIndex, forestDensity, openAt, fieldAt, nearestWaterDist, groundAt, waterAt } from '../world/worldgen.js';
import { GRID } from '../world/terrainGen.js';
import { clamp, smoothstep, mulberry32 } from '../util/noise.js';
import { DAY_SECONDS } from '../render/environment.js';
import { ITEMS } from './data.js';

export const EN = 64, ECELL = (HALF * 2) / EN;   // 64 m cells: about the grain a deer chooses ground at
const ci = (x, z) => clamp(Math.floor((z + HALF) / ECELL), 0, EN - 1) * EN + clamp(Math.floor((x + HALF) / ECELL), 0, EN - 1);
const HERDS = { deer: 40, turkey: 12, bear: 4, coyote: 1 };
const SPEED = { deer: 0.9, turkey: 0.5, bear: 0.8, coyote: 2.6 };       // m/s, unseen, when it has somewhere to be
const RANGE = { deer: 520, turkey: 420, bear: 1400, coyote: 1800 };     // how far from home it will stray
const MEAT = { deer: 6, turkey: 2, rabbit: 1, squirrel: 1 };
const WHY = {
  coyote: ' The throat is torn and a haunch opened: coyotes.', winter: ' Thin as a rail under the hide. The snow did this.',
  flood: ' Drowned, and left on the bank when the water went down.', fire: ' Singed black along one side. The fire ran it down.',
};
const hyp = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

export class Ecology {
  constructor(game) {
    this.game = game;
    const n = EN * EN;
    this.oak = new Float32Array(n); this.hem = new Float32Array(n); this.open = new Float32Array(n);
    this.dens = new Float32Array(n); this.wat = new Float32Array(n); this.burn = new Float32Array(n); this.hot = new Uint8Array(n);
    this.groups = []; this.carcasses = []; this.nextId = 1; this.pack = null;
    this.S = { season: 'autumn', feed: 1, night: 0, snow: 0, drought: 0, flood: 0, mast: 0.5, acorn: 1 };
    this.scent = 0; this.cook = 0; this.blood = 0; this.taint = 0; this.still = 0; this.hush = 0;
    this.bag = null; this.acc = 0; this.gi = 0; this.row = 0; this.lx = 0; this.lz = 0;
    this._pk = { x: 0, z: 0, s: 0 }; this._rc = { x: 0, z: 0, s: 0, bag: false }; this._hs = { kind: 'hangbag', x: 0, y: 0, z: 0, r: 1.4, label: 'Hang the bear bag here' };
    // the bear bag: a sack on a line (in the scene from the start, so nothing new has to be drawn mid-walk)
    const sack = new THREE.Mesh(new THREE.SphereGeometry(0.22, 7, 5).scale(1, 1.35, 1), new THREE.MeshLambertMaterial({ color: 0x8a7a60 }));
    const line = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.6, 4).translate(0, 1.05, 0), sack.material);
    this.bagMesh = new THREE.Group(); this.bagMesh.add(sack, line); this.bagMesh.visible = false; game.scene.add(this.bagMesh);
  }

  // ---- the map: what stands in each cell, read off the world once
  build() {
    this.built = true;
    const lo = W.lo, span = (W.hi - W.lo) || 1;
    for (let j = 0; j < EN; j++) for (let i = 0; i < EN; i++) {
      const c = j * EN + i, cx = -HALF + (i + 0.5) * ECELL, cz = -HALF + (j + 0.5) * ECELL;
      let oak = 0, hem = 0, op = 0, de = 0;
      for (let s = 0; s < 4; s++) {
        const x = cx + (s & 1 ? 1 : -1) * ECELL / 4, z = cz + (s & 2 ? 1 : -1) * ECELL / 4, k = cellIndex(x, z);
        const m = W.moist[k], tpi = W.tpi[k], e = (W.H[k] - lo) / span, d = forestDensity(x, z);
        // oak-hickory on the dry slopes and ridges; hemlock in the wet coves and along the runs (as the trees are zoned)
        oak += d * clamp(0.45 + 0.7 * (1 - m) * (tpi > 0 ? 1 : 0.6), 0, 1) * (1 - smoothstep(0.6, 0.85, e));
        hem += d * clamp(m * 1.3 + (tpi < 0 ? 0.35 : -0.2) - 0.35, 0, 1) * (1 - smoothstep(0.45, 0.7, e));
        op += Math.max(openAt(x, z), fieldAt(x, z).f);   // glades, balds, and the old fields going back to brush
        de += d;
      }
      this.oak[c] = oak / 4; this.hem[c] = hem / 4; this.open[c] = Math.min(1, op / 4); this.dens[c] = de / 4;
      this.wat[c] = nearestWaterDist(cx, cz) < ECELL * 0.7 ? 1 : 0;
    }
    this.context();
    for (this.row = 0; this.row < EN;) this.scars();
    const d = this.loaded; this.loaded = null;
    if (d && d.g) {
      for (const a of d.g) this.groups.push({ k: a[0], x: a[1], z: a[2], hx: a[3], hz: a[4], n: a[5], cool: 0, fed: a[6] || 0, back: a[7] || 0, live: false });
      for (const a of d.c || []) { const c = this.addCarcass(a[0], a[1], a[2], a[6]); c.rot = a[3]; c.meat = a[4]; c.hide = a[5]; c.cut = a[7] || 0; this.relabel(c); }
      this.taint = d.taint || 0; this.cook = d.cook || 0; this.blood = d.blood || 0;
      if (d.bag) this.raiseBag(d.bag.x, d.bag.z, d.bag.items);
    } else this.seedGroups();
    this.pack = this.groups.find((G) => G.k === 'coyote') || null;
  }
  // burn scars (and what is alight this minute), a row of the map at a time
  scars() {
    const st = this.game.fire.state, j = this.row, q = GRID / EN;
    for (let i = 0; i < EN; i++) {
      let b = 0;
      for (let v = 0; v < q; v++) for (let u = 0; u < q; u++) if (st[(j * q + v) * GRID + i * q + u] >= 2) b += st[(j * q + v) * GRID + i * q + u] === 3 ? 1.6 : 0.6; // (black ground is poor feed; the green flush after it is the best there is)
      this.burn[j * EN + i] = Math.min(1.6, b / (q * q));
    }
    this.row++;
  }
  // a hard-mast year: the oaks bear heavily about one autumn in four and fail about one in three, the same
  // year over the whole country, and everything that eats acorns lives by it
  mast(year = this.game.env.yearN || 0) {
    const r = mulberry32(((this.game.seed | 0) * 31 + year * 7919 + 11) | 0)();
    return r < 0.3 ? 0.1 : r < 0.74 ? 0.5 : 1;
  }
  context() {
    const g = this.game, env = g.env, S = this.S, hr = env.time * 24, F = W.flood || {};
    S.season = g.season; S.snow = env.snowCover || 0; S.drought = W.drought || 0;
    S.flood = Math.max(F.fast || 0, F.slow || 0, (F.surge || 0) * 4);
    S.feed = hr < 9.5 || hr > 16.5 ? 1 : 0; S.night = env.dayFactor < 0.35 ? 1 : 0;
    S.mast = this.mast(); S.acorn = { autumn: 1, winter: 0.6, spring: 0.2, summer: 0 }[S.season] ?? 0;
  }

  // ---- what a cell is worth to an animal, now
  score(k, c) {
    if (this.hot[c]) return -6;
    const S = this.S, o = this.open[c], d = this.dens[c], oak = this.oak[c], hem = this.hem[c], w = this.wat[c], b = this.burn[c];
    const edge = d > 0.25 && d < 0.7 ? 1 : 0, acorns = oak * S.mast * S.acorn;
    let s;
    if (k === 'deer') {
      if (S.snow > 0.55) s = hem * 2.2 + d * 0.4 + acorns * 0.6;            // yarded up: thermal cover, and what the hemlocks drop
      else if (S.feed) s = o + b * 1.3 + edge * 0.5 + acorns * 1.6 + w * (0.25 + S.drought * 1.2);   // browse in gaps, scars and old fields; mast; water in a dry spell
      else s = d * 0.9 + hem * 0.6 + (1 - o) * 0.2;                         // lying up in the thick stuff through the day
    } else if (k === 'turkey') s = oak * (0.5 + S.mast * S.acorn * 1.4) + edge * 0.5 + o * (S.season === 'summer' ? 0.7 : 0.2) + (S.snow > 0.5 ? hem * 0.8 : 0);
    else if (k === 'bear') {
      if (S.season === 'spring') s = o + w * 0.5 + hem * 0.4;               // first green, the wet coves
      else if (S.season === 'summer') s = o * 0.8 + b + edge * 0.6 + w * 0.2;   // berries: openings, edges, last year's burn
      else s = acorns * 2.2 + (1 - S.mast) * (o * 0.9 + edge * 0.4);        // under the oaks; when they fail, wandering, and bold
    } else s = o * 0.6 + edge * 0.6 + b * 0.4;                              // coyote: open ground and edges, where things can be run
    if (S.flood > 0.3) s -= w * S.flood * 1.5;
    return s;
  }
  // a bear that is a sow with cubs this year (from her home and the year: one or two, out of the den in spring)
  cubsOf(G) { if (!G || G.k !== 'bear' || this.game.season === 'winter') return 0; const h = Math.abs(Math.sin(G.hx * 12.99 + G.hz * 78.23 + (this.game.env.yearN || 0) * 3.1) * 43758.5) % 1; return h < 0.45 ? (h < 0.2 ? 2 : 1) : 0; }
  at(k, x, z) { if (!this.built) this.build(); return this.score(k, ci(x, z)); }
  // Send the nearest group of a kind (within reach of its home range) to the best of its own ground near a
  // point: the director's nudge. Returns the group, or null if none would truthfully go there.
  lure(k, x, z, within = 1100) {
    if (!this.built) this.build();
    let best = null, bd = within;
    for (const G of this.groups) { if (G.k !== k || G.n <= 0) continue; const d = hyp(G.x, G.z, x, z); if (d < bd && hyp(x, z, G.hx, G.hz) < RANGE[k] * 1.8) { bd = d; best = G; } } // (held loosely to its range, as it is)
    if (!best) return null;
    let bs = -1e9, bx = x, bz = z;
    for (let n = 0; n < 24; n++) { const a = n * 2.4, r = 20 + n * 6, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, s = this.score(k, ci(px, pz)); if (s > bs) { bs = s; bx = px; bz = pz; } }
    if (bs < 0.35) return null; // (nothing there it wants)
    best.lure = { x: bx, z: bz, until: this.game.time + 300 };
    return best;
  }
  // the best ground for k in a ring round a point (dry land, inside the world); null if there is none
  pick(k, x, z, r0, r1, tries = 14) {
    if (!this.built) this.build();
    let bs = -1e9, got = false; const o = this._pk;
    for (let t = 0; t < tries; t++) {
      const a = Math.random() * 6.283, d = r0 + Math.random() * (r1 - r0), px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d;
      if (Math.abs(px) > HALF - 40 || Math.abs(pz) > HALF - 40 || waterAt(px, pz)) continue;
      const s = this.score(k, ci(px, pz)) + Math.random() * 0.3;
      if (s > bs) { bs = s; o.x = px; o.z = pz; o.s = s; got = true; }
    }
    return got ? o : null;
  }
  // the nearest group of a kind within r (free: one nobody is looking at, and not just driven off)
  nearest(k, x, z, r = 1e9, free = false) {
    if (!this.built) this.build();
    let best = null, bd = r; const now = this.game.absTime();
    for (const G of this.groups) {
      if (G.k !== k || G.n <= 0 || (free && (G.live || G.cool > now))) continue;
      const d = hyp(G.x, G.z, x, z);
      if (d < bd) { bd = d; best = G; }
    }
    return best;
  }
  seedGroups() {
    const rnd = mulberry32(((this.game.seed | 0) + 77) | 0);
    for (const k of Object.keys(HERDS)) for (let i = 0; i < HERDS[k]; i++) {
      let bx = 0, bz = 0, bs = -1e9;
      for (let t = 0; t < 12; t++) {
        const x = (rnd() - 0.5) * (HALF * 2 - 200), z = (rnd() - 0.5) * (HALF * 2 - 200);
        if (waterAt(x, z)) continue;
        let s = this.score(k, ci(x, z)) + rnd() * 0.6;
        for (const G of this.groups) if (G.k === k && hyp(G.x, G.z, x, z) < 160) s -= 1;
        if (s > bs) { bs = s; bx = x; bz = z; }
      }
      const n = k === 'deer' ? 2 + Math.floor(rnd() * 4) : k === 'turkey' ? 3 + Math.floor(rnd() * 5) : k === 'coyote' ? 2 + Math.floor(rnd() * 3) : 1;
      this.groups.push({ k, x: bx, z: bz, hx: bx, hz: bz, n, cool: 0, fed: 0, back: 0, live: false });
    }
  }

  // ---- time
  update(dt) {
    if (!this.built) this.build();
    this.hush = Math.max(0, this.hush - dt * 0.15);
    if (this.cook > 0) this.cook = Math.max(0, this.cook - dt / (DAY_SECONDS * 0.08));   // a cooking smell hangs about for a couple of hours
    this.acc += dt;
    if (this.acc < 1) return;
    const el = this.acc, g = this.game; this.acc = 0;
    this.context();
    this.hot.fill(0);
    for (const b of g.fire.burning.values()) this.hot[ci(b.x, b.z)] = 1;
    if (this.row >= EN) this.row = 0;
    this.scars();
    this.smell(el);
    this.stores(el);
    const N = this.groups.length;
    for (let q = 0; q < 6 && N; q++) {
      const G = this.groups[this.gi = (this.gi + 1) % N], gdt = Math.min(90, g.time - (G.at ?? g.time));
      G.at = g.time;
      if (gdt > 0) this.moveGroup(G, gdt);
    }
    this.decay(el);
    // the pack sings from wherever it is: at dusk, and now and again through the night
    const K = this.pack, now = g.absTime();
    if (K && K.n > 0 && this.S.night && now > (K.howl || 0)) { K.howl = now + 0.03 + Math.random() * 0.08; this.howl(false); }
  }
  howl(excited) {
    const K = this.pack, g = this.game, P = g.player.pos;
    if (!K || hyp(K.x, K.z, P.x, P.z) > 1100 || g.env.underground) return;
    g.audio?.coyotes?.(K, P, K.n, excited);
    g.fauna?.howling?.();
  }
  // one group's hour: die of what kills deer, then move a little toward the best ground in reach
  moveGroup(G, dt) {
    const g = this.game, S = this.S, days = dt / DAY_SECONDS, now = g.absTime();
    if (G.live) return;
    if (G.n <= 0) {
      // a patch that has lost its animals is found again in a few days by others coming in over the ridge
      if (G.k !== 'coyote' && now > G.back) { G.n = G.k === 'deer' ? 2 : G.k === 'turkey' ? 3 : 1; G.x = G.hx; G.z = G.hz; }
      return;
    }
    if (G.k === 'bear' && S.season === 'winter') return;     // denned
    const c = ci(G.x, G.z), i0 = c % EN, j0 = (c / EN) | 0;
    if (G.k === 'deer') {
      let p = 0, by = '';
      if (this.hot[c]) { p = 8; by = 'fire'; }                                            // overrun by the front
      else if (S.flood > 0.5 && this.wat[c]) { p = 1.2 * S.flood; by = 'flood'; }          // taken crossing a river in spate
      else if (S.season === 'winter' && S.snow > 0.6) { p = 0.1 * (1.3 - this.hem[c]); by = 'winter'; }   // winterkill, worst outside the yards
      if (p && Math.random() < p * days) this.die(G, by);
      if (G.n <= 0) return;
    }
    let tx = G.x, tz = G.z, sp = SPEED[G.k], go = false;
    // fire in this cell or the next: straight away from it, fast
    let fx = 0, fz = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const i = i0 + di, j = j0 + dj; if (i >= 0 && j >= 0 && i < EN && j < EN && this.hot[j * EN + i]) { fx -= di || (Math.random() - 0.5); fz -= dj || (Math.random() - 0.5); } }
    if (fx || fz) { const l = Math.hypot(fx, fz) || 1; tx = G.x + fx / l * 200; tz = G.z + fz / l * 200; sp *= 4; go = true; }
    else if (G.k === 'coyote' && this.packPlan(G, days)) { tx = G.tx; tz = G.tz; go = true; }
    else {
      // meat on the wind, or yours, will pull a bear off its feed
      const C = G.k === 'bear' ? this.carrion(G.x, G.z, 600) : null, R = G.k === 'bear' && !C ? this.reach(G.x, G.z) : null;
      if (C) { tx = C.x; tz = C.z; go = hyp(tx, tz, G.x, G.z) > 8; }
      else if (R && hyp(R.x, R.z, G.x, G.z) > 70) { tx = R.x; tz = R.z; go = true; }
      // (bound for good ground it would go to anyway, which happens to lie across your way: main.js director)
      else if (G.lure && g.time < G.lure.until && hyp(G.lure.x, G.lure.z, G.x, G.z) > 20) { tx = G.lure.x; tz = G.lure.z; go = true; }
      else {
        let bs = -1e9, bi = c;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const i = i0 + di, j = j0 + dj;
          if (i < 1 || j < 1 || i >= EN - 1 || j >= EN - 1) continue;
          const cc = j * EN + i, cx = -HALF + (i + 0.5) * ECELL, cz = -HALF + (j + 0.5) * ECELL;
          let s = this.score(G.k, cc) - (di || dj ? 0.15 : 0) - (hyp(cx, cz, G.hx, G.hz) / RANGE[G.k]) ** 2;
          for (const O of this.groups) if (O !== G && O.k === G.k && O.n > 0 && ci(O.x, O.z) === cc) s -= 0.35;   // room for only so many
          if (s > bs) { bs = s; bi = cc; }
        }
        if (bi !== c) {
          // (each group keeps to its own corner of a cell, so they don't stack)
          const ox = ((G.hx * 7.3) % 1) * ECELL * 0.3, oz = ((G.hz * 5.1) % 1) * ECELL * 0.3;
          tx = -HALF + ((bi % EN) + 0.5) * ECELL + ox; tz = -HALF + (((bi / EN) | 0) + 0.5) * ECELL + oz; go = true;
        }
      }
    }
    if (!go) return;
    const d = hyp(tx, tz, G.x, G.z), step = Math.min(d, sp * dt);
    if (d > 1) { G.x = clamp(G.x + (tx - G.x) / d * step, -HALF + 60, HALF - 60); G.z = clamp(G.z + (tz - G.z) / d * step, -HALF + 60, HALF - 60); }
  }
  // where the pack is bound tonight (G.tx, G.tz); unseen, it may make its kill
  packPlan(G, days) {
    const g = this.game, S = this.S, now = g.absTime();
    const C = this.carrion(G.x, G.z, 900);
    if (C) { G.tx = C.x; G.tz = C.z; return hyp(C.x, C.z, G.x, G.z) > 10; }
    if (!S.night) { G.tx = G.hx; G.tz = G.hz; return hyp(G.hx, G.hz, G.x, G.z) > 30; }   // laid up by day
    if (now > G.fed) {
      const D = this.nearest('deer', G.x, G.z, 800);
      if (D) {
        G.tx = D.x; G.tz = D.z;
        const d = hyp(D.x, D.z, G.x, G.z);
        // most chases fail; deep snow, which bears a coyote and not a deer, changes the odds
        if (d < 90 && !D.live && days > 0 && Math.random() < (S.snow > 0.5 ? 1.8 : 0.7) * days) { this.die(D, 'coyote'); G.fed = now + 1.2; this.howl(true); }
        return d > 40;
      }
    }
    return false;
  }
  // one of a group dies: the group is one fewer, and there is a carcass
  die(G, by, x = G.x, z = G.z) {
    G.n = Math.max(0, G.n - 1);
    if (G.n <= 0) G.back = this.game.absTime() + 2 + Math.random() * 3;
    for (let t = 0; t < 6 && (waterAt(x, z) && by !== 'flood'); t++) { x = G.x + (Math.random() - 0.5) * 50; z = G.z + (Math.random() - 0.5) * 50; }
    return this.addCarcass('deer', x, z, by);
  }

  // ---- carcasses
  addCarcass(k, x, z, by = '') {
    const g = this.game, y = groundAt(x, z);
    const c = { id: this.nextId++, k, x, z, y, rot: 0, meat: MEAT[k] || 1, hide: k === 'deer' ? 1 : 0, by, cut: 0, st: -1, gone: false, vis: null };
    c.o = { x, y: y + 0.3, z, r: k === 'deer' ? 1.7 : 1.1, kind: 'carcass', c, label: '' };
    g.interactables.insert(c.o);
    this.carcasses.push(c);
    this.relabel(c);
    if (this.carcasses.length > 28) this.drop(this.carcasses[0]);
    return c;
  }
  drop(c) { c.gone = true; this.game.interactables.remove(c.o); const i = this.carcasses.indexOf(c); if (i >= 0) this.carcasses.splice(i, 1); }
  relabel(c) {
    const st = c.meat < 1 ? 9 : c.rot < 0.5 ? 0 : c.rot < 1.2 ? 1 : c.rot < 2.5 ? 2 : 3;
    if (st === c.st) return;
    c.st = st;
    const how = ['fresh', 'a day gone', 'turning', 'foul'][st];
    c.o.label = st === 9 ? (c.k === 'deer' ? (c.hide && c.rot < 2.5 ? 'Take the hide (hatchet)' : 'Bones, picked clean') : '') : c.k === 'deer' ? `Butcher the deer with the hatchet (${how})` : `Pick up the ${c.k} (${how})`;
  }
  // meat goes off with warmth and time, and is eaten: by crows and vultures in daylight, far faster
  // by the pack or a bear once they have found it
  decay(el) {
    const g = this.game, env = g.env, days = el / DAY_SECONDS, day = env.dayFactor > 0.4;
    for (let i = this.carcasses.length - 1; i >= 0; i--) {
      const c = this.carcasses[i], small = c.k !== 'deer';
      c.rot += clamp((env.tempAt(c.y) + 1) / 16, 0.04, 1.8) * days;          // a day at 15°, a week at freezing, all winter under snow
      if (c.meat > 0) {
        let eat = day && c.rot > 0.05 ? (small ? 1.5 : 0.9) : 0;
        for (const G of this.groups) if ((G.k === 'coyote' || G.k === 'bear') && G.n > 0 && hyp(G.x, G.z, c.x, c.z) < 45) eat += G.k === 'bear' ? 10 : 2.5 * G.n;
        c.meat = Math.max(0, c.meat - eat * days);
      }
      if (small ? c.meat <= 0 || c.rot > 4 : c.rot > 14) { this.drop(c); continue; }
      this.relabel(c);
    }
    if (this.taint && !g.inv.has('meat') && !g.inv.has('cooked')) this.taint = 0;
  }
  // the nearest carcass worth going to within r (birds: what vultures and crows would be on by day)
  carrion(x, z, r, birds = false) {
    let best = null, bd = r;
    for (const c of this.carcasses) {
      if (c.meat < 0.3 || (birds ? c.rot < 0.03 || c.rot > 6 : c.rot > 5)) continue;
      const d = hyp(c.x, c.z, x, z);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  butcher(c) {
    const g = this.game, inv = g.inv;
    const risk = clamp((c.rot - 0.6) * 0.4, 0, 0.9);
    if (c.k !== 'deer') {
      const n = c.k === 'turkey' ? 2 : 1;
      inv.add('meat', n); this.taint = Math.max(this.taint, risk); this.blood = 1;
      g.audio.pickup(); g.toast(`+${n} Raw Meat` + (risk > 0.25 ? '. It smells wrong already.' : ''));
      this.drop(c);
      return;
    }
    const n = Math.min(2, Math.floor(c.meat)), hide = c.hide && c.rot < 2.5;
    if (!n && !hide) { g.toast('Nothing left on it worth carrying.'); return; }
    if (!inv.has('hatchet')) { g.toast('You need an edge to open it up. A hatchet would do.'); return; }
    let msg = '';
    if (n) { inv.add('meat', n); c.meat -= n; msg = `+${n} Raw Meat`; this.taint = Math.max(this.taint, risk); }
    if (hide) { inv.add('hide', 1); c.hide = 0; msg += (msg ? ', ' : '') + '+1 Deer Hide'; }
    if (!c.cut) msg += '.' + (WHY[c.by] || '');
    c.cut = 1; this.blood = 1;
    g.audio.chop?.(); g.later(0.15, () => g.audio.thunk?.());
    g.toast(msg + (n && risk > 0.25 ? ' The meat smells wrong already: cook it hard, and even then.' : ''));
    c.st = -1; this.relabel(c);
    g.learn?.('scent');
  }
  // eating meat off something that lay too long
  ate(k) {
    const g = this.game;
    if (this.taint > 0 && Math.random() < this.taint * (k === 'meat' ? 1 : 0.5)) { g.sick = Math.max(g.sick, 170); g.later(3, () => g.toast('That meat had turned. Your gut knows it before you do.')); }
  }

  // ---- scent: what you carry and do, as the woods smell it (0 nothing .. 1 fresh meat)
  smell(el) {
    const g = this.game, P = g.player;
    let mx = 0, sum = 0;
    for (const [k, n] of g.inv.m) { const s = ITEMS[k] && ITEMS[k].smell; if (s) { if (s > mx) mx = s; sum += s * Math.min(n, 4); } }
    this.blood = Math.max(0, this.blood - el / (DAY_SECONDS * 0.2));
    this.scent = clamp(Math.max(mx * 0.75 + Math.min(0.25, sum * 0.05), this.cook) + (P.bleeding || 0) * 0.5 + this.blood * 0.3, 0, 1.5);
    // (and how long you have been in one place: a camp, to anything that raids camps)
    if (hyp(P.pos.x, P.pos.z, this.lx, this.lz) > 6) { this.still = 0; this.lx = P.pos.x; this.lz = P.pos.z; } else this.still += el;
  }
  cooked(s = 0.8) { this.cook = Math.max(this.cook, s); }
  // does the smell of you (or of the bag you hung) carry to an animal standing at x, z? → where it leads
  reach(x, z) {
    const g = this.game, P = g.player.pos, o = this._rc;
    let best = 0;
    for (let q = 0; q < 2; q++) {
      const s = q ? (this.bag ? this.bag.s : 0) : this.scent, sx = q ? this.bag?.x : P.x, sz = q ? this.bag?.z : P.z;
      if (s < 0.15) continue;
      const to = this._to || (this._to = { x: 0, z: 0 }); to.x = x; to.z = z;
      const d = hyp(sx, sz, x, z), k = g.fauna.scentFactor(q ? this.bag : P, to);   // (downwind of it, twice as far)
      const v = (30 + 170 * s) * k / 1.3 - d;
      if (v > best) { best = v; o.x = sx; o.z = sz; o.s = s; o.bag = !!q; }
    }
    return best > 0 ? o : null;
  }

  // ---- the bear bag
  // a trunk in front of you to hang it from, if you are carrying one (for the E prompt)
  hangSpot() {
    const g = this.game, P = g.player;
    if (this.bag || !g.inv.has('bearbag')) return null;
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), o = this._hs;
    let bd = 2.6, got = false;
    g.colliders.query(P.pos.x, P.pos.z, 2.6, (c) => {
      if (c.kind !== 0 || c.box || c.r > 0.9 || c.r < 0.12) return;
      const dx = c.x - P.pos.x, dz = c.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d < bd && (dx * fx + dz * fz) / (d || 1) > 0.5) { bd = d; o.x = c.x; o.z = c.z; got = true; }
    });
    if (!got) return null;
    o.y = groundAt(o.x, o.z) + 1.5;
    return o;
  }
  hang(o) {
    const g = this.game, inv = g.inv, items = {};
    for (const [k, n] of [...inv.m]) if (ITEMS[k] && ITEMS[k].smell) { items[k] = n; inv.remove(k, n); }
    if (!Object.keys(items).length) { g.toast('Nothing in your satchel a bear would want.'); return; }
    inv.remove('bearbag');
    this.raiseBag(o.x, o.z, items);
    g.audio.craft?.();
    g.toast('You throw the line over a limb and haul your food up out of reach. Now sleep somewhere else.');
    g.learn?.('scent');
  }
  raiseBag(x, z, items) {
    const g = this.game, y = groundAt(x, z);
    let mx = 0; for (const k of Object.keys(items)) mx = Math.max(mx, ITEMS[k]?.smell || 0);
    const P = g.player.pos, d = hyp(P.x, P.z, x, z) || 1;
    const bx = x + (P.x - x) / d * 0.9, bz = z + (P.z - z) / d * 0.9;
    this.bag = { x, z, items, s: mx * 0.8, o: { x: bx, y: y + 1.6, z: bz, r: 1.5, kind: 'bearbag', label: 'Let down the bear bag' } };
    this.bagMesh.position.set(bx, y + 3.3, bz); this.bagMesh.visible = true;
    g.interactables.insert(this.bag.o);
  }
  takeBag() {
    const g = this.game, B = this.bag;
    if (!B) return;
    for (const [k, n] of Object.entries(B.items)) g.inv.add(k, n);
    g.inv.add('bearbag', 1);
    g.interactables.remove(B.o); this.bagMesh.visible = false; this.bag = null;
    g.audio.pickup(); g.toast('You let the bag down. Everything is as you left it.');
  }
  // from the satchel: hang it at the tree you are standing at
  useBag() { const o = this.hangSpot(); if (o) this.hang(o); else this.game.toast(this.bag ? 'It is already hanging.' : 'Stand facing a tree to hang it from (E).'); }
  interact(o) {
    if (o.kind === 'carcass') this.butcher(o.c);
    else if (o.kind === 'bearbag') this.takeBag();
    else if (o.kind === 'hangbag') this.hang(o);
  }

  // ---- what you leave about: meat on a rack with no fire under it, fish in a trap. While you are off
  // somewhere (or asleep) the woods find them: a bear pulls the whole rack's hanging down, a raccoon works
  // along it strip by strip in the night, and a trap is a larder to a raccoon, a mink or a heron.
  // A fire kept burning by the rack keeps them off it, as it does off you.
  stores(el) {
    const g = this.game, F = g.forage; if (!F) return;
    const S = this.S, P = g.player.pos, days = el / DAY_SECONDS;
    for (const r of F.racks) {
      const dP = hyp(r.x, r.z, P.x, P.z);
      if (r.robbed && dP < 9 && !g.sleeping) { g.toast(r.robbed === 'bear' ? 'The rack is down and the strips are gone. Bear sign all round it.' : 'Hand-prints in the ash, and less on the rack than you hung there. Raccoon.'); r.robbed = null; g.learn?.('scent'); }
      if (!r.items.length || F.rackFire(r) || (dP < 35 && !g.sleeping)) continue;
      const raw = r.items.reduce((a, it) => a + (it.prog < 1 ? 1 : 0.4), 0), s = Math.min(1, 0.35 + raw * 0.15);
      const B = S.season !== 'winter' ? this.nearest('bear', r.x, r.z, 650, true) : null;
      if (B && Math.random() < 1.1 * s * days) { r.items.length = 0; r.robbed = 'bear'; F.drawRack(r); B.fed = Math.min(1, (B.fed || 0) + 0.3); continue; }
      if (S.night && S.season !== 'winter' && Math.random() < 1.6 * s * days) { r.items.splice(0, 1 + (Math.random() < 0.5 ? 1 : 0)); r.robbed = r.robbed || 'coon'; F.drawRack(r); }
    }
    for (const t of F.traps) {
      const dP = hyp(t.x, t.z, P.x, P.z);
      if (t.robbed && dP < 9 && !g.sleeping) { g.toast('Scales on the bank stones and small wet prints. Something has been fishing your trap for you.'); t.robbed = false; }
      if (t.fish > 0 && (dP > 45 || g.sleeping) && Math.random() < (S.night ? 0.9 : 0.35) * days) { t.fish--; t.robbed = true; }
    }
  }

  // ---- thieves
  // take n units of whatever smells strongest (only: a list of items it will bother with); → what went
  steal(n, only = null) {
    const inv = this.game.inv; let what = '', took = 0;
    while (took < n) {
      let bk = null, bs = 0;
      for (const [k] of inv.m) { const s = ITEMS[k] && ITEMS[k].smell; if (s && (!only || only.includes(k)) && s + Math.random() * 0.2 > bs) { bs = s + Math.random() * 0.2; bk = k; } }
      if (!bk) break;
      inv.remove(bk, 1); took++;
      const nm = ITEMS[bk].name.toLowerCase(); if (!what.includes(nm)) what += (what ? ' and ' : '') + nm;
    }
    return took ? 'your ' + what : '';
  }
  // asleep: the world goes on, and food left on the ground beside you is found by whatever is about.
  // A fire keeps most things off; a hung bag takes the trouble somewhere else. → what woke you, if anything did
  sleepTick(dt) {
    const g = this.game, S = this.S, P = g.player.pos, days = dt / DAY_SECONDS, fire = g.nearFire(8);
    this.update(dt);
    if (this.bag && hyp(this.bag.x, this.bag.z, P.x, P.z) < 30 && Math.random() < 1.2 * this.bag.s * days * (fire ? 0.4 : 1)) return 'You wake to claws on bark, close by. Something is working at the tree where the bag hangs, and cannot reach it. You hung it too near your bed.';
    if (this.scent < 0.12 || g.env.indoor) return null;
    const s = Math.min(1, this.scent);
    if (S.night && S.season !== 'winter' && Math.random() < 2.5 * s * days * (fire ? 0.3 : 1)) {
      const what = this.steal(1 + (Math.random() < 0.4 ? 1 : 0));
      if (what) { g.fauna.coonRun?.(true); return `You wake to a rattle and a chitter. A raccoon has been through your satchel, and is gone with ${what}.`; }
    }
    const K = this.pack;
    if (K && K.n > 0 && S.night && !fire && hyp(K.x, K.z, P.x, P.z) < 500 && Math.random() < 2 * s * days) {
      const what = this.steal(3, ['meat', 'cooked', 'jerky', 'fish', 'cookedfish']);
      if (what) { K.x = P.x + 40; K.z = P.z + 40; return `You wake with a start. Grey shapes slide off between the trees, and ${what} went with them.`; }
    }
    const B = S.season !== 'winter' ? this.nearest('bear', P.x, P.z, 650, true) : null;
    if (B && Math.random() < (0.9 + (S.season === 'autumn' && S.mast < 0.3 ? 1.4 : 0)) * s * days * (fire ? 0.12 : 1)) {
      const what = this.steal(6);
      if (what) { g.fauna.bearAtCamp?.(B); return `You wake to heavy breathing and the sound of your satchel being torn open. A bear has ${what}. Lie still.`; }
    }
    return null;
  }

  toJSON() {
    if (!this.built) return this.loaded || null;
    const r = Math.round;
    return {
      g: this.groups.map((G) => [G.k, r(G.x), r(G.z), r(G.hx), r(G.hz), G.n, +G.fed.toFixed(2), +G.back.toFixed(2)]),
      c: this.carcasses.map((c) => [c.k, r(c.x), r(c.z), +c.rot.toFixed(2), +c.meat.toFixed(2), c.hide, c.by, c.cut]),
      bag: this.bag ? { x: this.bag.x, z: this.bag.z, items: this.bag.items } : null,
      taint: +this.taint.toFixed(2), cook: +this.cook.toFixed(2), blood: +this.blood.toFixed(2),
    };
  }
  fromJSON(d) { if (d) this.loaded = d; }
}
