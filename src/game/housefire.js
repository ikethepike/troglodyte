import * as THREE from 'three';
import { groundAt } from '../world/worldgen.js';
import { STANDING, FALLEN, GONE, colours, MATS as SMATS } from '../world/structure/structure.js';
import { obbAabb, obbContainsXZ, obbDist } from '../world/structure/obb.js';
import { makeFlame, Smoke } from '../render/fx.js';
import { G } from '../render/materials.js';

// ------------------------------------------------------------------ a house on fire
// Old houses burn the way they were built: member by member. A member takes heat from what burns beside it
// (most from below: fire climbs), and when it has taken enough for how dry it is it catches; it burns for
// as long as its wood lasts, charring black, and goes, and what it held comes down (Structure.settle),
// still burning, into what is under it. Stone and tin don't burn; the chimney stands at the end, as it does
// at every burned homeplace in these hills.
//
// What sets one going: a fire built on the floor of a house (no flue: the room fills with smoke from the
// ceiling down first — get out, or kick it apart — unless the roof over it is open, where the smoke goes
// up through the hole; and the boards under it, dry from years under a roof, are taking the heat all the
// while); a hearth whose chimney has gone bad (it smokes back into the room and throws sparks onto the
// shakes); a wildfire coming up to it (game/wildfire.js) or one it starts; lightning on something tall.
const FIRE_COL = new THREE.Color(1, 0.5, 0.18), CHAR = [0.07, 0.065, 0.06];
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

export class HouseFire {
  constructor(game) {
    this.game = game; this.burning = new Map(); this.rooms = new Map(); this.lights = []; this.flames = []; this.smokes = []; this.t = 0; this.cough = 0; this.speed = 1; // (tools: faster)
  }
  // ---------------------------------------------------------------- where a point is: structure, room
  roomAt(x, z, y) {
    let out = null;
    this.game.structures?.near(x, z, 1, (S) => { if (out) return; S.prepare(); for (const R of S.rooms) if (R.on !== false && this.game.inside([R.f], x, z)) { out = { S, R }; return; } });
    return out;
  }
  // the floor members right under a point (structure space)
  under(S, x, y, z) {
    const lp = S.toLocal(_v.set(x, y, z)), out = [];
    for (const i of S.restCell2(lp.x, lp.z)) { const m = S.members[i]; if (m.state !== STANDING) continue; const A = obbAabb(m.obb); if (A.y1 > lp.y + 0.15 || A.y1 < lp.y - 0.5) continue; if (obbContainsXZ(m.obb, lp.x, lp.z, 0.45)) out.push(m); } // (the boards the fire's bed covers)
    return out;
  }
  // ---------------------------------------------------------------- setting a member alight
  ignite(S, m, why) {
    if (m.state !== STANDING || m.burn > 0 || (SMATS[m.mat]?.fuel ?? 0) <= 0.05) return false;
    m.burn = 1; m.burnT = 0; m.heat = 0;
    let B = this.burning.get(S); if (!B) { B = { S, set: new Set(), t0: this.game.time, told: false, light: { pos: new THREE.Vector3(), color: FIRE_COL.clone(), intensity: 0, flicker: 0.45, range: 30 } }; this.burning.set(S, B); this.lights.push(B.light); }
    B.set.add(m);
    if (!B.told && why) { B.told = true; this.onStart(S, why); }
    return true;
  }
  onStart(S, why) {
    const g = this.game, c = S.center, d = Math.hypot(c.x - g.player.pos.x, c.z - g.player.pos.z);
    g.moment?.('housefire');
    if (d < 90) g.toast?.(why === 'floor' ? 'The floorboards under the fire have caught. Flame is running along them.' : why === 'spark' ? 'Sparks from the old chimney have caught in the shakes. The roof is burning.' : why === 'torch' ? 'The torch takes hold. Flame climbs the old boards.' : why === 'lightning' ? 'Lightning has struck the old house. It is burning.' : 'The fire has reached the old house. It is burning.', d < 30);
    g.tell?.(why === 'torch' ? 'you put a torch to an old house.' : why === 'floor' ? 'a fire you built on the floor of an old house set it alight.' : why === 'wildfire' ? 'the wildfire took an old house.' : 'an old house burned.', 'fire');
  }
  // ---------------------------------------------------------------- each tick
  update(dt0) {
    const g = this.game, dt = dt0 * this.speed;
    this.t += dt;
    this.campfires(dt);
    this.spread(dt);
    if ((this.wt = (this.wt || 0) - dt) <= 0) { this.wt = 2; this.fromWildfire(); }
    this.draw(dt);
    this.onPlayer(dt);
  }
  // fires built in a house (not on a hearth): the smoke, and the floor under them
  campfires(dt) {
    const g = this.game, seen = new Set();
    for (const f of g.fires) {
      if (f.burn <= 0 || f.hearth || f === g.titleFire || f.folk) continue;
      if (f.inside === undefined) { const r = this.roomAt(f.x, f.z, f.y); f.inside = r ? r : null; }
      if (!f.inside) continue;
      const { S, R } = f.inside; seen.add(R);
      const st = this.room(S, R);
      // the roof over the fire: open, it draws up through the hole; shut, it hangs under the ceiling
      const open = S.roofAt(f.x, f.z) === 0;
      st.src += (open ? 0.15 : 1) * Math.min(1, f.burn / 40);
      st.vent = open ? 1 : st.vent;
      if (open) st.column = { x: f.x, y: f.y, z: f.z };
      // the floor under it: on stone (a hearthstone, a slab), nothing; on boards, they take the heat
      if (!f.under) f.under = this.under(S, f.x, f.y, f.z);
      if (f.under.some((m) => m.mat === 'stone')) continue;
      for (const m of f.under) {
        if (m.state !== STANDING || m.burn) continue;
        const dry = 1 - Math.min(0.9, (m.wet || 0) + (open ? g.env.weather.rain * 0.6 : 0));
        m.heat = (m.heat || 0) + dt * 0.012 * dry * (0.6 + m.wx * 0.8) * Math.min(1, f.burn / 30);
        if (m.heat > 1) { this.ignite(S, m, 'floor'); f.burnsHouse = true; }
      }
    }
    // smoke in each room: what the fires put in, less what goes out the open doors, the broken glass, the holes
    for (const [R, st] of this.rooms) {
      const S = st.S, room = R.f;
      let out = st.vent ? 1.2 : 0.06;
      for (const D of this.game.doors || []) if (D.S === S && D.open && this.game.inside([{ ...room, hx: room.hx + 0.6, hz: room.hz + 0.6 }], D.interact.x, D.interact.z)) out += 0.35;
      out += (1 - (R.cover ?? 1)) * 2;
      // (a burning room fills fast)
      const B = this.burning.get(S); if (B) for (const m of B.set) if (m.burn > 0 && obbContainsXZ(m.obb, S.toLocal(_v.set(room.x, 0, room.z)).x, S.toLocal(_v.set(room.x, 0, room.z)).z, Math.max(room.hx, room.hz))) st.src += 0.4;
      st.level = Math.max(0, Math.min(1, st.level + dt * (st.src * 0.014 - out * 0.01 * st.level - (seen.has(R) || B ? 0 : 0.01))));
      st.src = 0; st.vent = 0;
      if (st.level <= 0.001 && !seen.has(R) && !B) { this.dropRoom(R, st); }
    }
  }
  room(S, R) {
    let st = this.rooms.get(R);
    if (!st) {
      // the room's box: floor to ceiling (the underside of what is over it)
      const lc = S.toLocal(_v.set(R.f.x, 0, R.f.z)), y0 = S.baseY(lc.x, lc.z);
      let y1 = y0 + 2.3; for (const k of R.cells) for (const i of k.over) { const A = obbAabb(S.members[i].obb); if (A.y0 > y0 + 1.6) y1 = Math.max(y1, Math.min(A.y0, y0 + 4)); }
      st = { S, R, level: 0, src: 0, vent: 0, y0: S.toWorld(_w.set(lc.x, y0, lc.z)).y, y1: S.toWorld(_w.set(lc.x, Math.min(y1, y0 + 3.2), lc.z)).y };
      st.vol = this.game.roomSmoke?.add(R.f, st);
      this.rooms.set(R, st);
    }
    return st;
  }
  dropRoom(R, st) { this.game.roomSmoke?.remove(st.vol); this.rooms.delete(R); }
  // the fire through the house: heat to what touches what burns (up most), burning out, coming down
  spread(dt) {
    const g = this.game, wind = g.windVec || { x: 0, z: 0 };
    for (const [S, B] of this.burning) {
      const add = [], rain = g.env.rainAt(S.center.x, S.center.z) * (g.env.precipSnow ? 0.6 : 1);
      for (const m of B.set) {
        if (m.state !== STANDING) { B.set.delete(m); if (m.state === FALLEN) m.burn = 0; continue; }
        // rain on what it reaches beats it down
        const exposed = m.layer === 'outer' || S.roofAt(...this.xz(S, m)) === 0;
        if (exposed && rain > 0.2) { m.burn -= dt * rain * 0.05; if (m.burn <= 0.05) { m.burn = 0; m.heat = 0.5; B.set.delete(m); continue; } }
        const mass = Math.max(5, m.mass), dur = 20 + Math.sqrt(mass) * 9; // (a board, a minute; a sill log, several)
        m.burnT += dt; m.char = Math.min(1, m.burnT / dur * 1.4);
        m.cond -= dt / dur;
        // the heat it gives to what it touches: up most, then beside, a little down
        for (const j of m.links) {
          const n = S.members[j]; if (n.state !== STANDING || n.burn > 0) continue;
          const f = SMATS[n.mat]?.fuel ?? 0; if (f <= 0.05) continue;
          const dy = n.obb.c.y - m.obb.c.y, k = dy > 0.15 ? 1.6 : dy < -0.15 ? 0.35 : 1;
          n.heat = (n.heat || 0) + dt * 0.03 * k * f * (1 - (n.wet || 0)) * (0.7 + n.wx * 0.6);
          if (n.heat > 1) add.push(n);
        }
        if (m.cond <= 0.08) { B.set.delete(m); m.burn = 0; if (Math.random() < 0.45) S.remove(m, 'fire'); else { m.char = 1; S.fall(m, 'fire'); } B.changed = true; }
      }
      for (const n of add) this.ignite(S, n);
      if (B.changed) { B.changed = false; S.settle('fire'); }
      // the char comes into the colours (every second or so)
      if ((B.ct = (B.ct || 0) - dt) <= 0) { B.ct = 1.2; this.charColours(S, B); }
      // a house afire lights the woods round it
      if (B.set.size > 25 && (B.wt = (B.wt || 0) - dt) <= 0) { B.wt = 6; const c = S.center; g.fire?.ignite(c.x + (Math.random() - 0.5) * 14, c.z + (Math.random() - 0.5) * 14); }
      if (!B.set.size) { this.burning.delete(S); this.lights.splice(this.lights.indexOf(B.light), 1); S.dirty = true; if (!B.outTold && Math.hypot(S.center.x - g.player.pos.x, S.center.z - g.player.pos.z) < 120) { B.outTold = true; g.toast?.('The fire has burned itself out. The chimney stands over the ashes.'); } }
    }
  }
  xz(S, m) { const p = S.toWorld(_v.copy(m.obb.c)); return [p.x, p.z]; }
  charColours(S, B) {
    for (const m of B.set) {
      const c = m.view.attributes.color, k = Math.min(1, m.char) * 0.6;
      m.col0 ||= colours(c);
      for (let i = 0; i < c.count; i++) c.setXYZ(i, m.col0[i * 3] + (CHAR[0] - m.col0[i * 3]) * k, m.col0[i * 3 + 1] + (CHAR[1] - m.col0[i * 3 + 1]) * k, m.col0[i * 3 + 2] + (CHAR[2] - m.col0[i * 3 + 2]) * k);
      c.needsUpdate = true;
    }
    S.dirty = true;
  }
  // a wildfire's heat on the buildings it comes up to
  fromWildfire() {
    const g = this.game, W = g.fire; if (!W?.active) return;
    for (const b of W.burning.values()) {
      if (b.flame < 1.2) continue;
      g.structures?.near(b.x, b.z, 10, (S) => {
        S.prepare();
        for (const m of S.members) {
          if (m.state !== STANDING || m.burn || !(m.layer === 'outer' || m.kind === 'roofing' || m.kind === 'post' || m.kind === 'floor')) continue;
          const p = S.toWorld(_v.copy(m.obb.c)), d = Math.hypot(p.x - b.x, p.z - b.z); if (d > 10) continue;
          m.heat = (m.heat || 0) + 2 * b.flame / (4 + d * d) * (0.6 + m.wx * 0.6);
          if (m.heat > 1) this.ignite(S, m, 'wildfire');
        }
      });
    }
  }
  // lightning: the tallest thing standing near where it struck
  strike(x, z) {
    let best = null, top = -1e9;
    this.game.structures?.near(x, z, 15, (S) => { S.prepare(); for (const m of S.members) if (m.state === STANDING && (SMATS[m.mat]?.fuel ?? 0) > 0.5) { const y = S.toWorld(_v.copy(m.obb.c)).y; if (y > top) { top = y; best = [S, m]; } } });
    if (best && top > groundAt(x, z) + 4) { this.ignite(best[0], best[1], 'lightning'); return true; }
    return false;
  }
  // a hearth's fire in a chimney gone bad: smoke back into the room, and the odd spark onto the shakes
  hearth(f, dt) {
    if (f.chimS === undefined) { const r = this.roomAt(f.x, f.z, f.y); f.chimS = r ? r.S : null; f.chimR = r ? r.R : null; }
    const S = f.chimS; if (!S) return;
    const ch = S.members.filter((m) => m.kind === 'chimney'), bad = ch.length ? ch.filter((m) => m.state !== STANDING || m.cond < 0.35).length / ch.length : 0;
    if (bad < 0.15) return;
    const st = this.room(S, f.chimR); st.src += bad * 1.4;
    if (Math.random() < dt * bad * 0.01) { const roof = S.members.filter((m) => m.state === STANDING && m.kind === 'roofing' && m.mat === 'shake'); if (roof.length) this.ignite(S, roof[Math.floor(Math.random() * roof.length)], 'spark'); }
  }
  // ---------------------------------------------------------------- what it looks like
  draw(dt) {
    const g = this.game, P = g.player.pos;
    // the flames on the burning members nearest you (a pool)
    const all = [];
    for (const [S, B] of this.burning) {
      let n = 0; _w.set(0, 0, 0);
      for (const m of B.set) {
        const o = m.obb, k = o.h[0] >= o.h[1] && o.h[0] >= o.h[2] ? 0 : o.h[1] >= o.h[2] ? 1 : 2;
        // up its length a flame every metre or so, sitting on its top face (not stood up inside it)
        const top = o.h[0] * Math.abs(o.u[0].y) + o.h[1] * Math.abs(o.u[1].y) + o.h[2] * Math.abs(o.u[2].y);
        const nf = Math.max(1, Math.min(3, Math.round(2 * o.h[k] / 1.1)));
        const vis = m.layer === 'outer' || m.kind === 'roofing' ? 0.15 : m.layer === 'inner' ? 0.6 : 1;
        for (let q = 0; q < nf; q++) {
          const t = nf === 1 ? 0 : (q / (nf - 1) - 0.5) * 1.6 * o.h[k];
          const lp = _v.copy(o.c).addScaledVector(o.u[k], t); lp.y += top;
          const p = S.toWorld(lp, new THREE.Vector3());
          if (q === 0) { _w.add(p); n++; }
          all.push([p.distanceToSquared(P) * vis, p, m]);
        }
      }
      if (n) { B.light.pos.copy(_w.multiplyScalar(1 / n)).y += 1; B.light.intensity = Math.min(60, 10 + n * 1.2); }
    }
    all.sort((a, b) => a[0] - b[0]);
    const N = Math.min(64, all.length);
    while (this.flames.length < N) { const f = makeFlame(0.8, 1.1); g.scene.add(f); this.flames.push(f); }
    this.flames.forEach((f, i) => {
      if (i >= N) { f.visible = false; return; }
      const [, p, m] = all[i], s = (0.75 + Math.min(0.55, Math.sqrt(m.vol) * 0.9)) * Math.min(1, m.burnT / 5 + 0.35);
      f.visible = true; f.position.copy(p); f.scale.set(s, s * 1.1, s); f.userData.u.uPower.value = Math.min(1, m.burn);
    });
    // smoke: a column off each burning building, at the vents of each smoky room
    const want = [];
    for (const [S, B] of this.burning) { const c = S.center, k = Math.min(1, B.set.size / 120); want.push([c.x, c.y + 2, c.z, 1.5 + k * 5]); if (k > 0.3) want.push([c.x + 1.5, c.y + 5, c.z - 1, 2 + k * 6], [c.x - 1.2, c.y + 4, c.z + 1.4, 2 + k * 5]); }
    for (const st of this.rooms.values()) if (st.level > 0.15 || st.column) { const c = st.column || { x: st.R.f.x, y: st.y1, z: st.R.f.z }; want.push([c.x, st.y1 + 0.6, c.z, 0.8 + st.level]); st.column = null; }
    while (this.smokes.length < want.length) this.smokes.push(new Smoke(g, new THREE.Vector3(), 1));
    this.smokes.forEach((s, i) => { const w = want[i]; if (!w) { s.rate = 0; return; } s.points.position.set(w[0], w[1], w[2]); s.u.uScale.value = w[3]; s.rate = 1; });
  }
  // ---------------------------------------------------------------- on you
  onPlayer(dt) {
    const g = this.game, P = g.player, head = P.pos.y + 1.6;
    // in a smoky room, with your head up in it
    const r = this.roomAt(P.pos.x, P.pos.z, P.pos.y), st = r && this.rooms.get(r.R);
    this.inSmoke = 0;
    if (st && st.level > 0.05) {
      const layer = st.y1 - (st.y1 - st.y0) * st.level; // (the bottom of the smoke, coming down the walls)
      this.inSmoke = Math.max(0, Math.min(1, (head - layer) / 0.5 + 0.2));
      if (this.inSmoke > 0.3) {
        if ((this.cough -= dt) <= 0) { this.cough = 2.5 + Math.random() * 2; g.audio?.cough?.(); }
        P.stats.warmth = Math.min(100, P.stats.warmth + dt * 0.2);
        P.hurt(dt * this.inSmoke * 1.6, 'smoke');
        if (!this.smokeTold) { this.smokeTold = true; g.toast?.('The smoke has nowhere to go: it is filling the room from the ceiling down. Your eyes stream.', true); g.learn?.('smokeroom'); }
      }
    }
    // the heat off burning members close to you
    for (const [S, B] of this.burning) { if (Math.hypot(S.center.x - P.pos.x, S.center.z - P.pos.z) > S.radius + 4) continue; const lp = S.toLocal(_v.set(P.pos.x, P.pos.y + 1, P.pos.z)); for (const m of B.set) if (obbDist(m.obb, lp) < 0.9) { P.hurt(dt * 6, 'fire'); break; } }
    G.uSmokeRoom && (G.uSmokeRoom.value = this.inSmoke);
  }
}
