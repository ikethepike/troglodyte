// The sun map's march (light.js SunField), on its own so a worker can run it with nothing else loaded.
// Rows [r0, r1) of the N×N height grid H: for each cell, a ray toward the light L; what is kept is how far the
// ray clears the highest ground under it, as an angle: a cell just past the edge of a ridge's shadow is in its
// penumbra, so the shadow's edge is soft and doesn't crawl in steps as the sun moves. Into R (0..255, one byte a
// cell); with ek > 0 each cell's daily sun (ins, 0..1) moves that far toward what it has now, kept also in A.
export function sweepRows(H, N, CELL, hi, L, r0, r1, R, ins, A, ek) {
  const hl = Math.hypot(L.x, L.z);
  if (L.y <= 0.004) { R.fill(0, r0 * N, r1 * N); return; }
  const ux = hl > 1e-4 ? L.x / hl : 0, uz = hl > 1e-4 ? L.z / hl : 0, rise = hl > 1e-4 ? L.y / hl * CELL : 1e6; // (per cell of travel)
  const far = hl > 0.02;
  for (let j = r0; j < r1; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, h0 = H[k] + 1.2;
    let m = 1, t = 1.3;
    if (far) for (let s = 0; s < 64; s++) {
      const x = i + ux * t, z = j + uz * t, y = h0 + rise * t;
      if (y > hi || x < 0 || z < 0 || x > N - 1 || z > N - 1) break;
      const xi = x | 0, zi = z | 0, fx = x - xi, fz = z - zi, o = zi * N + xi, x1 = xi < N - 1 ? 1 : 0, z1 = zi < N - 1 ? N : 0;
      const g = (H[o] * (1 - fx) + H[o + x1] * fx) * (1 - fz) + (H[o + z1] * (1 - fx) + H[o + z1 + x1] * fx) * fz;
      const c = (y - g) / (t * CELL); // clearance over the ground, as a slope
      if (c < m) { m = c; if (m < -0.03) break; }
      t += 1 + t * 0.09;
    }
    const v = m >= 0.045 ? 255 : m <= -0.03 ? 0 : Math.round((m + 0.03) / 0.075 * 255);
    R[k] = v;
    if (ek > 0) { const a = ins[k] += (v / 255 - ins[k]) * ek; A[k] = Math.round(a * 255); }
  }
}
