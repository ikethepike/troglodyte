import * as THREE from 'three';
import { C, frameWall, doorCasing, gableRoof, gableBoards, stoneUnder, floorFrame, stovepipe, furnish, beam, Tris } from './kit.js';
import { boxWalls, ceiling, wallColliders, PAINT } from './dwellings.js';

// ------------------------------------------------------------------ a country church
// The white church house of these hills, as its own people built it: a plain nave under one steep roof, entered by the
// gable end through a square tower that stands in front of it, the bell up behind the louvres, and over that a shingled
// spire with the cross on it. Three or four tall pointed windows a side, the glass in them coloured a little. In at the
// double doors, through the tower's foot where the bell rope hangs, and up the one aisle between the pews to the altar
// rail; behind it, a step up, the communion table under the cross on the end wall, the pulpit to one side, the
// choir's bench to the other, and the board with the hymn numbers on it.
//   Laid out with its length along x, the front at +x, so that the roof's ridge runs the way every rule for a roof expects
// (structure.js roofs, age.js deform): whoever builds one turns the building, not the rules.
//   It is all members, so it comes down as it would: the shingles go off the spire and leave its hips bare, then the hips;
// a tower whose posts have rotted drops its spire through the nave roof; the nave outlasts it, and then does not.
const V = (x, y, z) => new THREE.Vector3(x, y, z), tint = (c, k) => c.map((v) => Math.min(1, v * k));
const GLASS = [[0.46, 0.36, 0.14], [0.22, 0.34, 0.27], [0.42, 0.2, 0.18], [0.2, 0.28, 0.42]]; // (amber, sage, rose, blue: as cheap cathedral glass was)

// the pointed head of an opening: its width w, sprung at ys; the height of the arch at t from its middle
const RISE = 0.866, arch = (w, t) => { const u = Math.min(w / 2, Math.abs(t)); return Math.sqrt(Math.max(0, w * w - (u + w / 2) ** 2)); };
// fill the corners over an arch, right through the wall, and lay the moulding round it
function pointed(b, f, op, T, col, trim) {
  const w = op.w, ys = op.y1 - w * RISE, n = 6, W = (t, y, o) => f.P(op.c + t, y, o);
  b.member({ mat: 'paint', kind: 'casing', layer: 'outer' }, () => {
    for (const sd of [-1, 1]) {
      const Q = new Tris(), flip = (f.axis === 'x' ? 1 : -1) * f.out * sd < 0;
      for (let k = 0; k < n; k++) {
        const t0 = sd * w / 2 * (1 - k / n), t1 = sd * w / 2 * (1 - (k + 1) / n), y0 = ys + arch(w, t0), y1 = ys + arch(w, t1), Y = op.y1 + 0.01, a = -T / 2 - 0.02, e = T / 2 + 0.02;
        const face = (A, B, D, F) => { if (flip) Q.quad(F, D, B, A, col); else Q.quad(A, B, D, F, col); };
        face(W(t1, y1, e), W(t0, y0, e), W(t0, Y, e), W(t1, Y, e)); face(W(t0, y0, a), W(t1, y1, a), W(t1, Y, a), W(t0, Y, a)); face(W(t0, y0, e), W(t1, y1, e), W(t1, y1, a), W(t0, y0, a));
      }
      b.raw(Q.geo());
      for (let k = 0; k < n; k++) { const t0 = sd * (w / 2 + 0.03) * (1 - k / n), t1 = sd * (w / 2 + 0.03) * (1 - (k + 1) / n); beam(b, W(t0, ys + arch(w + 0.06, t0), T / 2 + 0.035), W(t1, ys + arch(w + 0.06, t1), T / 2 + 0.035), 0.07, 0.09, trim, 0.03); }
    }
  });
}
// a tall pointed window: its frame and bars, and the glass a pane at a time
function lancet(b, f, op, T, col, trim) {
  const rnd = b.rnd, w = op.w, ys = op.y1 - w * RISE, oo = T / 2;
  pointed(b, f, op, T, col, trim);
  b.as({ mat: 'paint', kind: 'casing', layer: 'outer' });
  for (const sd of [-1, 1]) f.boxAt(b, op.c + sd * (w / 2 + 0.05) - 0.05, op.c + sd * (w / 2 + 0.05) + 0.05, op.y0 - 0.04, ys + 0.03, oo, oo + 0.045, trim, 0.04);
  f.boxAt(b, op.c - w / 2 - 0.14, op.c + w / 2 + 0.14, op.y0 - 0.09, op.y0, oo - 0.03, oo + 0.1, trim, 0.04);
  const rows = Math.max(2, Math.round((ys - op.y0) / 0.42)), o0 = oo - 0.07;
  b.member({ mat: 'board', kind: 'sash', salvage: false }, () => {
    for (const sd of [-1, 1]) f.boxAt(b, op.c + sd * (w / 2 - 0.025) - 0.025, op.c + sd * (w / 2 - 0.025) + 0.025, op.y0, ys, o0, o0 + 0.04, trim, 0.03);
    f.boxAt(b, op.c - 0.016, op.c + 0.016, op.y0, op.y1 - 0.05, o0, o0 + 0.035, trim, 0.03);
    for (let r = 0; r <= rows; r++) { const y = op.y0 + (ys - op.y0) * r / rows; f.boxAt(b, op.c - w / 2, op.c + w / 2, y - 0.016, y + 0.016, o0, o0 + 0.035, trim, 0.03); }
  });
  b.as({ mat: 'glass', kind: 'glass' });
  const c0 = Math.floor(rnd() * 4);
  for (let r = 0; r < rows; r++) for (const sd of [-1, 1]) { const y0 = op.y0 + (ys - op.y0) * r / rows, y1 = op.y0 + (ys - op.y0) * (r + 1) / rows; f.boxAt(b, op.c + (sd < 0 ? -w / 2 + 0.02 : 0.01), op.c + (sd < 0 ? -0.01 : w / 2 - 0.02), y0 + 0.01, y1 - 0.01, o0 + 0.012, o0 + 0.02, tint(GLASS[(c0 + (r + (sd > 0 ? 1 : 0)) % 2) % 4], 0.75 + rnd() * 0.4), 0.05); }
  for (const sd of [-1, 1]) f.boxAt(b, op.c + (sd < 0 ? -w / 2 + 0.02 : 0.01), op.c + (sd < 0 ? -0.01 : w / 2 - 0.02), ys + 0.01, op.y1 - 0.02, o0 + 0.012, o0 + 0.02, tint(GLASS[(c0 + 2) % 4], 0.8 + rnd() * 0.3), 0.05);
  b.as(null);
}
// a latin cross standing in a wall's plane (across z) or lying in it: post and arm one piece
function cross(b, meta, x, y, z, h, s, d, col) { b.member(meta, () => { b.box(d, h, s, x, y + h / 2, z, col, 0, 0, 0, 0.04); b.box(d * 0.96, s, h * 0.62, x, y + h * 0.68, z, col, 0, 0, 0, 0.04); }); }

// o: { hl, hw (half its length and width), H (wall height), paint, roofing, decay }
export function churchHouse(b, o = {}) {
  const rnd = b.rnd, HL = o.hl ?? 5, HW = o.hw ?? 3.1, H = o.H ?? 3.5, FY = 0.6, T = 0.1, p = o.pitch ?? 1.05, paint = o.paint ?? PAINT.white, trim = tint(paint, 1.08);
  const x0 = -HL, x1 = HL, yW0 = FY - 0.03, yW1 = FY + H, half = HW + T / 2, yR = yW1 + half * p;
  const tw = o.tw ?? 1.15, tx0 = x1 + 0.1, tx1 = tx0 + tw * 2, tc = (tx0 + tx1) / 2, yT = yR + 0.35, yB = yT + 1.7; // (the tower: its body to over the ridge, then the belfry)
  // --- the nave
  const nW = Math.max(3, Math.round(HL * 2 / 2.7)), win = (c, w = 0.8) => ({ c, w, y0: FY + 0.95, y1: FY + H - 0.3 });
  const side = []; for (let k = 0; k < nW; k++) side.push(win(x0 + HL * 2 * (k + 0.5) / nW));
  const inDoor = { c: 0, w: 1.5, y0: FY, y1: FY + 2.35, door: true };
  const ops = { front: side.map((q) => ({ ...q })), back: side.map((q) => ({ ...q })), left: [win(-HW * 0.55, 0.62), win(HW * 0.55, 0.62)], right: [inDoor] };
  stoneUnder(b, x0, x1, -HW, HW, FY - 0.18); floorFrame(b, x0, x1, -HW, HW, FY, { sill: 0.15 });
  const walls = boxWalls(x0, x1, -HW, HW, ops), inner = tint(PAINT.cream, 1.02);
  for (const W of walls) { frameWall(b, W.f, yW0, yW1, W.ops, { siding: 'clap', paint, inner }); for (const op of W.ops) if (!op.door) lancet(b, W.f, op, T, paint, trim); }
  ceiling(b, x0 + T / 2 + 0.02, x1 - T / 2 - 0.02, -HW + T / 2 + 0.02, HW - T / 2 - 0.02, yW1 - 0.17, { col: inner });
  const R = gableRoof(b, x0 - T / 2, x1 + T / 2, 0, half, yW1, p, { roofing: o.roofing || 'shake', ov: 0.35, gov: 0.12, trimC: trim });
  for (const [x, out] of [[x0, -1], [x1, 1]]) gableBoards(b, x, out, 0, half, yW1, p, { T, paint, inner: false });
  // (a frieze under the eaves)
  b.as({ mat: 'paint', kind: 'trim', layer: 'outer' });
  for (const sd of [-1, 1]) b.box(HL * 2 + 0.1, 0.22, 0.03, 0, yW1 - 0.12, sd * (HW + T / 2 + 0.045), trim, 0, 0, 0, 0.03);
  b.as(null);
  // --- the tower, in two lifts, the upper stood on the lower: what is over the roof can go and leave what is under it
  const door = { c: 0, w: 1.6, y0: FY, y1: FY + 2.35, door: true }, over = { c: 0, w: 0.7, y0: yW1 + 0.45, y1: yW1 + 2.1 };
  stoneUnder(b, tx0, tx1, -tw, tw, FY - 0.18); floorFrame(b, tx0, tx1, -tw, tw, FY, { sill: 0.15 });
  const box = boxWalls(tx0, tx1, -tw, tw, { right: [door] }), low = box.filter((W) => W.k !== 'left'), up = boxWalls(tx0, tx1, -tw, tw, { right: over.y1 < yT - 0.2 ? [over] : [] });
  for (const W of low) frameWall(b, W.f, yW0, yW1, W.ops, { siding: 'clap', paint, inner });
  for (const W of up) frameWall(b, W.f, yW1, yT, W.ops, { siding: 'clap', paint, inner });
  doorCasing(b, low.find((W) => W.k === 'right').f, door, T, { trim });
  for (const op of up.find((W) => W.k === 'right').ops) lancet(b, up.find((W) => W.k === 'right').f, op, T, paint, trim);
  ceiling(b, tx0 + 0.07, tx1 - 0.07, -tw + 0.07, tw - 0.07, yW1 - 0.17, { col: inner });
  // a pediment over the doors
  b.as({ mat: 'paint', kind: 'trim', layer: 'outer' });
  for (const sd of [-1, 1]) beam(b, V(tx1 + T / 2 + 0.1, door.y1 + 0.2, sd * (door.w / 2 + 0.3)), V(tx1 + T / 2 + 0.1, door.y1 + 0.75, 0), 0.16, 0.09, trim, 0.03);
  b.box(0.18, 0.09, door.w + 0.7, tx1 + T / 2 + 0.1, door.y1 + 0.2, 0, trim, 0, 0, 0, 0.03);
  // two leaves, hung from either side
  const cd = tint(paint, 0.62), f0 = low.find((W) => W.k === 'right').f.rot, lw = door.w / 2 + 0.005, open = rnd() < 0.5;
  b.door(tx1 + 0.02, FY, door.w / 2, lw, door.y1 - FY - 0.02, cd, open, f0);
  b.door(tx1 + 0.02, FY, -door.w / 2, lw, door.y1 - FY - 0.02, cd, rnd() < 0.3, f0 + Math.PI, 1.35);
  // --- the belfry: four posts, the louvres between them, a cornice
  const g0 = b.group; b.group = 'tower'; // (all of it over the tower's plate one assembly: structure.js rack)
  const bs = tw - 0.02, Q4 = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  b.as({ mat: 'paint', kind: 'trim', layer: 'outer' }); b.box(tw * 2 + 0.44, 0.1, tw * 2 + 0.44, tc, yT + 0.05, 0, trim, 0, 0, 0, 0.03);
  b.as({ mat: 'hewn', kind: 'post' }); for (const [a, c] of Q4) b.box(0.2, yB - yT - 0.1, 0.2, tc + a * (bs - 0.1), (yT + 0.1 + yB) / 2, c * (bs - 0.1), tint(paint, 0.96), 0, 0, 0, 0.04);
  for (const [ax, sd] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]]) {
    b.as({ mat: 'paint', kind: 'louver', layer: 'outer' });
    for (let y = yT + 0.24; y < yB - 0.12; y += 0.17) { if (ax === 'z') b.box(bs * 2 - 0.4, 0.022, 0.2, tc, y, sd * (bs - 0.08), tint(trim, 0.84), sd * 0.62, 0, 0, 0.03); else b.box(0.2, 0.022, bs * 2 - 0.4, tc + sd * (bs - 0.08), y, 0, tint(trim, 0.84), 0, 0, -sd * 0.62, 0.03); }
  }
  b.as({ mat: 'hewn', kind: 'beam' }); b.box(bs * 2, 0.16, 0.16, tc, yB - 0.2, 0, C.hewn); // (what the bell hangs from)
  b.as({ mat: 'iron', kind: 'bell', fill: 0.15, layer: 'content' }); b.cyl(0.13, 0.36, 0.5, tc, yB - 0.53, 0, [0.38, 0.29, 0.16], 0, 0, 0, 12);
  b.as({ mat: 'board', kind: 'plate' }); for (const sd of [-1, 1]) { b.box(bs * 2 + 0.1, 0.16, 0.14, tc, yB + 0.02, sd * (bs - 0.1), C.frame); b.box(0.14, 0.16, bs * 2 + 0.1, tc + sd * (bs - 0.1), yB + 0.02, 0, C.frame); }
  b.as({ mat: 'paint', kind: 'trim', layer: 'outer' }); b.box(tw * 2 + 0.6, 0.12, tw * 2 + 0.6, tc, yB + 0.15, 0, trim, 0, 0, 0, 0.03);
  // --- the spire: a mast, four hips to the top of it, and the shingles over them in courses, flared out at the foot
  const sH = o.spire ?? 4.6 + rnd() * 1.1, s0 = tw + 0.34, yS = yB + 0.2, wide = (t) => s0 * 0.84 * (1 - t) + s0 * 0.16 * (1 - t) ** 7 + 0.05;
  b.as({ mat: 'hewn', kind: 'tower' }); b.box(0.12, sH + 0.1, 0.12, tc, yS + sH / 2 + 0.05, 0, C.hewn);
  for (const [a, c] of Q4) beam(b, V(tc + a * (wide(0) - 0.2), yS, c * (wide(0) - 0.2)), V(tc + a * 0.05, yS + sH - 0.1, c * 0.05), 0.09, 0.1, C.hewn, 0.05);
  const nc = 15, sc = o.spireC || (rnd() < 0.6 ? C.shake : C.tin), mat = sc === C.tin ? 'tin' : 'shake';
  for (let k = 0; k < nc; k++) {
    const t0 = k / nc, t1 = Math.min(1, (k + 1.22) / nc), a0 = wide(t0) + 0.02, a1 = wide(t1), y0 = yS + sH * t0, y1 = yS + sH * t1;
    for (let s = 0; s < 4; s++) b.member({ mat, kind: 'spire', layer: 'outer' }, () => {
      const Q = new Tris(), cs = Math.cos(s * Math.PI / 2), sn = Math.sin(s * Math.PI / 2), P = (u, y, r) => V(tc + u * cs + r * sn, y, r * cs - u * sn), n = mat === 'tin' ? 1 : Math.max(1, Math.round(a0 / 0.12));
      for (let i = 0; i < n; i++) {
        const u0 = -1 + 2 * i / n, u1 = -1 + 2 * (i + 1) / n, col = tint(sc, 0.82 + rnd() * 0.34), j = mat === 'tin' ? 0 : rnd() * 0.03, A = P(u0 * a0, y0 - j, a0 + 0.02), B = P(u1 * a0, y0 - j, a0 + 0.02), D = P(u1 * a1, y1, a1), E = P(u0 * a1, y1, a1);
        Q.quad(A, B, D, E, col); Q.quad(P(u1 * a0, y0 - j, a0 - 0.02), P(u0 * a0, y0 - j, a0 - 0.02), P(u0 * a1, y1, a1 - 0.03), P(u1 * a1, y1, a1 - 0.03), tint(col, 0.6)); Q.quad(P(u0 * a0, y0 - j, a0 - 0.02), P(u1 * a0, y0 - j, a0 - 0.02), B, A, tint(col, 0.75));
      }
      b.raw(Q.geo());
    });
  }
  b.as(null);
  cross(b, { mat: 'iron', kind: 'cross' }, tc, yS + sH - 0.12, 0, 1.25, 0.085, 0.07, [0.62, 0.6, 0.55]);
  b.group = g0;
  // --- steps up to the doors
  const [wx, wz] = b.w(tx1 + 0.8, 0), gd = Math.min(FY - 0.2, b.groundY(wx, wz) - b.y), ns = Math.min(5, Math.max(1, Math.ceil((FY - gd) / 0.2) - 1));
  b.as({ mat: 'stone', kind: 'step', anchor: true });
  for (let k = 0; k < ns; k++) { const y = FY - (k + 1) * (FY - gd) / (ns + 1), x = tx1 + 0.1 + (k + 0.5) * 0.34; b.box(0.36, y - gd + 0.3, 2.2, x, (y + gd - 0.3) / 2, 0, tint(C.stone[k % 5], 0.95), 0, 0, 0, 0.06); b.floor(x, 0, 0.18, 1.1, y); }
  b.as(null);
  // --- inside. The chancel: a step up, a rail across it with a way through, and what stands behind
  const cx = x0 + 2.15, cy = FY + 0.2, inW = HW - 0.12, F = (w, x, z, r, oo) => furnish(b, w, x, FY, z, r, oo), W = C.board, put = (kind, mat2 = 'board') => b.as({ mat: mat2, kind, layer: 'content' });
  put('dais'); b.box(cx - x0 - 0.1, 0.2, inW * 2, (x0 + 0.1 + cx) / 2, FY + 0.1, 0, tint(C.floor, 0.95)); b.floor((x0 + cx) / 2, 0, (cx - x0) / 2, inW, cy);
  put('rail'); for (const sd of [-1, 1]) { const za = 0.6, zb = inW - 0.1; b.box(0.09, 0.07, zb - za, cx - 0.15, cy + 0.72, sd * (za + zb) / 2, tint(W, 0.85)); for (let z = za; z <= zb + 0.01; z += (zb - za) / 6) b.box(0.05, 0.7, 0.05, cx - 0.15, cy + 0.35, sd * z, tint(W, 0.95)); }
  put('altar'); b.box(0.62, 0.06, 1.7, x0 + 0.85, cy + 0.86, 0, tint(W, 0.9)); b.box(0.5, 0.83, 1.5, x0 + 0.85, cy + 0.415, 0, tint(W, 0.75)); b.box(0.02, 0.4, 1.1, x0 + 1.11, cy + 0.45, 0, tint(W, 1.05));
  put('altar', 'cloth'); b.box(0.66, 0.012, 0.6, x0 + 0.85, cy + 0.897, 0, [0.72, 0.69, 0.6]); b.box(0.012, 0.34, 0.6, x0 + 1.185, cy + 0.73, 0, [0.7, 0.67, 0.58]);
  cross(b, { mat: 'board', kind: 'cross', layer: 'content' }, x0 + T / 2 + 0.06, FY + 1.55, 0, 1.55, 0.13, 0.06, tint(C.sill, 0.85));
  put('pulpit'); b.box(0.55, 1.05, 0.7, cx - 0.62, cy + 0.525, -1.25, tint(W, 0.8)); b.box(0.5, 0.04, 0.8, cx - 0.62, cy + 1.1, -1.25, tint(W, 1.0), 0, 0, 0.25); b.box(0.02, 0.6, 0.42, cx - 0.34, cy + 0.55, -1.25, tint(W, 1.05));
  b.collideBox(cx - 0.62, -1.25, 0.28, 0.36, 0, b.y - 1, b.y + cy + 1.1); b.collideBox(x0 + 0.85, 0, 0.3, 0.85, 0, b.y - 1, b.y + cy + 0.9);
  F('bench', x0 + 1.2, HW - 0.5, Math.PI);
  { // the hymn board
    const z = HW - 0.075, x = cx + 0.12; put('board'); b.box(0.55, 0.78, 0.03, x, FY + 1.75, z, tint(C.sill, 0.8)); put('board', 'paper');
    for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) b.box(0.1, 0.15, 0.006, x - 0.14 + k * 0.14, FY + 1.95 - r * 0.21, z - 0.02, [0.74, 0.71, 0.62]);
  }
  // the pews, either side of the aisle, and looking at the front: a few out of line by now, one or two over
  const pw = (inW - 0.62), zc = 0.55 + pw / 2, np = Math.floor((x1 - 1.0 - (cx + 1.0)) / 0.98) + 1;
  for (let k = 0; k < np; k++) for (const sd of [-1, 1]) {
    const x = cx + 1.0 + k * 0.98; if (sd > 0 && Math.abs(x - 0.6) < 0.75) continue; // (the stove's place)
    const skew = rnd() < 0.3 ? (rnd() - 0.5) * 0.25 : 0; b.as({ mat: 'board', kind: 'pew', layer: 'content', salvage: true });
    const at = (w, h, d, lx, ly, lz, col, rz = 0) => { const c = Math.cos(skew), s = Math.sin(skew); b.box(w, h, d, x + lx * c + lz * s, FY + ly, sd * zc - lx * s + lz * c, col, 0, skew, rz, 0.06); };
    at(0.4, 0.045, pw, 0, 0.44, 0, tint(W, 0.95)); at(0.03, 0.5, pw, 0.21, 0.7, 0, tint(W, 0.88), -0.12); for (const e of [-1, 1]) at(0.5, 0.94, 0.05, 0.02, 0.47, e * (pw / 2 - 0.02), tint(W, 0.8)); b.as(null);
    b.collideBox(x, sd * zc, 0.2, pw / 2, skew, b.y - 1, b.y + FY + 0.5);
  }
  furnish(b, 'stove', 0.6, FY, HW - 0.75, Math.PI, { pipeTo: yW1 - 0.2 }); { const pz = HW - 0.6; stovepipe(b, 0.85, pz, yW1 - 0.25, R.top(pz) + 1.5); } b.collideBox(0.6, HW - 0.75, 0.45, 0.3, 0, b.y - 1, b.y + FY + 0.8);
  if ((o.decay ?? 0) > 0.4) F('leaves', 0, 0, 0, { w: HL * 1.4, d: HW * 1.2 });
  put('rope', 'cloth'); b.cyl(0.014, 0.014, H - 1.35, tc, yW1 - 0.18 - (H - 1.35) / 2, tw * 0.5, [0.5, 0.42, 0.28], 0, 0, 0, 5); b.as(null);
  // --- what you walk on and in, and bump into
  b.floor(0, 0, HL, HW, FY); b.floor(tc, 0, tw + 0.1, tw, FY);
  b.indoor(0, 0, HL - T / 2 - 0.05, HW - T / 2 - 0.05); b.indoor(tc, 0, tw - 0.1, tw - 0.1);
  wallColliders(b, walls, T, b.y - 1, b.y + yW1 + 0.3); wallColliders(b, low, T, b.y - 1, b.y + yW1);
  return { FY, top: yW1, HL, HW, x1: tx1, height: yS + sH + 1.1, loot: [cx - 1.05, cy + 0.6, -1.25], sleep: [cx + 1.0 + Math.floor(np / 2) * 0.98, FY + 0.5, -zc], rope: [tc, FY + 1.3, tw * 0.5] };
}
