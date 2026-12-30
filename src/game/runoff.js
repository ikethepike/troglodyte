// What the ground upstream does to the water. Under standing woods a rain has to fill the duff and the soil
// before any of it runs, and then it runs off slowly. Ground a fire has been over is baked and bare, and so is the
// raw clay of a slide: the rain runs straight off it, at once and all together. So a burned hollow comes down
// in a wall of black water in a shower its neighbour doesn't notice, and does so till it is green again.
//
// The drainage is the one the world was made with (terrainGen: which cell drains to which). The bare ground
// is summed down it, cell by cell, and each point of each stream is given its share: how much of all the land
// above it is bare (p.bg, 0..1: how far it answers the flash off bare ground, environment.js F.bare, rather than
// the woods' own, F.fast) and how much ash there is to wash down (p.ash). worldgen riseK is the rule, for the
// water you wade in and the water that is drawn.
import { W, GRID, CELL, HALF, slidesAll, setBurn, setLocal, floodAt, riverRaw } from '../world/worldgen.js';
import { Hydrology } from './hydrology.js';
import { LocalWater } from '../render/localwater.js';
import { tellFalls } from '../world/waterfalls.js';
import { slideDist } from '../world/slides.js';
import { clamp, smoothstep } from '../util/noise.js';

const WGT = [0, 0.7, 1, 0.3], ASH = [0, 0.6, 1, 0.08];   // by wildfire.js state: woods, burning, black, greened over
export class Runoff {
  constructor(game) { this.game = game; this.order = null; this.key = ''; this.t = 0; this.max = 0; }

  init(recv) {
    const N = GRID * GRID, R = this.recv = recv, deg = new Uint8Array(N), order = this.order = new Int32Array(N);
    for (let k = 0; k < N; k++) if (R[k] >= 0) deg[R[k]]++;
    let h = 0, t = 0;
    for (let k = 0; k < N; k++) if (!deg[k]) order[t++] = k;
    while (h < t) { const r = R[order[h++]]; if (r >= 0 && --deg[r] === 0) order[t++] = r; }
    this.n = t;
    const area = this.area = new Float32Array(N).fill(1);
    for (let i = 0; i < t; i++) { const k = order[i]; if (R[k] >= 0) area[R[k]] += area[k]; }
    // which cell's drainage each point of a stream has under it (a stream swings a cell or so off the line it
    // was traced on: the one of the nine about it that drains most, of those draining no more than it does)
    for (const r of W.rivers) for (const p of r) {
      const i = clamp(Math.floor((p.x + HALF) / CELL), 1, GRID - 2), j = clamp(Math.floor((p.z + HALF) / CELL), 1, GRID - 2), want = (p.area || 1) / (CELL * CELL / 1e4) * 1.3;
      let b = j * GRID + i, ba = area[b] <= want ? area[b] : 0;
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const q = (j + v) * GRID + i + u; if (area[q] <= want && area[q] > ba) { ba = area[q]; b = q; } }
      p.dk = b;
    }
    this.bare = new Float32Array(N); this.ash = new Float32Array(N);
    if (this.game.env) { this.hydro = new Hydrology(W, GRID, CELL, recv, order, t); this.drawn = new LocalWater(this.hydro); setLocal(this.hydro); this.ht = 0; }
  }
  toJSON() { return { flood: { ...W.flood }, ...this.hydro?.toJSON() }; }
  fromJSON(o) { if (!o || !this.hydro) return; if (o.flood) { Object.assign(W.flood, o.flood); this.game.env.left = null; } this.hydro.fromJSON(o); }
  // water let go into a stream (m³): a dam gone out
  pour(ri, i, m3) { if (m3 > 0) this.hydro?.pour(ri, i, m3); }
  // the water on its way down (hydrology.js), a couple of times a second
  route(dt) {
    const H = this.hydro, E = this.game.env; if (!H || (this.ht += dt) < 0.4) return;
    const s = this.ht; this.ht = 0;
    H.step(s, { rain: E.region.rain * (1 - E.snow.share * 0.9), mean: E.rainField.mean(), melt: E.melting || 0, field: E.rainField, Fl: W.flood, acc: E.rainAccum, jump: E.moved });
    E.moved = { fast: 0, slow: 0, bare: 0 }; this.drawn.show(); if (this.game.falls) tellFalls(this.game.falls);
  }

  update(dt) {
    this.route(dt);
    if (!this.order || (this.t -= dt) > 0) return;
    this.t = this.game.fire.active ? 25 : 5; // (while it burns it changes by the second: now and then is enough)
    const F = this.game.fire, S = slidesAll(), key = `${F.ver},${S.length},${this.game.env.day}`;
    if (key !== this.key) { this.key = key; this.work(); }
  }
  work() {
    const st = this.game.fire.state, B = this.bare, A = this.ash, R = this.recv, O = this.order;
    for (let k = 0; k < st.length; k++) { B[k] = WGT[st[k]]; A[k] = ASH[st[k]]; }
    for (const S of slidesAll()) {
      if (S.p < 0.5 || S.age > 8) continue;
      const w = 0.9 * (1 - S.age / 8);
      for (let z = S.z0; z <= S.z1; z += CELL) for (let x = S.x0; x <= S.x1; x += CELL) if (Math.abs(x) < HALF && Math.abs(z) < HALF && slideDist(S, x, z) <= 0) { const k = Math.floor((z + HALF) / CELL) * GRID + Math.floor((x + HALF) / CELL); B[k] = Math.max(B[k], w); }
    }
    for (let i = 0; i < this.n; i++) { const k = O[i], r = R[k]; if (r >= 0) { B[r] += B[k]; A[r] += A[k]; } }
    let max = 0;
    for (const r of W.rivers) {
      for (const p of r) { const cells = Math.max(this.area[p.dk], (p.area || 0) / (CELL * CELL / 1e4)), f = B[p.dk] / cells; p.bg = smoothstep(0.03, 0.5, f); p.ash = smoothstep(0.02, 0.35, A[p.dk] / cells); }
      // (it can't jump where a clean creek comes in: the stage runs smooth along a stream)
      for (let s = 1; s >= -1; s -= 2) for (let i = s > 0 ? 1 : r.length - 2; i >= 0 && i < r.length; i += s) { const q = r[i - s]; r[i].bg = Math.min(r[i].bg, q.bg + 0.003 * Math.hypot(r[i].x - q.x, r[i].z - q.z)); }
    }
    // (near its mouth a creek stands at the stage of what it runs into)
    for (const m of W.mouths || []) { const q = W.rivers[m.to[0]][m.to[1]], r = W.rivers[m.ri]; for (const [i, bw] of m.bw) r[i].bg += ((q.bg || 0) - r[i].bg) * bw; }
    for (const r of W.rivers) for (const p of r) max = Math.max(max, p.bg, p.ash);
    if (max > 0 || this.max > 0) this.show();
    this.max = max; setBurn(max);
  }
  // the drawn water told (water.js, waterfalls.js: a pair a vertex, sent up only when it changes)
  show() {
    const g = this.game;
    for (const m of g.water) {
      const src = m.geometry.userData.src, at = m.geometry.attributes.aBurn; if (!src || !at) continue;
      const a = at.array; let ch = false;
      for (let v = 0; v < a.length; v += 2) { const ri = src[v]; if (ri < 0) continue; const p = W.rivers[ri][src[v + 1]], b = Math.round(clamp(p.bg || 0, 0, 1) * 255), s = Math.round(clamp(p.ash || 0, 0, 1) * 255); if (a[v] !== b || a[v + 1] !== s) { a[v] = b; a[v + 1] = s; ch = true; } }
      if (ch) at.needsUpdate = true;
    }
    if (g.falls) tellFalls(g.falls);
  }
  // the same for the creek a place is on or beside (the range's own flood, away from any); up: how high it is running
  near(x, z) { const r = riverRaw(x, z), A = r.d < 40 ? this.at(r.ri, r.i) : { fast: W.flood.fast || 0, slow: W.flood.slow || 0, e: 0, ash: 0, b: 0 }; A.up = A.fast + A.slow + A.e; return A; }
  // the flash and the ash in the water of the stream at a point of it (its river, its section)
  at(ri, i) {
    const p = W.rivers[ri]?.[i], F = p ? floodAt(ri, i) : W.flood; if (!p) return { fast: F.fast, slow: F.slow || 0, e: 0, ash: 0, b: 0 };
    const b = p.bg || 0, fast = F.fast + b * Math.max(0, F.bare - F.fast);
    return { fast, slow: F.slow, e: F.e, b, ash: clamp((p.ash || 0) * (0.1 + fast * 1.4), 0, 1) };
  }
}
