import * as THREE from 'three';
import { W, groundAt, waterNear, roadDist } from '../world/worldgen.js';
import { STANDING, FALLEN, GONE, colours, MATS as SMATS } from '../world/structure/structure.js';
import { obbAabb, obbContainsXZ, obbCorners, obbDist, obbTouch } from '../world/structure/obb.js';
import { Smoke } from '../render/fx.js';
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
const lasts = (m) => 20 + Math.sqrt(Math.max(5, m.mass)) * 9; // (seconds it burns: a board, a minute; a sill log, several)
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

export class HouseFire {
  constructor(game) {
    this.game = game; this.burning = new Map(); this.rooms = new Map(); this.lights = []; this.hot = []; this.smokes = []; this.t = 0; this.cough = 0; this.speed = 1; // (tools: faster)
  }
  // ---------------------------------------------------------------- where a point is: structure, room
  roomAt(x, z, y) {
    let out = null;
    this.game.structures?.near(x, z, 1, (S) => { if (out) return; S.prepare(); for (const R of S.rooms) if (R.on !== false && this.game.inside([R.f], x, z, y)) { out = { S, R }; return; } });
    return out;
  }
  // the floor members right under a point (structure space)
  under(S, x, y, z) {
    const lp = S.toLocal(_v.set(x, y, z)), out = [];
    for (const i of S.restCell2(lp.x, lp.z)) { const m = S.members[i]; if (m.state !== STANDING) continue; const A = obbAabb(m.obb); if (A.y1 > lp.y + 0.15 || A.y1 < lp.y - 0.5) continue; if (obbContainsXZ(m.obb, lp.x, lp.z, 0.45)) out.push(m); } // (the boards the fire's bed covers)
    return out;
  }
  // a building's fire: what is alight in it, standing (set) and fallen (down)
  on(S) {
    let B = this.burning.get(S); if (!B) { B = { S, set: new Set(), down: new Set(), t0: this.game.time, told: false, light: { pos: new THREE.Vector3(), color: FIRE_COL.clone(), intensity: 0, flicker: 0.45, range: 30 } }; this.burning.set(S, B); this.lights.push(B.light); }
    return B;
  }
  // ---------------------------------------------------------------- setting a member alight
  ignite(S, m, why) {
    if (m.state !== STANDING || m.burn > 0 || (SMATS[m.mat]?.fuel ?? 0) <= 0.05) return false;
    m.burn = 1; m.burnT = 0; m.heat = 0;
    const B = this.on(S);
    B.set.add(m);
    if (!B.told && why) { B.told = true; this.onStart(S, why); }
    return true;
  }
  // what you would call it
  called(S) {
    let s = null, d = 60; for (const q of W.sites) { const e = Math.hypot(q.x - S.center.x, q.z - S.center.z); if (e < d) { d = e; s = q; } }
    if (S.members.some((m) => m.kind === 'roofing') || S.rooms?.length) return s?.kind === 'lookout' ? 'The fire tower' : 'The old house';
    if (roadDist(S.center.x, S.center.z) < 5 && S.members.length > 6 && waterNear(S.center.x, S.center.z)) return 'The bridge';
    return s?.kind === 'lookout' ? 'The fire tower' : s?.kind === 'beaver' ? 'The beaver dam' : 'The old timber';
  }
  onStart(S, why) {
    const g = this.game, c = S.center, d = Math.hypot(c.x - g.player.pos.x, c.z - g.player.pos.z);
    const what = this.called(S), an = what.toLowerCase().replace(/^the /, /^the [aeiou]/i.test(what) ? 'an ' : 'a ');
    g.moment?.('housefire');
    if (d < 90) g.toast?.(why === 'floor' ? 'The floorboards under the fire have caught. Flame is running along them.' : why === 'spark' ? 'Sparks from the old chimney have caught in the shakes. The roof is burning.' : why === 'torch' ? 'The torch takes hold. Flame climbs the old boards.' : why === 'lightning' ? 'Lightning has struck ' + what.toLowerCase() + '. It is burning.' : why === 'ember' ? 'An ember has come down on dry boards. ' + what + ' is burning.' : 'The fire has reached ' + what.toLowerCase() + '. It is burning.', d < 30);
    g.tell?.(why === 'torch' ? `you put a torch to ${an}.` : why === 'floor' ? 'a fire you built on the floor of an old house set it alight.' : why === 'wildfire' || why === 'ember' ? `the wildfire took ${an}.` : `${an} burned.`, 'fire');
  }
  // ---------------------------------------------------------------- each tick
  update(dt0) {
    const g = this.game, dt = dt0 * this.speed;
    this.step(dt);
    this.draw(dt);
    this.onPlayer(dt);
  }
  step(dt) {
    this.t += dt;
    this.campfires(dt);
    this.spread(dt);
  }
  // asleep the hours go by in long steps: taken in short ones here, with nothing drawn. Returns a reason to wake
  sleepTick(dt0) {
    const g = this.game, P = g.player.pos, D = g.debris, hot = new Set(this.burning.keys());
    for (let left = dt0 * this.speed; left > 1e-6; left -= 0.5) {
      const dt = Math.min(0.5, left);
      for (const f of g.fires) if (f.hearth && f.burn > 0) this.hearth(f, dt);
      this.step(dt);
    }
    this.look(); // (where it is hot now, for whatever is beside it)
    // (what a fire brought down is laid where it fell: nobody saw it fall)
    for (const S of this.burning.keys()) hot.add(S);
    for (const S of hot) if (S.pend?.length) S.flush();
    if (D && hot.size) for (const p of D.live.filter((q) => hot.has(q.S))) { D.live.splice(D.live.indexOf(p), 1); D.settleNow(p); }
    const r = this.roomAt(P.x, P.z, P.y);
    if (r && this.burning.has(r.S)) return 'You wake to the crack of burning boards. The house is on fire!';
    for (const S of this.burning.keys()) if (Math.hypot(S.center.x - P.x, S.center.z - P.z) < S.radius + 15) return 'You wake with firelight on your eyelids: the old house beside you is burning.';
    if (r && (this.rooms.get(r.R)?.level || 0) > 0.45) return 'You wake choking. The room is full of smoke.';
    return null;
  }
  // what is alight in each building, standing or down (how charred it is, and where it lies, the structures keep)
  toJSON() {
    const out = {}, r = (v) => +v.toFixed(3);
    for (const [S, B] of this.burning) { const L = [...B.set, ...B.down].filter((m) => m.state !== GONE && m.burn > 0).map((m) => [m.i, r(m.burn), r(m.burnT), r(m.cond)]); if (L.length) out[S.id] = L; }
    return out;
  }
  fromJSON(d) {
    for (const [id, L] of Object.entries(d || {})) {
      const S = this.game.structures.byId(id); if (!S) continue;
      S.prepare();
      const B = this.on(S); B.told = true;
      for (const [i, burn, burnT, cond] of L) { const m = S.members[i]; if (!m || m.state === GONE) continue; Object.assign(m, { burn, burnT, cond, heat: 0 }); (m.state === FALLEN ? B.down : B.set).add(m); }
    }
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
      st.src += (open || R.f.open ? 0.15 : 1) * Math.min(1, f.burn / 40);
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
      let out = st.vent || room.open ? 1.2 : 0.06; // (open: a room with no walls to speak of, a shed, a tower's cab)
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
      const lc = S.toLocal(_v.set(R.f.x, 0, R.f.z)), y0 = R.f.floorY != null ? R.f.floorY - S.y : S.baseY(lc.x, lc.z);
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
        if (m.state !== STANDING) { B.set.delete(m); if (m.state === FALLEN) B.down.add(m); continue; } // (it goes down burning)
        // rain on what it reaches beats it down
        const exposed = m.layer === 'outer' || S.roofAt(...this.xz(S, m)) === 0;
        if (exposed && rain > 0.2) { m.burn -= dt * rain * 0.05; if (m.burn <= 0.05) { m.burn = 0; m.heat = 0.5; B.set.delete(m); continue; } }
        const dur = lasts(m);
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
        if (m.cond <= 0.08) { B.set.delete(m); m.burn = 0; if (Math.random() < 0.45) S.remove(m, 'fire'); else { m.char = 1; m.burn = 0.5; m.cond = 0.2; B.down.add(m); S.fall(m, 'fire'); } B.changed = true; } // (burnt through, it falls as a brand, with a little fire in it yet)
      }
      this.brands(S, B, dt, rain, add);
      for (const n of add) this.ignite(S, n);
      if (B.changed) { B.changed = false; S.settle('fire'); }
      // the char comes into the colours (every second or so)
      if ((B.ct = (B.ct || 0) - dt) <= 0) { B.ct = 1.2; this.charColours(S, B); }
      // it lights the woods round it: what burns by the ground the leaves beside it, and embers off the roof further down the wind
      if (B.set.size + B.down.size > 2 && (B.wt = (B.wt || 0) - dt) <= 0) {
        B.wt = 3; const L = [...B.set, ...B.down], m = L[Math.floor(Math.random() * L.length)], p = m.rest ? _v.set(...m.rest.p) : S.toWorld(_v.copy(m.obb.c)), a = Math.random() * 6.283, y = p.y - groundAt(p.x, p.z), n = Math.min(1, L.length / 60), u = Math.hypot(wind.x, wind.z);
        if (y < 2.5) g.fire?.ignite(p.x + Math.cos(a) * (0.5 + Math.random() * 2), p.z + Math.sin(a) * (0.5 + Math.random() * 2));
        if (u > 0.2 && Math.random() < n * 0.25 * Math.min(1.5, u)) { const d = 6 + Math.random() * Math.random() * 45 * u, x = p.x + wind.x / u * d + (Math.random() - 0.5) * d * 0.5, z = p.z + wind.z / u * d + (Math.random() - 0.5) * d * 0.5; if (!g.fire?.ignite(x, z)) g.fire?.brands.push([x, z]); }
      }
      if (!B.set.size && !B.down.size) { this.burning.delete(S); this.lights.splice(this.lights.indexOf(B.light), 1); S.dirty = true; if (!B.outTold && Math.hypot(S.center.x - g.player.pos.x, S.center.z - g.player.pos.z) < 120) { B.outTold = true; g.toast?.('The fire has burned itself out. The chimney stands over the ashes.'); } }
    }
  }
  // What has come down alight: it burns on where it lies, and what it lies on or against takes the heat
  brands(S, B, dt, rain, add) {
    const D = this.game.debris;
    for (const m of B.down) {
      if (m.state === STANDING) { B.down.delete(m); if (m.burn > 0) B.set.add(m); continue; } // (it only shifted, and stands yet: game/collapse.js)
      if (m.state !== FALLEN) { B.down.delete(m); m.burn = 0; continue; }
      m.burnT += dt; m.cond -= dt / lasts(m);
      if (m.rest) {
        const [x, y, z] = m.rest.p, w = waterNear(x, z);
        if (w && w.level > y) m.burn = 0; // (the water puts it out)
        else if (rain > 0.2 && S.roofAt(x, z) === 0) m.burn -= dt * rain * 0.05;
        for (const n of this.against(S, m)) {
          if (n.state !== STANDING || n.burn > 0) continue;
          n.heat = (n.heat || 0) + dt * 0.045 * m.burn * SMATS[n.mat].fuel * (1 - (n.wet || 0)) * (0.7 + n.wx * 0.6);
          if (n.heat > 1) add.push(n);
        }
      }
      if (m.burn <= 0.05 || m.cond <= 0.08) { m.burn = 0; m.char = 1; m.lies = null; S.charMember(m); B.down.delete(m); const K = D?.wrecks.get(S); if (K) B.wreck = K; }
    }
    // (the wreck is one mesh: made again with its new black now and then, not for every stick)
    if (B.wreck && ((B.kt = (B.kt || 0) - dt) <= 0 || !B.set.size && !B.down.size)) { B.kt = 3; B.wreck.dirty = true; B.wreck = null; }
  }
  // what will burn of the members standing that a fallen one lies on or against (worked out once: it has come to rest)
  against(S, m) {
    if (m.lies) return m.lies;
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(S.Mi)).multiply(new THREE.Quaternion(...m.rest.q));
    const o = { c: S.toLocal(_v.set(...m.rest.p)), u: m.obb.u.map((u) => u.clone().applyQuaternion(q)), h: m.obb.h.map((v) => v + 0.08) };
    const k = o.h[0] >= o.h[1] && o.h[0] >= o.h[2] ? 0 : o.h[1] >= o.h[2] ? 1 : 2, n = Math.ceil(o.h[k] / 0.25), pts = obbCorners(o, []).map((p) => p.clone()), hit = new Set();
    for (let i = -n; i <= n; i++) pts.push(o.c.clone().addScaledVector(o.u[k], i / n * o.h[k]));
    for (const p of pts) for (const i of S.restCell2(p.x, p.z)) { const b = S.members[i]; if (!hit.has(b) && b.state === STANDING && (SMATS[b.mat]?.fuel ?? 0) > 0.05 && obbTouch(o, b.obb, 0)) hit.add(b); }
    return (m.lies = [...hit]);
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
  // hot: where each burning piece is and what it gives off (firetouch.js heat); all: the feet of its flames, nearest first
  look() {
    const P = this.game.player.pos, all = this.all = []; this.hot.length = 0;
    for (const [S, B] of this.burning) {
      let n = 0; _w.set(0, 0, 0);
      for (const m of B.set) {
        const o = m.obb, k = o.h[0] >= o.h[1] && o.h[0] >= o.h[2] ? 0 : o.h[1] >= o.h[2] ? 1 : 2;
        // up its length a flame every metre or so, sitting on its top face (not stood up inside it)
        const top = o.h[0] * Math.abs(o.u[0].y) + o.h[1] * Math.abs(o.u[1].y) + o.h[2] * Math.abs(o.u[2].y);
        const nf = Math.max(1, Math.min(4, Math.round(2 * o.h[k] / 1.1))), up = Math.abs(o.u[k].y) > 0.8; // (a post burns up its side)
        const vis = m.layer === 'outer' || m.kind === 'roofing' ? 0.15 : m.layer === 'inner' ? 0.6 : 1, kW = (30 + Math.min(150, (m.mass || 10) * 1.6)) * Math.min(1, m.burnT / 12 + 0.2);
        for (let q = 0; q < nf; q++) {
          const t = nf === 1 ? 0 : (q / (nf - 1) - 0.5) * 1.6 * o.h[k];
          const lp = _v.copy(o.c).addScaledVector(o.u[k], t); if (!up) lp.y += top - 0.05;
          const p = S.toWorld(lp, new THREE.Vector3());
          if (q === 0) { _w.add(p); n++; this.hot.push({ S, p, kW }); }
          all.push([p.distanceToSquared(P) * vis, p, m, q]);
        }
      }
      for (const m of B.down) if (m.rest) { const p = new THREE.Vector3(...m.rest.p); p.y += Math.min(...m.obb.h) * 0.5; _w.add(p); n++; all.push([p.distanceToSquared(P), p, m, 0]); this.hot.push({ S, p, kW: (15 + Math.min(80, (m.mass || 10) * 0.8)) * m.burn }); }
      if (n) { B.light.pos.copy(_w.multiplyScalar(1 / n)).y += 1; B.light.intensity = Math.min(110, 10 + n * 1.4); B.light.range = Math.min(60, 26 + n * 0.3); B.at = B.light.pos; B.n = n; }
    }
    all.sort((a, b) => a[0] - b[0]);
  }
  draw(dt) {
    const g = this.game; this.look(); if (!this.burning.size && !this.smokes.length && !this.rooms.size) return;
    // smoke: a column off each burning building, by how much of it is alight; at the vents of each smoky room
    const want = [];
    for (const [S, B] of this.burning) { if (!B.n) continue; const c = B.at, n = B.set.size + B.down.size, mw = Math.min(25, n * 0.09); want.push([c.x, c.y, c.z, { q: 0.02 + mw, r0: Math.min(S.radius * 0.55, 0.35 + Math.sqrt(n) * 0.3), dens: 0.6 + 0.6 / (0.4 + Math.sqrt(n) * 0.12), tint: 0.62, glow: 0.8 }]); }
    for (const st of this.rooms.values()) if (st.level > 0.15 && !st.R.f.open || st.column) { // (an open-sided room has no vent: the fire's own smoke goes out at the sides)
      const c = st.column || { x: st.R.f.x, y: st.y1, z: st.R.f.z }; want.push([c.x, st.y1 + 0.6, c.z, { q: 0.05, r0: 0.4 + st.level * 0.6, dens: 0.3 + st.level * 0.5, tint: 0.3, glow: 0 }]); st.column = null; }
    while (this.smokes.length < want.length) this.smokes.push(new Smoke(g, new THREE.Vector3(), 1));
    this.smokes.forEach((s, i) => { const w = want[i]; if (!w) { s.rate = 0; return; } s.points.position.set(w[0], w[1], w[2]); Object.assign(s.plume, w[3]); s.u.uScale.value = 1 + w[3].r0; s.rate = 1; });
  }
  // the flames on what burns (with every other loose thing alight: firetouch.js draw)
  flame(F) {
    const g = this.game, A = this.all || [], n = Math.min(700, A.length);
    for (let i = 0; i < n; i++) {
      const [d, p, m, q] = A[i], sd = ((m.i || 0) * 0.618 + q * 0.37) % 1, k = Math.min(1, m.burnT / 6 + 0.25) * Math.min(1, m.burn * 1.4), h = (0.9 + Math.min(1.5, Math.sqrt(m.vol) * 2.2)) * (0.55 + sd * 0.9) * (0.4 + 0.6 * k);
      F.add(p.x, p.y, p.z, h, h * 0.85, sd, Math.max(0.35, k)); if (Math.random() < 0.0025 && d < 14400) g.flames.spark(p.x, p.y + h * 0.5, p.z, 0.6);
    }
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
    for (const [S, B] of this.burning) { if (Math.hypot(S.center.x - P.pos.x, S.center.z - P.pos.z) > S.radius + 4) continue; const lp = S.toLocal(_v.set(P.pos.x, P.pos.y + 1, P.pos.z)); for (const m of B.set) if (obbDist(m.obb, lp) < 0.5) { P.hurt(dt * 6, 'fire'); break; } for (const m of B.down) if (m.rest && Math.hypot(m.rest.p[0] - P.pos.x, m.rest.p[1] - P.pos.y - 0.3, m.rest.p[2] - P.pos.z) < 0.7) { P.hurt(dt * 4, 'fire'); break; } }
    G.uSmokeRoom && (G.uSmokeRoom.value = this.inSmoke);
  }
}
