import * as THREE from 'three';
import { stash } from './stash.js';
import { C, frameWall, windowUnit, doorCasing, hangDoor, gableRoof, gableBoards, brickFlue, stonePier, stoneUnder, floorFrame, furnish, beam } from './kit.js';
import { boxWalls, wallColliders, ceiling, partition } from './dwellings.js';

// The depot at the end of it: a combination station, as the small roads built them by the hundred. One long frame
// building on a stone wall beside the track, the waiting room at one end, freight at the other and the agent's office
// between, its bay standing out so he can see down the line both ways; buff board and batten over a brown wainscot. One
// roof covers it all and runs out two metres over the platform on brackets. You can go in.
// Local frame: x along the track, +z toward it (the near rail about z = 8.8). Returns what the game needs to know.
const V = (x, y, z) => new THREE.Vector3(x, y, z), tint = (c, k) => c.map((v) => Math.min(1, v * k));
const BUFF = [0.68, 0.56, 0.37], BROWN = [0.4, 0.26, 0.16], TRIM = [0.35, 0.21, 0.13], SHINGLE = [0.31, 0.26, 0.22], IRON = [0.2, 0.19, 0.18], PLANK = [0.45, 0.37, 0.28], CREAM = [0.86, 0.83, 0.75], RED = [0.62, 0.15, 0.1];
export function depot(b) {
  const rnd = b.rnd, X = 6, Z = 3, FY = 0.55, H = 3.2, TOP = FY + H, T = 0.1, P = 0.5, PY = 0.4, OV = 1.9, half = Z + T / 2;
  const under = (z) => TOP + (half - Math.abs(z)) * P - 0.16; // (the underside of the rafters over z)
  // ---- the walls: doors and windows
  const D = (c, w, h = 2.05) => ({ c, w, y0: FY, y1: FY + h, door: true }), N = (c, w = 0.85) => ({ c, w, y0: FY + 1.1, y1: FY + 2.5 });
  const bay = { c: 0, w: 2.4, y0: FY, y1: FY + 2.45, gap: true };
  const ops = { front: [D(-3.6, 1.05), N(-2.05, 0.8), bay, D(3.9, 1.7, 2.2)], back: [N(-4.4), N(-2.4), N(0), D(4.0, 1.5, 2.2)], left: [N(-1.4), N(1.4)], right: [N(0)] };
  stoneUnder(b, -X, X, -Z, Z, FY - 0.18); floorFrame(b, -X, X, -Z, Z, FY, { sill: 0.15 });
  const walls = boxWalls(-X, X, -Z, Z, ops);
  for (const W of walls) {
    frameWall(b, W.f, FY - 0.03, TOP, W.ops, { siding: 'batten', paint: BUFF, inner: [0.62, 0.6, 0.5] });
    // the wainscot over the foot of it, lapped, and the belt rail that sheds the rain off it; the frieze under the eaves
    const cuts = W.ops.filter((o) => o.door || o.gap).map((o) => [o.c - o.w / 2 - 0.1, o.c + o.w / 2 + 0.1]).sort((p, q) => p[0] - q[0]), runs = []; let t = W.f.a0 - 0.12;
    for (const [c0, c1] of cuts) { runs.push([t, c0]); t = c1; } runs.push([t, W.f.a1 + 0.12]);
    b.as({ mat: 'paint', kind: 'trim', layer: 'outer' });
    for (const [a, e] of runs) {
      for (let k = 0; k < 6; k++) W.f.boxAt(b, a, e, FY - 0.08 + k * 0.17, FY + 0.1 + k * 0.17, T / 2 + 0.042, T / 2 + 0.062 + (k % 2) * 0.006, tint(BROWN, 0.92 + rnd() * 0.16), 0.05);
      W.f.boxAt(b, a, e, FY + 0.94, FY + 1.02, T / 2 + 0.02, T / 2 + 0.11, TRIM, 0.04);
    }
    W.f.boxAt(b, W.f.a0 - 0.12, W.f.a1 + 0.12, TOP - 0.24, TOP - 0.02, T / 2 + 0.042, T / 2 + 0.07, TRIM, 0.04);
    for (const e of [W.f.a0 - 0.06, W.f.a1 + 0.06]) W.f.boxAt(b, e - 0.07, e + 0.07, FY - 0.1, TOP, T / 2 + 0.04, T / 2 + 0.085, TRIM, 0.04);
    b.as(null);
    for (const o of W.ops) {
      if (o.gap) continue;
      if (o.door) { doorCasing(b, W.f, o, T, { trim: TRIM }); hangDoor(b, W.f, o, { col: [0.33, 0.21, 0.13], open: o.c === -3.6 }); } else windowUnit(b, W.f, o, T, { trim: TRIM, rows: 2, cols: 2 });
    }
  }
  wallColliders(b, walls, T, b.y - 1, b.y + TOP + 0.3);
  // ---- the bay: three sides of a hexagon, windows all round over a wainscot, under the main roof
  {
    const zF = Z + 0.95, xF = 0.72, xB = 1.24, y1 = under(zF) - 0.02;
    const faces = [[V(-xF, 0, zF), V(xF, 0, zF)], [V(xF, 0, zF), V(xB, 0, Z + 0.06)], [V(-xB, 0, Z + 0.06), V(-xF, 0, zF)]];
    for (const [a, e] of faces) {
      const L = a.distanceTo(e), ry = -Math.atan2(e.z - a.z, e.x - a.x), mx = (a.x + e.x) / 2, mz = (a.z + e.z) / 2, sn = Math.sin(ry), cs = Math.cos(ry);
      const put = (w, h, d, t, y, o, col, v = 0.05) => b.box(w, h, d, mx + cs * t + sn * o, y, mz - sn * t + cs * o, col, 0, ry, 0, v); // (t along the face, o out from it)
      b.as({ mat: 'board', kind: 'stud' }); for (const s of [-1, 1]) put(0.09, y1 - FY + 0.03, 0.09, s * (L / 2 - 0.03), (FY + y1) / 2 - 0.015, 0, TRIM);
      b.as({ mat: 'paint', kind: 'siding', layer: 'outer' });
      for (let k = 0; k < 6; k++) put(L, 0.18, 0.024, 0, FY + 0.01 + k * 0.17, 0.05 + (k % 2) * 0.006, tint(BROWN, 0.92 + rnd() * 0.16));
      put(L + 0.05, 0.08, 0.13, 0, FY + 0.98, 0.05, TRIM); put(L, y1 - FY - 2.5, 0.05, 0, (FY + 2.5 + y1) / 2, 0.02, BUFF); put(L + 0.02, 0.09, 0.09, 0, FY + 2.5, 0.03, TRIM);
      b.as({ mat: 'board', kind: 'sheathing', layer: 'inner' }); put(L - 0.06, 1.0, 0.02, 0, FY + 0.48, -0.03, [0.62, 0.6, 0.5]);
      b.member({ mat: 'board', kind: 'sash' }, () => {
        for (const s of [-1, 1]) put(0.05, 1.46, 0.035, s * (L / 2 - 0.1), FY + 1.74, 0.01, CREAM); for (const y of [1.04, 1.74, 2.44]) put(L - 0.16, 0.05, 0.035, 0, FY + y, 0.01, CREAM); put(0.028, 1.4, 0.028, 0, FY + 1.74, 0.01, CREAM);
      });
      b.as({ mat: 'glass', kind: 'glass' }); put(L - 0.2, 1.4, 0.008, 0, FY + 1.74, 0.005, C.glass, 0.02); b.as(null);
      const [cx, cz] = [mx, mz]; b.collideBox(cx, cz, L / 2, 0.08, ry, b.y - 1, b.y + y1);
    }
    b.as({ mat: 'board', kind: 'floor' }); for (let k = 0; k < 5; k++) { const z = Z + 0.05 + (k + 0.5) * 0.18, w = 2 * (xB - (xB - xF) * (k + 0.8) / 5); b.box(w, 0.03, 0.184, 0, FY - 0.015, z, tint(C.floor, 0.95 + rnd() * 0.1), 0, 0, 0, 0.04); }
    b.as({ mat: 'board', kind: 'joist' }); for (const x of [-0.65, 0, 0.65]) b.box(0.08, 0.15, 1.0, x, FY - 0.105, Z + 0.47, C.frame);
    b.as({ mat: 'board', kind: 'ceiling', layer: 'inner' }); b.box(2 * xF + 0.5, 0.025, 0.9, 0, y1 + 0.005, Z + 0.5, BUFF); b.as(null);
    for (const x of [-xF + 0.05, xF - 0.05]) stonePier(b, x, zF - 0.12, FY - 0.18, 0.34);
    b.floor(0, Z + 0.45, 0.95, 0.5, FY);
  }
  // ---- the roof, and the brackets that carry it out over the platform
  const R = gableRoof(b, -X - T / 2, X + T / 2, 0, half, TOP, P, { roofing: 'shake', roofC: SHINGLE, trimC: TRIM, ov: OV, gov: 0.95 });
  for (const [x, out] of [[-X, -1], [X, 1]]) gableBoards(b, x, out, 0, half, TOP, P, { T, paint: BUFF, inner: false });
  b.as({ mat: 'paint', kind: 'bracket' });
  for (const sd of [-1, 1]) {
    const zP = Z + 1.25, yP = under(zP) - 0.08; // the purlin along under the rafters, out over the platform
    b.box(2 * X + 1.7, 0.16, 0.12, 0, yP, sd * zP, TRIM, 0, 0, 0, 0.04);
    for (const x of sd > 0 ? [-5.85, -4.55, -2.72, -1.42, 1.42, 2.75, 5.05, 5.85] : [-5.85, -3.4, -1.2, 1.2, 2.95, 5.05, 5.85]) {
      const w = Z + T / 2 + 0.07;
      b.box(0.11, 1.35, 0.1, x, yP - 0.62, sd * (w + 0.03), TRIM, 0, 0, 0, 0.04);                            // against the wall
      b.box(0.1, 0.11, zP + 0.14 - w, x, yP - 0.135, sd * (w + zP + 0.14) / 2, TRIM, 0, 0, 0, 0.04);              // the arm under the purlin
      const a = V(x, yP - 1.2, sd * (w + 0.07)), m = V(x, yP - 0.72, sd * (w + 0.36)), e = V(x, yP - 0.18, sd * (zP - 0.06)); // the strut, bowed
      beam(b, a, m, 0.085, 0.1, TRIM, 0.04); beam(b, m.clone().lerp(a, 0.04), e, 0.085, 0.1, TRIM, 0.04);
    }
  }
  b.as(null);
  brickFlue(b, -1.75, -0.9, TOP - 0.1, R.yR + 0.95);
  b.as({ mat: 'stone', kind: 'chimney' }); b.box(0.68, 0.1, 0.68, -1.75, R.yR + 0.98, -0.9, [0.34, 0.3, 0.27]); b.as(null);
  // ---- inside: waiting room | office | freight
  const zi = Z - T / 2 - 0.02;
  partition(b, 'z', -1.45, -zi, zi, FY, TOP - 0.17, [{ c: -1.6, w: 0.9, y0: FY, y1: FY + 2.0 }, { c: 1.0, w: 0.9, y0: FY + 1.05, y1: FY + 1.95, shut: true }]);
  partition(b, 'z', 1.6, -zi, zi, FY, TOP - 0.17, { c: -1.6, w: 0.95, y0: FY, y1: FY + 2.05 });
  ceiling(b, -X + 0.07, X - 0.07, -zi, zi, TOP - 0.17, { col: [0.6, 0.57, 0.46] });
  b.as({ mat: 'board', kind: 'counter', layer: 'content' }); b.box(0.5, 0.05, 1.1, -1.45, FY + 1.03, 1.0, tint(C.board, 0.8)); // the ticket window's shelf
  b.as({ mat: 'iron', kind: 'grille', layer: 'content' }); for (let k = 0; k < 6; k++) b.box(0.014, 0.88, 0.014, -1.45, FY + 1.5, 0.62 + k * 0.15, IRON); b.as(null);
  furnish(b, 'pew', -4.5, FY, -zi + 0.32, 0); furnish(b, 'pew', -X + 0.4, FY, 0.6, Math.PI / 2);
  furnish(b, 'stove', -1.98, FY, -0.75, Math.PI, { pipeTo: TOP - 0.1 });
  furnish(b, 'table', 0, FY, Z + 0.15, 0); furnish(b, 'chair', 0, FY, 2.3, Math.PI); furnish(b, 'shelf', 0.85, FY, -zi + 0.1, 0);
  b.as({ mat: 'iron', kind: 'key', layer: 'content' }); b.box(0.16, 0.04, 0.1, -0.2, FY + 0.785, Z + 0.1, [0.55, 0.42, 0.2]); b.box(0.1, 0.12, 0.08, 0.15, FY + 0.825, Z + 0.2, IRON); // the key and the sounder
  b.as({ mat: 'paper', kind: 'papers', layer: 'content' }); b.box(0.22, 0.02, 0.3, 0.42, FY + 0.775, Z + 0.05, C.paper, 0, 0.2, 0); b.as(null);
  for (const [x, z] of [[5.5, -2.4], [5.55, -1.8], [2.1, 2.5]]) furnish(b, 'barrel', x, FY, z, 0);
  furnish(b, 'stand', 1.87, FY, 1.52, Math.PI / 2); // (of as many pieces as the trunk that was here in old saves; the trunk is made last)
  b.as({ mat: 'board', kind: 'crate', layer: 'content' });
  for (const [w, h, d, x, y, z, r] of [[0.9, 0.7, 0.7, 5.4, 0, 0.5, 0.06], [0.7, 0.55, 0.6, 5.42, 0.7, 0.45, -0.12], [0.8, 0.6, 0.6, 5.45, 0, 1.4, 0]]) crate(b, w, h, d, x, FY + y, z, r);
  b.as(null);
  b.floor(0, 0, X, Z, FY);
  b.indoor(-3.75, 0, 2.15, Z - 0.15); b.indoor(0.07, 0, 1.4, Z - 0.15); b.indoor(3.85, 0, 2.05, Z - 0.15);
  b.collideBox(-4.5, -zi + 0.32, 1.2, 0.2, 0, b.y, b.y + FY + 0.5); b.collideBox(-X + 0.4, 0.6, 0.2, 1.2, 0, b.y, b.y + FY + 0.5); b.collideBox(-1.98, -0.75, 0.3, 0.3, 0, b.y, b.y + FY + 1.2);
  b.collideBox(0, Z + 0.15, 0.65, 0.4, 0, b.y, b.y + FY + 0.78); b.collideBox(5.42, 0.9, 0.45, 0.85, 0, b.y, b.y + FY + 1.2);
  // ---- the platform: planks across on sills, a kerb timber along the track, a ramp down at each end
  const Z0 = Z + T / 2 + 0.2, Z1 = 7.75, L = 13;
  b.as({ mat: 'hewn', kind: 'sill', anchor: true }); for (const z of [Z0 + 0.35, (Z0 + Z1) / 2, Z1 - 0.3]) b.box(2 * L, 0.24, 0.2, 0, PY - 0.17, z, C.sill, 0, 0, 0, 0.06);
  b.box(2 * L + 0.1, 0.62, 0.24, 0, PY - 0.3, Z1 + 0.1, [0.31, 0.25, 0.2], 0, 0, 0, 0.06);
  b.as({ mat: 'board', kind: 'floor' });
  const inBay = (x) => (Math.abs(x) < 0.85 ? Z + 1.12 : Math.abs(x) < 1.4 ? Z + 1.12 - (Math.abs(x) - 0.85) * 1.6 : Math.abs(x) < X + 0.2 ? Z0 : Z - 2.2); // (round the ends of the building too)
  for (let x = -L + 0.1; x < L; x += 0.206) { const a = inBay(x), col = tint(rnd() < 0.12 ? [0.36, 0.29, 0.22] : PLANK, 0.88 + rnd() * 0.2); b.box(0.198, 0.05, Z1 - a, x, PY - 0.025, (a + Z1) / 2, col, 0, 0, 0, 0.08); }
  b.as({ mat: 'hewn', kind: 'sill', anchor: true }); for (const s of [-1, 1]) b.box(L - X - 0.2, 0.24, 0.2, s * (L + X + 0.2) / 2, PY - 0.17, Z - 1.9, C.sill); b.as(null);
  b.floor(0, (Z0 - 0.15 + Z1) / 2, L, (Z1 - Z0 + 0.15) / 2, PY); for (const s of [-1, 1]) b.floor(s * (L + X + 0.1) / 2, (Z - 2.2 + Z0) / 2, (L - X - 0.1) / 2, (Z0 - Z + 2.2) / 2, PY);
  for (const s of [-1, 1]) {
    b.as({ mat: 'board', kind: 'floor', anchor: true }); for (let k = 0; k < 9; k++) b.box(0.22, 0.05, 2.4, s * (L + 0.12 + k * 0.215), PY - 0.04 - k * 0.045, 5.8, tint(PLANK, 0.85 + rnd() * 0.2), 0, 0, -s * 0.2, 0.08);
    for (let k = 0; k < 3; k++) b.floor(s * (L + 0.3 + k * 0.6), 5.8, 0.32, 1.2, PY - 0.08 - k * 0.12);
  }
  b.as(null);
  // ---- on it: benches by the wall, the baggage truck with its crates, milk cans, the lamp at the waiting-room door
  for (const x of [-5.2, 2.1]) bench(b, x, PY, Z + 0.52, 1.1);
  truck(b, -9.2, PY, 5.3, 0.14); b.collideBox(-9.2, 5.3, 1.2, 0.55, 0.14, b.y, b.y + PY + 1.2);
  for (let k = 0; k < 5; k++) can(b, 7.4 + (k % 3) * 0.42, PY, 4.3 + Math.floor(k / 3) * 0.42 + (k % 3) * 0.05); b.collideBox(7.8, 4.5, 0.62, 0.42, 0, b.y, b.y + PY + 0.7);
  b.member({ mat: 'iron', kind: 'lamp' }, () => { b.box(0.12, 0.3, 0.04, -4.32, FY + 2.36, Z + 0.1, IRON); b.box(0.035, 0.035, 0.5, -4.32, FY + 2.42, Z + 0.32, IRON); b.box(0.02, 0.3, 0.02, -4.32, FY + 2.28, Z + 0.14, IRON, 0.7);
  b.cyl(0.03, 0.12, 0.1, -4.32, FY + 2.32, Z + 0.52, IRON, 0, 0, 0, 8); b.cyl(0.09, 0.06, 0.2, -4.32, FY + 2.17, Z + 0.52, [0.98, 0.82, 0.45], 0, 0, 0, 8); b.cyl(0.075, 0.075, 0.04, -4.32, FY + 2.05, Z + 0.52, IRON, 0, 0, 0, 8); });
  signal(b, 2.15, PY, Z + 2.55); b.collideCircle(2.15, Z + 2.55, 0.16);
  stash(b, 'trunk', 2.02, FY, 0.7, Math.PI / 2);
  return { FY, PY, X, Z, TOP, R, T, lamp: V(-4.32, FY + 2.17, Z + 0.6), flue: V(-1.75, R.yR + 1.1, -0.9), sign: TOP + 0.62, stand: V(-7.6, PY, Z + 1.2) };
}
function crate(b, w, h, d, x, y, z, r) {
  const c = [0.5, 0.4, 0.28], cs = Math.cos(r), sn = Math.sin(r), put = (ww, hh, dd, lx, ly, lz, k) => b.box(ww, hh, dd, x + lx * cs + lz * sn, y + ly, z - lx * sn + lz * cs, tint(c, k), 0, r, 0, 0.06);
  b.member({ mat: 'board', kind: 'crate', layer: 'content' }, () => { put(w - 0.04, h - 0.02, d - 0.04, 0, h / 2, 0, 0.8); for (const s of [-1, 1]) { for (const t of [-1, 1]) put(0.07, h, 0.025, t * (w / 2 - 0.035), h / 2, s * (d / 2 - 0.01), 1.1); for (const v of [0.05, h - 0.05]) put(w, 0.08, 0.025, 0, v, s * (d / 2 - 0.005), 1); } });
}
function bench(b, x, y, z, w) {
  b.member({ mat: 'board', kind: 'bench', layer: 'content' }, () => {
    for (let k = 0; k < 4; k++) b.box(w, 0.025, 0.095, x, y + 0.44, z - 0.15 + k * 0.105, tint(C.board, 0.95 + (k % 2) * 0.1)); for (let k = 0; k < 3; k++) b.box(w, 0.095, 0.022, x, y + 0.56 + k * 0.115, z - 0.21 - k * 0.018, tint(C.board, 0.95 + (k % 2) * 0.1), -0.15);
    for (const s of [-1, 1]) { const u = x + s * (w / 2 - 0.12); b.box(0.045, 0.44, 0.045, u, y + 0.21, z + 0.16, IRON); b.box(0.045, 0.88, 0.045, u, y + 0.43, z - 0.21, IRON, -0.08); b.box(0.045, 0.04, 0.42, u, y + 0.41, z - 0.02, IRON); }
  });
}
function truck(b, x, y, z, r) {
  const cs = Math.cos(r), sn = Math.sin(r), at = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs], put = (w, h, d, lx, ly, lz, c, rx = 0, rz = 0) => { const [px, pz] = at(lx, lz); b.box(w, h, d, px, y + ly, pz, c, rx, r, rz, 0.08); };
  b.member({ mat: 'board', kind: 'truck', layer: 'content' }, () => {
    for (let k = 0; k < 7; k++) put(0.3, 0.04, 0.95, -0.93 + k * 0.31, 0.74, 0, tint([0.44, 0.35, 0.25], 0.9 + (k % 3) * 0.08)); for (const s of [-1, 1]) put(2.2, 0.1, 0.07, 0, 0.67, s * 0.36, [0.36, 0.2, 0.13]);
    for (const e of [-1, 1]) { for (const s of [-0.4, 0, 0.4]) put(0.05, 0.6, 0.05, e * 1.06, 1.0, s, [0.36, 0.2, 0.13]); for (const h of [1.02, 1.26]) put(0.03, 0.07, 0.95, e * 1.06, h, 0, [0.36, 0.2, 0.13]); }
    put(1.0, 0.045, 0.045, 1.5, 0.4, 0, [0.36, 0.2, 0.13], 0, 0.25); put(0.04, 0.04, 0.34, 1.97, 0.52, 0, IRON);
  });
  b.member({ mat: 'iron', kind: 'truck', layer: 'content' }, () => {
    for (const wx of [-0.72, 0.72]) { put(0.05, 0.05, 1.0, wx, 0.36, 0, IRON); put(0.09, 0.26, 0.6, wx, 0.52, 0, [0.3, 0.18, 0.12]);
      for (const s of [-1, 1]) { const [px, pz] = at(wx, s * 0.5), g = new THREE.TorusGeometry(0.33, 0.028, 5, 18), m = new THREE.Matrix4().makeRotationY(r).setPosition(px, y + 0.36, pz); b.geom(g, IRON, m, 0.05); b.geom(new THREE.CylinderGeometry(0.06, 0.06, 0.09, 8).rotateX(Math.PI / 2), IRON, m, 0.05); for (let k = 0; k < 4; k++) b.geom(new THREE.BoxGeometry(0.64, 0.032, 0.03).rotateZ(k * Math.PI / 4), [0.36, 0.2, 0.13], m, 0.05); } }
  });
  { const [px, pz] = at(-0.5, 0); crate(b, 0.8, 0.55, 0.6, px, y + 0.76, pz, r + 0.1); } { const [px, pz] = at(0.4, 0.05); crate(b, 0.6, 0.42, 0.5, px, y + 0.76, pz, r - 0.2); }
}
function can(b, x, y, z) {
  const c = [0.66, 0.67, 0.66];
  b.member({ mat: 'iron', kind: 'can', layer: 'content' }, () => { b.cyl(0.165, 0.175, 0.44, x, y + 0.22, z, c, 0, 0, 0, 12); b.cyl(0.095, 0.165, 0.12, x, y + 0.5, z, c, 0, 0, 0, 12); b.cyl(0.095, 0.095, 0.07, x, y + 0.59, z, c, 0, 0, 0, 12); b.cyl(0.115, 0.1, 0.05, x, y + 0.64, z, tint(c, 0.8), 0, 0, 0, 12); for (const s of [-1, 1]) b.box(0.02, 0.12, 0.05, x + s * 0.15, y + 0.52, z, tint(c, 0.7)); });
}
// the train-order board: an iron mast at the platform's edge clear of the eaves, an arm for each way, their lamp between
function signal(b, x, y, z) {
  b.as({ mat: 'iron', kind: 'post', anchor: true }); b.box(0.42, 0.5, 0.42, x, y - 0.1, z, [0.5, 0.48, 0.44]); b.cyl(0.055, 0.085, 6.3, x, y + 3.2, z, CREAM, 0, 0, 0, 10); b.cyl(0.01, 0.08, 0.28, x, y + 6.48, z, RED, 0, 0, 0, 8);
  b.as({ mat: 'iron', kind: 'signal', anchor: true });
  for (const s of [-1, 1]) { // (each blade to the right of its driver: one this way, one that; both level: stop, orders)
    const ay = y + 5.6, zz = z + s * 0.11; b.box(1.15, 0.2, 0.025, x + s * 0.78, ay, zz, RED, 0, 0, 0, 0.03); b.box(0.09, 0.2, 0.028, x + s * 1.18, ay, zz, CREAM, 0, 0, 0, 0.03); b.box(0.34, 0.26, 0.03, x + s * 0.12, ay, zz, IRON, 0, 0, 0, 0.03);
    for (const [k, col] of [[0, [0.75, 0.1, 0.06]], [1, [0.12, 0.5, 0.28]]]) b.geom(new THREE.CylinderGeometry(0.085, 0.085, 0.035, 12).rotateX(Math.PI / 2), col, new THREE.Matrix4().makeTranslation(x - s * 0.2, ay - 0.02 - k * 0.2, zz), 0.03);
    b.cyl(0.012, 0.012, 4.4, x - s * 0.13, y + 3.3, z + s * 0.06, IRON, 0, 0, 0, 5); // the rod down to the lever in the bay
  }
  b.cyl(0.08, 0.08, 0.22, x, y + 5.3, z, IRON, 0, 0, 0, 8);
  for (const s of [-1, 1]) b.box(0.03, 5.0, 0.03, x + s * 0.16, y + 2.75, z + 0.24, IRON); for (let k = 0; k < 15; k++) b.box(0.32, 0.022, 0.022, x, y + 0.5 + k * 0.32, z + 0.24, IRON); for (const h of [0.6, 2.6, 4.8]) b.box(0.03, 0.03, 0.24, x, y + h, z + 0.12, IRON);
  b.as(null);
}
