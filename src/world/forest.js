// The woods as something that happens. The range is in stands of 32 m, and each has its trees by kind and by size: seedlings,
// poles, young timber, old. Every year the tall ones take the light and the ones under them make do: a hemlock waits
// a century in the shade, a poplar is up through a gap in thirty years or dead, a pine wants fire and thin soil. Trees
// seed the stands about them, crowd one another out, grow old and fall; a fire takes the thin-barked and leaves the oaks; a
// blowdown takes the tall. So what grows where is what the ground suits and what has happened there: the
// old coves nobody could get a skidder into, the slopes the timber company cut, the burns after it.
//   (A gap model, after Botkin's JABOWA and Shugart's FORET, in cohorts of crown rather than tree by tree.)
// The years before you came are run when the world is made, the same for a world every time; the years you live through go
// on from there (year()). chunkWorker plants each chunk from it. Nothing is kept in a save but what happened
// (events) and when: it is run again.     tools/foresttest.mjs runs it in node.
import { W as WORLD, CELL, HALF, GRID, moistureAt, riverRaw, noiseC, noiseD } from './worldgen.js';
import { CANOPY } from './floraDefs.js';
import { smoothstep, clamp, mulberry32 } from '../util/noise.js';
export const FN = 128, FC = 32, SPECIES = CANOPY, NS = SPECIES.length, NZ = 4;
const N = FN * FN, K = NS * NZ;
//           hemlock whitepine pitchpine spruce poplar oak   maple beech birch sycamore
const TOL = [0.97,   0.42,     0.12,     0.92,  0.12,  0.5,  0.62, 0.93, 0.2,  0.4];   // how well it bears the shade
const FAST = [0.55,  1.1,      1.5,      0.6,   2.2,   0.95, 0.75, 0.6,  2.0,  1.7];   // how fast it grows in the light
const LIFE = [330,   230,      140,      260,   230,   300,  190,  300,  110,  250];   // years it stands, grown
const BARK = [0.15,  0.5,      0.9,      0.08,  0.55,  0.8,  0.3,  0.15, 0.15, 0.35];  // what a fire does not kill, grown
const SEED = [0.28,  0.7,      1.1,      0.5,   2.0,   0.6,  0.6,  0.6,  1.8,  1.0];   // how far and how freely it seeds
const SPROUT = [0,   0,        0.35,     0,     0.35,  0.4,  0.45,  0.35, 0.2,  0.5];   // comes again from the stump
const SPAN = [11, 24, 46], SPREAD = [2.6, 2.1, 1.7]; // (years through each size in full light, and how much wider its crown is for it)
export const CROWN = [2.5, 11, 32, 80];                // m² of crown to a tree of each size

// site conditions -> relative suitability of each canopy species.
// Southern Appalachian zonation: cove hardwoods (poplar, beech, hemlock) in sheltered moist hollows,
// oak and pine on dry ridges and south faces, northern hardwoods (birch, beech, maple) up high,
// and red spruce on the highest summits.
export function weights(e, x, z, W) {
  const m = e.m, r = e.r, n = e.north, rd = e.riverD, el = e.elev;
  const high = smoothstep(0.68, 0.86, el), north = smoothstep(0.45, 0.75, el) * (1 - high);
  const low = 1 - high;
  W.hemlock = Math.max(0, m * 1.3 + n * 0.6 - r * 0.4 - 0.2) * low;
  W.whitepine = (0.35 + 0.35 * (1 - Math.abs(r - 0.45) * 2)) * (1 - high * 0.8) * (1 - north * 0.5);
  W.pitchpine = (Math.max(0, (r - 0.5) * 3.2) * (1 - m) + (e.slope > 0.8 ? 0.3 : 0)) * low;
  W.poplar = Math.max(0, m * (1 - r) * 1.6 - 0.1) * (1 - smoothstep(0.5, 0.75, el));
  W.oak = (0.45 + 0.7 * (1 - m) * (1 - Math.abs(r - 0.5))) * (1 - high * 0.85);
  W.maple = (0.25 + 0.5 * m * (1 - r * 0.5)) * (1 + north * 0.8);
  W.beech = (Math.max(0, m - 0.3) * 0.9 + Math.max(0, n) * 0.4) * (0.5 + north * 1.5) * (1 - high * 0.6);
  W.birch = (Math.max(0, n) * r * 0.9 + 0.06 + north * 0.7 + high * 0.5);
  W.spruce = high * 3.2 + north * Math.max(0, n) * 0.6;
  W.sycamore = rd < 22 ? 2.2 * (1 - rd / 22) * low : 0;
  // floodplain forest on the flat bottoms of the bigger streams: sycamore, river birch and silver
  // maple; oak and pine give way, hemlock keeps to the ravines
  const fp = e.fp;
  if (fp > 0) {
    W.sycamore += 1.6 * fp; W.birch += 1.0 * fp; W.maple += 0.8 * fp;
    W.oak *= 1 - fp * 0.8; W.pitchpine *= 1 - fp; W.whitepine *= 1 - fp * 0.6; W.hemlock *= 1 - fp * 0.5; W.spruce *= 1 - fp;
  }
  let k = 0;
  for (const s of SPECIES) {
    // groves: each species clumps in its own noise patches
    const g = 0.3 + 1.4 * smoothstep(-0.35, 0.55, noiseD(x * 0.011 + k * 37.1, z * 0.011 - k * 19.3));
    W[s] *= g; k++;
  }
}

export class Forest {
  constructor(seed) {
    this.seed = seed | 0; const t0 = performance.now(); this.A = new Float32Array(N * K); this.B = new Float32Array(N * K); this.site = new Float32Array(N * NS); this.dead = new Float32Array(N); this.since = new Float32Array(N).fill(200); this.years = 0; this.events = [];
    this.sites(); this.begin(); this.ms = performance.now() - t0;
  }
  sites() {
    const H = WORLD.H, e = {}, w = {}, lo = WORLD.lo, hi = WORLD.hi, S = this.site;
    for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) {
      const x = (i + 0.5) * FC - HALF, z = (j + 0.5) * FC - HALF, gi = Math.min(GRID - 3, i * 4 + 2), gj = Math.min(GRID - 3, j * 4 + 2), k = gj * GRID + gi, gx = (H[k + 2] - H[k - 2]) / (4 * CELL), gz = (H[k + 2 * GRID] - H[k - 2 * GRID]) / (4 * CELL), s = Math.hypot(gx, gz), tp = WORLD.tpi[k];
      const el = (H[k] - lo) / (hi - lo), r = riverRaw(x, z), rd = r.d < 1e8 ? Math.max(0, r.d) : 99; e.slope = s; e.north = gz / Math.sqrt(1 + s * s); e.elev = el; e.r = clamp(0.5 + tp / 22 + (el - 0.5) * 0.4, 0, 1);
      e.m = moistureAt({ moist: WORLD.moist[k], r: e.r, rslope: 0, riverD: rd, wet: 0 }, e.north); if (!(e.m >= 0)) e.m = WORLD.moist[k]; e.riverD = rd; e.fp = r.w > 2.2 ? (1 - smoothstep(8, 70, rd)) * (1 - smoothstep(0.06, 0.18, s)) : 0;
      weights(e, x, z, w); let t = 0; for (const q of SPECIES) t += w[q]; const c = (j * FN + i) * NS; for (let q = 0; q < NS; q++) S[c + q] = w[SPECIES[q]] / t;
    }
  }
  // the woods as they stood before anyone cut them, and what has been done to them since
  begin() {
    const { A, site } = this, R = mulberry32((this.seed * 31 + 77) >>> 0), H = WORLD.H;
    for (let c = 0; c < N; c++) for (let s = 0; s < NS; s++) { const w = site[c * NS + s], o = c * K + s * NZ; A[o + 3] = w * (0.3 + 0.35 * TOL[s]); A[o + 2] = w * 0.18; A[o + 1] = w * 0.1 * TOL[s]; A[o] = w * 0.1 * TOL[s]; }
    // cut over, a tract at a time, thirty to seventy years back; the steepest and the furthest coves left. Fire in the slash after, on the dry ground
    const PP = SPECIES.indexOf('pitchpine'); this.dry = Uint8Array.from({ length: N }, (_, c) => (site[c * NS + PP] > 0.07 ? 1 : 0)); this.cut = new Uint8Array(N); const burn = new Uint8Array(N); for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) { const c = j * FN + i, x = (i + 0.5) * FC - HALF, z = (j + 0.5) * FC - HALF, k = (j * 4 + 2) * GRID + i * 4 + 2, s = Math.hypot(H[k + 1] - H[k - 1], H[k + GRID] - H[k - GRID]) / (2 * CELL), y = noiseD(x * 0.0021 + 8.1, z * 0.0021 - 3.7), keep = noiseD(x * 0.0045 - 21, z * 0.0045 + 13) + s * 0.55; if (keep < 0.42) { this.cut[c] = Math.round(50 + y * 34); if (WORLD.moist[k] < 0.45 && noiseD(x * 0.004 + 40, z * 0.004) > 0.05) burn[c] = 1; } }
    for (let y = 80; y > 0; y -= 2) {
      for (let c = 0; c < N; c++) if (this.cut[c] === y || this.cut[c] === y - 1) { this.fell(c, 0.96); if (burn[c]) this.scorch(c, 0.75); }
      // (the ridges burned over every dozen years or so, lightning and people, till they were made to stop: it is what keeps the pine there)
      if (y % 12 === 0 && y > 14) for (let c = 0; c < N; c++) if (this.dry[c] && R() < 0.7) this.scorch(c, 0.3 + R() * 0.3);
      if (y % 6 === 0) this.gale(R, 5); this.step(2);
    }
  }
  // a storm of years ago: a few stands of tall timber down
  gale(R, n) { for (let q = 0; q < n; q++) { const i = 2 + Math.floor(R() * (FN - 4)), j = 2 + Math.floor(R() * (FN - 4)), a = 1 + Math.floor(R() * 3); for (let v = 0; v <= 1; v++) for (let u = 0; u <= a; u++) if (i + u < FN) this.down((j + v) * FN + i + u, 0.5 + R() * 0.4); } }
  // ---- what happens to a stand. (cut: the stumps sprout; the seedlings are left)
  fell(c, f) { const A = this.A; for (let s = 0; s < NS; s++) { const o = c * K + s * NZ, was = A[o + 2] + A[o + 3] + A[o + 1]; for (let z = 1; z < NZ; z++) A[o + z] *= 1 - f; A[o] += was * f * SPROUT[s] * 0.25; } this.since[c] = 0; this.dead[c] = 0; }
  // fire: hot (0..1) over so much of it
  scorch(c, hot) { const A = this.A; let d = 0; for (let s = 0; s < NS; s++) { const o = c * K + s * NZ; let k0 = 0; for (let z = 0; z < NZ; z++) { const k = hot * (1 - BARK[s] * [0, 0.25, 0.7, 1][z] * (1.25 - hot * 0.6)), v = A[o + z] * clamp(k, 0, 1); A[o + z] -= v; k0 += v; if (z > 1) d += v / CROWN[z] * 1e4; } A[o] += k0 * SPROUT[s] * 0.3; } this.dead[c] += d; if (hot > 0.3) this.since[c] = 0; }
  down(c, f) { const A = this.A; for (let s = 0; s < NS; s++) { const o = c * K + s * NZ; A[o + 3] *= 1 - f; A[o + 2] *= 1 - f * 0.75; A[o + 1] *= 1 - f * 0.3; } this.dead[c] *= 1 - f; }
  // ---- so many years on (two at most to a step)
  step(dt) {
    const { A, B, site, dead } = this, tot = new Float32Array(NZ), seed = this.seedRain(); B.set(A);
    for (let c = 0; c < N; c++) {
      tot.fill(0); for (let o = c * K, e = o + K; o < e; o += NZ) { tot[0] += A[o]; tot[1] += A[o + 1]; tot[2] += A[o + 2]; tot[3] += A[o + 3]; }
      // what light is left at each height
      const t3 = tot[3], t2 = tot[2], t1 = tot[1], t0 = tot[0], L3 = Math.exp(-1.1 * t3 * 0.5), L2 = Math.exp(-2.3 * t3 - 1.1 * t2 * 0.5), L1 = Math.exp(-2.3 * (t3 + t2) - 1.1 * t1 * 0.5), L0 = Math.exp(-2.3 * (t3 + t2 + t1) - 1.1 * t0 * 0.5), LL = [L0, L1, L2, L3];
      const over = Math.max(0, t1 + t2 + t3 - 1.02); const raw = this.since[c] < 5; let fallen = 0; // (raw: bare ground, burned or cut within a few years: the small-seeded take it)
      for (let s = 0; s < NS; s++) {
        const o = c * K + s * NZ, fit = Math.min(1.3, site[c * NS + s] * 5), vig = 0.2 + 0.8 * Math.min(1, fit), tol = TOL[s], comp = 0.01 + 0.2 * (1 - tol), half = 0.06 + 0.5 * (1 - tol);
        for (let z = 0; z < NZ; z++) {
          const a = A[o + z]; if (a < 1e-6) continue; const l = LL[z] - comp, f = l > 0 ? l / (l + half) * (1 + half) : 0;
          // (shaded out, crowded out, or old; and what the ground does not suit does not last on it)
          let die = z === 3 ? 1 / LIFE[s] + over * 0.02 : 0.012 + 0.2 * (1 - Math.min(1, f)) ** 2 * (1.15 - tol) + over * [0.6, 0.35, 0.12][z] * (1.2 - tol * 0.6); die += (1 - vig) * 0.03; const lost = a * (1 - Math.exp(-die * dt)); let up = 0;
          if (z < 3) { up = (a - lost) * (1 - Math.exp(-dt * f * vig * FAST[s] / SPAN[z])); B[o + z + 1] += up * SPREAD[z]; }
          B[o + z] -= lost + up; if (z > 1) fallen += lost / CROWN[z] * 1e4 * 0.3;
        }
        const l = L0 - comp * 0.6; if (l > 0) B[o] += dt * 0.055 * Math.min(1.2, fit) * (l / (l + half)) * Math.min(1, 0.05 * SEED[s] ** 2 + seed[c * NS + s] * 5 * SEED[s]) * (raw ? 0.2 + 5 * (1 - tol) ** 2 : 1) * Math.max(0, 1 - t0);
      }
      dead[c] = (dead[c] + fallen) * Math.exp(-dt / 11); this.since[c] += dt;
    }
    this.A = B; this.B = A; this._st = null;
  }
  // how much of each kind stands about a stand, to seed it: its own, and its neighbours' within a hundred metres
  seedRain() {
    const A = this.A, a = this._s || (this._s = [new Float32Array(N * NS), new Float32Array(N * NS)]), [u, v] = a; for (let c = 0; c < N; c++) for (let s = 0; s < NS; s++) { const o = c * K + s * NZ; u[c * NS + s] = A[o + 3] + A[o + 2] * 0.5; }
    for (const [st, len] of [[NS, 1], [NS * FN, FN]]) { v.set(u); for (let k = 0; k < N * NS; k++) { const p = k - st, q = k + st; u[k] = v[k] * 0.4 + (p >= 0 ? v[p] : 0) * 0.3 + (q < N * NS ? v[q] : 0) * 0.3; } }
    return u;
  }
  // ---- the years you are here
  // a year: ev { fire: [8 m cells burnt], blow: [[stand, how much] ...] } (what befell it, kept so it can be told again)
  year(ev = null) {
    if (ev && (ev.fire?.length || ev.blow?.length)) { if (ev.blow) ev.blow = ev.blow.map(([c, v]) => [c, +v.toFixed(2)]); // (as it will be read back)
      this.events.push([this.years, ev.fire || [], ev.blow || []]); this.befall(ev.fire || [], ev.blow || []); }
    this.years++; this.step(1);
  }
  befall(fire, blow) { const m = new Map(); for (const k of fire) { const c = this.standOf(k); m.set(c, (m.get(c) || 0) + 1); } for (const [c, n] of m) this.scorch(c, 0.85 * n / 16); for (const [c, f] of blow) this.down(c, f); this._st = null; }
  standOf(k) { return (((k / GRID) | 0) >> 2) * FN + ((k % GRID) >> 2); }
  // closed over again since it burned?
  closed(c) { const A = this.A; let t = 0; for (let o = c * K, e = o + K; o < e; o += NZ) t += A[o + 1] + A[o + 2] + A[o + 3]; return this.since[c] > 6 && t > 0.45; }
  // what the planting needs (chunkWorker): crowns by kind and size, the dead still standing, a byte each
  pack() { const a = new Uint8Array(N * K), d = new Uint8Array(N), s = new Uint8Array(N * NS); for (let k = 0; k < N * K; k++) a[k] = Math.min(255, Math.round(this.A[k] * 255)); for (let c = 0; c < N; c++) d[c] = Math.min(255, Math.round(this.dead[c])); for (let k = 0; k < N * NS; k++) s[k] = Math.min(255, Math.round(this.site[k] * 255)); return { a, d, s }; }
  // in words: { big: the share of its crown that is old timber, stems to the hectare, kind }
  at(x, z) {
    const c = standAt(x, z), A = this.A; let big = 0, all = 0, stems = 0, best = 0, kind = 'oak'; for (let s = 0; s < NS; s++) { let t = 0; for (let y = 1; y < NZ; y++) { const v = A[c * K + s * NZ + y]; t += v; stems += v / CROWN[y] * 1e4; if (y === 3) big += v; } all += t; if (t > best) { best = t; kind = SPECIES[s]; } }
    return { c, big: all > 0 ? big / all : 0, cover: all, stems, kind, dead: this.dead[c], since: this.since[c] };
  }
  toJSON() { return { y: this.years, ev: this.events.map(([y, f, b]) => [y, runs(f), b]) }; }
  static fromJSON(seed, d) { const F = new Forest(seed); if (!d) return F; const by = new Map((d.ev || []).map(([y, f, b]) => [y, { fire: unruns(f), blow: b }])); for (let y = 0; y < (d.y || 0); y++) F.year(by.get(y)); return F; }
}
const runs = (L) => { const a = [...L].sort((x, y) => x - y), o = []; for (let i = 0; i < a.length;) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; o.push(a[i], j - i + 1); i = j + 1; } return o; }, unruns = (o) => { const L = []; for (let i = 0; i < o.length; i += 2) for (let k = 0; k < o[i + 1]; k++) L.push(o[i] + k); return L; };
export function standAt(x, z) { return clamp(Math.floor((z + HALF) / FC), 0, FN - 1) * FN + clamp(Math.floor((x + HALF) / FC), 0, FN - 1); }

// ---- the planting (chunkWorker): a tree for a spot, out of the stand it is in. w: how the very spot suits each kind; r1, r2: two
// draws; gives how likely the spot is to have one at all (p), its kind, size (1 pole .. 3 old), or that it is a dead one
const T = new Float32Array(K);
export function tree(P, x, z, w, r1, o) {
  const c = standAt(x, z), a = P.a, b = c * K, d = P.d[c]; let t = 0, tw = 0; for (let s = 0; s < NS; s++) tw += w[SPECIES[s]];
  // (the poles under grown timber are drawn few: they are the understorey's saplings already; in a young stand they are the woods)
  let high = 0; for (let s = 0; s < NS; s++) high += a[b + s * NZ + 2] + a[b + s * NZ + 3]; const thin = 1 - 0.72 * Math.min(1, high / 255 / 0.5);
  let stems = 0; for (let s = 0; s < NS; s++) { const here = w[SPECIES[s]] / tw, all = P.s[c * NS + s] / 255, k = clamp((here + 0.01) / (all + 0.01), 0.15, 4); for (let z = 1; z < NZ; z++) { const n = a[b + s * NZ + z] / 255 / CROWN[z] * 1e4 * (z === 1 ? thin : 1); stems += n; t += T[s * NZ + z] = n * k; } }
  o.p = clamp((stems * 0.8 + d * 0.7) / 172, 0.03, 1.02); o.dead = d / (d + stems + 1); o.kind = 'oak'; o.size = 2; let q = r1 * t; for (let s = 0; s < NS; s++) for (let z = 1; z < NZ; z++) { q -= T[s * NZ + z]; if (q <= 0) { o.kind = SPECIES[s]; o.size = z; return o; } } return o;
}
