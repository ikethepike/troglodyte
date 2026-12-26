// Loose water in the country (shallow.js): the scene's half of it. What a dam or a jam lets go near you is let go here, on the
// ground as it lies, and seen, waded and swum as it goes; far from you, or while you sleep, it goes down the creek by reaches
// (hydrology.js), and what runs off the edge of the loaded ground goes on that way too. What it does to the ground it
// leaves done: banks cut back, the bed dug out at a ford, bars of gravel where it slackened (worldgen setScour; kept with the save).
import * as THREE from 'three';
import { W, CHUNK, HALF, groundAt, riverRaw, riseAt, lakeAt, clearing, forestDensity, setLoose, setScour, addScour, scourList } from '../world/worldgen.js';
import { Shallow, SN, SM, SC } from './shallow.js';
import { MATS } from '../render/materials.js';
import { rebank } from '../world/water.js';
import { clamp } from '../util/noise.js';
const NEAR = 620, NV = SN + 1;

export class Loose {
  constructor(game) {
    this.game = game; this.meshes = new Map(); this.drawT = 0; this.todo = new Map(); this.said = 0; this.jobs = [];
    const S = this.S = new Shallow({ load: (cx, cz) => this.load(cx, cz), out: (x, z, m) => this.back(x, z, m), max: 40 });
    S.settled = (T) => this.settle(T); setLoose(S);
    const idx = []; for (let j = 0; j < SN; j++) for (let i = 0; i < SN; i++) { const a = j * NV + i, b = a + 1, c = a + NV; idx.push(a, c, b, b, c, c + 1); } this.index = new THREE.BufferAttribute(new Uint16Array(idx), 1);
  }
  get any() { return this.S.list.length > 0; }
  chunk(cx, cz) { const c = this.game.chunks.chunks.get(this.game.chunks.key(cx, cz)); return c && c.state === 'ready' && c.terrain ? c : null; }
  // the ground of a square as it is drawn, and the water that lies on it anyway
  load(cx, cz) {
    const c = this.chunk(cx, cz); if (!c) return null;
    const P = c.terrain.geometry.attributes.position.array, g = new Float32Array(SM * SM), w = new Float32Array(SM * SM).fill(-1e4), hard = new Float32Array(SM * SM).fill(1), F = W.flood; let firm = 1;
    for (let j = 1; j <= SN; j++) for (let i = 1; i <= SN; i++) {
      const k = j * SM + i, y = g[k] = P[((j - 1) * NV + i - 1) * 3 + 1], x = (cx * SN + i - 1) * SC, z = (cz * SN + j - 1) * SC, lid = lakeAt(x, z);
      const r = riverRaw(x, z); let bed = false;
      if (lid >= 0) { const l = W.lakes[lid].level + (F.slow || 0) * 0.8; if (l > y) w[k] = l; }
      else if (r.d < 1e8 && r.d + r.w < Math.max(r.reach || 0, r.w + 1)) { const l = r.lvl + riseAt(r.ri, r.i, r.t, r.kf, r.ks, r.kd, F); bed = r.d < 2; if (l > y + 0.02) w[k] = l; }
      // (how the ground stands up to it: roots hold a wooded bank, a bed is loose, what has been built on is not to be dug from under)
      if (i % 4 === 1) firm = clearing(x, z) ? 1 : 0.35 + forestDensity(x, z) * 0.45; hard[k] = firm === 1 ? 1 : bed ? 0.2 : firm;
    }
    return { g, w, hard };
  }
  // the ground cut away under a square while there is water on it (slides.js stepBreach, a corner of the lattice at a time; y as it now stands, with what the water
  // has done to it): it is the ground from here on, and the creek in it shows again
  cut(c, v, x, z, y) {
    const T = this.S.tile(c.cx, c.cz), i = v % NV, j = (v / NV) | 0; if (!T || i === SN || j === SN) return; const k = (j + 1) * SM + i + 1; T.g[k] = y - T.z[k];
    const r = riverRaw(x, z), l = r.d < 1e8 && r.d + r.w < Math.max(r.reach || 0, r.w + 1) ? r.lvl + riseAt(r.ri, r.i, r.t, r.kf, r.ks, r.kd, W.flood) : -1e4; T.w[k] = l > T.g[k] + 0.02 ? l : -1e4; T.cut = true;
  }
  recut(c) { const T = this.S.tile(c.cx, c.cz); if (T?.cut) { T.cut = false; this.S.bed(T); } }
  back(x, z, m3) {
    const g = this.game, r = riverRaw(clamp(x, -HALF + 2, HALF - 2), clamp(z, -HALF + 2, HALF - 2)); if (r.d < 90) g.runoff.hydro.pour(r.ri, r.i, m3);
  }
  // m3 of water let go at (x, z) over so many seconds, the creek there being ri, i
  release(ri, i, x, z, r, m3, secs = 0) {
    if (!(m3 > 0)) return false; const g = this.game, P = g.player.pos;
    if (g.sleeping || Math.hypot(P.x - x, P.z - z) > NEAR || !this.chunk(Math.floor(x / CHUNK), Math.floor(z / CHUNK))) { g.runoff.pour(ri, i, m3); return false; }
    this.S.source(x, z, r, m3, secs); return true;
  }
  update(dt) {
    const S = this.S, g = this.game;
    if (g.sleeping) { if (this.any) this.drain(); this.commit(); return; }
    if (this.jobs.length) { const t0 = performance.now(); while (this.jobs.length && performance.now() - t0 < 3) if (this.jobs[0].next().done) this.jobs.shift(); }
    if (S.update(dt) && (this.drawT -= dt) <= 0) { this.drawT = 0.07; this.draw(); }
    if (!this.any && this.meshes.size) this.draw();
    if (!this.any && this.todo.size) this.commit();
    if (this.any && this.said <= 0) { const P = g.player.pos, w = S.at(P.x, P.z); if (w && w.h > 0.15) { this.said = 60; g.audio?.roar?.(); } } this.said -= dt;
  }
  // all of it back to the creeks at once (you have gone to sleep, or away)
  drain() { const S = this.S; for (const T of S.list) { if (T.vol > 0) this.back(...S.mid(T), T.vol + T.flux[0] * SC * SC); T.h.fill(0); T.wet = 0; T.dry = 99; } S.sources = S.sources.filter((q) => (this.back(q.x, q.z, q.rate * q.t), false)); S.sweep(); this.draw(); }
  // ---- drawn: a sheet to a square, on the ground's own lattice, tucked under it where it is dry
  mesh(T) {
    const G = new THREE.BufferGeometry(), n = NV * NV, A = (name, k, v) => { const a = new Float32Array(n * k); if (v) for (let q = 0; q < n; q++) a.set(v, q * k); const at = new THREE.BufferAttribute(a, k); G.setAttribute(name, at); return at; };
    const r = riverRaw((T.cx + 0.5) * CHUNK, (T.cz + 0.5) * CHUNK), l = Math.hypot(r.fx || 0, r.fz || 0), tx = l > 0 && r.d < 60 ? r.fx / l : 1, tz = l > 0 && r.d < 60 ? r.fz / l : 0; // (its lines run the way the valley does)
    const pos = A('position', 3), flow = A('aFlow', 3), acr = A('aAcross', 2), nrm = A('normal', 3, [0, 1, 0]), f2 = A('aFlow2', 2, [0.5, 0]), bank = A('aBank', 2, [-1e4, 0]);
    A('aRise', 3); A('aStain', 1); A('aBurn', 2); A('aSrc', 2, [-9000, 0]); A('aMouth', 1, [-20]);
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) { const q = j * NV + i, x = (T.cx * SN + i) * SC, z = (T.cz * SN + j) * SC; pos.setXYZ(q, x, 0, z); flow.setXYZ(q, (x * tx + z * tz) * 0.3, 0.5, 0.3); acr.setXY(q, -x * tz + z * tx, 1e3); }
    G.setIndex(this.index); G.boundingSphere = new THREE.Sphere(new THREE.Vector3((T.cx + 0.5) * CHUNK, T.g[SM * 24 + 24], (T.cz + 0.5) * CHUNK), 90);
    const m = new THREE.Mesh(G, MATS.water); m.matrixAutoUpdate = false; m.receiveShadow = true; this.game.scene.add(m); return { m, pos, f2, bank, ver: -1 };
  }
  draw() {
    for (const [k, D] of this.meshes) if (!this.S.tiles.has(k)) { this.game.scene.remove(D.m); D.m.geometry.dispose(); this.meshes.delete(k); }
    for (const T of this.S.list) {
      let D = this.meshes.get(T.k); if (!D) this.meshes.set(T.k, D = this.mesh(T)); if (D.ver === T.ver) continue; D.ver = T.ver;
      const { h, b, g, z, hu, hv, w } = T, Y = D.pos.array, F = D.f2.array, B = D.bank.array; let dug = false;
      for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
        const q = j * NV + i, e = (i === SN) * 1 + (j === SN) * 2, k = (j + 1) * SM + i + 1; let gr = g[k] + z[k]; if (e) gr = b[k] > 9e3 ? b[k - (e & 1) - (e & 2 ? SM : 0)] : b[k];
        if (h[k] > 0.02) { const v = Math.hypot(hu[k], hv[k]) / Math.max(h[k], 0.05); Y[q * 3 + 1] = b[k] + h[k]; F[q * 2] = 0.5 + Math.min(3, v * 0.7); F[q * 2 + 1] = clamp((v - 1.4) * 0.12, 0, 0.6); }
        else { // (the shore: the sheet goes in under the bank at the level of the water beside it, so the ground cuts it, not a triangle)
          let y = -1e4; for (const d of [-1, 1, -SM, SM, 1 - SM, SM - 1]) if (h[k + d] > 0.02) y = Math.max(y, b[k + d] + h[k + d]); Y[q * 3 + 1] = y > -1e4 ? Math.min(y, gr - 0.03) : gr - 1.2; F[q * 2 + 1] = 0; }
        B[q * 2 + 1] = gr; if (Math.abs(z[k]) > 0.015 && !e) dug = true;
      }
      D.pos.needsUpdate = D.f2.needsUpdate = D.bank.needsUpdate = true; D.m.visible = T.wet > 0; if (dug) this.move(T);
    }
  }
  // the drawn ground moved with what it digs and leaves, square and the edges it shares, and turned to raw gravel
  move(T, back = false) {
    const at = (cx, cz, i, j, y, d) => { const c = this.chunk(cx, cz); if (!c) return; const G = c.terrain.geometry, q = j * NV + i, P = G.attributes.position, C = G.attributes.color; P.array[q * 3 + 1] = y; const o = c._raw || (c._raw = Float32Array.from(C.array)), k = clamp(Math.abs(d) * 2.2, 0, 0.8), G3 = d > 0 ? [0.5, 0.46, 0.39] : [0.33, 0.27, 0.2]; for (let n = 0; n < 3; n++) C.array[q * 3 + n] = o[q * 3 + n] * (1 - k) + G3[n] * k; P.needsUpdate = C.needsUpdate = true; };
    for (let j = 0; j < SN; j++) for (let i = 0; i < SN; i++) { const k = (j + 1) * SM + i + 1, d = T.z[k]; if (Math.abs(d) < 0.01 && !back) continue; const y = T.g[k] + d; at(T.cx, T.cz, i, j, y, d); if (!i) at(T.cx - 1, T.cz, SN, j, y, d); if (!j) at(T.cx, T.cz - 1, i, SN, y, d); if (!i && !j) at(T.cx - 1, T.cz - 1, SN, SN, y, d); }
  }
  // ---- what it did to the ground, once it has gone
  settle(T) {
    let top = 0; const z = new Float32Array(SN * SN); for (let j = 0; j < SN; j++) for (let i = 0; i < SN; i++) { const v = T.z[(j + 1) * SM + i + 1]; z[j * SN + i] = Math.abs(v) < 0.02 ? 0 : v; top = Math.max(top, Math.abs(v)); }
    if (top > 0.05) { addScour(T.cx, T.cz, z); this.todo.set(T.k, [T.cx, T.cz]); this.dirty = true; }
    else if (T.z.some((v) => v)) { T.z.fill(0); this.move(T, true); } // (too little to keep: the drawn ground back as it was, or it stands a hand off what is walked on, and off the square beside it)
  }
  // the bed as a flood has left it (jams.js)
  dig(L) { for (const [cx, cz, z] of L) { addScour(cx, cz, z); this.todo.set(this.S.key(cx, cz), [cx, cz]); } }
  commit() {
    if (!this.todo.size) return; const g = this.game, L = [...this.todo.values()]; this.todo.clear();
    g.chunks.scour(scourList()); const near = new Set(); for (const [cx, cz] of L) for (const [a, b] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) { const c = this.chunk(cx + a, cz + b); if (c) { c._raw = null; near.add(c); } }
    for (const [cx, cz] of L) g.chunks.stale({ x0: (cx - 1) * CHUNK, x1: (cx + 1) * CHUNK, z0: (cz - 1) * CHUNK, z1: (cz + 1) * CHUNK }); for (const c of near) g.chunks.refresh(c);
    for (const [cx, cz] of L) this.jobs.push(rebank(g.water, { x0: cx * CHUNK - 1, x1: (cx + 1) * CHUNK + 1, z0: cz * CHUNK - 1, z1: (cz + 1) * CHUNK + 1 }));
    g._still = null;
  }
  toJSON() { return scourList().map(([cx, cz, z]) => { const o = []; for (let k = 0; k < z.length; k++) { const v = Math.round(z[k] * 100); if (v) o.push(k, v); } return [cx, cz, o]; }); }
  fromJSON(L) { setScour((L || []).map(([cx, cz, o]) => { const z = new Float32Array(SN * SN); for (let i = 0; i < o.length; i += 2) z[o[i]] = o[i + 1] / 100; return [cx, cz, z]; })); if (L?.length) { this.game.chunks.scour(scourList()); for (const [cx, cz] of L) this.todo.set(this.S.key(cx, cz), [cx, cz]); this.commit(); } }
}
