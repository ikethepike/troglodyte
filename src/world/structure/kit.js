import * as THREE from 'three';
import { jitter } from '../geometries.js';
import { mulberry32 } from '../../util/noise.js';

// ------------------------------------------------------------------ the builder's kit
// How the old buildings in these hills were put together, piece by piece, as members of a structure: stone
// piers, hewn sills, joists and floorboards; log walls notched at the corners with the daub between the
// courses, or stud walls sheathed inside and clapboarded out; windows in their casings with the sash and
// the glass; rafters, decking and the shakes or the tin over it, the gables boarded up to the roof; a
// fieldstone chimney with its firebox open to the room; a porch; and what people kept inside.
//
// Every element is laid out in the building's own frame (x across the front, z front-to-back with the front
// at +z, y up from the ground under its middle). The rules that keep a building shut are the ones a builder
// keeps: everything that meets laps or is let in — siding courses overlap the one below, the daub fills
// the course gaps and runs into the logs above and below, sheathing covers the studs inside, the gable boards
// run up to the underside of the roof deck and the blocking closes the eaves between the rafters — so light
// only gets in where something is missing.

export const C = {
  stone: [[0.52, 0.5, 0.46], [0.56, 0.5, 0.41], [0.47, 0.46, 0.44], [0.6, 0.55, 0.47], [0.44, 0.41, 0.37]],
  mortar: [0.5, 0.48, 0.44], daub: [0.6, 0.55, 0.46], chink: [0.66, 0.63, 0.56],
  log: [0.47, 0.36, 0.26], hewn: [0.5, 0.4, 0.3], sill: [0.38, 0.29, 0.21], frame: [0.55, 0.44, 0.31],
  board: [0.56, 0.44, 0.31], floor: [0.5, 0.39, 0.27], inner: [0.6, 0.49, 0.35], shake: [0.45, 0.38, 0.3],
  tin: [0.56, 0.57, 0.58], tar: [0.17, 0.16, 0.15], glass: [0.13, 0.16, 0.19], dark: [0.04, 0.035, 0.03],
  iron: [0.2, 0.19, 0.18], brick: [0.55, 0.28, 0.2], trim: [0.7, 0.67, 0.6], paper: [0.74, 0.7, 0.6],
  quilt: [[0.62, 0.24, 0.18], [0.3, 0.4, 0.55], [0.7, 0.6, 0.38], [0.36, 0.45, 0.3]],
};
const tint = (c, k) => c.map((v) => Math.min(1, v * k));

// ---------------------------------------------------------------- geometry helpers
const _up = new THREE.Vector3(0, 1, 0);
// a box with its length running from a to b (local points), w across (horizontal) and h deep (as near the
// vertical as it can be), rolled by `roll`
export function beamM(a, b, roll = 0) {
  const d = new THREE.Vector3().subVectors(b, a), L = d.length(); d.normalize();
  const side = Math.abs(d.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3().crossVectors(_up, d).normalize();
  const up = new THREE.Vector3().crossVectors(d, side).normalize();
  if (roll) { const q = new THREE.Quaternion().setFromAxisAngle(d, roll); side.applyQuaternion(q); up.applyQuaternion(q); }
  const m = new THREE.Matrix4().makeBasis(side, up, d); m.setPosition(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5));
  return { m, L };
}
export function beam(b, a, e, w, h, col, vary = 0.1, roll = 0) {
  const { m, L } = beamM(a, e, roll);
  return b.geom(new THREE.BoxGeometry(w, h, L), col, m, vary);
}
// raw triangles with their own colours, for the pieces made of many small ones (shakes, stones)
export class Tris {
  constructor() { this.p = []; this.c = []; }
  tri(a, b, c, col) { if (this.flip) [b, c] = [c, b]; this.p.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); for (let k = 0; k < 3; k++) this.c.push(col[0], col[1], col[2]); }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  // a box from its 8 corners (in the order of obb corners: x-,y-,z- … ), all faces
  box8(v, col, cols = null) {
    const f = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
    f.forEach((q, i) => this.quad(v[q[0]], v[q[1]], v[q[2]], v[q[3]], cols ? cols[i] : col));
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals(); return g;
  }
  get empty() { return !this.p.length; }
}
// the corners of an axis box (x0..x1, y0..y1, z0..z1), in box8 order
export function corners(x0, x1, y0, y1, z0, z1) {
  const v = []; for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) v.push(new THREE.Vector3(x, y, z)); return v;
}
// the parts of [a0,a1] not covered by the cuts ([[c0,c1],…])
export function spans(a0, a1, cuts) {
  let out = [[a0, a1]];
  for (const [c0, c1] of cuts) { const n = []; for (const [s0, s1] of out) { if (c1 <= s0 || c0 >= s1) n.push([s0, s1]); else { if (c0 > s0) n.push([s0, c0]); if (c1 < s1) n.push([c1, s1]); } } out = n; }
  return out.filter(([s0, s1]) => s1 - s0 > 0.04);
}

// ---------------------------------------------------------------- walls in plan
// A wall runs along x (front/back) or z (the ends). wall(axis, fixed, a0, a1, out) gives its frame: points
// on it from (along, up, outward offset).
export function wallFrame(axis, fixed, a0, a1, out) {
  const P = (t, y, o = 0) => axis === 'x' ? new THREE.Vector3(t, y, fixed + o * out) : new THREE.Vector3(fixed + o * out, y, t);
  const boxAt = (b, t0, t1, y0, y1, o0, o1, col, vary = 0.1) => {
    const lo = Math.min(o0, o1) * out, hi = Math.max(o0, o1) * out, oA = fixed + Math.min(lo, hi), oB = fixed + Math.max(lo, hi);
    const w = Math.abs(t1 - t0), h = y1 - y0, d = oB - oA, cx = (t0 + t1) / 2, cy = (y0 + y1) / 2, co = (oA + oB) / 2;
    return axis === 'x' ? b.box(w, h, d, cx, cy, co, col, 0, 0, 0, vary) : b.box(d, h, w, co, cy, cx, col, 0, 0, 0, vary);
  };
  return { axis, fixed, a0, a1, out, P, boxAt, len: a1 - a0, rot: axis === 'x' ? (out > 0 ? 0 : Math.PI) : (out > 0 ? Math.PI / 2 : -Math.PI / 2) };
}

// ---------------------------------------------------------------- foundation, floor
// a pier of fieldstones, stacked dry, from under the ground up to `top`
export function stonePier(b, lx, lz, top, size = 0.46) {
  const [wx, wz] = b.w(lx, lz), g = Math.min(top - 0.2, b.groundY(wx, wz) - b.y) - 0.25, rnd = b.rnd;
  b.member({ mat: 'stone', kind: 'pier', anchor: true }, () => {
    let y = g;
    while (y < top - 0.02) {
      const h = Math.min(top - y, 0.18 + rnd() * 0.16), s = size * (0.85 + rnd() * 0.3);
      const gg = new THREE.BoxGeometry(s, h, s * (0.85 + rnd() * 0.25)); jitter(gg, 0.04, Math.floor(rnd() * 1e6), 0.015);
      b.geom(gg, C.stone[Math.floor(rnd() * C.stone.length)], new THREE.Matrix4().makeRotationY((rnd() - 0.5) * 0.5).setPosition(lx + (rnd() - 0.5) * 0.04, y + h / 2, lz + (rnd() - 0.5) * 0.04), 0.06);
      y += h;
    }
  });
}
// a continuous dry-laid stone foundation wall under a sill (what the better houses stand on)
export function stoneUnder(b, x0, x1, z0, z1, top) {
  const rnd = b.rnd;
  for (const [ax, fixed, a0, a1] of [['x', z0, x0, x1], ['x', z1, x0, x1], ['z', x0, z0, z1], ['z', x1, z0, z1]]) {
    for (let t = a0; t < a1 - 0.05; ) {
      const L = Math.min(a1 - t, 1.2 + rnd() * 0.8), mid = t + L / 2;
      const [wx, wz] = ax === 'x' ? b.w(mid, fixed) : b.w(fixed, mid), g = Math.min(top - 0.25, b.groundY(wx, wz) - b.y) - 0.2;
      b.member({ mat: 'stone', kind: 'foundation', anchor: true }, () => {
        const T = new Tris(); let y = g;
        while (y < top - 0.02) {
          const h = Math.min(top - y, 0.16 + rnd() * 0.12); let s = t;
          while (s < t + L - 0.02) {
            const w = Math.min(t + L - s, 0.25 + rnd() * 0.4), col = tint(C.stone[Math.floor(rnd() * C.stone.length)], 0.9 + rnd() * 0.2), o = (rnd() - 0.5) * 0.03;
            const v = ax === 'x' ? corners(s, s + w, y, y + h, fixed - 0.2 + o, fixed + 0.2 + o) : corners(fixed - 0.2 + o, fixed + 0.2 + o, y, y + h, s, s + w);
            T.box8(v, col); s += w;
          }
          y += h;
        }
        b.raw(T.geo());
      });
      t += L;
    }
  }
}
// sills round the footprint, joists across, floorboards over them (top of the boards at y)
export function floorFrame(b, x0, x1, z0, z1, y, o = {}) {
  const rnd = b.rnd, sh = o.sill ?? 0.2, bt = 0.03, jy = y - bt;
  b.as({ mat: 'hewn', kind: 'sill' });
  if (o.sills !== false) {
    b.box(x1 - x0 + sh, sh, sh, (x0 + x1) / 2, jy - sh / 2, z0, C.sill, 0, 0, 0, 0.08).box(x1 - x0 + sh, sh, sh, (x0 + x1) / 2, jy - sh / 2, z1, C.sill, 0, 0, 0, 0.08);
    b.box(sh, sh, z1 - z0 - sh, x0, jy - sh / 2, (z0 + z1) / 2, C.sill, 0, 0, 0, 0.08).box(sh, sh, z1 - z0 - sh, x1, jy - sh / 2, (z0 + z1) / 2, C.sill, 0, 0, 0, 0.08);
  }
  b.as({ mat: 'board', kind: 'joist' });
  const nj = Math.max(2, Math.round((x1 - x0) / 0.6));
  for (let i = 1; i < nj; i++) { const x = x0 + (x1 - x0) * i / nj; b.box(0.08, 0.16, z1 - z0, x, jy - 0.08, (z0 + z1) / 2, C.sill, 0, 0, 0, 0.06); }
  // the boards: along x, across the joists, butt joints staggered (each a member, so they can go one by one)
  b.as({ mat: 'board', kind: 'floor', salvage: true });
  const bw = o.bw || 0.2, n = Math.ceil((z1 - z0) / bw);
  for (let i = 0; i < n; i++) {
    const z = z0 + (i + 0.5) * (z1 - z0) / n, w = (z1 - z0) / n + 0.004, col = tint(o.col || C.floor, 0.88 + rnd() * 0.22);
    const cut = x0 + (x1 - x0) * (0.3 + rnd() * 0.4);
    if (o.cut?.(z)) continue; // (a hearth, a stairwell)
    b.box(cut - x0, bt, w, (x0 + cut) / 2, y - bt / 2, z, col, 0, 0, 0, 0.05).box(x1 - cut, bt, w, (cut + x1) / 2, y - bt / 2, z, tint(col, 0.96), 0, 0, 0, 0.05);
  }
  b.as(null);
}

// ---------------------------------------------------------------- log walls
// One pen of logs: four walls from (x0,z0) to (x1,z1) (the wall centre lines), courses of hewn logs (or
// round ones notched at the corners and running past them) with daub between; the end walls' courses half a
// log higher, so at every corner one wall's log fills the other's course gap. Openings are cut through the
// courses with boards at their sides (the jambs that hold the log ends), and the log over them runs on.
// walls: { front:[openings], back, left, right }, an opening is { c, w, y0, y1 } along the wall.
export function logPen(b, x0, x1, z0, z1, y0, H, o = {}) {
  const rnd = b.rnd, hewn = o.hewn ?? true, lh = o.lh || 0.26, gap = hewn ? 0.05 : 0.02, pitch = lh + gap, T = o.thick || (hewn ? 0.18 : 0.3);
  const n = Math.max(3, Math.round(H / pitch)), over = hewn ? T / 2 : T / 2 + 0.22;
  const logC = o.logC || (hewn ? C.hewn : C.log);
  const walls = [
    { f: wallFrame('x', z1, x0, x1, 1), ops: o.front || [], half: 0 },
    { f: wallFrame('x', z0, x0, x1, -1), ops: o.back || [], half: 0 },
    { f: wallFrame('z', x0, z0, z1, -1), ops: o.left || [], half: 0.5 },
    { f: wallFrame('z', x1, z0, z1, 1), ops: o.right || [], half: 0.5 },
  ];
  const top = y0 + n * pitch - gap;
  const g0 = b.group;
  for (const W of walls) {
    const { f } = W, courses = [];
    b.group = 'w' + f.axis + f.fixed.toFixed(2) + ':' + f.a0.toFixed(1); // (one wall: logs, daub, jambs)
    if (W.half) { courses.push([y0, y0 + pitch / 2 - gap]); for (let i = 0; i < n - 1; i++) courses.push([y0 + (i + 0.5) * pitch, y0 + (i + 0.5) * pitch + lh]); courses.push([y0 + (n - 0.5) * pitch, top]); }
    else for (let i = 0; i < n; i++) courses.push([y0 + i * pitch, y0 + i * pitch + lh]);
    courses.forEach(([ly0, ly1], ci) => {
      const cuts = W.ops.filter((op) => ly1 > op.y0 + 0.02 && ly0 < op.y1 - 0.02).map((op) => [op.c - op.w / 2, op.c + op.w / 2]);
      const col = tint(logC, 0.84 + rnd() * 0.24);
      for (const [s0, s1] of spans(f.a0 - over, f.a1 + over, cuts)) {
        b.as({ mat: hewn ? 'hewn' : 'log', kind: 'log' });
        if (hewn) f.boxAt(b, s0, s1, ly0, ly1, -T / 2 + (rnd() - 0.5) * 0.015, T / 2 + (rnd() - 0.5) * 0.015, col, 0.07); // (a squared timber, the adze marks a little out of true)
        else {
          const a = f.P(s0, (ly0 + ly1) / 2), e = f.P(s1, (ly0 + ly1) / 2), r = Math.max(T / 2, (ly1 - ly0) / 2 + 0.02);
          const g = new THREE.CylinderGeometry(r * 0.94, r, a.distanceTo(e), 9, 1); g.rotateX(Math.PI / 2); g.scale(1, (ly1 - ly0 + 0.04) / (2 * r), T / (2 * r));
          const { m } = beamM(a, e); b.geom(g, col, m, 0.08);
        }
      }
      // the daub over this course, up into the next (inside the corners: the crossing logs close those)
      const nx = courses[ci + 1];
      if (nx && nx[0] > ly1 + 0.005) {
        b.as({ mat: 'daub', kind: 'daub', layer: 'inner' });
        const dc = tint(o.daubC || C.daub, 0.9 + rnd() * 0.15), dcuts = W.ops.filter((op) => nx[0] > op.y0 && ly1 < op.y1).map((op) => [op.c - op.w / 2, op.c + op.w / 2]);
        for (const [a0, a1] of spans(f.a0 - T / 2, f.a1 + T / 2, dcuts)) f.boxAt(b, a0, a1, ly1 - 0.03, nx[0] + 0.03, -T * 0.36, T * 0.36, dc, 0.1);
      }
    });
    // the jambs and sills of the openings
    b.as({ mat: 'board', kind: 'jamb' });
    for (const op of W.ops) {
      for (const sd of [-1, 1]) f.boxAt(b, op.c + sd * (op.w / 2 - 0.03) - 0.03, op.c + sd * (op.w / 2 - 0.03) + 0.03, op.y0, op.y1, -T / 2 - 0.005, T / 2 + 0.005, C.sill, 0.06);
      if (op.y0 > y0 + 0.1) f.boxAt(b, op.c - op.w / 2, op.c + op.w / 2, op.y0 - 0.05, op.y0, -T / 2 - 0.02, T / 2 + 0.04, C.sill, 0.06);
      f.boxAt(b, op.c - op.w / 2 - 0.06, op.c + op.w / 2 + 0.06, op.y1, op.y1 + 0.06, -T / 2, T / 2, C.sill, 0.06);
    }
  }
  b.as(null); b.group = g0;
  return { top, T, pitch, walls };
}

// ---------------------------------------------------------------- frame walls
// A stud wall on the line `f` from y0 to y1: studs, a plate, sheathing boards inside (wall boards, papered
// or painted), and outside either clapboard (courses lapping the one below, butts out) or board and batten.
export function frameWall(b, f, y0, y1, ops, o = {}) {
  const g0 = b.group; b.group = 'w' + f.axis + f.fixed.toFixed(2) + ':' + f.a0.toFixed(1) + ':' + y0.toFixed(1); // (one wall: studs, plate, sheathing, siding)
  const rnd = b.rnd, T = 0.1, cut = (lo, hi) => ops.filter((op) => hi > op.y0 && lo < op.y1).map((op) => [op.c - op.w / 2, op.c + op.w / 2]);
  // studs and the plate
  b.as({ mat: 'board', kind: 'stud' });
  const ns = Math.max(2, Math.round(f.len / 0.6));
  for (let i = 0; i <= ns; i++) {
    const t = f.a0 + f.len * i / ns;
    if (ops.some((op) => Math.abs(t - op.c) < op.w / 2 + 0.03)) continue;
    f.boxAt(b, t - 0.025, t + 0.025, y0, y1 - 0.1, -T / 2, T / 2, C.frame, 0.05);
  }
  for (const op of ops) {
    for (const sd of [-1, 1]) f.boxAt(b, op.c + sd * (op.w / 2 + 0.025) - 0.025, op.c + sd * (op.w / 2 + 0.025) + 0.025, y0, y1 - 0.1, -T / 2, T / 2, C.frame, 0.05);
    f.boxAt(b, op.c - op.w / 2 - 0.05, op.c + op.w / 2 + 0.05, op.y1, op.y1 + 0.12, -T / 2, T / 2, C.frame, 0.05);
    if (op.y0 > y0 + 0.1) f.boxAt(b, op.c - op.w / 2, op.c + op.w / 2, op.y0 - 0.05, op.y0, -T / 2, T / 2, C.frame, 0.05);
  }
  b.as({ mat: 'board', kind: 'plate' });
  f.boxAt(b, f.a0 - T / 2, f.a1 + T / 2, y1 - 0.1, y1, -T / 2, T / 2, C.frame, 0.05);
  // inside: wall boards, edge to edge with a little lap (tongue and groove), inside the corners
  b.as({ mat: o.paper ? 'paper' : 'board', kind: 'sheathing', layer: 'inner', salvage: true });
  const ic = o.inner || C.inner, bw = 0.2;
  for (let y = y0; y < y1 - 0.02; y += bw) {
    const yy = Math.min(y1, y + bw + 0.01), col = tint(ic, 0.9 + rnd() * 0.16);
    for (const [s0, s1] of spans(f.a0 + T / 2, f.a1 - T / 2, cut(y, yy))) f.boxAt(b, s0, s1, y, yy, -T / 2 - 0.02, -T / 2, col, 0.04);
  }
  // outside
  if (o.siding === 'batten') {
    b.as({ mat: o.paint ? 'paint' : 'board', kind: 'siding', layer: 'outer', salvage: true });
    const bw2 = 0.26, n = Math.ceil((f.len + T) / bw2);
    for (let i = 0; i < n; i++) {
      const t0 = f.a0 - T / 2 + i * bw2, t1 = Math.min(f.a1 + T / 2, t0 + bw2 + 0.005), col = tint(o.paint || C.board, 0.88 + rnd() * 0.2);
      const op = ops.find((p) => t1 > p.c - p.w / 2 && t0 < p.c + p.w / 2);
      if (!op) { f.boxAt(b, t0, t1, y0 - 0.06, y1, T / 2, T / 2 + 0.022, col, 0.05); continue; }
      // (a board the opening cuts: below and above it, and full height beside it)
      if (op.y0 > y0) f.boxAt(b, t0, t1, y0 - 0.06, op.y0, T / 2, T / 2 + 0.022, col, 0.05);
      if (op.y1 < y1) f.boxAt(b, t0, t1, op.y1, y1, T / 2, T / 2 + 0.022, col, 0.05);
      for (const [u0, u1] of spans(t0, t1, [[op.c - op.w / 2, op.c + op.w / 2]])) f.boxAt(b, u0, u1, op.y0, op.y1, T / 2, T / 2 + 0.022, col, 0.05);
    }
    b.as({ mat: o.paint ? 'paint' : 'board', kind: 'batten', layer: 'outer', salvage: true });
    for (let i = 1; i < n; i++) { const t = f.a0 - T / 2 + i * bw2; const op = ops.find((p) => Math.abs(t - p.c) < p.w / 2 + 0.04); const segs = op ? [[y0 - 0.06, op.y0], [op.y1, y1]] : [[y0 - 0.06, y1]]; for (const [s0, s1] of segs) if (s1 - s0 > 0.05) f.boxAt(b, t - 0.035, t + 0.035, s0, s1, T / 2 + 0.02, T / 2 + 0.042, tint(o.paint || C.board, 0.8 + rnd() * 0.15), 0.05); }
  } else {
    // clapboard: 0.2 boards laid 0.16 to the weather, each over the one below, the butt kicked out
    b.as({ mat: o.paint ? 'paint' : 'board', kind: 'siding', layer: 'outer', salvage: true });
    const exp = 0.16, bh = 0.2;
    for (let y = y0 - 0.08; y < y1 - 0.04; y += exp) {
      const col = tint(o.paint || C.board, 0.9 + rnd() * 0.15), yy0 = y, yy1 = Math.min(y1, y + bh);
      for (const [s0, s1] of spans(f.a0 - T / 2 - 0.02, f.a1 + T / 2 + 0.02, cut(yy0 + 0.02, yy1 - 0.02))) {
        // (a board tilted out at the butt: top against the wall, bottom proud by its own thickness)
        const a = f.P(s0, 0), e = f.P(s1, 0), mid = a.clone().add(e).multiplyScalar(0.5), L = Math.abs(s1 - s0);
        const g = new THREE.BoxGeometry(L, yy1 - yy0, 0.018); g.translate(0, 0, 0.009);
        const m = new THREE.Matrix4().makeRotationY(f.rot).multiply(new THREE.Matrix4().makeRotationX(-0.085));
        m.setPosition(mid.x + (f.axis === 'z' ? f.out * (T / 2 + 0.012) : 0), (yy0 + yy1) / 2, mid.z + (f.axis === 'x' ? f.out * (T / 2 + 0.012) : 0));
        b.geom(g, col, m, 0.04);
      }
    }
    // corner boards over the ends
    b.as({ mat: o.paint ? 'paint' : 'board', kind: 'trim', layer: 'outer' });
    for (const t of [f.a0 - T / 2 - 0.03, f.a1 + T / 2 + 0.03]) f.boxAt(b, t - 0.06, t + 0.06, y0 - 0.1, y1, T / 2 + 0.02, T / 2 + 0.05, tint(o.trimC || o.paint || C.board, 0.95), 0.03);
  }
  b.as(null); b.group = g0;
}

// ---------------------------------------------------------------- openings
// a window on wall f at c along it, sill at y0, head at y1: casing, the sash (two, upper and lower, with
// their muntins) and the glass. wall thickness T: the sash sits a little in from the outer face
export function windowUnit(b, f, op, T, o = {}) {
  const rnd = b.rnd, w = op.w, y0 = op.y0, y1 = op.y1, c = op.c, trim = o.trim || C.trim, oo = T / 2;
  b.as({ mat: o.trim ? 'paint' : 'board', kind: 'casing', layer: 'outer' });
  for (const sd of [-1, 1]) f.boxAt(b, c + sd * (w / 2 + 0.05) - 0.05, c + sd * (w / 2 + 0.05) + 0.05, y0 - 0.04, y1 + 0.04, oo, oo + 0.035, trim, 0.04);
  f.boxAt(b, c - w / 2 - 0.12, c + w / 2 + 0.12, y1 + 0.04, y1 + 0.16, oo, oo + 0.04, trim, 0.04);
  f.boxAt(b, c - w / 2 - 0.1, c + w / 2 + 0.1, y0 - 0.07, y0, oo - 0.02, oo + 0.08, trim, 0.04); // (the sill, sloped off the wall)
  // the two sashes: frame and muntins one member each, the glass its own (so a pane can go)
  const ym = (y0 + y1) / 2, sashes = [[y0, ym + 0.02, oo - 0.06], [ym - 0.02, y1, oo - 0.035]], rows = o.rows || 2, colsN = o.cols || 3;
  for (const [s0, s1, off] of sashes) {
    b.member({ mat: 'board', kind: 'sash', salvage: false }, () => {
      for (const sd of [-1, 1]) f.boxAt(b, c + sd * w / 2 - (sd > 0 ? 0.05 : 0), c + sd * w / 2 + (sd > 0 ? 0 : 0.05), s0, s1, off, off + 0.035, trim, 0.03);
      f.boxAt(b, c - w / 2, c + w / 2, s0, s0 + 0.05, off, off + 0.035, trim, 0.03); f.boxAt(b, c - w / 2, c + w / 2, s1 - 0.04, s1, off, off + 0.035, trim, 0.03);
      for (let k = 1; k < colsN; k++) { const t = c - w / 2 + w * k / colsN; f.boxAt(b, t - 0.012, t + 0.012, s0, s1, off + 0.005, off + 0.03, trim, 0.03); }
      for (let k = 1; k < rows; k++) { const y = s0 + (s1 - s0) * k / rows; f.boxAt(b, c - w / 2, c + w / 2, y - 0.012, y + 0.012, off + 0.005, off + 0.03, trim, 0.03); }
    });
    b.as({ mat: 'glass', kind: 'glass' });
    f.boxAt(b, c - w / 2 + 0.03, c + w / 2 - 0.03, s0 + 0.03, s1 - 0.03, off + 0.012, off + 0.02, tint(C.glass, 0.9 + rnd() * 0.2), 0.02);
  }
  if (o.shutters) {
    b.as({ mat: 'board', kind: 'shutter', layer: 'outer', salvage: true });
    for (const sd of [-1, 1]) {
      const hang = rnd() < 0.2; // (one hanging by a hinge)
      const t0 = c + sd * (w / 2 + 0.1), t1 = t0 + sd * w / 2;
      if (hang) {
        // a panel turned down about its top hinge, in the plane of the wall (one hinge left: it swings out a little)
        const hw = w / 2 - 0.02, hh = y1 - y0 - 0.04, g = new THREE.BoxGeometry(hw, hh, 0.03);
        const up = new THREE.Vector3(0, 1, 0), nrm = f.axis === 'x' ? new THREE.Vector3(0, 0, f.out) : new THREE.Vector3(f.out, 0, 0);
        const along = new THREE.Vector3().crossVectors(up, nrm), tdir = f.axis === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1), k = sd * Math.sign(along.dot(tdir)); // (a right-handed frame: the panel not turned inside out)
        g.translate(k * hw / 2, -hh / 2, 0); g.rotateZ(k * (0.35 + rnd() * 0.5)); g.rotateY(k * 0.15);
        const m = new THREE.Matrix4().makeBasis(along, up, nrm);
        m.setPosition(f.P(t0, y1 - 0.02, oo + 0.07));
        b.geom(g, o.shutterC || C.board, m, 0.08);
      }
      else f.boxAt(b, Math.min(t0, t1), Math.max(t0, t1), y0 + 0.02, y1 - 0.02, oo + 0.05, oo + 0.08, o.shutterC || C.board, 0.08);
    }
  }
  b.as(null);
}
// a doorway's casing (the leaf itself is Build.door: hinged, opened and shut)
export function doorCasing(b, f, op, T, o = {}) {
  const trim = o.trim || C.sill, oo = T / 2;
  b.as({ mat: o.trim ? 'paint' : 'board', kind: 'casing', layer: 'outer' });
  for (const sd of [-1, 1]) f.boxAt(b, op.c + sd * (op.w / 2 + 0.05) - 0.05, op.c + sd * (op.w / 2 + 0.05) + 0.05, op.y0, op.y1 + 0.04, oo, oo + 0.035, trim, 0.04);
  f.boxAt(b, op.c - op.w / 2 - 0.12, op.c + op.w / 2 + 0.12, op.y1 + 0.04, op.y1 + 0.16, oo, oo + 0.04, trim, 0.04);
  b.as({ mat: 'board', kind: 'threshold' });
  f.boxAt(b, op.c - op.w / 2, op.c + op.w / 2, op.y0 - 0.04, op.y0, -T / 2, T / 2 + 0.05, C.sill, 0.05);
  b.as(null);
}
// hang the leaf of a door in opening op on wall f (the hinge at its left side, seen from outside)
export function hangDoor(b, f, op, o = {}) {
  // (the leaf fills the clear opening, between the jambs if it has them, and laps the stop a little)
  const clear = op.w - (o.jambs ? 0.12 : 0) + 0.02, side = (f.out > 0 ? 1 : -1) * (f.axis === 'x' ? 1 : -1);
  const p = f.P(op.c - side * clear / 2, 0, 0.02);
  return b.door(p.x, op.y0, p.z, clear, op.y1 - op.y0 - 0.02, o.col || C.sill, o.open ?? null, f.rot);
}

// ---------------------------------------------------------------- roofs
// A gable roof, its ridge along x at height yR over z = zc, eaves out to z = zc ± (half + ov) at the
// pitch `p` (rise/run), from x0 to x1 (the gable rakes past the walls by gov). Rafters on the plates, deck
// boards over the rafters, the roofing over the deck (shakes, laid in courses; tin; or tarpaper), a ridge
// cap, fascia and rake boards. Blocking between the rafters closes the eaves over the walls.
export function gableRoof(b, x0, x1, zc, half, yPlate, p, o = {}) {
  const g0 = b.group, side = (sd) => { b.group = 'r' + (o.gid || '') + zc.toFixed(1) + yPlate.toFixed(1) + (sd > 0 ? '+' : '-'); }; // (each side of the roof an assembly: it goes as one)
  const rnd = b.rnd, ov = o.ov ?? 0.4, gov = o.gov ?? 0.3, rd = 0.14, dk = 0.025, kind = o.roofing || 'shake';
  const yR = yPlate + half * p; // (the top of the rafters at the ridge, over the wall line at yPlate)
  const top = (z) => yR - Math.abs(z - zc) * p; // the top of the rafters at z
  const cosA = 1 / Math.hypot(1, p);
  // rafters, in pairs
  b.as({ mat: 'board', kind: 'rafter' });
  const nr = Math.max(2, Math.round((x1 - x0) / 0.6));
  for (let i = 0; i <= nr; i++) {
    const x = x0 + (x1 - x0) * i / nr;
    for (const sd of [-1, 1]) { side(sd); beam(b, new THREE.Vector3(x, top(zc + sd * (half + ov)) - rd / cosA / 2, zc + sd * (half + ov)), new THREE.Vector3(x, yR - rd / cosA / 2, zc + sd * 0.03), 0.06, rd, C.frame, 0.05); }
    b.group = g0;
  }
  b.as({ mat: 'board', kind: 'ridge' });
  b.box(x1 - x0 + 0.06, rd * 1.3, 0.05, (x0 + x1) / 2, yR - rd * 0.65, zc, C.frame, 0, 0, 0, 0.05);
  // blocking over the walls between the rafters, from the plate up to the deck
  b.as({ mat: 'board', kind: 'blocking', layer: 'inner' });
  for (const sd of [-1, 1]) {
    const z = zc + sd * half, yt = top(z);
    b.box(x1 - x0, yt - yPlate + 0.02, 0.06, (x0 + x1) / 2, (yPlate + yt) / 2, z + sd * (o.blockOut ?? 0), C.frame, 0, 0, 0, 0.05);
  }
  // the deck: boards along x laid up each side from the eave
  b.as({ mat: 'board', kind: 'deck', layer: 'inner', salvage: true });
  const run = half + ov, slopeL = run / cosA, nd = Math.ceil(slopeL / 0.24);
  for (const sd of [-1, 1]) {
    side(sd);
    for (let i = 0; i < nd; i++) {
      const s0 = i * slopeL / nd, s1 = (i + 1) * slopeL / nd + 0.006, sm = (s0 + s1) / 2;
      const z = zc + sd * (run - sm * cosA), y = top(z) + dk / 2 / cosA;
      b.box(x1 - x0 + 2 * gov, dk, s1 - s0, (x0 + x1) / 2, y, z, tint(C.board, 0.9 + rnd() * 0.15), sd * Math.atan(p), 0, 0, 0.04);
    }
  }
  b.group = g0;
  // the roofing
  const R = { side, g0, rnd, x0: x0 - gov, x1: x1 + gov, zc, run, p, cosA, top: (z) => top(z) + dk / cosA, col: o.roofC };
  if (kind === 'shake') shakes(b, R);
  else if (kind === 'tin') tinRoof(b, R);
  else tarRoof(b, R);
  // fascia along the eaves, rake boards up the gables
  b.as({ mat: 'board', kind: 'fascia', layer: 'outer' });
  for (const sd of [-1, 1]) { side(sd); const z = zc + sd * run; b.box(x1 - x0 + 2 * gov, 0.18, 0.03, (x0 + x1) / 2, top(z) - 0.05, z + sd * 0.02, tint(o.trimC || C.board, 0.85), 0, 0, 0, 0.05); }
  for (const xe of [x0 - gov, x1 + gov]) for (const sd of [-1, 1]) { side(sd); beam(b, new THREE.Vector3(xe, top(zc + sd * run) - 0.02, zc + sd * run), new THREE.Vector3(xe, yR + 0.04, zc), 0.03, 0.2, tint(o.trimC || C.board, 0.85), 0.05); }
  b.as(null); b.group = g0;
  return { yR, top, yRoof: (z) => top(z) + dk / cosA + 0.03 };
}
// shakes: rived boards ~0.6 long laid in courses up the roof, each course over the last; one member per
// course per side per half of the roof (they come off in strips in a gale)
function shakes(b, R) {
  const { rnd, x0, x1, zc, run, p, cosA } = R, exp = 0.24, len = exp * 2.6, th = 0.022;
  const slopeL = run / cosA, base = R.col || C.shake;
  const nC = Math.ceil(slopeL / exp);
  const n = new THREE.Vector3(), u = new THREE.Vector3();
  for (const sd of [-1, 1]) {
    R.side?.(sd);
    u.set(0, p, -sd).normalize();      // up the roof
    n.set(0, 1, sd * p).normalize();   // off its face
    const xm = (x0 + x1) / 2;
    for (let i = 0; i < nC; i++) {
      for (const [xa, xb] of [[x0, xm], [xm, x1]]) {
        const T = new Tris(); T.flip = sd < 0; // (the far side is the near side mirrored: its faces wound the other way)
        const s0 = i * exp; // (distance up the slope of this course's butt)
        const zB = zc + sd * (run - s0 * cosA);
        const P0 = new THREE.Vector3(0, R.top(zB), zB);
        let x = xa + (i % 2 ? -0.08 : 0) * (xa === x0 ? 0 : 1);
        while (x < xb - 0.01) {
          const w = Math.min(xb - x, 0.13 + rnd() * 0.2), lift = 0.004 + rnd() * 0.012, L = Math.min(len, slopeL - s0 + 0.05);
          const col = tint(base, 0.78 + rnd() * 0.36);
          // a shake: its butt edge proud of the course under it, its head under the next course
          const hgt = (k) => n.clone().multiplyScalar(th * (1 + k) + lift * (1 - k)); // (thicker at the butt, lying back)
          const b0 = P0.clone().addScaledVector(n, 0.004 * (i % 2)).setX(x), b1 = b0.clone().setX(x + w - 0.008);
          const h0 = b0.clone().addScaledVector(u, L), h1 = b1.clone().addScaledVector(u, L);
          const t0 = b0.clone().add(hgt(0)), t1 = b1.clone().add(hgt(0)), t2 = h1.clone().add(hgt(1).multiplyScalar(0.3)), t3 = h0.clone().add(hgt(1).multiplyScalar(0.3));
          T.quad(t0, t1, t2, t3, col);          // the weather face
          T.quad(b0, b1, t1, t0, tint(col, 0.55)); // the butt
          T.quad(b1, h1, t2, t1, tint(col, 0.7)); // (the edges: no light between shakes)
          T.quad(h0, b0, t0, t3, tint(col, 0.7));
          x += w;
        }
        b.member({ mat: 'shake', kind: 'roofing', layer: 'outer', salvage: true }, () => b.raw(T.geo()));
      }
    }
    // the ridge cap: two boards along the top
  }
  b.group = R.g0;
  b.as({ mat: 'shake', kind: 'ridgecap', layer: 'outer' });
  for (const sd of [-1, 1]) b.box(x1 - x0, 0.022, 0.2, (x0 + x1) / 2, R.top(zc) + 0.07 - 0.05 * 0.5, zc + sd * 0.07, tint(base, 0.85), sd * Math.atan(p) * 0.85, 0, 0, 0.06);
  b.as(null);
}
// tin: 5-V crimp sheets 0.6 wide, each running eave to ridge, the vees catching the light
function tinRoof(b, R) {
  const { rnd, x0, x1, zc, run, p, cosA } = R, sw = 0.61, slopeL = run / cosA + 0.08;
  const base = R.col || C.tin;
  for (const sd of [-1, 1]) {
    R.side?.(sd);
    const u = new THREE.Vector3(0, p, -sd).normalize(), n = new THREE.Vector3(0, 1, sd * p).normalize();
    const zE = zc + sd * (run + 0.05), E = new THREE.Vector3(0, R.top(zE), zE).addScaledVector(n, 0.005);
    for (let x = x0; x < x1 - 0.02; x += sw - 0.04) {
      const T = new Tris(), col = tint(base, 0.85 + rnd() * 0.2), w = Math.min(sw, x1 - x); T.flip = sd < 0;
      // the profile across the sheet: flat pans with five vees standing up
      const prof = []; for (let k = 0; k <= 10; k++) { const t = k / 10; prof.push([t * w, k % 2 ? 0.02 : 0]); }
      for (let k = 0; k < prof.length - 1; k++) {
        const [xa, ya] = prof[k], [xb, yb] = prof[k + 1];
        const a = E.clone().setX(x + xa).addScaledVector(n, ya), bb = E.clone().setX(x + xb).addScaledVector(n, yb);
        T.quad(a, bb, bb.clone().addScaledVector(u, slopeL), a.clone().addScaledVector(u, slopeL), tint(col, k % 2 ? 1.05 : 0.95));
      }
      b.member({ mat: 'tin', kind: 'roofing', layer: 'outer' }, () => b.raw(T.geo()));
    }
  }
  b.group = R.g0;
  b.as({ mat: 'tin', kind: 'ridgecap', layer: 'outer' });
  for (const sd of [-1, 1]) b.box(x1 - x0, 0.01, 0.22, (x0 + x1) / 2, R.top(zc) + 0.05, zc + sd * 0.08, tint(base, 0.9), sd * Math.atan(p), 0, 0, 0.04);
  b.as(null);
}
function tarRoof(b, R) {
  const { rnd, x0, x1, zc, run, p, cosA } = R, slopeL = run / cosA, rw = 0.9;
  b.as({ mat: 'paper', kind: 'roofing', layer: 'outer' });
  for (const sd of [-1, 1]) for (let s = 0; s < slopeL; s += rw - 0.1) {
    const sm = s + rw / 2, z = zc + sd * (run - sm * cosA);
    b.box(x1 - x0, 0.012, rw, (x0 + x1) / 2, R.top(z) + 0.01, z, tint(C.tar, 0.9 + rnd() * 0.25), sd * Math.atan(p), 0, 0, 0.08);
  }
  b.as(null);
}
// A shed roof (a porch, a lean-to): from the wall at z = zW (height yW) falling to z = zE (height yE)
export function shedRoof(b, x0, x1, zW, yW, zE, yE, o = {}) {
  const g0 = b.group; b.group = 's' + zW.toFixed(1) + yW.toFixed(1); // (a porch's roof, a lean-to's: one assembly)
  const rnd = b.rnd, sd = Math.sign(zE - zW), run = Math.abs(zE - zW), p = (yW - yE) / run, cosA = 1 / Math.hypot(1, p);
  const top = (z) => yW - Math.abs(z - zW) * p;
  b.as({ mat: 'board', kind: 'rafter' });
  const nr = Math.max(2, Math.round((x1 - x0) / 0.7));
  for (let i = 0; i <= nr; i++) { const x = x0 + (x1 - x0) * i / nr; beam(b, new THREE.Vector3(x, top(zW) - 0.07, zW), new THREE.Vector3(x, top(zE + sd * 0.25) - 0.07, zE + sd * 0.25), 0.06, 0.12, C.frame, 0.05); }
  b.as({ mat: 'board', kind: 'ledger' });
  b.box(x1 - x0, 0.14, 0.06, (x0 + x1) / 2, yW - 0.18, zW - sd * 0.03, C.frame, 0, 0, 0, 0.05);
  b.as({ mat: 'board', kind: 'deck', layer: 'inner', salvage: true });
  const slopeL = (run + 0.25) / cosA, nd = Math.ceil(slopeL / 0.24);
  for (let i = 0; i < nd; i++) { const sm = (i + 0.5) * slopeL / nd, z = zW + sd * sm * cosA; b.box(x1 - x0 + 0.2, 0.025, slopeL / nd + 0.006, (x0 + x1) / 2, top(z) + 0.0125, z, tint(C.board, 0.9 + rnd() * 0.15), -sd * Math.atan(p), 0, 0, 0.04); }
  const R = { rnd, top: (z) => top(z) + 0.03 / cosA };
  if ((o.roofing || 'shake') === 'tin') {
    b.as({ mat: 'tin', kind: 'roofing', layer: 'outer' });
    for (let x = x0 - 0.1; x < x1 + 0.1; x += 0.58) { const zm = zW + sd * (run + 0.3) / 2; b.box(0.6, 0.012, (run + 0.3) / cosA, x + 0.3, R.top(zm) + 0.01, zm, tint(o.roofC || C.tin, 0.85 + rnd() * 0.2), -sd * Math.atan(p), 0, 0, 0.03); }
  } else {
    for (let s = 0; s < slopeL; s += 0.24) {
      b.member({ mat: 'shake', kind: 'roofing', layer: 'outer', salvage: true }, () => {
        const z = zW + sd * (slopeL - s - 0.3) * cosA;
        for (let x = x0 - 0.1; x < x1 + 0.1; ) { const w = 0.14 + rnd() * 0.18; b.box(w - 0.008, 0.022, 0.6, x + w / 2, R.top(z) + 0.012 + (s / 0.24 % 2) * 0.004, z, tint(o.roofC || C.shake, 0.8 + rnd() * 0.34), -sd * Math.atan(p) + 0.02, 0, 0, 0.02); x += w; }
      });
    }
  }
  b.as(null); b.group = g0;
  return { top };
}
// a gable end, closed: vertical boards (or clapboard) from the plate at yP up to the underside of the deck,
// each cut to the slope, in the wall plane at x (the end wall's outer face at out)
export function gableBoards(b, x, out, zc, half, yP, p, o = {}) {
  const rnd = b.rnd, bw = 0.25, T = o.T ?? 0.1;
  b.as({ mat: o.paint ? 'paint' : 'board', kind: 'gable', layer: 'outer', salvage: true });
  const under = (z) => yP + (half - Math.abs(z - zc)) * p;
  for (let z = zc - half - 0.02; z < zc + half; z += bw) {
    const z0 = z, z1 = Math.min(zc + half + 0.02, z + bw + 0.004), col = tint(o.paint || C.board, 0.86 + rnd() * 0.22);
    const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0.5, 0.5, 0.5);
    const P = g.attributes.position;
    for (let k = 0; k < P.count; k++) {
      const px = out > 0 ? P.getX(k) - 0.5 : 0.5 - P.getX(k); // (the left end's boards not mirrored: inside out)
      const zz = z0 + P.getZ(k) * (z1 - z0), xx = x + out * (T / 2 + px * 0.024 + 0.012), yy = P.getY(k) > 0.5 ? under(zz) + 0.01 : yP - 0.02;
      P.setXYZ(k, xx, yy, zz);
    }
    g.computeVertexNormals(); b.geom(g, col, null, 0.05);
  }
  // and inside, the same closed with boards against the light (the loft's end wall)
  if (o.inner !== false) {
    b.as({ mat: 'board', kind: 'gable', layer: 'inner' });
    for (let z = zc - half + 0.05; z < zc + half - 0.05; z += 0.3) {
      const z1 = Math.min(zc + half - 0.05, z + 0.304), h = under(Math.max(Math.abs(z - zc), Math.abs(z1 - zc)) + zc) - yP;
      if (h > 0.04) b.box(0.02, h, z1 - z, x - out * (T / 2 + 0.01), yP + h / 2, (z + z1) / 2, tint(C.inner, 0.9 + rnd() * 0.15), 0, 0, 0, 0.04);
    }
  }
  b.as(null);
}

// ---------------------------------------------------------------- chimney
// A fieldstone chimney outside the end wall at x = xW (out: −1 for the left end): a firebox as wide as `fw`
// open through the wall into the room at floor height yF, the shoulders stepping in, the stack up past the
// ridge. Stones laid in courses (each course a member; a chimney comes down course by course).
export function stoneChimney(b, xW, out, zc, yF, yTop, o = {}) {
  const rnd = b.rnd, W = o.w || 1.7, D = o.d || 1.0, fw = o.fw || 1.0, fh = o.fh || 0.95, SW = 0.78, SD = 0.66;
  // (down to the lowest ground under its footprint: on a slope the downhill side reaches down to it)
  const g0 = (() => { let g = yF - 0.4; for (const a of [0, 0.5, 1]) for (const c of [-0.5, 0, 0.5]) { const [wx, wz] = b.w(xW + out * D * a, zc + c * W); g = Math.min(g, b.groundY(wx, wz) - b.y); } return g - 0.3; })();
  const yS = yF + fh + 0.9; // (the shoulders)
  let y = g0, k = 0;
  while (y < yTop) {
    const h = 0.2 + rnd() * 0.12, yy = Math.min(yTop, y + h);
    const s = Math.max(0, Math.min(1, (y - yS) / 0.6)), w = W + (SW - W) * s, d = D + (SD - D) * s;
    const x0 = xW, x1 = xW + out * d, xa = Math.min(x0, x1), xb = Math.max(x0, x1), za = zc - w / 2, zb = zc + w / 2;
    const fire = y < yF + fh && yy > yF - 0.05; // (at the firebox: open on the room side)
    b.member({ mat: 'stone', kind: 'chimney', anchor: y < g0 + 0.6 }, () => {
      const T = new Tris();
      const course = (u0, u1, axis, fixed, thick) => {
        let u = u0;
        while (u < u1 - 0.02) {
          const sw = Math.min(u1 - u, 0.22 + rnd() * 0.36), col = tint(C.stone[Math.floor(rnd() * C.stone.length)], 0.86 + rnd() * 0.24), o2 = (rnd() - 0.5) * 0.035;
          const v = axis === 'z' ? corners(fixed - thick / 2 + o2, fixed + thick / 2 + o2, y, yy - 0.012, u, u + sw - 0.012) : corners(u, u + sw - 0.012, y, yy - 0.012, fixed - thick / 2 + o2, fixed + thick / 2 + o2);
          T.box8(v, col); u += sw;
        }
      };
      if (fire) {
        // the cheeks either side of the firebox and its back
        course(za, zc - fw / 2, 'z', (xa + xb) / 2, xb - xa); course(zc + fw / 2, zb, 'z', (xa + xb) / 2, xb - xa);
        course(za + 0.05, zb - 0.05, 'z', x1 - out * 0.15, 0.3);
      } else {
        course(za, zb, 'z', (xa + xb) / 2, xb - xa);
      }
      // the mortar between (dark, set back: no light through the joints)
      T.box8(corners(xa + 0.04, xb - 0.04, y, yy, fire ? zb - 0.1 : za + 0.04, zb - 0.04), C.mortar);
      if (fire) T.box8(corners(xa + 0.04, xb - 0.04, y, yy, za + 0.04, za + 0.1), C.mortar);
      b.raw(T.geo());
    });
    // the lintel over the firebox: an iron bar or a long stone
    if (fire && yy >= yF + fh - 0.01 && !o._lint) { o._lint = true; }
    y = yy; k++;
  }
  // the lintel stone and the hearth
  b.as({ mat: 'stone', kind: 'lintel' });
  b.box(0.3, 0.24, fw + 0.5, xW + out * 0.15, yF + fh + 0.12, zc, C.stone[2], 0, 0, 0, 0.05);
  b.as({ mat: 'stone', kind: 'hearth' }); // (on the floor and against the firebox: held by them)
  b.box(0.7, 0.06, fw + 0.6, xW - out * 0.25, yF + 0.0, zc, C.stone[0], 0, 0, 0, 0.06);
  b.box(D - 0.2, 0.08, fw - 0.05, xW + out * (D / 2 - 0.1), yF - 0.02, zc, tint(C.stone[4], 0.6), 0, 0, 0, 0.05); // (the firebox floor, black)
  b.as({ mat: 'stone', kind: 'chimney' });
  b.box(SD + 0.06, 0.08, SW + 0.06, xW + out * SD / 2, yTop + 0.04, zc, tint(C.stone[2], 0.8), 0, 0, 0, 0.05); // (the cap)
  b.as(null);
  return { hearth: new THREE.Vector3(xW + out * 0.45, yF + 0.02, zc) };
}
// a brick flue through the roof (a stove's), from yB to yTop
export function brickFlue(b, x, z, yB, yTop) {
  const rnd = b.rnd;
  for (let y = yB, k = 0; y < yTop; y += 0.3, k++) b.member({ mat: 'brick', kind: 'chimney' }, () => {
    const T = new Tris(), h = Math.min(0.3, yTop - y);
    for (let r = 0; r < 4; r++) { const yy = y + r * h / 4, off = (r % 2) * 0.1; for (let s = -0.25; s < 0.25; s += 0.2) { const col = tint(C.brick, 0.85 + rnd() * 0.25); T.box8(corners(x - 0.25, x + 0.25, yy, yy + h / 4 - 0.008, z + s + off - 0.1, z + s + off + 0.1 - 0.008), col); } }
    T.box8(corners(x - 0.24, x + 0.24, y, y + h, z - 0.24, z + 0.24), C.mortar);
    b.raw(T.geo());
  });
}
export function stovepipe(b, x, z, yB, yTop) {
  b.as({ mat: 'iron', kind: 'pipe' });
  b.cyl(0.075, 0.075, yTop - yB, x, (yB + yTop) / 2, z, C.iron, 0, 0, 0, 8);
  b.cyl(0.14, 0.14, 0.04, x, yTop - 0.02, z, C.iron, 0, 0, 0, 8);
  b.as(null);
}

// ---------------------------------------------------------------- porch
export function porch(b, x0, x1, zW, depth, yF, yW, o = {}) {
  const rnd = b.rnd, zE = zW + depth, yE = yF + 2.25;
  for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / Math.max(1, Math.round((x1 - x0) / 2.6))) stonePier(b, x, zE - 0.1, yF - 0.2, 0.36);
  floorFrame(b, x0, x1, zW, zE, yF, { sills: true, bw: 0.14, col: tint(C.floor, 1.05) });
  b.as({ mat: 'board', kind: 'post' });
  for (let x = x0 + 0.1; x <= x1 - 0.09; x += (x1 - x0 - 0.2) / Math.max(1, Math.round((x1 - x0) / 2.6))) b.box(0.12, yE - yF, 0.12, x, (yF + yE) / 2, zE - 0.12, C.frame, 0, 0, 0, 0.05);
  b.as({ mat: 'board', kind: 'beam' });
  b.box(x1 - x0, 0.16, 0.12, (x0 + x1) / 2, yE + 0.02, zE - 0.12, C.frame, 0, 0, 0, 0.05);
  b.as(null);
  shedRoof(b, x0 - 0.15, x1 + 0.15, zW, yW, zE + 0.05, yE + 0.12, o);
  b.floor((x0 + x1) / 2, (zW + zE) / 2, (x1 - x0) / 2, depth / 2, yF);
}

// ---------------------------------------------------------------- what people kept inside
// each at (x,z) on a floor at y, turned by rot; they are members of the house ('content'): knocked about,
// burnt, buried with it
export function furnish(b, what, x, y, z, rot = 0, o = {}) {
  const rnd = b.rnd, cr = Math.cos(rot), sr = Math.sin(rot);
  const P = (lx, ly, lz) => [x + lx * cr + lz * sr, y + ly, z - lx * sr + lz * cr];
  const bx = (w, h, d, lx, ly, lz, col, rx = 0, rz = 0) => { const [px, py, pz] = P(lx, ly, lz); b.box(w, h, d, px, py, pz, col, rx, rot, rz, 0.06); };
  const meta = (m) => b.as({ mat: m, kind: what, layer: 'content', salvage: m === 'board' || m === 'cloth' });
  const W = C.board;
  if (what === 'bed') {
    meta('board'); for (const [a, c] of [[-0.48, -0.95], [0.48, -0.95], [-0.48, 0.95], [0.48, 0.95]]) bx(0.07, c < 0 ? 1.0 : 0.6, 0.07, a, c < 0 ? 0.5 : 0.3, c, tint(W, 0.8));
    bx(1.0, 0.1, 1.9, 0, 0.32, 0, tint(W, 0.85)); bx(1.0, 0.28, 0.04, 0, 0.75, -0.95, tint(W, 0.8));
    meta('cloth'); bx(0.92, 0.12, 1.8, 0, 0.43, 0, C.paper); bx(0.95, 0.05, 1.3, 0, 0.5, 0.25, C.quilt[Math.floor(rnd() * 4)], 0, (rnd() - 0.5) * 0.08);
  } else if (what === 'table') {
    meta('board'); bx(1.3, 0.05, 0.8, 0, 0.74, 0, tint(W, 1.05)); for (const [a, c] of [[-0.58, -0.33], [0.58, -0.33], [-0.58, 0.33], [0.58, 0.33]]) bx(0.06, 0.72, 0.06, a, 0.36, c, tint(W, 0.85));
    bx(1.2, 0.08, 0.03, 0, 0.66, -0.36, tint(W, 0.85)); bx(1.2, 0.08, 0.03, 0, 0.66, 0.36, tint(W, 0.85));
  } else if (what === 'chair') {
    const over = o.over; meta('board');
    if (over) { bx(0.42, 0.03, 0.4, 0, 0.22, 0, tint(W, 0.95), Math.PI / 2, 0.1); bx(0.42, 0.5, 0.03, 0, 0.03, -0.3, tint(W, 0.9), Math.PI / 2 - 0.1); return b.as(null); }
    bx(0.42, 0.03, 0.4, 0, 0.45, 0, tint(W, 0.95)); for (const [a, c] of [[-0.18, -0.17], [0.18, -0.17], [-0.18, 0.17], [0.18, 0.17]]) bx(0.035, 0.45, 0.035, a, 0.225, c, tint(W, 0.85));
    for (const a of [-0.18, 0.18]) bx(0.035, 0.5, 0.035, a, 0.72, -0.18, tint(W, 0.85)); for (const h of [0.62, 0.78, 0.92]) bx(0.38, 0.05, 0.02, 0, h, -0.18, tint(W, 0.9));
  } else if (what === 'bench') { meta('board'); bx(1.4, 0.05, 0.3, 0, 0.44, 0, W); for (const a of [-0.55, 0.55]) bx(0.05, 0.42, 0.26, a, 0.21, 0, tint(W, 0.85)); }
  else if (what === 'shelf') {
    meta('board'); bx(1.2, 0.03, 0.26, 0, 1.5, 0, W); bx(1.2, 0.03, 0.26, 0, 1.1, 0, W); for (const a of [-0.55, 0.55]) bx(0.03, 0.6, 0.26, a, 1.3, 0, tint(W, 0.85));
    meta('glass'); for (let k = 0; k < 6; k++) if (rnd() < 0.7) { const [px, py, pz] = P(-0.5 + k * 0.2, 1.12 + (k > 2 ? 0.4 : 0) + 0.09, 0); b.cyl(0.05, 0.05, 0.18, px, py, pz, rnd() < 0.5 ? [0.36, 0.45, 0.42] : [0.55, 0.5, 0.36], 0, 0, 0, 7); }
  } else if (what === 'trunk') { meta('board'); bx(0.9, 0.45, 0.5, 0, 0.225, 0, [0.4, 0.27, 0.17]); bx(0.92, 0.06, 0.52, 0, 0.47, 0, [0.33, 0.22, 0.14]); meta('iron'); for (const a of [-0.3, 0.3]) bx(0.04, 0.47, 0.52, a, 0.235, 0, C.iron); }
  else if (what === 'stove') {
    meta('iron'); bx(0.9, 0.12, 0.6, 0, 0.72, 0, C.iron); bx(0.85, 0.5, 0.55, 0, 0.42, 0, tint(C.iron, 1.15)); for (const [a, c] of [[-0.38, -0.23], [0.38, -0.23], [-0.38, 0.23], [0.38, 0.23]]) bx(0.05, 0.18, 0.05, a, 0.09, c, C.iron);
    bx(0.4, 0.25, 0.04, 0.15, 0.45, 0.28, tint(C.iron, 0.8));
    if (o.pipeTo) { const [px, , pz] = P(-0.25, 0, -0.15); b.cyl(0.07, 0.07, o.pipeTo - y - 0.78, px, (y + 0.78 + o.pipeTo) / 2, pz, C.iron, 0, 0, 0, 8); }
  } else if (what === 'rocker') {
    meta('board'); bx(0.48, 0.03, 0.45, 0, 0.42, 0, tint(W, 0.9)); for (const a of [-0.22, 0.22]) { bx(0.03, 0.04, 0.75, a, 0.05, 0, tint(W, 0.8), 0.04); bx(0.03, 0.4, 0.03, a, 0.22, 0.18, tint(W, 0.85)); bx(0.03, 0.85, 0.03, a, 0.48, -0.2, tint(W, 0.85), -0.12); }
    for (const h of [0.6, 0.72, 0.84]) bx(0.44, 0.04, 0.02, 0, h, -0.24 - (h - 0.6) * 0.1, tint(W, 0.9), -0.12);
  } else if (what === 'washstand') { meta('board'); bx(0.6, 0.04, 0.4, 0, 0.8, 0, W); for (const [a, c] of [[-0.27, -0.17], [0.27, -0.17], [-0.27, 0.17], [0.27, 0.17]]) bx(0.04, 0.8, 0.04, a, 0.4, c, tint(W, 0.85)); meta('iron'); const [px, py, pz] = P(0, 0.86, 0); b.cyl(0.18, 0.12, 0.1, px, py, pz, [0.75, 0.75, 0.72], 0, 0, 0, 10); }
  else if (what === 'pegs') {
    meta('board'); bx(1.0, 0.08, 0.03, 0, 1.6, 0, tint(W, 0.85));
    meta('cloth'); for (let k = 0; k < 3; k++) if (rnd() < 0.7) bx(0.35, 0.6 + rnd() * 0.3, 0.06, -0.33 + k * 0.33, 1.25, 0.04, C.quilt[Math.floor(rnd() * 4)].map((v) => v * 0.7));
  } else if (what === 'rug') { meta('cloth'); bx(1.4, 0.012, 0.9, 0, 0.006, 0, C.quilt[Math.floor(rnd() * 4)].map((v) => v * 0.85)); }
  else if (what === 'papers') { meta('paper'); for (let k = 0; k < 6; k++) bx(0.32, 0.42, 0.004, -0.8 + (k % 3) * 0.55 + (rnd() - 0.5) * 0.1, 1.1 + Math.floor(k / 3) * 0.48 + (rnd() - 0.5) * 0.06, 0, tint(C.paper, 0.85 + rnd() * 0.2), 0, (rnd() - 0.5) * 0.1); }
  else if (what === 'pew') { meta('board'); bx(2.4, 0.05, 0.38, 0, 0.44, 0, W); bx(2.4, 0.45, 0.03, 0, 0.72, -0.18, tint(W, 0.9)); for (const a of [-1.15, 1.15]) bx(0.05, 0.92, 0.42, a, 0.46, 0, tint(W, 0.85)); }
  else if (what === 'counter') { meta('board'); bx(2.6, 0.95, 0.6, 0, 0.475, 0, tint(W, 0.9)); bx(2.7, 0.05, 0.7, 0, 0.97, 0, tint(W, 1.05)); }
  else if (what === 'barrel') { meta('board'); const [px, py, pz] = P(0, 0.42, 0); b.cyl(0.26, 0.24, 0.84, px, py, pz, [0.42, 0.3, 0.2], 0, 0, 0, 10); }
  else if (what === 'leaves') { meta('cloth'); for (let k = 0; k < 14; k++) { const [px, , pz] = P((rnd() - 0.5) * (o.w || 2), 0, (rnd() - 0.5) * (o.d || 2)); b.box(0.3 + rnd() * 0.4, 0.01, 0.2 + rnd() * 0.3, px, y + 0.008, pz, rnd() < 0.5 ? [0.45, 0.3, 0.14] : [0.35, 0.27, 0.15], 0, rnd() * 3, 0, 0.2); } }
  b.as(null);
}
