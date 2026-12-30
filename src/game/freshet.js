// A river over its banks. The streams' own sheets (world/water.js) reach only so far from their beds, and a flood is held down there to
// what the ground at the edge of that will hold (worldgen: kf, ks). What is held back is hf and hs of the flash and the swell, and here,
// for some way about you, it goes out over the country: along the channel the river is stood at the level it wants to
// be (shallow.js heads), and the water finds its own way from there, over the levee, across the meadow, round the barn, up the road.
//   A flash flood has a front: a crest that comes down the creek at a run (send), quiet water before it and the whole weight behind,
// and you hear it all the way.
//   And high water is full of timber: logs, planks, whole trees with the roots on. One will break a wader's ribs, stave a boat, stove in the
// side of a house; but swimming down with it, an arm over a big one keeps your head up.
import * as THREE from 'three';
import { W, groundAt, riseOf, floodAt, floodTop, waterNear, bankCrest } from '../world/worldgen.js';
import { prep, M, merge } from '../world/geometries.js';
import { MATS } from '../render/materials.js';
import { resolveCircle } from '../util/spatial.js';
import { clamp, smoothstep, mulberry32 } from '../util/noise.js';
const MOST = 2;              // (metres: the highest it stands over its own sheet)
const KEEPS = 0.1;           // (metres of it the bed itself takes before any goes over)
const STEP = 3.2;            // (metres between the places along a channel the river is held up at)
const SEES = 130;            // (metres: how far off there is timber in the water)
const up = new THREE.Vector3(0, 1, 0), _p = new THREE.Vector3(), _d = new THREE.Vector3();

export class Freshet {
  constructor(game) { this.game = game; this.t = 0; this.stageT = 0; this.turn = 0; this.fronts = []; this.logs = []; this.sound = 0; this.under = 0; this.pts = null; this.sent = new Map(); this.logT = 0; }
  // how far over its own sheet a stream wants to stand at a point of it (m), the flood being what it is
  over(p) {
    if (!p.hf && !p.hs) return 0; const A = floodAt(p.ri, p.ix), f = Math.min(1.4, A.fast + (p.bg || 0) * Math.max(0, A.bare - A.fast)), s = Math.min(1.2, A.slow);
    // (by what the weather makes: a wet day has a creek's flash at 0.3 and the swell at 0.1, and nothing goes over; a hard front on soaked
    // ground 0.6 to 0.9 and 0.2)
    return clamp(p.hf * 1.4 * smoothstep(0.28, 0.95, f) + p.hs * 1.2 * smoothstep(0.08, 0.5, s) - KEEPS, 0, MOST);
  }
  // metres down a stream to each of its points
  way(ri) { const r = W.rivers[ri]; if (!r.way) { const a = r.way = new Float32Array(r.length); for (let i = 1; i < r.length; i++) a[i] = a[i - 1] + Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z); } return r.way; }
  // the crest of a flash flood, let go some way up the stream from its point i and on its way down past it; k: how big (0..1)
  send(ri, i, k = 0.7) {
    const g = this.game, r = W.rivers[ri]; if (!r || g.sleeping || r[i].pool || (g.env.ice || 0) > 3) return false;
    const a = this.way(ri), last = this.sent.get(ri); if (last !== undefined && g.time - last < 240 || this.fronts.some((F) => F.ri === ri)) return false;
    const from = Math.max(0, a[i] - 380); if (a[i] - from < 60) return false; // (at the very head of it there is no above for it to come from)
    this.sent.set(ri, g.time); const base = Float32Array.from(r, (p) => this.over(p)); this.fronts.push({ ri, base, s: from, by: a[i], end: a[r.length - 1], k, amp: k * (0.55 + 0.6 * smoothstep(0.6, 5, r[i].w)), d: 1e9, said: 0 }); this.pts = null; return true;
  }
  // what a front makes of the stage at a point of its stream: before it the water as it was when it set out, behind it all there is and more
  crest(p, o) { for (const F of this.fronts) if (F.ri === p.ri) { const b = F.s - this.way(p.ri)[p.ix]; return b < 0 ? Math.min(o, F.base[p.ix]) : o + F.amp * Math.exp(-b / 90) * smoothstep(0, 5, b + 1); } return o; }

  update(dt) {
    const g = this.game, S = g.loose.S; this.t += dt; if (g.sleeping) return;
    for (const F of this.fronts) this.run(F, dt); this.fronts = this.fronts.filter((F) => !F.done);
    let near = 1e9; for (const F of this.fronts) if (F.amp > 0.1) near = Math.min(near, F.d); this.sound += (clamp(1 - near / 330, 0, 1) - this.sound) * Math.min(1, dt * 1.5);
    if (floodTop() < 0.05 && !this.fronts.length) { if (S.heads.length) S.heads = []; }
    else if ((this.stageT -= dt) <= 0) { this.stageT = this.fronts.length ? 0.15 : 0.5; this.stand(S); }
    S.wash = S.heads.length && S.free <= 0 ? 0.1 : 1; // (hours of it and not a dam's one minute: it cuts slower)
    // the streams' own water under it, a square or two at a time
    if (S.heads.length && S.list.length) for (let q = 0; q < 2; q++) { const T = S.list[this.turn = (this.turn + 1) % S.list.length]; if (T.L) g.loose.restage(T); }
    // (and squares you have left far behind given up, or walking down a flooded valley uses up all there can be)
    if (S.free <= 0 && (this.farT = (this.farT || 0) - dt) <= 0) { this.farT = 1; const P = g.player.pos; for (const T of S.list) { const [x, z] = S.mid(T); if (T.wet && Math.hypot(x - P.x, z - P.z) > 330) S.forget(T); } }
    this.timber(dt); this.you(dt);
  }
  // the crest comes on: faster on a steep bed, and the bigger it is
  run(F, dt) {
    const g = this.game, r = W.rivers[F.ri], a = this.way(F.ri), P = g.player.pos; let i = F.i || 0; while (i < r.length - 1 && a[i + 1] <= F.s) i++; F.i = i; const p = r[i];
    if (F.s < F.end) F.s += dt * clamp(3 + Math.sqrt(p.steep || 0) * 6 + F.amp, 3.2, 6.5); if (F.s > F.by + 40) F.amp *= Math.exp(-dt / 45); if (F.amp < 0.06) F.done = true;
    F.x = p.x; F.z = p.z; F.d = Math.hypot(p.x - P.x, p.z - P.z);
    if (F.d < 60 && !g.inUnder) g.shake = Math.max(g.shake || 0, 0.1 * F.amp * (1 - F.d / 60));
    if (!F.said && F.d < 95 && F.s < F.by && !g.inCave) { F.said = 1; g.toast('Here it comes: a wall of brown water and broken timber, filling the hollow from side to side!', true); g.audio?.crash?.(); }
    if (F.said === 1 && F.d < 25) { F.said = 2; g.tell?.('the crest of a flood went by you with whole trees in it.', 'flood'); g.learn?.('highwater'); }
  }
  // the points of the streams near you that the flood would have over their banks
  places() {
    const g = this.game, P = g.player.pos, R = g.settings.quality === 'low' ? 110 : 175, L = this.pts = []; this.px = P.x; this.pz = P.z;
    for (const r of W.rivers) for (let i = 0; i < r.length - 1; i++) { const p = r[i]; if (Math.abs(p.x - P.x) > R || Math.abs(p.z - P.z) > R || p.pool || p.fall || !p.hf && !p.hs) continue;
      const q = r[i + 1], l = Math.hypot(q.x - p.x, q.z - p.z); if (l < 0.01 || q.pool) continue; const dx = (q.x - p.x) / l, dz = (q.z - p.z) / l, n = Math.max(1, Math.round(l / STEP)), across = p.w > 5 ? [-0.6, -0.2, 0.2, 0.6] : p.w > 1.8 ? [-0.4, 0.4] : [0];
      for (let k = 0; k < n; k++) for (const c of across) { const t = k / n; L.push({ p, q, t, dx, dz, H: { x: p.x + (q.x - p.x) * t - dz * c * p.w, z: p.z + (q.z - p.z) * t + dx * c * p.w, level: 0, over: 0, rate: 0.1, u: 0, v: 0, T: null, k: 0 } }); } }
  }
  stand(S) {
    const P = this.game.player.pos; if (!this.pts || Math.hypot(P.x - this.px, P.z - this.pz) > 25) this.places();
    const H = [], known = new Map(), at = (p) => { let v = known.get(p); if (v === undefined) { const o = this.crest(p, this.over(p)); known.set(p, v = [p.lvl + riseOf(p) + o, o]); } return v; };
    for (const e of this.pts) { const a = at(e.p), b = at(e.q), h = e.H, o = a[1] + (b[1] - a[1]) * e.t; h.over = o; if (o < 0.03 && !h.T) continue; h.level = a[0] + (b[0] - a[0]) * e.t; h.rate = this.fronts.some((F) => F.ri === e.p.ri) ? 0.9 : 0.1; const v = clamp(1 + Math.sqrt(Math.max(0, e.p.steep || 0)) * 8, 1, 4); h.u = e.dx * v; h.v = e.dz * v; H.push(h); }
    S.heads = H;
  }

  // ---- what it carries
  shapes() {
    if (this.geos) return this.geos; const rnd = mulberry32(41), bark = [0.3, 0.24, 0.18], pale = [0.52, 0.47, 0.4], cyl = (r0, r1, l, c, m, n = 7) => prep(new THREE.CylinderGeometry(r0, r1, l, n), c, m), H = Math.PI / 2;
    const make = (P, L, R, mass) => { const geo = merge(P); P.forEach((q) => q.dispose()); return { geo, L, R, mass }; };
    const stubs = (P, L, R, n) => { for (let k = 0; k < n; k++) { const l = 0.4 + rnd() * 0.9, a = rnd() * 6.28; P.push(cyl(0.02, 0.05, l, bark, M(Math.sin(a) * (R + l * 0.35), Math.cos(a) * (R + l * 0.35), (rnd() - 0.5) * L * 0.8, 0, 0, -a), 4)); } return P; };
    const tree = [cyl(0.13, 0.26, 8.5, bark, M(0, 0, 0, H, 0, 0), 8)]; stubs(tree, 8, 0.2, 9); for (let k = 0; k < 9; k++) { const a = k / 9 * 6.28; tree.push(cyl(0.02, 0.08, 1.1, [0.36, 0.27, 0.19], M(Math.sin(a) * 0.5, Math.cos(a) * 0.5, -4.3, 0, 0, -a), 4)); }
    const mat = []; for (let k = 0; k < 16; k++) mat.push(cyl(0.015, 0.03, 0.8 + rnd() * 1.4, rnd() < 0.4 ? pale : bark, M((rnd() - 0.5) * 1.1, (rnd() - 0.5) * 0.2, (rnd() - 0.5) * 1.1, H + (rnd() - 0.5) * 0.4, rnd() * 6.28, 0), 4));
    return this.geos = [make(stubs([cyl(0.15, 0.2, 4.2, bark, M(0, 0, 0, H, 0, 0), 8)], 4, 0.17, 4), 4.2, 0.2, 260), make(tree, 8.5, 0.28, 800), make([prep(new THREE.BoxGeometry(0.26, 0.05, 3.2), pale, null)], 3.2, 0.12, 22), make(mat, 1.4, 0.3, 15)];
  }
  timber(dt) {
    const g = this.game, P = g.player.pos, L = this.logs;
    if ((this.logT -= dt) < 0) { this.logT = 0.4; const A = this.pts && floodTop() > 0.3 ? this.stock() : null; if (A) this.launch(A); }
    for (const l of L) this.float(l, dt, P); if (L.some((l) => l.done)) this.logs = L.filter((l) => !l.done || (g.scene.remove(l.mesh), false));
  }
  // where there is water enough for it, somewhere up the stream from you
  stock() { const P = this.game.player.pos, C = this.pts.filter((e) => e.H.over > 0.15 && e.p.w > 0.7 && ((d) => d > 45 && d < SEES)(Math.hypot(e.H.x - P.x, e.H.z - P.z))); if (!C.length) return null; let o = 0; for (const e of C) o += e.H.over; o /= C.length; return this.logs.length < Math.min(this.game.settings.quality === 'low' ? 9 : 24, 4 + o * 22) ? C : null; }
  launch(C) {
    // (behind a crest there is more of it than anywhere)
    let e = C[Math.floor(Math.random() * C.length)]; const F = this.fronts[0]; if (F) { const B = C.filter((q) => q.p.ri === F.ri && F.s - this.way(F.ri)[q.p.ix] > 0 && F.s - this.way(F.ri)[q.p.ix] < 30); if (B.length) e = B[Math.floor(Math.random() * B.length)]; }
    const G = this.shapes(), r = Math.random(), s = G[e.p.w > 2 && r < 0.22 ? 1 : r < 0.55 ? 0 : r < 0.75 ? 2 : 3], h = e.H, w = waterNear(h.x, h.z); if (!w || w.level - groundAt(h.x, h.z) < s.R + 0.25) return;
    const m = new THREE.Mesh(s.geo, MATS.build); m.castShadow = true; m.receiveShadow = true; this.game.scene.add(m);
    this.logs.push({ s, mesh: m, x: h.x, z: h.z, y: w.level - 1.2, vx: e.dx, vz: e.dz, yaw: Math.atan2(e.dx, e.dz) + (Math.random() - 0.5), turn: (Math.random() - 0.5) * 0.5, roll: Math.random() * 6, t: Math.random() * 9, still: 0, hit: 0 });
  }
  float(l, dt, P) {
    const g = this.game, s = l.s, w = waterNear(l.x, l.z), y = groundAt(l.x, l.z), far = Math.hypot(l.x - P.x, l.z - P.z); l.t += dt; l.hit -= dt;
    if (far > SEES + 25) { l.done = true; return; }
    const afloat = w && w.level - y > s.R * 0.7;
    if (afloat) {
      const f = Math.hypot(w.fx, w.fz) || 1, v = w.vel ?? 0.3, k = Math.min(1, dt * 1.4); l.vx += (w.fx / f * v - l.vx) * k; l.vz += (w.fz / f * v - l.vz) * k; l.still = v < 0.15 ? l.still + dt : 0;
      l.y += (w.level - s.R * 0.35 - l.y) * Math.min(1, dt * 1.6); // (it turns, working round to lie along the current)
      let a = Math.atan2(l.vx, l.vz) - l.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); if (Math.abs(a) > Math.PI / 2) a -= Math.sign(a) * Math.PI; l.yaw += (a * 0.35 * Math.min(1, v) + l.turn * Math.min(1, v * 0.5)) * dt; l.roll += dt * v * 0.25;
    } else { const k = Math.exp(-dt * 3); l.vx *= k; l.vz *= k; l.y += (y + s.R * 0.8 - l.y) * Math.min(1, dt * 2); l.still += dt; }
    if (l.still > 40 && far > 60) { l.done = true; return; } // (stranded, and out of your sight: the drift a flood leaves is world/aftermath.js's)
    const nx = l.x + l.vx * dt, nz = l.z + l.vz * dt, v = Math.hypot(l.vx, l.vz);
    const c = v > 0.1 ? resolveCircle(g.colliders, nx, nz, Math.max(0.3, s.R), l.y - 0.4) : null;
    if (c && Math.hypot(c.x - nx, c.z - nz) > 0.01 && Number.isFinite(c.x + c.z)) {
      const mx = c.x - nx, mz = c.z - nz, ml = Math.hypot(mx, mz), into = -(l.vx * mx + l.vz * mz) / ml;
      if (into > 0) { l.vx += mx / ml * into * 1.2; l.vz += mz / ml * into * 1.2; l.turn = clamp(l.turn + (Math.random() - 0.5) * into, -1, 1);
        if (into > 1 && l.hit <= 0 && s.mass > 100) { l.hit = 2.5; if (far < 45) g.audio?.thunk?.(); g.structures.hit({ p: _p.set(nx, l.y + 0.2, nz).clone(), dir: _d.set(l.vx, 0, l.vz).normalize().clone(), energy: 0.5 * s.mass * into * into, radius: 1.1, cause: 'flood' }); } }
      l.x = c.x; l.z = c.z;
    } else { l.x = nx; l.z = nz; }
    const m = l.mesh; m.position.set(l.x, l.y + Math.sin(l.t * 1.7) * 0.05 * Math.min(1, v), l.z); m.quaternion.setFromAxisAngle(up, l.yaw); m.rotateX(Math.sin(l.t * 1.1) * 0.05 * Math.min(1, v)); if (s.mass > 100) m.rotateZ(l.roll);
  }

  // ---- and you in it
  you(dt) {
    const g = this.game, P = g.player; P.log = null; if (g.fly || P.dead || g.inUnder) { this.under = 0; return; }
    const at = P.pos, b = g.riding === g.boat && g.boat?.aboard, w = this.logs.length || P.swimming ? g.waterHere(at.x, at.z, at.y) : null, deep = w ? w.level - groundAt(at.x, at.z) : 0;
    const wet = b || w && deep > 0.35 && at.y < w.level - 0.2, f = w ? Math.hypot(w.fx, w.fz) || 1 : 1, cx = w ? w.fx / f * (P.drift || 0) : 0, cz = w ? w.fz / f * (P.drift || 0) : 0;
    if (wet) for (const l of this.logs) {
      if (l.s.mass < 100) continue; const ax = Math.sin(l.yaw), az = Math.cos(l.yaw), dx = at.x - l.x, dz = at.z - l.z, u = clamp(dx * ax + dz * az, -l.s.L / 2, l.s.L / 2), ox = dx - ax * u, oz = dz - az * u, d = Math.hypot(ox, oz); if (d > (b ? 1.1 : 0.9) + l.s.R) continue;
      // (how fast it is coming at you, not how fast you both go)
      const mx = b ? b.ax || 0 : P.vel.x + cx, mz = b ? b.az || 0 : P.vel.z + cz, rx = l.vx - mx, rz = l.vz - mz, v = d > 0.05 ? Math.max(0, (rx * ox + rz * oz) / d) : Math.hypot(rx, rz);
      if (l.hit <= 0 && v > 0.9 && (b || Math.abs(l.y - w.level) < 0.8)) { // (one just come up out of nowhere, deep under, is not there yet)
        l.hit = 3; g.moment?.('flood'); const k = Math.min(1, l.s.mass / 500);
        if (b) { g.boat.blow(b, 0.06 + v * 0.09 * k, 'A drift log rams her.'); return; }
        P.vel.x += rx * 0.8; P.vel.z += rz * 0.8; g.shake = Math.max(g.shake || 0, 0.35); g.audio?.thud?.(); g.audio?.splash?.(); P.stats.stamina = Math.max(0, P.stats.stamina - 15); P.hurt(Math.min(26, 3 + v * 6 * (0.6 + k * 0.6)), 'drift');
        g.toast('A drift log takes you across the ribs.', true); g.learn?.('driftlog'); return;
      }
      if (P.swimming && !b && !P.pin) P.log = l;
    }
    if (P.log) { if (!this.heldT || g.time - this.heldT > 40) { this.heldT = g.time; g.toast('You get an arm over a drift log. It bears you up.'); g.learn?.('driftlog'); } }
    // fast, deep and broken: it takes you under and lets you up again when it likes
    const v = P.swimming && !P.pin && !P.log && w?.flood ? w.vel ?? 0 : 0;
    this.under = v > 1.8 ? this.under + dt * (v - 1.5) * 0.16 : Math.max(0, this.under - dt * 0.3);
    if (this.under > 1) { this.under = 0; g.shake = Math.max(g.shake || 0, 0.4); g.audio?.splash?.(); P.stats.stamina = Math.max(0, P.stats.stamina - 16); P.hurt(P.stats.stamina > 0 ? 3 : 9, 'drown'); if (!this.dunkT || g.time - this.dunkT > 25) { this.dunkT = g.time; g.toast('The flood rolls you under. Swim across it, not against it!', true); } }
  }
  // asleep where the river has come to: true words for it, or null
  sleepTick() {
    const g = this.game, P = g.player.pos; g.loose.S.heads = []; this.fronts = []; this.sound = 0; for (const l of this.logs) g.scene.remove(l.mesh); this.logs = []; if (floodTop() < 0.2 || g.inCave) return null;
    if (!this.pts || Math.hypot(P.x - this.px, P.z - this.pz) > 0.5) this.places(); // (the ground between is looked at once, and kept with them)
    // (the nearest reaches first: any of them that stands over your bed with no higher ground between)
    const C = []; for (const e of this.pts) { const d = Math.hypot(e.p.x - P.x, e.p.z - P.z); if (e.t || d > 90) continue; const o = this.over(e.p), L = e.p.lvl + riseOf(e.p) + o * 0.9; if (o > 0.05 && L > P.y + 0.06) C.push([d, L, e]); }
    C.sort((p, q) => p[0] - q[0]); if (!C.slice(0, 24).some(([, L, e]) => (e.crest ??= bankCrest(P.x, P.z, e.p.x, e.p.z, e.p.w, e.p.lvl)) < L)) return null;
    g.player.wet = Math.max(g.player.wet, 0.7); this.stageT = 0; g.tell?.('the river came up in the night and into your blankets.', 'flood'); g.learn?.('highwater');
    return 'You wake in cold water. The river has come up over its banks and into your bed: get to high ground!';
  }
}
