// The water on its way down the country. environment.js keeps the range's flood as a whole (W.flood: how the headwaters
// stand, how the big rivers stand, for rain that fell alike everywhere). This is what each stream makes of it: the
// rain that fell on its own ground (rainfield.js), run off block by block, gathered into the creek and passed down
// from reach to reach at the speed the water goes. So a cloudburst on one hollow brings up one creek; the crest goes by
// you and is on its way to the next place; and it comes into the river flattened out by all the water that had no storm.
//
// What is kept for each point of each stream is how far it stands from the range's own flood (worldgen setLocal:
// f the flash, b the flash off bare ground, s the slow swell, and e, metres of water over and above, let go by a
// dam or a jam). Rain that falls alike everywhere leaves them near nothing, and whatever moves W.flood itself moves
// every stream with it.
//   The routing: a stream is cut in reaches of some 45 m; each is a store that empties into the next in the time water takes
// to cross it, worked from the top down in one sweep, implicitly, so a step of any length (a night asleep) is safe.
//   Pure but for worldgen: tools/hydrotest.mjs runs it in node.
import { RN } from './rainfield.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), ss = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const REACH = 45;             // m
const EMAX = 1.7;             // (metres: the most a surge stands over a stream's own stage)

export class Hydrology {
  // W: the world; recv: which cell drains to which; order: the cells from the ridges down (runoff.js); n: how many
  constructor(W, grid, cell, recv, order, n) {
    this.W = W; this.t = 0; this.last = false; this.active = 0;
    const N = grid * grid, R = W.rivers, own = new Int32Array(N).fill(-1), base = this.base = new Int32Array(R.length + 1), nodes = this.nodes = [];
    let np = 0; R.forEach((r, ri) => { base[ri] = np; np += r.length; }); base[R.length] = np; this.np = np;
    this.f = new Float32Array(np); this.b = new Float32Array(np); this.s = new Float32Array(np); this.e = new Float32Array(np);
    this.at0 = []; // (the first reach of each stream)
    R.forEach((r, ri) => {
      this.at0.push(nodes.length);
      for (let i = 0; i < r.length;) {
        let j = i, L = 0; while (j < r.length - 1 && L < REACH) { L += Math.hypot(r[j + 1].x - r[j].x, r[j + 1].z - r[j].z); j++; }
        if (j === i) j = i + 1;
        const m = Math.min(r.length - 1, (i + j) >> 1), q = r[m];
        nodes.push({ ri, i0: i, i1: Math.min(j, r.length), m, L: Math.max(4, L), q, down: -1, own: 0, ext: 0, area: 0 });
        for (let k = i; k < Math.min(j, r.length); k++) if (r[k].dk != null) own[r[k].dk] = nodes.length - 1;
        i = j;
      }
    });
    const M = nodes.length;
    // every cell's reach: the first its water comes to
    const to = Int32Array.from(own);
    for (let q = n - 1; q >= 0; q--) { const k = order[q]; if (to[k] < 0 && recv[k] >= 0) to[k] = to[recv[k]]; }
    for (let a = 0; a < M; a++) {
      const A = nodes[a]; if (a + 1 < M && nodes[a + 1].ri === A.ri) { A.down = a + 1; continue; }
      // (past the end of a stream: on down the drainage, over a lake if there is one, to the next)
      const r = R[A.ri]; let k = r[r.length - 1].dk, g = 0;
      while (k >= 0 && g++ < 4000) { const o = own[k]; if (o >= 0 && nodes[o].ri !== A.ri) { A.down = o; break; } k = recv[k]; }
    }
    // from the top down; what is left over ran in a ring (two streams that each say the other is below): cut there
    const deg = new Int32Array(M), ord = this.ord = []; for (const A of nodes) if (A.down >= 0) deg[A.down]++;
    const done = new Uint8Array(M), run = (a) => { while (a >= 0 && !done[a] && deg[a] === 0) { done[a] = 1; ord.push(a); a = nodes[a].down; if (a >= 0) deg[a]--; } };
    for (let a = 0; a < M; a++) run(a);
    for (let a = 0; a < M; a++) if (!done[a]) { for (const B of nodes) if (B.down === a && !done[nodes.indexOf(B)]) { B.down = -1; deg[a]--; } run(a); }
    // the ground of each reach, by blocks of the rain's map
    const cnt = new Map(), per = grid / RN, ha = cell * cell / 1e4, RB = RN * RN;
    for (let q = 0; q < n; q++) { const k = order[q], a = to[k]; if (a < 0) continue; const b = Math.floor(((k / grid) | 0) / per) * RN + Math.floor((k % grid) / per), key = a * RB + b; cnt.set(key, (cnt.get(key) || 0) + 1); nodes[a].own += ha; }
    const keys = [...cnt.keys()].sort((x, y) => x - y); this.nb = new Int32Array(keys.length); this.nw = new Float32Array(keys.length); this.n0 = new Int32Array(M + 1);
    keys.forEach((key, i) => { this.nb[i] = key % RB; this.nw[i] = cnt.get(key) * ha; this.n0[((key / RB) | 0) + 1]++; }); for (let a = 0; a < M; a++) this.n0[a + 1] += this.n0[a];
    // how much land is above it; what of that is off the map (the big river comes in with a country behind it)
    const up = new Float32Array(M);
    for (const a of ord) { const A = nodes[a]; let s = up[a] + A.own; const say = A.q.area || 0; if (say > s * 1.15 + 5 || s < say * 0.3) { A.ext = say - s; s = say; } A.area = Math.max(0.01, s); if (A.down >= 0) up[A.down] += A.area; }
    // the state: blocks (da: the soil's water, against the range's own; df, db: what runs off woods and off bare ground), reaches
    const B = RN * RN; this.da = new Float32Array(B); this.df = new Float32Array(B); this.db = new Float32Array(B);
    this.F = new Float32Array(M); this.B = new Float32Array(M); this.S = new Float32Array(M); this.Q = new Float32Array(M); this.In = [new Float32Array(M), new Float32Array(M), new Float32Array(M)];
    this.src = new Float32Array(M); this.V = new Float32Array(M); this.busyE = false; // (V: a let-go flood's water in each reach, m³)
  }
  nodeOf(ri, i) { let a = this.at0[ri]; while (a + 1 < this.nodes.length && this.nodes[a + 1].ri === ri && this.nodes[a].i1 <= i) a++; return a; }
  // water let go into a stream (m³ over the coming step): a dam gone, or what ran off the ground the flood was worked on
  pour(ri, i, m3) { this.src[this.nodeOf(ri, i)] += m3; this.busyE = true; }
  // how fast a crest goes down a reach (m/s): the water's speed and half as much again, quicker the higher it stands
  celerity(A, f, e) { return clamp(2.5 + Math.sqrt(Math.max(0.001, A.q.steep || 0)) * 14 + f * 3 + e * 3, 3, 12); }
  // what so much more water (m³/s) adds to a reach's depth (m), by Manning's equation over its channel
  extra(q, m3s) {
    if (m3s < 0.02) return 0;
    const S = Math.max(0.0015, q.steep || 0), k = (0.045 + 0.03 * ss(0.02, 0.1, S)) / Math.sqrt(S), d = Math.max(0.1, q.depth || 0.3), b = Math.pow(d, 5 / 3) / k;
    return Math.min(EMAX, Math.pow((b + m3s / Math.max(1, q.w * 2.3)) * k, 0.6) - d);
  }
  // rain, melt: over the range (0..1), as environment.js runs them off; field: where it falls; Fl: W.flood, acc: the soil's
  // water for the range, both after the range's own step; jump: how far anything but the weather has moved them since the last
  step(dt, { rain, mean, melt, field, Fl, acc, jump }) {
    const B = this.df.length, m = field.m, ka = Math.exp(-dt / 700), kf = 1 - Math.exp(-dt / 70), kb = 1 - Math.exp(-dt / 40), r0 = rain * mean, nd = this.nodes, M = nd.length;
    const bareR = Math.max(Fl.fast, Fl.bare || 0);
    // (moved by something other than the weather since: every block and reach moves with it)
    if (this.last) { const { fast: jf = 0, slow: js = 0, bare: jb = 0 } = jump || {}; if (Math.abs(jf) + Math.abs(js) + Math.abs(jb) > 1e-6) { const by = (A, j) => { if (j) for (let k = 0; k < A.length; k++) A[k] = Math.max(0, A[k] + j); }; by(this.F, jf); by(this.df, jf); by(this.S, js); by(this.B, jb); by(this.db, jb); } }
    else { this.F.fill(Fl.fast); this.df.fill(Fl.fast); this.S.fill(Fl.slow); this.B.fill(bareR); this.db.fill(bareR); }
    // (quicker off the ground than the range's flood has it, since the way down the creek is counted here by itself)
    for (let k = 0; k < B; k++) {
      const r = rain * m[k], da = this.da[k] = this.da[k] * ka + (r - r0) * dt / 60, ac = Math.max(0, acc + da);
      const run = Math.max(0, r + melt) * ss(0.6, 3.5, ac) * 1.1, off = Math.max(0, r + melt * 1.5) * ss(0.05, 0.9, ac) * 1.9;
      this.df[k] += (run - this.df[k]) * kf; this.db[k] += (off - this.db[k]) * (off > this.db[k] ? kb : kf);
    }
    this.last = true;
    const [IF, IB, IQ] = this.In; IF.fill(0); IB.fill(0); IQ.fill(0);
    const ks = 1 - Math.exp(-dt / 1100); let eMax = 0;
    for (const a of this.ord) {
      const A = nd[a]; let f = IF[a] + A.ext * Fl.fast, b = IB[a] + A.ext * bareR;
      for (let i = this.n0[a]; i < this.n0[a + 1]; i++) { const w = this.nw[i], k = this.nb[i]; f += w * this.df[k]; b += w * this.db[k]; }
      f /= A.area; b /= A.area;
      const e = this.busyE ? this.extra(A.q, this.Q[a]) : 0, x = dt * this.celerity(A, this.F[a], e) / A.L, g = x / (1 + x);
      this.F[a] += (f - this.F[a]) * g; this.B[a] += (Math.max(b, f) - this.B[a]) * g;
      this.S[a] += (this.F[a] * 0.9 - this.S[a]) * ks;
      if (this.busyE) {
        const v = this.V[a] + IQ[a] * dt + this.src[a]; this.src[a] = 0; this.Q[a] = v * x / (dt * (1 + x)); this.V[a] = v / (1 + x); if (this.Q[a] < 0.002) this.Q[a] = 0;
        if (this.Q[a] > eMax) eMax = this.Q[a];
      }
      if (A.down >= 0) { const d = A.down; IF[d] += this.F[a] * A.area; IB[d] += this.B[a] * A.area; IQ[d] += this.Q[a]; }
    }
    if (this.busyE && eMax <= 0) { this.busyE = false; this.V.fill(0); }
    this.write(Fl); return this.active;
  }
  // from the reaches to the points between, smoothly; and near its mouth a creek stands as what it runs into does
  write(Fl) {
    const R = this.W.rivers, nd = this.nodes, bare = Math.max(Fl.fast, Fl.bare || 0), X = [this.f, this.b, this.s, this.e], bm = this.W.burnMax || 0; let top = 0; // (bm: how bare the barest ground is: the flash off it counts by that)
    for (let ri = 0; ri < R.length; ri++) {
      const o = this.base[ri], n = R[ri].length; let a = this.at0[ri]; const last = ri + 1 < R.length ? this.at0[ri + 1] - 1 : nd.length - 1;
      for (let i = 0; i < n; i++) {
        while (a < last && nd[a + 1].m <= i) a++;
        const c = a < last && i > nd[a].m ? a + 1 : a, t = c === a ? 0 : (i - nd[a].m) / (nd[c].m - nd[a].m), u = 1 - t;
        this.f[o + i] = this.F[a] * u + this.F[c] * t - Fl.fast; this.b[o + i] = this.B[a] * u + this.B[c] * t - bare; this.s[o + i] = this.S[a] * u + this.S[c] * t - Fl.slow;
        this.e[o + i] = this.busyE ? this.extra(nd[a].q, this.Q[a]) * u + this.extra(nd[c].q, this.Q[c]) * t : 0;
      }
    }
    for (const m of this.W.mouths || []) { const q = m.to ? this.base[m.to[0]] + m.to[1] : -1, o = this.base[m.ri]; for (const [i, bw] of m.bw) for (const A of X) A[o + i] += ((q >= 0 ? A[q] : 0) - A[o + i]) * bw; }
    for (let i = 0; i < this.np; i++) { const v = Math.max(this.f[i], this.b[i] * bm) + this.s[i] + this.e[i]; if (v > top) top = v; }
    this.active = top;
  }
  // the reaches the water stands highest in, over what the range as a whole does
  highest() { let b = 0; for (let a = 1; a < this.F.length; a++) if (this.F[a] > this.F[b]) b = a; return this.nodes[b]; }
  // every stream back to the range's own flood
  calm() { for (const A of [this.da, this.df, this.db, this.F, this.B, this.S, this.Q, this.V, this.src]) A.fill(0); this.last = this.busyE = false; }
  toJSON() { const r = (A) => Array.from(A, (v) => Math.round(v * 1000) / 1000), z = (A) => (A.some((v) => Math.abs(v) > 0.002) ? r(A) : 0); return { da: z(this.da), df: z(this.df), db: z(this.db), F: r(this.F), B: r(this.B), S: r(this.S) }; }
  fromJSON(o) { if (!o || o.F?.length !== this.F.length) return; for (const k of ['da', 'df', 'db', 'F', 'B', 'S']) if (o[k]) this[k].set(o[k]); this.last = true; }
}
