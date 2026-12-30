// The wind as the country bends it. The weather has one wind for the whole range (environment.js); what blows on you is that,
// squeezed over the ridges and turned along the hollows, with what the hills make for themselves on a still day: air
// warmed on a slope goes up it, and up the valley after noon; cooled at night it drains down the slopes and out along the
// creeks. A big fire draws the air in to itself from all sides.
//
// The first is a flow that loses nothing on its way (a layer of air with a lid, thin over the ridges and deep in the valleys: the
// least change to the wind that lets as much out of every place as comes into it). It is linear in the wind it began as, so
// it is solved twice, once for a wind from the west and once from the north, and any other wind is those two added: a
// new direction costs nothing. Then the lee: ground in under a higher hill upwind has less of it.
//   Pure: heights in, no scene (tools/windtest.mjs runs it in node). Winds are in the shader's units (uWind).
import { GRID } from '../world/worldconst.js';
import { RN } from './rainfield.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), ss = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const WN = GRID / 4;                   // cells a side (32 m)
const TH = 0.5;                           // the hills' own wind at its best, in the same units (a breeze by the weather's reckoning is about 1)
export class TerrainWind {
  constructor(H, grid, cell) {
    const n = WN, S = grid / n, c = this.c = cell * S, N = n * n; this.half = grid * cell / 2; this.t = 0; this.ang = 1e9; this.heat = 0;
    const h = this.h = new Float32Array(N); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0; for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) s += H[(j * S + b) * grid + i * S + a]; h[j * n + i] = s / (S * S); }
    const hs = this.hs = smooth(h, 2), hv = smooth(h, 14); let lo = 1e9, hi = -1e9; for (const v of hs) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    // the layer it blows in: deep in the valleys, down to a third of that over the highest ground
    const D = new Float32Array(N), top = hi + (hi - lo) * 0.5; for (let k = 0; k < N; k++) D[k] = (top - hs[k]) / (top - lo);
    this.B = [this.solve(D, 1, 0), this.solve(D, 0, 1)];
    // the slopes, near and far: up the side of the hollow, and up the valley as a whole
    this.sx = new Float32Array(N); this.sz = new Float32Array(N); this.vx = new Float32Array(N); this.vz = new Float32Array(N); this.gx = new Float32Array(N); this.gz = new Float32Array(N);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, g = (a) => [(a[j * n + Math.min(n - 1, i + 1)] - a[j * n + Math.max(0, i - 1)]) / (2 * c), (a[Math.min(n - 1, j + 1) * n + i] - a[Math.max(0, j - 1) * n + i]) / (2 * c)];
      const [ax, az] = g(hs), [bx, bz] = g(hv), l = Math.hypot(ax, az), st = Math.min(1, l / 0.3) / (l || 1); this.gx[k] = ax; this.gz[k] = az; this.sx[k] = ax * st; this.sz[k] = az * st;
      // (the valley's own lean, the more the deeper in it you are; held off the hillside, so it runs along the floor)
      const deep = ss(4, 45, hv[k] - hs[k]), m = Math.hypot(bx, bz) || 1, f = Math.min(1, m / 0.05) / m * deep; this.vx[k] = bx * f; this.vz[k] = bz * f;
    }
    this.lee = new Float32Array(N).fill(1); this.lift = new Float32Array(RN * RN).fill(1); this.fx = new Float32Array(N); this.fz = new Float32Array(N); this.drawn = false; this.o = { x: 0, z: 0, k: 1 };
  }
  // div(D (U0 + grad p)) = 0, over-relaxed; p is nothing at the edges, where the wind is the range's
  solve(D, ux, uz) {
    const n = WN, N = n * n, c = this.c, p = new Float32Array(N), f = new Float32Array(N), E = (a, b) => 2 * D[a] * D[b] / (D[a] + D[b]);
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const k = j * n + i; f[k] = ((E(k, k + 1) - E(k, k - 1)) * ux + (E(k, k + n) - E(k, k - n)) * uz) * c; }
    const ae = new Float32Array(N), as = new Float32Array(N); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i; if (i < n - 1) ae[k] = E(k, k + 1); if (j < n - 1) as[k] = E(k, k + n); }
    for (let it = 0; it < 260; it++) for (let rb = 0; rb < 2; rb++) for (let j = 1; j < n - 1; j++) for (let i = 1 + ((j + rb) & 1), k = j * n + i; i < n - 1; i += 2, k += 2) { const e = ae[k], w = ae[k - 1], s = as[k], q = as[k - n]; p[k] += 1.9 * ((e * p[k + 1] + w * p[k - 1] + s * p[k + n] + q * p[k - n] + f[k]) / (e + w + s + q) - p[k]); }
    const X = new Float32Array(N).fill(ux), Z = new Float32Array(N).fill(uz); for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const k = j * n + i; X[k] += (p[k + 1] - p[k - 1]) / (2 * c); Z[k] += (p[k + n] - p[k - n]) / (2 * c); }
    // (the lid is only so tight: some of what the ridge squeezes goes on over)
    this.p = p; this.D = D; return [X, Z];
  }
  // (wx, wz): the range's wind, as a unit; S: how hard; day 0..1 the sun on the ground, night 0..1 its want; still 0..1: how clear and calm
  update(dt, wx, wz, S, day, night, still, burning = null) {
    this.wx = wx; this.wz = wz; this.S = S; this.day = (day * 0.9 - night * 0.75) * still;
    const a = Math.atan2(wx, wz); if (Math.abs(Math.atan2(Math.sin(a - this.ang), Math.cos(a - this.ang))) > 0.14 || this.ang > 1e8) { this.ang = a; this.turn(wx, wz); }
    if ((this.t -= dt) <= 0) { this.t = 0.5; this.fires(burning); }
  }
  // the lee of the hills upwind, and where the air is pushed up (rainfield.js: more falls there)
  turn(wx, wz) {
    const n = WN, h = this.hs, c = this.c, L = this.lee;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i; let m = 0, o = 0; for (let s = 1; s <= 14; s++) { const x = Math.round(i - wx * s), z = Math.round(j - wz * s); if (x < 0 || z < 0 || x >= n || z >= n) break; const t = (h[z * n + x] - h[k]) / (s * c); if (t > m) m = t; }
      for (let s = 1; s <= 6; s++) { const x = Math.round(i + wx * s), z = Math.round(j + wz * s); if (x < 0 || z < 0 || x >= n || z >= n) break; const t = (h[z * n + x] - h[k]) / (s * c); if (t > o) o = t; }
      L[k] = 1.12 - 0.62 * ss(0.03, 0.3, m) - 0.14 * ss(0.1, 0.4, o);
    }
    const w = new Float32Array(n * n); for (let k = 0; k < n * n; k++) w[k] = this.gx[k] * wx + this.gz[k] * wz; const u = smooth(w, 4), Q = RN, q = n / Q; let s = 0;
    for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) { const x = Math.min(n - 1, i * q + (q >> 1)), z = Math.min(n - 1, j * q + (q >> 1)); s += this.lift[j * Q + i] = clamp(1 + 3.2 * u[z * n + x], 0.45, 1.75); }
    s /= Q * Q; for (let k = 0; k < Q * Q; k++) this.lift[k] /= s;
  }
  // the air a fire draws in: from each burning place, toward it, the less the further
  fires(B) {
    if (!B || !B.size) { if (this.drawn) { this.fx.fill(0); this.fz.fill(0); this.drawn = false; } return; }
    const n = WN, c = this.c, H = this.half, Q = new Map(); this.fx.fill(0); this.fz.fill(0); this.drawn = true;
    for (const b of B.values()) { const i = Math.floor((b.x + H) / c), j = Math.floor((b.z + H) / c), k = j * n + i; if (i < 0 || j < 0 || i >= n || j >= n) continue; const q = Q.get(k) || [0, 0, 0]; q[0] += b.x * b.f; q[1] += b.z * b.f; q[2] += b.f; Q.set(k, q); }
    const R = 9; for (const [k, [sx, sz, f]] of Q) {
      const i = k % n, j = (k / n) | 0, x = sx / f, z = sz / f, P = 0.11 * f; // (a whole square of it alight: sixteen of the fire's own cells)
      for (let b = Math.max(0, j - R); b <= Math.min(n - 1, j + R); b++) for (let a = Math.max(0, i - R); a <= Math.min(n - 1, i + R); a++) { const dx = x - ((a + 0.5) * c - H), dz = z - ((b + 0.5) * c - H), r2 = dx * dx + dz * dz, g = P * c / (r2 + c * c * 1.5) * (1 - ss(0.6, 1, Math.sqrt(r2) / (R * c))); this.fx[b * n + a] += dx * g; this.fz[b * n + a] += dz * g; }
    }
    for (let k = 0; k < n * n; k++) { const l = Math.hypot(this.fx[k], this.fz[k]); if (l > 1.6) { this.fx[k] *= 1.6 / l; this.fz[k] *= 1.6 / l; } }
  }
  // the wind at a place: { x, z, k: against the range's own, how strong }
  at(x, z, o = this.o) {
    const n = WN, u = clamp((x + this.half) / this.c - 0.5, 0, n - 1.001), v = clamp((z + this.half) / this.c - 0.5, 0, n - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * n + i, w0 = (1 - a) * (1 - b), w1 = a * (1 - b), w2 = (1 - a) * b, w3 = a * b, f = (A) => A[k] * w0 + A[k + 1] * w1 + A[k + n] * w2 + A[k + n + 1] * w3;
    const [[ax, az], [bx, bz]] = this.B, { wx, wz, S } = this, L = f(this.lee), d = this.day * TH, dn = d < 0 ? 1.25 : 1;
    o.x = (f(ax) * wx + f(bx) * wz) * L * S + (f(this.sx) * 0.55 + f(this.vx) * dn) * d + f(this.fx); o.z = (f(az) * wx + f(bz) * wz) * L * S + (f(this.sz) * 0.55 + f(this.vz) * dn) * d + f(this.fz);
    o.fx = f(this.fx); o.fz = f(this.fz); // (how much of that is a fire's draught)
    o.k = Math.hypot(o.x, o.z) / Math.max(0.05, S); return o;
  }
}
// a few passes of a box, about r cells of blur
function smooth(a, r) {
  const n = WN, q = Math.max(1, Math.round(r / 1.7)); let s = Float32Array.from(a), t = new Float32Array(n * n);
  for (let pass = 0; pass < 6; pass++) { const st = pass & 1 ? n : 1, ot = pass & 1 ? 1 : n; for (let j = 0; j < n; j++) { let sum = 0; const g = (i) => s[j * ot + clamp(i, 0, n - 1) * st]; for (let i = -q; i <= q; i++) sum += g(i); for (let i = 0; i < n; i++) { t[j * ot + i * st] = sum / (2 * q + 1); sum += g(i + q + 1) - g(i - q); } } [s, t] = [t, s]; }
  return s;
}
