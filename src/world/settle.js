// Things on the ground set to it (the chunk worker for everything it lays out, aftermath.js for what a flood leaves):
// tilted with the ground under them and let down onto it, so nothing hangs in the air off a slope or over a dip.
// The result is measured by tools/propfit.mjs (gaps under the drawn meshes, as the shader places them).

// How each thing on the ground meets it. Model bounds (local x0 x1 z0 z1, y0 y1: flora.js / geometries.js; the result is
// measured by tools/propfit.mjs), then how it sits:
//   lie     — it lies along the ground: sheared to the plane of the ground under its footprint (`f` of the tilt, up to
//             `k`), then let down to where it touches the lowest of it, never hanging over a dip
//   rock    — a block settled into the slope: leans `f` of the way with it, and is let down until its girth is in the
//             ground all round (a boulder sits in a hillside, it doesn't perch on the downhill edge of it)
//   upright — stands plumb (a stump): let down until its downhill side meets the ground
// No more than `sink` of its height is let down for a dip: a big thing over rough ground beds in rather than vanishing;
// a thin patch (moss, a fallen branch) is `lift`ed a little off the plane it lies in, so the ground's own curve doesn't swallow it.
export const SETTLE = {
  sticks: [-0.5, 0.5, -0.26, 0.32, -0.01, 0.09, 'lie', 1, 1.1, 0.6], stone: [-0.16, 0.16, -0.18, 0.17, -0.11, 0.11, 'lie', 1, 1.1, 0.5],
  crawstone: [-0.24, 0.23, -0.17, 0.17, -0.05, 0.07, 'lie', 1, 1.0, 0.5], hickory: [-0.12, 0.21, -0.26, 0.26, -0.02, 0.06, 'lie', 1, 1.1, 0.6],
  acorn: [-0.32, 0.14, -0.28, 0.33, 0, 0.03, 'lie', 1, 1.1, 0.3, 0.01], pebbles: [-0.44, 0.7, -0.38, 0.58, -0.08, 0.14, 'lie', 1, 1.1, 0.4, 0.01],
  moss: [-0.96, 1.08, -1.05, 0.88, -0.01, 0.08, 'lie', 1, 1.2, 0.3, 0.035], branchfall: [-0.93, 0.87, -1.85, 0.5, 0, 0.22, 'lie', 1, 1.1, 0.25, 0.03],
  scratching: [-1.92, 1.83, -1.01, 1.72, 0, 0.06, 'lie', 1, 1.1, 0.3, 0.02], log: [-2.13, 2.17, -0.34, 0.36, -0.33, 0.94, 'lie', 1, 0.9, 0.35],
  tornlog: [-2.03, 1.93, -1.07, 1.31, -0.16, 0.62, 'lie', 1, 0.9, 0.35], bvlog: [-0.22, 3.61, -0.6, 0.35, 0, 0.75, 'lie', 1, 0.9, 0.4],
  windthrow: [-1.1, 11.01, -2.29, 2.2, -0.84, 3.59, 'lie', 1, 0.85, 0.15],
  wrack: [-1.6, 2.35, -0.6, 0.56, 0, 0.19, 'lie', 1, 1.0, 0.3, 0.02], logjam: [-4.31, 3.55, -2.75, 2.47, -0.18, 1.72, 'lie', 1, 0.6, 0.2],
  rock: [-1, 1.08, -0.98, 1.02, -1.19, 1.11, 'rock', 0.6, 1.0, 0.35], mrock: [-1, 1.08, -0.98, 1.02, -1.19, 1.11, 'rock', 0.6, 1.0, 0.35],
  slabrock: [-1.1, 1.1, -0.95, 0.95, -0.75, 0.65, 'rock', 0.8, 1.0, 0.35], roundrock: [-1, 1, -1, 1, -0.9, 0.9, 'rock', 0.6, 1.0, 0.35],
  outcrop: [-2.71, 1.77, -1.71, 2.38, -0.23, 1.96, 'rock', 1, 1.4, 0.5],
  stump: [-0.55, 0.53, -0.57, 0.58, -0.03, 0.76, 'upright', 0, 0, 0.45], oldstump: [-1.38, 1.61, -1.41, 1.54, -0.33, 1.07, 'upright', 0, 0, 0.45],
  bvstump: [-0.79, 0.7, -0.7, 0.67, 0, 0.54, 'upright', 0, 0, 0.45], shroom: [-0.23, 0.18, -0.24, 0.25, 0, 0.21, 'upright', 0, 0, 0.6],
};
// Set instance n of bucket Bk ({ m: matrices, done: Set }; type t) to the ground G(x, z). Returns how it moved: the lift at its origin and the
// rise per model unit along its x and z (so what stands in the way with it can be moved to match), or null.
export function settle(Bk, t, n, G) {
  const S = SETTLE[t]; if (!S || Bk.done.has(n)) return null;
  Bk.done.add(n);
  const m = Bk.m, o = n * 16; if (m[o + 15] === 0) return null;
  const [lx0, lx1, lz0, lz1, ly0, ly1, mode, f, kmax, sink, lift = 0] = S;
  const tx = m[o + 12], tz = m[o + 14], ty = m[o + 13];
  const gc = G(tx, tz), off = ty - gc;
  const cx = (lx0 + lx1) / 2, cz = (lz0 + lz1) / 2, hx = (lx1 - lx0) / 2, hz = (lz1 - lz0) / 2;
  let X, Z, H, gx = 0, gz = 0, a = gc;
  // a thin patch (it has a lift) over ground too curved for it to lie flat on is a smaller patch: moss grows in
  // smaller pads on broken ground (the curve under it goes as the square of its size)
  for (let pass = 0; pass < 3; pass++) {
    const ex = (lx1 - lx0) * Math.hypot(m[o], m[o + 2]), ez = (lz1 - lz0) * Math.hypot(m[o + 8], m[o + 10]);
    const NX = Math.max(3, Math.min(9, Math.round(ex / 0.4) + 1)), NZ = Math.max(3, Math.min(9, Math.round(ez / 0.4) + 1));
    // the ground under its footprint (a rock's: the ellipse inside its bounds; a stump's: round its foot)
    X = []; Z = []; H = [];
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      let u = (i / (NX - 1)) * 2 - 1, v = (j / (NZ - 1)) * 2 - 1;
      if (mode !== 'lie') { if (u * u + v * v > 1.0001) continue; u *= 0.85; v *= 0.85; }
      const lx = cx + u * hx, lz = cz + v * hz, x = tx + m[o] * lx + m[o + 8] * lz, z = tz + m[o + 2] * lx + m[o + 10] * lz;
      X.push(x - tx); Z.push(z - tz); H.push(G(x, z));
    }
    gx = 0; gz = 0; a = gc;
    if (mode !== 'upright') {
      // least-squares plane through it
      let n0 = 0, sx = 0, sz = 0, sxx = 0, szz = 0, sxz = 0, sh = 0, sxh = 0, szh = 0;
      for (let q = 0; q < H.length; q++) { const x = X[q], z = Z[q], h = H[q]; n0++; sx += x; sz += z; sxx += x * x; szz += z * z; sxz += x * z; sh += h; sxh += x * h; szh += z * h; }
      const det = n0 * (sxx * szz - sxz * sxz) - sx * (sx * szz - sxz * sz) + sz * (sx * sxz - sxx * sz);
      if (Math.abs(det) > 1e-9) {
        a = (sh * (sxx * szz - sxz * sxz) - sx * (sxh * szz - sxz * szh) + sz * (sxh * sxz - sxx * szh)) / det;
        gx = (n0 * (sxh * szz - sxz * szh) - sh * (sx * szz - sxz * sz) + sz * (sx * szh - sxh * sz)) / det;
        gz = (n0 * (sxx * szh - sxh * sxz) - sx * (sx * szh - sxh * sz) + sh * (sx * sxz - sxx * sz)) / det;
      }
      const k = Math.hypot(gx, gz); if (k > kmax) { gx *= kmax / k; gz *= kmax / k; }
      gx *= f; gz *= f;
    }
    if (!lift || pass === 2) break;
    let lo = 0, hi = 0; for (let q = 0; q < H.length; q++) { const r = H[q] - (a + gx * X[q] + gz * Z[q]); lo = Math.min(lo, r); hi = Math.max(hi, r); }
    const tol = lift + 0.03; if (hi - lo <= tol) break;
    const sc = Math.max(0.5, Math.sqrt(tol / (hi - lo)));
    for (const i of [0, 2, 8, 10]) m[o + i] *= sc;
  }
  if (mode !== 'upright') {
    m[o + 1] = gx * m[o] + gz * m[o + 2];
    m[o + 9] = gx * m[o + 8] + gz * m[o + 10];
  }
  // let down to the lowest ground under it (relative to the plane it now lies in), within reason
  let lo = 0;
  for (let q = 0; q < H.length; q++) lo = Math.min(lo, H[q] - (a + gx * X[q] + gz * Z[q]));
  lo = Math.max(lo, -sink * (ly1 - ly0) * m[o + 5]);
  m[o + 13] = a + off + lo + lift;
  return { dy: m[o + 13] - ty, kx: m[o + 1], kz: m[o + 9] };
}
