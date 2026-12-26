// What a flood does to a creek's bed (jams.js, as it goes down). The stone it can move goes with its depth and its fall (Meyer-Peter
// and Müller's rule: the drag on the bed over what it takes to start a cobble, to the three halves). Where the next stretch can carry more
// than this one brings it, the bed is dug; where it can carry less, it is laid down; and round a bend the inside
// gets the bar and the outside the pool. Sizes held to what one flood does: a third of a metre or so.
//   Pure: the world and riverRaw are handed in, and what is dug and laid there already (have, by the lattice). Yields as it goes; gives [cx, cz, 48 × 48 heights] for worldgen's scour.
const N = 48, C = 80 / 48, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// L: [[point, crest over its ordinary stage in m] ...] down the stream
export function profile(r, L) {
  const i0 = Math.max(1, L[0][0] - 8), i1 = Math.min(r.length - 2, L[L.length - 1][0] + 8), n = i1 - i0 + 1; if (n < 12) return null; const qs = new Float32Array(n), dz = new Float32Array(n); let k = 0;
  for (let a = 0; a < n; a++) {
    const i = i0 + a, p = r[i]; while (k < L.length - 2 && L[k + 1][0] < i) k++; const [m0, c0] = L[k], [m1, c1] = L[Math.min(L.length - 1, k + 1)], t = m1 > m0 ? clamp((i - m0) / (m1 - m0), 0, 1) : 0, c = c0 + (c1 - c0) * t;
    const u = r[Math.max(0, i - 6)], d = r[Math.min(r.length - 1, i + 6)], S = clamp((u.lvl - d.lvl) / Math.max(4, d.along - u.along), 0.001, 0.12), tau = 9800 * ((p.depth || 0.3) + c) * S; qs[a] = Math.max(0, tau - 45) ** 1.5 * 1e-6 * p.w;
  }
  for (let q = 0; q < 2; q++) { const o = qs.slice(); for (let a = 1; a < n - 1; a++) qs[a] = (o[a - 1] + 2 * o[a] + o[a + 1]) / 4; }
  for (let a = 2; a < n - 2; a++) { const i = i0 + a, ds = Math.max(2, r[i + 2].along - r[i - 2].along); dz[a] = clamp(-(qs[a + 2] - qs[a - 2]) / ds / r[i].w * 260, -0.3, 0.3); }
  return { i0, i1, dz, qs };
}
export function* bedload(W, ri, L, { riverRaw, keep = () => false, have = () => 0 }) {
  const r = W.rivers[ri], F = profile(r, L), T = new Map(), seen = new Set(); if (!F) return [];
  for (let i = F.i0; i <= F.i1; i++) {
    const p = r[i]; if (i % 6 === 0) yield; if (p.fall || p.pool > 1 || p.lake) continue; const R = p.w + 1.5;
    for (let b = Math.ceil((p.z - R) / C); b <= (p.z + R) / C; b++) for (let a = Math.ceil((p.x - R) / C); a <= (p.x + R) / C; a++) {
      const k = (a + 2000) * 8192 + b + 2000; if (seen.has(k)) continue; seen.add(k); const x = a * C, z = b * C, q = riverRaw(x, z); if (q.ri !== ri || q.i < F.i0 || q.i > F.i1 || q.d > 0.4 || keep(x, z)) continue;
      const mid = clamp((0.4 - q.d) / Math.min(1.2, p.w), 0, 1), e = Math.min(1, (q.i - F.i0) / 6, (F.i1 - q.i) / 6), go = Math.min(1, F.qs[q.i - F.i0] * 12), bend = clamp(q.curv * q.side * 2.2, -1, 1) * go * 0.28 * (1 - mid * 0.5);
      const want = (F.dz[q.i - F.i0] * mid + bend) * e; if (Math.abs(want) < 0.03) continue;
      // (what earlier floods left is worked over, not added to; and the middle of a creek is never filled to where it runs dry)
      const h = have(a, b), top = mid > 0.35 ? (r[q.i].depth || 0.3) * 0.5 : 0.6; let to = Math.max(-0.7, want + h * 0.35); if (to > top) to = Math.max(top, Math.min(h, to)); const v = clamp(to - h, -0.35, 0.35); if (Math.abs(v) < 0.01) continue; const cx = Math.floor(a / N), cz = Math.floor(b / N), t = cx * 4096 + cz; if (!T.has(t)) T.set(t, [cx, cz, new Float32Array(N * N)]); T.get(t)[2][(b - cz * N) * N + a - cx * N] = v;
    }
  }
  return [...T.values()];
}
