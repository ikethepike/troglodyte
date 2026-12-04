// The forest changes while you are in it.
//   Storms: in a strong wind a tree goes over now and then: a dead one most often, a big one in the open
//   sometimes. It cracks, leans, falls downwind, and stays down: lying along the slope with its root plate
//   torn up on edge, its leaves browning over the next days.
//   Floods: when a big flood goes down it leaves its mark: a wrack line of drift (sticks, leaves, dead
//   grass) along the highest reach of the water, and logjams stranded on the bars inside the bends.
// Both are kept with the save and laid back over the chunks whenever they load (chunks.js applies them
// as each chunk becomes ready, the way wildfire scars are).
import * as THREE from 'three';
import { W, waterAt, groundAt, nearestWaterDist } from './worldgen.js';
import { TREES, MAT_OF } from './floraDefs.js';
import { MATS, G } from '../render/materials.js';
import { CHUNK } from './worldgen.js';
import { mulberry32, clamp, smoothstep } from '../util/noise.js';

const DEAD = new Set(['snag', 'chestnut']);
const hashf = (a, b, c = 0) => { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); };
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _t = new THREE.Matrix4(), _ti = new THREE.Matrix4(), _ax = new THREE.Vector3();

export class Aftermath {
  constructor(game) {
    this.game = game;
    this.fallen = [];   // { cx, cz, t, i, x, z, y, fx, fz, th, day }: trees blown down
    this.floods = [];   // { id, fast, slow, day }: big floods that have gone down
    this.live = new Map(); // key -> { mesh, plate, cols } for the fallen trees in loaded chunks
    this.anim = [];     // trees falling right now
    this.stormT = 20; this.peak = null; this.pollT = 0;
    // a root plate: a disc of soil and roots torn out of the ground, in the tree's own frame
    const g = new THREE.CylinderGeometry(1.3, 1.1, 0.45, 10, 1);
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + (hashf(p.getX(i) * 3, p.getZ(i) * 3) - 0.5) * 0.35; p.setXYZ(i, p.getX(i) * k, p.getY(i) - 0.1, p.getZ(i) * k); }
    const n = p.count, col = new Float32Array(n * 3); for (let i = 0; i < n; i++) { col[i * 3] = 0.34; col[i * 3 + 1] = 0.26; col[i * 3 + 2] = 0.18; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    this.plateGeo = g;
  }
  reset() { for (const k of [...this.live.keys()]) this.drop(k); this.fallen = []; this.floods = []; this.anim = []; this.peak = null; }
  toJSON() { return { fallen: this.fallen, floods: this.floods }; }
  fromJSON(d) { this.reset(); if (!d) return; this.fallen = d.fallen || []; this.floods = d.floods || []; }

  update(dt) {
    const g = this.game, env = g.env;
    // ---- wind: the stronger the gusts, the more often something comes down near you
    const wind = (env.weather.wind || 0) + (env.weather.storm || 0) * 0.8;
    if (wind > 0.75) {
      this.stormT -= dt * (wind - 0.6) * 1.6;
      if (this.stormT <= 0) { this.stormT = 30 + Math.random() * 60; this.blowDown(); }
    }
    for (const A of this.anim) this.fall(A, dt);
    this.anim = this.anim.filter((A) => !A.done);
    // ---- floods: the stage at its crest; once it has fallen back by half, the flood has left its mark
    const F = W.flood, stage = (F.fast || 0) + (F.slow || 0) * 0.8;
    if (stage > 0.6 && (!this.peak || stage > this.peak.stage)) this.peak = { stage, fast: F.fast || 0, slow: F.slow || 0 };
    if (this.peak && stage < this.peak.stage * 0.5) {
      this.floods.push({ id: (this.floods.at(-1)?.id || 0) + 1, fast: this.peak.fast, slow: this.peak.slow, day: env.day });
      if (this.floods.length > 3) this.floods.shift(); // (later floods wash the older drift away)
      this.peak = null;
      for (const c of g.chunks.chunks.values()) if (c.state === 'ready') { c.floodsDone = null; this.applyChunk(c); }
      if (nearestWaterDist(g.player.pos.x, g.player.pos.z) < 80) g.toast?.('The water is going down. Drift hangs in the brush along the high-water line.');
    }
    // ---- keep the fallen trees drawn where their chunks are loaded
    if ((this.pollT -= dt) <= 0) {
      this.pollT = 0.5;
      for (const [k, L] of this.live) { const c = g.chunks.chunks.get(L.ck); if (!c || c.state !== 'ready') this.drop(k); }
      const day = env.day + env.time;
      for (const L of this.live.values()) if (L.mesh.instanceColor && !L.dying) { const age = clamp((day - L.ev.day) / 3, 0, 1); L.mesh.instanceColor.setXYZ(0, 1 + age * 0.35, 1 - age * 0.12, 1 - age * 0.45); L.mesh.instanceColor.needsUpdate = true; } // (the crown browning as it dies)
    }
  }

  // ------------------------------------------------------------------ storms
  // (pick: a given tree { c, t, i, x, z, y }; dir: [fx, fz] to fall toward — tools/film.mjs)
  blowDown(pick = null, dir = null) {
    const g = this.game, P = g.player.pos, cam = g.camera, wv = g.windVec, wl = Math.hypot(wv.x, wv.z) || 1;
    const fwd = new THREE.Vector3(); cam.getWorldDirection(fwd);
    let best = pick, bs = pick ? 1 : -1;
    const wfx = wv.x / wl, wfz = wv.z / wl;
    if (!pick) for (const c of g.chunks.chunks.values()) {
      if (c.state !== 'ready' || !c.data?.inst) continue;
      for (const t of TREES) {
        const it = c.data.inst[t]; if (!it) continue;
        for (let i = 0; i < it.m.length / 16; i++) {
          const o = i * 16; if (it.m[o + 15] === 0) continue;
          const x = it.m[o + 12], z = it.m[o + 14], dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz);
          if (d < 22 || d > 90) continue;
          const seen = (dx * fwd.x + dz * fwd.z) / d, sc = Math.hypot(it.m[o], it.m[o + 2]);
          // (a dead stem or a big tree catches it; one you are looking toward, so you see it go)
          let s = (DEAD.has(t) ? 3 : sc > 1.1 ? 1.2 : 0.4) * (0.6 + Math.max(0, seen)) * Math.random();
          // (a tree over a house: the old ones were left standing too near, and a storm finds them)
          const L = 9 * sc; let over = false; g.structures?.near(x + wfx * L / 2, z + wfz * L / 2, L / 2, () => { over = true; }); if (over) s *= 4;
          if (s > bs) { bs = s; best = { c, t, i, x, z, y: it.m[o + 13] }; }
        }
      }
    }
    if (!best) return;
    const a = Math.atan2(wv.z / wl, wv.x / wl) + (Math.random() - 0.5) * 0.8, fx = dir ? dir[0] : Math.cos(a), fz = dir ? dir[1] : Math.sin(a);
    const ev = { cx: best.c.cx, cz: best.c.cz, t: best.t, i: best.i, x: best.x, z: best.z, y: best.y, fx, fz, th: this.restAngle(best, fx, fz), day: g.env.day + g.env.time };
    this.fallen.push(ev);
    const L = this.place(best.c, ev, 0.04);
    if (L) this.anim.push({ L, ev, t: 0, th: 0.04 });
    g.audio?.creak?.();
  }
  // how far over it goes: till the trunk lies on the ground along the fall line (a tree falling downhill goes past level)
  restAngle(T, fx, fz) {
    const L = 8, h0 = groundAt(T.x, T.z), h1 = groundAt(T.x + fx * L, T.z + fz * L);
    return clamp(Math.PI / 2 + Math.atan2(h0 - h1, L) + 0.04, 1.15, 1.95);
  }
  fall(A, dt) {
    // slow to start, then fast: a toppling stem; a small rebound when the crown hits
    A.t += dt;
    const T = 2.4 + (A.ev.th - 1.5) * 0.6, th0 = A.th;
    if (A.t < T) A.th = 0.04 + (A.ev.th - 0.04) * (A.t / T) ** 2.2;
    if (A.t < T && this.strike(A, th0, A.th, dt)) { A.t = T; } // (it came down on a building that held it)
    else { const k = A.t - T; A.th = A.ev.th - Math.exp(-k * 6) * Math.sin(k * 14) * 0.05; if (!A.hit) { A.hit = true; this.game.audio?.thud?.(); } if (k > 1.2) { A.th = A.ev.th; A.done = true; } }
    this.pose(A.L, A.ev, A.th);
  }

  // A falling trunk against the buildings it comes down on (game/structures.js): what it passes through this
  // step takes the blow, the nearer the crown the harder; what is too strong for it stops it, and the tree
  // lies on it, leaning, from then on.
  strike(A, th0, th1, dt) {
    const g = this.game, ev = A.ev, sc = Math.hypot(A.L.orig[0], A.L.orig[2]), H = 9 * sc, y0 = groundAt(ev.x, ev.z);
    if (!g.structures) return false;
    let near = false; g.structures.near(ev.x + ev.fx * H / 2, ev.z + ev.fz * H / 2, H / 2 + 2, () => { near = true; }); if (!near) return false;
    const w = (th1 - th0) / Math.max(1e-3, dt), mass = 900 * sc * sc * sc;
    const at = (th, f) => new THREE.Vector3(ev.x + ev.fx * Math.sin(th) * H * f, y0 + Math.cos(th) * H * f, ev.z + ev.fz * Math.sin(th) * H * f);
    let stopped = false;
    for (const f of [0.35, 0.55, 0.75, 0.95]) {
      const v = w * H * f, E = 0.5 * mass * v * v * 0.3;
      const out = g.structures.sweep({ a: at(th1, f - 0.2), b: at(th1, f), radius: 0.28 * sc + 0.1, energy: E, dir: new THREE.Vector3(ev.fx, -1, ev.fz), cause: 'tree' });
      if (out.length && !A.struck) { A.struck = true; g.tell?.('a tree came down across an old house in the storm.', 'tree'); g.moment?.('collapse'); }
      if (out.stopped) stopped = true;
    }
    if (stopped) { ev.th = th1; A.th = th1; return true; }
    return false;
  }
  // the tree's model, standing in for its instance (which is hidden), turned over about its foot
  place(c, ev, th) {
    const g = this.game, it = c.data.inst[ev.t], o = ev.i * 16, key = `${ev.cx},${ev.cz},${ev.t},${ev.i}`;
    if (!it || this.live.has(key)) return this.live.get(key);
    const F = g.chunks.flora, winter = g.season === 'winter', geo = winter && F.bare0[ev.t] ? F.bare0[ev.t] : F.near[ev.t];
    if (!geo) return null;
    const orig = it.m.slice(o, o + 16);
    // hide the standing tree, and take away what stood with it (its trunk's collider, its limbs)
    it.m.fill(0, o, o + 16); g.chunks.dirty(c);
    for (const col of [...c.colliders]) if (col.kind === 0 && !col.box && Math.hypot(col.x - ev.x, col.z - ev.z) < 0.25) { g.colliders.remove(col); c.colliders.splice(c.colliders.indexOf(col), 1); }
    for (const col of c.limbCols || []) if (col.mat === it.m && col.mo === o) { g.colliders.remove(col); col.r = 0; }
    const mk = (gm, mat) => {
      const m = new THREE.InstancedMesh(gm, mat, 1);
      m.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(16), 16);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3);
      m.frustumCulled = false; m.matrixAutoUpdate = false;
      g.scene.add(m);
      return m;
    };
    const L = { ck: g.chunks.key(ev.cx, ev.cz), ev, orig, mesh: mk(geo, MATS[MAT_OF[ev.t]] || MATS.tree), plate: mk(this.plateGeo, MATS.static), cols: [] };
    this.live.set(key, L);
    this.pose(L, ev, th);
    return L;
  }
  pose(L, ev, th) {
    // pivot at the foot of the trunk; turning about the horizontal axis square to the fall
    const o = L.orig, y0 = groundAt(ev.x, ev.z);
    _ax.set(ev.fz, 0, -ev.fx); // (right-handed: turning by +th about it tips +y over toward (fx, fz))
    _r.makeRotationAxis(_ax, th);
    _t.makeTranslation(ev.x, y0, ev.z); _ti.makeTranslation(-ev.x, -y0, -ev.z);
    _m.fromArray(o); _m.elements[3] = _m.elements[7] = _m.elements[11] = 0; _m.elements[15] = 1;
    _m.premultiply(_ti).premultiply(_r).premultiply(_t);
    const a = L.mesh.instanceMatrix.array; _m.toArray(a);
    a[3] = G.uTime.value - 10; a[7] = o[7]; a[11] = 0; // (fully drawn: no pop-in)
    L.mesh.instanceMatrix.needsUpdate = true;
    // the root plate: torn up on edge at the foot, rising with the fall
    const sc = Math.hypot(o[0], o[2]);
    _m.makeScale(sc, sc, sc); _m.premultiply(_r); _m.premultiply(_t);
    const b = L.plate.instanceMatrix.array; _m.toArray(b); b[3] = G.uTime.value - 10; b[7] = 0.5; b[11] = 0;
    L.plate.instanceMatrix.needsUpdate = true;
    // lying down: you climb over the trunk (colliders along it, low)
    if (th >= ev.th - 0.01 && !L.cols.length) {
      const len = 9 * sc;
      for (let s = 1.5; s < len; s += 1.2) { const x = ev.x + ev.fx * s, z = ev.fz * s + ev.z, gy = groundAt(x, z); const c = { x, z, r: 0.45 * sc, kind: 0, y0: gy - 1, y1: gy + 0.6 * sc, nat: true }; this.game.colliders.insert(c); L.cols.push(c); }
    }
  }
  drop(key) {
    const L = this.live.get(key); if (!L) return;
    for (const m of [L.mesh, L.plate]) { this.game.scene.remove(m); m.dispose(); }
    for (const c of L.cols) this.game.colliders.remove(c);
    this.live.delete(key);
  }

  // ------------------------------------------------------------------ a chunk loads: lay its history back on
  applyChunk(c) {
    for (const ev of this.fallen) if (ev.cx === c.cx && ev.cz === c.cz) this.place(c, ev, ev.th);
    if (this.floods.length) this.floodDrift(c);
  }
  // The drift a flood left: along each stream through the chunk, out from the bank to where the water
  // stood at the crest of the flood (waterAt with that flood's stage), a wrack line laid along the flow;
  // and on the bars inside the bends of the smaller streams, now and then a logjam.
  floodDrift(c) {
    const done = c.floodsDone || (c.floodsDone = new Set());
    const todo = this.floods.filter((f) => !done.has(f.id));
    if (!todo.length) return;
    const x0 = c.cx * CHUNK, z0 = c.cz * CHUNK, add = { wrack: [], logjam: [] }, cols = [], jams = [];
    const save = W.flood;
    for (const f of todo) {
      done.add(f.id);
      W.flood = { fast: f.fast, slow: f.slow };
      W.rivers.forEach((r, ri) => {
        for (let i = 2; i < r.length - 2; i += 3) {
          const p = r[i];
          if (p.x < x0 || p.x >= x0 + CHUNK || p.z < z0 || p.z >= z0 + CHUNK || p.pool || p.fall || p.w < 0.7) continue;
          const q = r[i + 1], ux = q.x - p.x, uz = q.z - p.z, ul = Math.hypot(ux, uz) || 1, tx = ux / ul, tz = uz / ul;
          for (const sd of [-1, 1]) {
            if (hashf(ri, i, sd + f.id) < 0.25) continue;
            // out from the bank: the last place the crest reached
            let edge = -1;
            const wet = (o) => !!waterAt(p.x - tz * o * sd, p.z + tx * o * sd);
            for (let o = p.w + 0.5; o < p.w + 60; o += 2.5) if (!wet(o)) { let a = o - 2.5, b = o; for (let k = 0; k < 4; k++) { const m = (a + b) / 2; if (wet(m)) a = m; else b = m; } edge = a; break; }
            if (edge < p.w + 1) continue; // (it never came out of its banks here)
            const x = p.x - tz * edge * sd, z = p.z + tx * edge * sd;
            if (x < x0 || x >= x0 + CHUNK || z < z0 || z >= z0 + CHUNK) continue;
            const yaw = Math.atan2(-tz, tx) + (hashf(i, ri, 3) - 0.5) * 0.5, s = 0.8 + hashf(x, z) * 0.5;
            add.wrack.push(x, groundAt(x, z) - 0.02, z, yaw, s, 1, 1);
          }
          // a logjam stranded on the bar of a bend (smaller streams; a few to a kilometre)
          if (p.w > 1.0 && p.w < 7 && Math.abs(p.curv || 0) > 0.15 && hashf(ri * 7, i, f.id) < 0.1 * Math.min(1.5, f.fast + f.slow)) {
            jams.push([p, tx, tz, Math.sign(p.curv || 1)]);
          }
        }
      });
    }
    W.flood = save;
    // (stranded on the bar: dry ground now the water is down)
    for (const [p, tx, tz, sd] of jams) {
      // out across the inside of the bend to the first dry ground (the bar's head), and a little beyond
      let o = p.w; while (o < p.w + 18 && waterAt(p.x - tz * o * sd, p.z + tx * o * sd)) o += 0.5;
      if (o >= p.w + 18) continue;
      o += 1.6;
      const x = p.x - tz * o * sd, z = p.z + tx * o * sd;
      if (x < x0 || x >= x0 + CHUNK || z < z0 || z >= z0 + CHUNK || waterAt(x, z)) continue;
      add.logjam.push(x, groundAt(x, z) - 0.15, z, Math.atan2(-tz, tx) + (hashf(x, z, 9) - 0.5) * 0.6, 0.8 + hashf(z, x) * 0.4, 1, 1);
      for (let k = -2; k <= 2; k++) cols.push({ x: x + tx * k * 1.2, z: z + tz * k * 1.2, r: 0.9, kind: 0, y0: groundAt(x, z) - 1, y1: groundAt(x, z) + 1.0, nat: true });
    }
    let any = false;
    for (const t of ['wrack', 'logjam']) {
      const L = add[t]; if (!L.length) continue;
      const it = c.data.inst[t] || { m: new Float32Array(0), c: new Float32Array(0) }, n = L.length / 7;
      const m = new Float32Array(it.m.length + n * 16), col = new Float32Array(it.c.length + n * 3);
      m.set(it.m); col.set(it.c);
      for (let k = 0; k < n; k++) {
        const [x, y, z, yaw, s] = L.slice(k * 7, k * 7 + 5), cc = Math.cos(yaw), ss = Math.sin(yaw), o = it.m.length + k * 16;
        m.set([cc * s, 0, -ss * s, 0, 0, s, 0, 0, ss * s, 0, cc * s, 0, x, y, z, 1], o);
        col.set([1, 1, 1], it.c.length + k * 3);
      }
      c.data.inst[t] = { m, c: col };
      any = true;
    }
    for (const o of cols) { this.game.colliders.insert(o); c.colliders.push(o); }
    if (any && c.detail) this.game.chunks.dropDetail(c); // (drawn again with the drift in it)
  }
}
