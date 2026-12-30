// How the range came to have its shape: a landscape evolution model.
//
// The land is pushed up slowly, out of step from place to place, while water cuts it down. Every cell drains to
// a neighbour, the water gathers down the tree that makes, and a stream wears its bed in proportion to its
// slope and to the water it carries (the stream power law, dh/dt = U - K·A^m·S; Whipple & Tucker 1999), solved
// implicitly from the outlets up so a step can be long (Braun & Willett 2013). Between the streams the soil
// creeps, which rounds the crests, and no slope stands steeper than its rock can hold.
//
// What comes out is what noise can't give: a drainage that branches like one, hollows that lead somewhere,
// spurs that come down between two streams to where they meet, divides that wander because the two sides of
// them wore back at different rates, and valleys whose floors fall evenly to the river. Where the beds are
// hard (geology.js) the streams steepen across them and the ridges stand along them.

// Priority-flood (Barnes, Lehman & Mulla 2014) from the outlets: the order the cells are reached in (every
// cell after the one it drains to), and each cell's receiver. A pit drains to the cell the flood came in by.
const DX = [-1, 0, 1, -1, 1, -1, 0, 1], DY = [-1, -1, -1, 0, 0, 1, 1, 1], DJ = DX.map((d, e) => DY[e] * 3 + d), DIAG = DX.map((d, e) => (d && DY[e] ? 0.7071 : 1)); // (the eight neighbours)
export class Drainage {
  constructor(n) {
    const c = n * n;
    this.n = n; this.F = new Float32Array(c); this.recv = new Int32Array(c); this.len = new Float32Array(c); this.order = new Int32Array(c); this.area = new Float32Array(c);
    this.done = new Uint8Array(c); this.hk = new Int32Array(c + 1); this.hv = new Float32Array(c + 1); this.pit = new Int32Array(c);
  }
  // h: heights; outlet: 1 where water leaves; jig: per-step random numbers, which spread the choice among the
  // eight directions so no slope drains along the compass
  route(h, outlet, jig, jo) {
    const { n, F, recv, len, order, done, hk, hv, pit } = this, c = n * n;
    const off = Int32Array.from(DX, (d, e) => DY[e] * n + d);
    done.fill(0); recv.fill(-1);
    let hn = 0, on = 0, ph = 0, pt = 0;
    const push = (k, v) => { let i = hn++; while (i > 0) { const p = (i - 1) >> 1; if (hv[p] <= v) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = v; };
    const pop = () => {
      const r = hk[0], k = hk[--hn], v = hv[hn];
      let i = 0;
      for (;;) { let l = 2 * i + 1; if (l >= hn) break; if (l + 1 < hn && hv[l + 1] < hv[l]) l++; if (hv[l] >= v) break; hk[i] = hk[l]; hv[i] = hv[l]; i = l; }
      hk[i] = k; hv[i] = v;
      return r;
    };
    for (let k = 0; k < c; k++) if (outlet[k]) { done[k] = 1; F[k] = h[k]; push(k, h[k]); }
    while (hn || ph < pt) {
      const k = ph < pt ? pit[ph++] : pop();
      order[on++] = k;
      const x = k % n, y = (k / n) | 0, fk = F[k], inner = x > 0 && y > 0 && x < n - 1 && y < n - 1;
      let best = recv[k], bs = 0;
      const free = !outlet[k], j0 = jo + k * 7;
      for (let e = 0; e < 8; e++) {
        if (!inner) { const nx = x + DX[e], ny = y + DY[e]; if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue; }
        const q = k + off[e];
        if (!done[q]) {
          done[q] = 1; recv[q] = k; const hq = h[q];
          if (hq <= fk) { F[q] = fk; pit[pt++] = q; } else { F[q] = hq; push(q, hq); }
        } else if (free && F[q] < fk) {
          const s = (fk - F[q]) * DIAG[e] * (0.75 + 0.5 * jig[(j0 + DJ[e]) & 65535]);
          if (s > bs) { bs = s; best = q; }
        }
      }
      if (ph === pt) ph = pt = 0;
      if (free) { recv[k] = best; const dx = (best % n) - x, dy = ((best / n) | 0) - y; len[k] = dx && dy ? 1.41421 : 1; } else recv[k] = -1;
    }
    return on;
  }
  gather(on, cell, inflow = null) {
    const { area, order, recv } = this, a0 = cell * cell;
    area.fill(a0); if (inflow) for (const [k, a] of inflow) area[k] += a;
    for (let i = on - 1; i >= 0; i--) { const k = order[i], r = recv[k]; if (r >= 0) area[r] += area[k]; }
  }
}

// Run it: h in metres (changed in place) on an n×n grid of `cell` metres.
//   up      metres of uplift a step, cell by cell        erod   how easily the rock wears here: fn(i, j, h, k)
//   hold    the steepest a hillside stands: fn(i, j, h, k)    creep  soil creep, m² a step
//   outlet  cells whose height is fixed                   K      stream power; the erosion of a step is K·erod·A^M
export const M_EXP = 0.45;
export function evolve(h, n, cell, { steps, up, erod, hold, creep, outlet, K, rnd, onStep }) {
  const D = new Drainage(n), jig = new Float32Array(65536), c = n * n, t = new Float32Array(c);
  for (let i = 0; i < 65536; i++) jig[i] = rnd();
  const er = new Float32Array(c), hd = new Float32Array(c);
  // (what a cell drains is a whole number of cells, and mostly few: the power of each looked up, not worked out)
  const a0 = cell * cell, PW = new Float64Array(a0 === Math.round(a0) ? 4096 : 0).map((_, q) => Math.pow(q * a0, M_EXP));
  for (let s = 0; s < steps; s++) {
    // (the beds outcropping change slowly as the ground comes down through them)
    if (s % 6 === 0) for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) { er[k] = K * erod(i, j, h[k], k); hd[k] = hold(i, j, h[k], k) * cell; }
    const on = D.route(h, outlet, jig, (rnd() * 65536) | 0);
    D.gather(on, cell);
    const { order, recv, len, area } = D;
    for (let i = 0; i < on; i++) {
      const k = order[i]; if (outlet[k]) continue;
      const r = recv[k], hr = h[r], q = area[k] / a0, f = er[k] * (q < PW.length ? PW[q] : Math.pow(area[k], M_EXP)) / (len[k] * cell);
      const v = (h[k] + up[k] + f * hr) / (1 + f), top = hr + hd[k] * len[k];
      h[k] = v > top ? top : v;
    }
    // creep
    const a = creep / (cell * cell), sub = Math.max(1, Math.ceil(a / 0.2)), as = a / sub;
    for (let q = 0; q < sub; q++) {
      t.set(h);
      for (let j = 0; j < n; j++) {
        const jm = j ? -n : 0, jp = j < n - 1 ? n : 0;
        for (let i = 0; i < n; i++) { const k = j * n + i; if (outlet[k]) continue; h[k] = t[k] + as * (t[k + (i ? -1 : 0)] + t[k + (i < n - 1 ? 1 : 0)] + t[k + jm] + t[k + jp] - 4 * t[k]); }
      }
    }
    onStep?.(s);
  }
  return D;
}

// a uniform cubic B-spline through grid values would smooth them, a Catmull-Rom keeps them: the value at a cell
// is the value kept, and the slope runs on unbroken from cell to cell (straight interpolation creases the ground
// along every line of the grid)
export function cubicAt(A, n, gx, gy) {
  gx = gx < 0 ? 0 : gx > n - 1.001 ? n - 1.001 : gx; gy = gy < 0 ? 0 : gy > n - 1.001 ? n - 1.001 : gy;
  const i = gx | 0, j = gy | 0, fx = gx - i, fy = gy - j;
  const i0 = i ? i - 1 : 0, i2 = i + 1, i3 = i + 2 < n ? i + 2 : n - 1;
  const fx2 = fx * fx, fx3 = fx2 * fx, a0 = -0.5 * fx3 + fx2 - 0.5 * fx, a1 = 1.5 * fx3 - 2.5 * fx2 + 1, a2 = -1.5 * fx3 + 2 * fx2 + 0.5 * fx, a3 = 0.5 * fx3 - 0.5 * fx2;
  const fy2 = fy * fy, fy3 = fy2 * fy, b0 = -0.5 * fy3 + fy2 - 0.5 * fy, b1 = 1.5 * fy3 - 2.5 * fy2 + 1, b2 = -1.5 * fy3 + 2 * fy2 + 0.5 * fy, b3 = 0.5 * fy3 - 0.5 * fy2;
  const r0 = (j ? j - 1 : 0) * n, r1 = j * n, r2 = (j + 1) * n, r3 = (j + 2 < n ? j + 2 : n - 1) * n;
  return b0 * (a0 * A[r0 + i0] + a1 * A[r0 + i] + a2 * A[r0 + i2] + a3 * A[r0 + i3])
    + b1 * (a0 * A[r1 + i0] + a1 * A[r1 + i] + a2 * A[r1 + i2] + a3 * A[r1 + i3])
    + b2 * (a0 * A[r2 + i0] + a1 * A[r2 + i] + a2 * A[r2 + i2] + a3 * A[r2 + i3])
    + b3 * (a0 * A[r3 + i0] + a1 * A[r3 + i] + a2 * A[r3 + i2] + a3 * A[r3 + i3]);
}
// to a grid twice as fine (cell centres kept where they lie)
export function finer(A, n) {
  const m = n * 2, B = new Float32Array(m * m);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) B[j * m + i] = cubicAt(A, n, (i - 0.5) / 2, (j - 0.5) / 2);
  return B;
}
