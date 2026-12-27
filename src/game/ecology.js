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
import { Web, EN } from './population.js';

export { EN };
export const ECELL = (HALF * 2) / EN;   // 64 m cells: about the grain a deer chooses ground at
const ci = (x, z) => clamp(Math.floor((z + HALF) / ECELL), 0, EN - 1) * EN + clamp(Math.floor((x + HALF) / ECELL), 0, EN - 1);
const RANGE = { deer: 520, turkey: 420, bear: 1400, coyote: 1100 };
const SPIN_YEARS = 4;   // the years run before you arrive (population.js spinUp)
const WHY = {
  coyote: ' The throat is torn and a haunch opened: coyotes.', bear: ' Opened from the belly and half of it gone, the grass flattened all round: a bear.', bobcat: ' Two small deep holes at the throat, and claw marks along the shoulder: a cat.', winter: ' Thin as a rail under the hide. The snow did this.',
  starved: ' Thin as a rail under the hide, the hip bones standing up. There was not enough to eat.',
  flood: ' Drowned, and left on the bank when the water went down.', fire: ' Singed black along one side. The fire ran it down.',
};
const hyp = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

export class Ecology extends Web {
  constructor(game) {
    super(HALF, DAY_SECONDS);
    this.game = game; this.pack = null;
    this.scent = 0; this.cook = 0; this.blood = 0; this.taint = 0; this.still = 0; this.hush = 0;
    this.bag = null; this.acc = 0; this.gi = 0; this.row = 0; this.lx = 0; this.lz = 0;
    this._pk = { x: 0, z: 0, s: 0 }; this._rc = { x: 0, z: 0, s: 0, bag: false }; this._hs = { kind: 'hangbag', x: 0, y: 0, z: 0, r: 1.4, label: 'Hang the bear bag here' };
    // the bear bag: a sack on a line (in the scene from the start, so nothing new has to be drawn mid-walk)
    const sack = new THREE.Mesh(new THREE.SphereGeometry(0.22, 7, 5).scale(1, 1.35, 1), new THREE.MeshLambertMaterial({ color: 0x8a7a60 }));
    const line = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.6, 4).translate(0, 1.05, 0), sack.material);
    this.bagMesh = new THREE.Group(); this.bagMesh.add(sack, line); this.bagMesh.visible = false; game.scene.add(this.bagMesh);
  }

  // ---- the map: what stands in each cell, read off the world once; then the years before you came
  build() {
    this.built = true;
    this.seed = this.game.seed | 0;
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
      for (const a of d.g) {
        const G = this.group(a[0], a[1], a[2], a[5], a[8] ?? 0.6);
        Object.assign(G, { hx: a[3], hz: a[4], fed: a[6] || 0, back: a[7] || 0, young: a[9] || 0, pups: a[10] || 0, cubs: a[11] || 0, cubAge: a[12] || 0, sow: !!a[13], denFat: a[14] ?? G.fat });
        this.groups.push(G);
      }
      if (!this.unpackFields(d.f)) this.seedFields();   // (a save from before the maps were kept)
      this.lastY = d.y ?? null;
      for (const a of d.c || []) { const c = this.addCarcass(a[0], a[1], a[2], a[6]); c.fawn = a[8] || 0; c.rot = a[3]; c.meat = a[4]; c.hide = a[5]; c.cut = a[7] || 0; this.relabel(c); }
      this.taint = d.taint || 0; this.cook = d.cook || 0; this.blood = d.blood || 0;
      if (d.bag) this.raiseBag(d.bag.x, d.bag.z, d.bag.items);
    } else {
      // a new world: the animals put down, and the years run (seeded, so a world has had the same past)
      const env = this.game.env;
      this.seedGroups(mulberry32((this.seed + 77) | 0));
      this.seedFields();
      const t0 = performance.now();
      this.spinUp(SPIN_YEARS, env.year ?? 2.5, env.yearN || 0, this.game.absTime(), { hr: env.time * 24 });
      this.spinMs = performance.now() - t0;
      this.context(); this.lastY = this.S.y;
      for (const c of this.carcasses) if (!c.inWorld) { this.game.interactables.insert(c.o); c.inWorld = true; }
    }
    this.choosePack(true);
  }
  // burn scars (and what is alight this minute), a row of the map at a time
  scars() {
    const st = this.game.fire.state, j = this.row, q = GRID / EN, D = this.game.blowdown;
    for (let i = 0; i < EN; i++) {
      let b = 0, w = 0;
      // (a blowdown: tops to browse and a tangle to hide in at once, briars and sprouts up through it after)
      if (D?.patches.length) for (let v = 0; v < q; v++) for (let u = 0; u < q; u++) w += D.left((j * q + v) * GRID + i * q + u);
      this.gap[j * EN + i] = w / (q * q);
      for (let v = 0; v < q; v++) for (let u = 0; u < q; u++) if (st[(j * q + v) * GRID + i * q + u] >= 2) b += st[(j * q + v) * GRID + i * q + u] === 3 ? 1.6 : 0.6; // (black ground is poor feed; the green flush after it is the best there is)
      this.burn[j * EN + i] = Math.min(1.6, b / (q * q));
    }
    this.row++;
  }
  mast(year = this.S.yearN) { this.seed = this.game.seed | 0; return super.mast(year); }
  context() {
    const g = this.game, env = g.env, S = this.S, hr = env.time * 24, F = W.flood || {};
    this.calendar(env.year ?? 2.5, env.yearN || 0);
    S.snow = env.snowCover || 0; if (env.snow.ver !== this.snv) { this.snv = env.snow.ver; const d = env.snow.d, a = this.snw ||= new Float32Array(EN * EN); for (let j = 0; j < EN; j++) for (let i = 0; i < EN; i++) { const k = j * 4 * EN + i * 2; a[j * EN + i] = Math.min(1.4, (d[k] + d[k + 1] + d[k + 2 * EN] + d[k + 2 * EN + 1]) / 4); } }
    S.drought = W.drought || 0;
    S.flood = Math.max(F.fast || 0, F.slow || 0);
    S.hr = hr; S.feed = hr < 9.5 || hr > 16.5 ? 1 : 0; S.night = env.dayFactor < 0.35 ? 1 : 0;
  }
  // how hard the young of a herd or a flock are hunted: by the cats, foxes and owls that really have this ground (hunters.js).
  // Where there are none it is weather, sickness and other people's dogs; what they take, they live on
  pressure(G) {
    const L = !this.spinning && this.game.hunters?.ready ? this.game.hunters.list : null; if (!L) return 1;
    let p = G.k === 'deer' ? 0.5 : 0.6, eat = null, bd = 700;
    for (const H of L) { const w = G.k === 'deer' ? (H.k === 'bobcat' ? 0.9 : H.k === 'fox' ? 0.2 : 0) : H.k === 'bobcat' ? 0.35 : 0.4; if (!w) continue; const d = hyp(H.x, H.z, G.x, G.z); if (d < 700) { p += w * (1 - d / 900); if (d < bd) { bd = d; eat = H; } } }
    if (eat) eat.fat = Math.min(1, eat.fat + G.young * (p - 0.5) * 0.00002);
    return Math.min(p, 2.2);
  }
  now() { return this.spinning ? this._t : this.game.absTime(); }
  dry(x, z) { return !waterAt(x, z); }
  // a bear that is a sow with cubs at her heels (born in the den last winter, or last year's, grown)
  cubsOf(G) { return G && G.k === 'bear' && this.game.season !== 'winter' ? G.cubs || 0 : 0; }
  at(k, x, z) { if (!this.built) this.build(); return this.score(k, ci(x, z)); }
  // how thick the small game is about a point (rabbits or squirrels per cell, over the cells round it)
  small(k, x, z, r = 1) {
    if (!this.built) this.build();
    const n = this.block(ci(x, z), r), B = this._blk, A = k === 'rabbit' ? this.rab : this.sqr; let s = 0;
    for (let i = 0; i < n; i++) s += A[B[i]];
    return s / n;
  }
  // one of them taken (by you, by a coyote you watched): one fewer on the map there
  took(k, x, z) { if (!this.built) return; const A = k === 'rabbit' ? this.rab : k === 'squirrel' ? this.sqr : null; if (A) { const c = ci(x, z); A[c] = Math.max(0, A[c] - 1); } }
  // the pack you deal with: the nearest of the map's packs to you (kept while it has bodies)
  choosePack(force) {
    if (!force && this.pack && this.pack.live) return;
    const P = this.game.player.pos, K = this.nearestN('coyote', P.x, P.z, 1e9);
    if (K) this.pack = K; else if (!this.pack) this.pack = this.groups.find((G) => G.k === 'coyote') || null;
  }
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
  // trout on their spawning beds (creek.js): how strong the wind of them is in a cell, and what a bear nobody is
  // watching takes out of the nearest (one you can see takes its own: fauna.js)
  runAt(c) { return this.spinning ? 0 : this.game.creek.map[c]; }
  fishFor(G, days) {
    if (this.spinning || G.live) return;
    const q = this.game.creek.bedNear(G.x, G.z, 110); if (q && Math.random() < 14 * days) q.n = Math.max(0, q.n - 1);
  }
  lured(G) { return !this.spinning && G.lure && this.game.time < G.lure.until && hyp(G.lure.x, G.lure.z, G.x, G.z) > 20; }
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
    let best = null, bd = r; const now = this.now();
    for (const G of this.groups) {
      if (G.k !== k || G.n <= 0 || (free && (G.live || G.cool > now))) continue;
      const d = hyp(G.x, G.z, x, z);
      if (d < bd) { bd = d; best = G; }
    }
    return best;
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
    // the year's business, every ten seconds or so: the maps grow and are eaten, the animals fatten or thin,
    // some die, and at its turnings the young are born and the yearlings leave (population.js)
    this.dAcc += el;
    if (this.dAcc >= 10) { this.tick(this.dAcc / DAY_SECONDS); this.dAcc = 0; }
    this.choosePack();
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
  onKill(G) { if (!this.spinning && G === this.pack) this.howl(true); }

  // ---- carcasses (population.js keeps the meat and the rot; here, the thing in the world you can butcher)
  addCarcass(k, x, z, by = '') {
    const c = super.addCarcass(k, x, z, by, groundAt(x, z));
    c.o = { x, y: c.y + 0.3, z, r: k === 'deer' ? 1.7 : 1.1, kind: 'carcass', c, label: '' };
    if (!this.spinning) { this.game.interactables.insert(c.o); c.inWorld = true; }
    this.relabel(c);
    return c;
  }
  // (the one to forget when there are too many: never one you can see; the furthest off, the stalest first)
  spare() {
    const P = this.game.player.pos; let b = null, bs = -1;
    for (const c of this.carcasses) { if (c.vis) continue; const s = hyp(c.x, c.z, P.x, P.z) / 200 + c.rot * 0.3 + (c.meat < 0.3 ? 3 : 0); if (s > bs) { bs = s; b = c; } }
    return b || this.carcasses[0];
  }
  drop(c) { if (c.inWorld) { this.game.interactables.remove(c.o); c.inWorld = false; } super.drop(c); }
  relabel(c) {
    if (!c.o) return;
    const st = c.meat < 1 ? 9 : c.rot < 0.5 ? 0 : c.rot < 1.2 ? 1 : c.rot < 2.5 ? 2 : 3;
    if (st === c.st) return;
    c.st = st;
    const how = ['fresh', 'a day gone', 'turning', 'foul'][st];
    c.o.label = st === 9 ? (c.k === 'deer' ? (c.hide && c.rot < 2.5 ? 'Take the hide (hatchet)' : 'Bones, picked clean') : '') : c.k === 'deer' ? `Butcher the ${c.fawn ? 'fawn' : 'deer'} with the hatchet (${how})` : `Pick up the ${c.k} (${how})`;
  }
  decay(el) {
    const g = this.game, env = g.env;
    this.rotAndEat(el / DAY_SECONDS, (c) => env.tempAt(c.y), env.dayFactor > 0.4);
    if (this.taint && !g.inv.has('meat') && !g.inv.has('cooked')) this.taint = 0;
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
    if (this.spinning) return null;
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
    if (K && K.n > 0 && S.night && !fire && hyp(K.x, K.z, P.x, P.z) < 500 && Math.random() < 2 * s * days * (0.4 + (1 - K.fat) * 1.4)) {   // (a fed pack hardly bothers; a starving one comes right in)
      const what = this.steal(3, ['meat', 'cooked', 'jerky', 'fish', 'cookedfish']);
      if (what) { K.x = P.x + 40; K.z = P.z + 40; return `You wake with a start. Grey shapes slide off between the trees, and ${what} went with them.`; }
    }
    const B = S.season !== 'winter' ? this.nearest('bear', P.x, P.z, 650, true) : null;
    if (B && Math.random() < (0.9 + (S.season === 'autumn' && S.mastLast < 0.3 ? 1.4 : 0) + (B.fat < 0.35 ? 1 : 0)) * s * days * (fire ? 0.12 : 1)) {
      const what = this.steal(6);
      if (what) { g.fauna.bearAtCamp?.(B); return `You wake to heavy breathing and the sound of your satchel being torn open. A bear has ${what}. Lie still.`; }
    }
    return null;
  }

  toJSON() {
    if (!this.built) return this.loaded || null;
    const r = Math.round;
    return {
      g: this.groups.map((G) => [G.k, r(G.x), r(G.z), r(G.hx), r(G.hz), G.n, +G.fed.toFixed(2), +G.back.toFixed(2), +G.fat.toFixed(2), G.young, G.pups, G.cubs, G.cubAge, G.sow ? 1 : 0, +G.denFat.toFixed(2)]),
      f: this.packFields(), y: this.lastY,
      c: this.carcasses.map((c) => [c.k, r(c.x), r(c.z), +c.rot.toFixed(2), +c.meat.toFixed(2), c.hide, c.by, c.cut, c.fawn ? 1 : 0]),
      bag: this.bag ? { x: this.bag.x, z: this.bag.z, items: this.bag.items } : null,
      taint: +this.taint.toFixed(2), cook: +this.cook.toFixed(2), blood: +this.blood.toFixed(2),
    };
  }
  fromJSON(d) { if (d) this.loaded = d; }
}
