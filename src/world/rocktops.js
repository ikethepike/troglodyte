// A rock is the shape it is drawn (and so is a stump, a fallen trunk): each one rasterised from above, as its
// instance places it, into a little heightfield (CAP_CELL) of its top and its underside. The player stands on it and
// is stopped by it by that alone (main.js surfaceInfo, player.js; util/spatial.js rockTopAt, rockBlocked), so you
// stand on it where you see it, hop up onto a boulder, step over a low stone rather than wade through it, and are
// stopped where its flank rises, at whatever height the ground meets it. What is too steep to stand on (over ~48° by
// the rock's own surface) and stands more than a step over what is round it is left out of its top: a flank you
// can't perch on (a knob on its back you step up onto). Built in the chunk worker (the models' vertices are sent it: chunks.js), so a chunk arriving costs the main
// thread nothing but filing them.
import { CAP_CELL } from '../util/spatial.js';

// the models that have tops (rocks first: their sides are the circles chunks.js also makes, for whatever else walks)
export const TOPPED = ['rock', 'mrock', 'slabrock', 'roundrock', 'outcrop', 'stump', 'oldstump', 'bvstump', 'log', 'tornlog', 'windthrow'];
export const WOODEN = new Set(['stump', 'oldstump', 'bvstump', 'log', 'tornlog', 'windthrow']);

// What of a model is solid, as rockTop wants it: all of it, or only its first so many triangles (userData.solid: a
// windthrow's plate and trunk, not the snapped limbs on it, which are too thin for the cells to hold)
export function solidOf(g) {
  const p = new Float32Array(g.attributes.position.array), n = g.userData.solid;
  if (g.index) return { p, i: new Uint32Array(n ? g.index.array.slice(0, n * 3) : g.index.array) };
  return { p: n ? p.slice(0, n * 9) : p, i: null };
}
// a tapered trunk by its lengths [[from, to, r0, r1], ...], as such a model
export function trunkSolid(T) {
  const p = [], i = [], N = 10;
  for (const [a, b, r0, r1] of T) {
    const l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1, d = [(b.x - a.x) / l, (b.y - a.y) / l, (b.z - a.z) / l], h = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let u = [d[1] * h[2] - d[2] * h[1], d[2] * h[0] - d[0] * h[2], d[0] * h[1] - d[1] * h[0]]; const ul = Math.hypot(...u); u = u.map((v) => v / ul);
    const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], o = p.length / 3;
    for (let k = 0; k < N; k++) for (const [q, r] of [[a, r0], [b, r1]]) { const c = Math.cos(k / N * 6.2832) * r, s = Math.sin(k / N * 6.2832) * r; p.push(q.x + u[0] * c + w[0] * s, q.y + u[1] * c + w[1] * s, q.z + u[2] * c + w[2] * s); }
    for (let k = 0; k < N; k++) { const e = o + k * 2, f = o + (k + 1) % N * 2; i.push(e, f, e + 1, f, f + 1, e + 1); }
  }
  return { p, i };
}
// file a top with the game (list: whoever is to take it away again keeps it there)
export function fileTop(game, cp, list) {
  if (!cp) return;
  cp.x = cp.x0 + (cp.nx - 1) * CAP_CELL / 2; cp.z = cp.z0 + (cp.nz - 1) * CAP_CELL / 2; cp.br = Math.hypot(cp.nx, cp.nz) * CAP_CELL / 2;
  game.rockTops.insert(cp); list.push(cp);
}

let W = new Float32Array(0);
// The top of instance o (offset into the matrices m) of a model { p: positions, i: index or null }, over ground G(x, z);
// null where it is buried or too big. { x0, z0, nx, nz, s: standable top, t: top, b: underside, top, wood }
// (loose: it lies on top of whatever is there, a building's floor too, not in the ground: main.js surfaceInfo)
export function rockTop(geo, m, o, G, wood, loose = false) {
  const P = geo.p, I = geo.i, nv = P.length / 3, nt = I ? I.length / 3 : nv / 3, CS = CAP_CELL;
  if (W.length < nv * 3) W = new Float32Array(nv * 3);
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, top = -1e9;
  for (let v = 0; v < nv; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const wx = m[o] * x + m[o + 4] * y + m[o + 8] * z + m[o + 12], wy = m[o + 1] * x + m[o + 5] * y + m[o + 9] * z + m[o + 13], wz = m[o + 2] * x + m[o + 6] * y + m[o + 10] * z + m[o + 14];
    W[v * 3] = wx; W[v * 3 + 1] = wy; W[v * 3 + 2] = wz;
    if (wx < x0) x0 = wx; if (wx > x1) x1 = wx; if (wz < z0) z0 = wz; if (wz > z1) z1 = wz; if (wy > top) top = wy;
  }
  if (top < G(m[o + 12], m[o + 14]) + 0.06) return null; // (buried: the ground is the ground)
  x0 -= CS; z0 -= CS; x1 += CS; z1 += CS;
  const nx = Math.ceil((x1 - x0) / CS) + 1, nz = Math.ceil((z1 - z0) / CS) + 1;
  if (nx * nz > 40000) return null;
  const H = new Float32Array(nx * nz).fill(-1e9), L = new Float32Array(nx * nz).fill(1e9);
  for (let k = 0; k < nt; k++) {
    const a = I ? I[k * 3] : k * 3, b = I ? I[k * 3 + 1] : k * 3 + 1, e = I ? I[k * 3 + 2] : k * 3 + 2;
    const ax = W[a * 3], ay = W[a * 3 + 1], az = W[a * 3 + 2], bx = W[b * 3], by = W[b * 3 + 1], bz = W[b * 3 + 2], ex = W[e * 3], ey = W[e * 3 + 1], ez = W[e * 3 + 2];
    const den = (bz - ez) * (ax - ex) + (ex - bx) * (az - ez); if (Math.abs(den) < 1e-9) continue;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, ex) - x0) / CS)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, ex) - x0) / CS));
    const j0 = Math.max(0, Math.ceil((Math.min(az, bz, ez) - z0) / CS)), j1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, ez) - z0) / CS));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = x0 + i * CS, pz = z0 + j * CS;
      const l1 = ((bz - ez) * (px - ex) + (ex - bx) * (pz - ez)) / den, l2 = ((ez - az) * (px - ex) + (ax - ex) * (pz - ez)) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-5 || l2 < -1e-5 || l3 < -1e-5) continue;
      const y = l1 * ay + l2 * by + l3 * ey, q = j * nx + i;
      if (y > H[q]) H[q] = y; if (y < L[q]) L[q] = y;
    }
  }
  // where the rock is under the ground, it isn't there
  const Gr = new Float32Array(nx * nz);
  let any = false;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const q = j * nx + i;
    Gr[q] = G(x0 + i * CS, z0 + j * CS); if (H[q] < -1e8) continue;
    if (H[q] > Gr[q] + 0.04) any = true; else { H[q] = -1e9; L[q] = 1e9; }
  }
  if (!any) return null;
  // standable: no steeper than ~48° by the rock's own surface (one-sided at its rim), or no more than a step over
  // what is round it within 40 cm (rock or ground): a knob on a boulder's back is a step, its flank is not
  const S = new Float32Array(nx * nz).fill(-1e9), lim = 1.1 * CS;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const q = j * nx + i, h = H[q]; if (h < -1e8) continue;
    let base = Gr[q];
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
      const i2 = i + a, j2 = j + b; if (i2 < 0 || j2 < 0 || i2 >= nx || j2 >= nz) continue;
      const q2 = j2 * nx + i2, v = H[q2] > -1e8 ? H[q2] : Gr[q2];
      if (v < base) base = v;
    }
    if (h - base > 0.5) {
      const r = i < nx - 1 ? H[q + 1] : -1e9, l = i > 0 ? H[q - 1] : -1e9, u = j < nz - 1 ? H[q + nx] : -1e9, dn = j > 0 ? H[q - nx] : -1e9;
      const sx = r > -1e8 ? (l > -1e8 ? Math.abs(r - l) / 2 : Math.abs(r - h)) : l > -1e8 ? Math.abs(h - l) : 0;
      const sz = u > -1e8 ? (dn > -1e8 ? Math.abs(u - dn) / 2 : Math.abs(u - h)) : dn > -1e8 ? Math.abs(h - dn) : 0;
      if (sx * sx + sz * sz > lim * lim) continue;
    }
    S[q] = h;
  }
  return { x0, z0, nx, nz, s: S, t: H, b: L, top, wood, loose };
}
