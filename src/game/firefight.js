// Smoke in the woods, and what you can do about a fire.
//   smoke     – every burning cell and house trails a plume down the wind, wide and thin far off, thick close in, and
//               climbing the hill as it goes. Breathed, it takes your wind first and then your life. Low down it is
//               thinner, and a wet rag over the face (the kerchief) strains out much of it
//   beating   – bare hands (LMB): a low flame is stamped out, or beaten out quicker with an evergreen bough. A flame
//               well over your head can't be stood up to
//   water     – a bark bucket filled at a creek, thrown: puts out what it lands on, woods, boards or campfire, and wets
//               the leaves round it for a couple of minutes
//   firebreak – the hatchet, on open ground: the leaves raked back to bare earth, where a fire on the ground has
//               nothing to cross by (embers off a big one still go over)
import * as THREE from 'three';
import { cellIndex, groundAt, waterAt } from '../world/worldgen.js';
import { segObb } from '../world/structure/obb.js';
import { clamp, smoothstep } from '../util/noise.js';

const FAR = 400;                     // m down the wind that smoke still counts
const BEAT = { bough: 2.8, boot: 1.5 }; // the flame (m) each will stand up to: a creeping fire on a middling dry day, and its tail
const TIRES = 13, RAKE = 10;         // wind a stroke takes: beating; raking, over the swing's own

export class Firefight {
  constructor(game) { this.game = game; this.reset(); }
  reset() { this.level = 0; this.haze = 0; this.breath = 0; this.lungs = 0; this.rag = 0; this.cough = 0; this.cool = 0; this.beats = 0; this.pollT = 0; this.target = null; this.raked = new Map(); }
  toJSON() { return { lungs: +this.lungs.toFixed(2), rag: +this.rag.toFixed(2) }; }
  fromJSON(d) { this.reset(); if (d) { this.lungs = d.lungs || 0; this.rag = d.rag || 0; } }

  // ------------------------------------------------------------------ the smoke
  // how thick it is at a point, 0..1 (y: the height of your head)
  smokeAt(x, z, y) {
    const g = this.game, L = g.env.air?.at(x, z, (this.o ||= {})), all = L ? { x: L.x - (L.fx || 0), z: L.z - (L.fz || 0) } : g.windVec; // (less what a fire draws in along the ground: its smoke goes over that)
    const U = Math.hypot(all.x, all.z), ux = U > 0.01 ? all.x / U : 0, uz = U > 0.01 ? all.z / U : 0, blow = smoothstep(0.08, 0.4, U);
    let sum = 0;
    const from = (sx, sz, sy, q) => {
      const dx = x - sx, dz = z - sz; if (Math.abs(dx) > FAR || Math.abs(dz) > FAR) return;
      const d = Math.hypot(dx, dz), s = dx * ux + dz * uz, c = dx * uz - dz * ux, w = 6 + 0.18 * Math.max(0, s);
      // (in still air most of it goes straight up and some hangs round the fire; on the wind it goes one way)
      const plume = Math.exp(-c * c / (2 * w * w)) * (6 / w) * (s < 0 ? Math.exp(-s * s / 32) : Math.exp(-s / 250)), still = 0.35 * Math.exp(-d / 16);
      const up = y - sy; // (hot, it goes up the slope: below a fire the air is clear)
      sum += q * (still + (plume - still) * blow) * (up < 1 ? Math.exp((up - 1) / 14) : up > 40 ? Math.exp((40 - up) / 40) : 1);
    };
    for (const b of g.fire.burning.values()) from(b.x, b.z, b.y, 0.45 * Math.min(2, b.load) * (b.idle > 8 ? 0.4 : 1));
    for (const [S, B] of g.houseFire.burning) from(S.center.x, S.center.z, S.center.y - 2, Math.min(2, (B.set.size + B.down.size) * 0.05));
    return 1 - Math.exp(-sum);
  }
  // what of it you take in: the smoke, less what being low, the rag, walls and rock keep out
  strain() {
    const g = this.game, P = g.player;
    let k = g.inUnder || g.inCave ? 0.25 : g.env.indoor ? 0.5 : 1;
    if (P.crouch || P.swimming || g.sleeping) k *= 0.5;
    if (g.worn.has('kerchief')) k *= 0.8 - 0.4 * this.rag;
    return k;
  }
  // called with the body's other needs (main.js updateStats), awake and asleep. A reason to wake, or null
  breathe(dt, sleeping) {
    const g = this.game, P = g.player, st = P.stats;
    if (P.wet > 0.5) this.rag = 1; else this.rag = Math.max(0, this.rag - dt / 300);
    if ((this.pollT -= dt) <= 0) { this.pollT = 0.25; this.level = g.fire.active || g.houseFire.burning.size ? this.smokeAt(P.pos.x, P.pos.z, P.pos.y + 1.6) : 0; }
    this.haze += (this.level - this.haze) * Math.min(1, dt); // (what the eye sees of it, coming and going: environment.js)
    const b = this.breath = g.godMode ? 0 : this.level * this.strain();
    this.lungs = clamp(this.lungs + dt * (b > 0.12 ? b / 25 : -1 / 45), 0, 1);
    if (this.lungs > 0) st.stamina = Math.min(st.stamina, 100 - this.lungs * 75); // (no breath to run on)
    if (b > 0.12 || this.lungs > 0.3) if ((this.cough -= dt) <= 0) { this.cough = 3 + Math.random() * 5 * (1 - this.lungs); g.audio?.cough?.(); }
    if (b > 0.3 && this.lungs > 0.5) P.hurt(dt * (b - 0.2) * this.lungs * 3.75, 'smoke'); // (the edge of it only winds you)
    if (sleeping) return;
    if (b > 0.3) g.learn?.('firesmoke');
    const bad = this.lungs > 0.5 ? 2 : this.lungs > 0.12 && b > 0.12 ? 1 : 0;
    if (bad > (this.told || 0)) g.toast?.(bad > 1 ? 'You can\'t get your breath. Get out of the smoke: across the wind, or downhill.' : 'Smoke in your eyes and throat. It is coming down the wind at you.');
    if (bad > (this.told || 0) || this.lungs === 0) this.told = bad;
  }
  wake() { return this.breath > 0.15 ? 'You wake choking. The smoke has come down on you.' : null; }
  // the kerchief dipped, as you drink (main.js drinkOrSnow)
  dip() { const g = this.game; if (!g.worn.has('kerchief') || this.rag > 0.8) return; this.rag = 1; g.toast('You soak the kerchief and tie it back over your face.'); }

  // ------------------------------------------------------------------ what your hands could put out
  // the first burning thing along your eye: { spot } | { S, m } | { fire } | { k, b }
  aim() {
    const g = this.game, P = g.player, F = g.fire; if (P.swimming || P.dead || g.boat?.aboard || g.climbswim.busy) return null;
    const { o, f } = g.tools.eye, pail = g.inv.has('bucketful'), reach = pail ? 5 : 3.2;
    let end = reach;
    for (let s = 0.4; s < reach; s += 0.2) if (o.y + f.y * s <= groundAt(o.x + f.x * s, o.z + f.z * s) + 0.1) { end = s; break; }
    const ex = o.x + f.x * end, ez = o.z + f.z * end;
    if (pail) {
      let best = null, bt = 2; const b = o.clone().addScaledVector(f, reach);
      for (const [S, B] of g.houseFire.burning) {
        if (Math.hypot(S.center.x - o.x, S.center.z - o.z) > S.radius + reach) continue;
        const la = S.toLocal(o, new THREE.Vector3()), lb = S.toLocal(b, new THREE.Vector3());
        for (const m of B.set) { const t = segObb(m.obb, la, lb, 0.25); if (t >= 0 && t < bt) { bt = t; best = { S, m }; } }
        for (const m of B.down) if (m.rest) { const [x, , z] = m.rest.p; if (Math.hypot(x - ex, z - ez) < 1.3 && !best) best = { S, m }; }
      }
      if (best) return best;
      const c = g.fires.find((q) => q.burn > 0 && !q.folk && Math.hypot(q.x - ex, q.z - ez) < 1.2 && Math.abs(q.y - P.pos.y) < 2.5); if (c) return { fire: c };
    }
    if (g.env.indoor || g.inUnder || g.inCave) return null;
    const spot = g.tools.spots.find((q) => Math.hypot(q.x - ex, q.z - ez) < 1.8); if (spot) return { spot };
    for (let s = 0; s <= end; s += 0.8) { const k = cellIndex(o.x + f.x * s, o.z + f.z * s), b = F.burning.get(k); if (b && this.at(k, b, ex, ez)) return { k, b }; }
    const k = cellIndex(ex, ez), b = F.burning.get(k); return b && this.at(k, b, ex, ez) ? { k, b } : null;
  }
  // is any of that cell's fire within a stroke of the point? (its flames are along its edges once it has got going)
  at(k, b, x, z) { if (!b.pr || Math.hypot(b.x - x, b.z - z) < 3.6) return true; return this.game.fire.line.some((L) => { const dx = L.x1 - L.x0, dz = L.z1 - L.z0, t = clamp(((x - L.x0) * dx + (z - L.z0) * dz) / (dx * dx + dz * dz + 1e-3), 0, 1); return Math.hypot(L.x0 + dx * t - x, L.z0 + dz * t - z) < 2; }); }
  // the prompt, with nothing in your hands
  hint() {
    const g = this.game, t = this.target; if (!t) return '';
    if (g.inv.has('bucketful')) return t.fire ? 'Drown the fire' : 'Throw the bucket on it';
    const bough = g.inv.has('boughs');
    if (t.b && t.b.flame > (bough ? BEAT.bough : BEAT.boot)) return bough || t.b.flame > BEAT.bough ? 'Too high to beat out' : 'Too high to stamp out: a bough would do it';
    if (t.b) g.learn?.('beatfire');
    return bough ? 'Beat it out with a bough' : 'Stamp it out';
  }
  // bare hands, used. True if there was a fire there to use them on
  strike() {
    const g = this.game, P = g.player, t = (this.target = this.aim());
    if (!t) { if (!g.inv.has('bucketful') || g.focus || g.waterFocus) return false; g.toast('Nothing burning in reach of the bucket.'); return true; }
    if (this.cool > 0) return true;
    this.cool = 0.6; P.thrustT = 0.35; g.tools.hintT = 0;
    if (g.inv.has('bucketful')) { this.pour(t); return true; }
    const bough = g.inv.has('boughs'), st = P.stats;
    if (st.stamina < TIRES) { if (!(this.winded > g.time)) { this.winded = g.time + 4; g.toast('Your arms are done. Get your wind back.'); } return true; }
    st.stamina -= TIRES; g.audio?.whoosh?.(false); g.audio?.rustle?.();
    if (bough && ++this.beats >= 15) { this.beats = 0; g.inv.remove('boughs'); if (!g.inv.has('boughs')) g.toast('The last bough is burnt down to a stick.'); }
    if (t.spot) { t.spot.beat = (t.spot.beat || 0) + (bough ? 1 : 0.5); if (t.spot.beat >= 1) { t.spot.out = true; g.audio?.hiss?.(); g.toast('You put it out before it could run.'); } return true; }
    const b = t.b;
    if (b.flame > (bough ? BEAT.bough : BEAT.boot)) { g.learn?.('beatfire'); g.toast('It throws you back. Work where it burns low, along its sides and its tail, or get ahead of it and rake a break.'); return true; }
    b.out = (b.out || 0) + (bough ? 1 : 0.5) / (2 + 2.5 * b.load * Math.max(0.6, b.flame)) / (1 + 2.5 * (b.pr ? b.pr.reduce((n, v) => n + v, 0) / 8 : 0)); // (the further it has spread the longer the edge of it to beat out)
    if (b.out >= 1) { g.fire.quell(t.k); this.done(); }
    return true;
  }
  pour(t) {
    const g = this.game, F = g.fire, H = g.houseFire;
    g.inv.remove('bucketful'); g.inv.add('sapbucket'); g.audio?.splash?.(); g.audio?.hiss?.();
    if (t.spot) { t.spot.out = true; g.toast('It goes out in a gout of steam.'); return; }
    if (t.fire) { t.fire.burn = 0; g.toast('The fire goes out in a gout of steam and grey ash.'); return; }
    if (t.m) {
      const B = H.burning.get(t.S), at = (m) => (m.rest ? t.S.toLocal(new THREE.Vector3(...m.rest.p)) : m.obb.c), c = at(t.m).clone(); let n = 0;
      for (const L of [B.set, B.down]) for (const m of L) if (at(m).distanceTo(c) < 1.6 || m === t.m) { m.burn = 0; m.heat = -1.5; L.delete(m); n++; } // (wet through: it has to dry before it can take again)
      g.toast(B.set.size + B.down.size ? `Steam, and ${n > 1 ? `${n} boards` : 'a board'} out. There is more of it burning.` : 'Steam and black boards. That is the last of it.');
      return;
    }
    F.wet(t.k);
    if (t.b.flame <= 3) { F.quell(t.k); this.done(); } else { t.b.out = Math.min(0.9, (t.b.out || 0) + 0.5); g.toast('Half of it is steam before it lands. The flames drop, and come back up.'); }
  }
  done() {
    const g = this.game; g.audio?.hiss?.();
    if (!g.fire.active) { g.toast('That is the last of it. Black ground, and smoke.'); g.tell?.('you fought a fire in the woods, and put it out.', 'fire'); }
  }

  // ------------------------------------------------------------------ the firebreak
  // the ground the hatchet would rake: { k, x, y, z, left }, or null
  ground() {
    const g = this.game, F = g.fire, { o, f } = g.tools.eye;
    if (f.y > -0.5 || g.player.swimming || g.boat?.aboard || g.env.indoor || g.inUnder || g.inCave) return null;
    for (let s = 0.6; s < 3.2; s += 0.15) {
      const x = o.x + f.x * s, z = o.z + f.z * s, y = groundAt(x, z); if (o.y + f.y * s > y + 0.1) continue;
      const k = cellIndex(x, z); if (waterAt(x, z) || F.state[k] === 1 || !F.fuel(k) || g.env.snowAt(x, z) > 0.25) return null;
      return { k, x, y, z, left: Math.ceil(5 + 3 * Math.min(5, F.model(k).load)) - (this.raked.get(k) || 0) };
    }
    return null;
  }
  rake() {
    const g = this.game, st = g.player.stats, t = this.ground(); if (!t) return false;
    st.stamina = Math.max(0, st.stamina - RAKE);
    g.tools.hit(new THREE.Vector3(t.x, t.y + 0.05, t.z)); g.audio?.rustle?.();
    if (t.left > 1) { this.raked.set(t.k, (this.raked.get(t.k) || 0) + 1); return true; }
    this.raked.delete(t.k); g.fire.clear(t.k); g.chunks.rakeCell(t.k); g.learn?.('firebreak');
    g.toast('Bare earth, eight metres of it. A fire on the ground will stop here.');
    return true;
  }

  update(dt) {
    const g = this.game; this.cool = Math.max(0, this.cool - dt);
    const near = g.hotbar.held === 'hands' && (g.fire.nearest < 14 || g.tools.spots.length || g.inv.has('bucketful'));
    if (!near) this.target = null; else if ((this.aimT = (this.aimT || 0) - dt) <= 0) { this.aimT = 0.15; this.target = this.aim(); }
  }
}
