// How the limbs give, worked out without a browser: every tree's corners put through the same turns the shader makes
// (materials.js FLEX: keep the two alike), at a breeze and in a gale, over half a minute.
//   tip     how far the furthest corner goes from where it grew (m)      stretch  the most any edge of the wood changes its length
//   gap     the most two corners that grew within a centimetre of each other on the wood come apart (m)
//   pair    how far the full and the light model's great limbs are apart in their swing (radians): they must move as one
//   node tools/flextest.mjs
import * as THREE from 'three';
import { buildFlora } from '../src/world/flora.js';
const F = buildFlora(), S = 40, V = (x, y, z) => new THREE.Vector3(x, y, z);
const hinge = (p, o, w, f) => { const v = p.clone().sub(o), r = v.clone().cross(f).multiplyScalar(w / Math.max(v.length(), 1e-4)), a = r.length(); if (a < 1e-5) return p.clone(); r.divideScalar(a); return v.clone().multiplyScalar(Math.cos(a)).addScaledVector(r.cross(v), Math.sin(a)).add(o); };
const { sin } = Math;
function bend(g, i, wsp, t, gust = 1) {
  const A = g.attributes.aLimb1, B = g.attributes.aLimb2, p = V().fromBufferAttribute(g.attributes.position, i), wl = wsp * 1.35 / (1 + 0.35 * wsp), l = 0.25 + 0.4 * gust;
  const C = g.attributes.aSwing, p1 = C.getX(i) * 6.2831, p2 = C.getY(i) * 6.2831;
  const F1 = V(wl * (0.3 + gust * 0.8 + l * (sin(t * 1.9 + p1) * 0.65 + sin(t * 2.9 + p1 * 1.7) * 0.35)), wl * l * (sin(t * 1.6 + p1 * 1.3) * 0.65 + sin(t * 2.5 + p1 * 2.1) * 0.35), 0);
  const F2 = V(wl * (0.25 + gust * 0.7 + l * 1.3 * (sin(t * 3.7 + p2) * 0.6 + sin(t * 5.3 + p2 * 1.7) * 0.4)), wl * l * 1.3 * (sin(t * 3.1 + p2 * 1.3) * 0.6 + sin(t * 4.6 + p2 * 2.1) * 0.4), 0);
  const at = (Q) => V(Q.getX(i) * S, Q.getY(i) * S, Q.getZ(i) * S);
  return hinge(hinge(p, at(B), B.getW(i), F2), at(A), A.getW(i), F1);
}
let bad = 0; const f = (x) => x.toFixed(3);
for (const [name, set] of [['near', F.near], ['light', F.lod1], ['bare', F.bare0]]) for (const t of Object.keys(F.dims)) {
  const g = set[t]; if (!g) continue;
  const P = g.attributes.position, uv = g.attributes.uv, n = P.count, I = g.index.array, wood = (i) => uv.getX(i) > 0.74 && uv.getY(i) < 0.25, out = [];
  // (pairs that nearly touch on the wood, by a grid of 2 cm; not two great limbs that only happen to cross)
  const J = g.attributes.aLimb1, trunk = (i) => !J.getX(i) && !J.getY(i) && !J.getZ(i), joined = (i, j) => trunk(i) || trunk(j) || (J.getX(i) === J.getX(j) && J.getY(i) === J.getY(j) && J.getZ(i) === J.getZ(j));
  const cell = new Map(), pairs = []; for (let i = 0; i < n; i++) if (wood(i)) { const k = [P.getX(i), P.getY(i), P.getZ(i)].map((x) => Math.round(x * 50)).join(); for (const j of cell.get(k) || []) if (Math.hypot(P.getX(i) - P.getX(j), P.getY(i) - P.getY(j), P.getZ(i) - P.getZ(j)) < 0.01 && joined(i, j)) pairs.push([i, j]); cell.has(k) ? cell.get(k).push(i) : cell.set(k, [i]); }
  for (const w of [0.34, 3.2]) {
    let tip = 0, str = 0, gap = 0;
    for (let s = 0; s < 6; s++) {
      const q = Array.from({ length: n }, (_, i) => bend(g, i, w, s * 5.3)), p = (i) => V().fromBufferAttribute(P, i);
      for (let i = 0; i < n; i++) tip = Math.max(tip, q[i].distanceTo(p(i)));
      for (let k = 0; k < I.length; k += 3) for (const [a, b] of [[I[k], I[k + 1]], [I[k + 1], I[k + 2]], [I[k + 2], I[k]]]) { if (!wood(a)) continue; const L = p(a).distanceTo(p(b)); if (L > 0.3) str = Math.max(str, Math.abs(q[a].distanceTo(q[b]) / L - 1)); }
      for (const [a, b] of pairs) gap = Math.max(gap, Math.abs(q[a].distanceTo(q[b]) - p(a).distanceTo(p(b))));
    }
    out.push([tip, str, gap]);
  }
  const ok = out[1][0] < 2 && out[1][1] < 0.15 && out[1][2] < 0.05; if (!ok) bad++;
  console.log(`${name.padEnd(6)}${t.padEnd(13)} breeze tip ${f(out[0][0])}   gale tip ${f(out[1][0])} stretch ${f(out[1][1])} gap ${f(out[1][2])}${ok ? '' : '   <-- too much'}`);
}
// the two models of a tree must swing together where one gives way to the other
let worst = [0, ''];
for (const t of Object.keys(F.dims)) {
  const ph = (g) => { const A = g.attributes.aLimb1, C = g.attributes.aSwing, s = new Set(); for (let i = 0; i < A.count; i++) if (A.getW(i) > 1e-4) s.add(C.getX(i) * 6.2831); return [...s]; }, a = ph(F.near[t]);
  for (const x of ph(F.lod1[t])) { const d = Math.min(...a.map((y) => Math.abs(x - y))); if (d > worst[0]) worst = [d, t]; }
}
console.log(`near and light out of step by at most ${f(worst[0])} rad (${worst[1]})`); if (worst[0] > 0.01) bad++;
console.log(bad ? `${bad} FAILED` : 'ok'); process.exit(bad ? 1 : 0);
