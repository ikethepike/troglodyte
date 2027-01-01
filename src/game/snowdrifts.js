// Snow against buildings and on them. The drawn ground is too coarse to bank snow along a wall (and keeps clear of houses
// altogether: chunkWorker.js snowHolds), so each building near you has a piece of snow of its own, its lines running along the
// walls: what has settled, and what the wind has done with it. In the lee it lies deep against the wall and tails off; on the
// windward side it is scoured out at the foot, with a ridge standing off it; a porch takes a little. A great blizzard lays as
// much as two metres in the lee, over the door. It never comes into a room. On the roof it lies as thick as the pitch lets it,
// wherever there is roof. One sum gives what is drawn and what you wade in, and whether a door will open.
import * as THREE from 'three';
import { G, MATS } from '../render/materials.js';
import { groundAt, waterAt } from '../world/worldgen.js';
import { STANDING } from '../world/structure/structure.js';
import { obbAabb, obbContainsXZ } from '../world/structure/obb.js';
import { clamp, smoothstep } from '../util/noise.js';
import { RISE, wave } from './snowground.js';

const NEAR = 105, FAR = 135, OUT = 5.8, SHUT = 0.6;
const TINT = [0.8, 0.89, 1.0];

// where the lines of a grid run: on every break, and between them no more than `step` apart
function lines(breaks, step) {
  const B = [...breaks].sort((a, b) => a - b).filter((v, i, A) => !i || v - A[i - 1] > 0.04), out = [B[0]];
  for (let i = 1; i < B.length; i++) { const n = Math.max(1, Math.ceil((B[i] - B[i - 1]) / step)); for (let k = 1; k <= n; k++) out.push(B[i - 1] + (B[i] - B[i - 1]) * k / n); }
  return Float32Array.from(out);
}
const find = (L, v) => { let a = 0, b = L.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (L[m] <= v) a = m; else b = m; } return a; };

// a sheet of snow over a grid in a building's own frame: y0 what it lies on, t how thick, on the cells that are on; its cut
// edges closed down to what it lies on
class Sheet {
  constructor(scene, F, xs, zs, y0, on, paint = null) {
    Object.assign(this, { scene, F, xs, zs, y0, on, nx: xs.length, nz: zs.length }); const { nx, nz } = this;
    this.t = new Float32Array(nx * nz); this.id = new Int32Array(nx * nz).fill(-1); const used = [], I = [], E = [], cell = (i, j) => i >= 0 && j >= 0 && i < nx - 1 && j < nz - 1 && on[j * nx + i];
    const at = (k) => (this.id[k] < 0 ? (this.id[k] = used.push(k) - 1) : this.id[k]);
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      if (!cell(i, j)) continue; const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; I.push(at(a), at(c), at(b), at(b), at(c), at(d));
      if (!cell(i, j - 1)) E.push([a, b, 0, -1]); if (!cell(i, j + 1)) E.push([d, c, 0, 1]); if (!cell(i - 1, j)) E.push([c, a, -1, 0]); if (!cell(i + 1, j)) E.push([b, d, 1, 0]);
    }
    this.used = used; this.E = E; const n = used.length, N = n + E.length * 4;
    for (let e = 0; e < E.length; e++) { const o = n + e * 4; I.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    const g = new THREE.BufferGeometry(), pos = this.pos = new Float32Array(N * 3), nrm = this.nrm = new Float32Array(N * 3), col = new Float32Array(N * 3), trl = new Float32Array(N);
    for (let k = 0; k < N; k++) col.set(TINT, k * 3);
    if (paint) used.forEach((k, o) => { const c = paint(k); if (c) { col.set([c[0], c[1], c[2]], o * 3); trl[o] = c[3]; } });
    const put = (o, k) => { const [x, z] = this.world(xs[k % nx], zs[(k / nx) | 0]); pos[o * 3] = x - F.x; pos[o * 3 + 2] = z - F.z; };
    used.forEach((k, o) => put(o, k));
    E.forEach(([a, b, ex, ez], e) => { const o = n + e * 4; put(o, a); put(o + 1, b); put(o + 2, a); put(o + 3, b); const wx = ex * F.ca - ez * F.sa, wz = ex * F.sa + ez * F.ca; for (let q = 0; q < 4; q++) { nrm[(o + q) * 3] = wx; nrm[(o + q) * 3 + 1] = 0.25; nrm[(o + q) * 3 + 2] = wz; } });
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aTrail', new THREE.BufferAttribute(trl, 1)); g.setIndex(I);
    this.mesh = new THREE.Mesh(g, MATS.drift); this.mesh.position.set(F.x, 0, F.z); this.mesh.receiveShadow = true; this.mesh.visible = false; scene.add(this.mesh);
  }
  world(u, v) { const F = this.F; return [F.x + u * F.ca - v * F.sa, F.z + u * F.sa + v * F.ca]; }
  // t worked out: into the mesh
  lay() {
    const { nx, nz, xs, zs, y0, t, id, pos, nrm, used, E, F } = this, n = used.length; let any = 0, lo = 1e9, hi = -1e9;
    const Y = (k) => y0[k] + t[k];
    for (let o = 0; o < n; o++) {
      const k = used[o], i = k % nx, j = (k / nx) | 0, y = Y(k); pos[o * 3 + 1] = y; any = Math.max(any, t[k]); lo = Math.min(lo, y); hi = Math.max(hi, y);
      const l = i > 0 && id[k - 1] >= 0 ? k - 1 : k, r = i < nx - 1 && id[k + 1] >= 0 ? k + 1 : k, u = j > 0 && id[k - nx] >= 0 ? k - nx : k, d = j < nz - 1 && id[k + nx] >= 0 ? k + nx : k;
      const gx = r > l ? (Y(r) - Y(l)) / (xs[r % nx] - xs[l % nx]) : 0, gz = d > u ? (Y(d) - Y(u)) / (zs[(d / nx) | 0] - zs[(u / nx) | 0]) : 0, m = 1 / Math.hypot(gx, 1, gz);
      nrm[o * 3] = (-gx * F.ca + gz * F.sa) * m; nrm[o * 3 + 1] = m; nrm[o * 3 + 2] = (-gx * F.sa - gz * F.ca) * m;
    }
    for (let e = 0; e < E.length; e++) { const o = (n + e * 4) * 3, [a, b] = E[e]; pos[o + 1] = Y(a); pos[o + 4] = Y(b); pos[o + 7] = y0[a] - 0.06; pos[o + 10] = y0[b] - 0.06; }
    const g = this.mesh.geometry; g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true;
    const R = Math.hypot(xs[nx - 1] - xs[0], zs[nz - 1] - zs[0]) / 2, [cx, cz] = this.world((xs[0] + xs[nx - 1]) / 2, (zs[0] + zs[nz - 1]) / 2); (g.boundingSphere ||= new THREE.Sphere()).set(new THREE.Vector3(cx - F.x, (lo + hi) / 2, cz - F.z), R + (hi - lo) / 2 + 0.5);
    this.mesh.visible = any > 0.015;
  }
  // how thick at a place, or -1 off it
  at(x, z) {
    const F = this.F, dx = x - F.x, dz = z - F.z, u = dx * F.ca + dz * F.sa, v = -dx * F.sa + dz * F.ca, { xs, zs, nx, nz, t } = this;
    if (u < xs[0] || v < zs[0] || u > xs[nx - 1] || v > zs[nz - 1]) return -1;
    const i = find(xs, u), j = find(zs, v), k = j * nx + i; if (!this.on[k]) return -1;
    const a = (u - xs[i]) / (xs[i + 1] - xs[i]), b = (v - zs[j]) / (zs[j + 1] - zs[j]); return (t[k] * (1 - a) + t[k + 1] * a) * (1 - b) + (t[k + nx] * (1 - a) + t[k + nx + 1] * a) * b;
  }
  drop() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); }
}

export class SnowDrifts {
  constructor(game) { this.game = game; this.live = new Map(); this.digs = []; this.t = 0; this.digV = 0; this.job = null; this.budget = 1.2; this.till = 0; } // (budget: ms a frame, for a building come near)

  // ------------------------------------------------------------ one building, a little at a time (it yields when the frame's share is spent)
  *make(S) {
    const g = this.game, c = S.center, R = S.radius; if (!S.mesh) return null;
    const rooms = g.indoors.filter((f) => f.floorY == null && !f.open && Math.hypot(f.x - c.x, f.z - c.z) < R + f.br * 0.5 + 0.5); if (!rooms.length) return null;
    const own = rooms.filter((f) => Math.hypot(f.x - c.x, f.z - c.z) < R); if (!own.length) return null;
    const f0 = own.reduce((a, b) => (b.hx * b.hz > a.hx * a.hz ? b : a)), F = { x: f0.x, z: f0.z, ca: f0.ca, sa: f0.sa };
    // (it starts in the thickness of the wall, just outside where the doors hang; the wall's outer face is about as far again)
    let hang = 0.15; for (const Q of g.doors || []) if (!Q.gone && (Q.S === S || !Q.S)) for (const f of own) { const q = Q.collider, dx = q.x - f.x, dz = q.z - f.z, a = Math.abs(dx * f.ca + dz * f.sa) - f.hx, b = Math.abs(-dx * f.sa + dz * f.ca) - f.hz, d = Math.max(a, b); if (d > 0 && d < 0.5 && Math.min(a, b) < 0) hang = Math.max(hang, d); }
    const WALL = hang + 0.07, FACE = hang;
    // (every room about, in this frame; one that stands askew is kept out of cell by cell, not by a line)
    const box = (f, e = 0) => { const dx = f.x - F.x, dz = f.z - F.z, x = dx * F.ca + dz * F.sa, z = -dx * F.sa + dz * F.ca, co = f.ca * F.ca + f.sa * F.sa, si = f.sa * F.ca - f.ca * F.sa, sq = Math.abs(co * si) < 0.02; return { x, z, co, si, hx: f.hx + e, hz: f.hz + e, sq, ex: sq ? (Math.abs(co) > 0.5 ? f.hx : f.hz) + e : Math.hypot(f.hx, f.hz) + e, ez: sq ? (Math.abs(co) > 0.5 ? f.hz : f.hx) + e : Math.hypot(f.hx, f.hz) + e, y: f.y }; };
    const near = g.indoors.filter((f) => f.floorY == null && !f.open && Math.hypot(f.x - c.x, f.z - c.z) < R + f.br + OUT * 1.5 + 4), B = near.map((f) => box(f, WALL)), O = own.map((f) => box(f, WALL));
    const D = g.floors.filter((f) => f.y != null && Math.hypot(f.x - c.x, f.z - c.z) < R + f.br && f.y - groundAt(f.x, f.z) < 1.8).map((f) => box(f));
    const bx = [], bz = []; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const q of O) { x0 = Math.min(x0, q.x - q.ex); x1 = Math.max(x1, q.x + q.ex); z0 = Math.min(z0, q.z - q.ez); z1 = Math.max(z1, q.z + q.ez); }
    x0 -= OUT; x1 += OUT; z0 -= OUT; z1 += OUT; bx.push(x0, x1); bz.push(z0, z1);
    for (const q of [...B, ...D]) if (q.sq) { for (const v of [q.x - q.ex, q.x + q.ex]) if (v > x0 && v < x1) bx.push(v); for (const v of [q.z - q.ez, q.z + q.ez]) if (v > z0 && v < z1) bz.push(v); }
    const step = Math.max(0.4, Math.sqrt((x1 - x0) * (z1 - z0) / 5200)), xs = lines(bx, step), zs = lines(bz, step), nx = xs.length, nz = zs.length, N = nx * nz;
    // how far out from a room's wall, and which way is out
    const sdf = (u, v, e = 0) => { let bd = 1e9, ox = 0, oz = 0, two = 0; for (const q of B) { const dx = u - q.x, dz = v - q.z, lx = dx * q.co + dz * q.si, lz = -dx * q.si + dz * q.co, ax = Math.abs(lx) - q.hx, az = Math.abs(lz) - q.hz, d = ax > 0 && az > 0 ? Math.hypot(ax, az) : Math.max(ax, az); if (d < 0.35) two++; if (d < bd) { bd = d; let px = ax > 0 && ax >= az * 0.999 || ax > az ? Math.sign(lx) * Math.max(ax, 0.01) : 0, pz = az > 0 && (ax > 0 || az > ax) || az > ax ? Math.sign(lz) * Math.max(az, 0.01) : 0; const l = Math.hypot(px, pz) || 1; px /= l; pz /= l; ox = px * q.co - pz * q.si; oz = px * q.si + pz * q.co; } } return [two > 1 ? Math.min(bd, -0.01) : bd, ox, oz]; };
    yield;
    const late = () => performance.now() > this.till, y0 = new Float32Array(N), dist = new Float32Array(N), ox = new Float32Array(N), oz = new Float32Array(N), deck = new Uint8Array(N), wet = new Uint8Array(N), wv = new Float32Array(N), on = new Uint8Array(N), W = (u, v) => [F.x + u * F.ca - v * F.sa, F.z + u * F.sa + v * F.ca];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (!(i & 15) && late()) yield;
      const k = j * nx + i, [x, z] = W(xs[i], zs[j]), [d, a, b] = sdf(xs[i], zs[j]), gy = groundAt(x, z); dist[k] = d; ox[k] = a * F.ca - b * F.sa; oz[k] = a * F.sa + b * F.ca; y0[k] = gy; wv[k] = wave(x, z) * (0.88 + 0.12 * Math.sin(x * 1.7 + z * 0.9) * Math.sin(z * 2.1 - x * 0.6));
      const w = waterAt(x, z); wet[k] = w && w.level > gy - 0.1 ? 1 : 0;
      for (const q of D) { const dx = xs[i] - q.x, dz = zs[j] - q.z, lx = dx * q.co + dz * q.si, lz = -dx * q.si + dz * q.co; if (Math.abs(lx) <= q.hx + 0.01 && Math.abs(lz) <= q.hz + 0.01 && q.y > y0[k]) { y0[k] = q.y; deck[k] = 1; } }
    }
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { if (!(i & 15) && late()) yield; const k = j * nx + i, [d] = sdf((xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2); on[k] = d > 0 && d < OUT && Math.min(dist[k], dist[k + 1], dist[k + nx], dist[k + nx + 1]) > -0.06 && !wet[k] && !wet[k + 1] && !wet[k + nx] && !wet[k + nx + 1] ? 1 : 0; }
    yield;
    const A = { S, F, rev: S.rev, sig: '', ground: new Sheet(g.scene, F, xs, zs, y0, on, (k) => { const o = smoothstep(3.2, 5.2, dist[k]); if (o <= 0) return null; const [x, z] = W(xs[k % nx], zs[(k / nx) | 0]), c = g.snowground.ground(x, z, [0, 0, 0, 0]); return c && [0, 1, 2].map((i) => TINT[i] * (1 - o) + c[i] * o).concat(c[3] * o); }), dist, ox, oz, deck, wv, roof: null, doors: [], face: FACE };
    A.open = 1 - (g.canopyAt?.(c.x, c.z) ?? 0) * 0.45; A.k = 0.9 + 0.25 * Math.abs(Math.sin(c.x * 12.9 + c.z * 4.1));
    for (const Q of g.doors || []) {
      if (Q.gone || Q.S && Q.S !== S || !Q.S && Math.hypot(Q.interact.x - c.x, Q.interact.z - c.z) > R) continue;
      const q = Q.collider, n = [-q.sa, q.ca], inn = (s) => !!g.inside(near, q.x + n[0] * s * 0.9, q.z + n[1] * s * 0.9), a = inn(1), b = inn(-1); if (a === b) continue; // (between two rooms)
      const s = a ? -1 : 1; A.doors.push({ D: Q, x: q.x + n[0] * s * 0.55, z: q.z + n[1] * s * 0.55, sill: Q.mesh.position.y });
    }
    yield; A.roof = yield* this.roof(S); return A;
  }
  // the top of the roof, where there is any
  *roof(S) {
    if (!S.prepared) { S.prepare?.(); yield; }
    const M = S.members.filter((m) => m.state === STANDING && m.kind === 'roofing'); if (!M.length) return null;
    const late = () => performance.now() > this.till, L = []; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; // (each strip of it as a plane, in the structure's space)
    for (const m of M) { const o = m.obb, a = o.h[0] <= o.h[1] && o.h[0] <= o.h[2] ? 0 : o.h[1] <= o.h[2] ? 1 : 2, s = Math.sign(o.u[a].y) || 1, ny = o.u[a].y * s; if (ny < 0.42) continue; const b = obbAabb(o); x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); z0 = Math.min(z0, b.z0); z1 = Math.max(z1, b.z1); L.push({ o, nx: o.u[a].x * s, ny, nz: o.u[a].z * s, h: o.h[a] * 0.6, b }); }
    if (!L.length || x1 - x0 > 40 || z1 - z0 > 40) return null;
    // (its grid lies along the structure's own axes)
    const o3 = S.toWorld(new THREE.Vector3(0, 0, 0)), ax = S.toWorld(new THREE.Vector3(1, 0, 0)).sub(o3), l = Math.hypot(ax.x, ax.z), R = { x: o3.x, z: o3.z, ca: ax.x / l, sa: ax.z / l };
    const st = Math.max(0.3, Math.sqrt((x1 - x0) * (z1 - z0) / 2600)), xs = lines([x0 + 0.02, x1 - 0.02], st), zs = lines([z0 + 0.02, (z0 + z1) / 2, z1 - 0.02], st), nx = xs.length, nz = zs.length, y0 = new Float32Array(nx * nz), up = new Float32Array(nx * nz), on = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (!(i & 3) && late()) yield;
      const k = j * nx + i, x = xs[i], z = zs[j]; let y = -1e9, n = 0;
      for (const q of L) { if (x < q.b.x0 - 0.04 || x > q.b.x1 + 0.04 || z < q.b.z0 - 0.04 || z > q.b.z1 + 0.04 || !obbContainsXZ(q.o, x, z, 0.04)) continue; const v = q.o.c.y + (q.h - (x - q.o.c.x) * q.nx - (z - q.o.c.z) * q.nz) / q.ny; if (v > y) { y = v; n = q.ny; } }
      y0[k] = y > -1e8 ? y + o3.y + 0.02 : -1e9; up[k] = n;
    }
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const k = j * nx + i, q = [k, k + 1, k + nx, k + nx + 1].map((a) => y0[a]), lo = Math.min(...q), hi = Math.max(...q); on[k] = lo > -1e8 && hi - lo < 1.1 ? 1 : 0; }
    for (let k = 0; k < y0.length; k++) if (y0[k] < -1e8) y0[k] = 0;
    yield;
    const sh = new Sheet(this.game.scene, R, xs, zs, y0, on), edge = new Uint8Array(nx * nz); for (const [a, b] of sh.E) edge[a] = edge[b] = 1;
    return { sh, up, edge };
  }

  // how deep it lies round it now
  lay(A) {
    const g = this.game, e = g.env, G_ = A.ground, { t, used, xs, zs, nx, y0 } = G_, dr = e.drift, F = A.F, here = e.snowDepth(F.x, F.z), d0 = Math.min(here, 1.6) * RISE, D = Math.min(dr.amt, here * 1.5) * A.open * A.k, wx = dr.x, wz = dr.z;
    const digs = this.digs.filter((q) => Math.hypot(q.x - F.x, q.z - F.z) < 30);
    for (const k of used) {
      const r = A.dist[k]; if (r <= 0.001 && r < -0.02) { t[k] = 0; continue; }
      const d = Math.max(0, r - A.face), [x, z] = G_.world(xs[k % nx], zs[(k / nx) | 0]), lee = A.ox[k] * wx + A.oz[k] * wz, s = d0 * A.wv[k];
      const L = smoothstep(-0.1, 0.75, lee), W = smoothstep(0.2, 0.9, -lee), side = Math.max(0, 1 - Math.abs(lee)), gale = Math.min(1, D / 0.5);
      let h = s * (1 + 0.25 * Math.exp(-d / 0.5)) * (1 - W * gale * 0.7 * Math.exp(-((d / 0.9) ** 2)));
      h += D * A.wv[k] * (L * Math.exp(-((d / 2.5) ** 1.5)) + side * (1 - L) * 0.45 * Math.exp(-d / 1.3) + W * 0.4 * Math.exp(-(((d - 1.9) / 0.8) ** 2)));
      if (A.deck[k]) h = s * 0.2 + Math.max(0, h - s) * 0.75; // (a porch, or a step: under the eaves, and swept by the wind)
      for (const q of digs) h *= 1 - this.left(q) * (1 - smoothstep(0.7, 1.35, Math.hypot(x - q.x, z - q.z)));
      h *= g.snowground.melted(x, z);
      const land = g.snowground.lying(x, z); // (the ground's own snow, which it runs out into and under)
      h = Math.max(h, A.deck[k] ? 0 : Math.min(land, s) + 0.012); const o = smoothstep(4.6, OUT - 0.1, r); h = h * (1 - o) + (land - 0.07) * o;
      t[k] = Math.min(h, 2.3);
    }
    G_.lay();
    if (A.roof) {
      const { sh, up, edge } = A.roof, th = Math.min(here, 1.6) * 0.23, M = this.shed ?? 1;
      for (const k of sh.used) { const n = up[k]; sh.t[k] = Math.max(0.004, th * M * smoothstep(0.4, 0.86, n) * (edge[k] ? 0.55 : 1) * (0.85 + 0.15 * Math.sin((k % sh.nx) * 1.3) * Math.sin(((k / sh.nx) | 0) * 0.9))); if (th < 0.01) sh.t[k] = 0; }
      sh.lay();
    }
    // the doors on it
    for (const q of A.doors) {
      const v = G_.at(q.x, q.z), D_ = q.D, i = find(xs, 0), y = v < 0 ? 0 : v; let base = groundAt(q.x, q.z); const dx = q.x - F.x, dz = q.z - F.z, u = dx * F.ca + dz * F.sa, w = -dx * F.sa + dz * F.ca, k = find(zs, w) * nx + find(xs, u); if (A.deck[k]) base = Math.max(base, y0[k]);
      const over = base + y - q.sill; D_.snow = over; const was = !!D_.buried; D_.buried = over > (was ? SHUT - 0.15 : SHUT);
      if (D_.buried !== was && D_.open) { if (D_.buried) g.colliders.insert(D_.collider); else g.colliders.remove(D_.collider); } // (standing open, it is snow that fills it)
      if (D_.buried && !was && g.env.indoor && Math.hypot(q.x - g.player.pos.x, q.z - g.player.pos.z) < 9) g.toast('The snow has come up over the door. You will have to dig your way out.', true);
    }
  }

  update(dt) {
    const g = this.game, e = g.env, P = g.player.pos;
    if (this.job) {
      this.till = performance.now() + this.budget; let r; do r = this.job.it.next(); while (!r.done && performance.now() < this.till); if (!r.done) return;
      const { S } = this.job, A = r.value; this.job = null; this.live.set(S, A); return; // (laid when its turn comes, below)
    }
    if ((this.t -= dt) > 0) return; this.t = 0.12;
    if (this.digs.some((q) => this.left(q) <= 0) || this.digs.length && e.snow.mean < 0.01) { this.digs = this.digs.filter((q) => this.left(q) > 0 && e.snow.mean >= 0.01); this.digV++; }
    const lies = G.uSnow.value > 0;
    for (const [S, A] of this.live) { const c = A ? A.F : S.center; if (!lies || Math.hypot(c.x - P.x, c.z - P.z) > FAR + S.radius || A && A.rev !== S.rev) this.forget(S, A); }
    if (!lies) return;
    // one thing at a time: a building come near, or the one nearest you whose snow has changed
    let best = null, bd = 1e9, job = null;
    g.structures.near(P.x, P.z, NEAR, (S) => {
      const c = S.center, d = Math.hypot(c.x - P.x, c.z - P.z), A = this.live.get(S); if (A === null) return;
      if (!A) { if (S.kind === 'building' && d < bd) { bd = d; best = S; job = 'make'; } return; }
      const sig = this.sign(A); if (sig !== A.sig && d + 6 < bd) { bd = d + 6; best = A; job = 'lay'; A.next = sig; }
    });
    if (job === 'make') this.job = { S: best, it: this.make(best) }; else if (job === 'lay') { best.sig = best.next; this.lay(best); }
  }
  // how much of a hole dug is still one: what has blown since fills it (env.drift.fell: so it does while you sleep)
  left(q) { return Math.max(0, q.a - Math.max(0, (this.game.env.drift.fell || 0) - q.f) * 0.003); }
  sign(A) { const e = this.game.env, d = e.drift; let m = 0; for (const q of G.uMelt.value) if (q.w > 0.5 && Math.hypot(q.x - A.F.x, q.y - A.F.z) < 20) m += q.x * 3 + q.y; return `${Math.round(e.snowDepth(A.F.x, A.F.z) * 50)},${Math.round(d.amt * 40)},${Math.round(Math.atan2(d.z, d.x) * 8)},${this.digV},${this.digs.length ? Math.round((d.fell || 0) / 12) : 0},${m.toFixed(1)}`; }
  forget(S, A) { this.live.delete(S); if (!A) return; A.ground.drop(); A.roof?.sh.drop(); for (const q of A.doors) if (q.D.buried) { q.D.buried = false; if (q.D.open && !q.D.gone) this.game.colliders.remove(q.D.collider); } }
  // m thick at a place, or -1 where no building's snow lies
  at(x, z) { let t = -1; for (const A of this.live.values()) { if (!A) continue; const v = A.ground.at(x, z); if (v > t) t = v; } return t; }

  // ------------------------------------------------------------ digging a door clear, from either side of it
  dig(D) {
    const g = this.game, P = g.player, st = P.stats; let q = null; for (const A of this.live.values()) if (A) q ||= A.doors.find((k) => k.D === D); if (!q) return;
    let H = this.digs.find((k) => Math.hypot(k.x - q.x, k.z - q.z) < 0.3); if (!H) this.digs.push(H = { x: q.x, z: q.z, a: 0, f: 0 });
    const was = this.left(H); H.f = g.env.drift.fell || 0; H.a = Math.min(1, was + (st.energy > 8 ? 0.3 : 0.2)); this.digV++; for (const A of this.live.values()) if (A && A.doors.includes(q)) { A.sig = this.sign(A); this.lay(A); }
    st.energy = Math.max(0, st.energy - 3); st.stamina = Math.max(0, st.stamina - 25); g.env.time += 6 / 1440; g.exert(4); g.audio?.rustle?.();
    if (!D.buried) { g.toast(g.env.indoor ? 'The last of it falls away, and there is daylight, or what there is of it. The door will open.' : 'You get down to the sill. The door will open.'); g.learn?.('drifts'); if (!was) return; g.tell(g.env.indoor ? 'you dug your way out of a house the snow had shut you in.' : 'you dug a door out of the snow.', 'snow'); }
    else g.toast(H.a < 0.5 ? 'You scoop it back with your arms. More comes down.' : 'You are through the worst of it.');
  }
  toJSON() { return this.digs.map((q) => [+q.x.toFixed(2), +q.z.toFixed(2), +this.left(q).toFixed(2)]); }
  fromJSON(d) { this.digs = (d || []).map(([x, z, a]) => ({ x, z, a, f: this.game.env.drift.fell || 0 })); this.digV++; }
}
