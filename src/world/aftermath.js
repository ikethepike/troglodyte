// The forest changes while you are in it.
//   Storms: in a strong wind a tree goes over now and then: a dead one most often, a big one in the open
//   sometimes. It cracks, leans, falls downwind, and stays down: lying along the slope with its root plate
//   torn up on edge, its leaves browning over the next days.
//   Floods: when a big flood goes down it leaves its mark: a wrack line of drift (sticks, leaves, dead
//   grass) along the highest reach of the water, and logjams stranded on the bars inside the bends.
// Both are kept with the save and laid back over the chunks whenever they load (chunks.js applies them
// as each chunk becomes ready, the way wildfire scars are).
import * as THREE from 'three';
import { segObb } from './structure/obb.js';
import { W, waterAt, groundAt, nearestWaterDist, setLocal, riverRaw } from './worldgen.js';
import { settle } from './settle.js';
import { TREES, MAT_OF, TRUNK_R } from './floraDefs.js';
import { MATS, DEPTH, G } from '../render/materials.js';
import { TreeCut } from './treecut.js';
import { rockTop, solidOf, trunkSolid, fileTop } from './rocktops.js';
import { CHUNK } from './worldgen.js';
import { mulberry32, clamp, smoothstep } from '../util/noise.js';

const DEAD = new Set(['snag', 'chestnut']);
const hashf = (a, b, c = 0) => { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); };
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _t = new THREE.Matrix4(), _ti = new THREE.Matrix4(), _ax = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _lie = new Float32Array(16);

// a standing tree taken out of its chunk: the instance hidden, and what stood with it (its trunk's collider, its limbs)
export function unstand(g, c, it, o, x, z) {
  it.m.fill(0, o, o + 16); g.chunks.dirty(c);
  for (const col of [...c.colliders]) if (col.kind === 0 && !col.box && Math.hypot(col.x - x, col.z - z) < 0.25) { g.colliders.remove(col); c.colliders.splice(c.colliders.indexOf(col), 1); }
  for (const col of c.limbCols || []) if (col.mat === it.m && col.mo === o) { g.colliders.remove(col); col.r = 0; }
  c.interact = (c.interact || []).filter((q) => { if (!['bark', 'resin', 'deadwood'].includes(q.kind) || Math.hypot(q.x - x, q.z - z) > 0.05) return true; g.interactables.remove(q); return false; }); // (and what could be peeled or broken off it standing)
}

export class Aftermath {
  constructor(game) {
    this.game = game;
    this.fallen = [];   // { cx, cz, t, i, x, z, y, fx, fz, th, day }: trees blown down
    this.floods = [];   // { id, day, fast, slow, n: [[stream, [section, flash, swell, let go] ...] ...] }: big floods that have gone down, and how high each creek stood in them
    this.cleared = [];  // [cx, cz, type, index]: brush cut out of the way (game/tools.js)
    this.live = new Map(); // key -> { mesh, plate, cols } for the fallen trees in loaded chunks
    this.anim = [];     // trees falling right now
    this.stormT = 20; this.crest = new Map(); this.low = new Map(); this.ebb = []; this.ebbT = 0; this.pollT = 0; this.crestT = 0;
  }
  reset() { for (const k of [...this.live.keys()]) this.drop(k); this.fallen = []; this.floods = []; this.cleared = []; this.leaning = []; this.anim = []; this.crest.clear(); this.low.clear(); this.ebb = []; }
  toJSON() { return { fallen: this.fallen, floods: this.floods, cleared: this.cleared }; }
  fromJSON(d) { this.reset(); if (!d) return; this.fallen = d.fallen || []; this.floods = d.floods || []; this.cleared = d.cleared || []; }

  update(dt) {
    const g = this.game, env = g.env;
    // ---- wind: the stronger the gusts, the more often something comes down near you
    const wind = (env.weather.wind || 0) + (env.weather.storm || 0) * 0.8;
    if (wind > 0.75) {
      this.stormT -= dt * (wind - 0.6) * 1.6;
      if (this.stormT <= 0) { this.stormT = 30 + Math.random() * 60; this.blowDown(); }
    }
    // a tree lying on a house goes on down when what held it gives way
    if (this.leaning?.length) for (const A of [...this.leaning]) if (A.heldBy.some((m) => m.state !== 0)) {
      this.leaning.splice(this.leaning.indexOf(A), 1);
      A.done = false; A.rest = false; A.stopped = false; A.heldBy = null; A.w = 0.08; A.ev.th = A.thGround; this.anim.push(A);
    }
    for (const A of this.anim) this.fall(A, dt);
    this.anim = this.anim.filter((A) => !A.done);
    if (this.driftQ?.length) { const c = this.driftQ.pop(); if (c.state === 'ready' && g.chunks.chunks.get(g.chunks.key(c.cx, c.cz)) === c) { c.floodsDone = null; this.applyChunk(c); } }
    // ---- floods: each creek's stage at its crest, reach by reach (a storm brings up one and not the next); once all of it that was up
    // has fallen back by half, the flood has left its mark there
    if ((this.crestT -= dt) <= 0) { this.crestT = 0.4; this.crests(); }
    if (this.ebb.length && ((this.ebbT -= dt) <= 0 || !this.crest.size)) {
      const n = this.ebb; this.ebb = []; let fast = 0, slow = 0; for (const [, L] of n) for (const q of L) { fast = Math.max(fast, q[1]); slow = Math.max(slow, q[2]); }
      this.floods.push({ id: (this.floods.at(-1)?.id || 0) + 1, day: env.day, fast, slow, n });
      // (later floods wash the older drift away: three to a creek)
      const got = new Map(); for (let k = this.floods.length - 1; k >= 0; k--) { const f = this.floods[k]; if (!f.n) { if (this.floods.length - k > 3) this.floods.splice(k, 1); continue; } f.n = f.n.filter(([ri]) => { const c = (got.get(ri) || 0) + 1; got.set(ri, c); return c <= 3; }); if (!f.n.length) this.floods.splice(k, 1); }
      // (the drift laid chunk by chunk over the next frames, the nearest first: each is a good deal of searching
      // out from the banks for where the crest reached, too much for all the loaded ground in one frame)
      const P = g.player.pos; this.driftQ = [...g.chunks.chunks.values()].filter((c) => c.state === 'ready').sort((a, b) => Math.hypot((b.cx + 0.5) * CHUNK - P.x, (b.cz + 0.5) * CHUNK - P.z) - Math.hypot((a.cx + 0.5) * CHUNK - P.x, (a.cz + 0.5) * CHUNK - P.z));
      const near = riverRaw(P.x, P.z).ri; if (n.some(([ri]) => ri === near) && nearestWaterDist(P.x, P.z) < 80) g.toast?.('The water is going down. Drift hangs in the brush along the high-water line.');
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
  // (hits: near enough to come down on you, and if you are under it, it does)
  blowDown(pick = null, dir = null, hits = false) {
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
    if (L) this.anim.push({ L, ev, t: 0, th: 0.04, hits });
    g.audio?.creak?.();
  }
  // felled: cut through, going over toward (fx, fz); r is how thick it is there, hew the cuts: [height off its foot, the way
  // the face opens x, z, how deep the face, how deep the back] (world/treecut.js)
  fell(T, fx, fz, r, hew) {
    const ev = { cx: T.c.cx, cz: T.c.cz, t: T.t, i: T.i, x: T.x, z: T.z, y: T.y, fx, fz, th: this.restAngle(T, fx, fz), day: this.game.env.day + this.game.env.time, cut: +r.toFixed(3), hew: hew.map((v) => +v.toFixed(3)) };
    ev.tg = ev.th; // (where it would lie on the ground, whatever stops it short)
    this.fallen.push(ev);
    const L = this.place(T.c, ev, 0.04); if (L) this.anim.push({ L, ev, t: 0, th: 0.04 });
    this.game.audio?.crash?.();
    return L;
  }
  // a trunk cut up for the fire: only the stump (or the root plate) is left
  cutUp(L) { L.ev.gone = 1; L.mesh.visible = false; for (const c of L.cols) this.game.colliders.remove(c); L.cols = []; if (L.bole) { this.game.rockTops.remove(L.bole); L.caps = L.caps.filter((c) => c !== L.bole); L.bole = null; } }
  // brush cut down, and gone for good
  clearBrush(c, t, i) { this.cleared.push([c.cx, c.cz, t, i]); this.hideBrush(c, t, i); }
  hideBrush(c, t, i) {
    const m = c.data.inst[t]?.m, o = i * 16; if (!m || o >= m.length || m[o + 15] === 0) return;
    const x = m[o + 12], z = m[o + 14]; m.fill(0, o, o + 16); this.game.chunks.dirty(c);
    c.colliders = c.colliders.filter((q) => { if (q.kind !== 1 || Math.hypot(q.x - x, q.z - z) > 0.25) return true; this.game.colliders.remove(q); return false; });
  }
  // how far over it goes: till the trunk lies on the ground along the fall line (a tree falling downhill goes past level)
  restAngle(T, fx, fz) {
    const L = 8, h0 = groundAt(T.x, T.z), h1 = groundAt(T.x + fx * L, T.z + fz * L);
    return clamp(Math.PI / 2 + Math.atan2(h0 - h1, L) + 0.04, 1.15, 1.95);
  }
  fall(A, dt) {
    A.t += dt;
    const ev = A.ev;
    // over a building it falls as a body (game/structures.js takes the blows); in the open, slow to start
    // and then fast, as it always has
    if (A.dyn === undefined) { A.dyn = this.overBuilding(A); A.thGround = ev.th; if (A.dyn && !ev.cut) ev.prop = 1; }
    if (!A.rest) {
      if (A.dyn) {
        const H = this.height(A), al = 1.5 * 9.8 / H * Math.sin(Math.max(0.04, A.th)); // (a pole toppling about its foot)
        A.w = (A.w || 0.05) + al * dt;
        const th0 = A.th, th1 = Math.min(ev.th, th0 + A.w * dt);
        A.th = this.strike(A, th0, th1, dt);
        if (A.stopped) { ev.th = A.th; A.rest = true; A.k = 0; }
        else if (A.th >= ev.th - 1e-3) { A.rest = true; A.k = 0; }
      } else {
        const T = 2.4 + (ev.th - 1.5) * 0.6;
        if (A.t < T) A.th = 0.04 + (ev.th - 0.04) * (A.t / T) ** 2.2; else { A.rest = true; A.k = 0; }
      }
      if (A.rest) { this.game.audio?.thud?.(); if (ev.cut || A.hits) this.under(A); this.game.poles?.tree(ev.x, ev.z, ev.fx, ev.fz, this.height(A)); }
    } else {
      // a small rebound where it lands, then still
      A.k += dt; A.th = ev.th - Math.exp(-A.k * 6) * Math.sin(A.k * 14) * (A.stopped ? 0.015 : 0.05);
      if (A.k > 1.2) { A.th = ev.th; A.done = true; if (A.stopped && A.heldBy) (this.leaning ||= []).push(A); }
    }
    this.pose(A.L, A.ev, A.th);
  }
  // it has come down: were you under it?
  under(A) {
    const g = this.game, P = g.player, ev = A.ev, a = (P.pos.x - ev.x) * ev.fx + (P.pos.z - ev.z) * ev.fz, b = Math.abs((P.pos.x - ev.x) * ev.fz - (P.pos.z - ev.z) * ev.fx), H = this.height(A), sc = Math.hypot(A.L.orig[0], A.L.orig[2]);
    if (a < 0.5 || a > H || A.th < 1 || g.inUnder || g.inCave || Math.abs(P.pos.y - groundAt(P.pos.x, P.pos.z)) > 3) return;
    const r = ev.cut || 0.35, why = ev.cut ? 'felled' : 'tree'; if (g.env.indoor || g.fly) return;
    if (a < H * 0.8 && b < r + 0.45) { P.hurt(40 + 50 * Math.min(1, r), why); g.toast('The trunk comes down on you.'); } else if (a > H * 0.4 && b < 2 * sc) { P.hurt(12, why); g.toast('The crown comes down round you, limbs and all.'); }
  }
  // how tall the tree is: its model's height by its instance's scale
  height(A) {
    if (A.H) return A.H;
    const F = this.game.chunks.flora, geo = F.near[A.ev.t]; if (geo && !geo.boundingBox) geo.computeBoundingBox();
    const o = A.L.orig, sy = Math.hypot(o[4], o[5], o[6]);
    return (A.H = Math.max(6, (geo ? geo.boundingBox.max.y : 18) * sy));
  }
  overBuilding(A) { const ev = A.ev, H = this.height(A); let near = false; this.game.structures?.near(ev.x + ev.fx * H / 2, ev.z + ev.fz * H / 2, H / 2 + 3, () => { near = true; }); return near; }
  // A falling tree against the buildings it comes down on: the trunk, and the crown (a spread of limbs, wide
  // where it is widest), swept from where they were to where they are this step. Each member struck takes
  // what it takes to break it out of the tree's swing (½Iω²); what the swing can't break, the weight of the
  // tree leaning on it may still crush (its torque at that point, against the member); what neither can, holds
  // it, and the tree lies there on it.
  strike(A, th0, th1, dt) {
    const g = this.game, ev = A.ev, o = A.L.orig, sc = Math.hypot(o[0], o[2]), H = this.height(A), y0 = groundAt(ev.x, ev.z);
    const mass = 1500 * sc * sc * sc, I = mass * H * H / 3;
    let KE = 0.5 * I * A.w * A.w;
    const at = (th, f) => new THREE.Vector3(ev.x + ev.fx * Math.sin(th) * H * f, y0 + Math.cos(th) * H * f, ev.z + ev.fz * Math.sin(th) * H * f);
    const rad = (f) => 0.3 * sc * (1 - 0.6 * f) + 0.08; // (the trunk, tapering up into the crown)
    const crownR = (f) => f < 0.45 ? 0 : 0.5 + 2.2 * sc * Math.sin(Math.PI * Math.min(1, (f - 0.4) / 0.6)); // (the limbs)
    const LIGHT = { roofing: 1, ridgecap: 1, deck: 1, fascia: 1, gable: 1, siding: 1, batten: 1, trim: 1, casing: 1, sash: 1, glass: 1, shutter: 1, rafter: 1, ridge: 1, blocking: 1, lath: 1, post: 1, beam: 1, ledger: 1, pipe: 1, louver: 1, spire: 1 };
    const hits = new Map();
    g.structures?.near(ev.x + ev.fx * H / 2, ev.z + ev.fz * H / 2, H / 2 + 4, (S) => {
      S.prepare();
      for (let f = 0.15; f <= 1.0001; f += 0.085) {
        // (where this stretch of the tree passes through this step: its line now, and at its end the arc it swept)
        const a = S.toLocal(at(th1, Math.max(0, f - 0.085))), b = S.toLocal(at(th1, f)), c = S.toLocal(at(th0, f)), r = rad(f);
        const cr = crownR(f);
        for (const m of S.members) {
          if (m.state !== 0 || hits.has(m)) continue;
          if (segObb(m.obb, a, b, r) >= 0 || segObb(m.obb, c, b, r) >= 0) hits.set(m, { S, f, crown: false });
          else if (cr && LIGHT[m.kind] && m.mass < 80 && (segObb(m.obb, a, b, cr) >= 0 || segObb(m.obb, c, b, cr * 0.8) >= 0)) hits.set(m, { S, f, crown: true }); // (the limbs: they strip the light stuff and ride over the rest)
        }
      }
    });
    // (the trunk, as an obstacle in the physics of what is coming down: game/collapse.js)
    { const key = ev.cx + ',' + ev.cz + ',' + ev.i, foot = at(th1, 0.05), tip = at(th1, 0.92); g.structures?.near(ev.x + ev.fx * H / 2, ev.z + ev.fz * H / 2, H / 2 + 4, (S) => g.collapse?.trunk(S, key, foot, tip, 0.3 * sc + 0.05)); }
    if (!hits.size) return th1;
    const list = [...hits].sort((p, q) => q[1].f - p[1].f); // (the crown comes down first)
    const torque = mass * 9.8 * (H / 2) * Math.sin(th1);
    const broke = new Set(), held = [];
    // (the weight leaning on the house is shared by everything the trunk and the big limbs rest on)
    const bearing = list.filter(([m, h]) => !h.crown || m.mass > 60).length;
    for (const [m, h] of list) {
      const t = g.structures.toughness(m) * (h.crown ? 0.4 : 1); // (limbs spread the blow, and break first)
      const F = torque / Math.max(1, h.f * H) / Math.max(1, bearing); // (its share of the tree's weight, leaning on it there)
      const cap = 9000 * m.strength * Math.max(0.1, m.cond) ** 1.3 * Math.sqrt(Math.max(1, m.mass) / 20); // (the force it bears before it gives, N)
      if (KE > t * 0.5) { KE -= t * 0.5; broke.add([m, h]); }
      else if (F > cap) { KE *= 0.6; broke.add([m, h]); }
      else if (!h.crown || m.mass > 60) held.push(m);
    }
    const tv = (f) => new THREE.Vector3(ev.fx * Math.cos(th1), -Math.sin(th1), ev.fz * Math.cos(th1)).multiplyScalar(A.w * H * f * 0.6);
    const touched = new Set();
    for (const [m, h] of broke) { h.S.fall(m, 'tree', tv(h.f), null); touched.add(h.S); } // (the trunk's own motion where it struck: the physics does the rest)
    for (const S of touched) S.settle('tree');
    if (broke.size) { g.audio?.crash?.(); if (!A.struck) { A.struck = true; g.tell?.(ev.cut ? 'you dropped a tree across an old house.' : 'a tree came down across an old house in the storm.', 'tree'); g.moment?.('collapse'); } }
    A.w = Math.sqrt(Math.max(0, 2 * KE / I));
    if (held.length) {
      // (what holds it: the tree stops against it, or slows hard if the swing is still breaking things)
      if (A.w < 0.25 || held.length > 3) {
        A.stopped = true; A.w = 0; A.heldBy = held;
        // its weight now lies on what holds it (a share each, by where it bears): the house carries it, or gives way
        // under it, and if it gives the tree goes on down (update: leaning)
        const Ss = new Set();
        for (const m of held) { const h = hits.get(m); m.extLoad = (m.extLoad || 0) + torque / Math.max(1, h.f * H) / 9.8 / held.length; Ss.add(h.S); }
        for (const S of Ss) S.settle('tree');
        return th0;
      }
      A.w *= 0.5;
    }
    return th1;
  }
  // the tree's model, standing in for its instance (which is hidden), turned over about its foot
  place(c, ev, th) {
    const g = this.game, it = c.data.inst[ev.t], o = ev.i * 16, key = `${ev.cx},${ev.cz},${ev.t},${ev.i}`;
    if (!it || this.live.has(key)) return this.live.get(key);
    const F = g.chunks.flora, winter = g.season === 'winter', geo = g.limbCuts.geo(c, ev.t, ev.i, winter); // (less any limbs lopped off it)
    if (!geo) return null;
    if (it.m[o + 15] === 0) return null; // (gone already)
    const orig = it.m.slice(o, o + 16), col = it.c ? it.c.slice(ev.i * 3, ev.i * 3 + 3) : new Float32Array([1, 1, 1]), mat = MATS[MAT_OF[ev.t]] || MATS.tree;
    unstand(g, c, it, o, ev.x, ev.z);
    const mk = (gm, mat, tint) => {
      const m = new THREE.InstancedMesh(gm, mat, 1);
      m.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(16), 16);
      m.instanceColor = new THREE.InstancedBufferAttribute(Float32Array.from(tint), 3);
      m.frustumCulled = false; m.matrixAutoUpdate = false;
      g.scene.add(m);
      return m;
    };
    const L = { ck: g.chunks.key(ev.cx, ev.cz), ev, orig, geo, cols: [], caps: [] };
    if (ev.cut) { // the log, and the stump it was cut from (felled before the cuts were kept: as a tree is felled)
      const [hy, dx, dz, face, back] = ev.hew || [0.6, ev.fx, ev.fz, 0.45, 0.45], K = new TreeCut(g.scene, geo, mat, orig, col, ev.y + hy, ev.cut, DEAD.has(ev.t));
      if (K.ok) {
        K.cut({ dx, dz, face, back }, true); L.cut = K; L.mesh = K.log; L.toward = dx * ev.fx + dz * ev.fz > 0 ? K.uF : -K.uB;
        L.foot = { x: K.x, z: K.z, r: K.r, kind: 0, y0: ev.y - 1, y1: K.y, nat: true, stand: true }; g.colliders.insert(L.foot);
      }
    }
    if (!L.cut) { L.mesh = mk(geo, mat, col); L.plate = mk(F.near.rootplate, MATS.static, [1, 1, 1]); L.plate.castShadow = L.plate.receiveShadow = L.mesh.castShadow = L.mesh.receiveShadow = true; L.mesh.customDepthMaterial = DEPTH[L.mesh.material.userData.depth]; L.plate.customDepthMaterial = DEPTH.static; // (roots to its thickness, world/roots.js)
      L.wide = clamp((TRUNK_R[ev.t.replace('_o', '')] || 0.45) / 0.45, 0.4, 1.35); L.spin = hashf(ev.x, ev.z) * 6.28; }
    if (ev.gone) L.mesh.visible = false;
    this.live.set(key, L);
    this.pose(L, ev, th);
    return L;
  }
  pose(L, ev, th) {
    // pivot at the foot of the trunk; turning about the horizontal axis square to the fall
    const o = L.orig, y0 = groundAt(ev.x, ev.z), K = L.cut;
    _ax.set(ev.fz, 0, -ev.fx); // (right-handed: turning by +th about it tips +y over toward (fx, fz))
    // (gone over by the roots: it turns on the lee rim of its plate, which stands up clear of the ground with the butt on it, and
    // the trunk slants down from there to its crown; not against a house, whose blows are reckoned from the foot)
    const lift = K || ev.prop ? 0 : 0.6 * L.wide * Math.hypot(o[0], o[2]) * Math.sin(Math.min(th, Math.PI / 2)) ** 2;
    _r.makeRotationAxis(_ax, th + lift / Math.max(6, 9 * Math.hypot(o[0], o[2])));
    if (K) { // off its stump: it turns on the hinge, and as it lands the butt slides off and drops in front of it
      const h = L.toward, q = th / (ev.tg || ev.th), s = smoothstep(0.62, 1, q), n = K.r * 1.25 + 0.15, X = K.x + ev.fx * n, Z = K.z + ev.fz * n;
      _v.set(-ev.fx * h, 0, -ev.fz * h).applyMatrix4(_r); _v.x += K.x + ev.fx * h; _v.y += K.y; _v.z += K.z + ev.fz * h;
      _v.lerp(_w.set(X, groundAt(X, Z) + K.r * 0.85, Z), s);
      _t.makeTranslation(_v.x, _v.y, _v.z); _ti.makeTranslation(-K.x, -K.y, -K.z);
    } else { _t.makeTranslation(ev.x, y0 + lift, ev.z); _ti.makeTranslation(-ev.x, -y0, -ev.z); }
    _m.fromArray(o); _m.elements[3] = _m.elements[7] = _m.elements[11] = 0; _m.elements[15] = 1;
    _m.premultiply(_ti).premultiply(_r).premultiply(_t);
    const sc = Math.hypot(o[0], o[2]); _m.toArray(_lie);
    if (K) K.pose(K.log, _m); else {
      const a = L.mesh.instanceMatrix.array; _m.toArray(a);
      a[3] = G.uTime.value - 10; a[7] = o[7]; a[11] = 0; // (fully drawn: no pop-in)
      L.mesh.instanceMatrix.needsUpdate = true;
      // the root plate: torn up on edge at the foot, rising with the fall
      { const k = sc * L.wide; _m.makeRotationY(L.spin).scale(_w.set(k, k, k)); } _m.premultiply(_r); _m.premultiply(_t);
      const b = L.plate.instanceMatrix.array; _m.toArray(b); b[3] = G.uTime.value - 10; b[7] = 0.5; b[11] = 0;
      L.plate.instanceMatrix.needsUpdate = true;
    }
    // lying down: you climb over the trunk (colliders along it, low)
    if (th >= ev.th - 0.01 && !L.cols.length && !ev.gone) {
      const len = 9 * sc;
      for (let s = 1.5; s < len; s += 1.2) { const x = ev.x + ev.fx * s, z = ev.fz * s + ev.z, gy = groundAt(x, z); const c = { x, z, r: 0.45 * sc, kind: 0, y0: gy - 1, y1: gy + 0.6 * sc, nat: true, topped: true }; this.game.colliders.insert(c); L.cols.push(c); }
    }
    // (and for you the trunk itself, as it lies, and the plate of its roots, each its own shape: rocktops.js)
    if (th >= ev.th - 0.01 && L.topTh !== th) {
      const g = this.game, cut = K ? (K.y - o[13]) / Math.hypot(o[4], o[5], o[6]) : -1e9, tops = (L.topTh = th, L.caps); this.untop(L);
      const T = ev.gone ? [] : (L.geo.userData.trunk || []).filter(([a, b, r]) => Math.max(a.y, b.y) > cut && r * sc > 0.07);
      if (L.plate) fileTop(g, rockTop(this.plateSolid ||= solidOf(g.chunks.flora.near.rootplate), L.plate.instanceMatrix.array, 0, groundAt, true), tops);
      if (T.length) fileTop(g, L.bole = rockTop(trunkSolid(T), _lie, 0, groundAt, true), tops);
    }
  }
  untop(L) { for (const c of L.caps) this.game.rockTops.remove(c); L.caps.length = 0; L.bole = null; }
  drop(key) {
    const L = this.live.get(key); if (!L) return;
    if (L.cut) { L.cut.drop(); this.game.colliders.remove(L.foot); } else for (const m of [L.mesh, L.plate]) { this.game.scene.remove(m); m.dispose(); }
    for (const c of L.cols) this.game.colliders.remove(c);
    this.untop(L);
    this.live.delete(key);
  }

  // ------------------------------------------------------------------ a chunk loads: lay its history back on
  applyChunk(c) {
    for (const ev of this.fallen) if (ev.cx === c.cx && ev.cz === c.cz) this.place(c, ev, ev.th);
    for (const [cx, cz, t, i] of this.cleared) if (cx === c.cx && cz === c.cz) this.hideBrush(c, t, i);
    if (this.floods.length) this.floodDrift(c);
  }
  crests() {
    const g = this.game, H = g.runoff?.hydro; if (!H) return; const C = this.crest;
    for (const A of H.nodes) {
      const F = g.runoff.at(A.ri, A.m), st = F.fast + F.slow * 0.8 + F.e, lk = A.ri * 65536 + A.m; let L = C.get(A.ri);
      // (still going down from the last one: not another till it has come up again)
      const lo = this.low.get(lk); if (lo !== undefined) { if (st < 0.3 || st > lo + 0.2) this.low.delete(lk); else { if (st < lo) this.low.set(lk, st); continue; } }
      if (st < 0.6 && !L?.has(A.m)) continue;
      if (!L) C.set(A.ri, L = new Map()); const q = L.get(A.m); if (!q) L.set(A.m, { top: st, now: st, v: [A.m, F.fast, F.slow, F.e] }); else { q.now = st; if (st > q.top) { q.top = st; q.v = [A.m, F.fast, F.slow, F.e]; } }
    }
    for (const [ri, L] of C) {
      let down = true; for (const q of L.values()) if (q.now > q.top * 0.5) { down = false; break; } if (!down) continue; C.delete(ri); for (const [m, q] of L) this.low.set(ri * 65536 + m, q.now);
      // (only the reaches it takes to tell it)
      const all = [...L.values()].map((q) => q.v.map((v, k) => (k ? Math.round(v * 100) / 100 : v))).sort((a, b) => a[0] - b[0]), keep = all.filter((v, k) => { const u = all[k - 1], w = all[k + 1]; return !u || !w || k % 4 === 0 || [1, 2, 3].some((c) => Math.abs(v[c] - u[c]) + Math.abs(v[c] - w[c]) > 0.06); });
      if (!this.ebb.length) this.ebbT = 8; this.ebb.push([ri, keep]);
    }
  }
  // the streams as they stood at the crest of a flood, for the rules of the water to read (worldgen setLocal)
  stood(f) {
    if (!f.n) return null; const M = this.stands ||= new WeakMap(); let X = M.get(f); if (X) return X; const H = this.game.runoff.hydro, z = () => new Float32Array(H.np); X = { base: H.base, f: z(), b: z(), s: z(), e: z(), active: 1 };
    for (const [ri, L] of f.n) { const o = H.base[ri], end = H.base[ri + 1]; for (let k = 0; k < L.length; k++) { const a = L[k], b = L[k + 1] || a; for (let i = a[0]; i <= (b === a ? Math.min(a[0] + 4, end - o - 1) : b[0]); i++) { const t = b === a ? 0 : (i - a[0]) / (b[0] - a[0]), p = o + i; X.f[p] = X.b[p] = a[1] + (b[1] - a[1]) * t; X.s[p] = a[2] + (b[2] - a[2]) * t; X.e[p] = a[3] + (b[3] - a[3]) * t; } } }
    M.set(f, X); return X;
  }
  // The drift a flood left: along each stream through the chunk, out from the bank to where the water
  // stood at the crest of the flood (waterAt with that creek's stage in it), a wrack line laid along the flow;
  // and on the bars inside the bends of the smaller streams, now and then a logjam.
  floodDrift(c) {
    const done = c.floodsDone || (c.floodsDone = new Set());
    const todo = this.floods.filter((f) => !done.has(f.id));
    if (!todo.length) return;
    const x0 = c.cx * CHUNK, z0 = c.cz * CHUNK, add = { wrack: [], logjam: [] }, cols = [], jams = [];
    const save = W.flood;
    for (const f of todo) {
      done.add(f.id);
      // (one out of an old save stood alike everywhere)
      const X = this.stood(f); W.flood = X ? { fast: 0, slow: 0, bare: 0 } : { fast: f.fast, slow: f.slow, bare: f.bare }; const was = setLocal(X), up = X && new Set(f.n.map(([ri]) => ri));
      try { W.rivers.forEach((r, ri) => {
        if (up && !up.has(ri)) return;
        for (let i = 2; i < r.length - 2; i += 3) {
          const p = r[i], o = X ? X.base[ri] + i : 0, run = X ? X.f[o] + X.s[o] + X.e[o] : f.fast + f.slow; if (run < 0.3) continue;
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
          if (p.w > 1.0 && p.w < 7 && Math.abs(p.curv || 0) > 0.15 && hashf(ri * 7, i, f.id) < 0.1 * Math.min(1.5, run)) {
            jams.push([p, tx, tz, Math.sign(p.curv || 1)]);
          }
        }
      }); } finally { setLocal(was); W.flood = save; }
    }
    // (stranded on the bar: dry ground now the water is down)
    for (const [p, tx, tz, sd] of jams) {
      // out across the inside of the bend to the first dry ground (the bar's head), and a little beyond
      let o = p.w; while (o < p.w + 18 && waterAt(p.x - tz * o * sd, p.z + tx * o * sd)) o += 0.5;
      if (o >= p.w + 18) continue;
      o += 1.6;
      const x = p.x - tz * o * sd, z = p.z + tx * o * sd;
      if (x < x0 || x >= x0 + CHUNK || z < z0 || z >= z0 + CHUNK || waterAt(x, z)) continue;
      add.logjam.push(x, groundAt(x, z) - 0.15, z, Math.atan2(-tz, tx) + (hashf(x, z, 9) - 0.5) * 0.6, 0.8 + hashf(z, x) * 0.4, 1, 1);
      for (let k = -2; k <= 2; k++) cols.push({ x: x + tx * k * 1.2, z: z + tz * k * 1.2, r: 0.9, kind: 0, y0: groundAt(x, z) - 1, y1: groundAt(x, z) + 1.0, nat: true, topped: true });
    }
    let any = false;
    for (const t of ['wrack', 'logjam']) {
      const L = add[t]; if (!L.length) continue;
      const it = c.data.inst[t] || { m: new Float32Array(0), c: new Float32Array(0) }, n = L.length / 7;
      const m = new Float32Array(it.m.length + n * 16), col = new Float32Array(it.c.length + n * 3), bk = { m, done: new Set() };
      m.set(it.m); col.set(it.c);
      for (let k = 0; k < n; k++) {
        const [x, y, z, yaw, s] = L.slice(k * 7, k * 7 + 5), cc = Math.cos(yaw), ss = Math.sin(yaw), o = it.m.length + k * 16;
        m.set([cc * s, 0, -ss * s, 0, 0, s, 0, 0, ss * s, 0, cc * s, 0, x, y, z, 1], o);
        col.set([1, 1, 1], it.c.length + k * 3);
        settle(bk, t, o / 16, groundAt); // (along the ground under it, not level over it)
        if (t === 'logjam') { this.jamSolid ||= solidOf(this.game.chunks.flora.near.logjam); fileTop(this.game, rockTop(this.jamSolid, m, o, groundAt, true), c.caps ||= []); }
      }
      c.data.inst[t] = { m, c: col };
      any = true;
    }
    for (const o of cols) { this.game.colliders.insert(o); c.colliders.push(o); }
    if (any && c.detail) this.game.chunks.dropDetail(c); // (drawn again with the drift in it)
  }
}
