// Living off the land: what you gather, what you make of it at a fire, and what your bare hands can do.
//
//   forage   – the plants themselves are placed by the chunk worker where each would grow, and shown only in
//              season (floraDefs.SEASONAL). Here is what picking and eating each one does, the look-alikes
//              (false morels among the morels, pokeberries among the berries) and the notes that settle them.
//   stones   – with bare hands (5), left click throws a carried stone: a real arc under gravity, drawn all the
//              way. It lands where it lands and can be picked up again; it knocks fruit and nuts out of trees,
//              skips on still water if thrown flat and hard, and anything alive it meets is the animals'
//              business (fauna.stoneHit).
//   racks    – a drying rack by a fire smokes meat and fish over a few hours.
//   traps    – a stick fish trap set in a riffle fills overnight, and a flood takes it.
import * as THREE from 'three';
import { ITEMS } from './data.js';
import { W, waterAt, height, riverAt, cellIndex, stainAt } from '../world/worldgen.js';
import { DAY_SECONDS } from '../render/environment.js';
import { MASK_LAYER } from '../render/post.js';
import { segObb } from '../world/structure/obb.js';

const _p0 = new THREE.Vector3();
// a steady 0..1 from a pickup's id (the same plant gives the same answer every time you look at it)
const hid = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return ((h >>> 0) % 10007) / 10007; };

// what each forage plant is called under the crosshair, and what a handful of it is.
// `keep`: picked for the season (the rest - fallen fruit, nuts - are there again in the morning)
const PLANTS = {
  ramps: { label: 'Dig ramps', give: ['ramps', 2], note: 'ramps', keep: true, say: 'Wild leeks. The whole cove smells of them.' },
  morel: { label: 'Pick morels', give: ['morel', 2], note: 'morel', keep: true, say: 'Pitted like honeycomb, hollow, and the colour of the dead leaves they stand in.' },
  blackberry: { label: 'Pick blackberries', give: ['blackberries', 3], note: 'blackberry', keep: true, say: 'The canes take a little blood for them.' },
  pawpaw: { label: 'Gather pawpaws', give: ['pawpaw', 2], note: 'pawpaw', say: 'Soft, heavy, and smelling of bananas.' },
  persimmon: { label: 'Gather persimmons', give: ['persimmon', 3], note: 'persimmon', say: 'Orange and wrinkled under the tree.' },
  hickory: { label: 'Gather hickory nuts', give: ['nuts', 2], say: 'Out of their split husks.' },
  acorn: { label: 'Gather acorns', give: ['acorns', 3], note: 'acorn', say: 'Leave the ones with a weevil hole.' },
  cattail: { label: 'Pull cattail roots', give: ['cattail', 2], note: 'cattail', keep: true, say: 'You wade in and pull the rootstock out of the muck.' },
  teaberry: { label: 'Pick teaberries', give: ['teaberry', 2], note: 'teaberry', keep: true, say: 'Red berries under leathery leaves. They taste of mint.' },
  crawstone: { label: 'Turn the stone' },
  poke: { label: 'Pick berries' },
};
// what a stone shakes out of which tree, and when
const SHAKE = {
  apple: { item: 'apple', seasons: { summer: 1, autumn: 3 }, top: 2.9, r: 2.3, col: 0 },
  persimmontree: { item: 'persimmon', seasons: { autumn: 3, winter: 2 }, top: 4.0, r: 1.9, col: 1 },
  pawpawtree: { item: 'pawpaw', seasons: { autumn: 2 }, top: 2.5, r: 1.2, col: 2 },
  oak: { item: 'acorns', seasons: { autumn: 3 }, col: 3 },
};
const DROP_COL = [0x9a8a30, 0xc8641c, 0x8a9440, 0x8a6230];
const G_ACC = 9.81, THROW_V = 22, MAX_RACKS = 3, MAX_TRAPS = 3, RACK_ROOM = 6;
const SMOKE_SECS = 3 / 24 * DAY_SECONDS; // three hours over a fire

export class Forage {
  constructor(game) {
    this.game = game;
    this.gone = new Set();     // forage picked for the season
    this.turned = new Set();   // creek stones looked under today
    this.shaken = new Set();   // trees a stone has already been through today
    this.taint = { berries: 0, morel: 0 }; // look-alikes in the satchel, not yet found out
    this.frosted = false;      // has there been a frost yet? (persimmons)
    this.greased = 0;          // boots hold water out until this day
    this.racks = [];           // [{ x, y, z, items: [{ k, prog, age }] }] (fauna: this smells of meat)
    this.traps = [];
    this.dawnN = null;
    this._v = new THREE.Vector3(); this._p = new THREE.Vector3(); this._n = new THREE.Vector3();
    this.build();
  }

  // everything this file will ever draw is made now, hidden, so its shaders are linked at the warm-up
  build() {
    const g = this.game, sc = g.scene;
    const flat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const wood = new THREE.MeshLambertMaterial({ color: 0x5a4630, flatShading: true });
    this.fruitMats = DROP_COL.map((c) => new THREE.MeshLambertMaterial({ color: c }));
    this.rawMat = new THREE.MeshLambertMaterial({ color: 0x8a2c22 }); this.doneMat = new THREE.MeshLambertMaterial({ color: 0x3a1c12 });
    const stoneGeo = g.flora.near.stone;
    this.fruitGeo = new THREE.IcosahedronGeometry(0.045, 0);
    // stones in the air
    this.shots = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(stoneGeo, flat); m.visible = false; m.scale.setScalar(0.55); m.layers.enable(MASK_LAYER); sc.add(m);
      this.shots.push({ m, on: false, v: new THREE.Vector3(), t: 0, skips: 0, bounces: 0, hitTree: false });
    }
    // things lying where they fell: thrown stones, shaken-down fruit
    this.drops = [];
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(stoneGeo, i < 8 ? flat : this.fruitMats[0]); m.visible = false; m.layers.enable(MASK_LAYER); sc.add(m);
      const d = { m, on: false, item: 'stone', n: 1, born: 0, o: null };
      d.o = { x: 0, y: 0, z: 0, r: 0.5, kind: 'drop', drop: d, get label() { return 'Pick up ' + (d.item === 'stone' ? 'the stone' : ITEMS[d.item].name.toLowerCase()); } };
      this.drops.push(d);
    }
    // drying racks: two forked uprights, a pole across, strips hanging from it
    const cyl = (r, h, x, y, z, rz = 0) => { const q = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.2, h, 5), wood); q.position.set(x, y, z); q.rotation.z = rz; return q; };
    this.rackPool = [];
    for (let i = 0; i < MAX_RACKS; i++) {
      const grp = new THREE.Group(); grp.visible = false;
      grp.add(cyl(0.03, 1.3, -0.7, 0.65, 0), cyl(0.03, 1.3, 0.7, 0.65, 0), cyl(0.022, 1.6, 0, 1.25, 0, Math.PI / 2));
      const strips = [];
      for (let k = 0; k < RACK_ROOM; k++) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.26, 0.015), this.rawMat); s.position.set(-0.55 + k * 0.22, 1.1, 0); s.visible = false; grp.add(s); strips.push(s); }
      sc.add(grp);
      this.rackPool.push({ grp, strips, used: false });
    }
    // fish traps: a funnel of sticks, mouth upstream
    this.trapPool = [];
    for (let i = 0; i < MAX_TRAPS; i++) {
      const grp = new THREE.Group(); grp.visible = false;
      for (let k = 0; k < 9; k++) { const a = (k / 9) * 6.283, q = cyl(0.012, 0.9, Math.cos(a) * 0.2, 0.1 + Math.sin(a) * 0.14 + 0.1, 0); q.rotation.set(Math.PI / 2 + Math.sin(a) * 0.2, 0, Math.cos(a) * 0.2); grp.add(q); }
      for (const z of [-0.35, 0.3]) { const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.012, 4, 9), wood); hoop.position.set(0, 0.2, z); hoop.scale.set(1, 0.75, 1); grp.add(hoop); }
      sc.add(grp);
      this.trapPool.push({ grp, used: false });
    }
  }

  snd(fn) { const a = this.game.audio; if (a && a.ready && a.ctx) { try { fn(a); } catch (e) { /* (a sound is never worth a crash) */ } } }
  // a sound out in the world: quieter and to one side with distance
  at(x, z, gain, verb = 0.2) {
    const a = this.game.audio, P = this.game.player, dx = x - P.pos.x, dz = z - P.pos.z, d = Math.hypot(dx, dz);
    const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
    return a.out(gain / (1 + d * 0.08), d > 0.5 ? (dx * rx + dz * rz) / d * 0.8 : 0, verb, d);
  }

  // ------------------------------------------------------------------ picking
  // is this placed plant not there (already picked; or a morel candidate that did not come up)?
  hidden(t, id, x, z) {
    if (this.gone.has(id)) return true;
    // morels: a few in any spring woods; thick on ground a fire went over
    if (t === 'morel') return this.game.fire.state[cellIndex(x, z)] !== 2 && hid(id) > 0.25;
    return false;
  }
  label(o) {
    const P = PLANTS[o.item]; if (!P) return null;
    if (o.item === 'poke' && this.game.notes?.has('poke')) return 'Pokeweed (leave it be)';
    if (o.item === 'crawstone' && this.turned.has(o.id)) return 'A turned stone';
    return P.label;
  }
  take(o) {
    const P = PLANTS[o.item]; if (!P) return false;
    const g = this.game, st = g.player.stats;
    const got = (k, n, msg) => { g.inv.add(k, n); g.audio.pickup(); g.toast(`+${n} ${ITEMS[k].name}. ${msg}`); };
    const remove = (keep) => { (keep ? this.gone : g.picked).add(o.id); g.chunks.hidePickup(o); };
    if (o.item === 'crawstone') {
      if (this.turned.has(o.id)) { g.toast('Nothing has moved back under it yet.'); return true; }
      this.turned.add(o.id);
      this.snd((a) => { const d = a.out(0.5, 0, 0.2); a.burst(0.18, 500, 0.8, 0.3, 'lowpass', d, a.brown, 0, 0.01); a.bubble(420, 0.2, d, 0.05); a.bubble(640, 0.15, d, 0.12); });
      const w = waterAt(o.x, o.z), flood = g.runoff.near(o.x, o.z).up;
      if (!w || w.ice > 2) { g.toast('The stone is frozen to the bed.'); return true; }
      if (g.env.valleyTemp < 6) { g.toast('Nothing under it. In water this cold they have gone down into the gravel.'); return true; }
      if (flood > 0.45) { g.toast('You cannot see the bottom for silt.'); return true; }
      if (stainAt(o.x, o.z) > 0.2) { g.toast('Orange slime, and nothing alive. Mine water.'); g.learn('crawfish'); return true; }
      if (hid(o.id + Math.floor(g.absTime())) < 0.6) { const n = hid(o.id + 'n') < 0.25 ? 2 : 1; got('crawfish', n, 'It shoots backwards in a puff of silt, into your hand.'); g.learn('crawfish'); }
      else g.toast('A puff of silt, a caddis case, a salamander gone before you see it. No crawfish.');
      return true;
    }
    if (o.item === 'poke') {
      if (g.notes?.has('poke')) { g.toast('Pokeweed. Red stalks, berries in a hanging string. You leave them for the birds.'); return true; }
      this.taint.berries += 3;
      got('berries', 3, 'Dark, glossy, hanging in long strings.');
      remove(true);
      return true;
    }
    if (o.item === 'morel' && hid(o.id + 'f') < 0.2) {
      // a false morel: wrinkled like a brain, not pitted, and not hollow
      if (g.notes?.has('falsemorel')) { g.toast('Lobed and wrinkled like a brain, not pitted; cottony inside. A false morel. You leave it.'); remove(true); return true; }
      this.taint.morel += 2;
    }
    if (o.item === 'blackberry') st.health = Math.max(1, st.health - 1);
    if (o.item === 'cattail' && g.env.valleyTemp < 6) st.warmth = Math.max(0, st.warmth - 5);
    got(P.give[0], P.give[1], P.say);
    remove(P.keep);
    if (P.note) g.learn(P.note);
    return true;
  }

  // ------------------------------------------------------------------ eating and using
  use(k) {
    const g = this.game, P = g.player, st = P.stats;
    const eat = (h, msg, extra) => { st.hunger = Math.min(100, st.hunger + h); g.audio.eat(); g.toast(msg); extra?.(); g.inv.remove(k); return true; };
    const wet = (n) => { st.thirst = Math.max(0, Math.min(100, st.thirst + n)); };
    // one of the look-alikes, if there is one in the handful
    const bad = (kind) => { const n = g.inv.count(kind), t = this.taint[kind] = Math.min(this.taint[kind], n); if (t > 0 && Math.random() < t / n) { this.taint[kind]--; return true; } return false; };
    switch (k) {
      case 'berries':
        if (!bad('berries')) return false; // (the good ones: the game's own)
        return eat(3, 'Sweet, then a burn at the back of your throat. Those were not blackberries.', () => { g.sick = 220; st.health = Math.max(1, st.health - 6); g.learn('poke'); });
      case 'morel':
        if (bad('morel')) return eat(4, 'Within the hour your gut cramps and your head swims. One of those was no morel.', () => { g.sick = 280; st.health = Math.max(1, st.health - 10); g.learn('falsemorel'); });
        return eat(5, 'Raw morels sit badly. They want a fire.', () => { if (Math.random() < 0.35) g.sick = 100; });
      case 'friedmorel': return eat(22, 'Crisp at the edges, meaty, tasting of the woods after rain.');
      case 'ramps': return eat(6, 'Onion and garlic at once. You will smell of them tomorrow.', () => { st.health = Math.min(100, st.health + 1); });
      case 'blackberries': return eat(9, 'Warm from the sun and running with juice.', () => wet(5));
      case 'pawpaw': return eat(16, 'Custard and banana, and big brown seeds to spit.', () => wet(4));
      case 'apple': return eat(10, 'Hard and sharp. Somebody planted that tree.', () => wet(3));
      case 'persimmon':
        if (!this.frosted) return eat(2, 'It turns your whole mouth to chalk. Not until after a frost.', () => { wet(-8); g.learn('persimmon'); });
        return eat(12, 'Frost has done its work: soft and sweet as a date.');
      case 'acorns': return eat(3, 'Bitter enough to make your jaw ache. The tannin has to be washed out first.', () => { wet(-6); if (Math.random() < 0.35) g.sick = 90; g.learn('acorn'); });
      case 'ashcake': return eat(30, 'Dense and plain, with a taste of smoke. It stays with you.');
      case 'cattail': return eat(7, 'You chew the starch out and spit the strings.');
      case 'bakedroot': return eat(16, 'Like a stringy potato. Good.');
      case 'crawfish': return eat(5, 'Raw. A mouthful of creek.', () => { if (Math.random() < 0.3) g.sick = 110; });
      case 'crawboil': return eat(16, 'Sweet white meat out of the tails.');
      case 'teaberry': return eat(3, 'Wintergreen, cold and clean.', () => { st.health = Math.min(100, st.health + 1); });
      case 'smokedfish': return eat(18, 'Dry, salty with smoke, and it keeps.', () => wet(-3));
      case 'fishtrap': this.setTrap(); return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ making
  atRunningWater() {
    const P = this.game.player.pos;
    for (let i = 0; i < 9; i++) {
      const a = i * 0.785, d = i === 8 ? 0 : 2.2, x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d, w = waterAt(x, z);
      if (w && !w.lake && w.level > height(x, z) + 0.03 && w.ice < 2 && !riverAt(x, z).pool) return true;
    }
    return false;
  }
  // (the ingredients are already spent)
  crafted(id) {
    const g = this.game, P = g.player, st = P.stats;
    switch (id) {
      case 'rack': this.buildRack(); break;
      case 'weir': g.inv.add('fishtrap'); g.toast('A funnel of sticks with a narrow throat: fish go in and cannot think their way out. Set it in a riffle.'); break;
      case 'leach':
        g.fadeTo(() => { g.env.time += 2 / 24; st.warmth = Math.max(0, st.warmth - (g.env.valleyTemp < 8 ? 8 : 2)); g.inv.add('acornmeal'); g.toast('Two hours shelling, pounding and washing. The water runs brown, then clear, and the meal no longer bites.'); g.learn('acorn'); }, 1.0);
        break;
      case 'ashcake': g.inv.add('ashcake'); g.toast('You pat the meal into a cake and bury it in the ashes.'); break;
      case 'frymorel': this.taint.morel = Math.max(0, this.taint.morel - 2); g.inv.add('friedmorel'); g.toast('They hiss on a hot stone and smell like nothing else.'); break;
      case 'roastroot': g.inv.add('bakedroot'); g.toast('The skins char; the insides go soft and white.'); break;
      case 'boilcraw': g.inv.add('crawboil'); g.toast('They go in grey and come out red.'); break;
      case 'tea': st.warmth = Math.min(100, st.warmth + 14); st.thirst = Math.min(100, st.thirst + 18); st.health = Math.min(100, st.health + 3); if (P.sprain) P.sprain = Math.max(0, P.sprain - 0.3); g.toast('Wintergreen tea, pink and hot. It eases what aches.'); break;
      case 'render': g.inv.add('tallow'); g.toast('The fat cooks out clear and sets white in the can. Tallow.'); break;
      case 'tallowtorch': st.fuel = Math.min(100, st.fuel + 35); g.toast('A tallow torch: a low, yellow, smoky light, but it lasts.'); break;
      case 'greaseboots': this.greased = g.absTime() + 3; g.toast('You work the tallow into the seams. A creek crossing will not soak them for a few days.'); break;
      case 'vest': g.inv.add('vest'); g.toast('Scraped, stretched and laced. It stinks, and it stops the wind.'); break;
      default: return false;
    }
    return true;
  }
  // greased boots keep a creek out (not a wade, not a swim)
  dryBoots() { return this.greased > this.game.absTime() && this.game.worn.has('boots'); }

  // ------------------------------------------------------------------ drying rack
  buildRack() {
    const g = this.game, P = g.player.pos;
    let f = null, bd = 1e9;
    for (const q of g.fires) { const d = Math.hypot(q.x - P.x, q.z - P.z); if (q.burn > 0 && d < bd && Math.abs(q.y - P.y) < 4) { bd = d; f = q; } }
    const slot = this.rackPool.find((s) => !s.used);
    if (!f || !slot) { g.inv.add('sticks', 6); g.inv.add('cordage', 1); g.toast(slot ? 'It wants a fire to stand by.' : 'You have racks enough standing. Take one down first (crouch, E).'); return; }
    // downwind of nothing in particular: on the far side of the fire from you, close enough to take the smoke
    const dx = f.x - P.x, dz = f.z - P.z, l = Math.hypot(dx, dz) || 1;
    const yaw = Math.atan2(dx, dz), at = g.setDown(1.5, 0.35, f, yaw + Math.PI); // (on a floor: where there is room for it by the fire)
    this.placeRack(slot, at.x, at.z, yaw, [], at.floor ? at.y : undefined);
    g.toast('A drying rack over the smoke. Hang meat or fish on it (E) and keep the fire in.');
  }
  // (up: the height of the floor it stands on, if it is on one)
  placeRack(slot, x, z, yaw, items, up) {
    const g = this.game, y = up ?? height(x, z);
    slot.used = true; slot.grp.visible = true; slot.grp.position.set(x, y, z); slot.grp.rotation.y = yaw;
    const r = { x, y, z, yaw, items, slot, up, o: null };
    const self = this;
    r.o = { x, y: y + 1.0, z, r: 1.3, kind: 'rack', rack: r, get label() { return self.rackLabel(r); } };
    g.interactables.insert(r.o);
    this.racks.push(r);
    if (up != null) g.perch(r, () => !this.racks.includes(r), (y2) => { slot.grp.position.y = r.up = y2; r.o.y = y2 + 1.0; });
    this.drawRack(r);
    return r;
  }
  drawRack(r) {
    r.slot.strips.forEach((s, i) => { const it = r.items[i]; s.visible = !!it; if (it) { s.material = it.prog >= 1 ? this.doneMat : this.rawMat; s.scale.y = 1 - Math.min(1, it.prog) * 0.3; } });
  }
  rackLabel(r) {
    const g = this.game, done = r.items.filter((i) => i.prog >= 1).length;
    if (done) return 'Take down what is done';
    if (g.player.crouch && !r.items.length) return 'Take the rack down';
    if (r.items.length < RACK_ROOM && (g.inv.has('meat') || g.inv.has('fish'))) return 'Hang ' + (g.inv.has('meat') ? 'meat' : 'fish') + ' to smoke';
    if (!r.items.length) return 'Drying rack (empty)';
    const p = Math.round(r.items.reduce((a, i) => a + Math.min(1, i.prog), 0) / r.items.length * 100);
    return `Drying rack: ${p}% smoked` + (this.rackFire(r) ? '' : ' (the fire is out)');
  }
  rackFire(r) { for (const f of this.game.fires) if (f.burn > 0 && Math.hypot(f.x - r.x, f.z - r.z) < 3.5) return true; return false; }
  useRack(r) {
    const g = this.game;
    const done = r.items.filter((i) => i.prog >= 1);
    if (done.length) {
      let j = 0, s = 0;
      for (const it of done) { if (it.k === 'meat') { g.inv.add('jerky'); j++; } else { g.inv.add('smokedfish'); s++; } }
      r.items = r.items.filter((i) => i.prog < 1);
      g.audio.pickup(); g.toast('Dark, hard and light in the hand: ' + [j && `+${j} Jerky`, s && `+${s} Smoked Trout`].filter(Boolean).join(', ') + '. It will keep.');
      g.learn('smoke'); this.drawRack(r); return;
    }
    if (g.player.crouch && !r.items.length) { this.removeRack(r); g.inv.add('sticks', 4); g.inv.add('cordage', 1); g.toast('You take the rack down. +4 sticks, +1 cordage.'); return; }
    let n = 0;
    for (const k of ['meat', 'fish']) while (r.items.length < RACK_ROOM && g.inv.has(k)) { g.inv.remove(k); r.items.push({ k, prog: 0, age: 0 }); n++; }
    if (n) { g.audio.pickup(); g.toast(`You cut it in strips and hang it in the smoke (${r.items.length} on the rack). A few hours, if the fire is kept in.`); this.drawRack(r); return; }
    g.toast(r.items.length ? (this.rackFire(r) ? 'Not yet. The smoke is doing its work.' : 'The fire is out. Nothing dries without it, and meat left hanging will turn.') : 'Nothing to hang. It wants raw meat or fish.');
  }
  removeRack(r) {
    this.game.interactables.remove(r.o);
    r.slot.used = false; r.slot.grp.visible = false;
    this.racks.splice(this.racks.indexOf(r), 1);
  }
  tickRacks(dt) {
    const g = this.game;
    for (const r of this.racks) {
      if (!r.items.length) continue;
      const fire = this.rackFire(r), rate = fire ? (g.env.weather.rain > 0.3 && !g.env.precipSnow ? 0.5 : 1) : 0;
      let change = false, spoiled = 0;
      for (let i = r.items.length - 1; i >= 0; i--) {
        const it = r.items[i];
        if (it.prog >= 1) continue;
        const was = it.prog;
        it.prog += rate * dt / SMOKE_SECS;
        if (!fire) it.age += dt; // (raw meat in the open air: a day or so, less in the heat)
        if (it.prog >= 1 && was < 1) change = true;
        if (it.age > DAY_SECONDS * (g.env.valleyTemp > 18 ? 0.7 : g.env.valleyTemp < 3 ? 3 : 1.2)) { r.items.splice(i, 1); spoiled++; change = true; }
      }
      if (spoiled && !g.sleeping) g.toast('What you left hanging on the cold rack has turned. The flies have it.');
      if (change) this.drawRack(r);
    }
  }

  // ------------------------------------------------------------------ fish trap
  setTrap() {
    const g = this.game, P = g.player;
    const slot = this.trapPool.find((s) => !s.used);
    if (!slot) { g.toast('You have three traps out already.'); return; }
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    for (let d = 0.6; d < 3.2; d += 0.4) {
      const x = P.pos.x + fx * d, z = P.pos.z + fz * d, w = waterAt(x, z);
      if (!w) continue;
      const depth = w.level - height(x, z);
      if (depth < 0.1) continue;
      const r = riverAt(x, z);
      if (w.lake || r.pool) { g.toast('Still water. A trap wants a current to bring the fish down into it: a riffle.'); return; }
      if (depth > 0.75) { g.toast('Too deep here to stake it. Shallower, where the water quickens.'); return; }
      if (w.ice > 2) { g.toast('Ice.'); return; }
      g.inv.remove('fishtrap');
      this.placeTrap(slot, x, z, g.absTime(), 0, 0);
      this.snd((a) => { const o = a.out(0.4, 0, 0.2); a.burst(0.25, 700, 0.8, 0.25, 'lowpass', o, a.brown, 0, 0.02); });
      g.toast('You stake the trap in the riffle, mouth upstream, and wing it with stones. Come back in the morning.');
      g.learn('weir');
      return;
    }
    g.toast('Stand at the edge of shallow running water and face it.');
  }
  placeTrap(slot, x, z, setAt, fish, acc) {
    const g = this.game, w = waterAt(x, z), y = height(x, z);
    slot.used = true; slot.grp.visible = true; slot.grp.position.set(x, y, z);
    slot.grp.rotation.y = w ? Math.atan2(w.fx, w.fz) : 0;
    const t = { x, y, z, setAt, fish, acc, slot, o: null };
    t.o = { x, y: y + 0.3, z, r: 1.3, kind: 'trap', trap: t, get label() { return g.player.crouch ? 'Take up the fish trap' : t.fish ? 'Empty the fish trap' : 'Check the fish trap'; } };
    g.interactables.insert(t.o);
    this.traps.push(t);
    return t;
  }
  removeTrap(t) {
    this.game.interactables.remove(t.o);
    t.slot.used = false; t.slot.grp.visible = false;
    this.traps.splice(this.traps.indexOf(t), 1);
  }
  useTrap(t) {
    const g = this.game;
    if (t.fish) { g.inv.add('fish', t.fish); g.audio.pickup(); g.toast(t.fish > 1 ? `${t.fish} trout nosing at the sticks. +${t.fish} Brook Trout.` : 'One trout, holding in the back of the funnel. +1 Brook Trout.'); t.fish = 0; t.acc = 0; }
    else if (!g.player.crouch) g.toast((g.absTime() - t.setAt) < 0.2 ? 'Nothing yet. Give it a night.' : 'Empty. The water may be too low, too cold, or fished out.');
    if (g.player.crouch) { this.removeTrap(t); g.inv.add('fishtrap'); g.toast('You pull the stakes and take the trap up.'); }
  }
  tickTraps(dt) {
    const g = this.game, env = g.env;
    for (let i = this.traps.length - 1; i >= 0; i--) {
      const t = this.traps[i];
      if (g.runoff.near(t.x, t.z).up > 0.55) {
        // high water rolls the stones off the wings and takes the lot
        this.removeTrap(t);
        if (!g.sleeping) g.toast('High water. A fish trap will not be where you staked it.'); else this.lostTrap = true;
        g.learn('weir');
        continue;
      }
      if (t.fish >= 3) continue;
      // fish move at night and at the edges of the day; little in winter, none in mine water
      const night = env.isNight ? 1.6 : 0.5, cold = env.season === 'winter' ? 0.35 : 1;
      const rate = 2.2 * night * cold * (1 - (g.fishedOut?.(t.x, t.z) || 0)) * (t.bad ?? (t.bad = stainAt(t.x, t.z) > 0.2 ? 0 : 1)) * Math.min(1.1, g.creek.thick(t.x, t.z) * 1.25);
      t.acc += rate * dt / DAY_SECONDS;
      if (t.acc >= 1) { t.acc = 0; t.fish++; g.creek.take(t.x, t.z); }
    }
  }

  // ------------------------------------------------------------------ things on the ground
  drop(item, n, x, y, z) {
    let d = this.drops.find((q) => !q.on);
    if (!d) { d = this.drops[0]; for (const q of this.drops) if (q.born < d.born) d = q; this.game.interactables.remove(d.o); }
    const stone = item === 'stone';
    d.on = true; d.item = item; d.n = n; d.born = this.game.absTime();
    d.m.geometry = stone ? this.game.flora.near.stone : this.fruitGeo;
    d.m.material = stone ? this.shots[0].m.material : this.fruitMats[Object.values(SHAKE).find((s) => s.item === item)?.col ?? 0];
    d.m.scale.setScalar(stone ? 0.9 : item === 'pawpaw' ? 1.5 : item === 'acorns' ? 0.6 : 1);
    d.m.position.set(x, y + (stone ? 0.05 : 0.04), z); d.m.rotation.y = (x * 7 + z * 3) % 6.28; d.m.visible = true;
    d.o.x = x; d.o.y = y; d.o.z = z;
    const g = this.game, born = d.born; g.interactables.insert(d.o);
    if (g.surfaceInfo(x, z, y + 0.1).onFloor) g.perch(d.o, () => !d.on || d.born !== born, (y2) => { d.m.position.y += y2 - d.o.y; });
    return d;
  }
  takeDrop(d) {
    const g = this.game;
    g.inv.add(d.item, d.n); g.audio.pickup(); g.toast(`+${d.n} ${ITEMS[d.item].name}`);
    this.clearDrop(d);
  }
  clearDrop(d) { d.on = false; d.m.visible = false; this.game.interactables.remove(d.o); }

  // E on something of ours
  interact(o) {
    if (o.kind === 'drop') this.takeDrop(o.drop);
    else if (o.kind === 'rack') this.useRack(o.rack);
    else if (o.kind === 'trap') this.useTrap(o.trap);
  }

  // ------------------------------------------------------------------ a thrown stone
  throwStone() {
    const g = this.game, P = g.player;
    if (P.thrustT > 0 || P.dead || P.swimming) return;
    if (!g.inv.has('stone') && (g.focus || g.waterFocus)) { P.thrustT = 0.35; if (g.focus) g.interact(g.focus); else g.drinkOrSnow(); return; } // (an empty hand takes hold of what is in front of it)
    if (!g.inv.has('stone')) { g.toast('Empty hands. A creek stone would give them something to throw.'); return; }
    const s = this.shots.find((q) => !q.on); if (!s) return;
    P.thrustT = 0.35;
    g.audio.whoosh?.(false);
    g.inv.remove('stone');
    P.stats.stamina = Math.max(0, P.stats.stamina - 3);
    const cp = P.pitch, dx = -Math.sin(P.yaw) * Math.cos(cp), dy = Math.sin(cp), dz = -Math.cos(P.yaw) * Math.cos(cp);
    const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
    s.m.position.copy(g.camera.position); s.m.position.x += dx * 0.5 + rx * 0.22; s.m.position.y += dy * 0.5 - 0.12; s.m.position.z += dz * 0.5 + rz * 0.22;
    s.v.set(dx * THROW_V + P.vel.x * 0.5, dy * THROW_V + 1.2, dz * THROW_V + P.vel.z * 0.5);
    s.on = true; s.t = 0; s.skips = 0; s.bounces = 0; s.hitTree = false; s.m.visible = true;
    this.gatherTargets(s.m.position);
    g.learn('throw');
  }
  // the crowns a stone might go through, found once at the throw (not every frame of its flight)
  gatherTargets(p) {
    const g = this.game, T = this.targets || (this.targets = []);
    T.length = 0;
    const season = g.season;
    for (const c of g.chunks.chunks.values()) {
      const inst = c.data?.inst; if (!inst) continue;
      for (const t of ['apple', 'persimmontree', 'pawpawtree']) {
        const it = inst[t], S = SHAKE[t]; if (!it || !S.seasons[season]) continue;
        const m = it.m;
        for (let k = 0; k < m.length; k += 16) {
          const dx = m[k + 12] - p.x, dz = m[k + 14] - p.z; if (dx * dx + dz * dz > 60 * 60) continue;
          const sc = m[k + 5];
          T.push({ t, x: m[k + 12], y: m[k + 13] + S.top * sc, z: m[k + 14], r: S.r * sc, id: `${t}:${Math.round(m[k + 12])},${Math.round(m[k + 14])}` });
        }
      }
    }
    if (SHAKE.oak.seasons[season]) g.colliders.query(p.x, p.z, 60, (c) => {
      if (c.kind !== 2 || !c.t || !c.t.startsWith('oak') || !c.h) return;
      T.push({ t: 'oak', x: c.x, y: height(c.x, c.z) + c.h * 0.68, z: c.z, r: Math.min(5, c.r * 0.75), id: `oak:${Math.round(c.x)},${Math.round(c.z)}` });
    });
  }
  shake(tg, s) {
    const g = this.game, S = SHAKE[tg.t], n0 = S.seasons[g.season];
    this.snd((a) => { const o = this.at(tg.x, tg.z, 0.7, 0.3); a.burst(0.35, 3200, 0.7, 0.3, 'bandpass', o, a.pink, 0, 0.02); a.burst(0.06, 900, 2, 0.4, 'bandpass', o, null, 0, 0.002); });
    if (this.shaken.has(tg.id)) return;
    this.shaken.add(tg.id);
    const n = 1 + Math.floor(Math.random() * n0);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, d = Math.random() * tg.r * 0.8, x = tg.x + Math.cos(a) * d, z = tg.z + Math.sin(a) * d;
      g.later(0.35 + i * 0.18, () => {
        this.drop(S.item, S.item === 'acorns' ? 2 : 1, x, height(x, z), z);
        this.snd((au) => { const o = this.at(x, z, 0.6, 0.15); au.burst(0.07, 160, 0.8, 0.5, 'lowpass', o, au.brown, 0, 0.004); });
      });
    }
    g.later(0.9, () => g.toast({ apple: 'Apples thump down into the grass.', persimmon: 'Persimmons patter down.', pawpaw: 'A pawpaw drops, heavy and soft.', acorns: 'Acorns rattle down through the leaves.' }[S.item]));
  }
  land(s, x, y, z, how) {
    s.on = false; s.m.visible = false;
    if (how === 'sunk') return;
    this.drop('stone', 1, x, y, z);
  }
  // something built in the way of it (world/structure): it knocks off a wall, and comes to rest on a floor
  hitBuilt(s, a, p, v) {
    let bt = 2, B = null, M = null;
    this.game.structures.near(p.x, p.z, 1, (S) => {
      if (!S.prepared) return; const la = S.toLocal(a), lb = S.toLocal(p);
      for (const m of S.members) if (m.state === 0) { const t = segObb(m.obb, la, lb, 0.03); if (t > 0 && t < bt) { bt = t; B = S; M = m; } } // (t = 0: it began inside it)
    });
    if (!M) return false;
    p.lerpVectors(a, p, bt);
    const q = B.toLocal(p).sub(M.obb.c), n = this._n; let far = -1;
    for (let k = 0; k < 3; k++) { const e = q.dot(M.obb.u[k]), r = Math.abs(e) / (M.obb.h[k] + 0.03); if (r > far) { far = r; n.copy(M.obb.u[k]).multiplyScalar(Math.sign(e) || 1); } }
    n.transformDirection(B.M); const into = -v.dot(n), sp = v.length();
    if (into > 1.2) this.snd((au) => { const o = this.at(p.x, p.z, Math.min(1, 0.3 + sp * 0.04), 0.15); au.burst(0.06, 420, 1.4, 0.6, 'bandpass', o, null, 0, 0.002); au.burst(0.09, 170, 0.8, 0.4, 'lowpass', o, au.brown, 0, 0.003); });
    if (n.y > 0.95 && (into < 2.5 || s.bounces > 2)) { this.land(s, p.x, p.y - 0.03, p.z); return true; }
    s.bounces++; v.addScaledVector(n, 1.3 * Math.max(0, into)).multiplyScalar(n.y > 0.5 ? 0.7 : 0.55); p.addScaledVector(n, 0.02);
    return true;
  }
  tickShots(dt) {
    const g = this.game;
    for (const s of this.shots) {
      if (!s.on) continue;
      const p = s.m.position, v = s.v;
      s.t += dt;
      s.m.rotation.x += dt * 14; s.m.rotation.z += dt * 9;
      const steps = Math.max(1, Math.ceil(v.length() * dt / 0.5)), h = dt / steps;
      for (let i = 0; i < steps && s.on; i++) {
        // gravity, and a little air
        const sp = v.length(), drag = 0.004 * sp;
        v.x -= v.x * drag * h; v.z -= v.z * drag * h; v.y -= (G_ACC + v.y * drag) * h;
        _p0.copy(p); p.x += v.x * h; p.y += v.y * h; p.z += v.z * h;
        if (this.hitBuilt(s, _p0, p, v)) continue;
        // anything alive in the way is the animals' own affair
        const hit = g.fauna.stoneHit?.(p, v);
        if (hit) {
          this.snd((a) => { const o = this.at(p.x, p.z, 0.8, 0.15); a.burst(0.08, 220, 0.8, 0.6, 'lowpass', o, a.brown, 0, 0.003); });
          this.land(s, p.x, height(p.x, p.z), p.z);
          break;
        }
        // a crown: the stone goes on through, slowed, and what was loose comes down
        if (!s.hitTree) for (const tg of this.targets) {
          const dx = p.x - tg.x, dy = p.y - tg.y, dz = p.z - tg.z;
          if (dx * dx + dy * dy + dz * dz < tg.r * tg.r) { s.hitTree = true; v.multiplyScalar(0.3); this.shake(tg, s); break; }
        }
        const gy = height(p.x, p.z);
        if (p.y - gy < 8 && v.y < 0) { // (deep water stands well above its bed: the surface is what a stone meets first)
          const w = waterAt(p.x, p.z);
          if (w && w.level > gy + 0.04 && p.y <= w.level) {
            const hs = Math.hypot(v.x, v.z), ang = Math.atan2(-v.y, hs);
            if (w.ice > 3) {
              // ice: it rings and skitters
              this.snd((a) => { const o = this.at(p.x, p.z, 0.7, 0.5); a.tone(1900, 1500, 0.25, 'triangle', 0.15, o, 0.002); a.burst(0.04, 2400, 3, 0.4, 'bandpass', o, null, 0, 0.002); });
              p.y = (g.iceTop(p.x, p.z) ?? w.level) + 0.02; v.y = -v.y * 0.3; v.x *= 0.7; v.z *= 0.7;
              if (++s.bounces > 3 || v.length() < 2.5) this.land(s, p.x, p.y - 0.02, p.z);
              continue;
            }
            const still = w.lake || (w.vel ?? w.speed) < 0.4;
            if (still && ang < 0.36 && hs > 8 && s.skips < 6) {
              // thrown flat and hard on still water: it skips, losing a little each touch
              s.skips++;
              p.y = w.level + 0.01; v.y = -v.y * 0.55 + 0.4; v.x *= 0.74; v.z *= 0.74;
              g.hatch?.ring(p.x, w.level, p.z, 0.5);
              this.snd((a) => { const o = this.at(p.x, p.z, 0.6, 0.3); a.bubble(900 + s.skips * 120, 0.25, o, 0, 0.03); a.burst(0.05, 2600, 1.2, 0.2, 'bandpass', o, null, 0, 0.002); });
              continue;
            }
            // in it goes
            g.hatch?.ring(p.x, w.level, p.z, 1.1);
            this.snd((a) => { const o = this.at(p.x, p.z, 0.8, 0.3); a.bubble(170, 0.5, o, 0, 0.09); a.bubble(320, 0.3, o, 0.07, 0.06); a.burst(0.3, 1800, 0.6, 0.25, 'bandpass', o, a.pink, 0.02, 0.01); });
            const depth = w.level - gy;
            if (s.skips > 1) g.toast(`${s.skips} skips.`);
            if (depth > 0.5) { this.land(s, 0, 0, 0, 'sunk'); if (s.skips < 2 && Math.hypot(p.x - g.player.pos.x, p.z - g.player.pos.z) < 14) g.toast('The stone is gone, into deep water.'); }
            else this.land(s, p.x, gy, p.z);
            break;
          }
        }
        if (p.y <= gy + 0.04) {
          // the ground: a thud; a hard, flat throw kicks on once or twice
          const sp2 = v.length();
          this.snd((a) => { const o = this.at(p.x, p.z, Math.min(1, 0.3 + sp2 * 0.04), 0.15); a.burst(0.07, 190, 0.8, 0.6, 'lowpass', o, a.brown, 0, 0.003); a.burst(0.03, 1400, 2, 0.2, 'bandpass', o, null, 0, 0.002); });
          if (sp2 > 7 && s.bounces < 2) {
            s.bounces++;
            const e = 0.6, n = this._n.set(height(p.x - e, p.z) - height(p.x + e, p.z), 2 * e, height(p.x, p.z - e) - height(p.x, p.z + e)).normalize();
            const vn = v.dot(n);
            v.addScaledVector(n, -1.35 * vn).multiplyScalar(0.45);
            p.y = gy + 0.06;
          } else this.land(s, p.x, gy, p.z);
        }
      }
      if (s.on && s.t > 9) this.land(s, p.x, height(p.x, p.z), p.z);
    }
  }

  // ------------------------------------------------------------------ every frame (and through a night's sleep)
  tick(dt) {
    const g = this.game, env = g.env;
    this.tickShots(dt);
    this.tickRacks(dt);
    this.tickTraps(dt);
    this.slow = (this.slow || 0) - dt;
    if (this.slow > 0) return;
    this.slow = 2;
    if (!this.frosted && ((env.frost || 0) > 0.25 || env.valleyTemp < -0.5 || env.season === 'winter' || env.snowCover > 0.15)) this.frosted = true;
    // the morning puts things back: something has crept under the creek stones, more fruit has loosened
    const n = Math.floor(g.absTime() - env.sunrise);
    if (this.dawnN !== null && n !== this.dawnN) {
      this.turned.clear(); this.shaken.clear();
      for (const d of this.drops) if (d.on && d.item !== 'stone' && g.absTime() - d.born > 1) this.clearDrop(d); // (something ate it)
      if (this.lostTrap) { this.lostTrap = false; g.later(6, () => g.toast('The creek came up in the night. Your fish trap will be somewhere downstream, in pieces.')); }
    }
    this.dawnN = n;
  }

  // ------------------------------------------------------------------ save
  toJSON() {
    return {
      gone: [...this.gone], taint: this.taint, frosted: this.frosted, greased: this.greased,
      racks: this.racks.map((r) => ({ x: r.x, z: r.z, yaw: r.yaw, items: r.items, up: r.up })),
      traps: this.traps.map((t) => ({ x: t.x, z: t.z, setAt: t.setAt, fish: t.fish, acc: t.acc })),
      drops: this.drops.filter((d) => d.on).map((d) => [d.item, d.n, d.o.x, d.o.z, +d.o.y.toFixed(2)]),
    };
  }
  fromJSON(d) {
    if (!d) return;
    this.gone = new Set(d.gone || []); Object.assign(this.taint, d.taint || {}); this.frosted = !!d.frosted; this.greased = d.greased || 0;
    for (const r of d.racks || []) { const slot = this.rackPool.find((s) => !s.used); if (slot) this.placeRack(slot, r.x, r.z, r.yaw, r.items || [], r.up); }
    for (const t of d.traps || []) { const slot = this.trapPool.find((s) => !s.used); if (slot) this.placeTrap(slot, t.x, t.z, t.setAt, t.fish || 0, t.acc || 0); }
    for (const [item, n, x, z, y] of d.drops || []) if (ITEMS[item]) this.drop(item, n, x, y ?? height(x, z), z);
  }
}
