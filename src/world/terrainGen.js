// World generator: mountains -> hydraulic erosion -> depression filling -> drainage network.
// Runs once per world in a worker. Produces grids + river polylines + lakes + settlement sites.
import { makeSimplex, mulberry32, clamp, smoothstep, lerp } from '../util/noise.js';
import { makeGeology, ROCK } from './geology.js';
import { evolve, finer, Drainage } from './erosion.js';
import { slideDist } from './slides.js';
import { GRID, WORLD, CELL, HALF } from './worldconst.js';
import { placeReservoir, placeRuins, byReservoir, placePower } from './ruinsites.js';

export { GRID, WORLD, CELL, HALF };

function fbm(n, x, z, oct, freq) {
  let sum = 0, amp = 1, norm = 0;
  for (let o = 0; o < oct; o++) { sum += n(x * freq, z * freq) * amp; norm += amp; amp *= 0.5; freq *= 2.01; }
  return sum / norm;
}

export function riverCorridor(seed) {
  const rnd = mulberry32(seed * 7 + 3);
  const ctl = [];
  const x0 = (-0.05 + rnd() * 0.4) * HALF, x4 = (0.3 + rnd() * 0.45) * HALF;
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    ctl.push({ x: lerp(x0, x4, t) + (i > 0 && i < 5 ? (rnd() - 0.5) * 900 : 0), z: lerp(HALF + 60, -HALF - 60, t) });
  }
  // Catmull-Rom through the control points
  const out = [];
  for (let i = 0; i < ctl.length - 1; i++) {
    const p0 = ctl[Math.max(0, i - 1)], p1 = ctl[i], p2 = ctl[i + 1], p3 = ctl[Math.min(ctl.length - 1, i + 2)];
    for (let s = 0; s < 12; s++) {
      const t = s / 12, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push(ctl[ctl.length - 1]);
  return out;
}

// What kind of country this one is. The same water working on the same upland makes the same hills every time, so
// each seed has a character: `open` runs from tight, steep gorge country to old, worn-down country with broad valleys, and the
// rest follow it loosely, so that one map differs from the next as a whole and not only in where its hills stand.
//   vale    how wide the creeks have planed their floors      bottom  the big river's own floor
//   steep   uplift over erodibility: how steep the streams stand, and so how high the range
//   grain   how strongly the ridges run with the folds        hard    how much one rock outlasts another
//   cove    0..1 at a place: basins floored with soft rock, long with the strike, where the land rose little and wore
//           fast (as Cades Cove is, a window through to the limestone): broad level ground with mountains all round it
function character(seed, geo) {
  const r = mulberry32(seed * 17 + 9), open = r(), near = (k) => clamp(open * (1 - k) + r() * k, 0, 1);
  const vale = lerp(0.6, 2.7, near(0.2)), steep = lerp(1.35, 0.6, near(0.25)), bottom = lerp(0.65, 2, near(0.4)), grain = lerp(0.12, 0.6, r()), hard = lerp(0.6, 1.5, r());
  const coves = [], n = Math.round(lerp(0, 7, near(0.25))), ca = Math.cos(geo.strike), sa = Math.sin(geo.strike);
  for (let t = 0; t < 80 && coves.length < n; t++) {
    const c = { x: (r() - 0.5) * WORLD * 0.86, z: (r() - 0.5) * WORLD * 0.86, a: 330 + r() * 480, b: 210 + r() * 210, k: 0.75 + r() * 0.25 };
    if (coves.every((q) => Math.hypot(q.x - c.x, q.z - c.z) > 750)) coves.push(c);
  }
  const nE = makeSimplex(seed + 611);
  const cove = (x, z) => {
    let m = 0;
    for (const c of coves) {
      const dx = x - c.x, dz = z - c.z, d = Math.hypot((dx * ca + dz * sa) / c.a, (dz * ca - dx * sa) / c.b); if (d > 1.6) continue;
      m = Math.max(m, c.k * smoothstep(1.2, 0.7, d + 0.22 * nE(x / 260, z / 260)));
    }
    return m;
  };
  return { open, vale, steep, bottom, grain, hard, coves, cove };
}

// The range, grown: a rough upland pushed up and worn down by its own streams (erosion.js), on ever finer
// grids: 32 m and 16 m for the big valleys and where the divides stand, 8 m for the grid the world is planned on,
// and a last pass at 4 m for the hollows and spurs a person walks over. Returns the 8 m heights (H, metres) and
// what the 4 m ground adds to them (D): sample() lays the one over the other.
function growRange(seed, geo, progress) {
  const nA = makeSimplex(seed), nB = makeSimplex(seed + 11), nC = makeSimplex(seed + 23), nW = makeSimplex(seed + 37), nR = makeSimplex(seed + 41);
  const rnd = mulberry32(seed * 3 + 1);
  const cor = riverCorridor(seed);
  const land = character(seed, geo);
  // where the land rises fastest: a few massifs, and long swells along the strike of the folds
  const massifs = [];
  for (let i = 0; i < 8; i++) massifs.push({ x: (rnd() - 0.5) * WORLD * 0.95, z: (rnd() - 0.5) * WORLD * 0.95, r: 450 + rnd() * 650, h: 0.5 + rnd() * 0.7 });
  const ca = Math.cos(geo.strike), sa = Math.sin(geo.strike);
  const rise = (x, z) => {
    let m = 0; for (const M of massifs) { const d = ((x - M.x) ** 2 + (z - M.z) ** 2) / (M.r * M.r); m += M.h * Math.exp(-d); }
    const u = x * ca + z * sa, v = -x * sa + z * ca;
    return Math.max(0.25, 0.62 + 0.62 * Math.min(1.5, m) + land.grain * nB(u / 2600, v / 900) + 0.18 * nA(x / 1300, z / 1300)) * (1 - 0.8 * land.cove(x, z));
  };
  // The outlets. The big river drains a large basin beyond these mountains and cuts straight across them in a
  // water gap, south edge to north, falling 40 m on the way: everything works down to it. A few hollows
  // on each side drain off the map to valleys beyond.
  const gaps = [];
  const edgeAt = (t) => { t = ((t % 4) + 4) % 4; const f = (t % 1) * 2 - 1, e = HALF; return t < 1 ? [f * e, -e] : t < 2 ? [e, f * e] : t < 3 ? [-f * e, e] : [-e, -f * e]; };
  for (let i = 0, tries = 0; i < 6 && tries < 60; tries++) {
    const [x, z] = edgeAt(rnd() * 4);
    if (cor.some((c) => Math.hypot(c.x - x, c.z - z) < 1100) || gaps.some((g) => Math.hypot(g.x - x, g.z - z) < 900)) continue;
    gaps.push({ x, z, h: 70 + rnd() * 90 }); i++;
  }
  // (the river's distance and level, cell by cell; its flat floor swells and narrows down its length)
  const river = (n, cell) => {
    const d = new Float32Array(n * n).fill(1e9), lv = new Float32Array(n * n);
    for (let q = 0; q < cor.length - 1; q++) {
      const a = cor[q], b = cor[q + 1], vx = b.x - a.x, vz = b.z - a.z, L2 = vx * vx + vz * vz, R = 260;
      const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - R + HALF) / cell)), i1 = Math.min(n - 1, Math.ceil((Math.max(a.x, b.x) + R + HALF) / cell));
      const j0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - R + HALF) / cell)), j1 = Math.min(n - 1, Math.ceil((Math.max(a.z, b.z) + R + HALF) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = -HALF + (i + 0.5) * cell, z = -HALF + (j + 0.5) * cell, t = clamp(((x - a.x) * vx + (z - a.z) * vz) / L2, 0, 1);
        const e = Math.hypot(x - a.x - vx * t, z - a.z - vz * t), k = j * n + i;
        if (e < d[k]) { d[k] = e; lv[k] = lerp(30, -10, (q + t) / (cor.length - 1)); }
      }
    }
    return { d, lv };
  };
  const floorW = (x, z) => land.bottom * (34 + 46 * smoothstep(-0.5, 0.6, nW(x / 700, z / 700))); // half the width of the river's own floor
  // how each rock wears, and how steep it stands (sandstone, shale, limestone, crystalline)
  const WEAR = [0.42, 1.7, 1.15, 0.75].map((v) => Math.pow(v, land.hard)), HOLD = [0.82, 0.5, 0.6, 0.62];
  const setup = (n, cell) => {
    const c = n * n, up = new Float32Array(c), outlet = new Uint8Array(c), sed = new Float32Array(c), fold = new Float32Array(c), rough = new Float32Array(c), R = river(n, cell);
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
      const x = -HALF + (i + 0.5) * cell, z = -HALF + (j + 0.5) * cell;
      up[k] = rise(x, z); sed[k] = geo.sed(x, z); fold[k] = geo.fold(x, z); rough[k] = Math.exp(0.4 * nR(x / 420, z / 420) + 0.45 * nR(x / 130 + 9, z / 130) + 0.35 * nR(x / 48, z / 48 + 9)) * (1 + 1.6 * land.cove(x, z));
      if (R.d[k] < Math.max(cell * 0.75, floorW(x, z))) outlet[k] = 1;
      R.lv[k] += R.d[k] * 0.03; // (the floor falls a little toward the channel: side creeks cross it, they don't run along it)
    }
    for (const g of gaps) outlet[clamp(Math.round((g.z + HALF) / cell - 0.5), 0, n - 1) * n + clamp(Math.round((g.x + HALF) / cell - 0.5), 0, n - 1)] = 2;
    const rock = (h, k) => (sed[k] < 0.5 ? ROCK.CRYSTALLINE : geo.layerIn(h + fold[k]));
    return { n, cell, up, outlet, R, erod: (i, j, h, k) => WEAR[rock(h, k)] * rough[k], hold: (i, j, h, k) => HOLD[rock(h, k)] };
  };
  const pin = (h, S) => { for (let k = 0; k < h.length; k++) if (S.outlet[k] === 1) h[k] = S.R.lv[k]; for (const g of gaps) h[clamp(Math.round((g.z + HALF) / S.cell - 0.5), 0, S.n - 1) * S.n + clamp(Math.round((g.x + HALF) / S.cell - 0.5), 0, S.n - 1)] = g.h; };
  const run = (h, S, steps, rate, creep, p0, p1) => {
    pin(h, S);
    const up = S.up.map((v) => v * rate);
    evolve(h, S.n, S.cell, { steps, up, erod: S.erod, hold: S.hold, creep: creep * rate * CREEP, outlet: S.outlet, K: rate / (UPK * land.steep), rnd, onStep: (s) => progress?.(p1 > 0.4 ? 'weathering the ridges' : 'raising the mountains', lerp(p0, p1, (s + 1) / steps)) });
    return h;
  };
  // the old upland it all starts from: low, rolling, drained nowhere yet
  let S = setup(GRID / 4, 32), h = new Float32Array(GRID * GRID / 16);
  for (let j = 0, k = 0; j < GRID / 4; j++) for (let i = 0; i < GRID / 4; i++, k++) { const x = -HALF + (i + 0.5) * 32, z = -HALF + (j + 0.5) * 32; h[k] = 60 + 60 * S.up[k] + 34 * fbm(nC, x + 200 * nW(x / 900, z / 900), z + 200 * nW(x / 900 + 31, z / 900), 5, 1 / 900) + rnd() * 3; }
  run(h, S, 150, 3, 6, 0, 0.1);
  h = finer(h, GRID / 4); S = setup(GRID / 2, 16); run(h, S, 46, 2.4, 5, 0.1, 0.25);
  h = finer(h, GRID / 2); S = setup(GRID, 8); run(h, S, 16, 1.6, 2.8, 0.25, 0.5);
  widenValleys(h, S, land);
  // the last of it at 4 m, on what the streams have just been given to work with
  h = finer(h, GRID); S = setup(GRID * 2, 4); run(h, S, 5, 1.0, 0.9, 0.5, 0.7);
  const H = new Float32Array(GRID * GRID), D = new Float32Array(4 * GRID * GRID), M = GRID * 2;
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) { const k = 2 * j * M + 2 * i; H[j * GRID + i] = (h[k] + h[k + 1] + h[k + M] + h[k + M + 1]) / 4; }
  const B = finer(H, GRID); for (let k = 0; k < D.length; k++) D[k] = clamp(h[k] - B[k], -6, 6);
  return { H, D, corridor: cor };
}
const CREEP = 15; // how fast soil works downhill: rounds the crests and fills the hollows' heads
const UPK = 11; // uplift over erodibility: how steep the streams stand, and so how high the range

// A stream with a valley to work in swings back and forth across it and planes a floor, wider the more water
// it carries: below ~15 ha none, a couple of rods either side at 1 km², and on. The hillside is cut back to it.
function widenValleys(h, S, land) {
  const { n, cell } = S, D = new Drainage(n), jig = new Float32Array(65536).fill(0.5), c = n * n;
  D.gather(D.route(h, S.outlet, jig, 0), cell);
  const cut = Float32Array.from(h);
  for (let k = 0; k < c; k++) {
    const A = D.area[k] / 1e6; if (A < 0.15 || S.outlet[k] === 1) continue;
    const r = D.recv[k]; if (r < 0) continue;
    const s = (h[k] - h[r]) / (D.len[k] * cell), x = k % n, y = (k / n) | 0;
    const W = 30 * land.vale * (1 + 1.5 * land.cove(-HALF + (x + 0.5) * cell, -HALF + (y + 0.5) * cell)) * Math.pow(A, 0.42) * smoothstep(0.14, 0.03, s); if (W < cell) continue; // (a steep one keeps its narrow bed)
    const m = Math.ceil((W + 30) / cell);
    for (let b = Math.max(0, y - m); b <= Math.min(n - 1, y + m); b++) for (let a = Math.max(0, x - m); a <= Math.min(n - 1, x + m); a++) {
      const d = Math.hypot(a - x, b - y) * cell, e = Math.max(0, d - W), t = h[k] + d * 0.012 + e * 0.12 + e * e * 0.012, q = b * n + a;
      if (t < cut[q]) cut[q] = t;
    }
  }
  h.set(cut);
}

// differential erosion of the folded beds (see geology.js): hard sandstone stands up as ledges
// and cliff lines that follow the structure across the country; soft shale wears back into benches
function weatherStrata(H, geo) {
  const N = GRID, src = Float32Array.from(H);
  for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
    const k = j * N + i;
    const sl = Math.hypot(src[k + 1] - src[k - 1], src[k + N] - src[k - N]) / (2 * CELL);
    H[k] = geo.terrace(src[k], -HALF + (i + 0.5) * CELL, -HALF + (j + 0.5) * CELL, sl);
  }
}

// --------------------------------------------------------- priority-flood fill (Barnes et al.)
class Heap {
  constructor(n) { this.k = new Int32Array(n); this.v = new Float32Array(n); this.n = 0; }
  push(key, val) {
    let { k, v } = this, i = this.n++; val = Math.fround(val);
    if (i >= k.length) { this.k = new Int32Array(i * 2); this.k.set(k); this.v = new Float32Array(i * 2); this.v.set(v); ({ k, v } = this); }
    while (i > 0) { const p = (i - 1) >> 1; if (v[p] <= val) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const { k, v } = this, key = k[0], n = --this.n; this.top = v[0]; // (what it was put in at)
    if (n > 0) {
      const kk = k[n], vv = v[n]; let i = 0;
      for (;;) { let c = i * 2 + 1; if (c >= n) break; if (c + 1 < n && v[c + 1] < v[c]) c++; if (!(v[c] < vv)) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = kk; v[i] = vv;
    }
    return key;
  }
}

// The points of some lines (every step'th) by the square they lie in; asks whether any is within d of a place (along each axis, or in a round)
function pointGrid(lines, step = 1) {
  const C = 32, M = new Map(), key = (i, j) => (i + 4096) * 8192 + j + 4096;
  for (const L of lines) for (let i = 0; i < L.length; i += step) { const p = L[i], k = key(Math.floor(p.x / C), Math.floor(p.z / C)); let a = M.get(k); if (!a) M.set(k, (a = [])); a.push(p.x, p.z); }
  return (x, z, d, round = false) => {
    for (let i = Math.floor((x - d) / C); i <= Math.floor((x + d) / C); i++) for (let j = Math.floor((z - d) / C); j <= Math.floor((z + d) / C); j++) {
      const a = M.get(key(i, j)); if (!a) continue;
      for (let q = 0; q < a.length; q += 2) if (Math.abs(a[q] - x) < d && Math.abs(a[q + 1] - z) < d && (!round || Math.hypot(a[q] - x, a[q + 1] - z) < d)) return true;
    }
    return false;
  };
}

const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

// Running water leaves nothing undrained, so a range worn by it alone has no ponds. What makes one is an accident: a
// slump that left a hollow behind its toe, a cut-off bend, a spring's basin on a bench. A dozen or so are sunk into the
// gentlest low ground, away from the big river: a shallow lobed bowl whose water stands at the lowest place on its rim.
function hollowPonds(H, D, corridor, seed) {
  const N = GRID, rnd = mulberry32(seed + 1207), at = [], tries = [];
  const hAt = (x, y) => H[clamp(Math.round(y), 0, N - 1) * N + clamp(Math.round(x), 0, N - 1)];
  for (let t = 0; t < 9000; t++) {
    const x = 14 + rnd() * (N - 28), y = 14 + rnd() * (N - 28), h = hAt(x, y), R = 2.7 + rnd() * 1.7;
    let lo = 1e9, hi = -1e9, far = 0;
    for (let a = 0; a < 12; a++) { const c = Math.cos(a * 0.5236), s = Math.sin(a * 0.5236), q = hAt(x + c * (R + 0.8), y + s * (R + 0.8)); lo = Math.min(lo, q); hi = Math.max(hi, q); far += hAt(x + c * 11, y + s * 11) / 12; }
    if (hi - lo > 7 || far < h + 2) continue; // (level enough to hold it, and with higher ground about it: not on a crest)
    const wx = -HALF + (x + 0.5) * CELL, wz = -HALF + (y + 0.5) * CELL;
    if (corridor.some((p) => Math.hypot(p.x - wx, p.z - wz) < 190)) continue;
    tries.push({ x, y, R, lo, k: (hi - lo) * (0.7 + rnd() * 0.6) });
  }
  tries.sort((a, b) => a.k - b.k);
  const want = 11 + Math.floor(rnd() * 6);
  for (const p of tries) {
    if (at.length >= want) break;
    if (at.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 36)) continue; // (300 m apart or more)
    at.push(p);
    const e = 0.75 + rnd() * 0.25, th = rnd() * 3.14, ph = rnd() * 6.28, deep = 2.2 + rnd() * 1.6, M = Math.ceil(p.R * 1.7) + 1;
    for (let y = Math.floor(p.y - M); y <= p.y + M; y++) for (let x = Math.floor(p.x - M); x <= p.x + M; x++) {
      const dx = x - p.x, dy = y - p.y, u = dx * Math.cos(th) + dy * Math.sin(th), v = (dy * Math.cos(th) - dx * Math.sin(th)) / e, a = Math.atan2(v, u);
      const d = Math.hypot(u, v) / (p.R * (1 + 0.14 * Math.sin(a * 2 + ph) + 0.08 * Math.sin(a * 3 - ph)));
      if (d >= 1.5) continue;
      const k = y * N + x, bowl = p.lo + (d < 1 ? -deep * (1 - d * d) : (d - 1) * (2 + (d - 1) * 14)); // (a low shore, and the bank laid back behind it)
      if (H[k] > bowl) H[k] = bowl;
      for (let j = 0; j < 4; j++) D[(y * 2 + (j >> 1)) * N * 2 + x * 2 + (j & 1)] = 0; // (none of the finer spurs in it)
    }
  }
}
function fill(H) {
  const N = GRID, F = new Float64Array(H), done = new Uint8Array(N * N); // f64: the epsilon gradient must survive across wide flats
  const heap = new Heap(N * N);
  for (let i = 0; i < N; i++) for (const k of [i, (N - 1) * N + i, i * N, i * N + N - 1]) if (!done[k]) { done[k] = 1; heap.push(k, F[k]); }
  const eps = 2e-4;
  while (heap.n) {
    const k = heap.pop();
    const x = k % N, y = (k / N) | 0;
    for (const [dx, dy] of NB) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const q = ny * N + nx;
      if (done[q]) continue;
      done[q] = 1;
      if (F[q] <= F[k]) F[q] = F[k] + eps;
      heap.push(q, F[q]);
    }
  }
  return F;
}


// Flat resolution (after Barnes, Lehman & Mulla 2014): on sediment-filled flats, combine a gradient
// toward the outlet (already present from the epsilon fill) with a gradient away from the higher
// valley sides, weighted 2:1, so flow converges to one channel down the middle instead of combing.
function resolveFlats(F, H, flat, lakeId) {
  const N = GRID;
  const dist = new Int32Array(N * N).fill(-1);
  let q = [];
  for (let k = 0; k < N * N; k++) {
    if (!flat[k]) continue;
    const x = k % N, y = (k / N) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = x + NB[d][0], ny = y + NB[d][1];
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const n = ny * N + nx;
      if (!flat[n] && lakeId[n] < 0 && H[n] > F[k] + 0.01) { dist[k] = 0; q.push(k); break; }
    }
  }
  while (q.length) {
    const nq = [];
    for (const k of q) {
      const x = k % N, y = (k / N) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = x + NB[d][0], ny = y + NB[d][1];
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const n = ny * N + nx;
        if (flat[n] && dist[n] < 0) { dist[n] = dist[k] + 1; nq.push(n); }
      }
    }
    q = nq;
  }
  return dist;
}

// Drainage across bottomland flats. Steepest descent over a linear gradient sends every tributary
// across the flat on its own straight diagonal (the "herringbone"). Real floodplain streams share
// routes: they swing down-valley, merge into one meandering trunk and join it at shallow angles.
// So flats are routed by a least-cost-path tree grown upstream from each flat's outlet. Travel is
// cheaper toward the valley centre (far from the hillsides) and noise in the cost makes the trunk wander.
function routeFlats(F, flat, recv, distHigh, seed) {
  const N = GRID;
  const nz = makeSimplex(seed + 501);
  const G = new Float64Array(N * N).fill(Infinity);
  const level = new Float64Array(N * N);
  const pred = new Int32Array(N * N).fill(-1);
  const heap = new Heap(N * N);
  // label each flat and find its lowest surface; only rim cells below that are true spill points
  const comp = new Int32Array(N * N).fill(-1), compMin = [];
  for (let k = 0; k < N * N; k++) {
    if (!flat[k] || comp[k] >= 0) continue;
    const id = compMin.length; let mn = Infinity;
    const st = [k]; comp[k] = id;
    while (st.length) {
      const c = st.pop(); mn = Math.min(mn, F[c]);
      const cx = c % N, cy = (c / N) | 0;
      for (const [dx, dy] of NB) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const n = ny * N + nx;
        if (flat[n] && comp[n] < 0) { comp[n] = id; st.push(n); }
      }
    }
    compMin.push(mn);
  }
  for (let k = 0; k < N * N; k++) {
    if (!flat[k]) continue;
    const x = k % N, y = (k / N) | 0;
    let best = -1, bf = compMin[comp[k]];
    for (const [dx, dy] of NB) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const n = ny * N + nx;
      if (!flat[n] && F[n] < bf) { bf = F[n]; best = n; }
    }
    if (best >= 0) { G[k] = 0; pred[k] = best; level[k] = F[k]; heap.push(k, 0); }
  }
  while (heap.n) {
    const k = heap.pop();
    const gk = G[k];
    const x = k % N, y = (k / N) | 0;
    for (const [dx, dy] of NB) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const q = ny * N + nx;
      if (!flat[q]) continue;
      const central = Math.min(1, Math.max(0, distHigh[q]) / 7);
      const wander = 0.65 + 0.7 * (0.5 + 0.5 * nz(nx / 9, ny / 9));
      const cost = Math.hypot(dx, dy) * (0.45 + 0.9 * (1 - central)) * wander;
      if (gk + cost < G[q]) { G[q] = gk + cost; pred[q] = k; level[q] = level[k]; heap.push(q, G[q]); }
    }
  }
  for (let k = 0; k < N * N; k++) {
    if (!flat[k] || pred[k] < 0) continue;
    recv[k] = pred[k];
    F[k] = level[k] + 1e-6 * (G[k] + 1); // keeps the routing tree in topological order
  }
}

// --------------------------------------------------------- main entry
export function generateWorld(seed, progress) {
  const N = GRID;
  const geo = makeGeology(seed);
  const { H, D, corridor } = growRange(seed, geo, progress);
  progress?.('cutting the cliffs', 0.71);
  hollowPonds(H, D, corridor, seed);
  const H0 = Float32Array.from(H); // (the ground before the strata weathered: worldgen sample() weathers it again, finer)
  weatherStrata(H, geo);
  progress?.('filling the hollows', 0.72);
  const F = fill(H);

  // lakes: connected flooded regions; small pits are simply filled in
  const lakeId = new Int32Array(N * N).fill(-1);
  const flat = new Uint8Array(N * N);
  const lakes = [];
  const flooded = (k) => F[k] - H[k] > 0.6;
  for (let k = 0; k < N * N; k++) {
    if (lakeId[k] !== -1 || !flooded(k)) continue;
    const stack = [k], cells = [];
    lakeId[k] = -2;
    while (stack.length) {
      const c = stack.pop(); cells.push(c);
      const x = c % N, y = (c / N) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = x + NB[d][0], ny = y + NB[d][1];
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const q = ny * N + nx;
        if (lakeId[q] === -1 && flooded(q)) { lakeId[q] = -2; stack.push(q); }
      }
    }
    let level = 0, low = 1e9; for (const c of cells) { level = Math.max(level, F[c]); low = Math.min(low, H[c]); }
    // unglaciated mountains hold few natural lakes: only small, shallow basins stay as ponds;
    // larger ones are sediment-filled bottomland that the river meanders across
    if (cells.length >= 10 && cells.length <= 70 && level - low < 7) {
      const id = lakes.length;
      for (const c of cells) lakeId[c] = id;
      lakes.push({ id, level: level - 0.05, cells });
    } else for (const c of cells) { H[c] = F[c]; lakeId[c] = -3; flat[c] = 1; }
  }
  const distHigh = resolveFlats(F, H, flat, lakeId);
  for (let k = 0; k < N * N; k++) if (lakeId[k] < 0) lakeId[k] = -1;

  progress?.('following the water', 0.8);
  // D8 receivers on filled surface, accumulation
  const recv = new Int32Array(N * N).fill(-1);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = y * N + x;
    let best = -1, bs = 0;
    for (const [dx, dy] of NB) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const q = ny * N + nx;
      const s = (F[k] - F[q]) / Math.hypot(dx, dy);
      if (s > bs) { bs = s; best = q; }
    }
    recv[k] = best;
  }
  routeFlats(F, flat, recv, distHigh, seed);
  // accumulate in topological order of the drainage graph (upstream first), so flow is conserved
  const order = new Int32Array(N * N);
  {
    const indeg = new Int32Array(N * N);
    for (let k = 0; k < N * N; k++) if (recv[k] >= 0) indeg[recv[k]]++;
    let head = 0, tail = 0;
    for (let k = 0; k < N * N; k++) if (!indeg[k]) order[tail++] = k;
    while (head < tail) { const k = order[head++]; const r = recv[k]; if (r >= 0 && --indeg[r] === 0) order[tail++] = r; }
    if (tail < N * N) { for (let k = 0; k < N * N; k++) if (indeg[k] > 0) { recv[k] = -1; } }
  }
  const acc = new Float32Array(N * N).fill(1);
  for (let i = 0; i < order.length; i++) { const k = order[i]; if (recv[k] >= 0) acc[recv[k]] += acc[k]; }
  // the big river enters across the south edge carrying the runoff of ~220 km² upstream
  {
    const e = corridor[1];
    const ei = clamp(Math.round((e.x + HALF) / CELL - 0.5), 2, N - 3);
    // enter where the downstream path is longest (the gap), not where it spills straight back out
    let best = -1, bl = -1;
    for (let i = Math.max(1, ei - 10); i <= Math.min(N - 2, ei + 10); i++) {
      const k0 = (N - 3) * N + i;
      let k = k0, n = 0;
      while (k >= 0 && n < N * 4) { k = recv[k]; n++; }
      if (n > bl) { bl = n; best = k0; }
    }
    const INFLOW = 220e6 / (CELL * CELL);
    let k = best, n = 0;
    while (k >= 0 && n < N * 4) { acc[k] += INFLOW; k = recv[k]; n++; }
  }
  if (globalThis.__terrainDebug) globalThis.__terrainDebug = { acc, recv, F, flat, order };
  // channel initiation (Montgomery & Dietrich slope-area threshold): a channel head forms where
  // drainage area × slope² is large enough for overland and seepage flow to cut the soil.
  // Above it water moves through the soil; on sediment flats it spreads as sheet flow.
  const slopeOf = (k) => { const r = recv[k]; if (r < 0) return 0; const dx = (r % N) - (k % N), dy = ((r / N) | 0) - ((k / N) | 0); return Math.max(0, (H[k] - H[r]) / (Math.hypot(dx, dy) * CELL)); };
  const chan = new Uint8Array(N * N), chanIn = new Uint8Array(N * N), headCells = [];
  for (let i = 0; i < order.length; i++) {
    const k = order[i];
    const aHa = acc[k] * CELL * CELL / 1e4, S = slopeOf(k);
    const start = flat[k] ? aHa > 14 : (aHa > 1.2 && aHa * S * S > 0.16) || aHa > 14;
    if (chanIn[k] || start) {
      chan[k] = 1;
      if (!chanIn[k]) headCells.push(k);
      if (recv[k] >= 0) chanIn[recv[k]] = 1;
    }
  }
  const T = 70;
  const thr = (k) => (chan[k] ? 0 : 1e12);
  // Strahler stream order over the channel network (upstream cells are processed first)
  const strahler = new Uint8Array(N * N), maxIn = new Uint8Array(N * N), nMax = new Uint8Array(N * N);
  for (let i = 0; i < order.length; i++) {
    const k = order[i];
    if (acc[k] < thr(k)) continue;
    strahler[k] = maxIn[k] === 0 ? 1 : (nMax[k] >= 2 ? maxIn[k] + 1 : maxIn[k]);
    const r = recv[k];
    if (r >= 0 && acc[r] >= thr(r)) {
      if (strahler[k] > maxIn[r]) { maxIn[r] = strahler[k]; nMax[r] = 1; } else if (strahler[k] === maxIn[r]) nMax[r]++;
    }
  }

  // stream network -> polylines
  const isStream = (k) => acc[k] >= thr(k) && lakeId[k] < 0;
  const hasStreamIn = new Uint8Array(N * N);
  for (let k = 0; k < N * N; k++) if (isStream(k) && recv[k] >= 0) hasStreamIn[recv[k]] = 1;
  const visited = new Uint8Array(N * N);
  const rivers = [];
  const cellPos = (k) => [-HALF + ((k % N) + 0.5) * CELL, -HALF + (((k / N) | 0) + 0.5) * CELL];
  const heads = [];
  for (let k = 0; k < N * N; k++) if (isStream(k) && !hasStreamIn[k]) heads.push(k);
  // also start below lakes (outflows)
  for (let k = 0; k < N * N; k++) if (lakeId[k] >= 0 && recv[k] >= 0 && lakeId[recv[k]] < 0 && isStream(recv[k])) heads.push(recv[k]);
  heads.sort((a, b) => acc[b] - acc[a]);
  for (const h of heads) {
    if (visited[h]) continue;
    const pts = [];
    let k = h, prev = -1;
    while (k >= 0) {
      const [x, z] = cellPos(k);
      pts.push({ x, z, lvl: F[k], acc: acc[k], ord: strahler[k] });
      if (visited[k] && prev >= 0) break; // joined an existing stream
      visited[k] = 1;
      if (lakeId[k] >= 0) break;          // entered a lake
      prev = k; k = recv[k];
      if (k >= 0 && lakeId[k] >= 0) { const [lx, lz] = cellPos(k); pts.push({ x: lx, z: lz, lvl: F[k], acc: acc[k], ord: strahler[k] }); break; }
    }
    // the last point lies on the water it runs into: it keeps the stream's own size, not that water's
    if (pts.length >= 2) { const e = pts[pts.length - 1], q = pts[pts.length - 2]; if (e.acc > q.acc * 1.5) { e.acc = q.acc; e.ord = q.ord; } }
    if (pts.length >= 3) rivers.push(pts);
  }
  // a creek that reaches a bigger river's floodplain joins it there, instead of running alongside
  // it down the valley floor (a routing artefact of flat ground). And two streams whose flow lines come
  // into neighbouring cells meet right there: on gentle ground steepest descent can carry them down
  // side by side a cell apart for a hundred metres, two channels with a sliver of land between.
  {
    const HS = 32, hash = new Map(), key = (x, z) => Math.floor(x / HS) * 100003 + Math.floor(z / HS);
    const wOf = (a) => 2.0 * Math.pow(a * CELL * CELL / 1e6, 0.4);
    rivers.forEach((r, ri) => {
      const wHead = wOf(r[0].acc);
      let cut = -1, join = null;
      for (let i = 3; i < r.length - 1 && cut < 0; i++) {
        const p = r[i], wp = wOf(p.acc);
        for (let dx = -1; dx <= 1 && cut < 0; dx++) for (let dz = -1; dz <= 1 && cut < 0; dz++) {
          const a = hash.get(key(p.x + dx * HS, p.z + dz * HS)); if (!a) continue;
          for (const q of a) {
            const d = Math.hypot(q.x - p.x, q.z - p.z);
            if (q.w > wp * 2.2 && q.w > 2 && d < q.w * 2.2 + 12 && wHead < q.w) { cut = i; join = q; break; }
            // (neighbouring cells, the other no higher, and not much the smaller of the two)
            if (d < CELL * 1.5 && q.lvl <= p.lvl + 0.3 && q.acc > p.acc * 0.5) { cut = i; join = q; break; }
          }
        }
      }
      if (cut > 0) {
        // the stream it now joins carries its water from here on, not only from where they met before
        const R2 = rivers[join.ri], e = r[r.length - 1];
        let j1 = join.i; for (let j = join.i; j < R2.length; j++) if (Math.hypot(R2[j].x - e.x, R2[j].z - e.z) < 1) { j1 = j; break; }
        for (let j = join.i + 1; j < j1; j++) R2[j].acc += r[cut].acc;
        r.length = cut + 1; r.push({ x: join.x, z: join.z, lvl: Math.min(join.lvl, r[cut].lvl), acc: r[cut].acc, ord: r[cut].ord });
      }
      r.forEach((p, i) => { const k = key(p.x, p.z); let a = hash.get(k); if (!a) hash.set(k, (a = [])); a.push({ x: p.x, z: p.z, w: wOf(p.acc), lvl: p.lvl, acc: p.acc, ord: p.ord, ri, i }); });
    });
  }
  // The drainage knows only eight directions: a creek running a little south of east goes east, east, southeast,
  // east. Its line is eased (a Gaussian about 14 m wide along it) so it turns in bends, not corners. Biggest first
  // (the order they were traced in), each one's mouth moved with the point of the stream it runs into.
  {
    const moved = new Map(), key = (x, z) => Math.round((x + HALF) * 4) * 40009 + Math.round((z + HALF) * 4);
    for (const r of rivers) {
      const n = r.length, was = r.map((p) => key(p.x, p.z)), e = moved.get(was[n - 1]); if (e) { r[n - 1].x = e[0]; r[n - 1].z = e[1]; }
      if (Math.pow(r[n >> 1].acc * CELL * CELL / 1e6, 0.4) < 3) for (let it = 0; it < 6; it++) {
        let px = r[0].x, pz = r[0].z;
        for (let i = 1; i < n - 1; i++) { const p = r[i], q = r[i + 1], x = p.x, z = p.z; p.x = (px + 2 * x + q.x) / 4; p.z = (pz + 2 * z + q.z) / 4; px = x; pz = z; }
      }
      r.forEach((p, i) => { if (!moved.has(was[i])) moved.set(was[i], [p.x, p.z]); });
    }
  }
  // smooth (Chaikin) + meander, monotone water level
  const rr = mulberry32(seed + 5);
  const nM = makeSimplex(seed + 71);
  const out = [];
  for (let r of rivers) {
    for (let it = 0; it < 2; it++) {
      const s = [r[0]];
      for (let i = 0; i < r.length - 1; i++) {
        const a = r[i], b = r[i + 1];
        s.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25, lvl: a.lvl * 0.75 + b.lvl * 0.25, acc: a.acc * 0.75 + b.acc * 0.25, ord: a.ord });
        s.push({ x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75, lvl: a.lvl * 0.25 + b.lvl * 0.75, acc: a.acc * 0.25 + b.acc * 0.75, ord: b.ord });
      }
      s.push(r[r.length - 1]);
      r = s;
    }
    const pts = [];
    for (let i = 0; i < r.length; i++) {
      const p = r[i];
      // hydraulic geometry (Leopold & Maddock): discharge scales with drainage area,
      // regional curves for eastern US mountain streams (bankfull): width ≈ 4·A^0.4 m,
      // depth ≈ 0.3·A^0.3 m with A the drainage area in km²; response time grows with area
      const areaHa = p.acc * CELL * CELL / 10000, akm = areaHa / 100;
      // a creek starts as a seep a hand's width across and grows downstream
      const w = clamp(2.0 * Math.pow(akm, 0.4), 0.2, 20);
      const depth = clamp(0.3 * Math.pow(akm, 0.3) + 0.05, 0.08, 2.1);
      const resp = clamp(Math.log10(areaHa + 1) / 3.2, 0.05, 1);
      let x = p.x, z = p.z;
      if (i > 0 && i < r.length - 1) {
        const tx = r[i + 1].x - r[i - 1].x, tz = r[i + 1].z - r[i - 1].z, tl = Math.hypot(tx, tz) || 1;
        const m = nM(x / 90, z / 90) * 2.8 + nM(x / 34 + 50, z / 34) * 1.3;
        x += -tz / tl * m; z += tx / tl * m;
      }
      pts.push({ x, z, lvl: p.lvl, w, depth, resp, ord: p.ord || 1, area: areaHa });
    }
    for (let i = 1; i < pts.length; i++) pts[i].lvl = Math.min(pts[i].lvl, pts[i - 1].lvl);
    out.push(pts);
  }
  meanderRivers(out, H, seed);
  // A big river can't hold a mountain creek's gradient. Where the trunk comes in across the map
  // edge the filled ground hasn't been worn down to it, so its level would tumble metres in a few
  // dozen; instead it keeps a river's grade (worked up from its mouth) and cuts a gorge in.
  const graded = [];
  {
    const low = new Float32Array(N * N);
    for (const r of out) {
      if (r.length < 50 || Math.max(...r.map((p) => p.w)) < 6) continue;
      const s = [0]; for (let i = 1; i < r.length; i++) s.push(s[i - 1] + Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z));
      // (its bed is one long even grade: the steps of the ground it was traced over are worn out of it, a running
      // mean over a couple of hundred metres each way, which can't make it climb. The shoals below put the fall back
      // where hard rock would hold it)
      {
        const m0 = r.findIndex((p) => p.w >= 6), was = r.map((p) => p.lvl), n = r.length;
        for (let i = m0 + 1, a = m0, b = m0, sum = 0; i < n - 1; i++) {
          const R = Math.min(220, s[i] - s[m0], s[n - 1] - s[i]);
          while (b < n && s[b] <= s[i] + R) sum += was[b++];
          while (b > i + 1 && s[b - 1] > s[i] + R) sum -= was[--b];
          while (s[a] < s[i] - R) sum -= was[a++];
          while (a > m0 && s[a - 1] >= s[i] - R) sum += was[--a];
          r[i].lvl = sum / (b - a);
        }
        for (let i = Math.max(1, m0); i < n; i++) r[i].lvl = Math.min(r[i].lvl, r[i - 1].lvl);
      }
      const k0 = Math.floor(r.length * 0.25), n1 = r.length - 1;
      const Smax = Math.max(0.002, 2.5 * (r[k0].lvl - r[n1].lvl) / Math.max(1, s[n1] - s[k0]));
      for (let i = n1 - 1; i >= 0; i--) {
        if (r[i].w < 6) break; // only where the water is big: creeks above keep their own fall
        const lim = r[i + 1].lvl + Smax * (s[i + 1] - s[i]);
        if (r[i].lvl <= lim) continue;
        const dl = r[i].lvl - lim, p = r[i], R = p.w + 40;
        p.lvl = lim; graded.push([p.x | 0, p.z | 0, +dl.toFixed(2)]);
        const ci = Math.floor((p.x + HALF) / CELL), cj = Math.floor((p.z + HALF) / CELL), m = Math.ceil(R / CELL);
        for (let dj = -m; dj <= m; dj++) for (let di = -m; di <= m; di++) {
          const i2 = ci + di, j2 = cj + dj; if (i2 < 0 || j2 < 0 || i2 >= N || j2 >= N) continue;
          const d = Math.hypot(-HALF + (i2 + 0.5) * CELL - p.x, -HALF + (j2 + 0.5) * CELL - p.z), k = j2 * N + i2;
          low[k] = Math.max(low[k], dl * (1 - smoothstep(p.w + 6, R, d)));
        }
      }
    }
    for (let k = 0; k < N * N; k++) if (low[k] > 0) H[k] -= low[k];
  }
  // Shoals: a big river doesn't fall evenly. Where it crosses a hard ledge its fall gathers into a rapid,
  // with a long slow pool behind it; a few of these down its length (white water, a current no one can
  // wade, boulders in the bed). The fall is moved, not added: levels stay monotone.
  // They sit where the bed crosses hard rock: a sandstone bed (or the crystalline core) outcropping across
  // the channel, which the river can't wear down as fast as the shale above and below it.
  for (const r of out) {
    if (r.length < 200 || Math.max(...r.map((p) => p.w)) < 9) continue;
    const s2 = [0]; for (let i = 1; i < r.length; i++) s2.push(s2[i - 1] + Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z));
    const Lt = s2[r.length - 1], idx = (d) => { let i = 0; while (i < r.length - 1 && s2[i] < d) i++; return i; };
    const hard = []; // [along, how hard] where the bed isn't soft shale: sandstone, then the crystalline core, then limestone ledges
    for (let i = 0; i < r.length; i += 4) { const p = r[i], L = geo.layerAt(p.x, p.z, p.lvl - (p.depth || 1)); if (L !== 1 && s2[i] > 300 && s2[i] < Lt - 200) hard.push([s2[i], L === 0 ? 3 : L === 3 ? 2 : 1]); }
    hard.sort((a, b) => (b[1] - a[1]) || ((((a[0] * 7.3 + seed) % 97) / 97) - (((b[0] * 7.3 + seed) % 97) / 97)));
    const centres = []; for (const [c] of hard) { if (centres.length >= 4) break; if (centres.every((q) => Math.abs(q - c) > 450)) centres.push(c); }
    for (const c of centres) {
      const iUp = idx(c - 260), iC = idx(c), iDn = idx(c + 40);
      if (iDn <= iC + 1 || iC <= iUp + 2) continue;
      const A = r[iUp].lvl, B = r[iDn].lvl; if (A - B < 0.8) continue;
      for (let i = iUp; i <= iC; i++) r[i].lvl = A - (s2[i] - s2[iUp]) * 0.0004;
      const top = r[iC].lvl;
      for (let i = iC; i <= iDn; i++) r[i].lvl = top + (B - top) * (s2[i] - s2[iC]) / (s2[iDn] - s2[iC]);
      for (let i = iC; i <= iDn; i++) r[i].shoal = 1;
      // over the ledge the bed is shallow rock (worldgen shapeRiver breaks it into ribs along the strike)
      for (let i = Math.max(0, iC - 6); i <= Math.min(r.length - 1, iDn + 6); i++) { const f = i < iC ? 1 - (iC - i) / 7 : i > iDn ? 1 - (i - iDn) / 7 : 1; r[i].shoalB = Math.max(r[i].shoalB || 0, f); }
    }
  }

  // Mouths: a stream meets what it runs into at that water's level. Where its own fall would leave
  // it hanging above (a reach of the trunk graded lower, a lake), it cuts down to it over its last
  // stretch (comeDown). Biggest first, so every receiver is already final.
  {
    const ph = new Map(), key = (x, z) => Math.floor(x / 24) * 100003 + Math.floor(z / 24);
    out.forEach((r, ri) => r.forEach((p, i) => { const k = key(p.x, p.z); let a = ph.get(k); if (!a) ph.set(k, (a = [])); a.push(ri, i); }));
    const order = out.map((r, ri) => [ri, Math.max(...r.map((p) => p.area || 0))]).sort((a, b) => b[1] - a[1]).map((a) => a[0]);
    for (const ri of order) {
      const r = out[ri], e = r[r.length - 1];
      let recv = null;
      const lk = lakeId[clamp(Math.floor((e.z + HALF) / CELL), 0, N - 1) * N + clamp(Math.floor((e.x + HALF) / CELL), 0, N - 1)];
      if (lk >= 0) recv = lakes.find((L) => L.id === lk)?.level ?? null;
      else {
        let bd = 1e9;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          const a = ph.get((Math.floor(e.x / 24) + dx) * 100003 + Math.floor(e.z / 24) + dz); if (!a) continue;
          for (let j = 0; j < a.length; j += 2) {
            if (a[j] === ri) continue;
            const q = out[a[j]][a[j + 1]], d = Math.hypot(q.x - e.x, q.z - e.z) - q.w;
            if (d < 6 && d < bd) { bd = d; recv = q.lvl; }
          }
        }
      }
      if (recv === null || e.lvl <= recv + 0.25) continue;
      comeDown(r, recv + 0.05, 0.06);
    }
  }
  // Confluences: a tributary swings downstream to meet the bigger river at an acute angle (the D8
  // drainage brings it in square, or even against the current). Its last stretch is laid on a smooth
  // curve that enters about 50° to the flow, a little further down, its level grading evenly.
  {
    const ph = new Map(), key = (x, z) => Math.floor(x / 24) * 100003 + Math.floor(z / 24);
    out.forEach((r, ri) => r.forEach((p, i) => { const k = key(p.x, p.z); let a = ph.get(k); if (!a) ph.set(k, (a = [])); a.push(ri, i); }));
    out.forEach((r, ri) => {
      const n = r.length; if (n < 12) return;
      const e = r[n - 1];
      let rv = null, rvi = -1, bd = 1e9, rr = null;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const a = ph.get((Math.floor(e.x / 24) + dx) * 100003 + Math.floor(e.z / 24) + dz); if (!a) continue;
        for (let j = 0; j < a.length; j += 2) { if (a[j] === ri) continue; const q = out[a[j]][a[j + 1]]; if (!q) continue; const d = Math.hypot(q.x - e.x, q.z - e.z) - q.w; if (d < 6 && d < bd) { bd = d; rv = q; rvi = a[j + 1]; rr = out[a[j]]; } } // (a receiver re-laid already may be shorter now)
      }
      if (!rv || rv.w < e.w * 0.6) return; // (two creeks of a size meet the same way)
      const q0 = rr[Math.max(0, rvi - 2)], q1 = rr[Math.min(rr.length - 1, rvi + 2)], ql = Math.hypot(q1.x - q0.x, q1.z - q0.z) || 1, dx = (q1.x - q0.x) / ql, dz = (q1.z - q0.z) / ql;
      const t0 = r[Math.max(0, n - 6)], tl = Math.hypot(e.x - t0.x, e.z - t0.z) || 1, hx = (e.x - t0.x) / tl, hz = (e.z - t0.z) / tl;
      if (hx * dx + hz * dz > Math.cos(70 * Math.PI / 180)) return; // already meets it downstream
      // the stretch to re-lay: back up to Lc metres
      const Lc = Math.min(70, 25 + rv.w * 2.5);
      let j = n - 1, acc = 0; while (j > 1 && acc < Lc) { acc += Math.hypot(r[j].x - r[j - 1].x, r[j].z - r[j - 1].z); j--; }
      const P0 = r[j], a0 = r[Math.max(0, j - 3)], al = Math.hypot(P0.x - a0.x, P0.z - a0.z) || 1, T0 = [(P0.x - a0.x) / al, (P0.z - a0.z) / al];
      // which bank it comes in from, and the mouth moved downstream along the river's edge
      const side = Math.sign(-dz * (P0.x - rv.x) + dx * (P0.z - rv.z)) || 1, nx = -dz * side, nz = dx * side;
      const shift = acc * 0.45, E = { x: rv.x + dx * shift + nx * rv.w * 0.6, z: rv.z + dz * shift + nz * rv.w * 0.6 };
      const ang = 50 * Math.PI / 180, T1 = [dx * Math.cos(ang) - nx * Math.sin(ang), dz * Math.cos(ang) - nz * Math.sin(ang)];
      const L3 = acc / 3, B = [P0, { x: P0.x + T0[0] * L3, z: P0.z + T0[1] * L3 }, { x: E.x - T1[0] * L3, z: E.z - T1[1] * L3 }, E];
      const bez = (t) => { const u = 1 - t; return { x: u * u * u * B[0].x + 3 * u * u * t * B[1].x + 3 * u * t * t * B[2].x + t * t * t * B[3].x, z: u * u * u * B[0].z + 3 * u * u * t * B[1].z + 3 * u * t * t * B[2].z + t * t * t * B[3].z }; };
      const m = Math.max(3, Math.round(acc / 3)), tail = r.slice(j), lvl0 = P0.lvl, lvl1 = Math.min(e.lvl, lvl0);
      const fresh = [];
      for (let k = 1; k <= m; k++) {
        const t = k / m, p = bez(t), src = tail[Math.min(tail.length - 1, Math.round(t * (tail.length - 1)))];
        fresh.push({ ...src, x: p.x, z: p.z, lvl: lvl0 + (lvl1 - lvl0) * t, curv: 0, fall: false });
      }
      r.splice(j + 1, n - j - 1, ...fresh);
      // its curvature along the new bend (as meanderRivers measures it)
      for (let i = j + 1; i < r.length - 1; i++) {
        const A = r[i - 1], C = r[i], D = r[i + 1], ax = C.x - A.x, az = C.z - A.z, bx = D.x - C.x, bz = D.z - C.z, la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
        C.curv = clamp((ax * bz - az * bx) / (la * lb) / ((la + lb) / 2) * C.w * 2.5, -1, 1);
      }
    });
  }
  // Every mouth opens into the water it joins. A creek's line can end on its receiver's edge (where the
  // drainage met it, before the bigger river meandered), with that river's bank, or the gravel bar it drops
  // at a mouth, standing between the two waters. Its line is carried on into the receiver's channel, out to
  // where that water stands well over its bed, its level grading down to the receiver's, so its own
  // channel cuts the bank and the bar and the two waters meet.
  {
    const ph = new Map(), key = (x, z) => Math.floor(x / 24) * 100003 + Math.floor(z / 24);
    out.forEach((r, ri) => r.forEach((p, i) => { const k = key(p.x, p.z); let a = ph.get(k); if (!a) ph.set(k, (a = [])); a.push(ri, i); }));
    out.forEach((r, ri) => {
      const n = r.length; if (n < 4) return;
      const e = r[n - 1];
      let rv = null, rr = null, rvi = -1, bd = 1e9;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const a = ph.get((Math.floor(e.x / 24) + dx) * 100003 + Math.floor(e.z / 24) + dz); if (!a) continue;
        for (let j = 0; j < a.length; j += 2) { if (a[j] === ri) continue; const q = out[a[j]][a[j + 1]]; if (!q) continue; const d = Math.hypot(q.x - e.x, q.z - e.z) - q.w; if (d < 14 && d < bd) { bd = d; rv = q; rr = out[a[j]]; rvi = a[j + 1]; } }
      }
      if (!rv || rv.w < e.w * 0.6 || rv.fall) return;
      // a creek below the water it runs into is backed up to that water's level: its mouth drowned (into a
      // millpond or a beaver pond, metres up its own valley)
      // (all of the drowned stretch or none of it: stopping short would leave the water stepping uphill)
      const backUp = (L0, len) => {
        let i = r.length - 1, s2 = 0;
        for (; i >= 0; i--) { if (r[i].lvl >= L0) break; if (r[i].fall || r[i].ford || s2 > len) return; if (i) s2 += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z); }
        if (i < 0) return;
        for (let k = r.length - 1; k > i; k--) r[k].lvl = L0;
      };
      if (rv.pool) { if (e.lvl < rv.lvl) backUp(rv.lvl, 80); return; }
      // (the receiver's centre line near the mouth: the nearest point on its segments)
      let best = null, bdd = 1e9;
      for (let j = Math.max(0, rvi - 4); j < Math.min(rr.length - 1, rvi + 4); j++) {
        const A = rr[j], B = rr[j + 1], vx = B.x - A.x, vz = B.z - A.z, L2 = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((e.x - A.x) * vx + (e.z - A.z) * vz) / L2));
        const x = A.x + vx * t, z = A.z + vz * t, d = Math.hypot(e.x - x, e.z - z); if (d < bdd) { bdd = d; best = { x, z, lvl: A.lvl + (B.lvl - A.lvl) * t, w: A.w + (B.w - A.w) * t, fx: vx / Math.sqrt(L2), fz: vz / Math.sqrt(L2) }; }
      }
      const reach = best.w * 0.45; // (into the receiver as far as this from its centre line)
      if (e.lvl < best.lvl) backUp(best.lvl, 30);
      // and never hanging over it: a creek that comes to the edge well above the water it joins (no fall
      // there) has cut its last stretch down toward it
      const cutDown = () => { if (r[r.length - 1].fall || r.slice(-12).some((p) => p.fall)) return; comeDown(r, best.lvl + 0.02, 0.09); };
      if (bdd <= reach + 0.5) { cutDown(); return; }
      // on toward the centre line, swinging a little downstream with the current
      const ox = (e.x - best.x) / (bdd || 1), oz = (e.z - best.z) / (bdd || 1), sh = Math.min(best.w * 0.4, (bdd - reach) * 0.5); // (not so far it runs inside the other)
      const T = { x: best.x + ox * reach + best.fx * sh, z: best.z + oz * reach + best.fz * sh };
      const L = Math.hypot(T.x - e.x, T.z - e.z), m = Math.max(1, Math.ceil(L / 2)), l1 = Math.min(e.lvl, Math.max(best.lvl, e.lvl - 0.6));
      // (a creek below its receiver is backed up to the receiver's level, the last stretch with it)
      const lvl0 = r[n - 1].lvl;
      for (let k = 1; k <= m; k++) { const t = k / m; r.push({ ...e, x: e.x + (T.x - e.x) * t, z: e.z + (T.z - e.z) * t, lvl: lvl0 + (Math.min(lvl0, Math.max(l1, best.lvl)) - lvl0) * t, curv: 0, fall: false, pool: false, dam: false }); }
      cutDown();
    });
  }
  // Bottomland: within the reach a stream's floods spread over, the ground stands at least just above
  // its normal level (the erosion's filled pits beside a channel would otherwise sit as standing water
  // metres below it). Baked into the height grid, so roads, the railroad and homeplaces are laid out on
  // the same ground the terrain shows. (The reach: worldgen ribbonReach, same formula.)
  {
    const reachOf = (p) => { const steep = 0; const flood = (1 + 9 * (p.resp ?? 0.5)) * Math.max(0.12, Math.min(1, 1 - steep * 10)); const bottom = (p.resp ?? 0) > 0.75 && !p.pool ? p.w * 2.2 * smoothstep(0.75, 0.95, p.resp) : 0; return p.w * 1.15 + flood + bottom; };
    const lift = new Float32Array(N * N).fill(-1e9);
    for (const r of out) for (let i = 0; i < r.length; i += 2) {
      const p = r[i]; if (p.pool) continue;
      const R = reachOf(p), ci = Math.floor((p.x + HALF) / CELL), cj = Math.floor((p.z + HALF) / CELL), m = Math.ceil(R / CELL);
      for (let dj = -m; dj <= m; dj++) for (let di = -m; di <= m; di++) {
        const i2 = ci + di, j2 = cj + dj; if (i2 < 0 || j2 < 0 || i2 >= N || j2 >= N) continue;
        const d = Math.hypot(-HALF + (i2 + 0.5) * CELL - p.x, -HALF + (j2 + 0.5) * CELL - p.z);
        if (d > R || d < p.w) continue;
        const k = j2 * N + i2, target = p.lvl + 0.12 - smoothstep(R - 8, R, d) * 6;
        if (target > lift[k]) lift[k] = target;
      }
    }
    for (let k = 0; k < N * N; k++) if (lift[k] > H[k] && lakeId[k] < 0) H[k] = lift[k];
  }

  progress?.('reading the land', 0.88);
  // topographic position (ridge vs cove) and moisture
  const tpi = new Float32Array(N * N);
  const blur = boxBlur(H, 6);
  for (let k = 0; k < N * N; k++) tpi[k] = H[k] - blur[k];
  // distance to water (cells), two-pass chamfer
  const dist = new Float32Array(N * N).fill(1e9);
  for (let k = 0; k < N * N; k++) if (chan[k] || lakeId[k] >= 0) dist[k] = 0;
  chamfer(dist);
  const moist = new Float32Array(N * N);
  for (let k = 0; k < N * N; k++) {
    const near = Math.exp(-dist[k] * CELL / 55);
    const flow = clamp(Math.log10(acc[k]) / 3.2, 0, 1);
    moist[k] = clamp(near * 0.5 + flow * 0.3 + clamp(-tpi[k] / 25, -0.3, 0.3) + 0.15, 0, 1);
  }

  const lakeOut = lakes.map((L) => ({ id: L.id, level: L.level, cells: Int32Array.from(L.cells) }));
  const bigRiver = rivers.reduce((b, r) => (Math.max(...r.map((p) => p.acc)) > (b ? Math.max(...b.map((p) => p.acc)) : 0) ? r : b), null); // (the trunk: the big inflow)
  // (nothing is built in a creek: neither where the drainage has it nor where it has swung to since)
  const inCreek = Uint8Array.from(chan); for (const r of out) for (const p of r) inCreek[clamp(Math.floor((p.z + HALF) / CELL), 0, N - 1) * N + clamp(Math.floor((p.x + HALF) / CELL), 0, N - 1)] = 1;
  const { sites, settle } = pickSites(H, F, acc, lakeId, tpi, seed, inCreek, bigRiver);
  const feat = features(H, acc, chan, flat, headCells, out, sites, settle, tpi, seed, geo, lakeId, D, lakeOut);
  progress?.('drawing the map', 0.96);
  return { seed, recv, H, H0, D, moist, tpi, lakeId, lakes: lakeOut, rivers: out, sites, graded, ...feat };
}

// A creek that ends above the water it joins cuts down to it: the whole of the drop at its mouth, less and less going up,
// nothing once it has gained `grade` on its own fall. (It keeps its own fall under that. Held to a grade of its own
// instead, on a hill steeper than that it never came up to its bed again, and ran in a trench to its very head,
// a hundred metres down.) So no part of it is cut deeper than the drop it had to make.
function comeDown(r, lvl, grade) {
  const n = r.length, D = r[n - 1].lvl - lvl; if (D <= 0) return;
  for (let i = n - 1, s = 0; i >= 0 && s * grade < D; i--) { r[i].lvl -= D - s * grade; if (i) s += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z); }
}

// Meanders. A river on a gentle gradient with room on its floodplain swings from side to side:
// bend wavelength ~11 channel widths, amplitude up to ~1.2 widths (Leopold & Wolman), skewed
// by a third harmonic so loops lean downstream (Kinoshita). Steep mountain creeks are held to
// their bedrock valleys, and no river swings further than its valley floor lets it.
// Afterwards each point carries its bend curvature: point bars build on the inside of bends,
// the outside is cut into a steep bank over a deep pool (see worldgen sample()).
function meanderRivers(rivers, H, seed) {
  const N = GRID, nP = makeSimplex(seed + 83), nA = makeSimplex(seed + 89);
  const hAt = (x, z) => H[clamp(Math.floor((z + HALF) / CELL), 0, N - 1) * N + clamp(Math.floor((x + HALF) / CELL), 0, N - 1)];
  const HS = 24, hash = new Map();
  const key = (x, z) => Math.floor(x / HS) * 100003 + Math.floor(z / HS);
  for (const r of rivers) {
    const n = r.length;
    for (const p of r) { p.ox = p.x; p.oz = p.z; }
    if (n < 6) { for (const p of r) p.curv = 0; continue; }
    const s = new Float32Array(n);
    for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z);
    const L = s[n - 1];
    // the valley axis: smoothed normals
    const nx = new Float32Array(n), nz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = r[Math.max(0, i - 8)], b = r[Math.min(n - 1, i + 8)];
      const tx = b.x - a.x, tz = b.z - a.z, tl = Math.hypot(tx, tz) || 1;
      nx[i] = -tz / tl; nz[i] = tx / tl;
    }
    // how far it may swing each way: gradient and the width of the valley floor
    const aL = new Float32Array(n), aR = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = r[i], w = p.w;
      const i0 = Math.max(0, i - 20), i1 = Math.min(n - 1, i + 20);
      const S = (r[i0].lvl - r[i1].lvl) / Math.max(1, s[i1] - s[i0]);
      const Amax = w < 0.6 ? 0 : (2.4 * w + 2) * smoothstep(0.03, 0.005, S);
      if (Amax < 0.5) continue;
      for (const [side, arr] of [[1, aL], [-1, aR]]) {
        let room = Amax;
        for (let d = 2; d <= Amax + w + 4; d += 2) if (hAt(p.x + nx[i] * d * side, p.z + nz[i] * d * side) > p.lvl + 1.6) { room = d - w - 2; break; }
        arr[i] = clamp(room, 0, Amax);
      }
    }
    // smooth the envelopes along the river so the swing grows and fades over a bend or two
    const smoothEnv = (A) => {
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const R = Math.max(4, Math.round(r[i].w * 6)); let a = 0, c = 0;
        for (let j = Math.max(0, i - R); j <= Math.min(n - 1, i + R); j++) { a += A[j]; c++; }
        out[i] = Math.min(A[i] * 1.5 + 0.5, a / c);
      }
      return out;
    };
    const eL = smoothEnv(aL), eR = smoothEnv(aR);
    let phi = (nP(r[0].x / 500, r[0].z / 500) + 1) * 3.14;
    const disp = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const w = r[i].w, ds = i ? s[i] - s[i - 1] : 0;
      phi += 6.2832 * ds / Math.max(14, 22 * w * (1 + 0.25 * nP(s[i] / 300, r[0].x / 900)));
      const taper = smoothstep(0, 30 + 4 * w, s[i]) * smoothstep(0, 30 + 4 * w, L - s[i]);
      const y = (Math.sin(phi) + 0.22 * Math.sin(3 * phi + 1.1)) / 1.1 * (0.75 + 0.25 * nA(s[i] / (60 * Math.max(1, w)), r[0].z / 900));
      disp[i] = (y >= 0 ? y * eL[i] : y * eR[i]) * taper;
    }
    for (let i = 0; i < n; i++) { r[i].x += nx[i] * disp[i]; r[i].z += nz[i] * disp[i]; }
    // where it joins a river already laid out, follow that river's swing into the confluence
    const end = r[n - 1];
    let best = null, bd = 14;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const a = hash.get(key(end.ox + dx * HS, end.oz + dz * HS)); if (!a) continue;
      for (const q of a) { const d = Math.hypot(q.ox - end.ox, q.oz - end.oz); if (d < bd) { bd = d; best = q; } }
    }
    if (best) {
      const Lb = Math.min(L * 0.6, 40 + 6 * best.w);
      for (let i = 0; i < n; i++) { const f = smoothstep(L - Lb, L, s[i]); r[i].x += best.dx * f; r[i].z += best.dz * f; }
    }
    for (const p of r) {
      const k = key(p.ox, p.oz); let a = hash.get(k); if (!a) hash.set(k, (a = []));
      a.push({ ox: p.ox, oz: p.oz, dx: p.x - p.ox, dz: p.z - p.oz, w: p.w });
    }
    // signed bend curvature × width: + bends to the left (the inside of the bend is the left bank)
    // measured at the channel's own scale (a width or so either side), not the wiggles of the line
    const kap = new Float32Array(n), K = (i) => clamp(Math.round(r[i].w * 1.2), 2, 24);
    for (let i = 0; i < n; i++) {
      const k = K(i), i0 = Math.max(0, i - k), i1 = Math.min(n - 1, i + k);
      if (i1 - i < 2 || i - i0 < 2) continue;
      const ax = r[i].x - r[i0].x, az = r[i].z - r[i0].z, bx = r[i1].x - r[i].x, bz = r[i1].z - r[i].z;
      const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
      kap[i] = (ax * bz - az * bx) / (la * lb) / ((la + lb) / 2);
    }
    for (let i = 0; i < n; i++) {
      const k = K(i); let a = 0, c = 0; for (let j = Math.max(0, i - k); j <= Math.min(n - 1, i + k); j++) { a += kap[j]; c++; }
      r[i].curv = clamp(a / c * r[i].w * 2.5, -1, 1);
    }
  }
}

function boxBlur(H, r) {
  const N = GRID, tmp = new Float32Array(N * N), out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) { let s = 0, c = 0; for (let x = -r; x < N + r; x++) { if (x + r < N) { s += H[y * N + Math.min(N - 1, x + r)]; c++; } if (x - r - 1 >= 0) { s -= H[y * N + x - r - 1]; c--; } if (x >= 0 && x < N) tmp[y * N + x] = s / c; } }
  for (let x = 0; x < N; x++) { let s = 0, c = 0; for (let y = -r; y < N + r; y++) { if (y + r < N) { s += tmp[Math.min(N - 1, y + r) * N + x]; c++; } if (y - r - 1 >= 0) { s -= tmp[(y - r - 1) * N + x]; c--; } if (y >= 0 && y < N) out[y * N + x] = s / c; } }
  return out;
}
function chamfer(D) {
  const N = GRID, a = 1, b = 1.414;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = y * N + x; let v = D[k];
    if (x > 0) v = Math.min(v, D[k - 1] + a);
    if (y > 0) { v = Math.min(v, D[k - N] + a); if (x > 0) v = Math.min(v, D[k - N - 1] + b); if (x < N - 1) v = Math.min(v, D[k - N + 1] + b); }
    D[k] = v;
  }
  for (let y = N - 1; y >= 0; y--) for (let x = N - 1; x >= 0; x--) {
    const k = y * N + x; let v = D[k];
    if (x < N - 1) v = Math.min(v, D[k + 1] + a);
    if (y < N - 1) { v = Math.min(v, D[k + N] + a); if (x < N - 1) v = Math.min(v, D[k + N + 1] + b); if (x > 0) v = Math.min(v, D[k + N - 1] + b); }
    D[k] = v;
  }
}

// --------------------------------------------------------- where people would have built
// ------------------------------------------------------- natural features that follow from the land
// the ground levelled round what is built (m, half across; worldgen's pads, which have the same), with a bank 16 m wide round that
const YARD = { town: 34, ghosttown: 48, lookout: 9, camp: 7, start: 6, shack: 7, mill: 7, homestead: 13, still: 13, factory: 21 };
function features(H, acc, chan, flat, headCells, rivers, sites, settle, tpi, seed, geo, lakeId, fine, lakes) {
  const N = GRID, rnd = mulberry32(seed + 909);
  const start = sites.find((s) => s.kind === 'start');
  const pos = (k) => ({ x: -HALF + ((k % N) + 0.5) * CELL, z: -HALF + (((k / N) | 0) + 0.5) * CELL, h: H[k] });
  const slopeAt = (k) => { const x = k % N, y = (k / N) | 0; if (x < 1 || y < 1 || x > N - 2 || y > N - 2) return 0; return Math.hypot(H[k + 1] - H[k - 1], H[k + N] - H[k - N]) / (2 * CELL); };
  const gradAt = (k) => [(H[k + 1] - H[k - 1]) / (2 * CELL), (H[k + N] - H[k - N]) / (2 * CELL)];
  const cellOf2 = (x, z) => clamp(Math.floor((z + HALF) / CELL), 1, N - 2) * N + clamp(Math.floor((x + HALF) / CELL), 1, N - 2);
  const clearOf = (p, d, list = sites) => list.every((s) => Math.hypot(s.x - p.x, s.z - p.z) > d);
  const awayFromStart = (p, d) => !start || Math.hypot(start.x - p.x, start.z - p.z) > d;

  // the trunk river: the polyline carrying the big inflow
  const trunk = rivers.reduce((b, r) => (Math.max(...r.map((p) => p.area)) > (b ? Math.max(...b.map((p) => p.area)) : 0) ? r : b), null);

  // The railroad. In some worlds it only dips in over one edge and out again (town.dip, pickSites): the same
  // engineer's prices, but with no river to follow. In the rest it is laid up the big river's valley from map edge to map edge on the flag stop's side,
  // a few rods back from the water, on easy curves and a gentle grade, and above the highest flood:
  // cut into the valley side, built out on fills, carried over the creeks on trestles. It runs
  // through the flag stop. (Terrain shaping: worldgen sample(); ties, rails, trestles: landmarks.)
  let rail = null, tunnels = [];
  const town = sites.find((s) => s.kind === 'town');
  if (trunk && town) {
    const T = [];
    for (let i = 0, a = 1e9; i < trunk.length; i++) { if (i) a += Math.hypot(trunk[i].x - trunk[i - 1].x, trunk[i].z - trunk[i - 1].z); if (a >= 8 || i === trunk.length - 1) { T.push(trunk[i]); a = 0; } }
    const smooth = (P, K) => P.map((p, i) => { let x = 0, z = 0, n = 0; for (let j = Math.max(0, i - K); j <= Math.min(P.length - 1, i + K); j++) { const w = 1 - Math.abs(j - i) / (K + 1); x += P[j].x * w; z += P[j].z * w; n += w; } return { x: x / n, z: z / n }; });
    const tang = (P, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / l, (b.z - a.z) / l]; };
    // The route: the cheapest way, as a railroad engineer would weigh it, from the flag stop out to the map
    // edge near each end of the big river. Every 8 m cell has a price per metre of line through it:
    //   - the line wants to run a few metres above the river's highest flood (its natural grade, falling
    //     with the river): ground above that is a cutting, dearer the deeper; past ~22 m of rock above the
    //     rails it is a tunnel, priced by its length alone, so a tunnel through a spur competes with the
    //     long way round it
    //   - ground below it is a fill, and past a dozen metres a trestle
    //   - crossing the big river or a lake is very dear, a creek a little (a short bridge)
    // Dijkstra from the flag stop over the grid; the line to each end is the path back from the best edge
    // cell near that end of the river. (Smoothed to railway curves and graded after.)
    const NN = N * N, want = new Float32Array(NN).fill(NaN), Q = new Int32Array(NN); let qh = 0, qt = 0;
    for (const p of T) { const k = cellOf2(p.x, p.z); if (Number.isNaN(want[k])) { want[k] = p.lvl + (p.resp ?? 0.9) * 3 * 1.2 + 3; Q[qt++] = k; } }
    while (qh < qt) { const k = Q[qh++], x = k % N, y = (k / N) | 0; for (let d = 0; d < 4; d++) { const nx = x + NB[d][0], ny = y + NB[d][1]; if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue; const n = ny * N + nx; if (Number.isNaN(want[n])) { want[n] = want[k]; Q[qt++] = n; } } }
    // (and it has to meet the flag stop at its own ground: near the town the line wants to be at the town's
    // height, falling away from it at the ruling grade)
    // (a line that only dips in has no river to keep to: from there it wants the ground itself, as far as the grade lets it
    // follow, and near the river, still, to be over its floods)
    const dip = !!town.dip, nearT = new Uint8Array(NN);
    if (dip) {
      for (const p of T) { const ci = Math.round((p.x + HALF) / CELL), cj = Math.round((p.z + HALF) / CELL); for (let j = Math.max(0, cj - 24); j <= Math.min(N - 1, cj + 24); j++) for (let i = Math.max(0, ci - 24); i <= Math.min(N - 1, ci + 24); i++) nearT[j * N + i] = 1; }
      const tH = H[cellOf2(town.x, town.z)]; for (let k = 0; k < NN; k++) { const d = Math.hypot(-HALF + ((k % N) + 0.5) * CELL - town.x, -HALF + (((k / N) | 0) + 0.5) * CELL - town.z), w = clamp(H[k], tH - 0.018 * d, tH + 0.018 * d); want[k] = nearT[k] ? Math.max(w, want[k]) : w; }
    } else { const tH = H[cellOf2(town.x, town.z)]; for (let k = 0; k < NN; k++) { const d = Math.hypot(-HALF + ((k % N) + 0.5) * CELL - town.x, -HALF + (((k / N) | 0) + 0.5) * CELL - town.z); want[k] = Math.max(want[k], tH - 0.018 * d); } }
    const price = new Float32Array(NN);
    for (let k = 0; k < NN; k++) {
      const dz = H[k] - want[k];
      let c = 1 + (dz > 0 ? (dz < 22 ? dz * dz * 0.0045 : 2.6) : Math.min(-dz, 12) * 0.04 + Math.max(0, -dz - 12) * 0.22);
      if (lakeId[k] >= 0) c += 400;
      price[k] = c;
    }
    for (const r of rivers) for (const q of r) { // stream channels: the big river all but uncrossable, creeks a short bridge
      const big = r === trunk, R = (big ? q.w + 10 : q.w + 2) / CELL, ci = (q.x + HALF) / CELL - 0.5, cj = (q.z + HALF) / CELL - 0.5;
      for (let j = Math.floor(cj - R); j <= Math.ceil(cj + R); j++) for (let i = Math.floor(ci - R); i <= Math.ceil(ci + R); i++) { if (i < 0 || j < 0 || i >= N || j >= N || Math.hypot(i - ci, j - cj) > R) continue; const k = j * N + i; price[k] = Math.max(price[k], big ? 220 : 4); }
    }
    const k0 = cellOf2(town.x, town.z), cx = (k) => -HALF + ((k % N) + 0.5) * CELL, cz = (k) => -HALF + (((k / N) | 0) + 0.5) * CELL;
    const routes = () => {
      const dist = new Float64Array(NN).fill(Infinity), prev = new Int32Array(NN).fill(-1), done = new Uint8Array(NN), heap = new Heap(NN * 8);
      dist[k0] = 0; heap.push(k0, 0);
      while (heap.n) {
        const k = heap.pop(); if (done[k]) continue; done[k] = 1; const dv = dist[k];
        const x = k % N, y = (k / N) | 0;
        for (let d = 0; d < 8; d++) {
          const nx = x + NB[d][0], ny = y + NB[d][1]; if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
          const n = ny * N + nx, nd = dv + (price[k] + price[n]) * 0.5 * (d < 4 ? 1 : 1.4142);
          if (!done[n] && nd < dist[n] - 1e-9) { dist[n] = nd; prev[n] = k; heap.push(n, nd); }
        }
      }
      return { dist, prev };
    };
    const edgeCells = []; for (let i = 0; i < N; i++) edgeCells.push(i, (N - 1) * N + i, i * N, i * N + N - 1);
    let F = routes();
    // (to an end of the river; or, for a line that dips in, wherever along the edge it can get out cheapest)
    const pick = (end, away, apart = 1500) => { let best = -1, bs = Infinity; for (const k of edgeCells) { if (away >= 0 && Math.hypot(cx(k) - cx(away), cz(k) - cz(away)) < apart) continue; const sc = F.dist[k] + (end ? 2 * Math.hypot(cx(k) - end.x, cz(k) - end.z) / CELL : 0); if (sc < bs) { bs = sc; best = k; } } return best; };
    const back = (e) => { const P = []; for (let k = e; k >= 0; k = F.prev[k]) P.push({ x: cx(k), z: cz(k) }); return P; }; // edge -> town
    const eA = pick(dip ? null : T[0], -1), pa = back(eA);
    if (dip) { // (the way out is not the way in: it leaves the flag stop by the other end of the platform and keeps clear of the first arm)
      const h = pa[Math.max(0, pa.length - 36)], hl = Math.hypot(h.x - town.x, h.z - town.z) || 1, hx = (h.x - town.x) / hl, hz = (h.z - town.z) / hl;
      const tI = k0 % N, tJ = (k0 / N) | 0;
      for (let j = -44; j <= 44; j++) for (let i = -44; i <= 44; i++) { const r = Math.hypot(i, j), x = tI + i, y = tJ + j; if (r < 4 || r > 44 || x < 0 || y < 0 || x >= N || y >= N) continue; if ((i * hx + j * hz) / r > -0.35) price[y * N + x] += 60; }
      for (const p of pa) { const ci = Math.round((p.x + HALF) / CELL - 0.5), cj = Math.round((p.z + HALF) / CELL - 0.5); if (Math.hypot(ci - tI, cj - tJ) < 34) continue; for (let j = -30; j <= 30; j++) for (let i = -30; i <= 30; i++) { const x = ci + i, y = cj + j; if (x < 0 || y < 0 || x >= N || y >= N || Math.hypot(i, j) > 30) continue; price[y * N + x] = Math.max(price[y * N + x], 60); } }
      F = routes();
    }
    const eB = dip ? pick(null, eA, 700) : pick(T[T.length - 1], eA), pb = back(eB).reverse();
    let L = smooth(smooth([...pa, ...pb.slice(1)], 7), 7); // (railway curves: about ±60 m)
    // resampled every 8 m
    { const out = [L[0]]; let acc = 0; for (let i = 1; i < L.length; i++) { const d = Math.hypot(L[i].x - L[i - 1].x, L[i].z - L[i - 1].z); acc += d; if (acc >= 8) { out.push(L[i]); acc = 0; } } L = out; }
    // through the flag stop: a long, smooth bend over to it
    {
      let li = 0, ld = 1e9; L.forEach((p, i) => { const d = Math.hypot(p.x - town.x, p.z - town.z); if (d < ld) { ld = d; li = i; } });
      const dx = town.x - L[li].x, dz = town.z - L[li].z;
      L = L.map((p, i) => { const f = Math.exp(-((((i - li) * 8) / 320) ** 2)); return { x: p.x + dx * f, z: p.z + dz * f }; });
    }
    // and clear of the river itself where it swings in, of where you start, and of any creek it would
    // run alongside (it crosses creeks, square-ish, on a trestle; it doesn't hug their banks)
    const cH = new Map(), cK = (x, z) => Math.floor(x / 24) * 100003 + Math.floor(z / 24);
    for (const r of rivers) if (r !== trunk) for (let i = 1; i < r.length - 1; i++) { const q = r[i]; if (q.w < 0.6) continue; const k = cK(q.x, q.z); let a = cH.get(k); if (!a) cH.set(k, (a = [])); a.push({ q, tx: r[i + 1].x - r[i - 1].x, tz: r[i + 1].z - r[i - 1].z }); }
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < L.length; i++) {
        const p = L[i];
        if (Math.hypot(p.x - town.x, p.z - town.z) > 60) {
          const a0 = L[Math.max(0, i - 2)], a1 = L[Math.min(L.length - 1, i + 2)], ll = Math.hypot(a1.x - a0.x, a1.z - a0.z) || 1, lx = (a1.x - a0.x) / ll, lz = (a1.z - a0.z) / ll;
          for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const c of cH.get((Math.floor(p.x / 24) + dx) * 100003 + Math.floor(p.z / 24) + dz) || []) {
            const q = c.q, d = Math.hypot(p.x - q.x, p.z - q.z), need = q.w + 12;
            if (d >= need) continue;
            const cl = Math.hypot(c.tx, c.tz) || 1, par = Math.abs((c.tx * lx + c.tz * lz) / cl);
            if (par < 0.6) continue; // a crossing
            const k = (need - d) / Math.max(d, 0.1) * 0.5; p.x += (p.x - q.x) * k; p.z += (p.z - q.z) * k;
          }
        }
        for (let j = dip ? 0 : Math.max(0, i - 60); j < (dip ? T.length : Math.min(T.length, i + 60)); j++) {
          const q = T[j], d = Math.hypot(p.x - q.x, p.z - q.z), need = q.w + 14;
          if (d < need && Math.hypot(p.x - town.x, p.z - town.z) > 60) { const k = (need - d) / Math.max(d, 0.1); p.x += (p.x - q.x) * k; p.z += (p.z - q.z) * k; }
        }
        if (start) { const d = Math.hypot(p.x - start.x, p.z - start.z); if (d < 70) { const k = (70 - d) / Math.max(d, 0.1); p.x += (p.x - start.x) * k; p.z += (p.z - start.z) * k; } }
      }
      L = smooth(L, 4);
    }
    // smoothing draws the ends in: carry each end on along its own heading, out across the map edge
    for (const end of [0, 1]) {
      if (end) L.reverse();
      // (by the lowest way out: of the headings within a right angle of the line's own, the one that
      // climbs least above a grade line from here, as the line would leave by the valley, not over a ridge)
      const b = L[0], h0 = H[cellOf2(b.x, b.z)], [bx, bz] = tang(L, 2), a0 = Math.atan2(-bz, -bx);
      const ex = HALF - Math.abs(b.x), ez = HALF - Math.abs(b.z);
      let best = Math.min(ex, ez) < 200 ? { ux: ex < ez ? Math.sign(b.x) : 0, uz: ex < ez ? 0 : Math.sign(b.z) } : null; // (close to the edge already: straight out)
      if (!best) for (let da = -1.5; da <= 1.5; da += 0.125) {
        const ux = Math.cos(a0 + da), uz = Math.sin(a0 + da); let cost = 0, n = 0, x = b.x, z = b.z;
        while (Math.abs(x) < HALF && Math.abs(z) < HALF && n < 400) { x += ux * 8; z += uz * 8; n++; const g = H[cellOf2(x, z)], gl = h0 + 8 * n * 0.018 * Math.sign(g - h0); cost += Math.max(0, Math.abs(g - h0) - 8 * n * 0.018 - 10) + 0.4; }
        if (!best || cost < best.cost) best = { cost, ux, uz };
      }
      for (let k = 0; k < 400 && Math.abs(L[0].x) < HALF && Math.abs(L[0].z) < HALF; k++) L.unshift({ x: L[0].x + best.ux * 8, z: L[0].z + best.uz * 8 });
      if (end) L.reverse();
    }
    L = smooth(L, 3).filter((p) => Math.abs(p.x) < HALF - 2 && Math.abs(p.z) < HALF - 2);
    // last of all, through the flag stop's platform exactly (a long, gentle bend)
    {
      let li = 0, ld = 1e9; L.forEach((p, i) => { const d = Math.hypot(p.x - town.x, p.z - town.z); if (d < ld) { ld = d; li = i; } });
      const dx = town.x - L[li].x, dz = town.z - L[li].z;
      L = L.map((p, i) => { const f = Math.exp(-((((i - li) * 8) / 240) ** 2)); return { x: p.x + dx * f, z: p.z + dz * f }; });
    }
    // no backward steps (where a sharp swing and the smoothing fold the line on itself)
    for (let i = 2; i < L.length; i++) { const ax = L[i - 1].x - L[i - 2].x, az = L[i - 1].z - L[i - 2].z, bx = L[i].x - L[i - 1].x, bz = L[i].z - L[i - 1].z; if (ax * bx + az * bz <= 0) { L.splice(i - 1, 1); i = Math.max(2, i - 2); } }
    // the grade: cut and fill balanced to a 1.8% ruling grade, never below the highest flood plus a
    // margin, and level with the platform at the flag stop
    const n = L.length, G = 0.018, ds = [0];
    for (let i = 1; i < n; i++) ds.push(Math.hypot(L[i].x - L[i - 1].x, L[i].z - L[i - 1].z));
    const near = (p) => { let b = null, bd = 1e9; for (const q of T) { const d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; if (d < bd) { bd = d; b = q; } } return b; };
    const gr = L.map((p) => H[cellOf2(p.x, p.z)]), g2 = gr.map((_, i) => { let a = 0, m = 0; for (let j = Math.max(0, i - 4); j <= Math.min(n - 1, i + 4); j++) { a += gr[j]; m++; } return a / m; });
    // over every creek it crosses the bed stands high enough for a bridge opening above the water
    const cpts = new Map(), ck = (x, z) => Math.floor(x / 16) * 100003 + Math.floor(z / 16);
    for (const r of rivers) if (r !== trunk) for (const q of r) { const k = ck(q.x, q.z); let a = cpts.get(k); if (!a) cpts.set(k, (a = [])); a.push(q); }
    const creekFloor = (p) => { let f = -1e9; for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const q of cpts.get((Math.floor(p.x / 16) + dx) * 100003 + Math.floor(p.z / 16) + dz) || []) if (Math.hypot(q.x - p.x, q.z - p.z) < q.w + 6) f = Math.max(f, q.lvl + 1.6 + (q.resp ?? 0.4) * 1.8); return f; };
    // (a creek crossing the hill far over a planned tunnel is no bridge to clear)
    const flood = L.map((p) => { const q = near(p), deep = H[cellOf2(p.x, p.z)] - want[cellOf2(p.x, p.z)] > 18; return Math.max(dip && Math.hypot(q.x - p.x, q.z - p.z) > 190 ? -1e9 : q.lvl + (q.resp ?? 0.9) * 3 * 1.2 + 1.2, deep ? -1e9 : creekFloor(p)); });
    const lo = g2.slice(), hi = g2.slice();
    for (let i = 1; i < n; i++) { lo[i] = Math.min(lo[i], lo[i - 1] + G * ds[i]); hi[i] = Math.max(hi[i], hi[i - 1] - G * ds[i]); }
    for (let i = n - 2; i >= 0; i--) { lo[i] = Math.min(lo[i], lo[i + 1] + G * ds[i + 1]); hi[i] = Math.max(hi[i], hi[i + 1] - G * ds[i + 1]); }
    // the bed follows the valley: from the profile it could hold all in cuttings (lo), built up by half the
    // way to the all-fill one but never more than a dozen metres (a ridge in the way is taken in a deep cut,
    // a side valley on a trestle; one ridge doesn't lift the line into the air for miles round)
    // (the bed the route was priced for: a few metres over the river's flood, following the ground within
    // a few metres either way; the grade passes below then hold it to the ruling grade)
    // (one that dips in has the ground to follow, not a river's fall: between all cut and all fill, nearer the cut: never much built up)
    const bed = L.map((p, i) => { if (dip) return Math.max(Math.min(lo[i] * 0.66 + hi[i] * 0.34, lo[i] + 10), flood[i]); const wv = want[cellOf2(p.x, p.z)]; return Math.max(wv + Math.max(-4, Math.min(4, g2[i] - wv)), flood[i]); });
    for (let i = 1; i < n; i++) bed[i] = Math.max(bed[i], bed[i - 1] - G * ds[i]);
    for (let i = n - 2; i >= 0; i--) bed[i] = Math.max(bed[i], bed[i + 1] - G * ds[i + 1]);
    let si = 0, sd = 1e9; L.forEach((p, i) => { const d = Math.hypot(p.x - town.x, p.z - town.z); if (d < sd) { sd = d; si = i; } });
    const along = [0]; for (let i = 1; i < n; i++) along.push(along[i - 1] + ds[i]);
    // the flag stop is levelled to the line (the line isn't bent to the town): the town's pad takes the bed's height
    town.h = bed[si];
    rail = L.map((p, i) => ({ x: p.x, z: p.z, h: bed[i] }));
    // Tunnels: wherever more than 20 m of rock would stand over the rails (the route paid for the length
    // of them rather than go round), carried out to where the cover falls to ~12 m: the portals, each
    // in the face of an approach cutting. Short ones (under 40 m) are just a deep cutting.
    tunnels = [];
    {
      const cover = rail.map((p) => H[cellOf2(p.x, p.z)] - p.h);
      for (let i = 0; i < rail.length; i++) {
        if (cover[i] <= 20) continue;
        let a = i, b = i; while (b + 1 < rail.length && cover[b + 1] > 20) b++;
        while (a > 0 && cover[a - 1] > 12) a--; while (b + 1 < rail.length && cover[b + 1] > 12) b++;
        // (one that runs out across the map edge has a single portal: the line comes in through the hill)
        const nearTown = rail.slice(a, b + 1).some((p) => Math.hypot(p.x - town.x, p.z - town.z) < 160); // (never under the flag stop)
        if ((b - a) * 8 >= 40 && !nearTown) { for (let k = a; k <= b; k++) rail[k].tun = 1; tunnels.push({ i0: a, i1: b }); }
        i = b;
      }
    }
    town.railIdx = si;
    // a creek head that the line's cut slices through is taken by the cut (its ditch carries the water off
    // to the next culvert): the creek now rises below the line, not as water standing over the cutting
    {
      const segs = []; for (let i = 1; i < rail.length; i++) segs.push([rail[i - 1], rail[i]]);
      const cutBelow = (q) => {
        let best = 1e9;
        for (const [a, b] of segs) {
          if (Math.abs(a.x - q.x) > 60 && Math.abs(b.x - q.x) > 60) continue;
          if (Math.abs(a.z - q.z) > 60 && Math.abs(b.z - q.z) > 60) continue;
          const vx = b.x - a.x, vz = b.z - a.z, L2 = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((q.x - a.x) * vx + (q.z - a.z) * vz) / L2));
          const d = Math.hypot(q.x - a.x - vx * t, q.z - a.z - vz * t); if (d > 40) continue;
          best = Math.min(best, a.h + (b.h - a.h) * t - 0.05 + Math.max(0, d - 2.6)); // the cut's floor and its 1:1 side
        }
        return best;
      };
      for (const r of rivers) {
        if (r === trunk) continue;
        let last = -1;
        for (let k = 0; k < Math.min(r.length, 90); k++) if (cutBelow(r[k]) < r[k].lvl - (r[k].depth || 0.5) - 0.6) last = k;
        if (last >= 0 && last < r.length - 12) r.splice(0, last + 2);
      }
    }
  }

  // The rest of the places, now that the line is laid and the floods are known (asked of a place before it is
  // taken, so one that won't do costs the map nothing: the next best is taken instead). Nobody built a camp or a
  // homeplace where every flood would drown it, below the flood line of a big stream close by (the flag stop
  // excepted: it is levelled to the line, which stands above floods), nor in the railroad's way
  {
    const DRY = new Set(['homestead', 'ghosttown', 'shack', 'camp', 'still']), big = rivers.filter((r) => Math.max(...r.map((p) => p.w)) >= 6);
    settle((kind, q) => {
      if (DRY.has(kind)) for (const r of big) for (let k = 0; k < r.length; k += 3) { const p = r[k]; if (Math.hypot(p.x - q.x, p.z - q.z) < p.w + 70 && q.h < p.lvl + (p.resp ?? 0.9) * 3 * 0.9 + 0.5) return false; }
      const R = kind === 'ghosttown' ? 62 : 34;
      return !rail || !rail.some((p) => Math.abs(p.x - q.x) < R && Math.abs(p.z - q.z) < R && Math.hypot(p.x - q.x, p.z - q.z) < R);
    });
  }

  // a company's dam, in some worlds, and the lake behind it (ruinsites.js): before anything is laid out along the creeks
  const reservoir = placeReservoir({ H, rivers, trunk, lakeId, lakes, sites, rail, seed });

  // waterfalls: where an established creek crosses a caprock ledge the drop concentrates at the lip
  // (the hard layer holds up the stream above it; the soft rock below is undercut into a plunge pool)
  const cands = [];
  rivers.forEach((r, ri) => {
    if (r === trunk) return;
    let along = 0;
    const al = [0];
    for (let i = 1; i < r.length; i++) al.push((along += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z)));
    let j = 0;
    for (let i = 0; i < r.length; i++) {
      if (r[i].area < 6 || r[i].area > 600) continue;
      while (j < r.length - 1 && al[j] - al[i] < 11) j++;
      if (j <= i + 1) continue;
      const drop = r[i].lvl - r[j].lvl;
      if (drop > 3.5) cands.push({ ri, i, j, drop, score: drop * (1 + Math.log10(r[i].area)) });
    }
  });
  cands.sort((a, b) => b.score - a.score);
  const falls = [];
  for (const c of cands) {
    if (falls.length >= 9) break;
    const r = rivers[c.ri], m = c.i + Math.floor((c.j - c.i) / 2), p = r[m];
    if (!awayFromStart(p, 700) || !clearOf(p, 90) || !clearOf(p, 380, falls)) continue;
    const top = r[c.i].lvl, bottom = r[c.j].lvl;
    for (let k = c.i; k <= c.j; k++) r[k].lvl = k <= m ? top : bottom;
    r[m].fall = true;
    const q = r[m + 1];
    falls.push({ x: p.x, z: p.z, x2: q.x, z2: q.z, top, bottom, w: p.w, area: p.area });
  }

  // fords: riffles on the big river where it spreads wide and shallow over a gravel bar
  const fords = [];
  if (trunk) {
    const idx = [];
    for (let i = 8; i < trunk.length - 8; i++) {
      const p = trunk[i];
      if (Math.abs(p.x) > HALF - 150 || Math.abs(p.z) > HALF - 150) continue;
      let nearShoal = false; for (let k = Math.max(0, i - 30); k < Math.min(trunk.length, i + 30); k++) if (trunk[k].shoal) { nearShoal = true; break; }
      if (nearShoal) continue; // a ford is a riffle, not a rapid
      idx.push([trunk[i - 6].lvl - trunk[i + 6].lvl + rnd() * 0.3, i]);
    }
    idx.sort((a, b) => b[0] - a[0]);
    for (const [, i] of idx) {
      if (fords.length >= 3) break;
      const p = trunk[i];
      // (room for a road to climb from the water to a town's yard that stands well above it)
      if (!clearOf(p, 650, fords) || sites.some((q) => (q.kind === 'town' || q.kind === 'ghosttown') && q.h > p.lvl + 2 && Math.hypot(q.x - p.x, q.z - p.z) < YARD[q.kind] + p.w * 1.3 + 12 + Math.min(12, q.h - p.lvl) * 9)) continue;
      for (let k = i - 7; k <= i + 7; k++) {
        const f = 1 - Math.abs(k - i) / 8;
        trunk[k].depth = lerp(trunk[k].depth, 0.45, f);
        trunk[k].w *= 1 + 0.3 * f;
        trunk[k].ford = f > 0.5;
      }
      fords.push({ x: p.x, z: p.z });
    }
  }

  // dry crossings: stepping stones on riffles, trunks fallen bank to bank over narrow creeks,
  // and one old swinging footbridge over the big river. Nothing marks them; you have to find them.
  const crossings = [];
  rivers.forEach((r) => {
    if (r === trunk) return;
    let along = 0, next = 120 + rnd() * 250;
    for (let i = 2; i < r.length - 2; i++) {
      along += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z);
      if (along < next) continue;
      next = along + 380 + rnd() * 520;
      const p = r[i];
      if (p.w < 0.45 || p.w > 4.5 || p.fall || r[i + 1].fall || r[i - 1].fall) continue;
      if (Math.abs(p.x) > HALF - 40 || Math.abs(p.z) > HALF - 40 || !clearOf(p, 40)) continue;
      const dx = r[i + 1].x - r[i - 1].x, dz = r[i + 1].z - r[i - 1].z, dl = Math.hypot(dx, dz) || 1;
      const steep = (r[i - 2].lvl - r[i + 2].lvl) / (Math.hypot(r[i + 2].x - r[i - 2].x, r[i + 2].z - r[i - 2].z) || 1);
      const kind = p.w < 2.6 && (steep < 0.02 ? rnd() < 0.7 : rnd() < 0.35) ? 'log' : 'stones';
      crossings.push({ kind, x: p.x, z: p.z, dx: dx / dl, dz: dz / dl, w: p.w, lvl: p.lvl });
    }
  });
  let bridge = null;
  if (trunk) {
    const town = sites.find((s) => s.kind === 'town');
    let best = -1;
    for (let i = Math.floor(trunk.length * 0.2); i < trunk.length * 0.8; i += 4) {
      const p = trunk[i];
      if (!clearOf(p, 500, fords) || (town && Math.hypot(town.x - p.x, town.z - p.z) < 700) || (start && Math.hypot(start.x - p.x, start.z - p.z) < 900)) continue;
      const sc = -p.w + rnd() * 3;
      if (sc > best || !bridge) {
        best = sc;
        const a = trunk[i - 2], b = trunk[i + 2], dl = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        bridge = { x: p.x, z: p.z, dx: (b.x - a.x) / dl, dz: (b.z - a.z) / dl, w: p.w, lvl: p.lvl };
      }
    }
    if (bridge) sites.push({ kind: 'bridge', x: bridge.x, z: bridge.z, h: bridge.lvl, id: 'bridge' + sites.length });
  }

  // rock shelters and caves in the caprock cliffs: the soft layer under the hard one weathers back
  const shelters = [], caves = [];
  // Karst springs first. Rain that sinks into the limestone uplands runs through the rock in
  // dissolved passages and comes out again low on the valley wall: a creek that starts full-grown
  // at the mouth of a cave. So the caves are where the hydrology says they should be — at channel
  // heads in limestone, with the hill rising behind them and the creek running away from the mouth.
  {
    // (shuffled by a number drawn for each: a comparator that draws its own is called a different number of times
    // by every engine, and the same seed made a different world in another browser)
    const hc = headCells.slice().map((q) => [rnd(), q]).sort((a, b) => a[0] - b[0]).map((a) => a[1]);
    for (const k of hc) {
      if (caves.length >= 3) break;
      if (byReservoir(reservoir, lakeId, k)) continue; // (passed over here and not before: the shuffle, and so the caves, stay as they would be with no dam)
      const x = k % N, y = (k / N) | 0; if (x < 10 || y < 10 || x > N - 11 || y > N - 11) continue;
      const [gx, gz] = gradAt(k), gl = Math.hypot(gx, gz); if (gl < 0.12) continue;
      const ux = gx / gl, uz = gz / gl, p = pos(k);
      const hAt = (d) => H[(y + Math.round(uz * d / CELL)) * N + x + Math.round(ux * d / CELL)];
      const floor = H[k] - 1.2, mx = p.x - ux * 2, mz = p.z - uz * 2;
      if (geo.layerAt(mx, mz, floor + 1) !== ROCK.LIMESTONE || geo.layerAt(mx, mz, floor + 6) !== ROCK.LIMESTONE) continue;
      if (!(hAt(8) > floor + 4.8 && hAt(16) > floor + 8 && hAt(28) > floor + 10.5)) continue;
      if (hAt(-30) > floor - 0.5) continue; // the ground must fall away in front, or the creek would pond
      if (!awayFromStart(p, 500) || !clearOf(p, 120) || !clearOf(p, 600, caves)) continue;
      // the creek that starts here: bring its head down to the cave floor, so it runs out of the mouth
      const r = rivers.find((q) => Math.hypot(q[0].x - p.x, q[0].z - p.z) < 10);
      if (!r || r[0].lvl < floor - 2) continue; // (none starts here, or it has been cut far down below the ground: no mouth to run out of)
      for (let i = 0; i < r.length; i++) { const lim = i ? r[i - 1].lvl : floor + 0.05; if (r[i].lvl > lim) r[i].lvl = lim; else break; }
      r[0].spring = true;
      // a karst spring comes out full-grown: the water gathered from the whole upland behind it
      for (let i = 0, al = 0; i < r.length && al < 80; i++) { if (i) al += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z); r[i].w = Math.max(r[i].w, 1.1 - al / 160); r[i].depth = Math.max(r[i].depth, 0.3); }
      caves.push({ x: mx, z: mz, ux, uz, floor, len: 26, spring: true });
    }
  }
  for (let n = 0; n < 160000 && (shelters.length < 8 || caves.length < 3); n++) {
    const x = 8 + Math.floor(rnd() * (N - 16)), y = 8 + Math.floor(rnd() * (N - 16)), k = y * N + x;
    const S = slopeAt(k);
    if (S < 0.75 || acc[k] > 30 || byReservoir(reservoir, lakeId, k)) continue;
    const [gx, gz] = gradAt(k), gl = Math.hypot(gx, gz);
    const ux = gx / gl, uz = gz / gl; // uphill
    const p = pos(k);
    if (!awayFromStart(p, 500) || !clearOf(p, 120)) continue;
    // the hill must keep rising behind the face
    const hAt = (d) => H[Math.min(N * N - 1, Math.max(0, (y + Math.round(uz * d / CELL)) * N + x + Math.round(ux * d / CELL)))];
    const floor = H[k] - 1.5;
    const mx = p.x - ux * 3, mz = p.z - uz * 3;
    const rockHere = geo.layerAt(mx, mz, floor + 1), rockAbove = geo.layerAt(mx, mz, floor + 6);
    // caves are dissolved out of limestone where it outcrops on a valley wall
    if (caves.length < 3 && rockHere === ROCK.LIMESTONE && rockAbove === ROCK.LIMESTONE && hAt(8) > floor + 8 && hAt(16) > floor + 12 && hAt(28) > floor + 14 && clearOf(p, 600, caves)) {
      caves.push({ x: p.x - ux * 3, z: p.z - uz * 3, ux, uz, floor, len: 26 });
      continue;
    }
    // rock shelters: soft shale weathered back from under a sandstone cap
    const capAbove = geo.layerAt(p.x, p.z, floor + 4.5) === ROCK.SANDSTONE && rockHere === ROCK.SHALE;
    if (shelters.length < 8 && capAbove && hAt(6) > floor + 5 && clearOf(p, 400, shelters) && clearOf(p, 300, caves)) shelters.push({ x: p.x - ux * 2.5, z: p.z - uz * 2.5, ux, uz, floor: H[k] - 0.5 });
  }

  // springs at the channel heads: where the groundwater first comes to the surface
  const springs = [];
  for (const k of headCells.map((q) => [rnd(), q]).sort((a, b) => a[0] - b[0]).map((a) => a[1])) {
    if (springs.length >= 14) break;
    if (byReservoir(reservoir, lakeId, k)) continue;
    const p = pos(k);
    if (slopeAt(k) > 0.45 || !clearOf(p, 60) || !clearOf(p, 400, springs)) continue;
    springs.push(p);
  }
  for (const p of springs) sites.push({ kind: 'spring', ...p, id: 'spring' + sites.length });
  for (const p of falls) sites.push({ kind: 'falls', x: p.x, z: p.z, h: p.bottom, id: 'falls' + sites.length });
  for (const p of caves) sites.push({ kind: 'cave', x: p.x, z: p.z, h: p.floor, id: 'cave' + sites.length, cave: p });
  for (const p of shelters) sites.push({ kind: 'shelter', x: p.x, z: p.z, h: p.floor, id: 'shelter' + sites.length, sh: p });
  for (const p of fords) sites.push({ kind: 'ford', x: p.x, z: p.z, h: 0, id: 'ford' + sites.length });

  // (the company dam's spillway: the lake goes over its lip into the creek that begins at its foot)
  if (reservoir) { const R = reservoir; falls.push({ x: R.x + R.dx * 1.1, z: R.z + R.dz * 1.1, x2: R.x + R.dx * 4, z2: R.z + R.dz * 4, top: R.level + 0.04, bottom: R.bottom, w: Math.min(3.2, Math.max(1.4, R.w)), area: R.area, dam: 'company' }); }

  // open ground: beaver meadows on slow, flat reaches of mid-size creeks, and heath "sods"
  // on high, flat, wet ground — grass, sedge and blueberry, a few spruce, dead snags
  const open = new Uint8Array(N * N);
  const nO = makeSimplex(seed + 313);
  let hi = 0; for (let k = 0; k < N * N; k++) hi = Math.max(hi, H[k]);
  for (let y = 2; y < N - 2; y++) for (let x = 2; x < N - 2; x++) {
    const k = y * N + x, aHa = acc[k] * CELL * CELL / 1e4, S = slopeAt(k);
    const px = x * CELL, pz = y * CELL;
    if (chan[k] && aHa > 15 && aHa < 800 && S < 0.035 && nO(px / 700, pz / 700) > 0.05) {
      const R = 3 + Math.floor(Math.min(4, aHa / 80));
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const q = (y + dy) * N + x + dx, f = 1 - Math.hypot(dx, dy) / (R + 1);
        if (f > 0 && Math.abs(H[q] - H[k]) < 3) open[q] = Math.max(open[q], Math.round(f * 255));
      }
    }
    if (H[k] > hi * 0.72 && S < 0.12 && nO(px / 500 + 9, pz / 500) > 0.3) open[k] = Math.max(open[k], Math.round(Math.min(1, (nO(px / 500 + 9, pz / 500) - 0.3) * 4) * 230));
  }
  // dams. People dammed the creeks for gristmills: a low crib or stone dam backs up a millpond,
  // the water spills over the crest and turns a wheel beside it. Beavers do the same in the
  // meadows with sticks and mud. Either way the pool is level: it floods the valley floor back to
  // where the creek bed climbs above it, and the drowned land stays wet and open.
  const dams = [];
  {
    const cellOf = (p) => clamp(Math.floor((p.z + HALF) / CELL), 2, N - 3) * N + clamp(Math.floor((p.x + HALF) / CELL), 2, N - 3);
    const hAt = (x, z) => H[clamp(Math.floor((z + HALF) / CELL), 0, N - 1) * N + clamp(Math.floor((x + HALF) / CELL), 0, N - 1)];
    const tryDam = (r, i, ht, kind) => {
      if (i < 12 || i > r.length - 6) return false;
      const pool = r[i].lvl + ht;
      // how far upstream the pool reaches, and nothing in it that shouldn't drown
      let j = i; while (j > 0 && r[j].lvl < pool) { if (r[j].fall || r[j].pool || r[j].ford) return false; j--; }
      if (r[j].lvl < pool || i - j < 15 || i - j > 600) return false; // it would spill over the head of the creek
      for (const c of crossings) if (Math.hypot(c.x - r[i].x, c.z - r[i].z) < 40) return false;
      // nor a homeplace lying below the pool beside it (the pond would stand in its yard)
      for (let k = j; k <= i; k += 2) for (const q of sites) {
        const R = q.kind === 'ghosttown' ? 48 : q.kind === 'town' ? 34 : 13;
        if (q.h < pool + 0.6 && Math.hypot(q.x - r[k].x, q.z - r[k].z) < R + r[k].w * 2 + 20) return false;
      }
      // nor a mill already standing below its own dam (they are not among the sites yet), by this creek or by one
      // running into it that the pond would back up
      const mills = dams.filter((d) => d.kind === 'mill' && d.bottom < pool + 0.3);
      if (mills.length) {
        const drowns = (p) => mills.some((d) => Math.hypot(d.x - p.x, d.z - p.z) < 40 + p.w * 2);
        for (let k = j; k <= i; k++) if (drowns(r[k])) return false;
        for (const r2 of rivers) {
          if (r2 === r) continue;
          const e2 = r2[r2.length - 1]; let into = false;
          for (let k = j; k <= i && !into; k++) if (Math.hypot(e2.x - r[k].x, e2.z - r[k].z) < r[k].w + 12) into = true;
          if (into) for (let t = r2.length - 1; t >= 0 && r2[t].lvl < pool; t--) if (drowns(r2[t])) return false;
        }
      }
      for (let k = i; k > j; k--) {
        const p = r[k], a = r[Math.max(0, k - 4)], b = r[Math.min(r.length - 1, k + 4)];
        const tx = b.x - a.x, tz = b.z - a.z, tl = Math.hypot(tx, tz) || 1, nx = -tz / tl, nz = tx / tl;
        const room = (sd) => { for (let d = 1; d < 60; d += 1.5) if (hAt(p.x + nx * d * sd, p.z + nz * d * sd) > pool) return d; return 60; };
        const raise = pool - p.lvl;
        p.depth += raise * 0.6; p.lvl = pool; p.pool = 1; p.curv = 0;
        p.w = Math.max(p.w, Math.min((room(1) + room(-1)) / 2, p.w + 4 + raise * 12, kind === 'mill' ? 20 : 14));
      }
      // a creek that ran into the drowned reach is drowned at its mouth too: the pond backs up its valley,
      // an arm of level water, to where its bed climbs above the pool
      for (const r2 of rivers) {
        if (r2 === r) continue;
        const e2 = r2[r2.length - 1]; let into = false;
        for (let k = j; k <= i && !into; k++) if (Math.hypot(e2.x - r[k].x, e2.z - r[k].z) < r[k].w + 12) into = true;
        if (!into || (e2.x - r[i].x) * (r[i + 1].x - r[i].x) + (e2.z - r[i].z) * (r[i + 1].z - r[i].z) > 0) continue; // (one that comes in below the dam runs on as it did)
        let t0 = r2.length - 1; while (t0 >= 0 && r2[t0].lvl < pool && !r2[t0].fall && !r2[t0].ford && !r2[t0].pool) t0--;
        if (t0 < 0 || r2[t0].lvl < pool) continue; // (it would have to drown a fall or a ford, or run out: left as it is)
        for (let t = r2.length - 1; t > t0; t--) { const p2 = r2[t]; p2.depth = (p2.depth || 0) + (pool - p2.lvl) * 0.6; p2.lvl = pool; p2.pool = 1; p2.curv = 0; }
      }
      // the crest: the reach just above it is as wide as the pool, the spillway drops to the creek
      const p = r[i], q = r[i + 1];
      p.fall = true;
      const dl = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      dams.push({ kind, x: p.x, z: p.z, dx: (q.x - p.x) / dl, dz: (q.z - p.z) / dl, w: r[i + 2].w, pw: r[i - 1].w, top: pool, bottom: q.lvl, len: i - j, area: p.area });
      falls.push({ x: p.x, z: p.z, x2: q.x, z2: q.z, top: pool, bottom: q.lvl, w: r[i + 2].w, area: p.area, dam: kind });
      return true;
    };
    const slopeOf = (r, i) => { const a = r[Math.max(0, i - 15)], b = r[Math.min(r.length - 1, i + 15)]; return (a.lvl - b.lvl) / (Math.hypot(b.x - a.x, b.z - a.z) || 1); };
    // mills: below a settlement, on a creek big enough to turn a wheel and small enough to dam
    const towns = sites.filter((q) => q.kind === 'homestead' || q.kind === 'ghosttown').map((q) => [rnd(), q]).sort((a, b) => a[0] - b[0]).map((a) => a[1]);
    // (the mill stands on the bank just below its dam: not where another creek comes in, through its floor)
    const joined = (r, p) => rivers.some((o) => o !== r && o.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < p.w + q.w + 15));
    for (const t of towns) {
      if (dams.filter((d) => d.kind === 'mill').length >= 4) break;
      let best = null;
      rivers.forEach((r) => {
        if (r === trunk) return;
        for (let i = 14; i < r.length - 8; i += 3) {
          const p = r[i], d = Math.hypot(p.x - t.x, p.z - t.z);
          if (d < 45 || d > 260 || p.w < 1.4 || p.w > 6 || p.fall || p.pool) continue;
          const S = slopeOf(r, i); if (S < 0.004 || S > 0.04) continue;
          const sc = -d / 100 + S * 40 + rnd() * 0.5;
          if ((!best || sc > best.sc) && !joined(r, r[i + 4])) best = { r, i, sc };
        }
      });
      if (best && clearOf(best.r[best.i], 500, dams)) tryDam(best.r, best.i, 2.2 + rnd() * 0.8, 'mill');
    }
    // beavers: slow creeks through the open meadows
    rivers.forEach((r) => {
      if (r === trunk) return;
      for (let i = 20; i < r.length - 8; i += 6) {
        if (dams.filter((d) => d.kind === 'beaver').length >= 8) return;
        const p = r[i];
        if (p.w < 0.7 || p.w > 4 || p.pool || p.fall) continue;
        const k = cellOf(p); if (open[k] < 120) continue;
        const S = slopeOf(r, i); if (S > 0.025) continue;
        if (!clearOf(p, 350, dams) || !clearOf(p, 60) || rnd() < 0.5) continue;
        if (tryDam(r, i, 1.0 + rnd() * 0.6, 'beaver')) i += 60;
      }
    });
    // stepping stones and logs that the new pools have drowned are gone
    for (let c = crossings.length - 1; c >= 0; c--) {
      const C = crossings[c];
      if (rivers.some((r) => r.some((p) => p.pool && Math.hypot(p.x - C.x, p.z - C.z) < p.w + 3))) crossings.splice(c, 1);
    }
    for (const d of dams) {
      if (d.kind === 'mill') {
        // The mill works the water: it stands on the bank just below the dam, beside the creek, on whichever
        // side the bank sits nearer the tailwater; its wheel turns between the house and the creek, fed by a
        // flume from the pond at the dam's end (landmarks.js), and its tailrace runs from the wheel pit back
        // into the creek a little way down: a stream of its own, so the ground carves it and its water is drawn.
        let below = null;
        for (const r of rivers) for (let i = 0; i < r.length && !below; i++) { const p = r[i]; if (p.pool) continue; const al = (p.x - d.x) * d.dx + (p.z - d.z) * d.dz, off = Math.abs(-(p.x - d.x) * d.dz + (p.z - d.z) * d.dx); if (al > 3 && al < 10 && off < 5) below = { r, i }; }
        const cw = below ? below.r[below.i].w : 2;
        let best = null;
        for (const sd of [-1, 1]) {
          const off = cw + 8, x = d.x - d.dz * sd * off + d.dx * 8, z = d.z + d.dx * sd * off + d.dz * 8, h = hAt(x, z);
          // (nor on a side where the pond comes round: it ends along the dam, but a reach farther back than the pond is
          // wide, looping round toward the mill, doesn't stop there: worldgen)
          let wet = 0;
          for (let u = -4; u <= 4; u += 4) for (let v = -4; v <= 4; v += 4) if (rivers.some((r) => r.some((p) => p.pool && !p.fall && Math.hypot(p.x - x - u, p.z - z - v) < p.w + 1 && Math.hypot(p.x - d.x, p.z - d.z) >= d.pw * 2.3))) wet++;
          const sc = -Math.abs(h - (d.bottom + 1.2)) - wet * 4;
          if (!best || sc > best.sc) best = { x, z, h, sd, sc };
        }
        const ax = -d.dz * best.sd, az = d.dx * best.sd; // (across, from the creek toward the mill)
        d.side = best.sd; d.mx = best.x; d.mz = best.z; d.cw = cw;
        const floor = Math.max(best.h, d.bottom + 1.0);
        d.wheel = { x: best.x - ax * 4.55, z: best.z - az * 4.55 }; // (1.75 m clear of the wall, so its pit isn't dug out from under the house)
        sites.push({ kind: 'mill', x: best.x, z: best.z, h: floor, id: 'mill' + sites.length, dam: d });
        if (below) {
          // the tailrace: out of the wheel pit, swinging downstream into the creek about 12 m below the wheel
          const r = below.r; let j = below.i; while (j + 1 < r.length && (r[j].x - d.x) * d.dx + (r[j].z - d.z) * d.dz < 8 + 12) j++;
          const J = r[j], tpl = r[below.i], start = { x: d.wheel.x, z: d.wheel.z }, n = Math.max(4, Math.round(Math.hypot(J.x - start.x, J.z - start.z) / 2));
          const lv0 = Math.max(J.lvl + 0.15, d.bottom + 0.05), race = [];
          for (let k = 0; k <= n; k++) {
            const t = k / n, c = { x: start.x - ax * 5 + d.dx * 3, z: start.z - az * 5 + d.dz * 3 }; // (a bend: out from under the mill toward the creek, then down into it)
            let x = (1 - t) * (1 - t) * start.x + 2 * t * (1 - t) * c.x + t * t * J.x, z = (1 - t) * (1 - t) * start.z + 2 * t * (1 - t) * c.z + t * t * J.z;
            // (and never back under the house: it stays out past the wheel's side of it)
            const hx = x - best.x, hz = z - best.z, ha = hx * ax + hz * az; if (k > 0 && ha > -5.6 && Math.hypot(hx, hz) < 8) { x -= ax * (ha + 5.6); z -= az * (ha + 5.6); }
            race.push({ ...tpl, x, z, lvl: lv0 + (J.lvl - lv0) * t, w: 0.7, depth: 0.45, area: 0.5, ord: 1, curv: 0, pool: false, shoal: 0, shoalB: 0, fall: false, tailrace: true });
          }
          d.race = race.map((q) => ({ x: q.x, z: q.z, lvl: q.lvl }));
          rivers.push(race);
        }      } else sites.push({ kind: 'beaver', x: d.x, z: d.z, h: d.top, id: 'beaver' + sites.length, dam: d });
    }
    // the flooded ground stays open: sedge and snags around a beaver pond, a cleared millpond
    for (const r of rivers) for (const p of r) if (p.pool) {
      const R = Math.ceil((p.w + 6) / CELL), ci = Math.floor((p.x + HALF) / CELL), cj = Math.floor((p.z + HALF) / CELL);
      for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) { const q = (cj + dj) * N + ci + di; if (q >= 0 && q < N * N && Math.hypot(di, dj) * CELL < p.w + 6) open[q] = Math.max(open[q], 200); }
    }
  }
  // bottomland: the low, flat ground along the big river that it floods every few years. Rich silt;
  // people cleared it for corn and hay long ago, and it is still mostly open meadow and old field
  {
    const lvlNear = new Float32Array(N * N).fill(1e9);
    for (const r of rivers) for (const p of r) {
      if (p.w < 5 || p.pool) continue;
      const R = Math.ceil((p.w * 4 + 60) / CELL), ci = Math.floor((p.x + HALF) / CELL), cj = Math.floor((p.z + HALF) / CELL);
      for (let dj = -R; dj <= R; dj += 1) for (let di = -R; di <= R; di += 1) {
        const i = ci + di, j = cj + dj; if (i < 1 || j < 1 || i >= N - 1 || j >= N - 1) continue;
        if (Math.hypot(di, dj) * CELL > p.w * 4 + 60) continue;
        const q = j * N + i; if (p.lvl < lvlNear[q]) lvlNear[q] = p.lvl;
      }
    }
    const nB = makeSimplex(seed + 919);
    for (let k = 0; k < N * N; k++) {
      if (lvlNear[k] > 1e8) continue;
      const above = H[k] - lvlNear[k];
      if (above < 0.3 || above > 4 || slopeAt(k) > 0.06) continue;
      const x = k % N, y = (k / N) | 0, n = nB(x / 22, y / 22);
      if (n < -0.25) continue;
      open[k] = Math.max(open[k], Math.round(clamp((4 - above) / 2.5, 0, 1) * clamp((n + 0.25) * 2.5, 0, 1) * 210));
    }
  }
  // game trails: deer and bear wear paths along the cheapest ways between the places they need —
  // meadows to graze, springs and fords to drink, the stones and logs where a creek can be crossed.
  // and the gaps, where a ridge can be crossed without climbing over it. A* over the land: steep ground and creek
  // channels are dear, contours and saddles are cheap, and a way already trodden is cheapest of all, so the
  // trails run together and part again and make a net of the country rather than a handful of lines.
  const trails = [];
  {
    const cross = new Uint8Array(N * N);
    for (const c of crossings) { const k = Math.floor((c.z + HALF) / CELL) * N + Math.floor((c.x + HALF) / CELL); cross[k] = 1; }
    for (const f of fords) { const k = Math.floor((f.z + HALF) / CELL) * N + Math.floor((f.x + HALF) / CELL); cross[k] = 1; }
    const cellOf = (p) => clamp(Math.floor((p.z + HALF) / CELL), 2, N - 3) * N + clamp(Math.floor((p.x + HALF) / CELL), 2, N - 3);
    const pts = [...springs.map(cellOf), ...crossings.map(cellOf), ...fords.map(cellOf)];
    for (let n = 0; n < 6300 && pts.length < 140; n++) { const k = Math.floor(rnd() * N * N); if (open[k] > 120) pts.push(k); }
    for (let n = 0; n < 120; n++) rnd(); // (draws an older net made: what is laid out after this keeps its place)
    // the gaps: low on their ridge, high across it (two rises and two falls round a ring 48 m out)
    const gaps = [];
    for (let y = 10; y < N - 10; y += 2) for (let x = 10; x < N - 10; x += 2) {
      const h0 = H[y * N + x]; let turns = 0, up = 0, down = 0, last = 0;
      for (let a = 0; a <= 16; a++) {
        const d = H[(y + Math.round(Math.sin(a * 0.3927) * 6)) * N + x + Math.round(Math.cos(a * 0.3927) * 6)] - h0, s = d > 2 ? 1 : d < -2 ? -1 : 0;
        if (d > 0) up = Math.max(up, d); else down = Math.max(down, -d);
        if (s && s !== last) { if (last) turns++; last = s; }
      }
      if (turns >= 3 && up > 6 && down > 6) gaps.push({ k: y * N + x, x, y, v: Math.min(up, down) });
    }
    gaps.sort((a, b) => b.v - a.v);
    const kept = [];
    for (const q of gaps) { if (kept.length >= 94) break; if (!kept.some((p) => Math.hypot(p.x - q.x, p.y - q.y) < 32)) kept.push(q); }
    for (const q of kept) pts.push(q.k);
    const G4 = new Float32Array(N * N); // (the ground as it is walked, the 4 m hollows and spurs in it)
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const q = (y * 2) * N * 2 + x * 2; G4[y * N + x] = H[y * N + x] + (fine[q] + fine[q + 1] + fine[q + N * 2] + fine[q + N * 2 + 1]) / 4; }
    const worn = new Uint8Array(N * N);
    const cost = (a, b, diag) => {
      const dh = Math.abs(G4[b] - G4[a]) / (CELL * (diag ? 1.414 : 1));
      let c = (diag ? 1.414 : 1) * (1 + (dh * 8) ** 2 + (dh > 0.36 ? 25 : 0)) * (worn[b] ? 0.45 : 1);
      if (deep[b] && !cross[b]) c += 400;
      else if (chan[b] && !cross[b]) c += 14;
      return c;
    };
    // the river at its full width: animals wade creeks but cross a river only where it's shallow
    const deep = new Uint8Array(N * N);
    for (const r of rivers) for (const p of r) {
      if (p.w < 2.5) continue;
      const R = Math.ceil((p.w + 5) / CELL), ci = Math.floor((p.x + HALF) / CELL), cj = Math.floor((p.z + HALF) / CELL);
      for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
        const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= N || j >= N) continue;
        if (Math.hypot(di, dj) * CELL <= p.w + 4) deep[j * N + i] = 1;
      }
    }
    for (let k = 0; k < N * N; k++) if (lakeId[k] >= 0) deep[k] = 1;
    const lakeIdAt = (q) => lakeId[q] >= 0 || (q % N > 0 && lakeId[q - 1] >= 0) || lakeId[q + 1] >= 0 || lakeId[q - N] >= 0 || lakeId[q + N] >= 0;
    const g = new Float32Array(N * N), from = new Int32Array(N * N), stamp = new Int32Array(N * N);
    let run = 0;
    const shut = new Int32Array(N * N), heap = new Heap(N * 64);
    const astar = (s0, t0, most) => { // (most: dearer than this and nothing goes that way)
      run++;
      const tx = t0 % N, ty = (t0 / N) | 0;
      heap.n = 0;
      g[s0] = 0; stamp[s0] = run; from[s0] = -1;
      heap.push(s0, 0);
      let it = 0;
      while (heap.n && it++ < 120000) {
        const k = heap.pop();
        if (shut[k] === run) continue;
        shut[k] = run;
        if (k === t0) break;
        const x = k % N, y = (k / N) | 0;
        for (let d = 0; d < 8; d++) {
          const nx = x + NB[d][0], ny = y + NB[d][1];
          if (nx < 1 || ny < 1 || nx > N - 2 || ny > N - 2) continue;
          const q = ny * N + nx, diag = NB[d][0] && NB[d][1];
          if (shut[q] === run) continue;
          const ng = g[k] + cost(k, q, diag);
          if ((stamp[q] === run && ng >= g[q]) || ng > most) continue;
          stamp[q] = run; g[q] = ng; from[q] = k;
          if (heap.n < heap.k.length - 1) heap.push(q, ng + Math.hypot(nx - tx, ny - ty) * 0.9);
        }
      }
      if (stamp[t0] !== run) return null;
      const path = [];
      for (let k = t0; k >= 0 && path.length < 4000; k = from[k]) path.push(k);
      return path.reverse();
    };
    // each place to its nearest neighbours, the short ways first
    const P = pts.map((k) => ({ k, x: k % N, y: (k / N) | 0 })), links = [], used = new Set();
    P.forEach((a, i) => {
      const near = P.map((b, j) => ({ j, d: Math.hypot(a.x - b.x, a.y - b.y) * CELL })).filter((q) => q.j !== i && q.d > 160 && q.d < 900).sort((p, q) => p.d - q.d).slice(0, 3);
      for (const q of near) { const id = Math.min(i, q.j) * 1000 + Math.max(i, q.j); if (!used.has(id)) { used.add(id); links.push({ a, b: P[q.j], d: q.d }); } }
    });
    links.sort((p, q) => p.d - q.d);
    const nT = makeSimplex(seed + 777), at = (k) => { const x = -HALF + ((k % N) + 0.5) * CELL, z = -HALF + (((k / N) | 0) + 0.5) * CELL; return { x: x + nT(x / 40, z / 40) * 1.6, z: z + nT(z / 40 + 9, x / 40) * 1.6 }; }; // (wandering a little, as animals do)
    const join = (p) => { let best = p, bd = 9; for (const t of trails) for (const q of t) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = q; } } return { x: best.x, z: best.z }; };
    const bil = (A, n, x, z) => { const gx = clamp((x + HALF) / (2 * HALF) * n - 0.5, 0, n - 1.001), gz = clamp((z + HALF) / (2 * HALF) * n - 0.5, 0, n - 1.001), i = gx | 0, j = gz | 0, u = gx - i, v = gz - j, k = j * n + i; return (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + n] * (1 - u) + A[k + n + 1] * u) * v; };
    const hAt = (x, z) => bil(H, N, x, z) + bil(fine, N * 2, x, z);
    let total = 0;
    for (const L of links) {
      if (total > 0.00286 * (2 * HALF) ** 2) break; // (m of trail to the square metre: 75 km of it in all)
      const path = astar(L.a.k, L.b.k, 6 * L.d / CELL);
      if (!path) continue; // (nothing goes that way: too steep, or the river between)
      // only what is new of it is a new trail: where it runs in one already trodden, it is that one
      const runs = []; let run0 = null;
      for (let i = 1; i < path.length; i++) {
        if (!worn[path[i]] || !worn[path[i - 1]]) { if (!run0) runs.push(run0 = [path[i - 1]]); run0.push(path[i]); } else run0 = null;
      }
      const old = runs.map((r) => [worn[r[0]], worn[r[r.length - 1]]]);
      for (const k of path) worn[k] = 1;
      runs.forEach((r, n) => {
        if (r.length < 4) return;
        let line = r.map(at);
        for (let it = 0; it < 2; it++) {
          const sm = [line[0]];
          for (let i = 0; i < line.length - 1; i++) { const p = line[i], q = line[i + 1]; sm.push({ x: p.x * 0.75 + q.x * 0.25, z: p.z * 0.75 + q.z * 0.25 }, { x: p.x * 0.25 + q.x * 0.75, z: p.z * 0.25 + q.z * 0.75 }); }
          sm.push(line[line.length - 1]); line = sm;
        }
        // and it finds its own feet: each step moved a little up or down the hill to where the going is most even
        for (let it = 0; it < 4; it++) for (let i = 1; i < line.length - 1; i++) {
          const a = line[i - 1], p = line[i], b = line[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l, ha = hAt(a.x, a.z), hb = hAt(b.x, b.z);
          let bo = 0, bv = 1e9;
          for (let o = -1; o <= 1; o++) { const x = p.x + nx * o * 0.8, z = p.z + nz * o * 0.8, h = hAt(x, z), mx = (a.x + b.x) / 2 - x, mz = (a.z + b.z) / 2 - z, v = (h - ha) ** 2 + (hb - h) ** 2 + (mx * mx + mz * mz) * 0.12; if (v < bv) { bv = v; bo = o; } }
          p.x += nx * bo * 0.8; p.z += nz * bo * 0.8;
        }
        for (let it = 0; it < 3; it++) line = line.map((p, i) => (i && i < line.length - 1 ? { x: p.x * 0.5 + (line[i - 1].x + line[i + 1].x) * 0.25, z: p.z * 0.5 + (line[i - 1].z + line[i + 1].z) * 0.25 } : p));
        if (old[n][0]) line[0] = join(line[0]);
        if (old[n][1]) line[line.length - 1] = join(line[line.length - 1]);
        for (let i = 1; i < line.length; i++) total += Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z);
        trails.push(line);
      });
    }
  }
  // old wagon roads: a team can't pull much over 15%, so the roads keep to the valleys and climb
  // in switchbacks; they ford the creeks and cross the big river only at a ford or the bridge
  const roads = [], underpasses = [], roadBridges = [];
  {
    const cellOf = (p) => clamp(Math.floor((p.z + HALF) / CELL), 2, N - 3) * N + clamp(Math.floor((p.x + HALF) / CELL), 2, N - 3);
    // every stream's segments, hashed, to find where a road crosses one
    const segH = new Map(), SK = 24;
    for (const r of rivers) for (let i = 0; i < r.length - 1; i++) {
      const p = r[i], q = r[i + 1], k = Math.floor((p.x + q.x) / 2 / SK) * 100003 + Math.floor((p.z + q.z) / 2 / SK);
      let a = segH.get(k); if (!a) segH.set(k, (a = [])); a.push({ r, p, q });
    }
    const riverSegsNear = (x, z) => { const out = []; for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const a = segH.get((Math.floor(x / SK) + dx) * 100003 + Math.floor(z / SK) + dz); if (a) out.push(...a); } return out; };
    const segX = (a, b, sg) => {
      const rx = b.x - a.x, rz = b.z - a.z, sx = sg.q.x - sg.p.x, sz = sg.q.z - sg.p.z, den = rx * sz - rz * sx; if (Math.abs(den) < 1e-9) return null;
      const t = ((sg.p.x - a.x) * sz - (sg.p.z - a.z) * sx) / den, u = ((sg.p.x - a.x) * rz - (sg.p.z - a.z) * rx) / den;
      return t >= 0 && t < 1 && u >= 0 && u < 1 ? { t, u } : null;
    };
    const ford = new Uint8Array(N * N);
    for (const f of fords) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) ford[cellOf(f) + dy * N + dx] = 1;
    if (bridge) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) ford[cellOf(bridge) + dy * N + dx] = 1;
    // the river as it really is on the ground (its full width, not just the drainage line):
    // a road can't run along its bed, only cross at a ford or the bridge
    const deep = new Uint8Array(N * N), deepLvl = new Float32Array(N * N).fill(1e9), creekPts = new Map(), bridgeable = new Uint8Array(N * N), noBridge = new Uint8Array(N * N);
    const creekAt = (x, z) => {
      // the nearest creek segment (its points can lie several metres apart: a road crossing between them
      // still crosses it), with the level where it is crossed
      let best = null, bd = 1e9, bl = 0;
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) { const a = creekPts.get((Math.floor(x / 6) + dx) * 100003 + Math.floor(z / 6) + dz); if (a) for (const q of a) {
        const vx = q.nx - q.x, vz = q.nz - q.z, L2 = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - q.x) * vx + (z - q.z) * vz) / L2));
        const d = Math.hypot(x - q.x - vx * t, z - q.z - vz * t) - q.w;
        if (d < bd) { bd = d; best = q; bl = q.lvl + (q.nl - q.lvl) * t; }
      } }
      return bd < 1.5 ? { ...best, lvl: bl } : null;
    };
    for (const r of rivers) for (let pi = 0; pi < r.length; pi++) {
      const p = r[pi];
      if (p.w < 2.5) {
        // small creeks: the road fords them at their own level (it can't be cut down below one)
        const a0 = r[Math.max(0, pi - 1)], a1 = r[Math.min(r.length - 1, pi + 1)];
        const k = Math.floor(p.x / 6) * 100003 + Math.floor(p.z / 6); let a = creekPts.get(k); if (!a) creekPts.set(k, (a = [])); a.push({ x: p.x, z: p.z, w: p.w, lvl: p.lvl, tx: a1.x - a0.x, tz: a1.z - a0.z, nx: a1.x, nz: a1.z, nl: a1.lvl });
        continue;
      }
      const R = Math.ceil((p.w + 5) / CELL), ci = Math.floor((p.x + HALF) / CELL), cj = Math.floor((p.z + HALF) / CELL);
      // (a creek up to twenty-odd metres across the county will bridge; the big river only at its fords)
      const canBridge = r !== trunk && !p.pool && p.w <= 11;
      for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
        const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= N || j >= N) continue;
        if (Math.hypot(di, dj) * CELL <= p.w + 4) { deep[j * N + i] = 1; deepLvl[j * N + i] = Math.min(deepLvl[j * N + i], p.lvl); if (canBridge) bridgeable[j * N + i] = 1; else noBridge[j * N + i] = 1; }
      }
    }
    // beside a millpond or beaver pond, the ground the pond could spill over: a road passing there
    // keeps its bed above the water (it is carried on a causeway, not cut down below the pond)
    const pondLvl = new Float32Array(N * N).fill(-1e9);
    for (const r of rivers) for (const p of r) {
      if (!p.pool) continue;
      const R = Math.ceil((p.w + 16) / CELL), ci = Math.floor((p.x + HALF) / CELL), cj = Math.floor((p.z + HALF) / CELL);
      for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
        const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= N || j >= N) continue;
        if (Math.hypot(di, dj) * CELL <= p.w + 16) pondLvl[j * N + i] = Math.max(pondLvl[j * N + i], p.lvl);
      }
    }
    // ponds: round, not through
    for (let k = 0; k < N * N; k++) if (lakeId[k] >= 0) for (let d = 0; d < 9; d++) { const q = k + ((d % 3) - 1) + (((d / 3) | 0) - 1) * N; if (q >= 0 && q < N * N) deep[q] = 1; }
    // quarry pits are dug later, in the terrain sampler: keep the roads out of them
    for (const q of sites) if (q.kind === 'quarry') {
      const ci = Math.floor((q.x + HALF) / CELL), cj = Math.floor((q.z + HALF) / CELL);
      for (let dj = -5; dj <= 5; dj++) for (let di = -5; di <= 5; di++) if (Math.hypot(di, dj) * CELL < 34) { const i = ci + di, j = cj + dj; if (i >= 0 && j >= 0 && i < N && j < N) deep[j * N + i] = 2; }
    }
    // the railroad's corridor: a road crosses it (at grade), it doesn't run along it
    const railCell = new Uint8Array(N * N);
    if (rail) for (let i = 0; i < rail.length - 1; i++) {
      const a = rail[i], b = rail[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
      for (let s2 = 0; s2 <= L; s2 += 2) {
        const x = a.x + (b.x - a.x) * s2 / L, z = a.z + (b.z - a.z) * s2 / L, ci = Math.floor((x + HALF) / CELL), cj = Math.floor((z + HALF) / CELL);
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const i2 = ci + di, j2 = cj + dj; if (i2 >= 0 && j2 >= 0 && i2 < N && j2 < N && Math.hypot(-HALF + (i2 + 0.5) * CELL - x, -HALF + (j2 + 0.5) * CELL - z) < 8) railCell[j2 * N + i2] = 1; }
      }
    }
    const lakeIdAt = (q) => lakeId[q] >= 0 || (q % N > 0 && lakeId[q - 1] >= 0) || lakeId[q + 1] >= 0 || lakeId[q - N] >= 0 || lakeId[q + N] >= 0;
    const g = new Float32Array(N * N), from = new Int32Array(N * N), stamp = new Int32Array(N * N), done = new Int32Array(N * N);
    let run = 0;
    // the ground as a road finds it: levelled where people have levelled it (worldgen pads, same radii and banks)
    const UNDER = 4.8, BY = 4.4; // (m, from a road under the track up to the rails: a loaded hay wagon; and how near the middle of the track a road is on it)
    const yards = sites.filter((q) => YARD[q.kind]).map((q) => ({ x: q.x, z: q.z, r: YARD[q.kind], h: q.h }));
    const G0 = Float32Array.from(H), laid = new Uint8Array(N * N); // (laid: which of a cell's neighbours a road runs on to from it already)
    for (const q of yards) {
      const R = q.r + 16, ci = Math.floor((q.x + HALF) / CELL), cj = Math.floor((q.z + HALF) / CELL), m = Math.ceil(R / CELL);
      for (let j = Math.max(0, cj - m); j <= Math.min(N - 1, cj + m); j++) for (let i = Math.max(0, ci - m); i <= Math.min(N - 1, ci + m); i++) { const k = j * N + i; if (!deep[k]) G0[k] = lerp(q.h, G0[k], smoothstep(q.r, R, Math.hypot(-HALF + (i + 0.5) * CELL - q.x, -HALF + (j + 0.5) * CELL - q.z))); }
    }
    let turnCost = 0;
    const heap = new Heap(N * N * 2);
    // Water no road crosses: deep, and neither forded nor to be bridged. And the ground cut up by it: where there is no way round
    // from one piece to another there is no use looking for one all over the country.
    const barred = (q) => deep[q] === 2 || (deep[q] && !ford[q] && !(bridgeable[q] && !noBridge[q] && !lakeIdAt(q)));
    const piece = new Int32Array(N * N); {
      const st = []; let n = 0;
      for (let y0 = 2; y0 < N - 2; y0++) for (let x0 = 2; x0 < N - 2; x0++) {
        const k0 = y0 * N + x0; if (piece[k0] || barred(k0)) continue; piece[k0] = ++n; st.push(k0);
        while (st.length) { const k = st.pop(), x = k % N, y = (k / N) | 0; for (const [dx, dy] of NB) { const nx = x + dx, ny = y + dy, q = ny * N + nx; if (nx < 2 || ny < 2 || nx > N - 3 || ny > N - 3 || piece[q] || barred(q)) continue; piece[q] = n; st.push(q); } }
      }
    }
    const pieces = (k) => (piece[k] ? [piece[k]] : NB.map(([x, y]) => piece[k + y * N + x]).filter(Boolean)); // (an end in the water itself, a bridge's: whatever it is beside)
    const roadAstar = (s0, t0) => {
      if (!pieces(s0).some((a) => pieces(t0).includes(a))) return null;
      run++; heap.n = 0;
      const tx = t0 % N, ty = (t0 / N) | 0;
      g[s0] = 0; stamp[s0] = run; from[s0] = -1; heap.push(s0, 0);
      let it = 0; // (a cell is gone back to for every better way found to it, which for a long road can be without end: past a share of the country, once more each and no oftener)
      while (heap.n) {
        const k = heap.pop();
        if (k === t0) break;
        const x = k % N, y = (k / N) | 0; if (heap.top > Math.fround(g[k] + Math.hypot(x - tx, y - ty) * 2.6) + 0.01) continue; // (a better way to it has been found and followed since)
        if (++it > N * N * 0.4) { if (done[k] === run) continue; done[k] = run; }
        for (let d = 0; d < 8; d++) {
          const nx = x + NB[d][0], ny = y + NB[d][1];
          if (nx < 2 || ny < 2 || nx > N - 3 || ny > N - 3) continue;
          const q = ny * N + nx, dl = NB[d][0] && NB[d][1] ? 1.414 : 1;
          // (a road already there is taken in preference to a new one beside it, and its grade has been made)
          const on = laid[k] >> d & 1, grade = on ? 0 : Math.abs(G0[q] - G0[k]) / (CELL * dl);
          let c = dl * ((on ? 0.7 : 1) + (grade / 0.09) ** 2 + (grade > 0.16 ? 60 : 0));
          if (barred(q)) { if (q !== t0) continue; }
          else if (deep[q]) c += ford[q] ? 4 : 45; // (a bridge: dear, but no detour of kilometres)
          else if (chan[q]) c += 6;
          if (railCell[q]) c += 30;
          // (doubling back on itself within a cell or two, if that is to be dear: see gentlest)
          if (turnCost && from[k] >= 0 && !on) { const j = from[k], ux = x - j % N, uy = y - ((j / N) | 0), T = ux * NB[d][0] + uy * NB[d][1]; if (T < 0) c += turnCost; else if (from[j] >= 0 && (x - from[j] % N) * NB[d][0] + (y - ((from[j] / N) | 0)) * NB[d][1] < 0) c += turnCost / 2; }
          const ng = g[k] + c;
          if (stamp[q] === run && ng >= g[q]) continue;
          stamp[q] = run; g[q] = ng; from[q] = k;
          heap.push(q, ng + Math.hypot(nx - tx, ny - ty) * 2.6); // weighted A*: near-optimal, much faster
        }
      }
      if (stamp[t0] !== run) return null;
      const path = [];
      for (let k = t0; k >= 0 && path.length < 6000; k = from[k]) path.push(k);
      return path.reverse();
    };
    // a path of cells with its corners rounded off
    const rounded = (path) => {
      let line = path.map((k) => ({ x: -HALF + ((k % N) + 0.5) * CELL, z: -HALF + (((k / N) | 0) + 0.5) * CELL, h: G0[k] }));
      for (let it = 0; it < 2; it++) {
        const sm = [line[0]];
        for (let i = 0; i < line.length - 1; i++) { const p = line[i], q = line[i + 1]; sm.push({ x: p.x * 0.75 + q.x * 0.25, z: p.z * 0.75 + q.z * 0.25, h: p.h * 0.75 + q.h * 0.25 }, { x: p.x * 0.25 + q.x * 0.75, z: p.z * 0.25 + q.z * 0.75, h: p.h * 0.25 + q.h * 0.75 }); }
        sm.push(line[line.length - 1]); line = sm;
      }
      return line;
    };
    // The way from one cell to another. The path climbs a steep hill in a zigzag of single cells, and rounded off that is
    // half as long as the climb needs: where it comes out too steep, look again with doubling back made dear, so the
    // legs are longer, and take whichever is gentlest.
    const tooSteep = (path) => { // (m climbed over what a grade of 16 % would, all along it, in 30 m lengths)
      const L = rounded(path); let m = 0, a = 0, d = 0; const D = [0];
      for (let i = 1; i < L.length; i++) { d += Math.hypot(L[i].x - L[i - 1].x, L[i].z - L[i - 1].z); D.push(d); while (D[i] - D[a + 1] >= 30) a++; if (d - D[a] >= 30) m += Math.max(0, Math.abs(L[i].h - L[a].h) / (d - D[a]) - 0.16) * (D[i] - D[i - 1]); }
      return m;
    };
    const gentlest = (s0, t0) => {
      let best = roadAstar(s0, t0); if (!best) return null;
      let bm = tooSteep(best);
      for (const c of [14, 30]) { if (bm < 0.3) break; turnCost = c; const p = roadAstar(s0, t0), m = p ? tooSteep(p) : 1e9; if (m < bm * 0.85 && p.length < best.length * 1.6 + 20) { best = p; bm = m; } }
      turnCost = 0;
      return best;
    };
    const hubs = sites.filter((s) => s.kind === 'town' || s.kind === 'ghosttown');
    const farms = sites.filter((s) => s.kind === 'homestead' || s.kind === 'quarry');
    const links = [];
    for (let i = 1; i < hubs.length; i++) {
      let best = null, bd = 1e9;
      for (let j = 0; j < i; j++) { const d = Math.hypot(hubs[i].x - hubs[j].x, hubs[i].z - hubs[j].z); if (d < bd) { bd = d; best = hubs[j]; } }
      if (best) links.push([hubs[i], best]); // (however far: a town has a road to it)
    }
    const linked = [...hubs];
    for (const f of farms) {
      let best = null, bd = 1e9;
      for (const h of linked) { const d = Math.hypot(f.x - h.x, f.z - h.z); if (d < bd) { bd = d; best = h; } }
      if (best && bd < 1900) { links.push([f, best]); linked.push(f); }
    }
    const endOf = (s) => {
      if (s.kind !== 'quarry') return s;
      let best = s, bh = 1e9;
      for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283, x = s.x + Math.cos(a) * 40, z = s.z + Math.sin(a) * 40, h = H[cellOf({ x, z })]; if (h < bh) { bh = h; best = { x, z, kind: 'quarry' }; } }
      return best;
    };
    const roadBed = new Map(), rkey = (x, z) => Math.floor(x / 4) * 100003 + Math.floor(z / 4);
    // the levelled ground of the homeplaces (worldgen pads, same radii): a road comes up to it at its
    // own grade, not up a bank
    {
      for (const q of yards) {
        const R = q.r;
        for (let dz = -R; dz <= R; dz += 3) for (let dx = -R; dx <= R; dx += 3) {
          if (dx * dx + dz * dz > R * R) continue;
          const p = { x: q.x + dx, z: q.z + dz, h: q.h }, k = rkey(p.x, p.z); let arr = roadBed.get(k); if (!arr) roadBed.set(k, (arr = [])); arr.push(p);
        }
      }
    }
    // the track, by the nearest point of it: a road crosses it on the level, or goes under
    const trackHash = new Map();
    if (rail) for (let i = 0; i < rail.length - 1; i++) {
      const a = rail[i], b = rail[i + 1]; if (a.tun && b.tun) continue;
      for (const [x, z] of [[a.x, a.z], [b.x, b.z], [(a.x + b.x) / 2, (a.z + b.z) / 2]]) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const k = (Math.floor(x / 12) + di) * 100003 + Math.floor(z / 12) + dj; let q = trackHash.get(k); if (!q) trackHash.set(k, (q = new Set())); q.add(i); }
    }
    const nearTrack = (x, z) => {
      let best = null; const c = trackHash.get(Math.floor(x / 12) * 100003 + Math.floor(z / 12)); if (!c) return null;
      for (const i of c) { const a = rail[i], b = rail[i + 1], vx = b.x - a.x, vz = b.z - a.z, t = clamp(((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz || 1), 0, 1), d = Math.hypot(x - a.x - vx * t, z - a.z - vz * t); if (!best || d < best.d) best = { d, h: a.h + (b.h - a.h) * t, x: a.x + vx * t, z: a.z + vz * t }; }
      return best;
    };
    for (let [a, b] of links) {
      a = endOf(a); b = endOf(b);
      let path = gentlest(cellOf(a), cellOf(b));
      if (!path) {
        // across the big river: go by way of the nearest ford or the bridge
        const xs = [...fords, ...(bridge ? [bridge] : [])].sort((p, q) => (Math.hypot(p.x - a.x, p.z - a.z) + Math.hypot(p.x - b.x, p.z - b.z)) - (Math.hypot(q.x - a.x, q.z - a.z) + Math.hypot(q.x - b.x, q.z - b.z)));
        for (const c of xs.slice(0, 2)) {
          const p1 = gentlest(cellOf(a), cellOf(c)), p2 = p1 && gentlest(cellOf(c), cellOf(b));
          if (p1 && p2) { path = p1.concat(p2.slice(1)); break; }
        }
      }
      if (globalThis.__roadDebug) globalThis.__roadDebug.push([a.kind, b.kind, Math.round(Math.hypot(a.x - b.x, a.z - b.z)), path ? path.length : 'FAIL']);
      if (!path || path.length < 4) continue;
      let line = rounded(path);
      for (let i = 1; i < path.length; i++) for (const [u, v] of [[path[i - 1], path[i]], [path[i], path[i - 1]]]) laid[u] |= 1 << NB.findIndex(([x, y]) => u + y * N + x === v);
      // the road bed: a smoothed grade, not every bump of the ground
      const hs = line.map((p) => p.h);
      for (let i = 0; i < line.length; i++) { let a = 0, n = 0; for (let j = Math.max(0, i - 6); j <= Math.min(line.length - 1, i + 6); j++) { a += hs[j]; n++; } line[i].h = a / n; }
      // Where it meets a creek: a little one it fords, at a riffle; anything bigger the county bridged
      // (and some of the small ones too). The deck stands clear of a freshet, the road comes up to it on
      // a fill at a team's grade, and the creek runs on under it in its own channel.
      const sAt = [0]; for (let i = 1; i < line.length; i++) sAt.push(sAt[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z));
      const spans = [];
      for (let i = 0; i < line.length - 1; i++) {
        const a = line[i], b = line[i + 1];
        for (const sg of riverSegsNear((a.x + b.x) / 2, (a.z + b.z) / 2)) {
          const X = segX(a, b, sg); if (!X) continue;
          const { t, u } = X, p = sg.p, q = sg.q, w = p.w + (q.w - p.w) * u, lvl = p.lvl + (q.lvl - p.lvl) * u;
          if (sg.r === trunk || p.pool || q.pool || p.fall || q.fall || w < 1.0) continue;
          const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, s0 = sAt[i] + (sAt[i + 1] - sAt[i]) * t;
          if (fords.some((f) => Math.hypot(f.x - x, f.z - z) < 30) || spans.some((S) => Math.abs(S.s0 - s0) < S.span / 2 + 12)) continue;
          const hb = mulberry32(Math.floor(x * 3.1 + z * 7.3) >>> 0)();
          if (w < 2.5 && hb > 0.25 + (w - 1) * 0.35) continue; // (a ford: wagons went through the small ones)
          // the road's heading here, the creek's, and how square it crosses
          const a3 = line[Math.max(0, i - 2)], b3 = line[Math.min(line.length - 1, i + 3)], rl = Math.hypot(b3.x - a3.x, b3.z - a3.z) || 1, ux = (b3.x - a3.x) / rl, uz = (b3.z - a3.z) / rl;
          const cl = Math.hypot(q.x - p.x, q.z - p.z) || 1, cx = (q.x - p.x) / cl, cz = (q.z - p.z) / cl, sq = Math.max(0.55, Math.abs(ux * -cz + uz * cx));
          const span = Math.min(44, (w * 2 + 2.6) / sq), deck0 = lvl + Math.max(1.7, 1.0 + 0.36 * w);
          spans.push({ i, s0, x, z, ux, uz, w, lvl, span, deck0, hb, cx, cz });
        }
      }
      // where the ground is too steep for a team, the bed is cut into the hill and filled below
      // (the sunken "holloways" of old mountain roads): relax the profile to a 15% grade
      // through a ford the bed is the river bottom: pinned at the water, with ramps cut down to it
      const nearSpan = (i, m) => spans.some((S) => Math.abs(sAt[i] - S.s0) < S.span / 2 + m);
      const pin = line.map((p, i) => { const L = deepLvl[cellOf(p)]; return L < 1e8 && !nearSpan(i, 10) ? L - 0.05 : null; });
      const n = line.length, G = 0.14, ds = [0];
      for (let i = 1; i < n; i++) ds.push(Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z));
      // grade-limited envelopes: cut everything (lo) or fill everything (hi); the bed is their mean,
      // so cuts and fills balance, and it never rises above a ford it passes through
      const lo = line.map((p) => p.h), hi = lo.slice(), pe = pin.map((v) => (v === null ? 1e9 : v));
      for (let i = 1; i < n; i++) { lo[i] = Math.min(lo[i], lo[i - 1] + G * ds[i]); hi[i] = Math.max(hi[i], hi[i - 1] - G * ds[i]); pe[i] = Math.min(pe[i], pe[i - 1] + G * ds[i]); }
      for (let i = n - 2; i >= 0; i--) { lo[i] = Math.min(lo[i], lo[i + 1] + G * ds[i + 1]); hi[i] = Math.max(hi[i], hi[i + 1] - G * ds[i + 1]); pe[i] = Math.min(pe[i], pe[i + 1] + G * ds[i + 1]); }
      for (let i = 0; i < n; i++) line[i].h = Math.min((lo[i] + hi[i]) / 2, pe[i]);
      // where it runs on a road already laid out, it *is* that road: take its bed there, and
      // keep the grade limit either side of the junction
      const pv = line.map((p) => { let h = null, bd = 3.5; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) for (const q of roadBed.get(rkey(p.x + u * 4, p.z + v * 4)) || []) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; h = q.h; } } return h; });
      if (pv.some((v) => v !== null)) {
        const up = pv.map((v) => (v === null ? 1e9 : v)), dn = pv.map((v) => (v === null ? -1e9 : v));
        for (let i = 1; i < n; i++) { up[i] = Math.min(up[i], up[i - 1] + G * ds[i]); dn[i] = Math.max(dn[i], dn[i - 1] - G * ds[i]); }
        for (let i = n - 2; i >= 0; i--) { up[i] = Math.min(up[i], up[i + 1] + G * ds[i + 1]); dn[i] = Math.max(dn[i], dn[i + 1] - G * ds[i + 1]); }
        for (let i = 0; i < n; i++) line[i].h = Math.min(up[i], Math.max(dn[i], line[i].h));
      }
      // never below a small creek it crosses: raise the bed to the ford, ramping either side
      {
        // (however deep the cut would have been: a road can't pass under a creek, so it climbs to it at a
        // team's grade and crosses on a low fill over the culvert)
        const side = (c, q) => Math.sign(c.tx * (q.z - c.z) - c.tz * (q.x - c.x));
        const lp = line.map((p, i) => { const c = creekAt(p.x, p.z); if (!c || nearSpan(i, 6)) return -1e9; const a = line[Math.max(0, i - 3)], b = line[Math.min(n - 1, i + 3)]; return side(c, a) !== side(c, b) ? c.lvl - 0.15 : -1e9; }); // (alongside a creek is not across it)
        if (lp.some((v) => v > -1e8)) {
          // and never flying over one on a fill either: an old wagon road goes down to the creek and fords it
          const cp = lp.map((v) => (v > -1e8 ? v + 0.3 : 1e9));
          for (let i = 1; i < n; i++) { lp[i] = Math.max(lp[i], lp[i - 1] - G * ds[i]); cp[i] = Math.min(cp[i], cp[i - 1] + G * ds[i]); }
          for (let i = n - 2; i >= 0; i--) { lp[i] = Math.max(lp[i], lp[i + 1] - G * ds[i + 1]); cp[i] = Math.min(cp[i], cp[i + 1] + G * ds[i + 1]); }
          // (where they can't all be met, never under a creek: being over one wins)
          for (let i = 0; i < n; i++) if (pin[i] === null) line[i].h = Math.max(Math.min(line[i].h, pe[i], cp[i]), lp[i]);
        }
      }
      // beside a pond: above its water, ramping up to it at a team's grade
      {
        const pl = line.map((p) => { const L = pondLvl[cellOf(p)]; return L > -1e8 && L + 0.35 > p.h ? L + 0.35 : -1e9; });
        if (pl.some((v) => v > -1e8)) {
          for (let i = 1; i < n; i++) pl[i] = Math.max(pl[i], pl[i - 1] - G * ds[i]);
          for (let i = n - 2; i >= 0; i--) pl[i] = Math.max(pl[i], pl[i + 1] - G * ds[i + 1]);
          for (let i = 0; i < n; i++) if (pin[i] === null) line[i].h = Math.max(line[i].h, Math.min(pl[i], line[i].h + 3));
        }
      }
      // the bridges: the deck level across the span, the approaches graded to it either side. Over a
      // creek in a deep cut the deck is carried at the height of its banks instead.
      for (const S of spans) {
        let bank = 1e9; for (let i = 0; i < n; i++) { const e = Math.abs(sAt[i] - S.s0) - S.span / 2; if (e > 0 && e < 6) bank = Math.min(bank, line[i].h); }
        S.deck = Math.min(S.lvl + 9, Math.max(S.deck0, bank < 1e8 ? bank - 0.3 : -1e9));
        roadBridges.push({ x: S.x, z: S.z, ux: S.ux, uz: S.uz, span: +S.span.toFixed(2), deck: +S.deck.toFixed(2), w: S.w, lvl: S.lvl, cx: S.cx, cz: S.cz, hb: S.hb });
      }
      // Last, the whole of it at once: every place its height is not its own to choose (a homeplace's levelled yard, the
      // track, a bridge deck, a ford, a road it runs into, a creek it crosses), and between each and the next an even
      // grade, a team's where there is room for it and otherwise the least that will do. (Each of the steps above has its
      // own reach, and where one stopped or another overruled it the bed stepped by metres.)
      const fix = new Array(n).fill(null), creeks = [], rails = line.map((p) => nearTrack(p.x, p.z));
      for (let i = 0; i < n; i++) {
        const p = line[i], yard = yards.find((q) => Math.hypot(q.x - p.x, q.z - p.z) <= q.r), S = spans.find((q) => Math.abs(sAt[i] - q.s0) <= q.span / 2 + 1.2);
        if (yard) fix[i] = yard.h; else if (S) fix[i] = S.deck; else if (pin[i] !== null) fix[i] = pin[i]; else if (pv[i] !== null) fix[i] = pv[i];
        else if (i && i < n - 1) { const c = creekAt(p.x, p.z); if (c) { const a = line[Math.max(0, i - 3)], b = line[Math.min(n - 1, i + 3)], sd = (q) => Math.sign(c.tx * (q.z - c.z) - c.tz * (q.x - c.x)); if (sd(a) !== sd(b)) { fix[i] = clamp(p.h, c.lvl - 0.15, c.lvl + 0.3); creeks.push(i); } } }
      }
      // where it crosses the track: on the level, if it can come up (or down) to it; if the track is too high on its
      // fill for that, underneath, through an opening the line goes over on a trestle
      const need = (i, h, only = 0) => { let m = 0; for (const d of [-1, 1]) if (d !== -only) for (let j = i + d; j >= 0 && j < n; j += d) if (fix[j] !== null) { m = Math.max(m, Math.abs(fix[j] - h) / Math.max(1, Math.abs(sAt[j] - sAt[i]))); break; } return m; };
      for (let i = 0; i < n; i++) {
        if (!rails[i] || rails[i].d > BY) continue;
        let j = i; while (j < n - 1 && rails[j + 1] && rails[j + 1].d <= BY) j++;
        let m = i; for (let k = i; k <= j; k++) if (rails[k].d < rails[m].d) m = k;
        const T = rails[m], under = T.h - UNDER, inYard = fix[m] !== null && yards.some((q) => Math.hypot(q.x - line[m].x, q.z - line[m].z) <= q.r + 16);
        for (let k = i; k <= j; k++) if (fix[k] !== null && !inYard) fix[k] = null;
        if (!inYard) {
          const low = Math.min(under, line[m].h);
          if (need(m, T.h) > 0.17 && need(m, low) < need(m, T.h)) { for (let k = i; k <= j; k++) fix[k] = low; if (!underpasses.some((q) => Math.hypot(q.x - T.x, q.z - T.z) < 4)) underpasses.push({ x: T.x, z: T.z, h: low, top: T.h }); }
          else for (let k = i; k <= j; k++) fix[k] = rails[k].h;
        }
        i = j;
      }
      // (a creek close under a bridge or a yard: the road is carried over it on a higher fill, the creek in a culvert)
      for (let q = 0; q < creeks.length; q++) {
        const i = creeks[q]; let j = i; while (creeks[q + 1] === j + 1) { j++; q++; }
        if (fix[i] === null || fix[j] === null) continue;
        const h0 = Math.max(fix[i], fix[j]), worst = (h) => Math.max(need(i, h, -1), need(j, h, 1));
        let b = 0, bm = worst(h0); for (let u = 0.25; u <= 3 && bm > 0.16; u += 0.25) { const m = worst(h0 + u); if (m < bm - 0.002) { bm = m; b = h0 + u; } }
        if (b) for (let k = i; k <= j; k++) fix[k] = b;
      }
      for (let i = 0, a = -1; i <= n; i++) {
        if (i < n && fix[i] === null) continue;
        const A = a >= 0 ? fix[a] : null, B = i < n ? fix[i] : null, m = A !== null && B !== null ? Math.max(G, Math.abs(B - A) / Math.max(0.1, sAt[i] - sAt[a])) : G;
        for (let k = a + 1; k < i; k++) {
          let lo2 = -1e9, hi2 = 1e9;
          if (A !== null) { const e = m * (sAt[k] - sAt[a]); lo2 = A - e; hi2 = A + e; }
          if (B !== null) { const e = m * (sAt[i] - sAt[k]); lo2 = Math.max(lo2, B - e); hi2 = Math.min(hi2, B + e); }
          line[k].h = Math.min(hi2, Math.max(lo2, line[k].h));
        }
        if (B !== null) line[i].h = B; a = i;
      }
      for (const p of line) { const k = rkey(p.x, p.z); let a = roadBed.get(k); if (!a) roadBed.set(k, (a = [])); a.push(p); }
      for (const p of line) G0[cellOf(p)] = p.h; // (and the next road finds this one as it stands, on its fills and in its cuts)
      roads.push(line);
    }
  }
  // karst: where limestone underlies gentle ground, the rock dissolves from below and the surface
  // sags into sinkholes (dolines) — round hollows that swallow their water underground
  const sinks = [];
  let roadPts = null, roadN = -1; // (laid out again when a road has been added)
  const offRoad = (x, z, r) => { if (roadN !== roads.length) { roadPts = pointGrid(roads, 3); roadN = roads.length; } return !roadPts(x, z, r + 9, true); };
  // over each cave, on the bench above, the swallets where the water goes in
  for (const C of caves) for (let i = 0, got = 0; i < 12 && got < 3; i++) {
    // the flattest spots along the line of the passage, up on the bench above it
    const d = 34 + i * 12 + rnd() * 8, sx = C.x + C.ux * d + (rnd() - 0.5) * 18, sz = C.z + C.uz * d + (rnd() - 0.5) * 18;
    const k = cellOf2(sx, sz); if (slopeAt(k) > 0.42 || chan[k] || sinks.some((q) => Math.hypot(q.x - sx, q.z - sz) < 18) || !offRoad(sx, sz, 9)) continue;
    got++;
    const r = 4 + rnd() * 5;
    sinks.push({ x: sx, z: sz, r, d: r * (0.3 + rnd() * 0.15), cave: true });
  }
  for (let n = 0; n < 95000 && sinks.length < 22; n++) {
    const x = 10 + Math.floor(rnd() * (N - 20)), y = 10 + Math.floor(rnd() * (N - 20)), k = y * N + x;
    if (chan[k] || slopeAt(k) > 0.16) continue;
    const p = pos(k);
    if (geo.layerAt(p.x, p.z, H[k] - 3) !== ROCK.LIMESTONE || geo.sed(p.x, p.z) < 0.5) continue;
    if (!clearOf(p, 70) || !clearOf(p, 120, sinks)) continue;
    const r = 6 + rnd() * 8;
    if (!offRoad(p.x, p.z, r * 4)) continue; // (the cluster spreads ~3 radii)
    sinks.push({ x: p.x, z: p.z, r, d: r * (0.25 + rnd() * 0.15) });
    // they come in clusters along the same bed
    for (let c = 0; c < 2; c++) if (rnd() < 0.5) { const a = rnd() * 6.28, dd = r * 2.5 + rnd() * 20; sinks.push({ x: p.x + Math.cos(a) * dd, z: p.z + Math.sin(a) * dd, r: r * (0.5 + rnd() * 0.5), d: r * 0.25 }); }
  }
  placeRuins({ H, rivers, trunk, lakeId, sites, rail, seed, fords, crossings, dams, falls, roads, roadBridges, bridge, open, caves, shelters, sinks, res: reservoir });
  if (reservoir && reservoir.road.length > 6) roads.push(Object.assign(reservoir.road, { drowned: true }));
  const { slides, slideSites } = siteSlides();
  const power = placePower({ H, lakeId, sites, rail, roads, rivers, res: reservoir, seed });
  return { reservoir, power, falls, fords, caves, shelters, open, crossings, bridge, trails, roads, underpasses, roadBridges, sinks, dams, rail, tunnels, slides, slideSites };

  // Landslides (shape: slides.js). Where they go: steep hollows (29-42° on the grid) whose soil lies on
  // shale or the old crystalline rock, not on the sandstone that holds up the cliffs, down a fall line
  // long enough to carry a run-out, and clear of the creeks, roads, railroad and anything built. A few
  // went long ago and lie at every age in the world (nothing here is new); the rest are waiting, and a
  // long enough wet spell may take one while you are here (game/slides.js).
  function siteSlides() {
    const rS = mulberry32(seed + 4243); // (its own stream: the features before it are as they were)
    const bilH = (x, z) => {
      let gx = (x + HALF) / CELL - 0.5, gz = (z + HALF) / CELL - 0.5;
      gx = clamp(gx, 0, N - 1.001); gz = clamp(gz, 0, N - 1.001);
      const i = gx | 0, j = gz | 0, fx = gx - i, fz = gz - j, k = j * N + i;
      return (H[k] * (1 - fx) + H[k + 1] * fx) * (1 - fz) + (H[k + N] * (1 - fx) + H[k + N + 1] * fx) * fz;
    };
    const wet = (x, z, r) => { const k = cellOf2(x, z), cx = k % N, cy = (k / N) | 0; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const q = (cy + dy) * N + cx + dx; if (q >= 0 && q < N * N && (chan[q] || lakeId[q] >= 0)) return true; } return false; };
    const railNear = (x, z, d) => rail && rail.some((p) => Math.abs(p.x - x) < d && Math.abs(p.z - z) < d);
    // (nor across a game trail: the animals' way would run off a scarp)
    const trailNear = pointGrid(trails);
    const keep = [...caves, ...shelters, ...falls, ...dams, ...fords];
    const all = [];
    const tan = (d) => Math.tan(d * Math.PI / 180);
    for (let n = 0; n < 190000 && all.length < 75; n++) {
      const cx = 20 + Math.floor(rS() * (N - 40)), cy = 20 + Math.floor(rS() * (N - 40)), k = cy * N + cx;
      const s = slopeAt(k);
      if (s < tan(29) || s > tan(42) || chan[k] || lakeId[k] >= 0 || tpi[k] > 2 || acc[k] < 2) continue;
      const p = pos(k);
      if (Math.abs(p.x) > HALF - 160 || Math.abs(p.z) > HALF - 160) continue;
      const rock = geo.layerAt(p.x, p.z, H[k] - 2);
      if (rock === ROCK.SANDSTONE || (rock === ROCK.LIMESTONE && rS() < 0.7)) continue;
      const [gx, gz] = gradAt(k), gl = Math.hypot(gx, gz), ux = -gx / gl, uz = -gz / gl, vx = -uz, vz = ux;
      // down the fall line: as long as the ground keeps falling, short of any water, road or railroad
      const LsWant = 24 + rS() * 28, LdMax = 26 + rS() * 34, w = clamp(LsWant * 0.45 + 4 + rS() * 8, 13, 28);
      let reach = 0, prev = bilH(p.x, p.z), steepSum = 0, steepN = 0;
      for (let d = 4; d <= LsWant + LdMax; d += 4) {
        const qx = p.x + ux * d, qz = p.z + uz * d, hq = bilH(qx, qz);
        if (hq > prev - 0.25 || wet(qx, qz, 2) || !offRoad(qx, qz, 14) || railNear(qx, qz, 30)) break;
        if (d <= LsWant) { steepSum += (prev - hq) / 4; steepN++; }
        prev = hq; reach = d;
      }
      if (reach < 44 || steepN === 0 || steepSum / steepN < tan(24)) continue;
      const Ls = Math.min(LsWant, reach * 0.5), Ld = reach - Ls;
      // the width of it clear too, across the head and the toe
      let clear = true;
      for (const [a, b] of [[0, 1], [0, -1], [Ls, 1], [Ls, -1], [reach, 1.3], [reach, -1.3]]) {
        const qx = p.x + ux * a + vx * b * w * 0.5, qz = p.z + uz * a + vz * b * w * 0.5;
        if (wet(qx, qz, 1) || !offRoad(qx, qz, 14) || railNear(qx, qz, 30)) { clear = false; break; }
      }
      for (let a = 0; a <= Ls + Ld && clear; a += 8) for (const b of [-1, 0, 1]) {
        if (trailNear(p.x + ux * a + vx * b * w * 0.6, p.z + uz * a + vz * b * w * 0.6, 9)) { clear = false; break; }
      }
      if (!clear) continue;
      const mid = { x: p.x + ux * reach * 0.5, z: p.z + uz * reach * 0.5 };
      if (!clearOf(mid, 150 + reach * 0.5) || !awayFromStart(mid, 260) || !clearOf(mid, 90 + reach * 0.5, keep) || !clearOf(mid, 70 + reach * 0.5, sinks) || !clearOf(mid, 160, all.map((S) => ({ x: S.x + S.ux * (S.Ls + S.Ld) * 0.5, z: S.z + S.uz * (S.Ls + S.Ld) * 0.5 })))) continue;
      all.push({ x: p.x, z: p.z, ux, uz, Ls, Ld, w, D: 1.6 + rS() * 2.2, score: -tpi[k] * 0.1 + Math.log(acc[k]) * 0.3 + rS() });
    }
    // the ones that went long ago: the likeliest hollows more often, at every age
    all.sort((a, b) => b.score - a.score);
    const slides = [], slideSites = [];
    for (const S of all) {
      delete S.score;
      if (slides.length < 22 && rS() < 0.55) {
        const r = rS();
        S.age = r < 0.22 ? 1 + rS() * 4 : r < 0.7 ? 8 + rS() * 37 : 60 + rS() * 140;
        slides.push(S);
      } else slideSites.push(S);
    }
    return { slides, slideSites: slideSites.concat(siteReaching(all.concat(slideSites))) };
  }

  // Hollows over something: the same steep, soaked hollows, but over a road, the railroad, a small creek or
  // a homeplace, so that when one goes (only ever while you are here: game/slides.js) it comes down on it.
  // The toe heaps over the road or the track bed, dams the creek, wrecks the house (worldgen sample, the
  // slides that "reach"). Never over the big river or a lake, a fall, a mill or beaver dam, a ford or a
  // crossing, a bridge, a trestle or a tunnel mouth, the flag stop or where you wake.
  function siteReaching(taken) {
    const rS = mulberry32(seed + 4247);
    const bilH = (x, z) => {
      let gx = (x + HALF) / CELL - 0.5, gz = (z + HALF) / CELL - 0.5;
      gx = clamp(gx, 0, N - 1.001); gz = clamp(gz, 0, N - 1.001);
      const i = gx | 0, j = gz | 0, fx = gx - i, fz = gz - j, k = j * N + i;
      return (H[k] * (1 - fx) + H[k + 1] * fx) * (1 - fz) + (H[k + N] * (1 - fx) + H[k + N + 1] * fx) * fz;
    };
    // the big water: cells within reach of a stream 6 m wide and more, and the lakes
    const big = new Uint8Array(N * N);
    for (const r of rivers) for (const p of r) {
      if (!(p.w >= 6)) continue;
      const R = Math.ceil((p.w / 2 + 8) / CELL), ci = Math.floor((p.x + HALF) / CELL), cj = Math.floor((p.z + HALF) / CELL);
      for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) { const i = ci + di, j = cj + dj; if (i >= 0 && j >= 0 && i < N && j < N) big[j * N + i] = 1; }
    }
    const bigAt = (x, z) => { const k = cellOf2(x, z); return big[k] || lakeId[k] >= 0; };
    const chanAt = (x, z) => { const k = cellOf2(x, z); for (const o of [0, 1, -1, N, -N]) if (chan[k + o]) return true; return false; };
    // the roads and the track on the grid (1 a road, 2 the track on the ground, 4 the track on a trestle, a high
    // fill or in a tunnel: never to be buried), a cell and its neighbours
    const built = new Uint8Array(N * N);
    const mark = (x, z, v) => { const ci = Math.floor((x + HALF) / CELL), cj = Math.floor((z + HALF) / CELL); for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const i = ci + di, j = cj + dj; if (i >= 0 && j >= 0 && i < N && j < N) built[j * N + i] |= v; } };
    // (a road's own cells: the toe has to lie over its bed, not near it)
    for (const L of roads) for (let i = 1; i < L.length; i++) { const a = L[i - 1], b = L[i], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3); for (let t = 0; t <= n; t++) built[cellOf2(a.x + (b.x - a.x) * t / n, a.z + (b.z - a.z) * t / n)] |= 1; }
    // (a cutting is just where a slide comes down on a line: the classic case. Not a fill over 4 m)
    for (const q of rail || []) {
      const k = cellOf2(q.x, q.z);
      if (q.tun || q.h - bilH(q.x, q.z) > 4 || chan[k]) built[k] |= 4; // (where it bridges a creek: that cell only)
      else mark(q.x, q.z, 2);
    }
    const builtAt = (x, z) => built[cellOf2(x, z)];
    // the small streams' own points, by 32 m square (a creek is dammed only where its water runs under the toe)
    const creekB = new Map();
    for (const r of rivers) r.forEach((q, i) => { if (q.w < 6) { const k = Math.floor(q.x / 32) * 100003 + Math.floor(q.z / 32); let a = creekB.get(k); if (!a) creekB.set(k, (a = [])); a.push([q, r, i]); } });
    // a dam's ridge reaches across the valley floor on each side until the ground stands above its crest (none
    // where the floor is too broad for a slide to fill: the creek goes round the toe)
    const damOver = (cr, H) => {
      const top = cr.lvl + H, ext = [];
      for (const sd of [-1, 1]) { let got = 0; for (let c = 4; c <= 140; c += 4) if (bilH(cr.x - cr.tz * sd * c, cr.z + cr.tx * sd * c) >= top + 0.4) { got = c; break; } if (!got) return null; ext.push(got); }
      return { ...cr, H, cN: ext[0], cP: ext[1] };
    };
    const creekUnder = (S) => {
      const L = S.Ls + S.Ld, xs = [S.x, S.x + S.ux * L], zs = [S.z, S.z + S.uz * L], m = S.w;
      for (let i = Math.floor((Math.min(...xs) - m) / 32); i <= Math.floor((Math.max(...xs) + m) / 32); i++) for (let j = Math.floor((Math.min(...zs) - m) / 32); j <= Math.floor((Math.max(...zs) + m) / 32); j++)
        for (const [q, r, k] of creekB.get(i * 100003 + j) || []) {
          if (!(slideDist(S, q.x, q.z) < -3 && (q.x - S.x) * S.ux + (q.z - S.z) * S.uz > S.Ls * 0.8)) continue;
          // (across it, with open creek above and below: not the slide's own hollow, whose creek starts in it)
          const a = r[Math.max(0, k - 2)], b = r[Math.min(r.length - 1, k + 2)], tl = Math.hypot(b.x - a.x, b.z - a.z) || 1;
          if (Math.abs(((b.x - a.x) * S.ux + (b.z - a.z) * S.uz) / tl) > 0.7) continue;
          let up = -1, dn = false;
          for (let d = 2; d <= 14; d++) { if (up < 0 && k - d >= 0 && slideDist(S, r[k - d].x, r[k - d].z) > 3) up = k - d; if (k + d < r.length && slideDist(S, r[k + d].x, r[k + d].z) > 3) dn = true; }
          // (its crest is reckoned from the creek where it comes out from under the heap above: that is where the
          // pond starts, and a steep creek may fall metres under the toe)
          if (up >= 0 && dn) { const t2 = Math.hypot(b.x - a.x, b.z - a.z) || 1; return { x: q.x, z: q.z, tx: (b.x - a.x) / t2, tz: (b.z - a.z) / t2, lvl: Math.max(q.lvl, r[up].lvl) }; }
        }
      return null;
    };
    const BUILT = new Set(['homestead', 'shack', 'ghosttown', 'camp', 'still', 'cokeovens', 'schoolhouse', 'tobaccobarn', 'factory']);
    const avoid = [...caves, ...shelters, ...falls, ...dams, ...fords, ...crossings, ...roadBridges, ...(bridge ? [bridge] : []), ...sites.filter((q) => q.kind === 'quarry' || q.kind === 'mill' || q.kind === 'beaver' || q.kind === 'lookout' || q.kind === 'overlook' || q.kind === 'reservoir' || q.kind === 'splashdam' || q.kind === 'carbank')];
    const town = sites.find((q) => q.kind === 'town');
    const tan = (d) => Math.tan(d * Math.PI / 180);
    const mids = taken.map((S) => ({ x: S.x + S.ux * (S.Ls + S.Ld) * 0.5, z: S.z + S.uz * (S.Ls + S.Ld) * 0.5 }));
    const out = [];
    for (let n = 0; n < 160000 && out.length < 34; n++) {
      const cx = 20 + Math.floor(rS() * (N - 40)), cy = 20 + Math.floor(rS() * (N - 40)), k = cy * N + cx;
      const s = slopeAt(k);
      if (s < tan(29) || s > tan(42) || chan[k] || lakeId[k] >= 0 || tpi[k] > 2 || acc[k] < 2) continue;
      const p = pos(k);
      if (Math.abs(p.x) > HALF - 160 || Math.abs(p.z) > HALF - 160) continue;
      const rock = geo.layerAt(p.x, p.z, H[k] - 2);
      if (rock === ROCK.SANDSTONE || (rock === ROCK.LIMESTONE && rS() < 0.7)) continue;
      const [gx, gz] = gradAt(k), gl = Math.hypot(gx, gz), ux = -gx / gl, uz = -gz / gl, vx = -uz, vz = ux;
      const LsWant = 24 + rS() * 28, LdMax = 30 + rS() * 40, w = clamp(LsWant * 0.45 + 4 + rS() * 8, 13, 28);
      // down the fall line as long as the ground falls: across a road, the track, a creek (but not the big water)
      let reach = 0, prev = bilH(p.x, p.z), steepSum = 0, steepN = 0;
      for (let d = 4; d <= LsWant + LdMax; d += 4) {
        const qx = p.x + ux * d, qz = p.z + uz * d, hq = bilH(qx, qz);
        if (hq > prev - 0.25 || bigAt(qx, qz)) break;
        if (d <= LsWant) { steepSum += (prev - hq) / 4; steepN++; }
        prev = hq; reach = d;
      }
      if (reach < 44 || steepN === 0 || steepSum / steepN < tan(24)) continue;
      const Ls = Math.min(LsWant, reach * 0.5), Ld = reach - Ls;
      // what it would come down on (the toe, and the chute for a road or track across the slope)
      const hits = {};
      let bad = false;
      const pts = [];
      for (let a = 0; a <= reach + 6; a += 4) for (const b of [-1, -0.5, 0, 0.5, 1]) { const half = a > Ls * 0.7 ? w * 0.68 : w * 0.5; pts.push([p.x + ux * a + vx * b * half, p.z + uz * a + vz * b * half, a]); }
      const shape = { x: p.x, z: p.z, ux, uz, Ls, Ld, w };
      for (const [x, z, a] of pts) {
        if (bigAt(x, z)) { bad = true; break; }
        const b = builtAt(x, z);
        if (b & 4) { bad = true; break; } // (the track on the ground only: never a trestle, a high fill or a tunnel)
        if (slideDist(shape, x, z) > -2) continue; // (what it comes down on lies under it, not beside it)
        if (b & 1) hits.road = 1;
        if (b & 2) hits.rail = 1;
      }
      if (bad) continue;
      const cross = creekUnder({ x: p.x, z: p.z, ux, uz, Ls, Ld, w });
      if (cross) hits.creek = 1;
      const mid = { x: p.x + ux * reach * 0.5, z: p.z + uz * reach * 0.5 }, toe = { x: p.x + ux * reach, z: p.z + uz * reach };
      // (the homeplace just inside the toe's front: the heap's leading edge comes in against it and through it,
      // racking it over and burying it to the sills, not swallowing it)
      for (const q of sites) { if (!BUILT.has(q.kind)) continue; const dd = slideDist({ x: p.x, z: p.z, ux, uz, Ls, Ld, w }, q.x, q.z); if (dd < -0.5 && dd > -3.5 && (q.x - p.x) * ux + (q.z - p.z) * uz > Ls + Ld * 0.5) hits.build = 1; }
      if (!Object.keys(hits).length) continue;
      if (!clearOf(mid, 90 + reach * 0.5, avoid) || !clearOf(toe, 60, avoid) || !awayFromStart(mid, 300) || (town && Math.hypot(town.x - mid.x, town.z - mid.z) < 300 + reach * 0.5)) continue;
      if (!clearOf(mid, 70 + reach * 0.5, sinks) || !clearOf(mid, 160, mids)) continue;
      // (a slide that comes in on a homeplace is a shallow one: the earth at the walls a metre or so deep)
      const S = { x: p.x, z: p.z, ux, uz, Ls, Ld, w, D: hits.build ? 0.9 + rS() * 0.5 : 1.6 + rS() * 2.2, reach: 1, hits };
      if (cross) { const dm = damOver(cross, 2.5 + rS() * 3); if (dm) S.dam = dm; }
      out.push(S); mids.push(mid);
    }
    // Over the railroad, where it runs along the foot of a slope or is cut into one. The valley sides along the
    // big river are gentler than a hollow's head, but where the line is cut in the bank stands at 1:1 and the
    // slope above is undercut: that is where the hill comes down on the track. A crown a slide's length up the
    // slope from the line, its run-out down onto the bed.
    if (rail) {
      const order = rail.map((q, i) => i).filter((i) => i % 3 === 0);
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rS() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      let got = 0;
      for (const qi of order) {
        if (got >= 3) break;
        const q = rail[qi], kq = cellOf2(q.x, q.z);
        if (q.tun || bilH(q.x, q.z) - q.h < -2.5 || builtAt(q.x, q.z) & 4) continue; // (in a cutting, at grade or on a low fill at the foot of the slope)
        const [gx, gz] = gradAt(kq), gl = Math.hypot(gx, gz);
        if (gl < tan(14)) continue;
        const Ls = 20 + rS() * 14, Ld = 22 + rS() * 14, L = Ls + Ld, w = clamp(Ls * 0.45 + 4 + rS() * 6, 13, 24);
        const cx0 = q.x + gx / gl * (L - 6), cz0 = q.z + gz / gl * (L - 6), kc = cellOf2(cx0, cz0);
        if (slopeAt(kc) < tan(16) || chan[kc] || lakeId[kc] >= 0) continue; // (gentler than a hollow's head: the line undercuts it)
        const rock = geo.layerAt(cx0, cz0, H[kc] - 2);
        if (rock === ROCK.SANDSTONE) continue;
        const [hx, hz] = gradAt(kc), hl = Math.hypot(hx, hz), ux = -hx / hl, uz = -hz / hl, vx = -uz, vz = ux;
        // its fall line has to come down on the track, falling all the way
        const along = (q.x - cx0) * ux + (q.z - cz0) * uz, off = Math.abs(-(q.x - cx0) * uz + (q.z - cz0) * ux);
        if (along < L - 14 || along > L + 4 || off > w * 0.35) continue;
        let ok = true, prev = bilH(cx0, cz0), sum = 0;
        for (let d = 4; d <= Ls; d += 4) { const hq = bilH(cx0 + ux * d, cz0 + uz * d); if (hq > prev - 0.2) { ok = false; break; } sum += (prev - hq) / 4; prev = hq; }
        if (!ok || sum / Math.floor(Ls / 4) < tan(14)) continue;
        const hits = { rail: 1 };
        for (let a = 0; a <= L + 6 && ok; a += 4) for (const b of [-1, -0.5, 0, 0.5, 1]) {
          const half = a > Ls * 0.7 ? w * 0.68 : w * 0.5, x = cx0 + ux * a + vx * b * half, z = cz0 + uz * a + vz * b * half;
          if (bigAt(x, z) || builtAt(x, z) & 4) { ok = false; break; }
          if (builtAt(x, z) & 1 && slideDist({ x: cx0, z: cz0, ux, uz, Ls, Ld, w }, x, z) < -2) hits.road = 1;
        }
        if (!ok) continue;
        const cross = creekUnder({ x: cx0, z: cz0, ux, uz, Ls, Ld, w });
        if (cross) hits.creek = 1;
        const mid = { x: cx0 + ux * L * 0.5, z: cz0 + uz * L * 0.5 }, toe = { x: cx0 + ux * L, z: cz0 + uz * L };
        if (!clearOf(mid, 90 + L * 0.5, avoid) || !clearOf(toe, 60, avoid) || !awayFromStart(mid, 300) || (town && Math.hypot(town.x - mid.x, town.z - mid.z) < 300 + L * 0.5)) continue;
        if (!clearOf(mid, 70 + L * 0.5, sinks) || !clearOf(mid, 160, mids)) continue;
        const dm = cross && damOver(cross, 2.5 + rS() * 3);
        out.push({ x: cx0, z: cz0, ux, uz, Ls, Ld, w, D: 1.4 + rS() * 1.6, reach: 1, hits, ...(dm ? { dam: dm } : {}) }); mids.push(mid); got++;
      }
    }
    // Behind a homeplace: a slide off the slope above it, whose toe's front edge comes in against the buildings
    // (game/slides.js wrecks what it reaches: racked over, buried to the sills)
    {
      const homes = sites.filter((q) => BUILT.has(q.kind));
      for (let i = homes.length - 1; i > 0; i--) { const j = Math.floor(rS() * (i + 1)); [homes[i], homes[j]] = [homes[j], homes[i]]; }
      let got = 0;
      for (const q of homes) {
        if (got >= 2) break;
        // up the steepest way from it, at a few headings
        for (let tr = 0; tr < 6 && got < 2; tr++) {
          const ang = rS() * 6.283, Ls = 20 + rS() * 14, Ld = 20 + rS() * 12, L = Ls + Ld, w = clamp(Ls * 0.45 + 4 + rS() * 6, 14, 24), hwd = w * 0.675;
          const back = L - 2.5, cx0 = q.x + Math.cos(ang) * back, cz0 = q.z + Math.sin(ang) * back, kc = cellOf2(cx0, cz0);
          if (bilH(cx0, cz0) - bilH(q.x, q.z) < back * tan(12) || slopeAt(kc) < tan(18) || chan[kc] || lakeId[kc] >= 0) continue;
          if (geo.layerAt(cx0, cz0, H[kc] - 2) === ROCK.SANDSTONE) continue;
          const [hx, hz] = gradAt(kc), hl = Math.hypot(hx, hz), ux = -hx / hl, uz = -hz / hl, vx = -uz, vz = ux;
          const S = { x: cx0, z: cz0, ux, uz, Ls, Ld, w }, dd = slideDist(S, q.x, q.z);
          if (!(dd < -0.5 && dd > -3.5) || (q.x - cx0) * ux + (q.z - cz0) * uz < Ls + Ld * 0.5) continue;
          let ok = true, prev = bilH(cx0, cz0), sum = 0;
          for (let d = 4; d <= Ls; d += 4) { const hq = bilH(cx0 + ux * d, cz0 + uz * d); if (hq > prev - 0.2) { ok = false; break; } sum += (prev - hq) / 4; prev = hq; }
          if (!ok || sum / Math.floor(Ls / 4) < tan(17)) continue;
          const hits = { build: 1 };
          for (let a2 = 0; a2 <= L + 6 && ok; a2 += 4) for (const b2 of [-1, -0.5, 0, 0.5, 1]) {
            const half = a2 > Ls * 0.7 ? hwd : w * 0.5, x = cx0 + ux * a2 + vx * b2 * half, z = cz0 + uz * a2 + vz * b2 * half;
            if (bigAt(x, z) || builtAt(x, z) & 4) { ok = false; break; }
            if (slideDist(S, x, z) > -2) continue;
            if (builtAt(x, z) & 1) hits.road = 1;
            if (builtAt(x, z) & 2) hits.rail = 1;
          }
          if (!ok) continue;
          const mid = { x: cx0 + ux * L * 0.5, z: cz0 + uz * L * 0.5 };
          if (!clearOf(mid, 60 + L * 0.5, avoid) || !awayFromStart(mid, 300) || (town && Math.hypot(town.x - mid.x, town.z - mid.z) < 300 + L * 0.5)) continue;
          if (!clearOf(mid, 70 + L * 0.5, sinks) || !clearOf(mid, 160, mids)) continue;
          const cross = creekUnder(S), dm = cross && damOver(cross, 2.5 + rS() * 3);
          if (cross) hits.creek = 1;
          out.push({ ...S, D: 0.9 + rS() * 0.5, reach: 1, hits, ...(dm ? { dam: dm } : {}) }); mids.push(mid); got++;
          break;
        }
      }
    }
    // Across a creek: a slide off a steep valley side whose toe runs out over the creek at its foot and stops
    // it (game/slides.js: the pond behind it, and its breaking out). A crown up the side, square to the creek.
    {
      const pts = [];
      rivers.forEach((r, ri) => { for (let i = 10; i < r.length - 10; i++) { const q = r[i]; if (q.w >= 0.4 && q.w < 4 && !q.pool && !q.fall) pts.push([r, i]); } });
      for (let i = pts.length - 1; i > 0; i--) { const j = Math.floor(rS() * (i + 1)); [pts[i], pts[j]] = [pts[j], pts[i]]; }
      let got = 0;
      for (const [r, i] of pts) {
        if (got >= 3) break;
        const q = r[i], a = r[i - 2], b = r[i + 2], tl = Math.hypot(b.x - a.x, b.z - a.z) || 1, tx = (b.x - a.x) / tl, tz = (b.z - a.z) / tl;
        // the steeper side of the valley
        let side = 0, rise = 0;
        for (const sd of [-1, 1]) { const h1 = Math.max((bilH(q.x - tz * sd * 40, q.z + tx * sd * 40) - q.lvl) / 40, (bilH(q.x - tz * sd * 70, q.z + tx * sd * 70) - q.lvl) / 70); if (h1 > rise) { rise = h1; side = sd; } }
        if (rise < tan(14)) continue;
        // (a narrow valley: the far side rises too, so the heap fills the floor from side to side)
        const far = (bilH(q.x + tz * side * 20, q.z - tx * side * 20) - q.lvl) / 20;
        if (far < tan(6)) continue;
        const Ls = 22 + rS() * 16, Ld = 22 + rS() * 14, L = Ls + Ld, w = clamp(Ls * 0.45 + 4 + rS() * 6, 14, 26), hwd = w * 0.675;
        const back = Ls + Ld * 0.4, cx0 = q.x - tz * side * back, cz0 = q.z + tx * side * back, kc = cellOf2(cx0, cz0);
        if (slopeAt(kc) < tan(18) || chan[kc] || lakeId[kc] >= 0) continue;
        if (geo.layerAt(cx0, cz0, H[kc] - 2) === ROCK.SANDSTONE) continue;
        const [hx, hz] = gradAt(kc), hl = Math.hypot(hx, hz), ux = -hx / hl, uz = -hz / hl, vx = -uz, vz = ux;
        const along = (q.x - cx0) * ux + (q.z - cz0) * uz, off = Math.abs(-(q.x - cx0) * uz + (q.z - cz0) * ux);
        if (along < Ls * 0.8 || along > L - hwd * 0.4 || off > w * 0.35) continue;
        let ok = true, prev = bilH(cx0, cz0), sum = 0;
        for (let d = 4; d <= Ls; d += 4) { const hq = bilH(cx0 + ux * d, cz0 + uz * d); if (hq > prev - 0.2) { ok = false; break; } sum += (prev - hq) / 4; prev = hq; }
        if (!ok || sum / Math.floor(Ls / 4) < tan(17)) continue;
        const S = { x: cx0, z: cz0, ux, uz, Ls, Ld, w };
        const cross = creekUnder(S);
        if (!cross) continue;
        const hits = { creek: 1 };
        for (let a2 = 0; a2 <= L + 6 && ok; a2 += 4) for (const b2 of [-1, -0.5, 0, 0.5, 1]) {
          const half = a2 > Ls * 0.7 ? hwd : w * 0.5, x = cx0 + ux * a2 + vx * b2 * half, z = cz0 + uz * a2 + vz * b2 * half;
          if (bigAt(x, z) || builtAt(x, z) & 4) { ok = false; break; }
          if (slideDist(S, x, z) > -2) continue;
          if (builtAt(x, z) & 1) hits.road = 1;
          if (builtAt(x, z) & 2) hits.rail = 1;
        }
        if (!ok) continue;
        const mid = { x: cx0 + ux * L * 0.5, z: cz0 + uz * L * 0.5 }, toe = { x: cx0 + ux * L, z: cz0 + uz * L };
        if (!clearOf(mid, 90 + L * 0.5, avoid) || !clearOf(toe, 60, avoid) || !awayFromStart(mid, 300) || (town && Math.hypot(town.x - mid.x, town.z - mid.z) < 300 + L * 0.5)) continue;
        if (!clearOf(mid, 70 + L * 0.5, sinks) || !clearOf(mid, 160, mids)) continue;
        const dm = damOver(cross, 2.5 + rS() * 3);
        if (!dm) continue;
        out.push({ ...S, D: 2.4 + rS() * 1.6, reach: 1, hits, dam: dm }); mids.push(mid); got++;
      }
    }
    return out;
  }
}

// The flag stop and where you wake first; then settle(fit), once the railroad is laid between them, for the rest:
// fit(kind, place) says whether a place will do.
function pickSites(H, F, acc, lakeId, tpi, seed, chan, bigRiver) {
  const N = GRID, rnd = mulberry32(seed + 404);
  const slopeAt = (x, y) => {
    const k = y * N + x;
    return Math.hypot(H[k + 1] - H[k - 1], H[k + N] - H[k - N]) / (2 * CELL);
  };
  const pos = (x, y) => ({ x: -HALF + (x + 0.5) * CELL, z: -HALF + (y + 0.5) * CELL, h: H[y * N + x] });
  const nearWater = (x, y, r, minAcc) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const q = (y + dy) * N + (x + dx);
      if (q >= 0 && q < N * N && acc[q] >= minAcc && lakeId[q] < 0) return true;
    }
    return false;
  };
  const sites = [];
  const far = (p, d) => sites.every((s) => Math.hypot(s.x - p.x, s.z - p.z) > d);
  // buildings stand clear of lakes and of creek channels (a house is not built in a creek)
  const CLEAR = { town: 3, ghosttown: 3, homestead: 3, shack: 2, camp: 2, still: 2, start: 2, quarry: 3, lookout: 1, overlook: 1 };
  const clearGround = (x, y, r) => {
    for (let dy = -r - 1; dy <= r + 1; dy++) for (let dx = -r - 1; dx <= r + 1; dx++) {
      const q = (y + dy) * N + x + dx;
      if (lakeId[q] >= 0) return false;
      if (Math.abs(dx) <= r && Math.abs(dy) <= r && chan[q]) return false;
    }
    return true;
  };
  let fit = () => true;
  const scan = (score, n, minD, kind, extra = {}) => {
    const cands = [];
    for (let i = 0; i < 14000; i++) {
      const x = 12 + Math.floor(rnd() * (N - 24)), y = 12 + Math.floor(rnd() * (N - 24));
      const k = y * N + x;
      if (lakeId[k] >= 0 || acc[k] >= 70 || !clearGround(x, y, CLEAR[kind] ?? 1)) continue;
      const s = score(x, y, k);
      if (s > 0) cands.push([s, x, y]);
    }
    cands.sort((a, b) => b[0] - a[0]);
    let got = 0;
    for (const [, x, y] of cands) {
      const p = pos(x, y);
      if (!far(p, minD) || !fit(kind, p)) continue;
      sites.push({ kind, ...p, ...extra, id: kind + got });
      if (++got >= n) break;
    }
  };
  // the way out: a railroad flag stop on the big river, toward one end of the map or the other (the seed
  // says which: down the valley or up it), and you wake in the far corner on one side or the other. Nobody
  // tells you which: the river is the only clue there is.
  // (the big river's own channel, cell by cell, from its polyline: the flow grid does not know the water it
  // brings in across the edge, and a big creek can look as big as it there)
  const trunkCell = new Uint8Array(N * N);
  for (const p of bigRiver || []) { const ci = Math.round((p.x + HALF) / CELL - 0.5), cj = Math.round((p.z + HALF) / CELL - 0.5), r = Math.max(1, Math.round((p.w || 20) / 2 / CELL)); for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const i = ci + di, j = cj + dj; if (i >= 0 && j >= 0 && i < N && j < N) trunkCell[j * N + i] = 1; } }
  const onTrunk = (x, y, r) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const q = (y + dy) * N + x + dx; if (q >= 0 && q < N * N && trunkCell[q]) return true; } return false; };
  let upEnd = rnd() < 0.5, westSide = rnd() < 0.5;
  { // (a river that leaves by a side has only one end in these mountains: the town goes toward the end it reaches)
    let nUp = 0, nDown = 0; for (let k = 0; k < N * N; k++) if (trunkCell[k]) { const y = (k / N) | 0; if (y < N * 0.3) nUp++; else if (y > N * 0.7) nDown++; }
    if (upEnd && nUp < 20 && nDown >= 20) upEnd = false; else if (!upEnd && nDown < 20 && nUp >= 20) upEnd = true;
  }
  // (the big river: the few hundred cells carrying the most water, however big it is in this world; a cell or
  // two where the inflow comes in across the edge would make any fraction of the greatest too much)
  // (the town keeps to the river, toward its end; you wake at the other end, off to one side or the other)
  const along = (y) => (upEnd ? N - y : y) / N;
  const towardTown = (x, y) => along(y); // (the town: how far toward its end of the river)
  const fromTown = (x, y) => ((1 - along(y)) + (westSide ? N - x : x) / N) / 2;
  // (or, in about half of all worlds, not on the river at all: the line only dips into this country, in over
  // one edge by whatever hollow lets it and out again a mile or two on, and the flag stop is at the bottom of the dip, on
  // some creek flat half a kilometre or so in from the edge. Then the river is no help, and you listen for the whistle)
  if (mulberry32(seed + 5150)() < 0.55) {
    const lean = mulberry32(seed + 5151)();
    scan((x, y) => {
      const ne = towardTown(x, y), e = Math.min(x, y, N - 1 - x, N - 1 - y); if (ne < 0.58 || e < 45 || e > 120 || slopeAt(x, y) > 0.12 || onTrunk(x, y, 30) || !nearWater(x, y, 6, 80)) return 0;
      let up = 0, m = 0; for (let a = 0; a < 16; a++) { const c = Math.cos(a / 8 * Math.PI), q = Math.sin(a / 8 * Math.PI); for (const d of [12, 24, 36]) { up += Math.abs(H[Math.round(y + q * d) * N + Math.round(x + c * d)] - H[y * N + x]); m++; } } // (open ground round it: a line has to get in and out)
      return 1 + ne * 0.6 - slopeAt(x, y) * 2 - up / m / 60 + 0.25 * Math.abs(x / N - lean);
    }, 1, 0, 'town', { dip: true });
  }
  if (!sites.some((s) => s.kind === 'town')) scan((x, y, k) => {
    const ne = towardTown(x, y);
    if (ne < 0.7 || slopeAt(x, y) > 0.14 || !onTrunk(x, y, 7)) return 0; // on the big river
    return ne - slopeAt(x, y);
  }, 1, 0, 'town');
  if (!sites.some((s) => s.kind === 'town')) scan((x, y, k) => {
    const ne = towardTown(x, y);
    if (ne < 0.58 || slopeAt(x, y) > 0.2 || !onTrunk(x, y, 9)) return 0;
    return ne - slopeAt(x, y);
  }, 1, 0, 'town');
  if (!sites.some((s) => s.kind === 'town')) scan((x, y) => {
    const ne = towardTown(x, y);
    if (ne < 0.7 || slopeAt(x, y) > 0.25) return 0;
    return ne * 2 - slopeAt(x, y) + (onTrunk(x, y, 9) ? 2 : nearWater(x, y, 6, 600) ? 0.3 : 0); // (still on the big river if it can be)
  }, 1, 0, 'town');
  // where you begin: the far corner from it, by a small creek, and over the big river from it: every walk out
  // has the river to cross at the end of it (a ford at low water, the swinging bridge if you find it, the boat,
  // the railroad's own bridge)
  const T0 = sites.find((q) => q.kind === 'town');
  const tI = T0 ? Math.round((T0.x + HALF) / CELL) : 0, tJ = T0 ? Math.round((T0.z + HALF) / CELL) : 0;
  if (T0) { let rI = -1, bd = 1e9; for (let i = 0; i < N; i++) if (trunkCell[tJ * N + i] && Math.abs(i - tI) < bd) { bd = Math.abs(i - tI); rI = i; } if (rI >= 0) westSide = tI > rI; } // (the town's bank decides yours: the other one)
  const overRiver = (x, y) => {
    if (!T0) return true;
    const n = Math.max(Math.abs(tI - x), Math.abs(tJ - y)) | 0;
    // (an odd number of times into the river's channel along the way: a meander crossed twice leaves you on its side)
    let runs = 0, inR = false;
    for (let s = 0; s <= n; s++) { const q = Math.round(y + (tJ - y) * s / n) * N + Math.round(x + (tI - x) * s / n), r = !!trunkCell[q]; if (r && !inR) runs++; inR = r; }
    return runs % 2 === 1;
  };
  scan((x, y, k) => {
    const sw = fromTown(x, y);
    if (sw < 0.8 || slopeAt(x, y) > 0.2 || !nearWater(x, y, 5, 80) || !overRiver(x, y)) return 0;
    return sw;
  }, 1, 0, 'start');
  if (!sites.some((s) => s.kind === 'start')) scan((x, y, k) => { // (the river does not lie between in the far corner: the farthest that it does)
    const sw = fromTown(x, y);
    if (sw < 0.62 || slopeAt(x, y) > 0.2 || !nearWater(x, y, 5, 80) || !overRiver(x, y)) return 0;
    return sw;
  }, 1, 0, 'start');
  if (!sites.some((s) => s.kind === 'start')) scan((x, y) => {
    const sw = fromTown(x, y);
    return sw > 0.65 && slopeAt(x, y) < 0.35 ? sw * 2 - slopeAt(x, y) : 0;
  }, 1, 0, 'start');
  const settle = (will) => {
    fit = will;
    // abandoned coal camps strung along the bigger valleys (first: a whole street
    // needs more level ground than anything else here, and there is least of it)
    scan((x, y, k) => {
      let flat = 0;
      for (let d = -3; d <= 3; d += 3) for (let e = -3; e <= 3; e += 3) flat += slopeAt(Math.min(N - 2, Math.max(1, x + d)), Math.min(N - 2, Math.max(1, y + e)));
      if (flat / 9 > 0.1 || !nearWater(x, y, 8, 600)) return 0;
      return 0.12 - flat / 9 + rnd() * 0.05;
    }, 4, 900, 'ghosttown');
    if (sites.filter((s) => s.kind === 'ghosttown').length < 2) scan((x, y) => {
      let flat = 0;
      for (let d = -3; d <= 3; d += 3) for (let e = -3; e <= 3; e += 3) flat += slopeAt(Math.min(N - 2, Math.max(1, x + d)), Math.min(N - 2, Math.max(1, y + e)));
      return flat / 9 < 0.17 && nearWater(x, y, 8, 150) ? 0.2 - flat / 9 + rnd() * 0.05 : 0;
    }, 2 - sites.filter((s) => s.kind === 'ghosttown').length, 900, 'ghosttown');
    // homesteads on flat ground near creeks
    scan((x, y, k) => {
      const s = slopeAt(x, y);
      if (s > 0.14 || !nearWater(x, y, 5, 120)) return 0;
      return (0.2 - s) + rnd() * 0.15;
    }, 14, 380, 'homestead');
    // fire lookouts on high knobs
    let hiH = 0; for (let k = 0; k < N * N; k++) hiH = Math.max(hiH, H[k]);
    scan((x, y, k) => (tpi[k] > 3 && H[k] > hiH * 0.55 ? H[k] / hiH + tpi[k] / 40 : 0), 4, 900, 'lookout');
    if (!sites.some((s) => s.kind === 'lookout')) scan((x, y, k) => (tpi[k] > 1 ? H[k] / hiH : 0), 2, 900, 'lookout');
    // a moonshiner's still deep in a hollow
    scan((x, y, k) => (tpi[k] < -4 && slopeAt(x, y) < 0.25 && nearWater(x, y, 3, 80) ? -tpi[k] / 20 + rnd() * 0.2 : 0), 3, 700, 'still');
    // hunting camps / lean-tos scattered along the way
    scan((x, y, k) => (slopeAt(x, y) < 0.2 ? rnd() : 0), 11, 420, 'camp');
    // old stone quarries cut into hillsides above the valleys, long since flooded
    scan((x, y, k) => {
      const s = slopeAt(x, y);
      if (s < 0.18 || s > 0.75 || tpi[k] > 6 || !nearWater(x, y, 16, 120)) return 0;
      return 0.5 - Math.abs(s - 0.4) + rnd() * 0.2;
    }, 3, 380, 'quarry');
    // tumbledown shacks: trappers, squatters, sang diggers — anywhere a person could stand
    scan((x, y, k) => (slopeAt(x, y) < 0.22 ? 0.3 + rnd() + (nearWater(x, y, 6, 70) ? 0.4 : 0) : 0), 17, 300, 'shack');
    // rock overlooks: open ledges on the high ground where you can see the country: standing ground at the rim of
    // a drop (the ground three cells out falls ten metres and more), so the crowns below are under your eye
    const dropAt = (x, y) => { let m = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) { const xx = x + dx * 3, yy = y + dy * 3; if (xx > 0 && yy > 0 && xx < N && yy < N) m = Math.max(m, H[y * N + x] - H[yy * N + xx]); } return m; };
    scan((x, y, k) => {
      const s = slopeAt(x, y);
      if (!(tpi[k] > 3 && s < 0.45 && H[k] > hiH * 0.4)) return 0;
      const drop = dropAt(x, y);
      return drop > 10 ? tpi[k] / 20 + H[k] / hiH + Math.min(1, drop / 30) + rnd() * 0.3 : 0;
    }, 11, 450, 'overlook');
  };
  return { sites, settle };
}
