import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { W, HALF, cellIndex, forestDensity, height, waterAt, openAt, fieldAt, site } from '../world/worldgen.js';
import { baseOf } from '../world/floraDefs.js';
import { G } from '../render/materials.js';
import { DAY_SECONDS } from '../render/environment.js';
import { ITEMS } from './data.js';
import { mulberry32, clamp, smoothstep } from '../util/noise.js';

// The year's work: things for the hands that the calendar, the weather and the land decide.
//   bee-lining – in bloom the bees work the old fields and balds. Cup one off a flower and let it go: it
//                circles and lines out for home, and how long it is gone tells how far. Two lines from two
//                places cross at the bee tree. Smoke quiets them; without it you pay for the honey. The
//                bears know every bee tree in the country and rob them through the summer and fall.
//   sugaring   – the sap runs in the maples when a freezing night is followed by a thawing day, leaf-off,
//                and stops in a warm spell or a hard freeze. A spile, a bark bucket, and a long boil.
//   snares     – a snare catches by the sign it is set on (brushy edges, cover, near water), better baited,
//                worse where the pack hunts; and a catch left hanging overnight is somebody else's.
//   sang       – ginseng, the one thing that grows here that the world outside pays for. A few plants to a
//                patch, a few patches to a country, in the rich north coves under hardwood. Up in late
//                spring, red berries from late summer, yellow and gone by winter. Dug with the berries red
//                it seeds itself and is back another year; dug green it is gone for good. Sarsaparilla
//                grows on the same ground and looks the same till the berries come.
//   firewood   – wood off the wet ground is wet: it lights badly, burns short and smokes (a smoky fire is
//                seen from a long way off). Standing dead wood is dry, a pile under cover stays dry, a fire
//                dries what lies by it, and fatwood from an old pine stump lights in any weather.
// Everything here stands still while nobody looks: the stores, the sap and the wood are worked out from the
// weather as it goes by (update is cheap, a tick a second).

const hyp = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const NAMES = ['north', 'north-north-east', 'north-east', 'east-north-east', 'east', 'east-south-east', 'south-east', 'south-south-east', 'south', 'south-south-west', 'south-west', 'west-south-west', 'west', 'west-north-west', 'north-west', 'north-north-west'];
const bearing = (dx, dz) => NAMES[Math.round(((Math.atan2(dx, -dz) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 8)) % 16];
const BAIT = ['acorns', 'nuts', 'berries', 'blackberries', 'persimmon', 'pawpaw', 'apple', 'honey']; // what a rabbit or a coon comes to, the cheapest first
const lam = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
const MAXTAP = 6, MAXPILE = 4, SAP_FULL = 4;

export class Work {
  constructor(game) {
    this.game = game;
    this.trees = []; this.patches = []; this.stumps = []; this.taps = []; this.piles = []; this.lines = []; this.sang = [];
    this.damp = 0;      // how wet the dead wood lying on the ground is, 0..1
    this.wet = 0;       // the share of the sticks you carry that are wet
    this.charge = 0;    // what a freezing night has put by in the maples, 0..1
    this.acc = 0; this.sticks = -1; this.dry = 0; this.built = false; this.loaded = null;
    this._ts = { kind: 'tapspot', x: 0, y: 0, z: 0, r: 1, label: '' };
  }

  // ------------------------------------------------------------------ the world's part, once it is known
  init() {
    const g = this.game, rnd = mulberry32(((g.seed | 0) * 13 + 4401) | 0);
    for (const o of this.objs || []) g.scene.remove(o);
    this.objs = []; this.trees = []; this.patches = []; this.stumps = []; this.taps = []; this.piles = []; this.lines = []; this.sang = [];
    const dry = (x, z) => { const w = waterAt(x, z); return !w || w.level < height(x, z) - 0.05; };
    const flat = (x, z) => Math.abs(height(x + 3, z) - height(x - 3, z)) + Math.abs(height(x, z + 3) - height(x, z - 3)) < 3.2;
    const start = site('start');
    // bee trees: hollow old trees deep in grown woods, a few to a country
    for (let n = 0; n < 4000 && this.trees.length < 5; n++) {
      const x = (rnd() - 0.5) * 3400, z = (rnd() - 0.5) * 3400;
      if (forestDensity(x, z) < 0.6 || !dry(x, z) || !flat(x, z) || fieldAt(x, z).f > 0.1) continue;
      if (this.trees.some((t) => hyp(t.x, t.z, x, z) < 420) || (start && hyp(start.x, start.z, x, z) < 250)) continue;
      this.trees.push({ id: this.trees.length, x, z, y: height(x, z), honey: 3 + rnd() * 3, robbed: null, dead: false, yaw: rnd() * 6.28 });
    }
    // what they work: flowering ground in the open, within a bee's range of a tree
    for (let n = 0; n < 9000 && this.patches.length < 44; n++) {
      const x = (rnd() - 0.5) * 3700, z = (rnd() - 0.5) * 3700;
      if (forestDensity(x, z) > 0.28 || !dry(x, z) || !flat(x, z)) continue;
      if (Math.max(fieldAt(x, z).f, openAt(x, z)) < 0.2 && forestDensity(x, z) > 0.12) continue;
      let bt = null, bd = 760; for (const t of this.trees) { const d = hyp(t.x, t.z, x, z); if (d < bd) { bd = d; bt = t; } }
      if (!bt || bd < 90 || this.patches.some((p) => hyp(p.x, p.z, x, z) < 70)) continue;
      this.patches.push({ id: this.patches.length, x, z, y: height(x, z), tree: bt.id, dist: bd });
    }
    // fatwood: the stumps of old pines on the dry ridges, where the heart has gone to pitch
    for (let n = 0; n < 9000 && this.stumps.length < 70; n++) {
      const x = (rnd() - 0.5) * 3700, z = (rnd() - 0.5) * 3700, k = cellIndex(x, z);
      if (W.tpi[k] < 3 || W.moist[k] > 0.5 || forestDensity(x, z) < 0.3 || !dry(x, z) || !flat(x, z)) continue;
      if (this.stumps.some((s) => hyp(s.x, s.z, x, z) < 40)) continue;
      this.stumps.push({ id: this.stumps.length, x, z, y: height(x, z), cut: false, yaw: rnd() * 6.28, sc: 0.8 + rnd() * 0.5 });
    }
    // sang: rich, damp, shaded ground under hardwood, facing away from the sun (the land rising to the
    // south of it), low on the slope; and sarsaparilla (fake) on the same sort of ground, a little less choosy
    const ever = g.env?.sunField?.ready ? g.env.sunField.data : null;
    const r3 = mulberry32(((g.seed | 0) * 31 + 977) | 0);
    for (let n = 0; n < 60000 && this.sang.length < 26; n++) {
      const x = (r3() - 0.5) * 3600, z = (r3() - 0.5) * 3600, k = cellIndex(x, z), fake = this.sang.length >= 16;
      if (W.moist[k] < (fake ? 0.5 : 0.56) || forestDensity(x, z) < 0.62 || W.tpi[k] > (fake ? 3 : 1.5) || !dry(x, z) || fieldAt(x, z).f > 0.05) continue;
      const north = (height(x, z + 8) - height(x, z - 8)) / 16; // (the sun stands at +z: ground rising that way faces north)
      if (north < (fake ? 0.02 : 0.1) || north > 0.9 || (ever && ever[k * 4 + 2] > 110)) continue;
      if (this.sang.some((s) => hyp(s.x, s.z, x, z) < (fake ? 60 : 160)) || (start && hyp(start.x, start.z, x, z) < 200)) continue;
      this.sang.push({ id: this.sang.length, x, z, y: height(x, z), n: 2 + Math.floor(r3() * 4), fake, dug: null, dead: false });
    }
    this.draw();
    this.built = true;
    if (this.loaded) { const d = this.loaded; this.loaded = null; this.fromJSON(d); }
  }

  draw() {
    const g = this.game, add = (o) => { g.scene.add(o); this.objs.push(o); return o; };
    // a bee tree: a great grey snag with its top out and a dark knothole, the bark below it stained
    const snag = () => {
      const P = [];
      const tr = new THREE.CylinderGeometry(0.42, 0.7, 7.5, 9, 3); tr.translate(0, 3.75, 0); P.push([tr, 0x6b6257]);
      const top = new THREE.ConeGeometry(0.42, 1.3, 5); top.translate(0.08, 8.0, 0); P.push([top, 0x5a5148]);
      const lim = new THREE.CylinderGeometry(0.1, 0.17, 2.4, 5); lim.rotateZ(1.1); lim.translate(1.1, 5.6, 0); P.push([lim, 0x6b6257]);
      const hole = new THREE.BoxGeometry(0.2, 0.5, 0.12); hole.translate(0, 3.1, 0.5); P.push([hole, 0x0c0a08]);
      const stain = new THREE.BoxGeometry(0.3, 1.4, 0.06); stain.translate(0, 2.2, 0.57); P.push([stain, 0x3b2a14]);
      for (const [geo, c] of P) { const col = new THREE.Color(c), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; } geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
      return mergeGeometries(P.map((p) => p[0].toNonIndexed()));
    };
    const sg = snag(), sm = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    for (const t of this.trees) {
      const m = add(new THREE.Mesh(sg, sm)); m.position.set(t.x, t.y - 0.2, t.z); m.rotation.y = t.yaw; t.mesh = m;
      t.col = { x: t.x, z: t.z, r: 0.6, kind: 0 }; g.colliders.insert(t.col);
      t.io = { x: t.x, y: t.y + 1.6, z: t.z, r: 1.7, kind: 'beetree', tree: t }; g.interactables.insert(t.io);
    }
    // flowers: a scatter of heads over each patch, there only while something is in bloom
    const head = new THREE.ConeGeometry(0.085, 0.1, 6).toNonIndexed(); head.rotateX(Math.PI); head.translate(0, 0.4, 0);
    const stem = new THREE.CylinderGeometry(0.008, 0.012, 0.36, 3).toNonIndexed(); stem.translate(0, 0.18, 0);
    for (const [geo, c] of [[head, [1, 1, 1]], [stem, [0.22, 0.4, 0.15]]]) { const n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
    const per = 40, fm = new THREE.InstancedMesh(mergeGeometries([head, stem]), new THREE.MeshLambertMaterial({ flatShading: true, vertexColors: true }), Math.max(1, this.patches.length * per));
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color(), r2 = mulberry32(77);
    this.patches.forEach((P, i) => {
      for (let k = 0; k < per; k++) {
        const a = r2() * 6.28, d = Math.sqrt(r2()) * 3.6, x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d, sc = 0.7 + r2() * 0.9;
        p.set(x, height(x, z) - 0.03, z); q.setFromEuler(new THREE.Euler((r2() - 0.5) * 0.5, r2() * 6.28, (r2() - 0.5) * 0.5)); s.setScalar(sc);
        fm.setMatrixAt(i * per + k, M.compose(p, q, s));
        fm.setColorAt(i * per + k, c.setHex(k % 3 === 0 ? 0xe9d24a : k % 3 === 1 ? 0xf2efe4 : 0xb48ad0));
      }
      P.io = { x: P.x, y: P.y + 0.4, z: P.z, r: 2.6, kind: 'beepatch', patch: P };
    });
    this.patchOn = false;
    fm.count = this.patches.length * per; fm.frustumCulled = false; this.flowers = add(fm);
    // stumps
    const st = new THREE.CylinderGeometry(0.26, 0.4, 0.6, 7); st.translate(0, 0.28, 0);
    const jag = new THREE.ConeGeometry(0.13, 0.7, 4); jag.translate(0.08, 0.85, 0.03);
    const stm = add(new THREE.InstancedMesh(mergeGeometries([st.toNonIndexed(), jag.toNonIndexed()]), lam(0x8a7460), Math.max(1, this.stumps.length)));
    this.stumps.forEach((S, i) => {
      stm.setMatrixAt(i, M.compose(p.set(S.x, S.y - 0.05, S.z), q.setFromEuler(new THREE.Euler(0, S.yaw, 0)), s.setScalar(S.sc)));
      S.io = { x: S.x, y: S.y + 0.4, z: S.z, r: 1.3, kind: 'fatstump', stump: S }; g.interactables.insert(S.io);
    });
    stm.count = this.stumps.length; stm.frustumCulled = false; this.stumpMesh = stm;
    // sang (and sarsaparilla): a stem, three prongs of five leaflets held flat, and on the real thing a
    // knot of red berries where the prongs meet
    {
      const P = [], gcol = [0.2, 0.36, 0.13];
      const stemG = new THREE.CylinderGeometry(0.008, 0.011, 0.26, 4).toNonIndexed(); stemG.translate(0, 0.13, 0); P.push(stemG);
      for (let pr = 0; pr < 3; pr++) for (let l = 0; l < 5; l++) {
        const lf = new THREE.ConeGeometry(0.042, l === 2 ? 0.14 : l === 1 || l === 3 ? 0.12 : 0.065, 4).toNonIndexed();
        lf.scale(0.1, 1, 1); lf.rotateZ(-Math.PI / 2); lf.translate(0.11 + (l === 2 ? 0.03 : 0), 0, 0); lf.rotateY((l - 2) * 0.62); lf.translate(0.05, 0, 0); lf.rotateZ(0.12); lf.rotateY(pr * 2.094 + 0.3); lf.translate(0, 0.26, 0); P.push(lf);
      }
      for (const geo of P) { const n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(gcol, i * 3); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
      const tot = Math.max(1, this.sang.reduce((a, S) => a + S.n, 0));
      this.sangMat = new THREE.MeshLambertMaterial({ flatShading: true, vertexColors: true, side: THREE.DoubleSide });
      const pm = this.sangMesh = add(new THREE.InstancedMesh(mergeGeometries(P), this.sangMat, tot));
      const bm = this.sangBerry = add(new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.028, 0), new THREE.MeshLambertMaterial({ color: 0xc8201c, flatShading: true }), tot));
      const r4 = mulberry32(4411); let i = 0;
      for (const S of this.sang) {
        S.i0 = i; S.at = [];
        for (let k = 0; k < S.n; k++, i++) { const a = r4() * 6.28, d = 0.25 + r4() * 0.9, x = S.x + Math.cos(a) * d, z = S.z + Math.sin(a) * d; S.at.push([x, height(x, z) - 0.01, z, r4() * 6.28, (S.fake ? 1.15 : 1.0) + r4() * 0.45]); }
        S.io = { x: S.x, y: S.y + 0.3, z: S.z, r: 1.7, kind: 'sang', sang: S }; S.ioOn = false;
      }
      pm.frustumCulled = bm.frustumCulled = false; pm.count = bm.count = i; this.sangShown = null;
    }
    // the bee you let go, the buckets, the woodpiles
    this.bee = add(new THREE.Mesh(new THREE.SphereGeometry(0.035, 5, 4), new THREE.MeshBasicMaterial({ color: 0x1a1408 }))); this.bee.visible = false;
    const bk = new THREE.CylinderGeometry(0.13, 0.11, 0.24, 8, 1, true), bkm = new THREE.MeshLambertMaterial({ color: 0xd8cdb4, side: THREE.DoubleSide, flatShading: true });
    this.tapPool = []; for (let i = 0; i < MAXTAP; i++) { const m = add(new THREE.Mesh(bk, bkm)); m.visible = false; this.tapPool.push(m); }
    const logs = []; for (let r = 0; r < 3; r++) for (let k = 0; k < 4 - r; k++) { const l = new THREE.CylinderGeometry(0.06, 0.07, 0.9, 5); l.rotateZ(Math.PI / 2); l.translate(0, 0.07 + r * 0.12, (k - (3 - r) / 2) * 0.14); logs.push(l.toNonIndexed()); }
    const pg = mergeGeometries(logs), pm = lam(0x6a5540);
    this.pilePool = []; for (let i = 0; i < MAXPILE; i++) { const m = add(new THREE.Mesh(pg, pm)); m.visible = false; this.pilePool.push(m); }
  }

  // ------------------------------------------------------------------ time
  update(dt) {
    if (!this.built) return;
    const g = this.game;
    if (this.fly) this.flyBee(dt);
    for (const f of g.fires) if (f.smoky && f.smoke) f.smoke.rate = Math.min(1, f.burn / 40) * (1 + f.smoky * 2.5); // (wet wood: more smoke than fire)
    this.acc += dt;
    if (this.acc < 1) return;
    const el = this.acc, env = g.env, Wd = env.weather, days = el / DAY_SECONDS; this.acc = 0;
    // --- the wood on the ground: an hour's rain soaks it; it dries over a day or so of sun and wind
    const raining = Wd.rain > 0.08 && !env.precipSnow, melt = env.snowAt(g.player.pos.x, g.player.pos.z) > 0.2 && env.valleyTemp > 1 ? 0.5 : 0;
    if (raining) this.damp = Math.min(1, this.damp + el / (DAY_SECONDS / 24) * Wd.rain * 1.2);
    else this.damp = Math.max(melt, this.damp - days * (0.45 + env.dayFactor * (1 - Wd.cloud) * 0.9 + Wd.wind * 0.6 + (env.dryness ?? 0.5) * 0.4));
    this.carry(el);
    for (const p of this.piles) {
      const cover = this.covered(p.x, p.z, p.y);
      if (cover) p.wet = Math.max(0, p.wet - days * 0.8); else p.wet += (this.damp - p.wet) * Math.min(1, days * (raining ? 14 : 2));
    }
    // --- fires: wet wood smokes till it is burnt off
    for (const f of g.fires) if (f.smoky) f.smoky = f.burn > 0 ? Math.max(0, f.smoky - el / 150) : 0;
    this.bees(days);
    this.sap(el);
    this.snares(el);
    this.sangTick();
    const bloom = this.bloom();
    if (this.flowers) this.flowers.visible = bloom > 0.2 && !env.underground;
    if ((bloom > 0.2) !== this.patchOn) { this.patchOn = bloom > 0.2; for (const P of this.patches) this.patchOn ? g.interactables.insert(P.io) : g.interactables.remove(P.io); } // (dry heads: nothing to stop at)
  }

  // what you carry: wood gathered since the last look takes the ground's wet, unless it came off a standing
  // tree (the hatchet in your hand, or dead limbs broken off) or out of a building; by a fire it dries
  carry(el) {
    const g = this.game, n = g.inv.count('sticks');
    if (this.sticks < 0) this.sticks = n;
    if (n > this.sticks) {
      const add = n - this.sticks, dryAdd = Math.min(add, this.dry), green = Math.min(add - dryAdd, this.green || 0), wetIn = green * 0.5 + (add - dryAdd - green) * (g.hotbar?.held === 'hatchet' ? 0 : this.damp);
      const was = this.wet;
      this.wet = clamp((this.wet * this.sticks + wetIn) / n, 0, 1);
      if (this.wet > 0.45 && was <= 0.45 && !g.sleeping) g.toast('The wood off the ground is wet through. It will smoke and sulk. Dead limbs still on the tree are dry.');
    }
    this.dry = 0; this.green = 0; this.sticks = n;
    if (n && g.nearFire(4)) this.wet = Math.max(0, this.wet - el / 240);
    else if (n && (g.env.indoor || g.shelterAt(g.player.pos.x, g.player.pos.z))) this.wet = Math.max(0, this.wet - el / 2400);
    ITEMS.sticks.name = this.wet > 0.55 ? 'Sticks (wet)' : this.wet > 0.25 ? 'Sticks (damp)' : 'Sticks';
    if (this.wet > 0.4) g.learn('wetwood');
  }
  covered(x, z, y) { const g = this.game; return !!(g.shelterAt(x, z) || (g.roofedAt ? g.roofedAt(x, z, y) : g.inside?.(g.indoors, x, z, y)) || (g.caves?.length && g.caveAt?.(x, z, height(x, z))?.u > 1)); }
  get bare() { return G.uBare.value; } // (how far the woods are out of leaf, for the tools)
  greenWood(n) { this.green = (this.green || 0) + n; } // (the next n are green, cut from a living tree: wet through with sap)
  dryWood(n) { this.dry += n; } // (the next n sticks to come into the satchel are dry ones)

  // ------------------------------------------------------------------ fire and wood
  // lighting a fire: what the wet wood adds to the chance the match is wasted (fatwood answers all of it)
  wetLight(weather = 0) {
    const g = this.game, w = this.wet > 0.25 ? this.wet * 0.8 : 0;
    this.fat = false;
    if (w + weather > 0.12 && g.inv.has('fatwood')) { this.fat = true; return -(weather * 0.8); } // (pitch burns in the rain)
    return w;
  }
  lit(f) { // a fire has just been made
    const g = this.game;
    if (this.fat) { g.inv.remove('fatwood'); this.fat = false; g.later(2, () => g.toast('The fatwood catches at a touch and burns like a candle, wet or no.')); return; }
    if (f && this.wet > 0.3) { f.smoky = this.wet; f.burn *= 1 - this.wet * 0.4; g.later(2, () => g.toast('Wet wood: more smoke than fire, and it will not last.')); g.learn('wetwood'); }
  }
  fed(f, gain = 160) { // two sticks have gone on the fire
    const g = this.game;
    if (this.wet > 0.3) { f.burn -= gain * this.wet * 0.45; f.smoky = Math.min(1, (f.smoky || 0) + this.wet * 0.6); g.toast('The wet wood hisses and smokes before it takes.'); g.learn('wetwood'); }
  }
  // a pile: six sticks stacked off the ground. Under a lean-to, a roof or a rock house it stays dry, and
  // dries; in the open it takes the weather like any other wood
  stack() {
    const g = this.game, P = g.player, at = g.setDown(1.3, 0.4), { x, z } = at;
    const near = this.piles.find((p) => hyp(p.x, p.z, P.pos.x, P.pos.z) < 3 && Math.abs(p.y - at.y) < 2);
    if (near) { near.wet = (near.wet * near.n + this.wet * 6) / (near.n + 6); near.n += 6; g.toast(`Six more on the pile (${near.n}).`); return; }
    if (this.piles.length >= MAXPILE) { g.inv.add('sticks', 6); g.toast('You have woodpiles enough to keep track of.'); return; }
    this.placePile(x, z, 6, this.wet, at.floor ? at.y : undefined);
    g.toast(this.covered(x, z, at.y) ? 'Stacked under cover. It will keep dry here, and dry out.' : 'Stacked, but in the open: it will take whatever weather comes. Under a lean-to it would keep.');
    g.learn('wetwood');
  }
  // (up: the height of the floor it is on, if it is on one)
  placePile(x, z, n, wet, up) {
    const g = this.game, y = up ?? height(x, z), m = this.pilePool.find((q) => !q.visible); if (!m) return;
    m.position.set(x, y, z); m.rotation.y = (x * 7.3 + z) % 6.28; m.visible = true;
    const p = { x, z, y, n, wet, mesh: m }; p.io = { x, y: y + 0.25, z, r: 1.2, kind: 'woodpile', pile: p };
    g.interactables.insert(p.io); this.piles.push(p);
    if (up != null) { p.up = up; g.perch(p, () => !this.piles.includes(p), (y2) => { m.position.y = p.up = y2; p.io.y = y2 + 0.25; }); }
  }
  takePile(p) {
    const g = this.game, n = Math.min(3, p.n), have = g.inv.count('sticks');
    this.wet = clamp((this.wet * have + p.wet * n) / (have + n || 1), 0, 1); this.sticks = have + n;
    g.inv.add('sticks', n); p.n -= n; g.audio.pickup();
    g.toast(`+${n} Sticks, ${p.wet > 0.55 ? 'wet' : p.wet > 0.25 ? 'damp' : 'dry as a bone'}.`);
    if (p.n <= 0) { g.interactables.remove(p.io); p.mesh.visible = false; this.piles.splice(this.piles.indexOf(p), 1); }
  }

  // ------------------------------------------------------------------ bees
  // is anything in flower, and are the bees flying (0..1)
  bloom() { return Math.max(G.uBloom.value.x, G.uBloom.value.y, G.uAutumn.value > 0.05 && G.uAutumn.value < 0.7 && G.uBare.value < 0.1 ? 0.5 : 0); } // (goldenrod and aster hold on into the turn)
  flying() {
    const env = this.game.env, t = env.tempAt(this.game.player.pos.y);
    return this.bloom() * smoothstep(9, 15, t) * (env.isNight ? 0 : smoothstep(0.1, 0.5, env.dayFactor)) * (1 - clamp(env.weather.rain * 6, 0, 1)) * (1 - clamp((env.weather.wind - 0.5) * 3, 0, 1));
  }
  // through the season: the store builds in bloom, is eaten down in winter, and the bears come for it
  bees(days) {
    const g = this.game, S = g.season, bl = this.bloom();
    for (const t of this.trees) {
      if (t.dead) continue;
      t.honey = clamp(t.honey + days * (bl * 1.3 - (S === 'winter' ? 0.12 : 0.02)), 0, 8);
      if (t.robbed === 'you') continue;
      if (S !== 'winter' && t.honey > 1.5 && hyp(t.x, t.z, g.player.pos.x, g.player.pos.z) > 60) {
        const B = g.eco?.nearest?.('bear', t.x, t.z, 600, true);
        if (B && Math.random() < 0.3 * days * (S === 'autumn' ? 1.6 : 1)) { t.honey *= 0.15; t.robbed = 'bear'; B.fed = Math.min(1, (B.fed || 0) + 0.4); }
      }
    }
  }
  catchBee(p) {
    const g = this.game, f = this.flying();
    if (f < 0.25) {
      const env = g.env;
      g.toast(this.bloom() < 0.2 ? 'Dry heads and seed. Nothing is in flower for a bee to work.' : env.isNight ? 'The flowers are shut and the bees are home.' : env.weather.rain > 0.05 ? 'No bee flies in the rain.' : env.tempAt(p.y) < 11 ? 'Too cold: the bees are keeping to the tree.' : 'The wind is keeping them down.');
      return;
    }
    const t = this.trees[p.tree];
    if (t.dead) { g.toast('Flies and a few bumblebees. No honeybees are working this ground now.'); return; }
    const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz), back = Math.round((d / 6.5 * 2 + 90) / 30) * 30; // (seconds out and back, with the unloading)
    const far = d < 180 ? 'It is back inside two minutes. The tree is close.' : d < 420 ? `About ${Math.round(back / 60)} minutes gone. A fair walk.` : `Gone ${Math.round(back / 60)} minutes and more. A long way off.`;
    this.fly = { x: p.x, y: p.y + 0.6, z: p.z, dx: dx / d, dz: dz / d, t: 0 };
    this.lines.push([Math.round(p.x), Math.round(p.z), +(dx / d).toFixed(3), +(dz / d).toFixed(3)]); if (this.lines.length > 8) this.lines.shift();
    g.audio.pickup(); g.audio.bee?.();
    g.toast(`You cup a bee off the flowers and let it go. It circles twice to get its height and lines out ${bearing(dx, dz)}. ${far}`);
    g.learn('beeline');
  }
  flyBee(dt) {
    const F = this.fly; F.t += dt;
    const c = Math.min(1, F.t / 2.2), a = F.t * 5.5, out = Math.max(0, F.t - 2.2) * 7;
    this.bee.visible = true;
    this.bee.position.set(F.x + Math.cos(a) * 0.7 * (1 - c * 0.3) + F.dx * out, F.y + c * 2.6 + out * 0.12, F.z + Math.sin(a) * 0.7 * (1 - c * 0.3) + F.dz * out);
    if (F.t > 7) { this.fly = null; this.bee.visible = false; }
  }
  smoked() { const g = this.game; return g.player.torchLit || g.nearFire(5); }
  rob(t) {
    const g = this.game, P = g.player, st = P.stats;
    if (t.dead) { g.toast('A dead bee tree: old black comb, wax moths, nothing else.'); return; }
    if (t.robbed === 'bear' && t.honey < 1) { g.toast('The knothole is torn wide and the comb is gone. Claw marks as high as you can reach. The bears keep their own accounts.'); return; }
    if (!g.inv.has('hatchet')) { g.toast('Bees going in and out of a knothole above your head. You would need a hatchet to open it.'); g.learn('beeline'); return; }
    if (t.honey < 1) { g.toast('You have had what this tree can spare. Leave them the rest or there will be no tree.'); return; }
    const winter = g.season === 'winter', calm = this.smoked(), night = g.env.isNight;
    const n = Math.max(1, Math.round(t.honey * (calm ? 0.75 : 0.45)));
    t.honey -= n; if (t.robbed !== 'bear') t.robbed = 'you';
    g.inv.add('honey', n); g.audio.chop?.(); g.eco?.cooked?.(0.7);
    let msg;
    if (winter) { t.dead = true; msg = `You chop into the cluster and take the comb. +${n} Honey. Opened to the cold, they will not see spring.`; }
    else if (calm) msg = `The smoke sends them down into the comb to gorge. You open the hollow and cut out what they can spare. +${n} Honey.`;
    else {
      const hurt = (night ? 8 : 16) + Math.random() * 10 - (g.worn?.has('gloves') ? 3 : 0) - (g.worn?.has('coat') ? 3 : 0);
      st.health = Math.max(1, st.health - hurt); st.energy = Math.max(0, st.energy - 10); P.hurtT = 1;
      msg = `They come out of the tree like smoke themselves. You get a fistful of comb and a face full of stings. +${n} Honey. (Smoke would have quieted them.)`;
    }
    g.toast(msg); g.learn('beesmoke');
  }

  // ------------------------------------------------------------------ sang
  // the plant's year: up (0..1) from late spring till the top dies back; berries red from late summer
  sangUp(y = this.game.env.year) { return y >= 0.6 && y < 3.0; }
  sangRed(y = this.game.env.year) { return y >= 1.5 && y < 2.65; }
  sangThere(S) { return !S.dead && (S.dug == null || (this.game.env.yearN || 0) > S.dug); } // (the root is in the ground)
  sangTick(force) {
    const g = this.game, env = g.env, up = this.sangUp(), red = this.sangRed(), key = (up ? 1 : 0) + (red ? 2 : 0) + (env.yearN || 0) * 4;
    if (!this.sangMesh) return;
    this.sangMesh.visible = up && !env.underground; this.sangBerry.visible = up && red && !env.underground;
    const yel = smoothstep(2.4, 2.75, env.year); this.sangMat.color.setRGB(1 + yel * 2.4, 1 + yel * 0.9, 1 - yel * 0.5); // (it goes clear yellow before anything else in the woods)
    if (key === this.sangShown && !force) return;
    this.sangShown = key;
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    for (const S of this.sang) {
      const there = this.sangThere(S), on = there && up;
      S.at.forEach((a, k) => {
        this.sangMesh.setMatrixAt(S.i0 + k, M.compose(p.set(a[0], a[1], a[2]), q.setFromEuler(e.set(0, a[3], 0)), s.setScalar(there ? a[4] : 0)));
        this.sangBerry.setMatrixAt(S.i0 + k, M.compose(p.set(a[0], a[1] + 0.285 * a[4], a[2]), q, s.setScalar(there && !S.fake ? a[4] : 0)));
      });
      if (on !== S.ioOn) { S.ioOn = on; on ? g.interactables.insert(S.io) : g.interactables.remove(S.io); }
    }
    this.sangMesh.instanceMatrix.needsUpdate = this.sangBerry.instanceMatrix.needsUpdate = true;
  }
  dig(S) {
    const g = this.game, red = this.sangRed();
    if (!g.inv.has('sticks') && !g.inv.has('hatchet')) { g.toast('The root goes down a hand and more in black dirt. You want a stick to dig it with, at the least.'); return; }
    g.audio.pickup?.(); g.learn('sang');
    if (S.fake) { S.dead = true; this.sangTick(true); g.toast('The root runs off sideways under the leaves, long and stringy, each stem come up from the ground by itself. Sarsaparilla. Not worth the digging.'); return; }
    g.inv.add('ginseng', S.n); g.player.stats.energy = Math.max(0, g.player.stats.energy - 4);
    if (red) { S.dug = g.env.yearN || 0; g.toast(`+${S.n} Ginseng Root, forked like little men. You press the red berries back into the hole and rake the leaves over. It will be here another year.`); }
    else { S.dead = true; g.toast(`+${S.n} Ginseng Root. But it had not made its berries: there is nothing to put back, and this patch is done for good.`); }
    this.sangTick(true);
  }
  // the digger works the patches round his camp through the season (folk.js, at the turn of his day): he
  // takes it with the berries red and plants them back, so it is gone this year and there the next
  diggerTakes(x, z, r = 700) {
    if (!this.sangRed()) return null;
    let b = null, bd = r; for (const S of this.sang) { if (S.fake || !this.sangThere(S)) continue; const d = hyp(S.x, S.z, x, z); if (d < bd && hyp(S.x, S.z, this.game.player.pos.x, this.game.player.pos.z) > 80) { bd = d; b = S; } }
    if (b) { b.dug = this.game.env.yearN || 0; b.his = true; this.sangTick(true); }
    return b;
  }

  // ------------------------------------------------------------------ sugaring
  // the run: a night below freezing loads the tree, a thaw after it lets the sap down; leaf-off only
  running(y) {
    const t = this.game.env.tempAt(y), dormant = G.uBare.value;
    if (dormant < 0.6 || t < 1 || this.charge <= 0.02) return 0;
    return dormant * smoothstep(1, 4, t) * (1 - smoothstep(9, 14, t)) * Math.min(1, this.charge * 2) * (this.game.env.year > 2 && this.game.env.year < 3.45 ? 0.3 : 1); // (a fall run is a thin one)
  }
  sap(el) {
    const g = this.game, env = g.env, days = el / DAY_SECONDS, tv = env.valleyTemp;
    if (tv < -1) this.charge = Math.min(1, this.charge + days / 0.2);
    else if (tv > 1.5) this.charge = Math.max(0, this.charge - days / (tv > 10 ? 0.25 : 0.7));
    for (const T of this.taps) {
      const r = this.running(T.y);
      if (r > 0) T.sap = Math.min(SAP_FULL, T.sap + r * days * 9);
    }
  }
  // a maple in front of you, if you stand ready to tap it (hatchet in hand, a spile and a bucket) → for E
  tapSpot() {
    const g = this.game, P = g.player;
    if (!this.built || g.hotbar?.held !== 'hatchet' || !g.inv.has('spile') || !g.inv.has('sapbucket') || this.taps.length >= MAXTAP) return null;
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), o = this._ts;
    let bd = 2.4, got = false;
    g.colliders.query(P.pos.x, P.pos.z, 2.4, (c) => {
      if (c.kind !== 2 || !c.t || baseOf(c.t) !== 'maple' || !c.mat) return;
      const sc = Math.hypot(c.mat[c.mo], c.mat[c.mo + 2]); if (sc < 0.8) return; // (a pole is not worth a spile)
      const dx = c.x - P.pos.x, dz = c.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d < bd && (dx * fx + dz * fz) / (d || 1) > 0.5 && !this.taps.some((T) => hyp(T.x, T.z, c.x, c.z) < 0.5)) { bd = d; o.x = c.x; o.z = c.z; o.off = 0.3 * sc + 0.1; got = true; }
    });
    if (!got) return null;
    o.y = height(o.x, o.z) + 1.1; o.label = 'Tap this sugar maple';
    return o;
  }
  tap(o) {
    const g = this.game, P = g.player;
    g.inv.remove('spile'); g.inv.remove('sapbucket');
    const d = Math.hypot(P.pos.x - o.x, P.pos.z - o.z) || 1;
    this.placeTap(o.x, o.z, (P.pos.x - o.x) / d, (P.pos.z - o.z) / d, 0, o.off);
    g.audio.chop?.();
    g.toast(G.uBare.value < 0.6 ? 'Tapped. But a maple in leaf gives nothing: the sap runs when the woods are bare.' : this.running(o.y - 1.1) > 0 ? 'A notch, the spile driven in under it, and the sap comes at once, a drop a second.' : 'Tapped. It will run when a freezing night is followed by a thaw.');
    g.learn('sugar');
  }
  placeTap(x, z, nx, nz, sap, off = 0.4) {
    const g = this.game, y = height(x, z), m = this.tapPool.find((q) => !q.visible); if (!m) return;
    m.position.set(x + nx * off, y + 0.75, z + nz * off); m.visible = true;
    const T = { x, z, y, nx, nz, sap, off, mesh: m }; T.io = { x: m.position.x, y: y + 0.8, z: m.position.z, r: 1.1, kind: 'saptap', tap: T };
    g.interactables.insert(T.io); this.taps.push(T);
  }
  collect(T) {
    const g = this.game, n = Math.floor(T.sap);
    if (n < 1) {
      if (g.player.crouch) { g.interactables.remove(T.io); T.mesh.visible = false; this.taps.splice(this.taps.indexOf(T), 1); g.inv.add('spile'); g.inv.add('sapbucket'); g.toast('You pull the spile and take the bucket down.'); return; }
      const t = g.env.tempAt(T.y);
      g.toast(G.uBare.value < 0.6 ? 'Dry. The tree is in leaf and keeping its sap.' : t < 1 ? 'An icicle on the spile. Nothing runs while it is frozen.' : this.charge <= 0.02 ? 'A slow drip, then nothing. It wants a freezing night behind the thaw.' : t > 12 ? 'Too warm: the run has stopped and what is in the bucket is going cloudy.' : 'Dripping. Not a canful yet.');
      return;
    }
    T.sap -= n; g.inv.add('sap', n); g.audio.drink?.();
    g.toast(`+${n} Maple Sap. Forty of these boil down to one of syrup; four will make you a cup.`);
  }

  // ------------------------------------------------------------------ snares
  // the sign a set stands on: brushy edges and cover, water near, not the open floor of big timber
  sign(x, z) {
    const d = forestDensity(x, z), k = cellIndex(x, z);
    const edge = d > 0.2 && d < 0.65 ? 1 : d <= 0.2 ? 0.45 + Math.max(fieldAt(x, z).f, openAt(x, z)) * 0.5 : 0.3;
    return clamp(edge * (0.7 + W.moist[k] * 0.5) + (W.tpi[k] < -2 ? 0.15 : 0), 0.1, 1.4);
  }
  snares(el) {
    const g = this.game, now = g.absTime(), days = el / DAY_SECONDS, K = g.eco?.pack;
    for (const s of g.snares) {
      if (s.sign == null) {
        s.sign = s.y != null ? 0 : this.sign(s.x, s.z); // (no rabbit runs over a floor)
        if (!g.sleeping) g.later(3, () => g.toast(s.sign > 0.85 ? 'Good sign here: a run through the brush, droppings, a nipped twig.' : s.sign > 0.5 ? 'Some sign. It may do.' : 'No sign here to speak of. A snare catches where the rabbits already go: brushy edges, near water.'));
        g.learn('snaresign');
      }
      // baited at every set and reset, out of the satchel, with the least of what would do (and told)
      if (s.baitAt !== s.setAt && !s.caught && !s.robbed && !g.sleeping && hyp(s.x, s.z, g.player.pos.x, g.player.pos.z) < 6) {
        s.baitAt = s.setAt;
        if (!s.bait) { const b = BAIT.find((k) => g.inv.has(k)); if (b) { g.inv.remove(b); s.bait = 1; g.toast(`Baited with ${ITEMS[b].name.toLowerCase()}.`); } }
      }
      // how many rabbits use the ground about it (ecology.js: a rabbit year, or ground a pack has hunted thin), and
      // how hard the pack is hunting it
      const thick = clamp((g.eco?.small?.('rabbit', s.x, s.z) ?? 0.8) / 0.8, 0.08, 2.2), pack = K && K.n > 0 && hyp(K.x, K.z, s.x, s.z) < 450 ? 1 + 2 * (1 - (K.fat ?? 0.5)) : 0;
      if (!s.caught && !s.robbed && now - s.setAt > 0.08 && Math.random() < 5.5 * days * s.sign * (s.bait ? 1.8 : 1) * thick * (g.env.isNight ? 1.4 : 0.8)) { s.caught = true; s.at = now; s.bait = 0; s.mesh.material.color.setHex(0xb08a60); g.eco?.took?.('rabbit', s.x, s.z); }
      // a catch hanging in the dark is found by something else; nearer you it keeps a little longer
      else if (s.caught && now - (s.at ?? now) > 0.2 && (hyp(s.x, s.z, g.player.pos.x, g.player.pos.z) > 25 || g.sleeping)
        && Math.random() < days * (g.env.isNight ? 2.2 : 0.5) * (1 + pack)) { s.caught = false; s.robbed = true; s.mesh.material.color.setHex(0x5a4a3a); }
    }
  }

  // ------------------------------------------------------------------ hands: labels, E, crafting, eating
  label(o) {
    switch (o.kind) {
      case 'beepatch': return this.flying() > 0.25 ? 'Catch a bee and let it go' : this.bloom() > 0.2 ? 'Flowers (no bees working)' : '';
      case 'beetree': { const t = o.tree; return t.dead ? 'A dead bee tree' : t.robbed === 'bear' && t.honey < 1 ? 'A bee tree, torn open' : this.smoked() ? 'Take honey (the smoke has them quiet)' : 'Take honey from the bee tree'; }
      case 'fatstump': return o.stump.cut ? '' : 'Split fatwood out of the pine stump';
      case 'saptap': return o.tap.sap >= 1 ? `Empty the sap bucket (${Math.floor(o.tap.sap)})` : this.game.player.crouch ? 'Pull the tap' : 'Sap bucket';
      case 'woodpile': return `Take wood from the pile (${o.pile.n})`;
      case 'sang': return this.sangRed() && !o.sang.fake ? 'Dig the sang (the berries are red)' : this.game.notes?.has('sang') ? 'Dig the root (sang? no berries to tell by)' : 'Dig the root of a low five-leaved plant';
      case 'tapspot': return o.label;
      case 'snare': return o.snare.robbed ? 'The snare is sprung and empty' : null;
    }
    return null;
  }
  // E. → true if it was ours
  interact(o) {
    const g = this.game;
    switch (o.kind) {
      case 'beepatch': this.catchBee(o.patch); return true;
      case 'beetree': this.rob(o.tree); return true;
      case 'fatstump': {
        const S = o.stump; if (S.cut) return true;
        if (!g.inv.has('hatchet')) { g.toast('The heart of the stump is hard and heavy with pitch. A hatchet would split it out.'); return true; }
        S.cut = true; g.interactables.remove(S.io); g.inv.add('fatwood', 2); g.audio.chop?.(); g.toast('+2 Fatwood. It smells of turpentine and will light in a downpour.'); g.learn('fatwood');
        return true;
      }
      case 'saptap': this.collect(o.tap); return true;
      case 'woodpile': this.takePile(o.pile); return true;
      case 'sang': this.dig(o.sang); return true;
      case 'tapspot': this.tap(o); return true;
      case 'snare': {
        const s = o.snare; if (!s.robbed) return false;
        s.robbed = false; s.setAt = g.absTime(); s.mesh.material.color.setHex(0x8a7a60);
        g.toast('Sprung, and empty: a tuft of fur and a drag mark going off into the laurel. Something ate your rabbit for you. You reset it.'); g.learn('snaresign');
        return true;
      }
      case 'deadwood': case 'loot': case 'rack': this.dryWood(9); return false; // (standing dead, out of a building, or a rack that has stood by a fire: dry)
    }
    return false;
  }
  crafted(id) {
    const g = this.game, st = g.player.stats;
    switch (id) {
      case 'spile': g.inv.add('spile'); g.toast('A spile: a finger of elder with the pith pushed out.'); return true;
      case 'sapbucket': g.inv.add('sapbucket'); g.toast('A bark bucket, folded and pinned. It will hold sap, if not for ever.'); return true;
      case 'bucketful': g.inv.add('bucketful'); g.toast('You dip the bucket full. It will not keep: throw it on something.'); return true;
      case 'kerchief': g.inv.add('kerchief'); g.toast('A rag to tie over your face. Wet it at a creek before you go near smoke.'); return true;
      case 'syrup': g.inv.add('syrup'); g.eco?.cooked?.(0.5); st.warmth = Math.min(100, st.warmth + 5); g.toast('It boils and boils, goes amber and at last sheets off the stick. One cup, for all that wood.'); g.learn('sugar'); return true;
      case 'woodpile': this.stack(); return true;
      case 'fattorch': st.fuel = Math.min(100, st.fuel + 35); g.toast('Splinters of fatwood bound to the torch. It will burn in the wet.'); return true;
    }
    return false;
  }
  use(k) {
    const g = this.game, st = g.player.stats;
    const eat = (h, e, msg) => { st.hunger = Math.min(100, st.hunger + h); st.energy = Math.min(100, st.energy + e); g.audio.eat(); g.inv.remove(k); g.toast(msg); return true; };
    switch (k) {
      case 'honey': return eat(24, 14, 'Comb honey, dark and wild, wax and all.');
      case 'syrup': return eat(28, 18, 'Maple syrup off the stick. It goes straight to your legs.');
      case 'ginseng': st.energy = Math.min(100, st.energy + 14); g.audio.eat(); g.inv.remove(k); g.toast('Bitter, then sweet, then bitter again. It puts something back in your legs. It would have bought more than that.'); return true;
      case 'sap': st.thirst = Math.min(100, st.thirst + 22); st.energy = Math.min(100, st.energy + 3); g.audio.drink(); g.inv.remove(k); g.toast('Cold and faintly sweet. As clean as water gets: the tree has filtered it.'); return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ keeping
  toJSON() {
    if (!this.built) return this.loaded || null;
    const f = (v) => +v.toFixed(2);
    return {
      trees: this.trees.map((t) => [f(t.honey), t.robbed, t.dead ? 1 : 0]), stumps: this.stumps.filter((s) => s.cut).map((s) => s.id), lines: this.lines,
      taps: this.taps.map((T) => [f(T.x), f(T.z), f(T.nx), f(T.nz), f(T.sap), f(T.off)]), piles: this.piles.map((p) => [f(p.x), f(p.z), p.n, f(p.wet), ...(p.up != null ? [f(p.up)] : [])]),
      damp: f(this.damp), wet: f(this.wet), charge: f(this.charge), sang: this.sang.filter((S) => S.dead || S.dug != null).map((S) => [S.id, S.dead ? -1 : S.dug]),
    };
  }
  fromJSON(d) {
    if (!d) return;
    if (!this.built) { this.loaded = d; return; }
    const g = this.game;
    (d.trees || []).forEach((a, i) => { const t = this.trees[i]; if (t) { t.honey = a[0]; t.robbed = a[1] || null; t.dead = !!a[2]; } });
    for (const S of this.stumps) if (S.cut) { S.cut = false; g.interactables.insert(S.io); }
    for (const id of d.stumps || []) if (this.stumps[id]) { this.stumps[id].cut = true; g.interactables.remove(this.stumps[id].io); }
    this.lines = d.lines || [];
    for (const T of [...this.taps]) { this.game.interactables.remove(T.io); T.mesh.visible = false; } this.taps = [];
    for (const p of [...this.piles]) { this.game.interactables.remove(p.io); p.mesh.visible = false; } this.piles = [];
    for (const a of d.taps || []) this.placeTap(a[0], a[1], a[2], a[3], a[4], a[5]);
    for (const a of d.piles || []) this.placePile(a[0], a[1], a[2], a[3], a[4]);
    for (const S of this.sang) { S.dead = false; S.dug = null; }
    for (const [id, v] of d.sang || []) { const S = this.sang[id]; if (S) { if (v < 0) S.dead = true; else S.dug = v; } }
    this.sangTick(true);
    this.damp = d.damp || 0; this.wet = d.wet || 0; this.charge = d.charge || 0; this.sticks = -1;
  }
}
