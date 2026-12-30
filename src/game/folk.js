import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { W, cellIndex, forestDensity, height, waterAt, fieldAt, site } from '../world/worldgen.js';
import { G } from '../render/materials.js';
import { makeCampfire } from '../render/fx.js';
import { ITEMS } from './data.js';
import { mulberry32, hash2i } from '../util/noise.js';
import { slideDist } from '../world/slides.js';

// Other people in the hills. You are not the only one out here, only nearly. A few people make their
// living off this country by the season, each camped where the work is:
//   the sang digger  – late summer and fall, in a rich north cove, digging ginseng while the berries show;
//   the moonshiner   – spring to fall, up a dark hollow on a cold branch; he runs on still nights (smoke
//                      lies down and tells on a man in wind) and is not there by day;
//   the hunter       – fall and early winter, camped on a gap where the deer cross;
//   the trapper      – winter, on low ground by the slow water.
// Each is there only in season and not every day; keeps hours (fire at dawn and from dusk till he turns
// in, out at his work through the day, in camp all day when it rains); and the first you know of any of
// them is a smoke on a far ridge that is not yours, or a light at night (render/beacons.js draws every
// fire in game.fires, theirs with yours).
// What comes of it: they trade (what the country gives you for what a store gives them), and they tell
// what they know, which is always true: it is read off the weather, the herds, the fire and the bees.
// A still is come up on with your light showing or not at all. A camp gone through while its owner is out
// is a camp that will not deal with you again, and may not be there next week. Fire in the woods moves
// anybody. A hunter in the country kills deer, and what he leaves on the ground draws what it draws.
// And once in a long while it goes the other way: you keep a fire through the evening within a walk of an
// occupied camp (a smoky one is seen further), and at dusk somebody hails it, walks in out of the trees,
// sits a while, trades, tells what he knows, and goes home before he would turn in.

const hyp = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const dir = (dx, dz) => DIRS[Math.round(((Math.atan2(dx, -dz) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8];
const far = (d) => d < 150 ? 'close by' : d < 350 ? 'a few hundred metres' : d < 750 ? 'half a kilometre' : d < 1300 ? 'a kilometre' : d < 2200 ? 'a couple of kilometres' : 'a long way';
const nm = (k, n) => `${n} ${ITEMS[k]?.name || k}`;

// from, to: the part of the year (0 spring .. 4, env.year) he is in the country; gives: [item, worth, how many
// he came in with]; wants: what he will take and what it is worth to him
export const KINDS = {
  digger: { who: 'the sang digger', from: 1.45, to: 2.75, coat: 0x4a5a3a, hat: 0x3a3226,
    gives: [['salve', 4, 3], ['bandage', 3, 3], ['cordage', 2, 4], ['matches', 1, 8], ['coffee', 4, 3], ['canned', 3, 4], ['blanket', 12, 1]], // (he pays for sang out of what he packed in)
    wants: { ginseng: 10, canned: 3, coffee: 4, jerky: 4, smokedfish: 3, cookedfish: 2, cooked: 3, shine: 6, honey: 6, syrup: 6, ashcake: 2 },
    hello: 'A lean man with a sack and a short mattock looks you over. "Sang," he says, as if you had asked. "It wants a north cove and black dirt."' },
  still: { who: 'the man at the still', from: 0.35, to: 3.05, coat: 0x2f2f33, hat: 0x1c1a18,
    gives: [['shine', 6, 5], ['coffee', 4, 2], ['kerosene', 5, 2]],
    wants: { ginseng: 7, honey: 6, syrup: 7, apple: 1, persimmon: 1, pawpaw: 1, blackberries: 1, acornmeal: 2, matches: 1, tincan: 2, cooked: 3, cookedfish: 2 },
    hello: '"You came in with a light, so I take you for no revenue man." He does not get up. The worm drips into a jar.' },
  hunter: { who: 'the hunter', from: 2.2, to: 3.45, coat: 0x7a3a2a, hat: 0x5a4a30,
    gives: [['jerky', 4, 4], ['matches', 1, 10], ['meat', 2, 2], ['blanket', 12, 1], ['hide', 8, 1]],
    wants: { ginseng: 6, coffee: 4, shine: 6, honey: 6, syrup: 6, friedmorel: 3, cookedfish: 2, smokedfish: 3, tallow: 3, canned: 3, ashcake: 2, apple: 1 },
    hello: 'A big man in a red wool coat, a rifle against the meat pole. "Set if you want. There is not much, but there is a fire."' },
  trapper: { who: 'the trapper', from: 2.95, to: 4.25, coat: 0x5a4632, hat: 0x6a5a48,
    gives: [['snare', 4, 4], ['cordage', 2, 5], ['tallow', 3, 3], ['gloves', 8, 1], ['cap', 8, 1], ['matches', 1, 6]],
    wants: { ginseng: 6, hide: 8, meat: 2, cooked: 3, jerky: 4, honey: 6, syrup: 6, shine: 6, coffee: 4, smokedfish: 3, canned: 3 },
    hello: 'An old man scraping a hide on a hoop, who goes on scraping. "Mind the sets along the bank. I would not want to skin you."' },
};
const ORDER = ['digger', 'still', 'hunter', 'trapper'];

export class Folk {
  constructor(game) { this.game = game; this.camps = []; this.acc = 0; this.fireT = 0; this.built = false; this.loaded = null; this.visit = null; this.vnext = 0; }

  // ------------------------------------------------------------------ where each would camp, from the seed
  // (pure: the same ground for the same world; tools call it on several seeds)
  place(seed = this.game.seed) {
    if (!this.game.settings?.folk) return []; // (a setting, off unless asked for: the hills are empty of people)
    const rnd = mulberry32(((seed | 0) * 29 + 7717) | 0), out = [];
    const dry = (x, z) => { const w = waterAt(x, z); return !w || w.level < height(x, z) - 0.05; };
    const rough = (x, z) => Math.abs(height(x + 4, z) - height(x - 4, z)) + Math.abs(height(x, z + 4) - height(x, z - 4));
    // water within r, on rings round the place: how far (Infinity: none)
    const water = (x, z, r) => { for (let d = 12; d <= r; d += 12) for (let a = 0; a < 8; a++) { const px = x + Math.cos(a * 0.785 + d) * d, pz = z + Math.sin(a * 0.785 + d) * d, w = waterAt(px, pz); if (w && w.level > height(px, pz)) return d; } return Infinity; };
    const start = site('start'), town = site('town'), bv = site('beaver');
    const clear = (x, z) => (!start || hyp(start.x, start.z, x, z) > 300) && (!town || hyp(town.x, town.z, x, z) > 350) && !W.sites.some((s) => s.kind !== 'beaver' && s.kind !== 'start' && hyp(s.x, s.z, x, z) < 110)
      && !out.some((c) => hyp(c.x, c.z, x, z) < 450) && fieldAt(x, z).f < 0.1
      // (not on a landslide, old or waiting to go: nobody camps on raw slide ground, or under a hollow that may come down)
      && ![...(W.slides || []), ...(W.slideSites || [])].some((S) => slideDist(S, x, z) < 30);
    // each kind's ground: strict first, then whatever of it the country has (loose 1, 2)
    const fits = {
      digger: (x, z, k, L) => W.moist[k] > 0.6 - L * 0.08 && W.tpi[k] < 1 + L * 2 && forestDensity(x, z) > 0.6 - L * 0.1 && water(x, z, 120 + L * 120) < 1e9,
      still: (x, z, k, L) => W.tpi[k] < -5 + L * 2.5 && forestDensity(x, z) > 0.62 - L * 0.1 && water(x, z, 36 + L * 36) < 1e9,
      hunter: (x, z, k, L) => W.tpi[k] > 3 - L * 1.5 && forestDensity(x, z) > 0.3 - L * 0.1 && forestDensity(x, z) < 0.85 + L * 0.1,
      trapper: (x, z, k, L) => W.tpi[k] < -1 + L * 2 && forestDensity(x, z) > 0.2 && water(x, z, 48 + L * 48) < 1e9 && (L > 0 || !bv || hyp(bv.x, bv.z, x, z) < 500),
    };
    for (const kind of ORDER) {
      let got = null;
      for (let L = 0; L < 3 && !got; L++) for (let n = 0; n < 2500 && !got; n++) {
        const x = (rnd() - 0.5) * 3300, z = (rnd() - 0.5) * 3300;
        if (rough(x, z) > 1.5 + L * 0.5 || !dry(x, z) || !clear(x, z)) continue;
        if (fits[kind](x, z, cellIndex(x, z), L)) got = { kind, x, z, y: height(x, z), yaw: rnd() * 6.28 };
      }
      if (got) out.push(got);
    }
    return out;
  }

  init() {
    const g = this.game;
    for (const o of this.objs || []) g.scene.remove(o);
    if (this.visit) { if (this.visit.ioOn) g.interactables.remove(this.visit.io); this.visit = null; }
    for (const c of this.camps) { if (c.colOn) for (const o of c.cols) g.colliders.remove(o); if (c.ioOn) g.interactables.remove(c.io); if (c.sioOn) g.interactables.remove(c.sio); const i = g.fires.indexOf(c.fire); if (i >= 0) g.fires.splice(i, 1); g.scene.remove(c.fire.mesh); g.interactables.remove(c.fire.interact); }
    this.objs = [];
    this.camps = this.place().map((p, id) => ({ ...p, id, K: KINDS[p.kind], gone: 0, sour: false, robbed: false, met: false, hailed: false, saw: false, inS: false, day: -1, talked: -1, oi: 0, ni: id, offer: null, until: 0, state: 'away', stock: KINDS[p.kind].gives.map((a) => a[2]) }));
    this.draw();
    this.built = true;
    if (this.loaded) { const d = this.loaded; this.loaded = null; this.fromJSON(d); }
    this.tick(0);
  }

  // ------------------------------------------------------------------ what stands there
  draw() {
    const g = this.game, mat = this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const col = (geo, c) => { geo = geo.toNonIndexed(); const k = new THREE.Color(c), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = k.r; a[i * 3 + 1] = k.g; a[i * 3 + 2] = k.b; } geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo; };
    const box = (w, h, d, x, y, z, c, rx = 0, rz = 0) => { const b = new THREE.BoxGeometry(w, h, d); if (rx) b.rotateX(rx); if (rz) b.rotateZ(rz); b.translate(x, y, z); return col(b, c); };
    const cyl = (r0, r1, h, x, y, z, c, rx = 0, rz = 0, seg = 7) => { const b = new THREE.CylinderGeometry(r0, r1, h, seg); if (rx) b.rotateX(rx); if (rz) b.rotateZ(rz); b.translate(x, y, z); return col(b, c); };
    const pole = 0x5a4a38, canvas = 0x9a927a, stone = 0x77736c;
    // a tarp on a ridge pole, a bedroll under it, a pack
    const tarp = mergeGeometries([
      box(2.5, 0.03, 2.1, 0, 0.92, -0.85, canvas, 0.62), cyl(0.035, 0.035, 2.7, 0, 1.52, 0, pole, 0, Math.PI / 2, 5),
      cyl(0.04, 0.05, 1.55, -1.3, 0.77, 0, pole, 0, 0, 5), cyl(0.04, 0.05, 1.55, 1.3, 0.77, 0, pole, 0, 0, 5),
      cyl(0.14, 0.14, 1.5, 0.1, 0.14, -0.8, 0x6a4a3a, 0, Math.PI / 2, 6), box(0.4, 0.45, 0.3, -0.95, 0.22, -0.5, 0x54503a),
    ]);
    const kit = {
      // roots drying on a rack; the mattock; a sack
      digger: () => { const P = [cyl(0.03, 0.04, 1.05, -0.7, 0.52, 0, pole, 0, 0, 5), cyl(0.03, 0.04, 1.05, 0.7, 0.52, 0, pole, 0, 0, 5), cyl(0.025, 0.025, 1.5, 0, 1.02, 0, pole, 0, Math.PI / 2, 5), box(0.3, 0.42, 0.3, 1.1, 0.2, 0.3, 0x8a7a58), cyl(0.02, 0.02, 0.9, -1.0, 0.42, 0.1, pole, 0, 0.35, 4), box(0.2, 0.05, 0.06, -1.15, 0.84, 0.1, 0x33312f)];
        for (let i = 0; i < 7; i++) P.push(box(0.03, 0.16 + (i % 3) * 0.04, 0.03, -0.55 + i * 0.18, 0.9, 0, 0xc2a36a, 0, (i % 2 ? 0.2 : -0.15))); return mergeGeometries(P); },
      // the furnace of creek stone either side of the fire, the copper pot on it, the cap and its arm, the
      // worm in its barrel, mash barrels behind, jars
      still: () => { const cu = 0xa5602f, wood = 0x6a5238, P = [box(0.3, 0.62, 1.1, -0.62, 0.3, 0, stone), box(0.3, 0.62, 1.1, 0.62, 0.3, 0, stone), box(1.5, 0.6, 0.28, 0, 0.3, -0.62, stone),
        cyl(0.4, 0.46, 0.72, 0, 1.0, 0, cu, 0, 0, 9), cyl(0.12, 0.34, 0.36, 0, 1.54, 0, cu, 0, 0, 8), cyl(0.035, 0.035, 1.5, 0.78, 1.5, 0, cu, 0, 1.25, 5),
        cyl(0.36, 0.33, 0.85, 1.75, 0.42, 0, wood, 0, 0, 9), cyl(0.36, 0.33, 0.85, -1.6, 0.42, -1.2, wood, 0, 0, 9), cyl(0.36, 0.33, 0.85, -0.7, 0.42, -1.5, wood, 0, 0, 9)];
        for (let i = 0; i < 5; i++) P.push(box(0.11, 0.17, 0.11, 2.2 + (i % 3) * 0.16, 0.085, 0.4 + (i > 2 ? 0.17 : 0), 0xcfd8cf)); return mergeGeometries(P); },
      // the meat pole and what hangs from it; the rifle against the upright
      hunter: () => mergeGeometries([cyl(0.05, 0.06, 2.5, -1.1, 1.25, 0, pole, 0, 0, 5), cyl(0.05, 0.06, 2.5, 1.1, 1.25, 0, pole, 0, 0, 5), cyl(0.04, 0.04, 2.5, 0, 2.45, 0, pole, 0, Math.PI / 2, 5),
        box(0.34, 1.05, 0.28, 0.1, 1.55, 0, 0x8a6a48), box(0.07, 0.6, 0.07, 0.02, 2.2, 0.08, 0x8a6a48), box(0.07, 0.6, 0.07, 0.18, 2.2, -0.08, 0x8a6a48), box(0.07, 0.5, 0.07, 0.02, 0.85, 0.08, 0x7a5c40), box(0.07, 0.5, 0.07, 0.18, 0.85, -0.08, 0x7a5c40), box(0.16, 0.3, 0.14, 0.1, 0.9, 0.16, 0x8a6a48),
        box(0.05, 1.15, 0.07, -1.0, 0.58, 0.14, 0x2a221c, -0.12)]),
      // hides on their hoops against a rail; a bundle of steel; a pack basket
      trapper: () => { const P = [cyl(0.035, 0.045, 1.2, -1.0, 0.6, 0, pole, 0, 0, 5), cyl(0.035, 0.045, 1.2, 1.0, 0.6, 0, pole, 0, 0, 5), cyl(0.03, 0.03, 2.2, 0, 1.15, 0, pole, 0, Math.PI / 2, 5), cyl(0.2, 0.16, 0.5, 1.5, 0.25, 0.3, 0x8a7448, 0, 0, 8)];
        for (let i = 0; i < 3; i++) { P.push(cyl(0.33, 0.33, 0.03, -0.65 + i * 0.65, 0.66, 0.12, [0x9a7a56, 0x7a6248, 0xa08a66][i], Math.PI / 2 - 0.22, 0, 9)); P.push(box(0.14, 0.05, 0.1, -1.5 + i * 0.07, 0.03 + i * 0.05, 0.3, 0x2c2a28)); } return mergeGeometries(P); },
    };
    // a person, standing and sitting: boots to hat in a dozen boxes, the coat his own colour
    const person = (K, sit) => { const tr = 0x3a3832, skin = 0xb98a68, P = [];
      if (sit) { const y = 0.42; P.push(cyl(0.17, 0.19, 1.3, 0, 0.17, 0, 0x5c4a38, 0, Math.PI / 2, 6), box(0.15, 0.15, 0.5, -0.11, y, 0.28, tr), box(0.15, 0.15, 0.5, 0.11, y, 0.28, tr), box(0.14, 0.44, 0.14, -0.11, 0.2, 0.5, tr), box(0.14, 0.44, 0.14, 0.11, 0.2, 0.5, tr),
        box(0.46, 0.6, 0.26, 0, y + 0.36, 0.04, K.coat, 0.18), box(0.12, 0.5, 0.13, -0.29, y + 0.3, 0.2, K.coat, -0.7), box(0.12, 0.5, 0.13, 0.29, y + 0.3, 0.2, K.coat, -0.7), box(0.2, 0.22, 0.2, 0, y + 0.8, 0.12, skin), cyl(0.21, 0.21, 0.03, 0, y + 0.92, 0.12, K.hat, 0, 0, 8), cyl(0.11, 0.12, 0.12, 0, y + 0.99, 0.12, K.hat, 0, 0, 7)); }
      else P.push(box(0.16, 0.86, 0.18, -0.11, 0.43, 0, tr), box(0.16, 0.86, 0.18, 0.11, 0.43, 0, tr), box(0.46, 0.62, 0.26, 0, 1.16, 0, K.coat), box(0.12, 0.6, 0.14, -0.3, 1.14, 0, K.coat), box(0.12, 0.6, 0.14, 0.3, 1.14, 0, K.coat),
        box(0.2, 0.22, 0.2, 0, 1.6, 0, skin), cyl(0.21, 0.21, 0.03, 0, 1.72, 0, K.hat, 0, 0, 8), cyl(0.11, 0.12, 0.12, 0, 1.79, 0, K.hat, 0, 0, 7));
      return mergeGeometries(P); };
    const add = (c, geo, lx, lz, ry) => { const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw), x = c.x + lx * cs + lz * sn, z = c.z - lx * sn + lz * cs, m = new THREE.Mesh(geo, mat); m.position.set(x, height(x, z) - 0.04, z); m.rotation.y = c.yaw + ry; m.castShadow = true; m.receiveShadow = true; g.scene.add(m); this.objs.push(m); return m; };
    const geos = {};
    for (const c of this.camps) {
      const k = c.kind, st = k === 'still', Gk = geos[k] ||= { kit: kit[k](), sit: person(c.K, true), stand: person(c.K, false) };
      c.fire = makeCampfire(g, c.x, c.y, c.z); c.fire.burn = 0; c.fire.folk = c; if (st) c.fire.thin = 0.45; g.fires.push(c.fire);
      c.parts = [add(c, tarp, st ? -3.4 : -2.7, st ? 1.2 : 0, Math.PI / 2), add(c, Gk.kit, st ? 0 : 0.6, st ? 0 : -2.6, 0)];
      c.sit = add(c, Gk.sit, 1.45, 0.5, -1.9); c.stand = add(c, Gk.stand, st ? 1.2 : 1.7, st ? 1.1 : -1.2, st ? -2.3 : -0.9);
      c.io = { x: c.sit.position.x, y: c.y + 1.1, z: c.sit.position.z, r: 1.9, kind: 'folk', camp: c };
      c.sio = { x: c.parts[0].position.x, y: c.y + 0.6, z: c.parts[0].position.z, r: 1.8, kind: 'folkstore', camp: c };
      c.ioOn = c.sioOn = false; c.fioOn = true; c.wasLit = false;
      // what a person cannot walk through: the kit (the pot, the meat pole, the rack) and the bedroll end of the tarp
      c.cols = [{ x: c.parts[1].position.x, z: c.parts[1].position.z, r: st ? 0.85 : 0.6, kind: 0 }, { x: c.parts[0].position.x, z: c.parts[0].position.z, r: 0.7, kind: 0 }]; c.colOn = false;
      for (const m of [c.sit, c.stand]) m.userData.home = [m.position.clone(), m.rotation.y];
    }
  }

  // ------------------------------------------------------------------ who is where, now
  inSeason(c, y = this.game.env.year) { const K = c.K; return (y >= K.from && y < K.to) || (y + 4 >= K.from && y + 4 < K.to); }
  // not every day: off to the store, or working the far side of his country (the same for a given day)
  // (a night belongs to the day it began on: who was home at dusk is home till noon, and a man let in at
  // a still at ten is not a stranger at midnight)
  nightDay() { const e = this.game.env; return e.day - (e.time < 0.5 ? 1 : 0); }
  homeDay(c, day = this.nightDay()) { return hash2i(day, c.id * 7 + 3, this.game.seed) > (c.kind === 'still' ? 0.4 : 0.28); }
  up(c) { return this.inSeason(c) && this.game.absTime() >= c.gone; }   // the camp is standing
  // 'away' (nobody today; or no camp), 'out' (at his work), 'in' (by the fire), 'asleep'
  stateOf(c) {
    const env = this.game.env, hr = env.time * 24, wx = env.weather;
    if (!this.up(c) || !this.homeDay(c)) return 'away';
    if (c.visiting) return 'out';                                             // (over at your fire: visiting())
    if (c.kind === 'still') return (hr >= 20 || hr < 5) && wx.wind < 0.4 && wx.rain < 0.5 ? 'in' : 'out';
    if (hr < 5 || hr >= 22.5) return 'asleep';
    return hr < 8.5 || hr >= 17 || wx.rain > 0.4 ? 'in' : 'out';
  }
  lit(c, s = c.state) { const hr = this.game.env.time * 24; return s === 'in' || (c.kind === 'still' && s === 'out' && hr >= 5 && hr < 6.5 && this.game.env.weather.wind < 0.4); } // (a still's fire dies down through the dawn)

  update(dt) {
    if (!this.built) return;
    this.alive(dt);
    if (this.visit) this.visiting(dt);
    this.acc += dt;
    if (this.acc < 1) return;
    this.tick(this.acc); this.acc = 0;
  }
  // a little life in a figure you are near: it breathes, and it turns to look at who has come up
  alive(dt) {
    const g = this.game, P = g.player.pos, t = G.uTime.value, V = this.visit;
    for (const c of this.camps) {
      const m = c.sit.visible ? c.sit : c.stand.visible ? c.stand : null; if (!m) continue;
      if (V && V.c === c && V.phase !== 'sit') continue;                       // (walking: visiting() has him)
      const dx = P.x - m.position.x, dz = P.z - m.position.z, d = Math.hypot(dx, dz);
      const base = m.userData.base ?? m.userData.home[1], lim = m === c.sit ? 0.75 : 1.5;
      if (d > 40) { m.rotation.y = base; continue; }
      m.scale.y = 1 + 0.012 * Math.sin(t * 1.5 + c.id * 2.1);
      let want = base; if (d < 9) { let a = Math.atan2(dx, dz) - base; a = Math.atan2(Math.sin(a), Math.cos(a)); want = base + Math.max(-lim, Math.min(lim, a)); }
      let da = want - m.rotation.y; da = Math.atan2(Math.sin(da), Math.cos(da)); m.rotation.y += da * Math.min(1, dt * 1.8);
    }
  }

  // ------------------------------------------------------------------ the visitor
  // would this man walk over to your fire this evening? (asked once a tick while the dusk lasts; he makes
  // up his mind once an evening)
  visitRoll(c) {
    const g = this.game, env = g.env, P = g.player.pos, hr = env.time * 24, wx = env.weather;
    if (this.visit || g.sleeping || c.kind === 'still' || c.sour || c.state !== 'in' || hr < 17.5 || hr > 20.5 || c.vday === env.day) return false;
    if (g.absTime() < this.vnext || g.fire?.burning?.size > 0 || wx.storm > 0.3 || wx.rain > 0.4) return false;
    const f = g.fires.find((q) => !q.folk && q !== g.titleFire && q.burn > 60 && hyp(q.x, q.z, P.x, P.z) < 12); if (!f) return false;
    const d = hyp(f.x, f.z, c.x, c.z); if (d < 150 || d > 1500) return false;
    c.vday = env.day;                                                          // (he has looked at your smoke and decided)
    if (hash2i(env.day, c.id * 5 + 2, g.seed + 71) > ((f.smoky || 0) > 0.3 || c.saw ? 0.4 : 0.14)) return false;
    const ux = (c.x - f.x) / d, uz = (c.z - f.z) / d;
    this.visit = { c, f, phase: 'in', t: 0, x: f.x + ux * 110, z: f.z + uz * 110, tx: f.x + ux * 2.4, tz: f.z + uz * 2.4, ux, uz, io: null, ioOn: false };
    c.visiting = true; c.state = this.stateOf(c); this.show(c);
    const m = c.stand; m.visible = true; c.sit.visible = false; m.position.set(this.visit.x, height(this.visit.x, this.visit.z), this.visit.z);
    return true;
  }
  visiting(dt) {
    const g = this.game, V = this.visit, c = V.c, env = g.env, P = g.player.pos, hr = env.time * 24, m = c.stand;
    V.t += dt;
    const over = () => { if (V.ioOn) g.interactables.remove(V.io); for (const q of [c.sit, c.stand]) { q.position.copy(q.userData.home[0]); q.rotation.y = q.userData.home[1]; q.userData.base = null; q.visible = false; } c.visiting = false; c.offer = null; this.visit = null; this.vnext = g.absTime() + 3; c.state = this.stateOf(c); this.show(c); };
    if (g.sleeping || !this.up(c)) return over();
    const walk = (tx, tz) => { const dx = tx - V.x, dz = tz - V.z, d = Math.hypot(dx, dz), st = Math.min(d, 1.35 * dt); if (d > 1e-3) { V.x += dx / d * st; V.z += dz / d * st; m.rotation.y = Math.atan2(dx, dz); }
      m.position.set(V.x, height(V.x, V.z) - 0.04 + Math.abs(Math.sin(V.t * 5.2)) * 0.035, V.z); return d - st; };
    if (V.phase === 'in') {
      if (V.t > 4 && !V.hail && (V.hail = true) && hyp(P.x, P.z, V.f.x, V.f.z) < 40) g.toast('Out in the dusk somebody calls: "Hello the fire!" A man is coming in through the trees, taking his time, his hands where you can see them.');
      if (walk(V.tx, V.tz) < 0.05) {
        V.phase = 'sit'; V.t = 0; m.visible = false;
        const s = c.sit, a = Math.atan2(V.f.x - V.tx, V.f.z - V.tz); s.position.set(V.tx, height(V.tx, V.tz) - 0.04, V.tz); s.rotation.y = a; s.userData.base = a; s.visible = true;
        V.io = { x: V.tx, y: height(V.tx, V.tz) + 1.1, z: V.tz, r: 2.1, kind: 'folk', camp: c }; g.interactables.insert(V.io); V.ioOn = true;
        c.talked = env.day; c.met = true;
        g.toast(`${c.K.who[0].toUpperCase() + c.K.who.slice(1)} sits down across your fire and holds his hands to it. "Saw your ${(V.f.smoky || 0) > 0.3 ? 'smoke from clear over the ridge. Wet wood' : 'light'}. Thought I would see who it was."`);
        g.later(6, () => { if (this.visit === V) g.toast(this.news(c)); }); g.learn('folk');
      }
    } else if (V.phase === 'sit') {
      if (V.t > 150 || hr >= 21.8 || hr < 12 || V.f.burn <= 0 || hyp(P.x, P.z, V.f.x, V.f.z) > 60 || g.fire?.burning?.size > 0) {
        V.phase = 'out'; V.t = 0; g.interactables.remove(V.io); V.ioOn = false; c.offer = null;
        c.sit.visible = false; m.visible = true; V.x = V.tx; V.z = V.tz;
        if (hyp(P.x, P.z, V.f.x, V.f.z) < 40) g.toast(V.f.burn <= 0 ? 'He looks at the dead fire, gets up and goes without a word about it.' : '"Obliged for the fire." He gets up, settles his hat, and goes back the way he came.');
      }
    } else if (walk(V.f.x + V.ux * 110, V.f.z + V.uz * 110) < 0.05) over();
  }

  tick(el) {
    const g = this.game, env = g.env, P = g.player, now = g.absTime(), hr = env.time * 24;
    this.fireT -= el;
    const fireCheck = this.fireT <= 0 && g.fire?.burning?.size > 0; if (this.fireT <= 0) this.fireT = 5;
    for (const c of this.camps) {
      const ins = this.inSeason(c), dp = hyp(P.pos.x, P.pos.z, c.x, c.z);
      // come in for the season: a fresh outfit, and last year forgotten
      if (ins && !c.inS) { c.stock = c.K.gives.map((a) => a[2]); c.sour = c.robbed = false; c.gone = Math.min(c.gone, now); }
      c.inS = ins;
      if (env.day !== c.day) { if (c.day >= 0) this.newDay(c); c.day = env.day; }
      { const nd = this.nightDay(); if (nd !== c.nd) { if (c.nd != null) c.hailed = false; c.nd = nd; } }
      const up = this.up(c), was = c.state, s = c.state = this.stateOf(c);
      // back in camp to find it gone through
      if (s === 'in' && was !== 'in' && c.robbed && !c.sour) {
        c.sour = true;
        if (c.kind === 'still' || hash2i(env.day, c.id, 91) < 0.5) c.pull = now + 0.6; // (he will be gone by this time tomorrow)
        if (dp < 60) g.toast(`${c.K.who[0].toUpperCase() + c.K.who.slice(1)} comes in, looks at his camp, and then for a long time at you.`);
      }
      if (c.pull && now >= c.pull) { c.pull = 0; if (up) this.leave(c, 5 + hash2i(env.day, c.id, 5) * 4, dp < 80 ? 'When you look again the camp is struck and the fire drowned. He has taken his business elsewhere.' : ''); }
      // a still is come up on with your light showing, or it is not there when you get to it
      if (c.kind === 'still' && s === 'in' && !c.hailed && dp < 45) {
        if (P.torchLit || P.lanternLit) { c.hailed = true; g.toast('Somebody by the fire stands up slowly. "That is far enough till I see your face." A pause. "Come on in, then."'); g.learn('still'); }
        else { this.leave(c, 3 + hash2i(env.day, c.id, 17) * 2, 'A fire kicked apart and still hissing, a smell of mash, and nobody. Whoever was here heard you coming in the dark and did not wait to see who it was.'); g.learn('still'); }
      }
      // fire in the woods moves anybody
      if (fireCheck && up) for (const b of g.fire.burning.values()) if (hyp(b.x, b.z, c.x, c.z) < 160) { this.leave(c, 5, dp < 150 ? 'The camp ahead has been left in a hurry: the fire is coming.' : ''); break; }
      // your smoke is seen, as theirs is (wet wood makes a column: work.js)
      if (dp < 1700) this.visitRoll(c);
      // heard before he is seen: a man in camp chops wood, coughs, whistles (not at a still: that is run quiet)
      if (s === 'in' && c.kind !== 'still' && !c.visiting && dp > 22 && dp < 230 && !g.sleeping && (c.snd = (c.snd ?? 6) - el) <= 0) {
        c.snd = 10 + hash2i(Math.floor(now * 500), c.id, 9) * 22;
        g.audio?.camp?.(c, P.pos, c.kind === 'digger' ? (hash2i(Math.floor(now * 500), c.id, 4) < 0.6 ? 2 : 1) : hash2i(Math.floor(now * 500), c.id, 4) < 0.7 ? 0 : 1);
      }
      if (up && s !== 'away' && !c.saw) for (const f of g.fires) if (!f.folk && f.burn > 0 && (f.smoky || 0) > 0.5 && hyp(f.x, f.z, c.x, c.z) < 1500) c.saw = true;
      this.show(c);
    }
  }
  // what is drawn and what can be spoken to, for the state he is in
  show(c) {
    const g = this.game, up = this.up(c), s = c.state, hr = g.env.time * 24, f = c.fire;
    for (const m of c.parts) m.visible = up;
    if (up !== c.colOn) { c.colOn = up; for (const o of c.cols) up ? g.colliders.insert(o) : g.colliders.remove(o); }
    const sit = s === 'in' && c.kind !== 'still' && (hr < 8.5 || hr >= 17);
    if (!c.visiting) { c.sit.visible = sit; c.stand.visible = s === 'in' && !sit; }
    const io = s === 'in' || s === 'asleep', sio = up && (s === 'out' || s === 'away');
    if (io !== c.ioOn) { c.ioOn = io; io ? g.interactables.insert(c.io) : g.interactables.remove(c.io); }
    if (sio !== c.sioOn) { c.sioOn = sio; sio ? g.interactables.insert(c.sio) : g.interactables.remove(c.sio); }
    // (banked when he turns in or goes out, once: what you put on it after that is yours. With the camp
    // struck there is no ring to light)
    const lit = this.lit(c);
    if (lit) f.burn = Math.max(f.burn, s === 'in' ? 150 : 45); else if (c.wasLit && f.burn > 20) f.burn = 20;
    c.wasLit = lit;
    if (f.mesh) f.mesh.visible = up;
    if (!up) f.burn = 0;
    if (f.interact && up !== c.fioOn) { c.fioOn = up; up ? g.interactables.insert(f.interact) : g.interactables.remove(f.interact); }
  }
  leave(c, days, say) { c.gone = this.game.absTime() + days; c.offer = null; c.state = 'away'; c.fire.burn = 0; if (say) this.game.toast(say); this.show(c); }

  // a day has turned with him in the country: the hunter hunts
  newDay(c) {
    const g = this.game, eco = g.eco;
    // the digger digs: a patch within his reach, most days he is about (work.js diggerTakes)
    if (c.kind === 'digger' && this.up(c) && this.homeDay(c, c.day) && hash2i(c.day, c.id, 35) < 0.6) { const S = g.work?.diggerTakes?.(c.x, c.z); if (S) c.dugN = (c.dugN || 0) + 1; }
    if (c.kind !== 'hunter' || !this.up(c) || !this.homeDay(c, c.day) || hash2i(c.day, c.id, 33) > 0.5 || !eco?.nearest) return;
    const D = eco.nearest('deer', c.x, c.z, 700, true); if (!D) return; // (free: not one that is standing in front of you)
    // killed toward where they were using, dressed where it fell: the gut pile is what he leaves
    const d = hyp(D.x, D.z, c.x, c.z) || 1, r = 90 + hash2i(c.day, c.id, 34) * 80, x = c.x + (D.x - c.x) / d * r, z = c.z + (D.z - c.z) / d * r;
    const k = eco.die(D, 'hunter', x, z); if (k) { k.meat = 1; k.hide = 0; eco.relabel?.(k); c.kill = [Math.round(x), Math.round(z), c.day]; }
    c.stock[0] = Math.min(6, c.stock[0] + 2); c.stock[2] = Math.min(4, c.stock[2] + 2); c.stock[4] = Math.min(2, c.stock[4] + 1); // (jerky, meat, a hide)
  }

  // ------------------------------------------------------------------ talk
  // every swap he would make for what you carry: [[his item, n], [yours, m]]
  offers(c) {
    const inv = this.game.inv, out = [];
    c.K.gives.forEach(([gk, gv], i) => {
      if (c.stock[i] <= 0) return;
      for (const wk in c.K.wants) {
        const have = inv.count(wk), wv = c.K.wants[wk]; if (!have || wk === gk) continue;
        if (wv >= gv) out.push({ i, give: [gk, Math.min(c.stock[i], Math.floor(wv / gv))], take: [wk, 1] });
        else { const n = Math.ceil(gv / wv); if (have >= n) out.push({ i, give: [gk, 1], take: [wk, n] }); }
      }
    });
    return out;
  }
  // what he knows. All of it is so.
  news(c) {
    const g = this.game, env = g.env, eco = g.eco, sy = env.syn, L = [];
    if (c.saw) { c.saw = false; return '"Saw your smoke. Wet wood. Split it, and stack it under something, or the whole country knows where you sleep."'; }
    if (sy) L.push({ prefront: '"High cloud combed out since morning and my knee aching. Weather by tonight or tomorrow."', warmfront: '"This has set in. It will rain itself out by and by, and come off warmer."', coldfront: '"That is the front going through. The wind will come round north-west and it will turn off cold."',
      postfront: '"Clearing off cold behind it. Frost in the hollows tonight if the wind lays."', fair: sy.t / sy.dur < 0.55 ? '"It will hold fair a day or two yet."' : '"Fair, but it has been fair long enough. Watch the high cloud."' }[sy.phase]);
    if ((env.dryness || 0) > 0.7) L.push('"The woods are dry as powder. Mind your fire, and I will mind mine."');
    const D = eco?.nearest?.('deer', c.x, c.z, 1800);
    const S = eco?.S || {}, autumn = S.season === 'autumn';
    if (D) L.push(`"Deer are using ${dir(D.x - c.x, D.z - c.z)} of here, ${far(hyp(D.x, D.z, c.x, c.z))}${S.snow > 0.55 ? ', yarded up in the hemlock' : autumn && S.mast >= 1 ? ', on the acorns' : ''}.${(S.season === 'winter' || S.season === 'spring') && D.fat < 0.35 ? ' Poor as snakes. You can count their ribs, and some will not see the green come.' : ''}"`);
    // how the year is going for the animals: he lives off them, and he knows (ecology.js, population.js)
    const K = eco?.pack, rab = eco?.small?.('rabbit', c.x, c.z, 4) ?? 0.8;
    if (K && K.n > 0) L.push(K.fat < 0.3 ? `"The coyotes are hungry. They have been coming right up to the place of a night, ${dir(K.x - c.x, K.z - c.z)} side. Keep a fire, and do not let them get behind you."`
      : K.fat > 0.75 ? `"The pack ${dir(K.x - c.x, K.z - c.z)} of here is fat on rabbits. They will not trouble you much, but hang your meat."` : `"The pack is running the country ${dir(K.x - c.x, K.z - c.z)} of here. Hang your meat."`);
    else L.push('"There has not been a coyote sing round here since the last bad winter."');
    if (rab > 1.3) L.push('"Rabbits are thick as fleas this year. Set a snare on any brushy edge and you will eat."');
    else if (rab < 0.3) L.push('"Rabbits have gone scarce. Something has been eating them faster than they can breed."');
    if ((autumn || S.season === 'spring') && S.mastLast < 0.3) L.push(autumn ? '"The oaks never bore this year. Not an acorn. The bears will be hungry and bold going into the winter: hang your food high."' : '"The bears came out of the dens lean, after no acorns last fall. Hang your food high."');
    else if (autumn && S.mast >= 1) L.push('"A heavy mast this year. Everything in the woods is under the oaks, and fat."');
    if (g.fire?.burning?.size) { let b = null, bd = 1e9; for (const q of g.fire.burning.values()) { const d = hyp(q.x, q.z, c.x, c.z); if (d < bd) { bd = d; b = q; } } L.push(`"There is fire in the woods ${dir(b.x - c.x, b.z - c.z)} of here, ${far(bd)}. I have been watching the smoke."`); }
    const bt = (g.work?.trees || []).filter((t) => !t.dead && t.honey > 1).sort((a, b) => hyp(a.x, a.z, c.x, c.z) - hyp(b.x, b.z, c.x, c.z))[0];
    if (bt && c.kind !== 'still') L.push(`"There is a bee tree ${dir(bt.x - c.x, bt.z - c.z)} of here, ${far(hyp(bt.x, bt.z, c.x, c.z))}, in the big timber. I never had the nerve for it."`);
    const t = g.extraction || site('town');
    if (t) L.push(`"The railroad? ${dir(t.x - c.x, t.z - c.z)[0].toUpperCase() + dir(t.x - c.x, t.z - c.z).slice(1)}, ${far(hyp(t.x, t.z, c.x, c.z))}. ${t.dip || site('town')?.dip ? 'It is no use following the river for it: the line only dips in here and goes right out again.' : 'Any water you follow down comes to it.'}"`);
    if ((g.hatch?.hatchLevel?.() || 0) > 0.2) L.push('"They are coming up on the slow water this minute. A man with a line would eat tonight."');
    if (c.kill && c.kill[2] >= env.day - 2) L.push(`"I dressed one out ${dir(c.kill[0] - c.x, c.kill[1] - c.z)} of here. What I left will have company by now; go round."`);
    return L[c.ni++ % L.length];
  }
  label(o) {
    if (o.kind === 'folkstore') return o.camp.robbed ? 'A camp, gone through' : 'Go through the camp (nobody is about)';
    if (o.kind !== 'folk') return null;
    const c = o.camp, of = c.offer && G.uTime.value < c.until ? c.offer : null;
    return c.state === 'asleep' ? 'Someone asleep under the tarp' : of ? `Trade ${nm(...of.take)} for ${nm(...of.give)}` : `Talk to ${c.K.who}`;
  }
  // E. → true if it was ours
  interact(o) {
    const g = this.game, inv = g.inv;
    if (o.kind === 'folkstore') {
      const c = o.camp;
      if (c.robbed) { g.toast('You have been through it already.'); return true; }
      const got = []; c.K.gives.forEach(([k], i) => { if (got.length >= 3 || c.stock[i] <= 0) return; const m = k === 'matches' ? Math.min(4, c.stock[i]) : 1; c.stock[i] -= m; inv.add(k, m); got.push(nm(k, m)); }); // (one of each thing lying to hand)
      c.robbed = true; c.met = true; g.audio.pickup?.();
      g.toast(got.length ? `Nobody about. You take ${got.join(', ')}. It will be missed, and there is nobody else out here to have taken it.` : 'Nobody about, and nothing worth the taking.'); g.learn('folkrob');
      return true;
    }
    if (o.kind !== 'folk') return false;
    const c = o.camp, K = c.K, day = g.env.day;
    c.met = true;
    if (c.state === 'asleep') { g.toast('He is asleep, his hat over his face and one hand on what he sleeps with. Let him be.'); return true; }
    if (c.sour) { g.toast('"Somebody has been in my things." He looks at you until you look away. He has nothing for you.'); return true; }
    if (c.talked !== day) { c.talked = day; g.toast(K.hello); g.later(4.5, () => g.toast(this.news(c))); g.learn('folk'); return true; }
    if (c.offer && G.uTime.value < c.until) {
      const { i, give, take } = c.offer; c.offer = null;
      if (inv.count(take[0]) < take[1] || c.stock[i] < give[1]) { g.toast('"You had it a minute ago."'); return true; }
      inv.remove(take[0], take[1]); inv.add(give[0], give[1]); c.stock[i] -= give[1]; c.trades = (c.trades || 0) + 1; g.audio.pickup?.();
      g.toast(`He takes the ${ITEMS[take[0]].name.toLowerCase()} and hands over ${nm(...give)}.`);
      return true;
    }
    const L = this.offers(c);
    if (!L.length) {
      const w = Object.keys(K.wants).slice(0, 4).map((k) => ITEMS[k].name.toLowerCase()), h = K.gives.filter((a, i) => c.stock[i] > 0).map((a) => ITEMS[a[0]].name.toLowerCase());
      g.toast(c.told ? this.news(c) : h.length ? `"I could use ${w.slice(0, -1).join(', ')} or ${w[w.length - 1]}. I have ${h.join(', ')}. You have nothing I want."` : '"I am traded out till I go down to the store."'); c.told = !c.told;
      return true;
    }
    const of = c.offer = L[c.oi++ % L.length]; c.until = G.uTime.value + 12;
    g.toast(`"I would give ${nm(...of.give).toLowerCase()} for ${of.take[1] > 1 ? nm(...of.take).toLowerCase() : 'that ' + ITEMS[of.take[0]].name.toLowerCase()}." (E again to trade; wait, and he will think of something else.)`);
    return true;
  }

  // ------------------------------------------------------------------ keeping
  toJSON() {
    if (!this.built) return this.loaded || null;
    return this.camps.map((c) => [+c.gone.toFixed(2), c.sour ? 1 : 0, c.robbed ? 1 : 0, c.met ? 1 : 0, c.stock, c.oi, c.ni, c.inS ? 1 : 0, c.day, c.pull ? +c.pull.toFixed(2) : 0, c.talked, c.kill || 0, c.hailed ? 1 : 0]);
  }
  fromJSON(d) {
    if (!d) return;
    if (!this.built) { this.loaded = d; return; }
    d.forEach((a, i) => { const c = this.camps[i]; if (!c) return; c.gone = a[0]; c.sour = !!a[1]; c.robbed = !!a[2]; c.met = !!a[3]; if (a[4]?.length === c.stock.length) c.stock = a[4].slice(); c.oi = a[5] || 0; c.ni = a[6] || 0; c.inS = !!a[7]; c.day = a[8] ?? -1; c.pull = a[9] || 0; c.talked = a[10] ?? -1; c.kill = a[11] || null; c.hailed = !!a[12]; c.nd = this.nightDay(); c.offer = null; });
    this.tick(0);
  }
}
