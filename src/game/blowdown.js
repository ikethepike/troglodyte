// Blowdown. A big storm does more than put over a tree here and there (world/aftermath.js): on a windward slope
// or a shoulder of a ridge, where the ground is soaked and the crowns are thick, it lays down a whole patch at
// once, all one way. Then the patch has a life of its own:
//   its first season    green tops and wet wood: it damps a fire that comes to it
//   from the next fall  a cured jackstraw heap: the heaviest fuel in the woods, open to the sun and the wind.
//                       A ground fire that creeps in under the trees comes out of it as a crown fire
//   for years           a gap: briars and sprouts under the tops, browse for the deer, and cover no coyote
//                       can run in for rabbits (population.js capB, capR), until it rots down
// Fire uses it up. What is kept is each patch, and which cells of it have burned; everything else is worked out
// from those, the same each time (which trees went over, which snapped, which stood).
import { W, GRID, CELL, HALF, CHUNK, groundAt, forestDensity, cellIndex } from '../world/worldgen.js';
import { TREES } from '../world/floraDefs.js';
import { rockTop, solidOf, fileTop } from '../world/rocktops.js';
import { settle } from '../world/settle.js';
import { clamp, smoothstep, mulberry32 } from '../util/noise.js';
import { unstand } from '../world/aftermath.js';

const hashf = (a, b, c = 0) => { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); };
const SEASON = 6;            // days
const MAX = 40;              // patches kept (the oldest rot away first)
const TRACK = 120;           // and stretches of tornado track, some three of them end to end
const LYING = 26;            // whole trees drawn lying in a chunk, at most (the rest are snapped stems and logs)

export class Blowdown {
  constructor(game) {
    this.game = game;
    this.solid = {};                                // (what of each model is solid: rocktops.js)
    this.patches = [];                              // { x, z, fx, fz, a, b, day, s }: centre, way it fell, half length and width, seed
    this.down = new Float32Array(GRID * GRID);      // how much lies on each 8 m cell (0..1)
    this.day = new Float32Array(GRID * GRID);       // and when it came down
    this.spent = new Set();                         // cells of it that have burned
    this.t = 0; this.noteT = 5;
  }
  get now() { return this.game.env.day + this.game.env.time; }
  reset() { this.patches = []; this.down.fill(0); this.spent.clear(); this.old(); }
  toJSON() { return { p: this.patches, spent: [...this.spent] }; }
  fromJSON(d) {
    if (!d) return; // (a walk from before there were any keeps the ones the world began with)
    this.patches = d.p || []; this.spent = new Set(d.spent || []); this.rebuild();
  }
  rebuild() { this.down.fill(0); for (const P of this.patches) this.lay(P); for (const k of this.spent) this.down[k] = 0; }

  // how thick a patch lies at a point: solid at its heart, ragged at the edges
  at(P, x, z) {
    const dx = x - P.x, dz = z - P.z, u = (dx * P.fx + dz * P.fz) / P.a, v = (-dx * P.fz + dz * P.fx) / P.b;
    const r = Math.hypot(u, v) + Math.sin(x * 0.11 + P.s) * 0.12 + Math.sin(z * 0.13 - P.s) * 0.12;
    return 1 - smoothstep(0.65, 1.05, r);
  }
  lay(P, fresh = false) {
    const R = P.a * 1.3, F = this.game.fire;
    for (let z = P.z - R; z <= P.z + R; z += CELL) for (let x = P.x - R; x <= P.x + R; x += CELL) {
      if (Math.abs(x) > HALF - CELL || Math.abs(z) > HALF - CELL) continue;
      const k = cellIndex(x, z), cx = -HALF + ((k % GRID) + 0.5) * CELL, cz = -HALF + (((k / GRID) | 0) + 0.5) * CELL;
      const w = this.at(P, cx, cz) * smoothstep(0.2, 0.6, forestDensity(cx, cz));
      if (w < 0.08 || !F.fuelType?.[k]) continue;
      if (fresh) this.spent.delete(k); // (woods grown back over an old burn, and down again)
      if (w > this.down[k]) this.down[k] = w;
      this.day[k] = P.day;
    }
  }
  // cured: 0 the day it falls, 1 from the next dry season on
  cured(k, now = this.now) { return smoothstep(SEASON * 0.6, SEASON * 2, now - this.day[k]); }
  // what is left of it as fuel: it rots down over four or five years
  left(k, now = this.now) { return this.down[k] ? this.down[k] * (1 - smoothstep(SEASON * 8, SEASON * 20, now - this.day[k])) : 0; }
  // the fire has been through (wildfire.js)
  burn(k) { if (this.down[k]) { this.down[k] = 0; this.spent.add(k); } }

  // ---- the years before you came left a few, the same for a world every time
  old() {
    if (!W || !this.game.fire?.fuelType) return;
    const rnd = mulberry32(((this.game.seed | 0) * 53 + 409) | 0), n = 3 + Math.floor(rnd() * 3), now = this.now;
    for (let i = 0; i < n; i++) this.strike(now - 1 - rnd() * SEASON * 9, Math.PI * (0.05 + rnd() * 0.6), 1, 0, rnd);
    this.rebuild();
  }
  // ---- one goes down: the worst-placed stand of a good many looked at. away: no nearer you than this
  strike(day, windTo, wet = 1, away = 0, rnd = Math.random) {
    const wx = Math.sin(windTo), wz = Math.cos(windTo), H = W.H, P0 = this.game.player.pos;
    let best = null, bs = 0.9;
    for (let t = 0; t < 60; t++) {
      const x = (rnd() - 0.5) * (HALF * 2 - 240), z = (rnd() - 0.5) * (HALF * 2 - 240), r = rnd();
      if (away && Math.hypot(x - P0.x, z - P0.z) < away) continue;
      const k = cellIndex(x, z), d = forestDensity(x, z);
      if (d < 0.6 || !this.game.fire.fuelType[k] || this.game.fire.state[k]) continue;
      const gx = (H[k + 1] - H[k - 1]) / (2 * CELL), gz = (H[k + GRID] - H[k - GRID]) / (2 * CELL);
      // (a slope that faces the wind, the shoulder of a ridge, a soaked flat where the roots are shallow)
      const s = d * 0.8 + (away && this.game.env.air ? clamp((this.game.env.air.at(x, z).k - 0.85) * 1.4, -0.4, 0.8) : clamp(W.tpi[k] / 14, -0.4, 0.8)) * 0.7 + clamp(gx * wx + gz * wz, -0.3, 0.6) * 1.3 + W.moist[k] * 0.5 * wet + r * 0.7;
      if (s <= bs) continue;
      if (W.sites.some((q) => Math.hypot(q.x - x, q.z - z) < 130) || (W.rail || []).some((q) => Math.hypot(q.x - x, q.z - z) < 90)) continue;
      if (this.patches.some((q) => Math.hypot(q.x - x, q.z - z) < q.a + 60)) continue;
      bs = s; best = { x, z };
    }
    if (!best) return null;
    const a = 38 + rnd() * 42, P = { x: Math.round(best.x), z: Math.round(best.z), fx: +wx.toFixed(3), fz: +wz.toFixed(3), a: Math.round(a), b: Math.round(a * (0.4 + rnd() * 0.25)), day: +day.toFixed(3), s: +(rnd() * 100).toFixed(2) };
    this.patches.push(P); this.lay(P, true);
    if (this.patches.length > MAX) { const i = this.patches.findIndex((q) => !q.t); if (i >= 0 && this.patches.length - this.patches.filter((q) => q.t).length > MAX) { this.patches.splice(i, 1); this.rebuild(); } }
    return P;
  }
  // a stretch of a tornado's track, as it goes (game/twister.js)
  track(P) {
    this.patches.push(P); this.lay(P, true); const n = this.patches.filter((q) => q.t).length; if (n > TRACK) { this.patches.splice(this.patches.findIndex((q) => q.t), 1); this.rebuild(); }
    const g = this.game, R = P.a * 1.3 + CHUNK; for (const c of g.chunks.chunks.values()) if (c.state === 'ready' && Math.abs((c.cx + 0.5) * CHUNK - P.x) < R && Math.abs((c.cz + 0.5) * CHUNK - P.z) < R) this.applyChunk(c, true);
  }

  // (returns a reason to wake, asleep, if one goes near enough)
  update(dt) {
    const g = this.game, env = g.env, w = (env.weather.wind || 0) + (env.weather.storm || 0) * 0.8;
    if (w > 1 && (this.t -= dt) <= 0) {
      this.t = 5;
      const wet = clamp((env.rainAccum || 0) / 3, 0, 1);
      if (Math.random() < 5 * 0.011 * (Math.min(w, 1.9) - 1) ** 1.3 * (0.6 + wet * 0.8)) return this.blow(wet);
    }
    if (!g.sleeping && (this.noteT -= dt) <= 0) {
      this.noteT = 3;
      const P = g.player.pos;
      for (const Q of this.patches) if (Math.hypot(Q.x - P.x, Q.z - P.z) < Q.a + 15 && this.at(Q, P.x, P.z) + this.at(Q, P.x + (Q.x - P.x) * 0.3, P.z + (Q.z - P.z) * 0.3) > 0.2) { g.learn?.(Q.t ? 'twister' : 'blowdown', { x: Q.x, y: groundAt(Q.x, Q.z) + 1, z: Q.z }); break; }
    }
    return null;
  }
  blow(wet = 1, how = 'wind') {
    const g = this.game, a = g.env.airWind, wv = a ? { x: a.x, z: a.y } : g.windVec || { x: 1, z: 0 };
    const P = this.strike(this.now, Math.atan2(wv.x, wv.z) + (Math.random() - 0.5) * 0.4, wet, 170);
    if (!P) return null;
    for (const c of g.chunks.chunks.values()) if (c.state === 'ready') this.applyChunk(c, true);
    const d = Math.hypot(P.x - g.player.pos.x, P.z - g.player.pos.z);
    if (d < 700) {
      g.audio?.crash?.();
      if (g.sleeping) return d < 260 ? 'You wake to a long tearing crash upwind: a whole stand of timber going over.' : null;
      g.later?.(0.7, () => g.audio?.crash?.()); g.later?.(1.5, () => g.audio?.thud?.());
      g.toast?.(how === 'ice' ? 'Away in the woods a long tearing crash, and glass coming down after it: a whole stand going over under the ice.' : 'Off through the storm a long tearing crash, and another on top of it: a whole stand of timber going over.');
    }
    return null;
  }

  // ---- a chunk loads (or a storm has just been through it): its trees in the patches laid over
  applyChunk(c, live = false) {
    const D = c.data; if (!D?.inst) return;
    const done = D.blown || (D.blown = new Set()), x0 = c.cx * CHUNK, z0 = c.cz * CHUNK;
    const add = { windthrow: [], log: [], stump: [] }, g = this.game;
    for (const P of this.patches) {
      const R = P.a * 1.2;
      if (done.has(P.s) || P.x + R < x0 || P.x - R > x0 + CHUNK || P.z + R < z0 || P.z - R > z0 + CHUNK) continue;
      done.add(P.s);
      for (const t of TREES) {
        const it = D.inst[t]; if (!it) continue;
        for (let i = 0; i < it.m.length / 16; i++) {
          const o = i * 16; if (it.m[o + 15] === 0) continue;
          const x = it.m[o + 12], z = it.m[o + 14], w = this.at(P, x, z), h = hashf(x, z, P.s);
          if (h > Math.min(1, w * 1.3) * 0.92) continue;                                       // (here and there one is left standing)
          const sc = Math.hypot(it.m[o], it.m[o + 2]), kind = hashf(z, x, 5), small = t === 'dogwood' || sc < 0.55;
          unstand(g, c, it, o, x, z);
          if (small) continue;
          // (behind a tornado they lie thrown in toward the middle of its track from both sides, and on along it: game/twister.js)
          let fx = P.fx, fz = P.fz; if (P.t) { const v = clamp(((x - P.x) * -P.fz + (z - P.z) * P.fx) / P.b, -1, 1), q = -v * 1.5; fx = P.fx * 0.8 - P.fz * q; fz = P.fz * 0.8 + P.fx * q; const l = Math.hypot(fx, fz); fx /= l; fz /= l; }
          const yaw = Math.atan2(-fz, fx) + (hashf(x, z, 7) - 0.5) * (P.t ? 1.1 : 0.7), k = this.game.fire.state[cellIndex(x, z)] >= 2 ? 0.22 : 1;
          const s = clamp(sc, 0.7, 1.25);
          if (kind < (P.t ? 0.3 : 0.55) && add.windthrow.length < LYING) add.windthrow.push([x, z, yaw, s, k]);
          else { add.stump.push([x, z, yaw, s * 0.9, k]); add.log.push([x + fx * 3.2 * s, z + fz * 3.2 * s, yaw, s * 1.15, k]); }
        }
      }
    }
    let any = false;
    for (const t in add) {
      const L = add[t]; if (!L.length) continue;
      any = true;
      const it = D.inst[t] || { m: new Float32Array(0), c: new Float32Array(0) }, n0 = it.m.length / 16;
      const m = new Float32Array(it.m.length + L.length * 16), col = new Float32Array(it.c.length + L.length * 3), bk = { m, done: new Set() };
      m.set(it.m); col.set(it.c);
      L.forEach(([x, z, yaw, s, k], q) => {
        const cs = Math.cos(yaw), sn = Math.sin(yaw), o = (n0 + q) * 16, y = groundAt(x, z) + (t === 'windthrow' ? -0.2 : t === 'log' ? 0.15 : -0.05);
        m.set([cs * s, 0, -sn * s, 0, 0, s, 0, 0, sn * s, 0, cs * s, 0, x, y, z, 1], o);
        col.set([0.95 * k, 0.9 * k, 0.85 * k], (n0 + q) * 3);
        const S = settle(bk, t, n0 + q, groundAt) || { dy: 0, kx: 0 };
        c.caps ||= []; fileTop(g, rockTop(this.solid[t] ||= solidOf(g.chunks.flora.near[t]), m, o, groundAt, true), c.caps); // (what you stand on, and are stopped by)
        const put = (r, lx, top, extra = {}) => { const py = y + S.dy + (S.kx || 0) * lx, O = { x: x + cs * lx * s, z: z - sn * lx * s, r, kind: 0, y0: py - 1, y1: py + top, nat: true, topped: true, ...extra }; g.colliders.insert(O); c.colliders.push(O); };
        if (t === 'windthrow') { put(1.5 * s, 0, 2.6 * s); for (let lx = 1.6; lx < 11; lx += 1.1) put(0.45 * s, lx, 0.5 + 0.45 * s); { const O = { x: x + cs * 9 * s, z: z - sn * 9 * s, r: 2.6 * s, kind: 1, slowAmt: 0.45, nat: true }; g.colliders.insert(O); c.colliders.push(O); } } // (and the tops, to push through)
        else if (t === 'log') for (const lx of [-1.6, -0.5, 0.5, 1.6]) put(0.4 * s, lx, 0.15 + 0.36 * s);
        else put(0.5 * s, 0, 0.7 * s);
      });
      D.inst[t] = { m, c: col };
      if (live && c.tier && t === 'windthrow') g.chunks.pack(m, c, t, 0, false);
    }
    if (any || done.size) g.chunks.dirty(c);
    if (any && c.detail) g.chunks.dropDetail(c);
  }
}
